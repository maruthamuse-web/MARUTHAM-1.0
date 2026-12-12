import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { NextFunction, Request, Response } from "express";
import { DATA_DIR } from "./store.ts";

const SHIELD_FILE = path.resolve(DATA_DIR, "shield_events.json");

export type ShieldEventSeverity = "low" | "medium" | "high" | "critical";
export type ShieldEventStatus = "open" | "reviewed_benign" | "flagged_manual_action";

export interface ShieldSecurityEvent {
  id: string;
  timestamp: string;
  eventType:
    | "rate_limit_triggered"
    | "brute_force_login"
    | "suspicious_payload"
    | "cors_rejected"
    | "malicious_upload"
    | "unauthorized_admin_probe";
  severity: ShieldEventSeverity;
  sourceIp: string;
  targetPath: string;
  actorHint?: string;
  summary: string;
  status: ShieldEventStatus;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
}

interface ShieldState {
  events: ShieldSecurityEvent[];
  failedLogins24h: number;
  blockedRequestsCount: number;
  lastUpdatedAt: string;
}

let cachedShieldState: ShieldState | null = null;

function ensureShieldDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readShieldState(): ShieldState {
  ensureShieldDir();
  if (cachedShieldState) return cachedShieldState;
  if (fs.existsSync(SHIELD_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(SHIELD_FILE, "utf-8")) as Partial<ShieldState>;
      cachedShieldState = {
        events: Array.isArray(parsed.events) ? parsed.events.slice(0, 200) : [],
        failedLogins24h: Number(parsed.failedLogins24h) || 0,
        blockedRequestsCount: Number(parsed.blockedRequestsCount) || 0,
        lastUpdatedAt: parsed.lastUpdatedAt || new Date().toISOString(),
      };
      return cachedShieldState;
    } catch {
      // reset clean state if unreadable
    }
  }
  cachedShieldState = {
    events: [],
    failedLogins24h: 0,
    blockedRequestsCount: 0,
    lastUpdatedAt: new Date().toISOString(),
  };
  return cachedShieldState;
}

function writeShieldState(state: ShieldState): void {
  ensureShieldDir();
  state.lastUpdatedAt = new Date().toISOString();
  cachedShieldState = state;
  try {
    const tmp = `${SHIELD_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), "utf-8");
    fs.renameSync(tmp, SHIELD_FILE);
  } catch {
    // non-fatal on disk permission glitches
  }
}

export function getClientIp(req: Request): string {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) {
    return fwd.split(",")[0].trim().slice(0, 64);
  }
  return (req.ip || req.socket.remoteAddress || "unknown").slice(0, 64);
}

export function recordShieldEvent(input: {
  eventType: ShieldSecurityEvent["eventType"];
  severity: ShieldEventSeverity;
  sourceIp: string;
  targetPath: string;
  actorHint?: string;
  summary: string;
  incrementBlocked?: boolean;
}): ShieldSecurityEvent {
  const state = readShieldState();
  const evt: ShieldSecurityEvent = {
    id: `shd-${crypto.randomUUID().slice(0, 12)}`,
    timestamp: new Date().toISOString(),
    eventType: input.eventType,
    severity: input.severity,
    sourceIp: input.sourceIp,
    targetPath: input.targetPath.slice(0, 180),
    actorHint: input.actorHint?.slice(0, 120),
    summary: input.summary.slice(0, 320),
    status: "open",
  };
  state.events.unshift(evt);
  state.events = state.events.slice(0, 200);
  if (input.incrementBlocked) {
    state.blockedRequestsCount += 1;
  }
  writeShieldState(state);
  return evt;
}

// Track failed attempts with temporary 15-minute lockout after 5 failures within 15 minutes
interface LockoutBucket {
  attempts: number[];
  lockedUntil: number;
}

const lockoutBuckets = new Map<string, LockoutBucket>();
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;
const LOCKOUT_THRESHOLD = 5;

export function checkLockoutStatus(bucketKey: string): {
  locked: boolean;
  lockedUntil: string | null;
  retryAfterSec: number;
  attemptsInWindow: number;
} {
  const now = Date.now();
  const bucket = lockoutBuckets.get(bucketKey);
  if (!bucket) {
    return { locked: false, lockedUntil: null, retryAfterSec: 0, attemptsInWindow: 0 };
  }
  const recent = bucket.attempts.filter((ts) => now - ts < LOCKOUT_WINDOW_MS);
  bucket.attempts = recent;

  if (bucket.lockedUntil > now) {
    return {
      locked: true,
      lockedUntil: new Date(bucket.lockedUntil).toISOString(),
      retryAfterSec: Math.max(1, Math.ceil((bucket.lockedUntil - now) / 1000)),
      attemptsInWindow: recent.length,
    };
  }

  if (recent.length === 0) {
    lockoutBuckets.delete(bucketKey);
  }
  return { locked: false, lockedUntil: null, retryAfterSec: 0, attemptsInWindow: recent.length };
}

export function clearLockoutBucket(bucketKey: string): void {
  lockoutBuckets.delete(bucketKey);
}

export function recordLockoutFailure(
  req: Request,
  bucketKey: string,
  eventType: ShieldSecurityEvent["eventType"] = "brute_force_login",
  actorHint?: string,
  summaryPrefix = "Failed authentication attempts"
): {
  locked: boolean;
  lockedUntil: string | null;
  retryAfterSec: number;
  attemptsInWindow: number;
} {
  const ip = getClientIp(req);
  const now = Date.now();
  const existing = lockoutBuckets.get(bucketKey) || { attempts: [], lockedUntil: 0 };
  const recent = existing.attempts.filter((ts) => now - ts < LOCKOUT_WINDOW_MS);
  recent.push(now);

  let lockedUntil = existing.lockedUntil;
  const triggeredLockout = recent.length >= LOCKOUT_THRESHOLD;
  if (triggeredLockout && lockedUntil <= now) {
    lockedUntil = now + LOCKOUT_DURATION_MS;
  }
  lockoutBuckets.set(bucketKey, { attempts: recent, lockedUntil });

  const state = readShieldState();
  state.failedLogins24h += 1;
  writeShieldState(state);

  if (triggeredLockout) {
    recordShieldEvent({
      eventType,
      severity: recent.length >= 8 ? "critical" : "high",
      sourceIp: ip,
      targetPath: req.path,
      actorHint,
      summary: `${summaryPrefix}: ${recent.length} failures within 15 minutes — temporary 15-minute lockout activated.`,
      incrementBlocked: true,
    });
  }

  const isLocked = lockedUntil > now;
  return {
    locked: isLocked,
    lockedUntil: isLocked ? new Date(lockedUntil).toISOString() : null,
    retryAfterSec: isLocked ? Math.max(1, Math.ceil((lockedUntil - now) / 1000)) : 0,
    attemptsInWindow: recent.length,
  };
}

export function recordFailedLoginAttempt(req: Request, identifier?: string): {
  suspiciousBurst: boolean;
  attemptsInWindow: number;
  locked: boolean;
  lockedUntil: string | null;
  retryAfterSec: number;
} {
  const ip = getClientIp(req);
  const key = `login:${ip}::${(identifier || "anon").toLowerCase().slice(0, 80)}`;
  const outcome = recordLockoutFailure(req, key, "brute_force_login", identifier, "Login brute-force protection");
  return {
    suspiciousBurst: outcome.attemptsInWindow >= LOCKOUT_THRESHOLD,
    attemptsInWindow: outcome.attemptsInWindow,
    locked: outcome.locked,
    lockedUntil: outcome.lockedUntil,
    retryAfterSec: outcome.retryAfterSec,
  };
}

export function getShieldSummaryAndEvents() {
  const state = readShieldState();
  const oneDayAgo = Date.now() - 24 * 60 * 60 * 1000;
  const openAlerts = state.events.filter((e) => e.status === "open");
  const last24hEvents = state.events.filter((e) => Date.parse(e.timestamp) >= oneDayAgo);
  return {
    openAlertsCount: openAlerts.length,
    highSeverityOpenCount: openAlerts.filter((e) => e.severity === "high" || e.severity === "critical").length,
    events24hCount: last24hEvents.length,
    failedLogins24h: state.failedLogins24h,
    blockedRequestsCount: state.blockedRequestsCount,
    lastUpdatedAt: state.lastUpdatedAt,
    events: state.events.slice(0, 100),
  };
}

export function reviewShieldEvent(
  eventId: string,
  status: ShieldEventStatus,
  adminEmail: string,
  note?: string
): ShieldSecurityEvent | null {
  const state = readShieldState();
  const target = state.events.find((e) => e.id === eventId);
  if (!target) return null;
  target.status = status;
  target.reviewedBy = adminEmail;
  target.reviewedAt = new Date().toISOString();
  target.reviewNote = (note || "").trim().slice(0, 300) || undefined;
  writeShieldState(state);
  return target;
}

// Strict Origin Validation for CORS
function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, "").toLowerCase();
}

const TRUSTED_ORIGINS = new Set<string>([
  "https://marutham-eee58.web.app",
  "https://marutham-eee58.firebaseapp.com",
  "https://ais-dev-qbzs3p5tegvp4xuzfvy2kf-1016040317899.asia-southeast1.run.app",
  "https://ais-pre-qbzs3p5tegvp4xuzfvy2kf-1016040317899.asia-southeast1.run.app",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
]);

function isOriginAllowed(origin: string | undefined, req: Request): boolean {
  if (!origin) return true; // Same-origin navigations / curl / SSR
  const norm = normalizeOrigin(origin);
  if (TRUSTED_ORIGINS.has(norm)) return true;

  const extra = `${process.env.ALLOWED_FRONTEND_ORIGINS || ""},${process.env.APP_URL || ""}`
    .split(",")
    .map(normalizeOrigin)
    .filter(Boolean);
  if (extra.includes(norm)) return true;

  // Match same host dynamically for Cloud Run preview / localhost subdomains
  const hostHeader = (req.headers.host || "").toLowerCase();
  if (hostHeader && (norm === `https://${hostHeader}` || norm === `http://${hostHeader}`)) {
    return true;
  }

  // Allow official AI Studio Cloud Run applet origin pattern for this applet
  if (/^https:\/\/ais-(dev|pre)-qbzs3p5tegvp4xuzfvy2kf-\d+\.[a-z0-9-]+\.run\.app$/.test(norm)) {
    return true;
  }
  return false;
}

export function shieldSecurityHeadersMiddleware(req: Request, res: Response, next: NextFunction) {
  // Never set X-Frame-Options because AI Studio preview embeds this app in an iframe.
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "geolocation=(self), camera=(self), microphone=(self), payment=()");
  res.setHeader("X-XSS-Protection", "0");
  res.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'self' https: data: blob:",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://www.gstatic.com https://unpkg.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob: https:",
      "connect-src 'self' https: wss:",
      "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com https://*.run.app",
    ].join("; ")
  );

  if (req.path.startsWith("/api/console") || req.path.startsWith("/api/auth")) {
    res.setHeader("Cache-Control", "no-store, max-age=0");
  }

  const origin = req.headers.origin;
  if (origin) {
    if (isOriginAllowed(origin, req)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
      res.setHeader(
        "Access-Control-Allow-Headers",
        "Content-Type, Authorization, X-Requested-With, X-Admin-AAL2-Token, X-Admin-Master-Token"
      );
    } else if (req.path.startsWith("/api/")) {
      recordShieldEvent({
        eventType: "cors_rejected",
        severity: "medium",
        sourceIp: getClientIp(req),
        targetPath: req.path,
        summary: `Rejected cross-origin API call from untrusted Origin "${origin}".`,
        incrementBlocked: true,
      });
      return res.status(403).json({ error: "Origin not permitted by MARUTHAM Shield policy." });
    }
  }

  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  return next();
}

// Per-route sliding-window rate limiter
const generalApiBuckets = new Map<string, number[]>();
const authSensitiveBuckets = new Map<string, number[]>();

export function shieldRateLimitMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!req.path.startsWith("/api/")) return next();
  // Skip SSE or static health probes from aggressive throttling
  if (req.path === "/api/health/modules" || req.path === "/api/system/status") {
    return next();
  }

  const ip = getClientIp(req);
  const now = Date.now();

  const isAuthSensitive =
    req.path.startsWith("/api/auth/login") ||
    req.path.startsWith("/api/auth/register") ||
    req.path.startsWith("/api/auth/phone") ||
    req.path.startsWith("/api/auth/forgot-password") ||
    req.path.startsWith("/api/console/security/");

  if (isAuthSensitive && req.method === "POST") {
    const windowMs = 5 * 60 * 1000;
    const recent = (authSensitiveBuckets.get(ip) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= 20) {
      recordShieldEvent({
        eventType: "rate_limit_triggered",
        severity: "high",
        sourceIp: ip,
        targetPath: req.path,
        summary: `Auth endpoint burst throttled (${recent.length} POST calls / 5 min).`,
        incrementBlocked: true,
      });
      res.setHeader("Retry-After", "60");
      return res.status(429).json({
        error: "Too many authentication requests. Please wait a minute before trying again.",
      });
    }
    recent.push(now);
    authSensitiveBuckets.set(ip, recent);
  }

  const apiWindowMs = 60 * 1000;
  const apiRecent = (generalApiBuckets.get(ip) || []).filter((ts) => now - ts < apiWindowMs);
  if (apiRecent.length >= 240) {
    recordShieldEvent({
      eventType: "rate_limit_triggered",
      severity: "medium",
      sourceIp: ip,
      targetPath: req.path,
      summary: `API rate limit exceeded (${apiRecent.length} calls / min).`,
      incrementBlocked: true,
    });
    res.setHeader("Retry-After", "30");
    return res.status(429).json({ error: "API rate limit exceeded. Please slow down requests." });
  }
  apiRecent.push(now);
  generalApiBuckets.set(ip, apiRecent);

  return next();
}

// Public visitor AI quota tracking (protects paid Gemini credits during public demo browsing)
const publicAiQuarterHourBuckets = new Map<string, number[]>();
const publicAiDailyBuckets = new Map<string, number[]>();
const selfHealingReportBuckets = new Map<string, number[]>();

export function checkPublicDemoAiQuota(
  req: Request,
  isAuthenticated: boolean
): { allowed: boolean; retryAfterSec: number; reason?: string } {
  if (isAuthenticated) {
    return { allowed: true, retryAfterSec: 0 };
  }
  const ip = getClientIp(req);
  const now = Date.now();
  const quarterHourMs = 15 * 60 * 1000;
  const dayMs = 24 * 60 * 60 * 1000;

  const recentShort = (publicAiQuarterHourBuckets.get(ip) || []).filter((ts) => now - ts < quarterHourMs);
  if (recentShort.length >= 4) {
    const oldest = recentShort[0] || now;
    const retryAfterSec = Math.max(15, Math.ceil((oldest + quarterHourMs - now) / 1000));
    recordShieldEvent({
      eventType: "rate_limit_triggered",
      severity: "medium",
      sourceIp: ip,
      targetPath: req.path,
      summary: `Public demo AI 15-minute allowance reached (${recentShort.length}/4 calls).`,
      incrementBlocked: true,
    });
    return {
      allowed: false,
      retryAfterSec,
      reason: "Public demonstration AI allowance reached (4 queries per 15 min). Sign in for standard farm access or review the sample preview.",
    };
  }

  const recentDay = (publicAiDailyBuckets.get(ip) || []).filter((ts) => now - ts < dayMs);
  if (recentDay.length >= 12) {
    const oldest = recentDay[0] || now;
    const retryAfterSec = Math.max(60, Math.ceil((oldest + dayMs - now) / 1000));
    recordShieldEvent({
      eventType: "rate_limit_triggered",
      severity: "medium",
      sourceIp: ip,
      targetPath: req.path,
      summary: `Public demo AI 24-hour allowance reached (${recentDay.length}/12 calls).`,
      incrementBlocked: true,
    });
    return {
      allowed: false,
      retryAfterSec,
      reason: "Daily public demonstration AI quota reached (12 queries per day). Sign in for regular farm account usage.",
    };
  }

  recentShort.push(now);
  recentDay.push(now);
  publicAiQuarterHourBuckets.set(ip, recentShort);
  publicAiDailyBuckets.set(ip, recentDay);
  return { allowed: true, retryAfterSec: 0 };
}

export function checkSelfHealingReportLimit(req: Request): boolean {
  const ip = getClientIp(req);
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  const recent = (selfHealingReportBuckets.get(ip) || []).filter((ts) => now - ts < windowMs);
  if (recent.length >= 10) return false;
  recent.push(now);
  selfHealingReportBuckets.set(ip, recent);
  return true;
}

const SUSPICIOUS_PAYLOAD_RE =
  /(<\s*script\b|javascript:|onerror\s*=|onload\s*=|\bunion\s+select\b|\bdrop\s+table\b)/i;

function hasPrototypePollutionKey(obj: unknown, depth = 0): boolean {
  if (!obj || typeof obj !== "object" || depth > 8) return false;
  if (Array.isArray(obj)) {
    return obj.slice(0, 50).some((item) => hasPrototypePollutionKey(item, depth + 1));
  }
  const rec = obj as Record<string, unknown>;
  for (const key of Object.keys(rec)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      return true;
    }
    if (Object.prototype.hasOwnProperty.call(rec, key) && hasPrototypePollutionKey(rec[key], depth + 1)) {
      return true;
    }
  }
  return false;
}

export function shieldInputSanitizationMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!req.path.startsWith("/api/")) {
    return next();
  }
  const hasBody = Boolean(req.body && typeof req.body === "object");
  const hasQuery = Boolean(req.query && typeof req.query === "object" && Object.keys(req.query).length > 0);

  if ((hasBody && hasPrototypePollutionKey(req.body)) || (hasQuery && hasPrototypePollutionKey(req.query))) {
    recordShieldEvent({
      eventType: "suspicious_payload",
      severity: "high",
      sourceIp: getClientIp(req),
      targetPath: req.path,
      summary: `Blocked prototype-pollution key in request payload/query on ${req.path}.`,
      incrementBlocked: true,
    });
    return res.status(400).json({
      error: "Request rejected by MARUTHAM Shield input validation.",
    });
  }
  // Allow system guidance or AI payloads that discuss HTML/JS educational text unless directly script-injecting auth/profile/admin fields
  if (req.path.startsWith("/api/ai/") || req.path.startsWith("/api/self-healing/")) {
    return next();
  }
  try {
    const serializedParts: string[] = [];
    if (hasQuery) serializedParts.push(JSON.stringify(req.query));
    if (hasBody) serializedParts.push(JSON.stringify(req.body));
    const serialized = serializedParts.join("\n");
    if (serialized && SUSPICIOUS_PAYLOAD_RE.test(serialized)) {
      recordShieldEvent({
        eventType: "suspicious_payload",
        severity: "high",
        sourceIp: getClientIp(req),
        targetPath: req.path,
        summary: `Blocked request containing script/SQL injection pattern on ${req.path}.`,
        incrementBlocked: true,
      });
      return res.status(400).json({
        error: "Request rejected by MARUTHAM Shield input validation (unsafe markup detected).",
      });
    }
  } catch {
    // ignore circular payloads
  }
  return next();
}

function containsExecutableOrScriptSignature(buffer: Buffer): boolean {
  // Reject PE executables (MZ), ELF binaries (\x7fELF), Mach-O, or shell shebangs (#!)
  if (buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a) return true;
  if (buffer.length >= 4 && buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) {
    return true;
  }
  const headText = buffer.subarray(0, 1024).toString("utf-8").trimStart().toLowerCase();
  if (
    headText.startsWith("#!") ||
    headText.startsWith("<!doctype html") ||
    headText.startsWith("<html") ||
    headText.startsWith("<script") ||
    headText.startsWith("<svg") ||
    headText.startsWith("<?php") ||
    headText.includes("<script") ||
    headText.includes("javascript:")
  ) {
    return true;
  }
  return false;
}

export function inspectUploadBufferMagicBytes(
  buffer: Buffer,
  extension: string
): { valid: boolean; reason?: string } {
  if (!buffer || buffer.length === 0) {
    return { valid: false, reason: "Uploaded file is empty." };
  }
  const ext = extension.toLowerCase().replace(/^\./, "");

  if (containsExecutableOrScriptSignature(buffer)) {
    return { valid: false, reason: "Executable or script payload disguised as an upload was blocked." };
  }

  if (ext === "png") {
    const isPng =
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47;
    if (!isPng) return { valid: false, reason: "PNG file failed magic-byte verification." };
  } else if (ext === "jpg" || ext === "jpeg") {
    const isJpg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    if (!isJpg) return { valid: false, reason: "JPEG file failed magic-byte verification." };
  } else if (ext === "webp") {
    const isWebp =
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP";
    if (!isWebp) return { valid: false, reason: "WEBP file failed RIFF/WEBP magic-byte verification." };
  } else if (ext === "pdf") {
    const isPdf = buffer.length >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-";
    if (!isPdf) return { valid: false, reason: "PDF file failed %PDF- signature verification." };
  } else if (ext === "zip" || ext === "xlsx") {
    const isZip = buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;
    if (!isZip) return { valid: false, reason: `${ext.toUpperCase()} archive failed PK magic-byte verification.` };
  } else if (ext === "xls") {
    const isOle2 =
      buffer.length >= 4 &&
      buffer[0] === 0xd0 &&
      buffer[1] === 0xcf &&
      buffer[2] === 0x11 &&
      buffer[3] === 0xe0;
    const headXml = buffer.subarray(0, 256).toString("utf-8").trimStart().toLowerCase();
    const isSpreadsheetXml = headXml.startsWith("<?xml") && !headXml.includes("<script");
    if (!isOle2 && !isSpreadsheetXml) {
      return { valid: false, reason: "XLS spreadsheet failed OLE2/XML header verification." };
    }
  } else if (ext === "mp4") {
    const isMp4 = buffer.length >= 12 && buffer.subarray(4, 8).toString("ascii") === "ftyp";
    if (!isMp4) return { valid: false, reason: "MP4 video failed ftyp signature verification." };
  } else if (ext === "webm") {
    const isWebm =
      buffer.length >= 4 &&
      buffer[0] === 0x1a &&
      buffer[1] === 0x45 &&
      buffer[2] === 0xdf &&
      buffer[3] === 0xa3;
    if (!isWebm) return { valid: false, reason: "WebM video failed EBML signature verification." };
  } else if (ext === "csv" || ext === "json" || ext === "txt") {
    if (buffer.subarray(0, 2048).includes(0x00)) {
      return { valid: false, reason: `Binary NUL bytes detected inside ${ext.toUpperCase()} data file.` };
    }
  }
  return { valid: true };
}

export async function scanUploadPayload(
  buffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<{
  clean: boolean;
  scanner: "virustotal_hash" | "custom_scanner" | "local_signature_guard";
  reason?: string;
}> {
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");

  const customScannerUrl = process.env.MALWARE_SCAN_API_URL?.trim();
  if (customScannerUrl) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(customScannerUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: path.basename(fileName),
          mimeType,
          sizeBytes: buffer.length,
          sha256,
          contentBase64: buffer.toString("base64"),
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (res.ok) {
        const verdict = (await res.json()) as { clean?: boolean; infected?: boolean; reason?: string };
        if (verdict.clean === false || verdict.infected === true) {
          return {
            clean: false,
            scanner: "custom_scanner",
            reason: verdict.reason || "Malware scanner flagged uploaded file as unsafe.",
          };
        }
        return { clean: true, scanner: "custom_scanner" };
      }
    } catch {
      // Fall back to signature guard if external scanner is unreachable
    }
  }

  const vtKey = process.env.VIRUSTOTAL_API_KEY?.trim();
  if (vtKey) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`https://www.virustotal.com/api/v3/files/${sha256}`, {
        headers: { "x-apikey": vtKey },
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (res.ok) {
        const data = (await res.json()) as {
          data?: { attributes?: { last_analysis_stats?: { malicious?: number } } };
        };
        const maliciousCount = Number(data?.data?.attributes?.last_analysis_stats?.malicious || 0);
        if (maliciousCount > 0) {
          return {
            clean: false,
            scanner: "virustotal_hash",
            reason: "Uploaded file matches a known malicious signature and was blocked.",
          };
        }
        return { clean: true, scanner: "virustotal_hash" };
      }
    } catch {
      // Unknown hash (404) or transient error passes local signature guard
    }
  }

  return { clean: true, scanner: "local_signature_guard" };
}

export function shieldPreviewBypassGuardMiddleware(req: Request, res: Response, next: NextFunction) {
  const reqPath = req.path || "";
  const isAdminOrConsoleEndpoint =
    reqPath.startsWith("/api/console/") ||
    reqPath === "/api/system/status" ||
    reqPath === "/api/ai/config" ||
    reqPath === "/api/ai/metrics" ||
    reqPath.startsWith("/api/auth/console/");

  if (!isAdminOrConsoleEndpoint) {
    return next();
  }

  const hasPreviewHeader = Boolean(
    req.headers["x-client-preview"] ||
      req.headers["x-preview-mode"] ||
      req.headers["x-demo-admin"] ||
      req.headers["x-admin-preview"]
  );
  const hasPreviewQuery = Boolean(
    req.query.clientPreview ||
      req.query.preview ||
      req.query.demoAdmin
  );
  const hasPreviewBody = Boolean(
    req.body &&
      typeof req.body === "object" &&
      ((req.body as Record<string, unknown>).clientPreview || (req.body as Record<string, unknown>).preview)
  );

  if (hasPreviewHeader || hasPreviewQuery || hasPreviewBody) {
    recordShieldEvent({
      eventType: "unauthorized_admin_probe",
      severity: "high",
      sourceIp: getClientIp(req),
      targetPath: reqPath,
      actorHint: "Spoofed client preview bypass attempt",
      summary: `Blocked unauthorized administrative probe containing client preview bypass indicator on ${reqPath}.`,
      incrementBlocked: true,
    });
    return res.status(403).json({
      error: "Client preview sessions are strictly read-only and cannot access administrative endpoints.",
    });
  }

  return next();
}

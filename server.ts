import crypto from "crypto";
import dotenv from "dotenv";
import express, { type NextFunction, type Request, type Response } from "express";
import fs from "fs";
import http from "http";
import multer from "multer";
import path from "path";

// Prevent tsx from defining a relative __dirname = "." on globalThis, which breaks
// ESM packages like vite-plugin-pwa that check typeof __dirname !== "undefined".
if ("__dirname" in globalThis) {
  delete (globalThis as Record<string, unknown>).__dirname;
}
import { createClient } from "@supabase/supabase-js";
import { WebSocketServer, type WebSocket } from "ws";
import { createServer as createViteServer } from "vite";
import { parseUploadedDataset } from "./server/datasetParser.ts";
import {
  analyzeCropHealth,
  analyzeSoilWithAi,
  askMaruthamAssistant,
  extractSoilHealthCardWithOcr,
  formatGeminiErrorMessage,
  getAssistantCacheStats,
  MARUTHAM_GEMINI_MODEL,
  streamMaruthamAssistant,
  translateCommunityPostText,
  type AiAttachmentInput,
} from "./server/gemini.ts";
import {
  deleteFarmFieldForUser,
  fetchWeatherForCoords,
  getAdminIntegrationsStatusMatrix,
  getNearbyOutbreakClusters,
  getOndcStatus,
  getSatelliteNdviStatusForField,
  listAllOutbreaksForAdmin,
  listFarmFieldsForUser,
  listOndcEnquiriesForUser,
  listSoilTestsForUser,
  moderateOutbreakReport,
  recordOndcEnquiry,
  reportOutbreakObservation,
  saveFarmFieldForUser,
  saveSoilTestForUser,
  searchOndcBridgeCatalog,
} from "./server/intelligenceService.ts";
import {
  getDefaultAiConfig,
  hashPassword,
  readDb,
  SCHEME_DOCS_DIR,
  UPLOADS_DIR,
  verifyPassword,
  writeDb,
  type AiRuntimeConfigRecord,
  type CommunityPostRecord,
  type DeletedMessageRecord,
  type SmartFarmerDataProfileRecord,
  type UserRecord,
} from "./server/store.ts";
import {
  AdminPrivilegedActionSchema,
  appendImmutableAuditLog,
  createWebAuthnChallenge,
  enrollAdminTotpFactor,
  executePrivilegedAdminMutation,
  getAdminMasterLockConfigStatus,
  getAdminMfaStatus,
  issueEmailPasskeyQrToken,
  listImmutableAuditLogs,
  registerWebAuthnPasskey,
  setupInitialAdminMasterKey,
  verifyAal2ElevationToken,
  verifyAdminMasterKey,
  verifyAndElevateAdminTotp,
  verifyEmailPasskeyQrToken,
  verifyMasterElevationToken,
  verifyWebAuthnPasskeyAssertion,
} from "./server/adminSecurityService.ts";
import {
  bulkImportProductsFromCsv,
  checkProductLinksHealth,
  getMarketplaceProductById,
  queryMarketplaceCatalog,
  slugifyMarketplaceText,
  upsertMarketplaceProduct,
  upsertMarketplaceSeller,
  validateExternalRetailerUrl,
} from "./server/marketplaceService.ts";
import { REGIONAL_MANDI_RATES } from "./src/data/curatedAgriCatalog.ts";
import {
  getStateCalendarDataset,
  type StateCropCalendarEntry,
} from "./src/data/stateCropCalendarDataset.ts";
import { evaluateWeatherAwareIrrigation } from "./src/services/irrigationEngine.ts";
import {
  findFarmerByPhone,
  normalizePhoneNumber,
  requestPhoneOtp,
  resetPasswordWithVerifiedToken,
  verifyPhoneOtp,
} from "./server/phoneOtpService.ts";
import {
  checkLockoutStatus,
  checkPublicDemoAiQuota,
  checkSelfHealingReportLimit,
  clearLockoutBucket,
  getClientIp,
  getShieldSummaryAndEvents,
  inspectUploadBufferMagicBytes,
  recordFailedLoginAttempt,
  recordLockoutFailure,
  recordShieldEvent,
  reviewShieldEvent,
  scanUploadPayload,
  shieldInputSanitizationMiddleware,
  shieldPreviewBypassGuardMiddleware,
  shieldRateLimitMiddleware,
  shieldSecurityHeadersMiddleware,
} from "./server/shieldMiddleware.ts";
import {
  approveAndDeployIncident,
  getPublicFarmerHealthSummary,
  listAllSelfHealingIncidents,
  reportAndDiagnoseIncident,
  rollbackIncidentRepair,
} from "./server/selfHealingService.ts";
import {
  createBackupSnapshot,
  listBackupSnapshots,
  restoreBackupSnapshot,
  startScheduledBackupLoop,
  verifyBackupSnapshot,
} from "./server/backupService.ts";
import {
  addCommentToPost,
  adminManageCommunityGroup,
  adminModeratePost,
  adminPublishCommunityAnnouncement,
  adminReviewReport,
  adminSuspendUserCommunity,
  canUserAccessConversation,
  CommunityHttpError,
  createCommunityGroup,
  createCommunityPost,
  deleteComment,
  deleteCommunityNotification,
  deleteCommunityPost,
  getAdminCommunityOverview,
  getCommunityGroupDetail,
  getCommunityOnlineUserIds,
  getCommunityPostById,
  getOrCreateGroupConversation,
  getPublicProfileByUid,
  inviteFarmerToGroup,
  joinCommunityGroup,
  leaveCommunityGroup,
  listCommunityBootstrap,
  listCommunityGroups,
  listConversationMessages,
  listMyCommunityNotifications,
  listMyConversations,
  listPublicProfiles,
  markAllCommunityNotificationsRead,
  markCommunityNotificationRead,
  markConversationMessagesRead,
  queryCommunityPosts,
  readCommunityDb,
  reportCommunityContent,
  resolveCommunityMediaFile,
  saveUploadedCommunityMedia,
  searchCommunity,
  sendConversationMessage,
  setCommunityUserOnline,
  shareCommunityPost,
  startOrGetDirectConversation,
  toggleBookmarkPost,
  toggleFollowFarmer,
  toggleReactionOnPost,
  updateComment,
  updateCommunityNotificationPreferences,
  updateCommunityPost,
  updateGroupMemberRole,
  updateMyProfile,
  type CommunityActor,
} from "./server/communityService.ts";
import type { CommunityNotificationItem, CommunityWsEvent } from "./src/types/community.ts";

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
const BOOTSTRAP_ADMIN_EMAIL = "maruthamuse@gmail.com";

let FIREBASE_WEB_API_KEY = "";
try {
  const fbCfgPath = path.resolve(process.cwd(), "firebase-applet-config.json");
  if (fs.existsSync(fbCfgPath)) {
    const fbCfg = JSON.parse(fs.readFileSync(fbCfgPath, "utf-8")) as { apiKey?: string };
    FIREBASE_WEB_API_KEY = fbCfg.apiKey || "";
  }
} catch {
  // ignore missing config
}

function normalizeSupabaseUrl(url?: string): string {
  const trimmed = (url || "").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return trimmed;
  }
  return `https://${trimmed}.supabase.co`;
}

const SUPABASE_URL = normalizeSupabaseUrl(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "");
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const supabaseServerAdmin =
  SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;

const ALLOWED_DATASET_EXTENSIONS = new Set([
  "csv",
  "xlsx",
  "xls",
  "json",
  "zip",
  "jpg",
  "jpeg",
  "png",
  "webp",
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

const ALLOWED_CROP_IMAGE_MIMES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
const MAX_CROP_IMAGE_BYTES = 10 * 1024 * 1024;

interface AiErrorLogEntry {
  id: string;
  timestamp: string;
  endpoint: string;
  statusCode: number;
  message: string;
}

interface AiRuntimeMetrics {
  startedAt: string;
  cropDoctorCalls: number;
  cropDoctorErrors: number;
  assistantCalls: number;
  assistantErrors: number;
  totalLatencyMs: number;
  completedRequests: number;
  totalTokensUsed: number;
  fallbackActivations: number;
  rateLimitedCount: number;
  lastCropDoctorCallAt: string | null;
  lastAssistantCallAt: string | null;
  recentToolUsage: Record<string, number>;
  recentErrorLogs: AiErrorLogEntry[];
}

const aiMetrics: AiRuntimeMetrics = {
  startedAt: new Date().toISOString(),
  cropDoctorCalls: 0,
  cropDoctorErrors: 0,
  assistantCalls: 0,
  assistantErrors: 0,
  totalLatencyMs: 0,
  completedRequests: 0,
  totalTokensUsed: 0,
  fallbackActivations: 0,
  rateLimitedCount: 0,
  lastCropDoctorCallAt: null,
  lastAssistantCallAt: null,
  recentToolUsage: {},
  recentErrorLogs: [],
};

function recordAiErrorLog(endpoint: string, statusCode: number, rawMessage: string) {
  aiMetrics.recentErrorLogs.unshift({
    id: `aierr-${crypto.randomUUID().slice(0, 8)}`,
    timestamp: new Date().toISOString(),
    endpoint,
    statusCode,
    message: rawMessage.slice(0, 260),
  });
  aiMetrics.recentErrorLogs = aiMetrics.recentErrorLogs.slice(0, 30);
}

const aiRateWindow = new Map<string, number[]>();

function checkAiRateLimit(req: Request, limitPerMinute: number): { allowed: boolean; retryAfterSec: number } {
  const key = (req.ip || req.headers["x-forwarded-for"] || "anon").toString();
  const now = Date.now();
  const windowStart = now - 60_000;
  const timestamps = (aiRateWindow.get(key) || []).filter((t) => t > windowStart);
  if (timestamps.length >= limitPerMinute) {
    const oldest = timestamps[0] || now;
    aiMetrics.rateLimitedCount += 1;
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((oldest + 60_000 - now) / 1000)) };
  }
  timestamps.push(now);
  aiRateWindow.set(key, timestamps);
  return { allowed: true, retryAfterSec: 0 };
}

const ALLOWED_ASSISTANT_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/json",
]);

function validateAssistantAttachments(raw: unknown): AiAttachmentInput[] {
  if (!Array.isArray(raw)) return [];
  if (raw.length > 4) {
    throw new Error("Maximum 4 file attachments per message.");
  }
  const validated: AiAttachmentInput[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === "string" ? obj.name.trim().slice(0, 140) : "attachment";
    const mimeType = typeof obj.mimeType === "string" ? obj.mimeType.trim().toLowerCase() : "";
    if (!ALLOWED_ASSISTANT_MIME_TYPES.has(mimeType)) {
      throw new Error(
        `Unsupported file type "${mimeType || name}". Allowed formats: JPG, PNG, WEBP, PDF, TXT, CSV, JSON.`
      );
    }
    const normalizedMime = mimeType === "image/jpg" ? "image/jpeg" : mimeType;
    const dataBase64 = typeof obj.dataBase64 === "string" ? obj.dataBase64.trim() : undefined;
    const textContent = typeof obj.textContent === "string" ? obj.textContent : undefined;

    if (dataBase64 && dataBase64.length > 8_500_000) {
      throw new Error(`Attachment "${name}" exceeds the 6 MB upload limit.`);
    }
    if (textContent && textContent.length > 24_000) {
      validated.push({ name, mimeType: normalizedMime, textContent: textContent.slice(0, 24_000) });
      continue;
    }
    validated.push({ name, mimeType: normalizedMime, dataBase64, textContent });
  }
  return validated;
}

interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  role: "farmer" | "admin" | "super_admin";
  permissions: string[];
  source: "supabase" | "local";
}

interface AuthedRequest extends Request {
  authUser?: AuthenticatedUser;
}

function signSessionToken(payload: { id: string; email: string; role: string; exp: number }): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): { id: string; email: string; role: string; exp: number } | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto.createHmac("sha256", SESSION_SECRET).update(encoded).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf-8"));
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function resolveAuthUserFromToken(token: string): Promise<AuthenticatedUser | null> {
  if (!token) return null;

  // 1. Try local signed token first
  const localPayload = verifySessionToken(token);
  if (localPayload) {
    const db = readDb();
    const user = db.users.find((u) => u.id === localPayload.id);
    if (user) {
      if (user.accountStatus === "disabled") return null;
      return {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        permissions: user.permissions,
        source: "local",
      };
    }
    // Check env passcode admin session
    if (localPayload.id === "env-admin" && localPayload.role === "super_admin") {
      return {
        id: "env-admin",
        email: localPayload.email,
        fullName: "Platform Administrator",
        role: "super_admin",
        permissions: ["*"],
        source: "local",
      };
    }
  }

  // 2. Try Supabase JWT verification if configured on server (prefer app_metadata.role)
  if (supabaseServerAdmin) {
    try {
      const { data, error } = await supabaseServerAdmin.auth.getUser(token);
      if (!error && data.user) {
        const appMetaRole = String(data.user.app_metadata?.role || "").toLowerCase();
        let role: "farmer" | "admin" | "super_admin" = "farmer";
        let permissions: string[] = [];
        if (appMetaRole === "super_admin" || appMetaRole === "admin") {
          role = appMetaRole;
          permissions = ["*"];
        } else {
          const { data: roleRow } = await supabaseServerAdmin
            .from("user_roles")
            .select("role, permissions")
            .eq("user_id", data.user.id)
            .single();
          role = (roleRow?.role as "farmer" | "admin" | "super_admin") || "farmer";
          permissions = (roleRow?.permissions as string[]) || [];
        }
        return {
          id: data.user.id,
          email: data.user.email || "",
          fullName: (data.user.user_metadata?.full_name as string) || "",
          role,
          permissions,
          source: "supabase",
        };
      }
    } catch {
      return null;
    }
  }

  // 3. Try Firebase ID token lookup when Firebase Web API key is available
  if (FIREBASE_WEB_API_KEY) {
    try {
      const fbRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken: token }),
        }
      );
      if (fbRes.ok) {
        const fbData = (await fbRes.json()) as {
          users?: Array<{
            localId: string;
            email?: string;
            displayName?: string;
            emailVerified?: boolean;
          }>;
        };
        const fbUser = fbData.users?.[0];
        if (fbUser?.localId && fbUser.email) {
          const normEmail = fbUser.email.trim().toLowerCase();
          const db = readDb();
          const localMatch = db.users.find((u) => u.email.trim().toLowerCase() === normEmail);
          const role: "farmer" | "admin" | "super_admin" =
            normEmail === BOOTSTRAP_ADMIN_EMAIL && fbUser.emailVerified
              ? "super_admin"
              : localMatch?.role || "farmer";
          return {
            id: fbUser.localId,
            email: normEmail,
            fullName: fbUser.displayName || localMatch?.fullName || normEmail.split("@")[0],
            role,
            permissions: role === "super_admin" ? ["*"] : localMatch?.permissions || [],
            source: "local",
          };
        }
      }
    } catch {
      return null;
    }
  }

  return null;
}

async function resolveAuthUser(req: Request): Promise<AuthenticatedUser | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice("Bearer ".length).trim();
  return resolveAuthUserFromToken(token);
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const user = await resolveAuthUser(req);
  if (!user) {
    return res.status(401).json({ error: "Authentication required. Please sign in." });
  }
  req.authUser = user;
  next();
}

async function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  const user = await resolveAuthUser(req);
  if (!user) {
    return res.status(401).json({ error: "Administrator authentication required." });
  }
  if (user.role !== "admin" && user.role !== "super_admin") {
    return res.status(403).json({
      error: "Access denied. Ordinary farmer accounts cannot access administrator tools.",
    });
  }
  req.authUser = user;
  next();
}

function extractJwtAalClaim(req: Request): string | null {
  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) return null;
  const parts = authHeader.slice("Bearer ".length).trim().split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf-8")) as {
      aal?: string;
    };
    return payload.aal || null;
  } catch {
    return null;
  }
}

async function requireAdminAal2(req: AuthedRequest, res: Response, next: NextFunction) {
  const user = await resolveAuthUser(req);
  if (!user) {
    return res.status(401).json({ error: "Administrator authentication required." });
  }
  if (user.role !== "admin" && user.role !== "super_admin") {
    return res.status(403).json({
      error: "Access denied. Administrator role required.",
    });
  }

  const supabaseAal = user.source === "supabase" ? extractJwtAalClaim(req) : null;
  const headerAal2Token =
    typeof req.headers["x-admin-aal2-token"] === "string"
      ? req.headers["x-admin-aal2-token"].trim()
      : undefined;
  const localAal2 = verifyAal2ElevationToken(headerAal2Token, user.id);
  const mfaUnlocked = supabaseAal === "aal2" || localAal2.valid;

  const headerMasterToken =
    typeof req.headers["x-admin-master-token"] === "string"
      ? req.headers["x-admin-master-token"].trim()
      : undefined;
  const masterCheck = verifyMasterElevationToken(headerMasterToken, user.id);

  if (!masterCheck.valid) {
    return res.status(403).json({
      error: "Admin Security Master Key verification is required to access the Admin Console.",
      requiredAal: "aal2",
      masterUnlocked: false,
      mfaUnlocked,
    });
  }

  if (!mfaUnlocked) {
    return res.status(403).json({
      error: "Multi-Factor Authentication (aal2) verification is required for this admin action.",
      requiredAal: "aal2",
      masterUnlocked: true,
      mfaUnlocked: false,
    });
  }

  req.authUser = user;
  next();
}

function sanitizeSafeFileName(originalName: string): string {
  const base = path.basename(originalName).replace(/[^a-zA-Z0-9._-]/g, "_");
  return base || "dataset_file";
}

function resolveConfinedPath(baseDir: string, relFileName: string): string {
  const resolved = path.resolve(baseDir, path.basename(relFileName));
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error("Invalid file path");
  }
  return resolved;
}

function logAdminActivity(
  actorEmail: string,
  action: string,
  entityType: string,
  entityId: string,
  details: string
) {
  const db = readDb();
  db.activityLogs.unshift({
    id: `log-${crypto.randomUUID()}`,
    actorEmail,
    action,
    entityType,
    entityId,
    details,
    createdAt: new Date().toISOString(),
  });
  db.activityLogs = db.activityLogs.slice(0, 200);
  writeDb(db);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "15mb" }));

  // MARUTHAM Shield Security Headers, Origin-Validated CORS, Per-Route Rate Limits & Input Validation
  app.use(shieldSecurityHeadersMiddleware);
  app.use(shieldRateLimitMiddleware);
  app.use(shieldInputSanitizationMiddleware);
  app.use(shieldPreviewBypassGuardMiddleware);

  // Health & config status (Admin-only diagnostics protected by Master Lock + AAL2)
  app.get("/api/system/status", requireAdminAal2, (_req, res) => {
    const db = readDb();
    const hasAdmin = db.users.some((u) => u.role === "admin" || u.role === "super_admin");
    const hasEnvAdminPasscode = Boolean(process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim());
    const supabaseConfigured = Boolean(
      (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL) &&
        process.env.VITE_SUPABASE_ANON_KEY
    );
    const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
    const agmarknetConfigured = Boolean(process.env.AGMARKNET_API_KEY?.trim());
    const sentinelConfigured = Boolean(
      process.env.SENTINEL_HUB_CLIENT_ID?.trim() && process.env.SENTINEL_HUB_CLIENT_SECRET?.trim()
    );
    const nowIso = new Date().toISOString();

    res.json({
      supabaseConfigured,
      needsFirstRunAdminSetup: false,
      geminiConfigured,
      agmarknetConfigured,
      sentinelConfigured,
      checkedAt: nowIso,
      providers: [
        {
          id: "firebase",
          name: "Firebase Auth, Firestore & Storage",
          status: "Connected",
          lastSuccessfulUpdate: nowIso,
          lastError: null,
          configLocation: "firebase-applet-config.json",
        },
        {
          id: "gemini",
          name: "Google Gemini AI (Crop Doctor, Soil & Assistant)",
          status: geminiConfigured ? "Connected" : "Not configured",
          lastSuccessfulUpdate: geminiConfigured ? nowIso : null,
          lastError: geminiConfigured ? null : "Set GEMINI_API_KEY in server environment variables.",
          configLocation: "process.env.GEMINI_API_KEY",
        },
        {
          id: "openMeteo",
          name: "Open-Meteo Weather & Soil Telemetry API",
          status: "Connected",
          lastSuccessfulUpdate: nowIso,
          lastError: null,
          configLocation: "Public Forecast API (no key required)",
        },
        {
          id: "agmarknet",
          name: "AGMARKNET / data.gov.in Mandi Feed",
          status: agmarknetConfigured ? "Connected" : "Not configured",
          lastSuccessfulUpdate: agmarknetConfigured ? nowIso : null,
          lastError: agmarknetConfigured
            ? null
            : "Set AGMARKNET_API_KEY in server environment to enable automated APMC feed sync.",
          configLocation: "process.env.AGMARKNET_API_KEY",
        },
        {
          id: "skywatchSatellite",
          name: "Sentinel / Satellite NDVI Imagery Provider",
          status: sentinelConfigured ? "Connected" : "Not configured",
          lastSuccessfulUpdate: sentinelConfigured ? nowIso : null,
          lastError: sentinelConfigured
            ? null
            : "Satellite NDVI optical tiles require Sentinel Hub credentials (SENTINEL_HUB_CLIENT_ID / SENTINEL_HUB_CLIENT_SECRET). Root-zone soil moisture & ET0 via Open-Meteo remains active.",
          configLocation: "process.env.SENTINEL_HUB_CLIENT_ID",
        },
        {
          id: "supabase",
          name: "Supabase PostgreSQL & Edge Functions",
          status: supabaseConfigured ? "Connected" : "Not configured",
          lastSuccessfulUpdate: supabaseConfigured ? nowIso : null,
          lastError: supabaseConfigured
            ? null
            : "Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (plus SUPABASE_SERVICE_ROLE_KEY on server) to activate dual Supabase sync.",
          configLocation: "process.env.VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY",
        },
      ],
    });
  });

  app.get("/api/health/modules", (_req, res) => {
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.json({
      status: "healthy",
      timestamp: new Date().toISOString(),
      modules: {
        aiAssistant: Boolean(process.env.GEMINI_API_KEY?.trim()),
        cropDoctor: Boolean(process.env.GEMINI_API_KEY?.trim()),
        supabaseConfigured: Boolean(
          (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL) &&
            process.env.VITE_SUPABASE_ANON_KEY
        ),
        marketplace: true,
        notifications: true,
      },
    });
  });

  app.get("/api/crop-doctor/status", (_req, res) => {
    const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
    res.json({
      available: geminiConfigured,
      supportedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
      maxFileSizeMb: 10,
      maxImages: 4,
      supportedCropExamples: [
        "Paddy (Rice)",
        "Wheat",
        "Maize",
        "Tomato",
        "Potato",
        "Cotton",
        "Sugarcane",
        "Groundnut",
        "Chilli",
        "Banana",
        "Soybean",
        "Coconut / Arecanut",
      ],
      calibrationNote:
        "Preliminary agronomy guidance grounded in PlantVillage, IP102, and ICAR/KVK references. Blurry images prompt a retake.",
    });
  });

  app.get("/api/ai/config", requireAdminAal2, (_req, res) => {
    const db = readDb();
    const config = db.aiConfig || getDefaultAiConfig();
    const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
    const openaiConfigured = Boolean(process.env.OPENAI_API_KEY?.trim());

    res.json({
      config,
      geminiConfigured,
      openaiConfigured,
      availableModels: [
        {
          id: "gemini-4-hydrogen",
          label: "Marutham Fast Multimodal (Gemini 4 Hydrogen)",
          provider: "gemini",
          supportsTools: true,
          supportsMultimodal: true,
        },
        {
          id: "gemini-3.1-flash-lite",
          label: "Marutham Lite (Gemini 3.1 Flash Lite)",
          provider: "gemini",
          supportsTools: true,
          supportsMultimodal: true,
        },
        {
          id: "gpt-4o-mini",
          label: "OpenAI-Compatible Backup (gpt-4o-mini)",
          provider: "openai_compatible",
          supportsTools: false,
          supportsMultimodal: true,
        },
      ],
    });
  });

  app.post("/api/ai/config", requireAdminAal2, (req: AuthedRequest, res) => {
    const body = (req.body || {}) as Partial<AiRuntimeConfigRecord>;
    const db = readDb();
    const prev = db.aiConfig || getDefaultAiConfig();

    const primaryProvider =
      body.primaryProvider === "openai_compatible" ? "openai_compatible" : "gemini";
    const fallbackProvider =
      body.fallbackProvider === "gemini" || body.fallbackProvider === "openai_compatible"
        ? body.fallbackProvider
        : "none";
    const primaryModel =
      typeof body.primaryModel === "string" && body.primaryModel.trim()
        ? body.primaryModel.trim().slice(0, 100)
        : prev.primaryModel;
    const fallbackModel =
      typeof body.fallbackModel === "string"
        ? body.fallbackModel.trim().slice(0, 100)
        : prev.fallbackModel;
    const rateLimitPerMinute = Math.min(
      600,
      Math.max(1, Number(body.rateLimitPerMinute) || prev.rateLimitPerMinute)
    );
    const systemGuidanceNote =
      typeof body.systemGuidanceNote === "string"
        ? body.systemGuidanceNote.trim().slice(0, 1000)
        : prev.systemGuidanceNote;

    const updated: AiRuntimeConfigRecord = {
      id: "runtime",
      enabled: typeof body.enabled === "boolean" ? body.enabled : prev.enabled,
      primaryProvider,
      primaryModel,
      fallbackProvider,
      fallbackModel,
      rateLimitPerMinute,
      systemGuidanceNote,
      updatedByEmail: req.authUser?.email || "admin",
      updatedAt: new Date().toISOString(),
    };

    db.aiConfig = updated;
    writeDb(db);
    logAdminActivity(
      updated.updatedByEmail,
      "ai.config_updated",
      "ai_settings",
      "runtime",
      `Updated AI config: ${updated.primaryProvider}/${updated.primaryModel}, enabled=${updated.enabled}, rateLimit=${updated.rateLimitPerMinute}/min`
    );
    res.json({ config: updated });
  });

  app.get("/api/ai/metrics", requireAdminAal2, (_req, res) => {
    const db = readDb();
    const config = db.aiConfig || getDefaultAiConfig();
    const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
    const openaiConfigured = Boolean(process.env.OPENAI_API_KEY?.trim());
    const avgLatencyMs =
      aiMetrics.completedRequests > 0
        ? Math.round(aiMetrics.totalLatencyMs / aiMetrics.completedRequests)
        : 0;

    res.json({
      geminiConfigured,
      openaiConfigured,
      modelVersion: config.primaryModel || MARUTHAM_GEMINI_MODEL,
      config,
      avgLatencyMs,
      ...aiMetrics,
    });
  });

  app.get("/api/skywatch/telemetry", async (req, res) => {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      return res.status(400).json({ error: "Valid latitude and longitude coordinates are required." });
    }
    const sentinelConfigured = Boolean(
      process.env.SENTINEL_HUB_CLIENT_ID?.trim() && process.env.SENTINEL_HUB_CLIENT_SECRET?.trim()
    );

    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(
        String(lat)
      )}&longitude=${encodeURIComponent(
        String(lon)
      )}&hourly=soil_moisture_0_to_1cm,soil_moisture_1_to_3cm,soil_moisture_3_to_9cm,soil_moisture_9_to_27cm,soil_temperature_0cm,shortwave_radiation,et0_fao_evapotranspiration&forecast_days=2&timezone=auto`;

      const upstream = await fetch(url);
      if (!upstream.ok) {
        return res.status(502).json({ error: `Open-Meteo SkyWatch telemetry unavailable (${upstream.status}).` });
      }
      const data = (await upstream.json()) as {
        hourly?: {
          time?: string[];
          soil_moisture_0_to_1cm?: number[];
          soil_moisture_1_to_3cm?: number[];
          soil_moisture_3_to_9cm?: number[];
          soil_moisture_9_to_27cm?: number[];
          soil_temperature_0cm?: number[];
          shortwave_radiation?: number[];
          et0_fao_evapotranspiration?: number[];
        };
      };
      const times = data.hourly?.time || [];
      const points = times.slice(0, 24).map((t, idx) => ({
        time: t,
        surfaceMoistureM3: data.hourly?.soil_moisture_0_to_1cm?.[idx] ?? 0,
        shallowMoistureM3: data.hourly?.soil_moisture_1_to_3cm?.[idx] ?? 0,
        rootMoistureM3: data.hourly?.soil_moisture_3_to_9cm?.[idx] ?? 0,
        deepMoistureM3: data.hourly?.soil_moisture_9_to_27cm?.[idx] ?? 0,
        soilTempC: data.hourly?.soil_temperature_0cm?.[idx] ?? 0,
        solarRadiationWm2: data.hourly?.shortwave_radiation?.[idx] ?? 0,
        et0Mm: data.hourly?.et0_fao_evapotranspiration?.[idx] ?? 0,
      }));

      res.json({
        provider: "Open-Meteo Soil & Evapotranspiration Remote Telemetry",
        sentinelOpticalStatus: sentinelConfigured ? "Connected" : "Demo Mode",
        sentinelNotice: sentinelConfigured
          ? "Sentinel optical telemetry is connected."
          : "Optical satellite NDVI tiles are in standby on this demonstration server. Root-zone soil moisture, ET0 evapotranspiration, and solar irradiance below are live from Open-Meteo.",
        latitude: lat,
        longitude: lon,
        fetchedAt: new Date().toISOString(),
        points,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Failed to load SkyWatch soil/satellite telemetry.",
      });
    }
  });

  app.get("/api/mandi/live", async (req, res) => {
    const apiKey = process.env.AGMARKNET_API_KEY?.trim();
    if (!apiKey) {
      return res.json({
        configured: false,
        status: "Demo Fallback",
        provider: "AGMARKNET (data.gov.in)",
        notice:
          "Live external APMC gateway is in fallback mode. Displaying verified Mandi Market Prices curated in Firestore.",
        items: [],
      });
    }

    try {
      const stateFilter = typeof req.query.state === "string" ? req.query.state.trim() : "";
      const commodityFilter = typeof req.query.commodity === "string" ? req.query.commodity.trim() : "";
      const params = new URLSearchParams({
        "api-key": apiKey,
        format: "json",
        limit: "40",
      });
      if (stateFilter) params.set("filters[state]", stateFilter);
      if (commodityFilter) params.set("filters[commodity]", commodityFilter);

      const upstream = await fetch(
        `https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070?${params.toString()}`
      );
      if (!upstream.ok) {
        return res.status(502).json({
          configured: true,
          status: "Temporarily unavailable",
          provider: "AGMARKNET (data.gov.in)",
          error: `Upstream AGMARKNET request returned ${upstream.status}.`,
          items: [],
        });
      }
      const json = (await upstream.json()) as {
        records?: Array<Record<string, string>>;
      };
      const items = (json.records || []).map((r, i) => ({
        id: `agm-${i}-${r.market || "mkt"}`,
        commodity: r.commodity || "",
        variety: r.variety || "",
        state: r.state || "",
        district: r.district || "",
        market: r.market || "",
        unit: "Quintal",
        minPrice: Number(r.min_price) || 0,
        modalPrice: Number(r.modal_price) || 0,
        maxPrice: Number(r.max_price) || 0,
        arrivalDate: r.arrival_date || "",
      }));

      res.json({
        configured: true,
        status: "Connected",
        provider: "AGMARKNET (data.gov.in)",
        fetchedAt: new Date().toISOString(),
        items,
      });
    } catch (err) {
      res.status(502).json({
        configured: true,
        status: "Temporarily unavailable",
        provider: "AGMARKNET (data.gov.in)",
        error: err instanceof Error ? err.message : "AGMARKNET request failed.",
        items: [],
      });
    }
  });

  // ---------------------------------------------------------------------------
  // AUTH ROUTES (Preview mode / Server-verified auth; Supabase Auth handled via SDK + JWT)
  // ---------------------------------------------------------------------------
  app.post("/api/auth/console/bootstrap", (req, res) => {
    const { bootstrapPasscode } = req.body || {};
    const expectedPasscode = process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim();

    if (!expectedPasscode || typeof bootstrapPasscode !== "string" || !bootstrapPasscode.trim()) {
      recordShieldEvent({
        eventType: "unauthorized_admin_probe",
        severity: "high",
        sourceIp: getClientIp(req),
        targetPath: req.path,
        summary: "Blocked public attempt to invoke disabled admin bootstrap endpoint.",
        incrementBlocked: true,
      });
      return res.status(403).json({
        error: "Administrator bootstrap is disabled in public deployments.",
      });
    }

    const a = Buffer.from(bootstrapPasscode.trim());
    const b = Buffer.from(expectedPasscode);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      recordShieldEvent({
        eventType: "unauthorized_admin_probe",
        severity: "high",
        sourceIp: getClientIp(req),
        targetPath: req.path,
        summary: "Blocked admin bootstrap call with invalid setup passcode.",
        incrementBlocked: true,
      });
      return res.status(403).json({
        error: "Administrator bootstrap is disabled in public deployments.",
      });
    }

    const { email, password, fullName } = req.body || {};
    const db = readDb();
    const hasAdmin = db.users.some((u) => u.role === "admin" || u.role === "super_admin");
    if (hasAdmin) {
      return res.status(409).json({
        error: "An administrator account is already configured. Please sign in with your credentials.",
      });
    }

    if (typeof email !== "string" || !email.includes("@") || typeof password !== "string" || password.length < 8) {
      return res.status(400).json({
        error: "Valid admin email and password (minimum 8 characters) are required.",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const resolvedName =
      typeof fullName === "string" && fullName.trim() ? fullName.trim() : "MARUTHAM Administrator";
    const adminPermissions = [
      "datasets:manage",
      "schemes:manage",
      "content:manage",
      "users:manage",
      "admins:manage",
    ];

    const existingUser = db.users.find((u) => u.email.trim().toLowerCase() === normalizedEmail);
    let adminUser: UserRecord;
    if (existingUser) {
      existingUser.email = normalizedEmail;
      existingUser.passwordHash = hashPassword(password);
      existingUser.fullName = resolvedName;
      existingUser.role = "super_admin";
      existingUser.permissions = adminPermissions;
      adminUser = existingUser;
    } else {
      adminUser = {
        id: `usr-${crypto.randomUUID()}`,
        email: normalizedEmail,
        passwordHash: hashPassword(password),
        fullName: resolvedName,
        phone: "",
        district: "State HQ",
        state: "Tamil Nadu",
        primaryCrops: [],
        farmSizeAcres: 0,
        role: "super_admin",
        permissions: adminPermissions,
        createdAt: new Date().toISOString(),
      };
      db.users.push(adminUser);
    }

    writeDb(db);
    logAdminActivity(normalizedEmail, "admin.claimed", "user", adminUser.id, "Initial administrator account initialized");

    const token = signSessionToken({
      id: adminUser.id,
      email: adminUser.email,
      role: adminUser.role,
      exp: Date.now() + 12 * 60 * 60 * 1000,
    });

    res.status(201).json({
      token,
      user: {
        id: adminUser.id,
        email: adminUser.email,
        fullName: adminUser.fullName,
        role: adminUser.role,
        permissions: adminUser.permissions,
      },
    });
  });

  app.post("/api/auth/login", (req, res) => {
    const { email, password, portal } = req.body || {};
    if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
      return res.status(400).json({ error: "Email address and password are required." });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const loginBucketKey = `login:${getClientIp(req)}::${normalizedEmail.slice(0, 80)}`;
    const preLock = checkLockoutStatus(loginBucketKey);
    if (preLock.locked) {
      res.setHeader("Retry-After", String(preLock.retryAfterSec));
      return res.status(423).json({
        error: `Too many failed sign-in attempts. Temporary lockout active for ${Math.ceil(
          preLock.retryAfterSec / 60
        )} minute(s).`,
        lockedUntil: preLock.lockedUntil,
        retryAfterSec: preLock.retryAfterSec,
      });
    }

    const envPasscode = process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim();

    if (
      portal === "admin" &&
      envPasscode &&
      normalizedEmail === BOOTSTRAP_ADMIN_EMAIL &&
      Buffer.byteLength(password) === Buffer.byteLength(envPasscode) &&
      crypto.timingSafeEqual(Buffer.from(password), Buffer.from(envPasscode))
    ) {
      clearLockoutBucket(loginBucketKey);
      const token = signSessionToken({
        id: "env-admin",
        email: normalizedEmail,
        role: "super_admin",
        exp: Date.now() + 12 * 60 * 60 * 1000,
      });
      return res.json({
        token,
        user: {
          id: "env-admin",
          email: normalizedEmail,
          fullName: "Platform Administrator",
          role: "super_admin",
          permissions: ["datasets:manage", "schemes:manage", "content:manage", "users:manage", "admins:manage"],
        },
      });
    }

    const db = readDb();
    const matchingUsers = db.users.filter((u) => u.email.trim().toLowerCase() === normalizedEmail);
    const orderedUsers =
      portal === "admin"
        ? [...matchingUsers].sort((a, b) => {
            const rank = (r: UserRecord["role"]) => (r === "super_admin" ? 3 : r === "admin" ? 2 : 1);
            return rank(b.role) - rank(a.role);
          })
        : matchingUsers;

    const user = orderedUsers.find((u) => verifyPassword(password, u.passwordHash));
    if (!user) {
      const failState = recordFailedLoginAttempt(req, normalizedEmail);
      if (failState.locked) {
        res.setHeader("Retry-After", String(failState.retryAfterSec));
        return res.status(423).json({
          error: "Too many failed sign-in attempts. Account login is temporarily locked for 15 minutes.",
          lockedUntil: failState.lockedUntil,
          retryAfterSec: failState.retryAfterSec,
        });
      }
      return res.status(401).json({ error: "Invalid email address or password." });
    }

    if (user.accountStatus === "disabled") {
      return res.status(403).json({
        error: "This account has been suspended by an administrator.",
      });
    }

    if (portal === "admin" && user.role !== "admin" && user.role !== "super_admin") {
      return res.status(403).json({
        error: "Access denied. This account has farmer permissions and cannot open the administrator console.",
      });
    }

    clearLockoutBucket(loginBucketKey);

    const token = signSessionToken({
      id: user.id,
      email: user.email,
      role: user.role,
      exp: Date.now() + 12 * 60 * 60 * 1000,
    });

    if (user.role === "admin" || user.role === "super_admin") {
      logAdminActivity(user.email, "admin.login", "session", user.id, "Administrator signed in");
    }

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        permissions: user.permissions,
        district: user.district,
        state: user.state,
      },
    });
  });

  app.post("/api/auth/resolve-identifier", async (req, res) => {
    const rawIdentifier = typeof req.body?.identifier === "string" ? req.body.identifier.trim() : "";
    if (!rawIdentifier) {
      return res.status(400).json({ error: "Please enter an email address or mobile number." });
    }
    if (rawIdentifier.includes("@")) {
      return res.json({ found: true, email: rawIdentifier.toLowerCase() });
    }

    const digits = rawIdentifier.replace(/\D/g, "");
    const tail10 = digits.length >= 10 ? digits.slice(-10) : digits;
    if (tail10.length < 7) {
      return res.status(400).json({ error: "Please enter a valid 10-digit mobile number or email address." });
    }

    const db = readDb();
    const localMatch = db.users.find((u) => {
      const uDigits = (u.phone || "").replace(/\D/g, "");
      if (!uDigits) return false;
      const uTail10 = uDigits.length >= 10 ? uDigits.slice(-10) : uDigits;
      return uTail10 === tail10;
    });
    if (localMatch?.email) {
      return res.json({ found: true, email: localMatch.email.toLowerCase() });
    }

    if (supabaseServerAdmin) {
      try {
        const { data } = await supabaseServerAdmin
          .from("profiles")
          .select("email, phone")
          .ilike("phone", `%${tail10}`)
          .limit(1);
        const match = Array.isArray(data) ? data[0] : null;
        if (match?.email) {
          return res.json({ found: true, email: String(match.email).trim().toLowerCase() });
        }
      } catch {
        // non-fatal Supabase lookup fallback
      }
    }

    return res.status(404).json({
      found: false,
      error: "No account matched that mobile number. Please sign in with your registered email address.",
    });
  });

  app.post("/api/auth/sync-phone-directory", requireAuth, (req: AuthedRequest, res) => {
    const authUser = req.authUser;
    if (!authUser?.email) {
      return res.status(401).json({ error: "Authentication required." });
    }
    const phone = typeof req.body?.phone === "string" ? req.body.phone.trim().slice(0, 32) : "";
    const fullName = typeof req.body?.fullName === "string" ? req.body.fullName.trim().slice(0, 120) : authUser.fullName;
    const state = typeof req.body?.state === "string" ? req.body.state.trim().slice(0, 100) : "";
    const district = typeof req.body?.district === "string" ? req.body.district.trim().slice(0, 100) : "";
    const farmSizeAcres = Number(req.body?.farmSizeAcres) || 0;
    const primaryCrops = Array.isArray(req.body?.primaryCrops)
      ? req.body.primaryCrops.map(String).slice(0, 20)
      : [];

    const normalizedEmail = authUser.email.trim().toLowerCase();
    const db = readDb();
    const existing = db.users.find((u) => u.email.trim().toLowerCase() === normalizedEmail);
    if (existing) {
      if (phone) existing.phone = phone;
      if (fullName) existing.fullName = fullName;
      if (state) existing.state = state;
      if (district) existing.district = district;
      if (farmSizeAcres > 0) existing.farmSizeAcres = farmSizeAcres;
      if (primaryCrops.length > 0) existing.primaryCrops = primaryCrops;
    } else {
      db.users.push({
        id: authUser.id,
        email: normalizedEmail,
        passwordHash: "",
        fullName: fullName || "MARUTHAM Farmer",
        phone,
        district,
        state,
        primaryCrops,
        farmSizeAcres,
        role: authUser.role || "farmer",
        permissions: authUser.permissions || ["farmer:read", "farmer:write_own"],
        createdAt: new Date().toISOString(),
      });
    }
    writeDb(db);
    res.json({ ok: true });
  });

  app.post("/api/auth/preferred-language", requireAuth, async (req: AuthedRequest, res) => {
    const authUser = req.authUser;
    if (!authUser?.id) {
      return res.status(401).json({ error: "Authentication required." });
    }
    const language =
      typeof req.body?.language === "string" && req.body.language.trim()
        ? req.body.language.trim().slice(0, 40)
        : "English";

    if (SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY) {
      try {
        await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(authUser.id)}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            apikey: SUPABASE_SERVICE_ROLE_KEY,
            Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
            Prefer: "return=minimal",
          },
          body: JSON.stringify({ preferred_language: language }),
        });
      } catch {
        // non-fatal
      }
    }

    const db = readDb();
    if (!db.smartDataProfiles) db.smartDataProfiles = {};
    if (db.smartDataProfiles[authUser.id]) {
      db.smartDataProfiles[authUser.id].language = language;
      db.smartDataProfiles[authUser.id].updatedAt = new Date().toISOString();
      writeDb(db);
    }

    res.json({ ok: true, preferredLanguage: language });
  });

  app.get("/api/i18n/config", (_req, res) => {
    const db = readDb();
    res.json({
      enabledLanguages: db.i18nConfig?.enabledLanguages || [
        "English",
        "Tamil",
        "Hindi",
        "Telugu",
        "Kannada",
        "Malayalam",
        "Marathi",
        "Bengali",
        "Punjabi",
        "Gujarati",
        "Assamese",
        "Odia",
      ],
      overrides: db.i18nConfig?.overrides || {},
      customKeys: db.i18nConfig?.customKeys || [],
      updatedAt: db.i18nConfig?.updatedAt || new Date().toISOString(),
    });
  });

  app.put("/api/console/i18n/languages", requireAdminAal2, (req: AuthedRequest, res) => {
    const incoming = Array.isArray(req.body?.enabledLanguages)
      ? req.body.enabledLanguages.map(String).map((s: string) => s.trim()).filter(Boolean)
      : [];
    if (incoming.length === 0) {
      return res.status(400).json({ error: "At least one language must remain enabled." });
    }
    if (!incoming.includes("English")) {
      incoming.unshift("English");
    }
    const db = readDb();
    const prev = db.i18nConfig?.enabledLanguages || [];
    if (!db.i18nConfig) {
      db.i18nConfig = {
        enabledLanguages: incoming,
        overrides: {},
        customKeys: [],
        updatedAt: new Date().toISOString(),
      };
    } else {
      db.i18nConfig.enabledLanguages = Array.from(new Set(incoming));
      db.i18nConfig.updatedAt = new Date().toISOString();
      db.i18nConfig.updatedBy = req.authUser?.email || "admin";
    }
    writeDb(db);

    appendImmutableAuditLog({
      admin_id: req.authUser?.id || "admin",
      admin_email: req.authUser?.email || "admin",
      action: "i18n.languages_updated",
      target_table: "i18n_config",
      target_id: "enabledLanguages",
      payload_diff: { before: prev, after: db.i18nConfig.enabledLanguages },
      ip_address: req.ip || null,
      auth_assurance: "aal2",
    });

    res.json({ ok: true, i18nConfig: db.i18nConfig });
  });

  app.put("/api/console/i18n/translations", requireAdminAal2, (req: AuthedRequest, res) => {
    const { language, key, value, customKeyMeta } = req.body || {};
    if (typeof language !== "string" || !language.trim() || typeof key !== "string" || !key.trim()) {
      return res.status(400).json({ error: "language and key are required." });
    }
    if (typeof value !== "string") {
      return res.status(400).json({ error: "value must be a string." });
    }
    const cleanLang = language.trim().slice(0, 40);
    const cleanKey = key.trim().slice(0, 120);
    const cleanVal = value.trim().slice(0, 2000);

    const db = readDb();
    if (!db.i18nConfig) {
      db.i18nConfig = {
        enabledLanguages: [
          "English",
          "Tamil",
          "Hindi",
          "Telugu",
          "Kannada",
          "Malayalam",
          "Marathi",
          "Bengali",
          "Punjabi",
          "Gujarati",
          "Assamese",
          "Odia",
        ],
        overrides: {},
        customKeys: [],
        updatedAt: new Date().toISOString(),
      };
    }
    if (!db.i18nConfig.overrides[cleanLang]) {
      db.i18nConfig.overrides[cleanLang] = {};
    }
    const beforeVal = db.i18nConfig.overrides[cleanLang][cleanKey] || null;
    if (cleanVal) {
      db.i18nConfig.overrides[cleanLang][cleanKey] = cleanVal;
    } else {
      delete db.i18nConfig.overrides[cleanLang][cleanKey];
    }

    if (customKeyMeta && typeof customKeyMeta === "object") {
      const existingIdx = db.i18nConfig.customKeys.findIndex((c) => c.key === cleanKey);
      const enVal =
        typeof customKeyMeta.en === "string" && customKeyMeta.en.trim()
          ? customKeyMeta.en.trim().slice(0, 1000)
          : cleanVal || cleanKey;
      const desc =
        typeof customKeyMeta.description === "string"
          ? customKeyMeta.description.trim().slice(0, 300)
          : "";
      const nextEntry = {
        key: cleanKey,
        description: desc,
        en: enVal,
        createdAt:
          existingIdx >= 0
            ? db.i18nConfig.customKeys[existingIdx].createdAt
            : new Date().toISOString(),
        updatedBy: req.authUser?.email || "admin",
      };
      if (existingIdx >= 0) {
        db.i18nConfig.customKeys[existingIdx] = nextEntry;
      } else {
        db.i18nConfig.customKeys.push(nextEntry);
      }
    }

    db.i18nConfig.updatedAt = new Date().toISOString();
    db.i18nConfig.updatedBy = req.authUser?.email || "admin";
    writeDb(db);

    appendImmutableAuditLog({
      admin_id: req.authUser?.id || "admin",
      admin_email: req.authUser?.email || "admin",
      action: "i18n.translation_updated",
      target_table: "i18n_config",
      target_id: `${cleanLang}:${cleanKey}`,
      payload_diff: { before: beforeVal, after: cleanVal || null },
      ip_address: req.ip || null,
      auth_assurance: "aal2",
    });

    res.json({ ok: true, i18nConfig: db.i18nConfig });
  });

  app.post("/api/auth/register", (req, res) => {
    const { email, password, fullName, phone, district, state, farmSizeAcres, primaryCrops } = req.body || {};
    if (typeof email !== "string" || !email.includes("@") || typeof password !== "string" || password.length < 6) {
      return res.status(400).json({ error: "Valid email and password (min 6 characters) are required." });
    }
    const db = readDb();
    const normalizedEmail = email.trim().toLowerCase();
    if (db.users.some((u) => u.email.trim().toLowerCase() === normalizedEmail)) {
      return res.status(409).json({ error: "An account with this email already exists." });
    }

    const farmerUser: UserRecord = {
      id: `usr-${crypto.randomUUID()}`,
      email: normalizedEmail,
      passwordHash: hashPassword(password),
      fullName: typeof fullName === "string" && fullName.trim() ? fullName.trim() : "MARUTHAM Farmer",
      phone: typeof phone === "string" ? phone.trim() : "",
      district: typeof district === "string" ? district.trim() : "",
      state: typeof state === "string" ? state.trim() : "",
      primaryCrops: Array.isArray(primaryCrops) ? primaryCrops.map(String).slice(0, 20) : [],
      farmSizeAcres: Number(farmSizeAcres) || 0,
      role: "farmer",
      permissions: ["farmer:read", "farmer:write_own"],
      createdAt: new Date().toISOString(),
    };

    db.users.push(farmerUser);
    writeDb(db);

    const token = signSessionToken({
      id: farmerUser.id,
      email: farmerUser.email,
      role: farmerUser.role,
      exp: Date.now() + 24 * 60 * 60 * 1000,
    });

    res.status(201).json({
      token,
      user: {
        id: farmerUser.id,
        email: farmerUser.email,
        fullName: farmerUser.fullName,
        role: farmerUser.role,
        permissions: farmerUser.permissions,
        district: farmerUser.district,
        state: farmerUser.state,
      },
    });
  });

  app.post("/api/auth/forgot-password", (req, res) => {
    const { email } = req.body || {};
    if (typeof email !== "string" || !email.includes("@")) {
      return res.status(400).json({ error: "Please enter a valid email address." });
    }
    const normalizedEmail = email.trim().toLowerCase();
    const db = readDb();
    const user = db.users.find((u) => u.email.trim().toLowerCase() === normalizedEmail);
    if (!user) {
      // Do not enumerate accounts; return neutral confirmation
      return res.json({
        message: "If an account exists for that email, password recovery instructions have been prepared.",
      });
    }
    const resetToken = crypto.randomBytes(6).toString("hex").toUpperCase();
    db.passwordResets = db.passwordResets.filter((r) => r.email !== normalizedEmail);
    db.passwordResets.push({
      email: normalizedEmail,
      token: resetToken,
      expiresAt: Date.now() + 15 * 60 * 1000,
    });
    writeDb(db);
    res.json({
      message: "If an account exists for that email, recovery instructions have been prepared. Use the verified email or mobile OTP reset flow.",
    });
  });

  app.post("/api/auth/reset-password", (req, res) => {
    const { email, code, newPassword } = req.body || {};
    if (
      typeof email !== "string" ||
      typeof code !== "string" ||
      typeof newPassword !== "string" ||
      newPassword.length < 8
    ) {
      return res.status(400).json({ error: "Email, verification code, and a new password (8+ chars) are required." });
    }
    const normalizedEmail = email.trim().toLowerCase();
    const db = readDb();
    const resetEntry = db.passwordResets.find(
      (r) => r.email === normalizedEmail && r.token === code.trim().toUpperCase() && r.expiresAt > Date.now()
    );
    if (!resetEntry) {
      return res.status(400).json({ error: "Invalid or expired recovery verification code." });
    }
    const matchingUsers = db.users.filter((u) => u.email.trim().toLowerCase() === normalizedEmail);
    if (matchingUsers.length === 0) {
      return res.status(404).json({ error: "Account not found." });
    }
    const nextHash = hashPassword(newPassword);
    for (const u of matchingUsers) {
      u.passwordHash = nextHash;
    }
    db.passwordResets = db.passwordResets.filter((r) => r.email !== normalizedEmail);
    writeDb(db);
    res.json({ message: "Password updated successfully. You can now sign in." });
  });

  // ---------------------------------------------------------------------------
  // PHONE OTP PASSWORD RECOVERY ENDPOINTS
  // ---------------------------------------------------------------------------
  app.get("/api/auth/phone/status", async (_req, res) => {
    const hasTwilio = Boolean(
      process.env.TWILIO_ACCOUNT_SID?.trim() && process.env.TWILIO_AUTH_TOKEN?.trim()
    );
    const hasFast2sms = Boolean(process.env.FAST2SMS_API_KEY?.trim());
    const hasMsg91 = Boolean(process.env.MSG91_AUTH_KEY?.trim());
    let supabasePhoneEnabled = false;

    if (SUPABASE_URL) {
      try {
        const testRes = await fetch(`${SUPABASE_URL}/auth/v1/settings`, {
          headers: { apikey: process.env.VITE_SUPABASE_ANON_KEY || "" },
        });
        if (testRes.ok) {
          const cfg = (await testRes.json()) as { external?: { phone?: boolean } };
          supabasePhoneEnabled = Boolean(cfg.external?.phone);
        }
      } catch {
        // non-fatal
      }
    }

    res.json({
      supabasePhoneEnabled,
      hasServerSmsGateway: hasTwilio || hasFast2sms || hasMsg91,
      gatewayConfigured: supabasePhoneEnabled || hasTwilio || hasFast2sms || hasMsg91,
    });
  });

  app.post("/api/auth/phone/send-otp", async (req, res) => {
    const { phone, countryCode } = req.body || {};
    if (typeof phone !== "string" || !phone.trim()) {
      return res.status(400).json({ error: "Please enter your registered mobile number." });
    }
    const result = await requestPhoneOtp(phone, typeof countryCode === "string" ? countryCode : "+91");
    if (!result.ok) {
      return res.status(400).json(result);
    }
    return res.json(result);
  });

  app.post("/api/auth/phone/verify-otp", async (req, res) => {
    const { phone, code } = req.body || {};
    if (typeof phone !== "string" || typeof code !== "string" || !phone.trim() || !code.trim()) {
      return res.status(400).json({ error: "Mobile number and 6-digit verification code are required." });
    }
    const result = await verifyPhoneOtp(phone, code);
    if (!result.ok) {
      return res.status(400).json(result);
    }
    return res.json(result);
  });

  app.post("/api/auth/phone/reset-password", async (req, res) => {
    const { resetSessionToken, newPassword, confirmPassword } = req.body || {};
    if (!resetSessionToken || typeof resetSessionToken !== "string") {
      return res.status(401).json({
        error: "Verification session missing or expired. Please verify your mobile number again.",
      });
    }
    const result = await resetPasswordWithVerifiedToken(
      resetSessionToken,
      String(newPassword || ""),
      String(confirmPassword || "")
    );
    if (!result.ok) {
      return res.status(400).json(result);
    }
    return res.json(result);
  });

  app.get("/api/auth/me", async (req, res) => {
    const user = await resolveAuthUser(req);
    if (!user) {
      return res.status(401).json({ error: "Not signed in" });
    }
    res.json({ user });
  });

  // ---------------------------------------------------------------------------
  // PUBLIC FARMER READ ROUTES & INTERACTIVE TOOLS
  // ---------------------------------------------------------------------------
  app.get("/api/dataset-categories", (_req, res) => {
    const db = readDb();
    res.json(db.datasetCategories);
  });

  app.get("/api/datasets", (req, res) => {
    const db = readDb();
    const moduleFilter = typeof req.query.module === "string" ? req.query.module : "";
    const categoryFilter = typeof req.query.category === "string" ? req.query.category : "";
    let list = db.datasets.filter((d) => d.processingStatus !== "replaced");
    if (moduleFilter) {
      list = list.filter((d) => d.targetModule.toLowerCase() === moduleFilter.toLowerCase());
    }
    if (categoryFilter) {
      list = list.filter((d) => d.categorySlug === categoryFilter);
    }
    res.json(
      list.map(({ uploadedBy: _u, storagePath: _sp, ...safeDataset }) => safeDataset)
    );
  });

  app.get("/api/datasets/:id/file", async (req: AuthedRequest, res) => {
    const db = readDb();
    const dataset = db.datasets.find((d) => d.id === req.params.id);
    if (!dataset) return res.status(404).json({ error: "Dataset not found" });

    // Require admin for raw archive/CSV downloads; allow image preview if image
    const isImage = ["jpg", "jpeg", "png", "webp"].includes(dataset.fileType.toLowerCase());
    if (!isImage) {
      const user = await resolveAuthUser(req);
      if (!user || (user.role !== "admin" && user.role !== "super_admin")) {
        return res.status(403).json({ error: "Administrator authorization required to download raw datasets." });
      }
    }

    try {
      const fullPath = resolveConfinedPath(UPLOADS_DIR, dataset.storagePath);
      if (!fs.existsSync(fullPath)) {
        return res.status(404).json({ error: "Stored dataset file not found on server" });
      }
      res.setHeader("Content-Type", dataset.mimeType || "application/octet-stream");
      res.setHeader("Content-Disposition", `inline; filename="${sanitizeSafeFileName(dataset.fileName)}"`);
      fs.createReadStream(fullPath).pipe(res);
    } catch {
      res.status(400).json({ error: "Invalid dataset storage path" });
    }
  });

  app.get("/api/schemes", (_req, res) => {
    const db = readDb();
    res.json(db.schemes.filter((s) => s.isActive));
  });

  app.get("/api/schemes/:id/document", (req, res) => {
    const db = readDb();
    const scheme = db.schemes.find((s) => s.id === req.params.id);
    if (!scheme || !scheme.documentStoragePath) {
      return res.status(404).json({ error: "Scheme document not found" });
    }
    try {
      const fullPath = resolveConfinedPath(SCHEME_DOCS_DIR, scheme.documentStoragePath);
      if (!fs.existsSync(fullPath)) {
        return res.status(404).json({ error: "Document file missing" });
      }
      res.download(fullPath, scheme.documentFileName || "scheme-document.pdf");
    } catch {
      res.status(400).json({ error: "Invalid document path" });
    }
  });

  app.get("/api/crops", (_req, res) => {
    res.json(readDb().crops);
  });

  app.get("/api/diseases", (_req, res) => {
    res.json(readDb().diseases);
  });

  app.get("/api/marketplace", (_req, res) => {
    const db = readDb();
    res.json({
      categories: db.marketplaceCategories,
      listings: db.marketplaceListings.filter((l) => l.status === "active"),
    });
  });

  app.post("/api/marketplace", requireAuth, (req: AuthedRequest, res) => {
    const { title, category, priceInr, unit, quantityAvailable, location, sellerName, sellerContact, description } =
      req.body || {};
    if (!title || !category || !priceInr || !unit || !location || !sellerName || !sellerContact) {
      return res.status(400).json({ error: "Please fill in all required listing fields." });
    }
    const db = readDb();
    const newListing = {
      id: `mkt-${crypto.randomUUID()}`,
      ownerUid: req.authUser!.id,
      title: String(title).trim().slice(0, 160),
      category: String(category).trim().slice(0, 80),
      priceInr: Math.max(0, Number(priceInr) || 0),
      unit: String(unit).trim().slice(0, 40),
      quantityAvailable: Math.max(1, Number(quantityAvailable) || 1),
      location: String(location).trim().slice(0, 120),
      sellerName: String(sellerName).trim().slice(0, 120),
      sellerContact: String(sellerContact).trim().slice(0, 60),
      description: String(description || "").trim().slice(0, 1000),
      status: "active" as const,
      createdAt: new Date().toISOString(),
    };
    db.marketplaceListings.unshift(newListing);
    writeDb(db);
    res.status(201).json(newListing);
  });

  // Farm Management (Plots — Authenticated & Owner-Scoped)
  app.get("/api/farm-plots", requireAuth, (req: AuthedRequest, res) => {
    const isAdminUser = req.authUser!.role === "admin" || req.authUser!.role === "super_admin";
    const plots = readDb().farmPlots.filter(
      (p) => isAdminUser || p.ownerUid === req.authUser!.id
    );
    res.json(plots);
  });

  app.post("/api/farm-plots", requireAuth, (req: AuthedRequest, res) => {
    const { plotName, cropName, areaAcres, sowingDate, soilType, irrigationType, stage, notes } = req.body || {};
    if (!plotName || !cropName || !areaAcres) {
      return res.status(400).json({ error: "Plot name, crop, and area (acres) are required." });
    }
    const db = readDb();
    const plot = {
      id: `plot-${crypto.randomUUID()}`,
      ownerUid: req.authUser!.id,
      plotName: String(plotName).trim().slice(0, 120),
      cropName: String(cropName).trim().slice(0, 100),
      areaAcres: Math.max(0, Number(areaAcres) || 0),
      sowingDate: String(sowingDate || new Date().toISOString().slice(0, 10)).slice(0, 30),
      soilType: String(soilType || "Loamy").trim().slice(0, 80),
      irrigationType: String(irrigationType || "Drip").trim().slice(0, 80),
      stage: String(stage || "Vegetative").trim().slice(0, 80),
      notes: String(notes || "").trim().slice(0, 600),
    };
    db.farmPlots.unshift(plot);
    writeDb(db);
    res.status(201).json(plot);
  });

  app.delete("/api/farm-plots/:id", requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const isAdminUser = req.authUser!.role === "admin" || req.authUser!.role === "super_admin";
    const target = db.farmPlots.find((p) => p.id === req.params.id);
    if (!target) {
      return res.status(404).json({ error: "Plot not found." });
    }
    if (!isAdminUser && target.ownerUid !== req.authUser!.id) {
      return res.status(403).json({ error: "Access denied. You can only delete your own farm plots." });
    }
    db.farmPlots = db.farmPlots.filter((p) => p.id !== req.params.id);
    writeDb(db);
    res.json({ ok: true });
  });

  // Farm Expenses & Profit Tracker (Authenticated & Owner-Scoped)
  app.get("/api/expenses", requireAuth, (req: AuthedRequest, res) => {
    const isAdminUser = req.authUser!.role === "admin" || req.authUser!.role === "super_admin";
    const items = readDb().expenses.filter(
      (e) => isAdminUser || e.ownerUid === req.authUser!.id
    );
    res.json(items);
  });

  app.post("/api/expenses", requireAuth, (req: AuthedRequest, res) => {
    const { date, cropName, type, category, amountInr, notes } = req.body || {};
    if (!cropName || !type || !category || !amountInr) {
      return res.status(400).json({ error: "Crop, entry type, category, and amount are required." });
    }
    const db = readDb();
    const item = {
      id: `exp-${crypto.randomUUID()}`,
      ownerUid: req.authUser!.id,
      date: String(date || new Date().toISOString().slice(0, 10)).slice(0, 30),
      cropName: String(cropName).trim().slice(0, 100),
      type: type === "income" ? ("income" as const) : ("expense" as const),
      category: String(category).trim().slice(0, 100),
      amountInr: Math.max(0, Number(amountInr) || 0),
      notes: String(notes || "").trim().slice(0, 600),
    };
    db.expenses.unshift(item);
    writeDb(db);
    res.status(201).json(item);
  });

  app.delete("/api/expenses/:id", requireAuth, (req: AuthedRequest, res) => {
    const db = readDb();
    const isAdminUser = req.authUser!.role === "admin" || req.authUser!.role === "super_admin";
    const target = db.expenses.find((e) => e.id === req.params.id);
    if (!target) {
      return res.status(404).json({ error: "Expense entry not found." });
    }
    if (!isAdminUser && target.ownerUid !== req.authUser!.id) {
      return res.status(403).json({ error: "Access denied. You can only delete your own ledger entries." });
    }
    db.expenses = db.expenses.filter((e) => e.id !== req.params.id);
    writeDb(db);
    res.json({ ok: true });
  });

  // Farmer Community (Public read; authenticated writes)
  app.get("/api/community", (_req, res) => {
    res.json(readDb().communityPosts);
  });

  app.post("/api/community", requireAuth, (req: AuthedRequest, res) => {
    const { authorName, district, cropTag, title, body } = req.body || {};
    if (!title || !body) {
      return res.status(400).json({ error: "Title and post message are required." });
    }
    const db = readDb();
    const post = {
      id: `post-${crypto.randomUUID()}`,
      authorUid: req.authUser!.id,
      authorName: String(authorName || req.authUser!.fullName || "Farmer").trim().slice(0, 100),
      district: String(district || "Tamil Nadu").trim().slice(0, 100),
      cropTag: String(cropTag || "General").trim().slice(0, 80),
      title: String(title).trim().slice(0, 180),
      body: String(body).trim().slice(0, 3000),
      replies: [],
      createdAt: new Date().toISOString(),
    };
    db.communityPosts.unshift(post);
    writeDb(db);
    res.status(201).json(post);
  });

  app.post("/api/community/:id/reply", requireAuth, (req: AuthedRequest, res) => {
    const { author, text } = req.body || {};
    if (!text) {
      return res.status(400).json({ error: "Reply text is required." });
    }
    const db = readDb();
    const post = db.communityPosts.find((p) => p.id === req.params.id);
    if (!post) return res.status(404).json({ error: "Post not found" });
    post.replies.push({
      id: `rep-${crypto.randomUUID()}`,
      author: String(author || req.authUser!.fullName || "Farmer").trim().slice(0, 100),
      text: String(text).trim().slice(0, 1500),
      createdAt: new Date().toISOString(),
    });
    writeDb(db);
    res.status(201).json(post);
  });

  // Expert Connect (Public read; authenticated submit)
  app.get("/api/expert-questions", (_req, res) => {
    res.json(readDb().expertQuestions);
  });

  app.post("/api/expert-questions", requireAuth, (req: AuthedRequest, res) => {
    const { farmerName, crop, district, question } = req.body || {};
    if (!crop || !question) {
      return res.status(400).json({ error: "Crop and question are required." });
    }
    const db = readDb();
    const entry = {
      id: `expq-${crypto.randomUUID()}`,
      farmerUid: req.authUser!.id,
      farmerName: String(farmerName || req.authUser!.fullName || "Farmer").trim().slice(0, 100),
      crop: String(crop).trim().slice(0, 100),
      district: String(district || "General").trim().slice(0, 100),
      question: String(question).trim().slice(0, 1500),
      expertName: "Assigned Krishi Vigyan Kendra Specialist",
      status: "Open" as const,
      answer: "",
      createdAt: new Date().toISOString(),
    };
    db.expertQuestions.unshift(entry);
    writeDb(db);
    res.status(201).json(entry);
  });

  // ---------------------------------------------------------------------------
  // AI ROUTES (Server-side Gemini SDK grounded with live Firestore & Admin datasets)
  // ---------------------------------------------------------------------------
  app.post("/api/ai/crop-doctor", async (req, res) => {
    const caller = await resolveAuthUser(req);
    const demoQuota = checkPublicDemoAiQuota(req, Boolean(caller));
    if (!demoQuota.allowed) {
      aiMetrics.rateLimitedCount += 1;
      recordAiErrorLog("/api/ai/crop-doctor", 429, "Public demo quota exceeded");
      res.setHeader("Retry-After", String(demoQuota.retryAfterSec));
      return res.status(429).json({
        error: demoQuota.reason,
        demoQuotaReached: true,
      });
    }
    const perMinRate = checkAiRateLimit(req, (readDb().aiConfig || getDefaultAiConfig()).rateLimitPerMinute);
    if (!perMinRate.allowed) {
      recordAiErrorLog("/api/ai/crop-doctor", 429, "Rate limit exceeded");
      res.setHeader("Retry-After", String(perMinRate.retryAfterSec));
      return res.status(429).json({
        error: `Too many requests. Please wait ${perMinRate.retryAfterSec} seconds and try again.`,
      });
    }
    aiMetrics.cropDoctorCalls += 1;
    aiMetrics.lastCropDoctorCallAt = new Date().toISOString();
    try {
      const {
        images,
        imageBase64,
        mimeType,
        cropName,
        growthStage,
        state,
        district,
        symptoms,
        language,
        datasetContext,
        groundedDatasetMeta,
      } = req.body || {};

      const validatedImages: Array<{ imageBase64: string; mimeType: string }> = [];
      if (Array.isArray(images)) {
        for (const item of images.slice(0, 4)) {
          if (!item || typeof item !== "object") continue;
          const b64 = typeof item.imageBase64 === "string" ? item.imageBase64.trim() : "";
          const mime = typeof item.mimeType === "string" ? item.mimeType.trim().toLowerCase() : "";
          if (!b64 || !mime) continue;
          if (!ALLOWED_CROP_IMAGE_MIMES.has(mime)) {
            return res.status(400).json({
              error: `Unsupported image MIME type "${mime}". Allowed formats: JPG, PNG, WEBP.`,
            });
          }
          const decodedBytes = Buffer.byteLength(b64, "base64");
          if (decodedBytes > MAX_CROP_IMAGE_BYTES) {
            return res.status(400).json({
              error: "One of the uploaded photos exceeds the 10 MB size limit.",
            });
          }
          const imgBuf = Buffer.from(b64, "base64");
          const imgExt = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
          const magicCheck = inspectUploadBufferMagicBytes(imgBuf, imgExt);
          if (!magicCheck.valid) {
            recordShieldEvent({
              eventType: "malicious_upload",
              severity: "high",
              sourceIp: getClientIp(req),
              targetPath: "/api/ai/crop-doctor",
              actorHint: caller?.email,
              summary: magicCheck.reason || "Blocked invalid image signature on Crop Doctor.",
              incrementBlocked: true,
            });
            return res.status(400).json({ error: magicCheck.reason || "Invalid image file signature." });
          }
          validatedImages.push({ imageBase64: b64, mimeType: mime === "image/jpg" ? "image/jpeg" : mime });
        }
      } else if (typeof imageBase64 === "string" && imageBase64.trim()) {
        const mime = typeof mimeType === "string" ? mimeType.trim().toLowerCase() : "image/jpeg";
        if (!ALLOWED_CROP_IMAGE_MIMES.has(mime)) {
          return res.status(400).json({
            error: `Unsupported image MIME type "${mime}". Allowed formats: JPG, PNG, WEBP.`,
          });
        }
        const decodedBytes = Buffer.byteLength(imageBase64.trim(), "base64");
        if (decodedBytes > MAX_CROP_IMAGE_BYTES) {
          return res.status(400).json({
            error: "Uploaded photo exceeds the 10 MB size limit.",
          });
        }
        const imgBuf = Buffer.from(imageBase64.trim(), "base64");
        const imgExt = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
        const magicCheck = inspectUploadBufferMagicBytes(imgBuf, imgExt);
        if (!magicCheck.valid) {
          recordShieldEvent({
            eventType: "malicious_upload",
            severity: "high",
            sourceIp: getClientIp(req),
            targetPath: "/api/ai/crop-doctor",
            actorHint: caller?.email,
            summary: magicCheck.reason || "Blocked invalid image signature on Crop Doctor.",
            incrementBlocked: true,
          });
          return res.status(400).json({ error: magicCheck.reason || "Invalid image file signature." });
        }
        validatedImages.push({
          imageBase64: imageBase64.trim(),
          mimeType: mime === "image/jpg" ? "image/jpeg" : mime,
        });
      }

      if (validatedImages.length === 0 && (!symptoms || typeof symptoms !== "string" || !symptoms.trim())) {
        return res.status(400).json({
          error: "Please upload at least one crop photo or describe the visible symptoms.",
        });
      }

      const db = readDb();
      const diseaseDatasets = db.datasets.filter(
        (d) =>
          (d.categorySlug === "crop-diseases" || d.categorySlug === "plant-images") &&
          d.processingStatus !== "replaced"
      );
      const fallbackDatasetContext = diseaseDatasets
        .slice(0, 3)
        .map(
          (d) =>
            `Dataset "${d.name}" (${d.rowCount} records, columns: ${d.schemaColumns.join(", ")}): ${JSON.stringify(
              d.previewRows.slice(0, 3)
            )}`
        )
        .join("\n");

      const resolvedContext =
        typeof datasetContext === "string" && datasetContext.trim()
          ? datasetContext.trim().slice(0, 4000)
          : fallbackDatasetContext;

      const {
        lat,
        lon,
        soilSummary,
        outbreakOptIn,
      } = req.body || {};

      let weatherSummary: string | undefined;
      let weatherContext: Record<string, unknown> | null = null;
      const numLat = Number(lat);
      const numLon = Number(lon);
      if (
        Number.isFinite(numLat) &&
        Number.isFinite(numLon) &&
        numLat >= -90 &&
        numLat <= 90 &&
        numLon >= -180 &&
        numLon <= 180
      ) {
        const wx = await fetchWeatherForCoords(numLat, numLon);
        if (wx) {
          weatherContext = wx as unknown as Record<string, unknown>;
          weatherSummary = `Current Temp: ${wx.temperatureC ?? "N/A"}°C, Humidity: ${
            wx.humidityPct ?? "N/A"
          }%, Wind: ${wx.windKmh ?? "N/A"} km/h, 7-day Forecast Rain: ${
            wx.forecast7DayRainMm ?? "N/A"
          } mm. Spray Advisory: ${wx.spraySuitability}`;
        }
      }

      const diagnosis = await analyzeCropHealth({
        images: validatedImages,
        cropName: typeof cropName === "string" ? cropName.trim() : undefined,
        growthStage: typeof growthStage === "string" ? growthStage.trim() : undefined,
        state: typeof state === "string" ? state.trim() : undefined,
        district: typeof district === "string" ? district.trim() : undefined,
        symptoms: typeof symptoms === "string" ? symptoms.trim() : undefined,
        language: typeof language === "string" ? language.trim() : "English",
        datasetContext: resolvedContext,
        weatherSummary,
        soilSummary: typeof soilSummary === "string" ? soilSummary.trim().slice(0, 800) : undefined,
      });

      // Optionally record privacy-fuzzed (~1.5 km grid) outbreak signal if farmer explicitly opted in
      let outbreakClusterRecorded = false;
      if (
        outbreakOptIn === true &&
        Number.isFinite(numLat) &&
        Number.isFinite(numLon) &&
        diagnosis.imageQualityAdequate &&
        diagnosis.confidenceScore !== null &&
        diagnosis.confidenceScore >= 50
      ) {
        const caller = await resolveAuthUser(req);
        reportOutbreakObservation({
          reporterUid: caller?.id || "anonymous_consented",
          cropName: diagnosis.identifiedCrop || cropName || "Crop",
          diseaseOrPestName: diagnosis.diagnosisTitle,
          severity: diagnosis.severityLevel,
          confidenceScore: diagnosis.confidenceScore,
          state: typeof state === "string" ? state : "",
          district: typeof district === "string" ? district : "",
          lat: numLat,
          lon: numLon,
        });
        outbreakClusterRecorded = true;
      }

      const groundedDatasets =
        Array.isArray(groundedDatasetMeta) && groundedDatasetMeta.length > 0
          ? groundedDatasetMeta.slice(0, 5)
          : diseaseDatasets.map((d) => ({
              id: d.id,
              name: d.name,
              rowCount: d.rowCount,
              updatedAt: d.updatedAt,
            }));

      res.json({
        diagnosis,
        groundedDatasets,
        modelVersion: diagnosis.modelVersion,
        weatherContext,
        outbreakClusterRecorded,
      });
    } catch (err) {
      aiMetrics.cropDoctorErrors += 1;
      const msg = formatGeminiErrorMessage(err);
      recordAiErrorLog("/api/ai/crop-doctor", 500, msg);
      res.status(500).json({ error: msg });
    }
  });

  app.post("/api/ai/assistant/stream", async (req, res) => {
    const db = readDb();
    const aiConfig = db.aiConfig || getDefaultAiConfig();

    if (!aiConfig.enabled) {
      return res.status(503).json({
        error: "Marutham AI Assistant is temporarily paused by the platform administrator.",
      });
    }

    const caller = await resolveAuthUser(req);
    const demoQuota = checkPublicDemoAiQuota(req, Boolean(caller));
    if (!demoQuota.allowed) {
      aiMetrics.rateLimitedCount += 1;
      recordAiErrorLog("/api/ai/assistant/stream", 429, "Public demo quota exceeded");
      res.setHeader("Retry-After", String(demoQuota.retryAfterSec));
      return res.status(429).json({
        error: demoQuota.reason,
        demoQuotaReached: true,
      });
    }

    const rate = checkAiRateLimit(req, aiConfig.rateLimitPerMinute);
    if (!rate.allowed) {
      recordAiErrorLog("/api/ai/assistant/stream", 429, "Rate limit exceeded");
      res.setHeader("Retry-After", String(rate.retryAfterSec));
      return res.status(429).json({
        error: `Too many requests. Please wait ${rate.retryAfterSec} seconds and try again.`,
      });
    }

    const {
      question,
      history,
      language,
      contextSummary: clientContextSummary,
      farmerContext,
      attachments: rawAttachments,
      model: requestedModel,
    } = req.body || {};

    if (!question || typeof question !== "string" || !question.trim()) {
      return res.status(400).json({ error: "Please enter a farming question." });
    }

    let attachments: AiAttachmentInput[] = [];
    try {
      attachments = validateAssistantAttachments(rawAttachments);
    } catch (validationErr) {
      const msg = validationErr instanceof Error ? validationErr.message : "Invalid file attachment.";
      recordAiErrorLog("/api/ai/assistant/stream", 400, msg);
      return res.status(400).json({ error: msg });
    }

    aiMetrics.assistantCalls += 1;
    aiMetrics.lastAssistantCallAt = new Date().toISOString();

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const sendEvent = (eventName: string, data: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const abortController = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    try {
      const readyDatasets = db.datasets.filter((d) => d.processingStatus !== "replaced");
      const datasetSummary = readyDatasets
        .slice(0, 4)
        .map((d) => `- ${d.name} [${d.targetModule}]: ${d.rowCount} rows (${d.description})`)
        .join("\n");

      const fallbackContextSummary = [
        `Active Schemes: ${db.schemes.filter((s) => s.isActive).map((s) => s.title).join(", ")}`,
        `Crop Library: ${db.crops.map((c) => c.cropName).join(", ")}`,
        datasetSummary ? `Admin Uploaded Datasets:\n${datasetSummary}` : "No custom datasets uploaded yet.",
      ].join("\n");

      const contextSummary =
        typeof clientContextSummary === "string" && clientContextSummary.trim()
          ? clientContextSummary.trim().slice(0, 5000)
          : fallbackContextSummary;

      const modelOverride =
        typeof requestedModel === "string" && requestedModel.trim()
          ? requestedModel.trim().slice(0, 100)
          : aiConfig.primaryModel;

      const result = await streamMaruthamAssistant(
        {
          question: question.trim(),
          history,
          language,
          contextSummary,
          farmerContext:
            farmerContext && typeof farmerContext === "object" ? farmerContext : undefined,
          attachments,
          providerOverride: aiConfig.primaryProvider,
          modelOverride,
          fallbackProvider: aiConfig.fallbackProvider,
          fallbackModel: aiConfig.fallbackModel,
          systemGuidanceNote: aiConfig.systemGuidanceNote,
        },
        {
          onStatus: (message) => sendEvent("status", { message }),
          onToolStart: (tool) => sendEvent("tool_start", { tool }),
          onToolDone: (tool) => sendEvent("tool_done", { tool }),
          onDelta: (text) => sendEvent("delta", { text }),
        },
        abortController.signal
      );

      aiMetrics.completedRequests += 1;
      aiMetrics.totalLatencyMs += result.latencyMs || 0;
      aiMetrics.totalTokensUsed += result.tokenCount || 0;
      if (result.fallbackUsed) aiMetrics.fallbackActivations += 1;
      for (const toolName of result.toolsUsed) {
        aiMetrics.recentToolUsage[toolName] = (aiMetrics.recentToolUsage[toolName] || 0) + 1;
      }

      sendEvent("done", result);
      res.end();
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        sendEvent("aborted", { reason: "Generation stopped by user." });
        res.end();
        return;
      }
      aiMetrics.assistantErrors += 1;
      const msg = formatGeminiErrorMessage(err);
      recordAiErrorLog("/api/ai/assistant/stream", 500, msg);
      reportAndDiagnoseIncident({
        category: "ai_service",
        severity: "medium",
        sourceRoute: "/api/ai/assistant/stream",
        errorMessage: msg,
      });
      sendEvent("error", { error: msg });
      res.end();
    }
  });

  app.post("/api/ai/assistant", async (req, res) => {
    const db = readDb();
    const aiConfig = db.aiConfig || getDefaultAiConfig();

    if (!aiConfig.enabled) {
      return res.status(503).json({
        error: "Marutham AI Assistant is temporarily paused by the platform administrator.",
      });
    }

    const caller = await resolveAuthUser(req);
    const demoQuota = checkPublicDemoAiQuota(req, Boolean(caller));
    if (!demoQuota.allowed) {
      aiMetrics.rateLimitedCount += 1;
      recordAiErrorLog("/api/ai/assistant", 429, "Public demo quota exceeded");
      res.setHeader("Retry-After", String(demoQuota.retryAfterSec));
      return res.status(429).json({
        error: demoQuota.reason,
        demoQuotaReached: true,
      });
    }

    const rate = checkAiRateLimit(req, aiConfig.rateLimitPerMinute);
    if (!rate.allowed) {
      recordAiErrorLog("/api/ai/assistant", 429, "Rate limit exceeded");
      res.setHeader("Retry-After", String(rate.retryAfterSec));
      return res.status(429).json({
        error: `Too many requests. Please wait ${rate.retryAfterSec} seconds and try again.`,
      });
    }

    aiMetrics.assistantCalls += 1;
    aiMetrics.lastAssistantCallAt = new Date().toISOString();
    try {
      const {
        question,
        history,
        language,
        contextSummary: clientContextSummary,
        farmerContext,
        attachments: rawAttachments,
        model: requestedModel,
      } = req.body || {};

      if (!question || typeof question !== "string" || !question.trim()) {
        return res.status(400).json({ error: "Please enter a farming question." });
      }

      const attachments = validateAssistantAttachments(rawAttachments);
      const readyDatasets = db.datasets.filter((d) => d.processingStatus !== "replaced");
      const datasetSummary = readyDatasets
        .slice(0, 4)
        .map((d) => `- ${d.name} [${d.targetModule}]: ${d.rowCount} rows (${d.description})`)
        .join("\n");

      const fallbackContextSummary = [
        `Active Schemes: ${db.schemes.filter((s) => s.isActive).map((s) => s.title).join(", ")}`,
        `Crop Library: ${db.crops.map((c) => c.cropName).join(", ")}`,
        datasetSummary ? `Admin Uploaded Datasets:\n${datasetSummary}` : "No custom datasets uploaded yet.",
      ].join("\n");

      const contextSummary =
        typeof clientContextSummary === "string" && clientContextSummary.trim()
          ? clientContextSummary.trim().slice(0, 5000)
          : fallbackContextSummary;

      const modelOverride =
        typeof requestedModel === "string" && requestedModel.trim()
          ? requestedModel.trim().slice(0, 100)
          : aiConfig.primaryModel;

      const result = await askMaruthamAssistant({
        question: question.trim(),
        history,
        language,
        contextSummary,
        farmerContext:
          farmerContext && typeof farmerContext === "object" ? farmerContext : undefined,
        attachments,
        providerOverride: aiConfig.primaryProvider,
        modelOverride,
        fallbackProvider: aiConfig.fallbackProvider,
        fallbackModel: aiConfig.fallbackModel,
        systemGuidanceNote: aiConfig.systemGuidanceNote,
      });

      aiMetrics.completedRequests += 1;
      aiMetrics.totalLatencyMs += result.latencyMs || 0;
      aiMetrics.totalTokensUsed += result.tokenCount || 0;
      if (result.fallbackUsed) aiMetrics.fallbackActivations += 1;
      for (const toolName of result.toolsUsed) {
        aiMetrics.recentToolUsage[toolName] = (aiMetrics.recentToolUsage[toolName] || 0) + 1;
      }

      res.json(result);
    } catch (err) {
      aiMetrics.assistantErrors += 1;
      const msg = formatGeminiErrorMessage(err);
      recordAiErrorLog("/api/ai/assistant", 500, msg);
      res.status(500).json({ error: msg });
    }
  });

  app.post("/api/ai/soil-advisory", async (req, res) => {
    const caller = await resolveAuthUser(req);
    const demoQuota = checkPublicDemoAiQuota(req, Boolean(caller));
    if (!demoQuota.allowed) {
      aiMetrics.rateLimitedCount += 1;
      recordAiErrorLog("/api/ai/soil-advisory", 429, "Public demo quota exceeded");
      res.setHeader("Retry-After", String(demoQuota.retryAfterSec));
      return res.status(429).json({
        error: demoQuota.reason,
        demoQuotaReached: true,
      });
    }
    const perMinRate = checkAiRateLimit(req, (readDb().aiConfig || getDefaultAiConfig()).rateLimitPerMinute);
    if (!perMinRate.allowed) {
      recordAiErrorLog("/api/ai/soil-advisory", 429, "Rate limit exceeded");
      res.setHeader("Retry-After", String(perMinRate.retryAfterSec));
      return res.status(429).json({
        error: `Too many requests. Please wait ${perMinRate.retryAfterSec} seconds and try again.`,
      });
    }
    try {
      const { crop, soilType, ph, nitrogen, phosphorus, potassium, organicCarbon, language, datasetContext } =
        req.body || {};
      if (!crop || !soilType) {
        return res.status(400).json({ error: "Crop name and soil type are required." });
      }
      const db = readDb();
      const soilDatasets = db.datasets.filter(
        (d) => d.categorySlug === "soil-health" && d.processingStatus !== "replaced"
      );
      const fallbackContext = soilDatasets
        .slice(0, 2)
        .map((d) => `Dataset "${d.name}": ${JSON.stringify(d.previewRows.slice(0, 3))}`)
        .join("\n");

      const resolvedContext =
        typeof datasetContext === "string" && datasetContext.trim()
          ? datasetContext.trim().slice(0, 4000)
          : fallbackContext;

      const advisory = await analyzeSoilWithAi({
        crop,
        soilType,
        ph: Number(ph) || 6.8,
        nitrogen: Number(nitrogen) || 240,
        phosphorus: Number(phosphorus) || 18,
        potassium: Number(potassium) || 190,
        organicCarbon: Number(organicCarbon) || 0.55,
        language: typeof language === "string" && language.trim() ? language.trim() : "English",
        datasetContext: resolvedContext,
      });

      res.json({
        advisory,
        groundedDatasets: soilDatasets.map((d) => ({ id: d.id, name: d.name, rowCount: d.rowCount })),
      });
    } catch (err) {
      const msg = formatGeminiErrorMessage(err);
      res.status(500).json({ error: msg });
    }
  });

  // ---------------------------------------------------------------------------
  // PROTECTED ADMIN ROUTES (Overview, Datasets, Schemes, Content, Users & Roles)
  // All routes enforced by Master Lock + AAL2 MFA + Admin Role
  // ---------------------------------------------------------------------------
  app.get("/api/console/overview", requireAdminAal2, (_req, res) => {
    const db = readDb();
    res.json({
      stats: {
        totalFarmers: db.users.filter((u) => u.role === "farmer").length,
        totalAdmins: db.users.filter((u) => u.role === "admin" || u.role === "super_admin").length,
        totalDatasets: db.datasets.filter((d) => d.processingStatus !== "replaced").length,
        readyDatasets: db.datasets.filter((d) => d.processingStatus === "parsed_ready_for_ml").length,
        totalSchemes: db.schemes.length,
        activeMarketplaceListings: db.marketplaceListings.filter((l) => l.status === "active").length,
      },
      recentActivity: db.activityLogs.slice(0, 15),
      processingJobs: db.datasetProcessingJobs.slice(0, 15),
    });
  });

  app.get("/api/console/datasets", requireAdminAal2, (_req, res) => {
    const db = readDb();
    res.json({
      datasets: db.datasets,
      jobs: db.datasetProcessingJobs,
      categories: db.datasetCategories,
    });
  });

  app.post("/api/console/datasets/upload", requireAdminAal2, upload.single("file"), async (req: AuthedRequest, res) => {
    try {
      const file = req.file;
      if (!file) {
        return res.status(400).json({ error: "Please attach a dataset file (CSV, Excel, JSON, Image, or ZIP)." });
      }
      const ext = (file.originalname.split(".").pop() || "").toLowerCase();
      if (!ALLOWED_DATASET_EXTENSIONS.has(ext)) {
        return res.status(400).json({
          error: `Unsupported file type ".${ext}". Supported formats: CSV, XLSX, XLS, JSON, ZIP, JPG, PNG, WEBP.`,
        });
      }
      const magicCheck = inspectUploadBufferMagicBytes(file.buffer, ext);
      if (!magicCheck.valid) {
        recordShieldEvent({
          eventType: "malicious_upload",
          severity: "high",
          sourceIp: getClientIp(req),
          targetPath: "/api/console/datasets/upload",
          actorHint: req.authUser?.email,
          summary: magicCheck.reason || `Blocked malformed dataset upload (.${ext}).`,
          incrementBlocked: true,
        });
        return res.status(400).json({ error: magicCheck.reason || "File failed security inspection." });
      }
      const scanResult = await scanUploadPayload(file.buffer, file.originalname, file.mimetype);
      if (!scanResult.clean) {
        recordShieldEvent({
          eventType: "malicious_upload",
          severity: "critical",
          sourceIp: getClientIp(req),
          targetPath: "/api/console/datasets/upload",
          actorHint: req.authUser?.email,
          summary: scanResult.reason || "Blocked file flagged by malware scan.",
          incrementBlocked: true,
        });
        return res.status(400).json({ error: scanResult.reason || "File failed security malware check." });
      }

      const { name, description, categorySlug, tags } = req.body || {};
      if (!name || typeof name !== "string" || !name.trim()) {
        return res.status(400).json({ error: "Dataset name is required." });
      }

      const db = readDb();
      const category = db.datasetCategories.find((c) => c.slug === categorySlug) || db.datasetCategories[0];

      const storedName = `${Date.now()}_${crypto.randomBytes(4).toString("hex")}_${sanitizeSafeFileName(
        file.originalname
      )}`;
      const fullPath = resolveConfinedPath(UPLOADS_DIR, storedName);
      fs.writeFileSync(fullPath, file.buffer);

      const parsed = await parseUploadedDataset(file.buffer, file.originalname, file.mimetype);
      const now = new Date().toISOString();
      const datasetId = `ds-${crypto.randomUUID()}`;
      const tagList =
        typeof tags === "string"
          ? tags
              .split(",")
              .map((t) => t.trim())
              .filter(Boolean)
          : [];

      const record = {
        id: datasetId,
        name: name.trim(),
        description: typeof description === "string" ? description.trim() : "",
        categoryId: category.id,
        categorySlug: category.slug,
        tags: tagList,
        targetModule: category.targetModule,
        fileName: file.originalname,
        fileType: parsed.fileType,
        mimeType: file.mimetype || "application/octet-stream",
        fileSizeBytes: file.size,
        storageBucket: "datasets",
        storagePath: storedName,
        processingStatus: "parsed_ready_for_ml" as const,
        rowCount: parsed.rowCount,
        schemaColumns: parsed.schemaColumns,
        previewRows: parsed.previewRows,
        archiveEntries: parsed.archiveEntries,
        version: 1,
        uploadedBy: req.authUser?.email || "admin",
        createdAt: now,
        updatedAt: now,
      };

      const job = {
        id: `job-${crypto.randomUUID()}`,
        datasetId,
        datasetName: record.name,
        jobType: "ingest_and_validate",
        status: "parsed_ready_for_ml" as const,
        recordsParsed: parsed.rowCount,
        detectedColumns: parsed.schemaColumns,
        pipelineNotes:
          "File uploaded, validated, and indexed for MARUTHAM modules & future ML training pipelines. No AI model weights modified automatically.",
        errorMessage: null,
        startedAt: now,
        completedAt: now,
        createdBy: req.authUser?.email || "admin",
      };

      db.datasets.unshift(record);
      db.datasetProcessingJobs.unshift(job);
      writeDb(db);
      logAdminActivity(
        req.authUser?.email || "admin",
        "dataset.uploaded",
        "dataset",
        datasetId,
        `Uploaded "${record.name}" (${record.fileName}, ${parsed.rowCount} records) for ${record.targetModule}`
      );

      res.status(201).json({ dataset: record, job });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to upload and parse dataset.";
      res.status(400).json({ error: msg });
    }
  });

  app.put("/api/console/datasets/:id/replace", requireAdminAal2, upload.single("file"), async (req: AuthedRequest, res) => {
    try {
      const file = req.file;
      if (!file) {
        return res.status(400).json({ error: "Please select a replacement dataset file." });
      }
      const ext = (file.originalname.split(".").pop() || "").toLowerCase();
      if (!ALLOWED_DATASET_EXTENSIONS.has(ext)) {
        return res.status(400).json({ error: `Unsupported file type ".${ext}".` });
      }
      const magicCheck = inspectUploadBufferMagicBytes(file.buffer, ext);
      if (!magicCheck.valid) {
        recordShieldEvent({
          eventType: "malicious_upload",
          severity: "high",
          sourceIp: getClientIp(req),
          targetPath: "/api/console/datasets/replace",
          actorHint: req.authUser?.email,
          summary: magicCheck.reason || `Blocked malformed dataset replacement (.${ext}).`,
          incrementBlocked: true,
        });
        return res.status(400).json({ error: magicCheck.reason || "File failed security inspection." });
      }
      const scanResult = await scanUploadPayload(file.buffer, file.originalname, file.mimetype);
      if (!scanResult.clean) {
        return res.status(400).json({ error: scanResult.reason || "Replacement file failed security malware check." });
      }

      const db = readDb();
      const dataset = db.datasets.find((d) => d.id === req.params.id);
      if (!dataset) return res.status(404).json({ error: "Dataset not found." });

      // Delete old file safely
      try {
        const oldPath = resolveConfinedPath(UPLOADS_DIR, dataset.storagePath);
        if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
      } catch {
        // ignore missing old file
      }

      const storedName = `${Date.now()}_${crypto.randomBytes(4).toString("hex")}_${sanitizeSafeFileName(
        file.originalname
      )}`;
      const fullPath = resolveConfinedPath(UPLOADS_DIR, storedName);
      fs.writeFileSync(fullPath, file.buffer);

      const parsed = await parseUploadedDataset(file.buffer, file.originalname, file.mimetype);
      const now = new Date().toISOString();

      dataset.fileName = file.originalname;
      dataset.fileType = parsed.fileType;
      dataset.mimeType = file.mimetype || "application/octet-stream";
      dataset.fileSizeBytes = file.size;
      dataset.storagePath = storedName;
      dataset.rowCount = parsed.rowCount;
      dataset.schemaColumns = parsed.schemaColumns;
      dataset.previewRows = parsed.previewRows;
      dataset.archiveEntries = parsed.archiveEntries;
      dataset.version += 1;
      dataset.processingStatus = "parsed_ready_for_ml";
      dataset.updatedAt = now;

      const job = {
        id: `job-${crypto.randomUUID()}`,
        datasetId: dataset.id,
        datasetName: dataset.name,
        jobType: "replace_and_revalidate",
        status: "parsed_ready_for_ml" as const,
        recordsParsed: parsed.rowCount,
        detectedColumns: parsed.schemaColumns,
        pipelineNotes: `Replaced with v${dataset.version} (${file.originalname}). Ready for downstream ML pipeline.`,
        errorMessage: null,
        startedAt: now,
        completedAt: now,
        createdBy: req.authUser?.email || "admin",
      };

      db.datasetProcessingJobs.unshift(job);
      writeDb(db);
      logAdminActivity(
        req.authUser?.email || "admin",
        "dataset.replaced",
        "dataset",
        dataset.id,
        `Replaced "${dataset.name}" with v${dataset.version} (${file.originalname})`
      );

      res.json({ dataset, job });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed to replace dataset." });
    }
  });

  app.post("/api/console/datasets/:id/reprocess", requireAdminAal2, async (req: AuthedRequest, res) => {
    const db = readDb();
    const dataset = db.datasets.find((d) => d.id === req.params.id);
    if (!dataset) return res.status(404).json({ error: "Dataset not found." });

    try {
      const fullPath = resolveConfinedPath(UPLOADS_DIR, dataset.storagePath);
      if (!fs.existsSync(fullPath)) {
        return res.status(404).json({ error: "Stored dataset file missing on server." });
      }
      const buffer = fs.readFileSync(fullPath);
      const parsed = await parseUploadedDataset(buffer, dataset.fileName, dataset.mimeType);
      const now = new Date().toISOString();

      dataset.rowCount = parsed.rowCount;
      dataset.schemaColumns = parsed.schemaColumns;
      dataset.previewRows = parsed.previewRows;
      dataset.processingStatus = "parsed_ready_for_ml";
      dataset.updatedAt = now;

      const job = {
        id: `job-${crypto.randomUUID()}`,
        datasetId: dataset.id,
        datasetName: dataset.name,
        jobType: "manual_reprocess",
        status: "parsed_ready_for_ml" as const,
        recordsParsed: parsed.rowCount,
        detectedColumns: parsed.schemaColumns,
        pipelineNotes: "Re-validated schema and refreshed module index. Ready for downstream ML pipeline.",
        errorMessage: null,
        startedAt: now,
        completedAt: now,
        createdBy: req.authUser?.email || "admin",
      };
      db.datasetProcessingJobs.unshift(job);
      writeDb(db);
      logAdminActivity(
        req.authUser?.email || "admin",
        "dataset.reprocessed",
        "dataset",
        dataset.id,
        `Re-processed "${dataset.name}" (${parsed.rowCount} records)`
      );
      res.json({ dataset, job });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Reprocess failed." });
    }
  });

  app.delete("/api/console/datasets/:id", requireAdminAal2, (req: AuthedRequest, res) => {
    const db = readDb();
    const dataset = db.datasets.find((d) => d.id === req.params.id);
    if (!dataset) return res.status(404).json({ error: "Dataset not found." });

    try {
      const fullPath = resolveConfinedPath(UPLOADS_DIR, dataset.storagePath);
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
    } catch {
      // ignore missing file
    }

    db.datasets = db.datasets.filter((d) => d.id !== req.params.id);
    writeDb(db);
    logAdminActivity(
      req.authUser?.email || "admin",
      "dataset.deleted",
      "dataset",
      req.params.id,
      `Deleted dataset "${dataset.name}"`
    );
    res.json({ ok: true });
  });

function sanitizeHttpUrl(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) return "";
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return "";
  } catch {
    return "";
  }
}

  // Scheme Management (CRUD + verified PDF/Image document upload)
  const ALLOWED_SCHEME_DOC_EXTENSIONS = new Set(["pdf", "jpg", "jpeg", "png", "webp"]);

  app.get("/api/console/schemes", requireAdminAal2, (_req, res) => {
    res.json(readDb().schemes);
  });

  app.post("/api/console/schemes", requireAdminAal2, upload.single("document"), async (req: AuthedRequest, res) => {
    const { title, ministryOrState, category, benefitSummary, eligibility, documentsRequired, officialUrl, deadline } =
      req.body || {};
    if (!title || !ministryOrState || !benefitSummary || !eligibility) {
      return res.status(400).json({ error: "Title, ministry/state, benefit summary, and eligibility are required." });
    }
    const db = readDb();
    let docPath = "";
    let docFileName = "";
    if (req.file) {
      const ext = (req.file.originalname.split(".").pop() || "").toLowerCase();
      if (!ALLOWED_SCHEME_DOC_EXTENSIONS.has(ext)) {
        return res.status(400).json({ error: "Scheme documents must be PDF, JPG, PNG, or WEBP." });
      }
      const magicCheck = inspectUploadBufferMagicBytes(req.file.buffer, ext);
      if (!magicCheck.valid) {
        recordShieldEvent({
          eventType: "malicious_upload",
          severity: "high",
          sourceIp: getClientIp(req),
          targetPath: "/api/console/schemes",
          actorHint: req.authUser?.email,
          summary: magicCheck.reason || "Blocked invalid scheme document upload.",
          incrementBlocked: true,
        });
        return res.status(400).json({ error: magicCheck.reason || "Document failed file signature inspection." });
      }
      const scanResult = await scanUploadPayload(req.file.buffer, req.file.originalname, req.file.mimetype);
      if (!scanResult.clean) {
        return res.status(400).json({ error: scanResult.reason || "Document failed malware security scan." });
      }
      const storedName = `${Date.now()}_${sanitizeSafeFileName(req.file.originalname)}`;
      const fullPath = resolveConfinedPath(SCHEME_DOCS_DIR, storedName);
      fs.writeFileSync(fullPath, req.file.buffer);
      docPath = storedName;
      docFileName = req.file.originalname;
    }

    const now = new Date().toISOString();
    const scheme = {
      id: `sch-${crypto.randomUUID()}`,
      title: String(title).trim(),
      ministryOrState: String(ministryOrState).trim(),
      category: String(category || "Subsidy").trim(),
      benefitSummary: String(benefitSummary).trim(),
      eligibility: String(eligibility).trim(),
      documentsRequired:
        typeof documentsRequired === "string"
          ? documentsRequired
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          : [],
      officialUrl: sanitizeHttpUrl(officialUrl),
      documentStoragePath: docPath,
      documentFileName: docFileName,
      deadline: String(deadline || "Open Year-Round").trim(),
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    db.schemes.unshift(scheme);
    writeDb(db);
    logAdminActivity(req.authUser?.email || "admin", "scheme.created", "scheme", scheme.id, `Added "${scheme.title}"`);
    res.status(201).json(scheme);
  });

  app.put("/api/console/schemes/:id", requireAdminAal2, upload.single("document"), async (req: AuthedRequest, res) => {
    const db = readDb();
    const scheme = db.schemes.find((s) => s.id === req.params.id);
    if (!scheme) return res.status(404).json({ error: "Scheme not found." });

    const { title, ministryOrState, category, benefitSummary, eligibility, documentsRequired, officialUrl, deadline, isActive } =
      req.body || {};

    if (req.file) {
      const ext = (req.file.originalname.split(".").pop() || "").toLowerCase();
      if (!ALLOWED_SCHEME_DOC_EXTENSIONS.has(ext)) {
        return res.status(400).json({ error: "Scheme documents must be PDF, JPG, PNG, or WEBP." });
      }
      const magicCheck = inspectUploadBufferMagicBytes(req.file.buffer, ext);
      if (!magicCheck.valid) {
        return res.status(400).json({ error: magicCheck.reason || "Document failed file signature inspection." });
      }
      const scanResult = await scanUploadPayload(req.file.buffer, req.file.originalname, req.file.mimetype);
      if (!scanResult.clean) {
        return res.status(400).json({ error: scanResult.reason || "Document failed malware security scan." });
      }
      const storedName = `${Date.now()}_${sanitizeSafeFileName(req.file.originalname)}`;
      const fullPath = resolveConfinedPath(SCHEME_DOCS_DIR, storedName);
      fs.writeFileSync(fullPath, req.file.buffer);
      scheme.documentStoragePath = storedName;
      scheme.documentFileName = req.file.originalname;
    }

    if (title) scheme.title = String(title).trim();
    if (ministryOrState) scheme.ministryOrState = String(ministryOrState).trim();
    if (category) scheme.category = String(category).trim();
    if (benefitSummary) scheme.benefitSummary = String(benefitSummary).trim();
    if (eligibility) scheme.eligibility = String(eligibility).trim();
    if (typeof documentsRequired === "string") {
      scheme.documentsRequired = documentsRequired
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    }
    if (typeof officialUrl === "string") scheme.officialUrl = sanitizeHttpUrl(officialUrl);
    if (typeof deadline === "string") scheme.deadline = deadline.trim();
    if (typeof isActive !== "undefined") {
      scheme.isActive = isActive === true || isActive === "true";
    }
    scheme.updatedAt = new Date().toISOString();
    writeDb(db);
    logAdminActivity(req.authUser?.email || "admin", "scheme.updated", "scheme", scheme.id, `Updated "${scheme.title}"`);
    res.json(scheme);
  });

  app.delete("/api/console/schemes/:id", requireAdminAal2, (req: AuthedRequest, res) => {
    const db = readDb();
    const target = db.schemes.find((s) => s.id === req.params.id);
    if (!target) return res.status(404).json({ error: "Scheme not found." });
    db.schemes = db.schemes.filter((s) => s.id !== req.params.id);
    writeDb(db);
    logAdminActivity(
      req.authUser?.email || "admin",
      "scheme.deleted",
      "scheme",
      req.params.id,
      `Removed "${target.title}"`
    );
    res.json({ ok: true });
  });

  // Content Management (Crops, Diseases, Marketplace Categories)
  app.post("/api/console/crops", requireAdminAal2, (req: AuthedRequest, res) => {
    const { cropName, scientificName, season, soilType, waterRequirement, durationDays, recommendedFertilizer, sowingGuide, harvestGuide } =
      req.body || {};
    if (!cropName || !season || !soilType || !sowingGuide) {
      return res.status(400).json({ error: "Crop name, season, soil type, and sowing guide are required." });
    }
    const db = readDb();
    const crop = {
      id: `crop-${crypto.randomUUID()}`,
      cropName: String(cropName).trim(),
      scientificName: String(scientificName || "").trim(),
      season: String(season).trim(),
      soilType: String(soilType).trim(),
      waterRequirement: String(waterRequirement || "Moderate").trim(),
      durationDays: Number(durationDays) || 110,
      recommendedFertilizer: String(recommendedFertilizer || "").trim(),
      sowingGuide: String(sowingGuide).trim(),
      harvestGuide: String(harvestGuide || "").trim(),
      updatedAt: new Date().toISOString(),
    };
    db.crops.unshift(crop);
    writeDb(db);
    logAdminActivity(req.authUser?.email || "admin", "crop.created", "crop", crop.id, `Added crop "${crop.cropName}"`);
    res.status(201).json(crop);
  });

  app.delete("/api/console/crops/:id", requireAdminAal2, (req: AuthedRequest, res) => {
    const db = readDb();
    db.crops = db.crops.filter((c) => c.id !== req.params.id);
    writeDb(db);
    logAdminActivity(req.authUser?.email || "admin", "crop.deleted", "crop", req.params.id, "Removed crop entry");
    res.json({ ok: true });
  });

  app.post("/api/console/diseases", requireAdminAal2, (req: AuthedRequest, res) => {
    const { diseaseName, affectedCrop, pathogenType, symptoms, organicRemedy, chemicalRemedy, preventionSteps, severity } =
      req.body || {};
    if (!diseaseName || !affectedCrop || !symptoms || !organicRemedy) {
      return res.status(400).json({ error: "Disease name, crop, symptoms, and organic remedy are required." });
    }
    const db = readDb();
    const disease = {
      id: `dis-${crypto.randomUUID()}`,
      diseaseName: String(diseaseName).trim(),
      affectedCrop: String(affectedCrop).trim(),
      pathogenType: (pathogenType || "Fungal") as "Fungal" | "Bacterial" | "Viral" | "Nutrient" | "Pest",
      symptoms: String(symptoms).trim(),
      organicRemedy: String(organicRemedy).trim(),
      chemicalRemedy: String(chemicalRemedy || "").trim(),
      preventionSteps: String(preventionSteps || "").trim(),
      severity: (severity || "Moderate") as "Low" | "Moderate" | "High",
      updatedAt: new Date().toISOString(),
    };
    db.diseases.unshift(disease);
    writeDb(db);
    logAdminActivity(
      req.authUser?.email || "admin",
      "disease.created",
      "disease",
      disease.id,
      `Added disease "${disease.diseaseName}"`
    );
    res.status(201).json(disease);
  });

  app.delete("/api/console/diseases/:id", requireAdminAal2, (req: AuthedRequest, res) => {
    const db = readDb();
    db.diseases = db.diseases.filter((d) => d.id !== req.params.id);
    writeDb(db);
    logAdminActivity(req.authUser?.email || "admin", "disease.deleted", "disease", req.params.id, "Removed disease entry");
    res.json({ ok: true });
  });

  app.post("/api/console/marketplace-categories", requireAdminAal2, (req: AuthedRequest, res) => {
    const { categoryName } = req.body || {};
    if (!categoryName || typeof categoryName !== "string" || !categoryName.trim()) {
      return res.status(400).json({ error: "Category name is required." });
    }
    const db = readDb();
    const clean = categoryName.trim();
    if (!db.marketplaceCategories.includes(clean)) {
      db.marketplaceCategories.push(clean);
      writeDb(db);
      logAdminActivity(
        req.authUser?.email || "admin",
        "marketplace.category_added",
        "marketplace",
        clean,
        `Added marketplace category "${clean}"`
      );
    }
    res.json(db.marketplaceCategories);
  });

  // User & Admin Role Management
  app.get("/api/console/users", requireAdminAal2, (_req, res) => {
    const db = readDb();
    const safeUsers = db.users.map(({ passwordHash: _omit, ...rest }) => rest);
    res.json(safeUsers);
  });

  app.post("/api/console/users/create-admin", requireAdminAal2, (req: AuthedRequest, res) => {
    const { email, password, fullName, role, permissions } = req.body || {};
    if (typeof email !== "string" || !email.includes("@") || typeof password !== "string" || password.length < 8) {
      return res.status(400).json({ error: "Valid email and password (min 8 chars) are required." });
    }
    const db = readDb();
    const normalizedEmail = email.trim().toLowerCase();
    if (db.users.some((u) => u.email.trim().toLowerCase() === normalizedEmail)) {
      return res.status(409).json({ error: "An account with this email already exists." });
    }
    const chosenRole = role === "super_admin" ? "super_admin" : "admin";
    const newAdmin: UserRecord = {
      id: `usr-${crypto.randomUUID()}`,
      email: normalizedEmail,
      passwordHash: hashPassword(password),
      fullName: typeof fullName === "string" && fullName.trim() ? fullName.trim() : "MARUTHAM Admin",
      phone: "",
      district: "State HQ",
      state: "Tamil Nadu",
      primaryCrops: [],
      farmSizeAcres: 0,
      role: chosenRole,
      permissions: Array.isArray(permissions) ? permissions : ["datasets:manage", "schemes:manage", "content:manage"],
      createdAt: new Date().toISOString(),
    };
    db.users.push(newAdmin);
    writeDb(db);
    logAdminActivity(
      req.authUser?.email || "admin",
      "admin.created",
      "user",
      newAdmin.id,
      `Created ${chosenRole} account for ${normalizedEmail}`
    );
    const { passwordHash: _omit, ...safeUser } = newAdmin;
    res.status(201).json(safeUser);
  });

  app.put("/api/console/users/:id/role", requireAdminAal2, (req: AuthedRequest, res) => {
    const { role, permissions } = req.body || {};
    if (!["farmer", "admin", "super_admin"].includes(role)) {
      return res.status(400).json({ error: "Invalid role specified." });
    }
    const db = readDb();
    const target = db.users.find((u) => u.id === req.params.id);
    if (!target) return res.status(404).json({ error: "User not found." });

    if (target.id === req.authUser?.id && role === "farmer") {
      return res.status(400).json({
        error: "You cannot downgrade your own active administrator account to farmer.",
      });
    }

    const adminCount = db.users.filter((u) => u.role === "admin" || u.role === "super_admin").length;
    if ((target.role === "admin" || target.role === "super_admin") && role === "farmer" && adminCount <= 1) {
      return res.status(400).json({
        error: "At least one administrator account must remain active on MARUTHAM.",
      });
    }

    target.role = role;
    if (Array.isArray(permissions)) {
      target.permissions = permissions;
    }
    writeDb(db);
    logAdminActivity(
      req.authUser?.email || "admin",
      "user.role_updated",
      "user",
      target.id,
      `Updated ${target.email} role to ${role}`
    );
    const { passwordHash: _omit, ...safeUser } = target;
    res.json(safeUser);
  });

  // ---------------------------------------------------------------------------
  // VERIFIED AGRI E-COMMERCE MARKETPLACE API (FARMER + ADMIN)
  // ---------------------------------------------------------------------------
  app.get("/api/marketplace/catalog", (req, res) => {
    const persistenceMode = supabaseServerAdmin ? "supabase" : "local_store";
    const cropsRaw = typeof req.query.crops === "string" ? req.query.crops : "";
    const crops = cropsRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const minPrice =
      typeof req.query.minPrice === "string" && req.query.minPrice.trim() !== ""
        ? Number(req.query.minPrice)
        : null;
    const maxPrice =
      typeof req.query.maxPrice === "string" && req.query.maxPrice.trim() !== ""
        ? Number(req.query.maxPrice)
        : null;

    const result = queryMarketplaceCatalog(
      {
        q: typeof req.query.q === "string" ? req.query.q : "",
        category: typeof req.query.category === "string" ? req.query.category : "",
        brand: typeof req.query.brand === "string" ? req.query.brand : "",
        seller: typeof req.query.seller === "string" ? req.query.seller : "",
        verification: typeof req.query.verification === "string" ? req.query.verification : "",
        availability: typeof req.query.availability === "string" ? req.query.availability : "",
        crop: typeof req.query.crop === "string" ? req.query.crop : "",
        minPrice,
        maxPrice,
        sort: typeof req.query.sort === "string" ? req.query.sort : "relevance",
        page: Number(req.query.page) || 1,
        limit: Number(req.query.limit) || 24,
        state: typeof req.query.state === "string" ? req.query.state : "",
        crops,
        soilType: typeof req.query.soilType === "string" ? req.query.soilType : "",
        season: typeof req.query.season === "string" ? req.query.season : "",
      },
      persistenceMode
    );
    res.json(result);
  });

  app.get("/api/marketplace/products/:id", (req, res) => {
    const found = getMarketplaceProductById(req.params.id);
    if (!found) {
      return res.status(404).json({ error: "Product not found in marketplace catalog." });
    }
    res.json(found);
  });

  app.post("/api/marketplace/products/:id/reviews", requireAuth, async (req: AuthedRequest, res) => {
    const user = req.authUser;
    if (!user) return res.status(401).json({ error: "Authentication required." });
    const { rating, title, body } = req.body || {};
    const numRating = Number(rating);
    if (!Number.isInteger(numRating) || numRating < 1 || numRating > 5) {
      return res.status(400).json({ error: "Rating must be a whole number between 1 and 5." });
    }
    const cleanBody = typeof body === "string" ? body.trim().slice(0, 1200) : "";
    const cleanTitle = typeof title === "string" ? title.trim().slice(0, 120) : "";
    if (cleanBody.length < 6) {
      return res.status(400).json({ error: "Please write at least 6 characters describing your experience." });
    }

    const db = readDb();
    const product = db.marketplaceCatalogProducts.find((p) => p.id === req.params.id);
    if (!product) {
      return res.status(404).json({ error: "Product not found." });
    }

    const review = {
      id: `mrev-${crypto.randomUUID().slice(0, 10)}`,
      productId: product.id,
      authorUid: user.id,
      authorName: user.fullName || user.email.split("@")[0],
      rating: numRating,
      title: cleanTitle || "Farmer Field Feedback",
      body: cleanBody,
      verifiedNote: "MARUTHAM Verified Farmer Account",
      createdAt: new Date().toISOString(),
    };
    db.marketplaceProductReviews.unshift(review);
    writeDb(db);

    if (supabaseServerAdmin) {
      try {
        await supabaseServerAdmin.from("marketplace_reviews").upsert({
          id: review.id,
          product_id: review.productId,
          author_uid: user.id,
          author_name: review.authorName,
          rating: review.rating,
          title: review.title,
          body: review.body,
          verified_buyer_note: review.verifiedNote,
          created_at: review.createdAt,
        });
      } catch {
        // non-blocking Supabase mirror sync
      }
    }

    const updated = getMarketplaceProductById(product.id);
    res.status(201).json({ review, product: updated?.product, reviews: updated?.reviews || [] });
  });

  app.get("/api/marketplace/user-state", requireAuth, (req: AuthedRequest, res) => {
    const user = req.authUser;
    if (!user) return res.status(401).json({ error: "Authentication required." });
    const db = readDb();
    const prefs = db.marketplaceUserPrefs[user.id] || { wishlistProductIds: [], cartItems: [] };
    res.json(prefs);
  });

  app.post("/api/marketplace/wishlist/toggle", requireAuth, async (req: AuthedRequest, res) => {
    const user = req.authUser;
    if (!user) return res.status(401).json({ error: "Authentication required." });
    const { productId } = req.body || {};
    if (typeof productId !== "string" || !productId.trim()) {
      return res.status(400).json({ error: "productId is required." });
    }
    const db = readDb();
    const exists = db.marketplaceCatalogProducts.some((p) => p.id === productId);
    if (!exists) return res.status(404).json({ error: "Product not found." });

    const prefs = db.marketplaceUserPrefs[user.id] || { wishlistProductIds: [], cartItems: [] };
    const idx = prefs.wishlistProductIds.indexOf(productId);
    let saved = false;
    if (idx >= 0) {
      prefs.wishlistProductIds.splice(idx, 1);
      saved = false;
    } else {
      prefs.wishlistProductIds.unshift(productId);
      saved = true;
    }
    db.marketplaceUserPrefs[user.id] = prefs;
    writeDb(db);

    if (supabaseServerAdmin) {
      try {
        if (saved) {
          await supabaseServerAdmin
            .from("marketplace_wishlist")
            .upsert({ id: `wish-${user.id}-${productId}`, owner_uid: user.id, product_id: productId });
        } else {
          await supabaseServerAdmin
            .from("marketplace_wishlist")
            .delete()
            .eq("owner_uid", user.id)
            .eq("product_id", productId);
        }
      } catch {
        // non-blocking Supabase mirror sync
      }
    }

    res.json({ saved, wishlistProductIds: prefs.wishlistProductIds });
  });

  app.post("/api/marketplace/cart", requireAuth, async (req: AuthedRequest, res) => {
    const user = req.authUser;
    if (!user) return res.status(401).json({ error: "Authentication required." });
    const { productId, quantity, selectedRetailer, purchaseUrl } = req.body || {};
    if (typeof productId !== "string" || !productId.trim()) {
      return res.status(400).json({ error: "productId is required." });
    }
    const db = readDb();
    const product = db.marketplaceCatalogProducts.find((p) => p.id === productId);
    if (!product) return res.status(404).json({ error: "Product not found." });

    const qty = Math.min(100, Math.max(1, Number(quantity) || 1));
    const urlCheck = purchaseUrl ? validateExternalRetailerUrl(purchaseUrl) : { valid: true, url: product.purchaseUrl };
    if (!urlCheck.valid) {
      return res.status(400).json({ error: urlCheck.error || "Invalid retailer URL." });
    }

    const prefs = db.marketplaceUserPrefs[user.id] || { wishlistProductIds: [], cartItems: [] };
    const existing = prefs.cartItems.find((c) => c.productId === productId);
    const now = new Date().toISOString();
    if (existing) {
      existing.quantity = qty;
      existing.selectedRetailer = String(selectedRetailer || product.sellerName);
      existing.purchaseUrl = urlCheck.url;
    } else {
      prefs.cartItems.unshift({
        productId,
        quantity: qty,
        selectedRetailer: String(selectedRetailer || product.sellerName),
        purchaseUrl: urlCheck.url,
        addedAt: now,
      });
    }
    db.marketplaceUserPrefs[user.id] = prefs;
    writeDb(db);

    if (supabaseServerAdmin) {
      try {
        await supabaseServerAdmin.from("marketplace_cart").upsert(
          {
            id: `cart-${user.id}-${productId}`,
            owner_uid: user.id,
            product_id: productId,
            quantity: qty,
            selected_retailer: String(selectedRetailer || product.sellerName),
            purchase_url: urlCheck.url,
            updated_at: now,
          },
          { onConflict: "owner_uid,product_id" }
        );
      } catch {
        // non-blocking Supabase mirror sync
      }
    }

    res.json({ cartItems: prefs.cartItems });
  });

  app.delete("/api/marketplace/cart/:productId", requireAuth, async (req: AuthedRequest, res) => {
    const user = req.authUser;
    if (!user) return res.status(401).json({ error: "Authentication required." });
    const db = readDb();
    const prefs = db.marketplaceUserPrefs[user.id] || { wishlistProductIds: [], cartItems: [] };
    prefs.cartItems = prefs.cartItems.filter((c) => c.productId !== req.params.productId);
    db.marketplaceUserPrefs[user.id] = prefs;
    writeDb(db);

    if (supabaseServerAdmin) {
      try {
        await supabaseServerAdmin
          .from("marketplace_cart")
          .delete()
          .eq("owner_uid", user.id)
          .eq("product_id", req.params.productId);
      } catch {
        // non-blocking Supabase mirror sync
      }
    }

    res.json({ cartItems: prefs.cartItems });
  });

  // Admin Marketplace Console Endpoints (Protected by Master Lock + AAL2)
  app.get("/api/console/marketplace/overview", requireAdminAal2, (_req, res) => {
    const persistenceMode = supabaseServerAdmin ? "supabase" : "local_store";
    const result = queryMarketplaceCatalog({ includeArchived: true, limit: 200 }, persistenceMode);
    const db = readDb();
    res.json({
      ...result,
      totalReviewsCount: db.marketplaceProductReviews.length,
    });
  });

  app.post("/api/console/marketplace/products", requireAdminAal2, async (req: AuthedRequest, res) => {
    try {
      const product = await upsertMarketplaceProduct(req.body || {}, supabaseServerAdmin);
      logAdminActivity(
        req.authUser?.email || "admin",
        "marketplace_product.created",
        "marketplace_product",
        product.id,
        `Saved verified catalog product "${product.name}" (${product.sellerName})`
      );
      res.status(201).json(product);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed to create product." });
    }
  });

  app.put("/api/console/marketplace/products/:id", requireAdminAal2, async (req: AuthedRequest, res) => {
    try {
      const product = await upsertMarketplaceProduct(
        { ...(req.body || {}), id: req.params.id },
        supabaseServerAdmin
      );
      logAdminActivity(
        req.authUser?.email || "admin",
        "marketplace_product.updated",
        "marketplace_product",
        product.id,
        `Updated product "${product.name}" price/availability`
      );
      res.json(product);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed to update product." });
    }
  });

  app.delete("/api/console/marketplace/products/:id", requireAdminAal2, async (req: AuthedRequest, res) => {
    const db = readDb();
    const target = db.marketplaceCatalogProducts.find((p) => p.id === req.params.id);
    if (!target) return res.status(404).json({ error: "Product not found." });
    db.marketplaceCatalogProducts = db.marketplaceCatalogProducts.filter((p) => p.id !== req.params.id);
    writeDb(db);

    if (supabaseServerAdmin) {
      try {
        await supabaseServerAdmin.from("marketplace_products").delete().eq("id", req.params.id);
      } catch {
        // non-blocking Supabase mirror sync
      }
    }

    logAdminActivity(
      req.authUser?.email || "admin",
      "marketplace_product.deleted",
      "marketplace_product",
      req.params.id,
      `Deleted catalog product "${target.name}"`
    );
    res.json({ ok: true });
  });

  app.post("/api/console/marketplace/categories", requireAdminAal2, (req: AuthedRequest, res) => {
    const { name, description, imageUrl } = req.body || {};
    if (typeof name !== "string" || !name.trim()) {
      return res.status(400).json({ error: "Category name is required." });
    }
    const db = readDb();
    const slug = slugifyMarketplaceText(name);
    if (db.marketplaceCatalogCategories.some((c) => c.slug === slug)) {
      return res.status(409).json({ error: "A category with this slug already exists." });
    }
    const category = {
      id: `mcat-${slug}`,
      slug,
      name: name.trim(),
      description: typeof description === "string" ? description.trim() : "",
      imageUrl:
        typeof imageUrl === "string" && imageUrl.trim()
          ? imageUrl.trim()
          : "/src/assets/images/product_seeds_tomato_pack_1796543942341.jpg",
      displayOrder: db.marketplaceCatalogCategories.length + 1,
      isActive: true,
    };
    db.marketplaceCatalogCategories.push(category);
    writeDb(db);
    logAdminActivity(
      req.authUser?.email || "admin",
      "marketplace_category.created",
      "marketplace_category",
      category.id,
      `Added category "${category.name}"`
    );
    res.status(201).json(category);
  });

  app.post("/api/console/marketplace/sellers", requireAdminAal2, (req: AuthedRequest, res) => {
    try {
      const seller = upsertMarketplaceSeller(req.body || {});
      logAdminActivity(
        req.authUser?.email || "admin",
        "marketplace_seller.saved",
        "marketplace_seller",
        seller.id,
        `Saved seller "${seller.sellerName}" (${seller.verificationStatus})`
      );
      res.status(201).json(seller);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Invalid seller data." });
    }
  });

  app.put("/api/console/marketplace/sellers/:id", requireAdminAal2, (req: AuthedRequest, res) => {
    try {
      const seller = upsertMarketplaceSeller({ ...(req.body || {}), id: req.params.id });
      logAdminActivity(
        req.authUser?.email || "admin",
        "marketplace_seller.verified",
        "marketplace_seller",
        seller.id,
        `Updated seller "${seller.sellerName}" verification to ${seller.verificationStatus}`
      );
      res.json(seller);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Failed to update seller." });
    }
  });

  app.post("/api/console/marketplace/import-csv", requireAdminAal2, async (req: AuthedRequest, res) => {
    const { csvText } = req.body || {};
    if (typeof csvText !== "string" || !csvText.trim()) {
      return res.status(400).json({ error: "CSV content is required." });
    }
    try {
      const report = await bulkImportProductsFromCsv(csvText, supabaseServerAdmin);
      logAdminActivity(
        req.authUser?.email || "admin",
        "marketplace_catalog.csv_import",
        "marketplace_product",
        "bulk_csv",
        `Imported ${report.importedCount} products (${report.rejectedRows.length} rejected)`
      );
      res.json(report);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "CSV import failed." });
    }
  });

  app.post("/api/console/marketplace/check-links", requireAdminAal2, async (req: AuthedRequest, res) => {
    try {
      const { productIds } = req.body || {};
      const report = await checkProductLinksHealth(Array.isArray(productIds) ? productIds : undefined);
      logAdminActivity(
        req.authUser?.email || "admin",
        "marketplace_links.checked",
        "marketplace_product",
        "link_monitor",
        `Verified ${report.results.length} external retailer URLs`
      );
      res.json(report);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : "Link check failed." });
    }
  });

  // ---------------------------------------------------------------------------
  // MARUTHAM 2.0 INTELLIGENCE ROUTES (OUTBREAK RADAR, SOIL OCR, FARM MAP, ONDC)
  // ---------------------------------------------------------------------------
  app.get("/api/outbreaks/nearby", (req, res) => {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      return res.status(400).json({ error: "Valid lat and lon query parameters are required." });
    }
    const radiusKm = Math.min(25, Math.max(1, Number(req.query.radiusKm) || 10));
    const daysBack = Math.min(90, Math.max(1, Number(req.query.daysBack) || 30));
    const crop = typeof req.query.crop === "string" ? req.query.crop : undefined;
    const clusters = getNearbyOutbreakClusters({ lat, lon, radiusKm, daysBack, crop });
    res.json({
      clusters,
      radiusKm,
      daysBack,
      privacyNotice:
        "Coordinates are anonymized to ~1.5 km grid cells. Individual farmer GPS locations are never disclosed.",
    });
  });

  app.post("/api/outbreaks/report", requireAuth, (req: AuthedRequest, res) => {
    const { cropName, diseaseOrPestName, severity, confidenceScore, state, district, lat, lon } =
      req.body || {};
    const numLat = Number(lat);
    const numLon = Number(lon);
    if (!Number.isFinite(numLat) || !Number.isFinite(numLon) || !cropName || !diseaseOrPestName) {
      return res.status(400).json({
        error: "cropName, diseaseOrPestName, lat, and lon are required.",
      });
    }
    const record = reportOutbreakObservation({
      reporterUid: req.authUser!.id,
      cropName: String(cropName),
      diseaseOrPestName: String(diseaseOrPestName),
      severity: typeof severity === "string" ? severity : "Moderate",
      confidenceScore: typeof confidenceScore === "number" ? confidenceScore : null,
      state: typeof state === "string" ? state : "",
      district: typeof district === "string" ? district : "",
      lat: numLat,
      lon: numLon,
    });
    res.status(201).json({
      ok: true,
      id: record.id,
      approxGridLat: record.gridLat,
      approxGridLon: record.gridLon,
    });
  });

  app.get("/api/console/outbreaks", requireAdminAal2, (_req, res) => {
    res.json({ outbreaks: listAllOutbreaksForAdmin() });
  });

  app.put("/api/console/outbreaks/:id", requireAdminAal2, (req: AuthedRequest, res) => {
    const { moderationStatus, advisoryNote } = req.body || {};
    if (
      moderationStatus !== "active" &&
      moderationStatus !== "verified" &&
      moderationStatus !== "dismissed"
    ) {
      return res.status(400).json({ error: "Invalid moderationStatus" });
    }
    const updated = moderateOutbreakReport(req.params.id, moderationStatus, advisoryNote);
    if (!updated) return res.status(404).json({ error: "Outbreak report not found" });
    logAdminActivity(
      req.authUser?.email || "admin",
      "outbreak.moderated",
      "pest_outbreak",
      updated.id,
      `Set outbreak status to ${moderationStatus}`
    );
    res.json({ outbreak: updated });
  });

  app.post("/api/soil-card/ocr", async (req, res) => {
    const caller = await resolveAuthUser(req);
    const demoQuota = checkPublicDemoAiQuota(req, Boolean(caller));
    if (!demoQuota.allowed) {
      aiMetrics.rateLimitedCount += 1;
      recordAiErrorLog("/api/soil-card/ocr", 429, "Public demo quota exceeded");
      res.setHeader("Retry-After", String(demoQuota.retryAfterSec));
      return res.status(429).json({
        error: demoQuota.reason,
        demoQuotaReached: true,
      });
    }
    const perMinRate = checkAiRateLimit(req, (readDb().aiConfig || getDefaultAiConfig()).rateLimitPerMinute);
    if (!perMinRate.allowed) {
      recordAiErrorLog("/api/soil-card/ocr", 429, "Rate limit exceeded");
      res.setHeader("Retry-After", String(perMinRate.retryAfterSec));
      return res.status(429).json({
        error: `Too many requests. Please wait ${perMinRate.retryAfterSec} seconds and try again.`,
      });
    }
    try {
      const { imageBase64, mimeType } = req.body || {};
      const mime = typeof mimeType === "string" ? mimeType.trim().toLowerCase() : "";
      if (!imageBase64 || typeof imageBase64 !== "string" || !ALLOWED_CROP_IMAGE_MIMES.has(mime)) {
        return res.status(400).json({
          error: "A valid JPG, PNG, or WEBP Soil Health Card image is required.",
        });
      }
      if (Buffer.byteLength(imageBase64.trim(), "base64") > MAX_CROP_IMAGE_BYTES) {
        return res.status(400).json({ error: "Uploaded card image exceeds 10 MB limit." });
      }
      const imgBuf = Buffer.from(imageBase64.trim(), "base64");
      const imgExt = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
      const magicCheck = inspectUploadBufferMagicBytes(imgBuf, imgExt);
      if (!magicCheck.valid) {
        recordShieldEvent({
          eventType: "malicious_upload",
          severity: "high",
          sourceIp: getClientIp(req),
          targetPath: "/api/soil-card/ocr",
          actorHint: caller?.email,
          summary: magicCheck.reason || "Blocked invalid image signature on Soil Health Card OCR.",
          incrementBlocked: true,
        });
        return res.status(400).json({ error: magicCheck.reason || "Invalid image signature." });
      }
      const extracted = await extractSoilHealthCardWithOcr({
        imageBase64: imageBase64.trim(),
        mimeType: mime === "image/jpg" ? "image/jpeg" : mime,
      });
      res.json({ extracted, requiresFarmerVerification: true });
    } catch (err) {
      const msg = formatGeminiErrorMessage(err);
      recordAiErrorLog("/api/soil-card/ocr", 500, msg);
      res.status(500).json({ error: msg });
    }
  });

  app.get("/api/soil-tests", requireAuth, (req: AuthedRequest, res) => {
    res.json({ tests: listSoilTestsForUser(req.authUser!.id) });
  });

  app.post("/api/soil-tests", requireAuth, (req: AuthedRequest, res) => {
    const body = req.body || {};
    const toNumOrNull = (val: unknown) => {
      if (val === null || val === undefined || val === "") return null;
      const n = Number(val);
      return Number.isFinite(n) ? n : null;
    };
    const saved = saveSoilTestForUser({
      ownerUid: req.authUser!.id,
      cropName: typeof body.cropName === "string" ? body.cropName.trim().slice(0, 100) : "",
      soilType: typeof body.soilType === "string" ? body.soilType.trim().slice(0, 100) : "",
      nitrogenKgHa: toNumOrNull(body.nitrogenKgHa),
      phosphorusKgHa: toNumOrNull(body.phosphorusKgHa),
      potassiumKgHa: toNumOrNull(body.potassiumKgHa),
      ph: toNumOrNull(body.ph),
      organicCarbonPct: toNumOrNull(body.organicCarbonPct),
      ecDsM: toNumOrNull(body.ecDsM),
      sulphurPpm: toNumOrNull(body.sulphurPpm),
      zincPpm: toNumOrNull(body.zincPpm),
      boronPpm: toNumOrNull(body.boronPpm),
      testDate: typeof body.testDate === "string" && body.testDate.trim() ? body.testDate.trim().slice(0, 40) : null,
      labName: typeof body.labName === "string" && body.labName.trim() ? body.labName.trim().slice(0, 140) : null,
      extractionSource: body.extractionSource === "ocr_verified" ? "ocr_verified" : "manual",
      advisorySummary: typeof body.advisorySummary === "string" ? body.advisorySummary.trim().slice(0, 600) : "",
    });
    res.status(201).json({ test: saved });
  });

  app.get("/api/farm-fields", requireAuth, (req: AuthedRequest, res) => {
    res.json({ fields: listFarmFieldsForUser(req.authUser!.id) });
  });

  app.post("/api/farm-fields", requireAuth, (req: AuthedRequest, res) => {
    try {
      const { fieldName, cropName, sowingDate, soilType, coordinates } = req.body || {};
      if (!fieldName || !Array.isArray(coordinates)) {
        return res.status(400).json({ error: "fieldName and polygon coordinates array are required." });
      }
      const saved = saveFarmFieldForUser({
        ownerUid: req.authUser!.id,
        fieldName: String(fieldName),
        cropName: typeof cropName === "string" ? cropName : "",
        sowingDate: typeof sowingDate === "string" ? sowingDate : "",
        soilType: typeof soilType === "string" ? soilType : "",
        coordinates,
      });
      res.status(201).json({ field: saved });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : "Could not save field boundary." });
    }
  });

  app.delete("/api/farm-fields/:id", requireAuth, (req: AuthedRequest, res) => {
    const ok = deleteFarmFieldForUser(req.authUser!.id, req.params.id);
    if (!ok) return res.status(404).json({ error: "Farm field not found." });
    res.json({ ok: true });
  });

  app.get("/api/satellite/ndvi", (req, res) => {
    const fieldId = typeof req.query.fieldId === "string" ? req.query.fieldId : undefined;
    res.json(getSatelliteNdviStatusForField(fieldId));
  });

  app.get("/api/weather/alerts", async (req, res) => {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return res.status(400).json({ error: "Valid lat and lon parameters required." });
    }
    const wx = await fetchWeatherForCoords(lat, lon);
    if (!wx) {
      return res.status(502).json({ error: "Unable to fetch live Open-Meteo telemetry." });
    }
    res.json({
      weather: wx,
      advisoryNote:
        "Weather risk flags are field-level agronomic alerts derived from Open-Meteo observations and forecasts.",
    });
  });

  // ---------------------------------------------------------------------------
  // STATE-WISE DYNAMIC CROP CALENDAR
  // ---------------------------------------------------------------------------
  app.get("/api/crop-calendar/state-data", async (req, res) => {
    const state =
      typeof req.query.state === "string" && req.query.state.trim()
        ? req.query.state.trim()
        : "Karnataka";
    const district =
      typeof req.query.district === "string" && req.query.district.trim()
        ? req.query.district.trim()
        : undefined;
    const seasonRaw =
      typeof req.query.season === "string" && req.query.season.trim()
        ? req.query.season.trim()
        : undefined;
    const seasonFilter = seasonRaw && seasonRaw !== "All" ? seasonRaw : undefined;

    const baseline = getStateCalendarDataset({
      state,
      district,
      seasonFilter,
    });

    if (supabaseServerAdmin) {
      try {
        const { data: stateRow } = await supabaseServerAdmin
          .from("states")
          .select("id, name, seasons_summary, agro_climatic_summary, official_source")
          .ilike("name", baseline.state)
          .maybeSingle();

        if (stateRow?.id) {
          const { data: rows } = await supabaseServerAdmin
            .from("crop_calendar_entries")
            .select("*, crops(crop_name), districts(name)")
            .eq("state_id", stateRow.id);

          if (Array.isArray(rows) && rows.length > 0) {
            const dbEntries: StateCropCalendarEntry[] = rows
              .filter((row: Record<string, unknown>) => {
                const distObj = row.districts as { name?: string } | null;
                if (
                  distObj?.name &&
                  baseline.district &&
                  distObj.name.toLowerCase() !== baseline.district.toLowerCase()
                ) {
                  return false;
                }
                if (
                  seasonFilter &&
                  String(row.season || "").toLowerCase() !== seasonFilter.toLowerCase()
                ) {
                  return false;
                }
                return true;
              })
              .map((row: Record<string, unknown>) => {
                const cropObj = row.crops as { crop_name?: string } | null;
                const distObj = row.districts as { name?: string } | null;
                return {
                  id: String(row.id),
                  state: stateRow.name,
                  district: distObj?.name || baseline.district || null,
                  cropName: cropObj?.crop_name || "Regional Crop",
                  season: (row.season as StateCropCalendarEntry["season"]) || "Kharif",
                  bestSowingPeriod: String(row.best_sowing_period || ""),
                  landPreparation: String(row.land_preparation || ""),
                  seedSelection: String(row.seed_selection || ""),
                  sowingTransplanting: String(row.sowing_transplanting || ""),
                  fertilizerStages: String(row.fertilizer_stages || ""),
                  irrigationSchedule: String(row.irrigation_schedule || ""),
                  weedManagement: String(row.weed_management || ""),
                  pestDiseaseMonitoring: String(row.pest_disease_monitoring || ""),
                  harvestingPeriod: String(row.harvesting_period || ""),
                  postHarvestGuidance: String(row.post_harvest_guidance || ""),
                  monthlyActivities: Array.isArray(row.monthly_schedule)
                    ? (row.monthly_schedule as Array<{ month: string; activities: string }>)
                    : [],
                  growthStageReminders: Array.isArray(row.growth_stage_reminders)
                    ? (row.growth_stage_reminders as string[])
                    : [],
                  weatherAdjustments: String(row.weather_adjustments || ""),
                  officialSource: String(
                    row.official_source || stateRow.official_source || baseline.officialSource
                  ),
                  verifiedDate: String(row.verified_date || "2026-11-01"),
                };
              });

            if (dbEntries.length > 0) {
              return res.json({
                ...baseline,
                seasonsSummary: stateRow.seasons_summary || baseline.seasonsSummary,
                agroClimaticSummary: stateRow.agro_climatic_summary || baseline.agroClimaticSummary,
                officialSource: `${stateRow.official_source || baseline.officialSource} (Supabase DB)`,
                entries: dbEntries,
                dataSource: "supabase",
              });
            }
          }
        }
      } catch {
        // Fallback gracefully to verified structured dataset
      }
    }

    res.json({
      ...baseline,
      dataSource: "verified_calendar_dataset",
    });
  });

  // ---------------------------------------------------------------------------
  // WEATHER-AWARE SMART IRRIGATION EVALUATION & OBSERVATION LOGS
  // ---------------------------------------------------------------------------
  app.post("/api/irrigation/evaluate", (req, res) => {
    const body = req.body || {};
    const cropType =
      typeof body.cropType === "string" && body.cropType.trim()
        ? body.cropType.trim().slice(0, 80)
        : "Tomato";
    const growthStage =
      typeof body.growthStage === "string" && body.growthStage.trim()
        ? body.growthStage.trim().slice(0, 80)
        : "Vegetative";
    const soilType =
      typeof body.soilType === "string" && body.soilType.trim()
        ? body.soilType.trim().slice(0, 80)
        : "Red Loam";

    const evaluation = evaluateWeatherAwareIrrigation({
      cropType,
      growthStage,
      soilType,
      acreage: Math.max(0.1, Number(body.acreage) || 1),
      dripFlowLph: Math.max(200, Number(body.dripFlowLph) || 3500),
      observedRainfallMm: Math.max(0, Number(body.observedRainfallMm) || 0),
      soilMoisturePct: Math.min(100, Math.max(0, Number(body.soilMoisturePct) || 0)),
      forecastRainfall24hMm: Math.max(0, Number(body.forecastRainfall24hMm) || 0),
      forecastRainfall72hMm: Math.max(0, Number(body.forecastRainfall72hMm) || 0),
      forecastRainProbPct: Math.min(100, Math.max(0, Number(body.forecastRainProbPct) || 0)),
      temperatureC: Number.isFinite(Number(body.temperatureC)) ? Number(body.temperatureC) : 29,
      waterloggingObserved: Boolean(body.waterloggingObserved),
      scheduledDateReached: Boolean(body.scheduledDateReached),
      daysSinceLastIrrigation: Number.isFinite(Number(body.daysSinceLastIrrigation))
        ? Math.max(0, Number(body.daysSinceLastIrrigation))
        : undefined,
    });

    res.json({ evaluation });
  });

  app.get("/api/irrigation/observations", requireAuth, async (req: AuthedRequest, res) => {
    const uid = req.authUser!.id;
    if (supabaseServerAdmin) {
      try {
        const { data, error } = await supabaseServerAdmin
          .from("irrigation_logs")
          .select("*")
          .eq("owner_uid", uid)
          .order("created_at", { ascending: false })
          .limit(30);

        if (!error && Array.isArray(data) && data.length > 0) {
          return res.json({
            observations: data.map((row: Record<string, unknown>) => ({
              id: String(row.id),
              observedAt: String(row.observed_at || "").slice(0, 10),
              state: String(row.state_name || ""),
              district: String(row.district_name || ""),
              cropName: String(row.crop_name || ""),
              growthStage: String(row.growth_stage || ""),
              soilType: String(row.soil_type || ""),
              observedRainfallMm: Number(row.observed_rainfall_mm || 0),
              forecastRainfall24hMm: Number(row.forecast_rainfall_mm || 0),
              soilMoisturePct: Number(row.soil_moisture_pct || 0),
              waterloggingObserved: Boolean(row.waterlogging_observed),
              scheduledDateReached: Boolean(row.scheduled_date_reached),
              irrigationAppliedLitres: Number(row.irrigation_applied_litres || 0),
              recommendationStatus: String(row.recommendation_status || ""),
              notes: String(row.notes || ""),
            })),
          });
        }
      } catch {
        // Fallback to local persisted observations
      }
    }

    const db = readDb();
    const list = (db.irrigationObservations || [])
      .filter((entry) => entry.ownerUid === uid)
      .slice(0, 30);
    res.json({ observations: list });
  });

  app.post("/api/irrigation/observations", requireAuth, async (req: AuthedRequest, res) => {
    const uid = req.authUser!.id;
    const body = req.body || {};
    const nowIso = new Date().toISOString();
    const id = `obs-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;

    const entry = {
      id,
      ownerUid: uid,
      observedAt:
        typeof body.observedAt === "string" && body.observedAt.trim()
          ? body.observedAt.trim().slice(0, 20)
          : nowIso.slice(0, 10),
      state: typeof body.state === "string" ? body.state.trim().slice(0, 80) : "",
      district: typeof body.district === "string" ? body.district.trim().slice(0, 80) : "",
      cropName: typeof body.cropName === "string" ? body.cropName.trim().slice(0, 80) : "Crop",
      growthStage: typeof body.growthStage === "string" ? body.growthStage.trim().slice(0, 80) : "",
      soilType: typeof body.soilType === "string" ? body.soilType.trim().slice(0, 80) : "",
      observedRainfallMm: Math.max(0, Number(body.observedRainfallMm) || 0),
      forecastRainfall24hMm: Math.max(0, Number(body.forecastRainfall24hMm) || 0),
      soilMoisturePct: Math.min(100, Math.max(0, Number(body.soilMoisturePct) || 0)),
      waterloggingObserved: Boolean(body.waterloggingObserved),
      scheduledDateReached: Boolean(body.scheduledDateReached),
      irrigationAppliedLitres: Math.max(0, Number(body.irrigationAppliedLitres) || 0),
      recommendationStatus:
        typeof body.recommendationStatus === "string"
          ? body.recommendationStatus.trim().slice(0, 100)
          : "",
      notes: typeof body.notes === "string" ? body.notes.trim().slice(0, 400) : "",
      createdAt: nowIso,
    };

    if (supabaseServerAdmin) {
      try {
        await supabaseServerAdmin.from("irrigation_logs").insert({
          owner_uid: uid,
          observed_at: entry.observedAt,
          state_name: entry.state,
          district_name: entry.district,
          crop_name: entry.cropName,
          growth_stage: entry.growthStage,
          soil_type: entry.soilType,
          observed_rainfall_mm: entry.observedRainfallMm,
          forecast_rainfall_mm: entry.forecastRainfall24hMm,
          soil_moisture_pct: entry.soilMoisturePct,
          waterlogging_observed: entry.waterloggingObserved,
          scheduled_date_reached: entry.scheduledDateReached,
          irrigation_applied_litres: entry.irrigationAppliedLitres,
          recommendation_status: entry.recommendationStatus,
          notes: entry.notes,
        });
      } catch {
        // Persist locally even if Supabase table isn't provisioned yet
      }
    }

    const db = readDb();
    db.irrigationObservations = [entry, ...(db.irrigationObservations || [])].slice(0, 300);
    writeDb(db);
    res.status(201).json({ observation: entry });
  });

  // ---------------------------------------------------------------------------
  // MANDI PRICE INTELLIGENCE FEED (HONEST FRESHNESS + LIVE/REFERENCE TAGGING)
  // ---------------------------------------------------------------------------
  app.get("/api/mandi/prices", async (req, res) => {
    const commodityFilter =
      typeof req.query.commodity === "string" ? req.query.commodity.trim().toLowerCase() : "";
    const stateFilter =
      typeof req.query.state === "string" ? req.query.state.trim().toLowerCase() : "";

    // Curated reference baseline carries its honest historical benchmark timestamp
    const REFERENCE_BENCHMARK_UPDATED_AT = "2026-03-15T09:00:00.000Z";
    const rows: Array<{
      id: string;
      commodity: string;
      variety: string;
      market: string;
      district: string;
      state: string;
      minPrice: number;
      modalPrice: number;
      maxPrice: number;
      unit: string;
      trend: "Up" | "Steady" | "Soft";
      updatedAt: string;
      dataSource: string;
      isReferenceFallback: boolean;
    }> = [];

    if (supabaseServerAdmin) {
      try {
        const { data, error } = await supabaseServerAdmin
          .from("mandi_prices")
          .select("*")
          .order("updated_at", { ascending: false })
          .limit(200);

        if (!error && Array.isArray(data) && data.length > 0) {
          for (const item of data as Array<Record<string, unknown>>) {
            rows.push({
              id: String(item.id || `sb_${rows.length}`),
              commodity: String(item.commodity || ""),
              variety: String(item.variety || ""),
              market: String(item.market || ""),
              district: String(item.district || ""),
              state: String(item.state || ""),
              minPrice: Number(item.min_price ?? item.minPrice ?? 0),
              modalPrice: Number(item.modal_price ?? item.modalPrice ?? 0),
              maxPrice: Number(item.max_price ?? item.maxPrice ?? 0),
              unit: String(item.unit || "Quintal"),
              trend:
                item.trend === "Up" || item.trend === "Soft" ? item.trend : "Steady",
              updatedAt: String(item.updated_at || item.updatedAt || REFERENCE_BENCHMARK_UPDATED_AT),
              dataSource: "Supabase APMC Feed",
              isReferenceFallback: false,
            });
          }
        }
      } catch {
        // Non-blocking fallback to curated regional benchmarks
      }
    }

    const usingReferenceOnly = rows.length === 0;
    if (usingReferenceOnly) {
      REGIONAL_MANDI_RATES.forEach((r, idx) => {
        rows.push({
          id: `ref_${idx}`,
          commodity: r.commodity,
          variety: r.variety,
          market: r.market,
          district: r.district,
          state: r.state,
          minPrice: r.minPrice,
          modalPrice: r.modalPrice,
          maxPrice: r.maxPrice,
          unit: r.unit,
          trend: r.trend,
          updatedAt: REFERENCE_BENCHMARK_UPDATED_AT,
          dataSource: "MARUTHAM Curated APMC Reference Benchmark",
          isReferenceFallback: true,
        });
      });
    }

    const filtered = rows.filter((row) => {
      if (commodityFilter && !row.commodity.toLowerCase().includes(commodityFilter)) {
        return false;
      }
      if (stateFilter && row.state.toLowerCase() !== stateFilter) {
        return false;
      }
      return true;
    });

    res.json({
      prices: filtered,
      totalCount: filtered.length,
      isReferenceFallback: usingReferenceOnly,
      fetchedAt: new Date().toISOString(),
      sourceSummary: usingReferenceOnly
        ? "Curated regional APMC reference rates (not live today's auction feed; confirm at your local mandi before dispatch)."
        : "Live database APMC price records.",
    });
  });

  app.get("/api/ondc/status", (_req, res) => {
    res.json(getOndcStatus());
  });

  app.get("/api/ondc/search", (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q : "";
    const category = typeof req.query.category === "string" ? req.query.category : undefined;
    res.json(searchOndcBridgeCatalog(q, category));
  });

  app.get("/api/ondc/enquiries", requireAuth, (req: AuthedRequest, res) => {
    res.json({ enquiries: listOndcEnquiriesForUser(req.authUser!.id) });
  });

  app.post("/api/ondc/enquiries", requireAuth, (req: AuthedRequest, res) => {
    const { productId, productName, sellerName, quantity, deliveryPinCode, notes } = req.body || {};
    if (!productId || !productName || !deliveryPinCode) {
      return res.status(400).json({ error: "productId, productName, and deliveryPinCode are required." });
    }
    const enquiry = recordOndcEnquiry({
      ownerUid: req.authUser!.id,
      farmerName: req.authUser!.fullName,
      productId: String(productId),
      productName: String(productName),
      sellerName: typeof sellerName === "string" ? sellerName : "Verified Retailer",
      quantity: Number(quantity) || 1,
      deliveryPinCode: String(deliveryPinCode),
      notes: typeof notes === "string" ? notes : "",
    });
    res.status(201).json({ enquiry });
  });

  app.post("/api/offline/sync", requireAuth, (req: AuthedRequest, res) => {
    const { queueId, recordType } = req.body || {};
    if (!queueId || !recordType) {
      return res.status(400).json({ error: "queueId and recordType required." });
    }
    res.json({
      ok: true,
      queueId: String(queueId),
      syncedAt: new Date().toISOString(),
    });
  });

  app.get("/api/console/integrations/status", requireAdminAal2, async (_req, res) => {
    const providers = await getAdminIntegrationsStatusMatrix();
    res.json({ providers, checkedAt: new Date().toISOString() });
  });

  // ---------------------------------------------------------------------------
  // ZERO-TRUST ADMIN MASTER LOCK + MFA, PRIVILEGED PROXY & IMMUTABLE AUDIT LOGS
  // ---------------------------------------------------------------------------
  app.get("/api/console/security/mfa-status", requireAdmin, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const ip = getClientIp(req);
    const status = getAdminMfaStatus(user.id, user.email);
    const headerAal2 =
      typeof req.headers["x-admin-aal2-token"] === "string"
        ? req.headers["x-admin-aal2-token"].trim()
        : undefined;
    const tokenCheck = verifyAal2ElevationToken(headerAal2, user.id);
    const jwtAal = user.source === "supabase" ? extractJwtAalClaim(req) : null;

    const headerMaster =
      typeof req.headers["x-admin-master-token"] === "string"
        ? req.headers["x-admin-master-token"].trim()
        : undefined;
    const masterCheck = verifyMasterElevationToken(headerMaster, user.id);
    const masterConfig = getAdminMasterLockConfigStatus();
    const masterLockout = checkLockoutStatus(`master:${ip}:${user.id}`);
    const mfaLockout = checkLockoutStatus(`mfa:${ip}:${user.id}`);

    res.json({
      ...status,
      currentLevel: jwtAal === "aal2" || tokenCheck.valid ? "aal2" : "aal1",
      aal2ExpiresAt: tokenCheck.expiresAt || null,
      mfaLockout,
      masterLock: {
        configured: masterConfig.configured,
        source: masterConfig.source,
        updatedAt: masterConfig.updatedAt,
        unlocked: masterCheck.valid,
        expiresAt: masterCheck.expiresAt || null,
        lockout: masterLockout,
      },
    });
  });

  app.post("/api/console/security/master-lock/setup", requireAdmin, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const candidateKey = typeof req.body?.masterKey === "string" ? req.body.masterKey : "";
    try {
      const result = setupInitialAdminMasterKey(user.id, user.email, candidateKey);
      appendImmutableAuditLog({
        admin_id: user.id,
        admin_email: user.email,
        action: "admin.master_key_initialized",
        target_table: "auth_sessions",
        target_id: user.id,
        payload_diff: {
          before: { masterConfigured: false },
          after: { masterConfigured: true, source: result.source, expiresAt: result.expiresAt },
          reason: "Initial server-side scrypt Master Key claimed and verified",
        },
        ip_address: getClientIp(req),
        auth_assurance: "aal2",
      });
      res.status(201).json({
        masterUnlocked: true,
        masterToken: result.token,
        expiresAt: result.expiresAt,
        source: result.source,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Could not initialize Admin Master Key.",
      });
    }
  });

  app.post("/api/console/security/master-lock/verify", requireAdmin, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const ip = getClientIp(req);
    const bucketKey = `master:${ip}:${user.id}`;
    const preLock = checkLockoutStatus(bucketKey);
    if (preLock.locked) {
      res.setHeader("Retry-After", String(preLock.retryAfterSec));
      return res.status(423).json({
        error: `Admin Master Lock is temporarily locked for ${Math.ceil(
          preLock.retryAfterSec / 60
        )} minute(s) due to repeated failed attempts.`,
        lockedUntil: preLock.lockedUntil,
        retryAfterSec: preLock.retryAfterSec,
      });
    }

    const candidateKey = typeof req.body?.masterKey === "string" ? req.body.masterKey : "";
    try {
      const verified = verifyAdminMasterKey(user.id, user.email, candidateKey);
      clearLockoutBucket(bucketKey);
      appendImmutableAuditLog({
        admin_id: user.id,
        admin_email: user.email,
        action: "admin.master_key_verified",
        target_table: "auth_sessions",
        target_id: user.id,
        payload_diff: {
          before: { masterUnlocked: false },
          after: { masterUnlocked: true, source: verified.source, expiresAt: verified.expiresAt },
          reason: "Server-side Admin Master Key verified",
        },
        ip_address: ip,
        auth_assurance: "aal2",
      });
      res.json({
        masterUnlocked: true,
        masterToken: verified.token,
        expiresAt: verified.expiresAt,
        source: verified.source,
      });
    } catch (err) {
      const failState = recordLockoutFailure(
        req,
        bucketKey,
        "unauthorized_admin_probe",
        user.email,
        "Admin Master Key failure"
      );
      if (failState.locked) {
        res.setHeader("Retry-After", String(failState.retryAfterSec));
        return res.status(423).json({
          error: "Too many failed Master Key attempts. Admin unlock is locked for 15 minutes.",
          lockedUntil: failState.lockedUntil,
          retryAfterSec: failState.retryAfterSec,
        });
      }
      res.status(401).json({
        error: err instanceof Error ? err.message : "Invalid Admin Master Key.",
        attemptsRemaining: Math.max(0, 5 - failState.attemptsInWindow),
      });
    }
  });

  app.post("/api/console/security/master-lock/lock", requireAdmin, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    appendImmutableAuditLog({
      admin_id: user.id,
      admin_email: user.email,
      action: "admin.master_key_locked",
      target_table: "auth_sessions",
      target_id: user.id,
      payload_diff: {
        before: { masterUnlocked: true },
        after: { masterUnlocked: false },
        reason: "Manual or scheduled Admin Master Lock engaged",
      },
      ip_address: getClientIp(req),
      auth_assurance: "aal2",
    });
    res.json({ ok: true, masterUnlocked: false });
  });

  app.post("/api/console/security/mfa/enroll", requireAdmin, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const result = enrollAdminTotpFactor(user.id, user.email);
    res.json(result);
  });

  app.post("/api/console/security/mfa/verify", requireAdmin, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const ip = getClientIp(req);
    const mfaBucket = `mfa:${ip}:${user.id}`;
    const preLock = checkLockoutStatus(mfaBucket);
    if (preLock.locked) {
      res.setHeader("Retry-After", String(preLock.retryAfterSec));
      return res.status(423).json({
        error: `MFA verification is temporarily locked for ${Math.ceil(
          preLock.retryAfterSec / 60
        )} minute(s) due to repeated invalid codes.`,
        lockedUntil: preLock.lockedUntil,
        retryAfterSec: preLock.retryAfterSec,
      });
    }
    const code = typeof req.body?.code === "string" ? req.body.code : "";
    try {
      const elevated = verifyAndElevateAdminTotp(user.id, user.email, code);
      clearLockoutBucket(mfaBucket);
      appendImmutableAuditLog({
        admin_id: user.id,
        admin_email: user.email,
        action: "admin.mfa_verified",
        target_table: "auth_sessions",
        target_id: user.id,
        payload_diff: {
          before: { aal: "aal1" },
          after: { aal: "aal2", expiresAt: elevated.expiresAt },
          reason: "6-digit TOTP challenge verified",
        },
        ip_address: ip,
        auth_assurance: "aal2",
      });
      res.json({
        aal: "aal2",
        aal2Token: elevated.token,
        expiresAt: elevated.expiresAt,
      });
    } catch (err) {
      const failState = recordLockoutFailure(
        req,
        mfaBucket,
        "unauthorized_admin_probe",
        user.email,
        "Admin MFA TOTP failure"
      );
      if (failState.locked) {
        res.setHeader("Retry-After", String(failState.retryAfterSec));
        return res.status(423).json({
          error: "Too many failed verification codes. Admin unlock is locked for 15 minutes.",
          lockedUntil: failState.lockedUntil,
          retryAfterSec: failState.retryAfterSec,
        });
      }
      res.status(400).json({
        error: err instanceof Error ? err.message : "Invalid TOTP verification code.",
      });
    }
  });

  // Email-Bound Passkey QR (issue/rotate & scan-to-unlock)
  app.post("/api/console/security/passkey/qr", requireAdmin, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const rotate = Boolean(req.body?.rotate);
    const issued = issueEmailPasskeyQrToken(user.email, rotate);
    if (rotate) {
      appendImmutableAuditLog({
        admin_id: user.id,
        admin_email: user.email,
        action: "admin.passkey_qr_rotated",
        target_table: "auth_passkeys",
        target_id: issued.keyId,
        payload_diff: {
          before: { rotated: true },
          after: { keyId: issued.keyId, email: issued.email },
          reason: "Admin generated or rotated Email Passkey QR",
        },
        ip_address: getClientIp(req),
        auth_assurance: "aal2",
      });
    }
    res.json(issued);
  });

  app.post("/api/console/security/passkey/verify-qr", requireAdmin, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const ip = getClientIp(req);
    const mfaBucket = `mfa:${ip}:${user.id}`;
    const preLock = checkLockoutStatus(mfaBucket);
    if (preLock.locked) {
      res.setHeader("Retry-After", String(preLock.retryAfterSec));
      return res.status(423).json({
        error: `Admin passkey verification is temporarily locked for ${Math.ceil(
          preLock.retryAfterSec / 60
        )} minute(s).`,
        lockedUntil: preLock.lockedUntil,
        retryAfterSec: preLock.retryAfterSec,
      });
    }

    const qrToken = typeof req.body?.qrToken === "string" ? req.body.qrToken : "";
    if (!qrToken.trim()) {
      return res.status(400).json({ error: "Scanned Passkey QR token is required." });
    }
    try {
      const elevated = verifyEmailPasskeyQrToken(user.id, user.email, qrToken);
      clearLockoutBucket(mfaBucket);
      appendImmutableAuditLog({
        admin_id: user.id,
        admin_email: user.email,
        action: "admin.passkey_qr_unlocked",
        target_table: "auth_sessions",
        target_id: user.id,
        payload_diff: {
          before: { aal: "aal1" },
          after: { aal: "aal2", method: "email_passkey_qr", expiresAt: elevated.expiresAt },
          reason: "Email-bound Passkey QR scanned and verified",
        },
        ip_address: ip,
        auth_assurance: "aal2",
      });
      res.json({
        aal: "aal2",
        aal2Token: elevated.token,
        expiresAt: elevated.expiresAt,
      });
    } catch (err) {
      const failState = recordLockoutFailure(
        req,
        mfaBucket,
        "unauthorized_admin_probe",
        user.email,
        "Admin Passkey QR failure"
      );
      if (failState.locked) {
        res.setHeader("Retry-After", String(failState.retryAfterSec));
        return res.status(423).json({
          error: "Too many failed passkey scans. Admin unlock is locked for 15 minutes.",
          lockedUntil: failState.lockedUntil,
          retryAfterSec: failState.retryAfterSec,
        });
      }
      res.status(400).json({
        error: err instanceof Error ? err.message : "Invalid Passkey QR.",
      });
    }
  });

  // WebAuthn Device Passkey (Touch ID / Face ID / Windows Hello)
  app.post("/api/console/security/passkey/webauthn/challenge", requireAdmin, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const status = getAdminMfaStatus(user.id, user.email);
    const issued = createWebAuthnChallenge(user.email);
    res.json({
      ...issued,
      allowCredentials: status.webauthnCredentials.map((c) => c.credentialId),
      rpId: req.hostname,
      user: {
        id: user.id,
        name: user.email,
        displayName: user.fullName || user.email,
      },
    });
  });

  app.post("/api/console/security/passkey/webauthn/register", requireAdmin, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const { credentialId, clientDataJSON, publicKeySpkiBase64, label } = req.body || {};
    if (typeof credentialId !== "string" || typeof clientDataJSON !== "string") {
      return res.status(400).json({ error: "Missing WebAuthn registration payload." });
    }
    try {
      const elevated = registerWebAuthnPasskey(user.id, user.email, {
        credentialId,
        clientDataJSON,
        publicKeySpkiBase64: typeof publicKeySpkiBase64 === "string" ? publicKeySpkiBase64 : undefined,
        label: typeof label === "string" ? label : undefined,
      });
      appendImmutableAuditLog({
        admin_id: user.id,
        admin_email: user.email,
        action: "admin.passkey_biometric_registered",
        target_table: "auth_passkeys",
        target_id: credentialId.slice(0, 32),
        payload_diff: {
          before: null,
          after: { label: label || "Device Passkey", email: user.email },
          reason: "Device biometric passkey registered & session unlocked",
        },
        ip_address: getClientIp(req),
        auth_assurance: "aal2",
      });
      res.json({
        aal: "aal2",
        aal2Token: elevated.token,
        expiresAt: elevated.expiresAt,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Failed to register device passkey.",
      });
    }
  });

  app.post("/api/console/security/passkey/webauthn/verify", requireAdmin, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const ip = getClientIp(req);
    const mfaBucket = `mfa:${ip}:${user.id}`;
    const preLock = checkLockoutStatus(mfaBucket);
    if (preLock.locked) {
      res.setHeader("Retry-After", String(preLock.retryAfterSec));
      return res.status(423).json({
        error: `Device passkey unlock is temporarily locked for ${Math.ceil(
          preLock.retryAfterSec / 60
        )} minute(s).`,
        lockedUntil: preLock.lockedUntil,
        retryAfterSec: preLock.retryAfterSec,
      });
    }

    const { credentialId, clientDataJSON, authenticatorData, signature } = req.body || {};
    if (
      typeof credentialId !== "string" ||
      typeof clientDataJSON !== "string" ||
      typeof authenticatorData !== "string" ||
      typeof signature !== "string"
    ) {
      return res.status(400).json({ error: "Missing WebAuthn assertion fields." });
    }
    try {
      const elevated = verifyWebAuthnPasskeyAssertion(user.id, user.email, {
        credentialId,
        clientDataJSON,
        authenticatorData,
        signature,
      });
      clearLockoutBucket(mfaBucket);
      appendImmutableAuditLog({
        admin_id: user.id,
        admin_email: user.email,
        action: "admin.passkey_biometric_unlocked",
        target_table: "auth_sessions",
        target_id: user.id,
        payload_diff: {
          before: { aal: "aal1" },
          after: { aal: "aal2", method: "webauthn_passkey", expiresAt: elevated.expiresAt },
          reason: "Device passkey verified",
        },
        ip_address: ip,
        auth_assurance: "aal2",
      });
      res.json({
        aal: "aal2",
        aal2Token: elevated.token,
        expiresAt: elevated.expiresAt,
      });
    } catch (err) {
      recordLockoutFailure(
        req,
        mfaBucket,
        "unauthorized_admin_probe",
        user.email,
        "Admin WebAuthn passkey failure"
      );
      res.status(400).json({
        error: err instanceof Error ? err.message : "Device passkey verification failed.",
      });
    }
  });

  app.post("/api/console/security/mfa/downgrade", requireAdmin, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const reason =
      typeof req.body?.reason === "string" && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 200)
        : "15-minute admin inactivity auto-lock";
    appendImmutableAuditLog({
      admin_id: user.id,
      admin_email: user.email,
      action: "admin.mfa_downgraded",
      target_table: "auth_sessions",
      target_id: user.id,
      payload_diff: {
        before: { aal: "aal2", masterUnlocked: true },
        after: { aal: "aal1", masterUnlocked: false },
        reason,
      },
      ip_address: getClientIp(req),
      auth_assurance: "aal2",
    });
    res.json({ ok: true, aal: "aal1", masterUnlocked: false });
  });

  app.get("/api/console/security/audit-logs", requireAdminAal2, async (_req, res) => {
    const localLogs = listImmutableAuditLogs(150);
    let supabaseLogs: unknown[] = [];
    if (supabaseServerAdmin) {
      try {
        const { data } = await supabaseServerAdmin
          .from("admin_audit_logs")
          .select("id, admin_id, actor_email, action, target_table, target_id, payload_diff, ip_address, created_at")
          .order("created_at", { ascending: false })
          .limit(100);
        if (Array.isArray(data)) supabaseLogs = data;
      } catch {
        // non-blocking
      }
    }
    res.json({
      logs: localLogs,
      supabaseLogs,
      immutableEnforced: true,
    });
  });

  app.post("/api/console/security/admin-action", requireAdminAal2, async (req: AuthedRequest, res) => {
    const parsed = AdminPrivilegedActionSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: "Invalid admin action payload.",
        issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
      });
    }

    const user = req.authUser!;
    const ip =
      (typeof req.headers["x-forwarded-for"] === "string"
        ? req.headers["x-forwarded-for"].split(",")[0]?.trim()
        : null) ||
      req.socket.remoteAddress ||
      null;

    try {
      const outcome = await executePrivilegedAdminMutation({
        payload: parsed.data,
        adminId: user.id,
        adminEmail: user.email,
        ipAddress: ip,
        supabaseAdmin: supabaseServerAdmin,
        localDbHelpers: {
          updateUserAccountStatus: (targetUserId, accountStatus) => {
            const db = readDb();
            const target = db.users.find((u) => u.id === targetUserId);
            if (!target) return null;
            const before = {
              id: target.id,
              email: target.email,
              accountStatus: target.accountStatus || "active",
            };
            target.accountStatus = accountStatus;
            writeDb(db);
            return {
              before,
              after: {
                id: target.id,
                email: target.email,
                accountStatus: target.accountStatus,
              },
            };
          },
        },
      });
      res.json({ ok: true, ...outcome });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : "Privileged mutation failed.",
      });
    }
  });

  // ---------------------------------------------------------------------------
  // MARUTHAM SMART FARMER DATA COLLECTION BOT API
  // ---------------------------------------------------------------------------
  const FORBIDDEN_SMART_BOT_KEY_RE =
    /(password|passcode|otp|pin|secret|token|api[_-]?key|aadhaar|pan_number|cvv|bank_account|ifsc)/i;

  function sanitizeSmartBotAnswers(raw: unknown): Record<string, unknown> {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (FORBIDDEN_SMART_BOT_KEY_RE.test(k)) continue;
      if (typeof v === "string") {
        clean[k] = v.trim().slice(0, 400);
      } else if (typeof v === "number" || typeof v === "boolean") {
        clean[k] = v;
      } else if (Array.isArray(v)) {
        clean[k] = v.map((item) => String(item).trim().slice(0, 100)).filter(Boolean).slice(0, 30);
      }
    }
    return clean;
  }

  app.get("/api/smart-data-bot/profile", requireAuth, (req: AuthedRequest, res) => {
    const user = req.authUser;
    if (!user) return res.status(401).json({ error: "Authentication required." });
    const db = readDb();
    const record = db.smartDataProfiles?.[user.id] || null;
    res.json({ profile: record });
  });

  app.put("/api/smart-data-bot/profile", requireAuth, async (req: AuthedRequest, res) => {
    const user = req.authUser;
    if (!user) return res.status(401).json({ error: "Authentication required." });

    const { consentGiven, consentGranted, consentTimestamp, consentUpdatedAt, skippedFields, language, answers } =
      req.body || {};
    const cleanAnswers = sanitizeSmartBotAnswers(answers);
    const now = new Date().toISOString();
    const resolvedConsent = Boolean(consentGiven ?? consentGranted);
    const resolvedTimestamp =
      typeof consentTimestamp === "string"
        ? consentTimestamp
        : typeof consentUpdatedAt === "string"
        ? consentUpdatedAt
        : resolvedConsent
        ? now
        : null;
    const cleanSkipped = Array.isArray(skippedFields)
      ? Array.from(new Set(skippedFields.map((s) => String(s).trim().slice(0, 80)).filter(Boolean))).slice(0, 30)
      : [];

    const db = readDb();
    if (!db.smartDataProfiles) db.smartDataProfiles = {};
    const record: SmartFarmerDataProfileRecord = {
      uid: user.id,
      email: user.email,
      consentGiven: resolvedConsent,
      consentTimestamp: resolvedTimestamp,
      language: typeof language === "string" ? language.slice(0, 40) : "English",
      answers: cleanAnswers,
      skippedFields: cleanSkipped,
      updatedAt: now,
    };
    db.smartDataProfiles[user.id] = record;
    writeDb(db);

    if (supabaseServerAdmin) {
      try {
        await supabaseServerAdmin.from("farmer_data_profiles").upsert(
          {
            user_id: user.id,
            email: user.email,
            consent_given: record.consentGiven,
            consent_timestamp: record.consentTimestamp,
            preferred_language: record.language,
            answers: record.answers,
            skipped_fields: record.skippedFields,
            updated_at: record.updatedAt,
          },
          { onConflict: "user_id" }
        );
      } catch {
        // non-fatal dual persistence fallback
      }
    }

    res.json({ ok: true, profile: record });
  });

  app.delete("/api/smart-data-bot/profile", requireAuth, async (req: AuthedRequest, res) => {
    const user = req.authUser;
    if (!user) return res.status(401).json({ error: "Authentication required." });

    const db = readDb();
    if (db.smartDataProfiles && db.smartDataProfiles[user.id]) {
      delete db.smartDataProfiles[user.id];
      writeDb(db);
    }

    if (supabaseServerAdmin) {
      try {
        await supabaseServerAdmin.from("farmer_data_profiles").delete().eq("user_id", user.id);
      } catch {
        // non-fatal
      }
    }

    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // MARUTHAM AI SELF-HEALING ENGINE ENDPOINTS
  // ---------------------------------------------------------------------------
  app.get("/api/self-healing/farmer-status", (_req, res) => {
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.json(getPublicFarmerHealthSummary());
  });

  app.post("/api/self-healing/report", (req, res) => {
    if (!checkSelfHealingReportLimit(req)) {
      res.setHeader("Retry-After", "60");
      return res.status(429).json({ error: "Diagnostic report rate limit reached. Try again shortly." });
    }
    const { category, severity, sourceRoute, errorMessage } = req.body || {};
    if (typeof errorMessage !== "string" || !errorMessage.trim()) {
      return res.status(400).json({ error: "Error message is required." });
    }
    const allowedCategories = new Set([
      "frontend_runtime",
      "api_failure",
      "ai_service",
      "database_sync",
      "auth_error",
      "asset_broken",
      "performance",
      "navigation",
    ]);
    const safeCategory = allowedCategories.has(category) ? category : "frontend_runtime";
    const allowedSeverity = new Set(["low", "medium", "high", "critical"]);
    const safeSeverity = allowedSeverity.has(severity) ? severity : "medium";

    const incident = reportAndDiagnoseIncident({
      category: safeCategory,
      severity: safeSeverity,
      sourceRoute: typeof sourceRoute === "string" ? sourceRoute.slice(0, 140) : "/",
      errorMessage: errorMessage.slice(0, 320),
    });
    res.status(201).json({ ok: true, incident });
  });

  app.get("/api/console/self-healing/incidents", requireAdminAal2, (_req, res) => {
    res.json({ incidents: listAllSelfHealingIncidents() });
  });

  app.post("/api/console/self-healing/approve", requireAdminAal2, (req: AuthedRequest, res) => {
    const { incidentId } = req.body || {};
    if (typeof incidentId !== "string" || !incidentId.trim()) {
      return res.status(400).json({ error: "incidentId is required." });
    }
    const adminEmail = req.authUser?.email || "admin";
    const outcome = approveAndDeployIncident(incidentId.trim(), adminEmail);

    appendImmutableAuditLog({
      admin_id: req.authUser?.id || "admin",
      admin_email: adminEmail,
      action: outcome.ok ? "self_healing.approved_and_verified" : "self_healing.approval_blocked_or_rolled_back",
      target_table: "self_healing_incidents",
      target_id: incidentId.trim(),
      payload_diff: {
        before: null,
        after: outcome.incident ? { stage: outcome.incident.stage, checkpointBackupId: outcome.incident.checkpointBackupId } : null,
        reason: outcome.message,
      },
      ip_address: req.ip || null,
      auth_assurance: "aal2",
    });

    if (!outcome.ok) {
      return res.status(400).json({ error: outcome.message, incident: outcome.incident });
    }
    res.json(outcome);
  });

  app.post("/api/console/self-healing/rollback", requireAdminAal2, (req: AuthedRequest, res) => {
    const { incidentId } = req.body || {};
    if (typeof incidentId !== "string" || !incidentId.trim()) {
      return res.status(400).json({ error: "incidentId is required." });
    }
    const adminEmail = req.authUser?.email || "admin";
    const outcome = rollbackIncidentRepair(incidentId.trim(), adminEmail);

    appendImmutableAuditLog({
      admin_id: req.authUser?.id || "admin",
      admin_email: adminEmail,
      action: "self_healing.manual_rollback",
      target_table: "self_healing_incidents",
      target_id: incidentId.trim(),
      payload_diff: {
        before: null,
        after: outcome.incident ? { stage: outcome.incident.stage } : null,
        reason: outcome.message,
      },
      ip_address: req.ip || null,
      auth_assurance: "aal2",
    });

    if (!outcome.ok) {
      return res.status(400).json({ error: outcome.message });
    }
    res.json(outcome);
  });

  // ---------------------------------------------------------------------------
  // MARUTHAM SHIELD CYBERSECURITY EVENTS & REVIEW
  // ---------------------------------------------------------------------------
  app.get("/api/console/shield/events", requireAdminAal2, (_req, res) => {
    res.json(getShieldSummaryAndEvents());
  });

  app.post("/api/console/shield/events/:id/review", requireAdminAal2, (req: AuthedRequest, res) => {
    const { status, note } = req.body || {};
    if (status !== "reviewed_benign" && status !== "flagged_manual_action") {
      return res.status(400).json({ error: "Status must be reviewed_benign or flagged_manual_action." });
    }
    const adminEmail = req.authUser?.email || "admin";
    const updated = reviewShieldEvent(req.params.id, status, adminEmail, note);
    if (!updated) {
      return res.status(404).json({ error: "Security event not found." });
    }

    appendImmutableAuditLog({
      admin_id: req.authUser?.id || "admin",
      admin_email: adminEmail,
      action: `shield_event.${status}`,
      target_table: "security_events",
      target_id: updated.id,
      payload_diff: {
        before: null,
        after: { status: updated.status, eventType: updated.eventType },
        reason: typeof note === "string" && note.trim() ? note.trim() : `Reviewed by ${adminEmail}`,
      },
      ip_address: req.ip || null,
      auth_assurance: "aal2",
    });

    res.json({ ok: true, event: updated });
  });

  // ---------------------------------------------------------------------------
  // ADMIN SOFT-DELETE MESSAGE ARCHIVE (NOTIFICATIONS, COMMUNITY, EXPERT Q&A, MARKETPLACE)
  // ---------------------------------------------------------------------------
  app.get("/api/console/messages", requireAdminAal2, (_req, res) => {
    const db = readDb();
    res.json({
      deletedMessages: db.deletedMessages || [],
    });
  });

  app.post("/api/console/messages/soft-delete", requireAdminAal2, (req: AuthedRequest, res) => {
    const { sourceModule, originalId, parentPostId, titleOrPreview, authorName, payloadSnapshot, deletionReason } =
      req.body || {};
    const validModules = new Set([
      "notifications",
      "community_post",
      "community_reply",
      "expert_question",
      "marketplace_listing",
    ]);
    if (!validModules.has(sourceModule) || typeof originalId !== "string" || !originalId.trim()) {
      return res.status(400).json({ error: "Valid sourceModule and originalId are required." });
    }

    const adminId = req.authUser?.id || "admin";
    const adminEmail = req.authUser?.email || "admin";
    const cleanReason =
      typeof deletionReason === "string" && deletionReason.trim()
        ? deletionReason.trim().slice(0, 240)
        : "Removed by platform administrator";
    const now = new Date().toISOString();

    const db = readDb();
    if (!db.deletedMessages) db.deletedMessages = [];

    const record: DeletedMessageRecord = {
      id: `del-${crypto.randomUUID().slice(0, 12)}`,
      sourceModule,
      originalId: originalId.trim(),
      parentPostId: typeof parentPostId === "string" ? parentPostId.trim() : undefined,
      titleOrPreview:
        typeof titleOrPreview === "string" && titleOrPreview.trim()
          ? titleOrPreview.trim().slice(0, 180)
          : originalId.trim(),
      authorName: typeof authorName === "string" ? authorName.trim().slice(0, 100) : undefined,
      payloadSnapshot:
        payloadSnapshot && typeof payloadSnapshot === "object" && !Array.isArray(payloadSnapshot)
          ? (payloadSnapshot as Record<string, unknown>)
          : { id: originalId.trim() },
      deletedByAdminId: adminId,
      deletedByAdminEmail: adminEmail,
      deletionReason: cleanReason,
      deletedAt: now,
    };

    // Synchronize removal with local store collections when applicable
    if (sourceModule === "community_post") {
      db.communityPosts = db.communityPosts.filter((p) => p.id !== originalId);
    } else if (sourceModule === "community_reply" && parentPostId) {
      db.communityPosts = db.communityPosts.map((p) =>
        p.id === parentPostId
          ? { ...p, replies: p.replies.filter((r) => r.id !== originalId) }
          : p
      );
    } else if (sourceModule === "expert_question") {
      db.expertQuestions = db.expertQuestions.filter((q) => q.id !== originalId);
    } else if (sourceModule === "marketplace_listing") {
      db.marketplaceListings = db.marketplaceListings.filter((l) => l.id !== originalId);
    }

    db.deletedMessages.unshift(record);
    db.deletedMessages = db.deletedMessages.slice(0, 500);
    writeDb(db);

    logAdminActivity(
      adminEmail,
      "message.soft_deleted",
      sourceModule,
      originalId,
      `Soft-deleted ${sourceModule} (${record.titleOrPreview}): ${cleanReason}`
    );

    appendImmutableAuditLog({
      admin_id: adminId,
      admin_email: adminEmail,
      action: "message.soft_deleted",
      target_table: sourceModule,
      target_id: originalId,
      payload_diff: {
        before: record.payloadSnapshot,
        after: { archiveId: record.id, deletedAt: now },
        reason: cleanReason,
      },
      ip_address: req.ip || null,
      auth_assurance: "aal2",
    });

    res.status(201).json({ ok: true, archiveRecord: record });
  });

  app.post("/api/console/messages/:id/restore", requireAdminAal2, (req: AuthedRequest, res) => {
    const db = readDb();
    const list = db.deletedMessages || [];
    const target = list.find((item) => item.id === req.params.id);
    if (!target) {
      return res.status(404).json({ error: "Archived deleted message not found." });
    }
    if (target.permanentlyPurgedAt) {
      return res.status(400).json({ error: "This message was permanently purged and cannot be restored." });
    }

    const adminId = req.authUser?.id || "admin";
    const adminEmail = req.authUser?.email || "admin";
    const now = new Date().toISOString();

    // Restore into local mirror store when payload matches schema
    if (target.sourceModule === "community_post" && target.payloadSnapshot?.title) {
      const snap = target.payloadSnapshot as Record<string, unknown>;
      if (!db.communityPosts.some((p) => p.id === target.originalId)) {
        db.communityPosts.unshift({
          id: target.originalId,
          authorName: String(snap.authorName || "Farmer"),
          district: String(snap.district || "General"),
          cropTag: String(snap.cropTag || snap.cropName || "General"),
          title: String(snap.title),
          body: String(snap.body || ""),
          replies: Array.isArray(snap.replies) ? (snap.replies as CommunityPostRecord["replies"]) : [],
          createdAt: String(snap.createdAt || now),
        });
      }
    } else if (target.sourceModule === "expert_question" && target.payloadSnapshot?.question) {
      const snap = target.payloadSnapshot as Record<string, unknown>;
      if (!db.expertQuestions.some((q) => q.id === target.originalId)) {
        db.expertQuestions.unshift({
          id: target.originalId,
          farmerName: String(snap.farmerName || "Farmer"),
          crop: String(snap.crop || "General"),
          district: String(snap.district || "General"),
          question: String(snap.question),
          expertName: String(snap.expertName || "Specialist"),
          status: snap.status === "Answered" ? "Answered" : "Open",
          answer: String(snap.answer || ""),
          createdAt: String(snap.createdAt || now),
        });
      }
    }

    target.restoredAt = now;
    target.restoredByEmail = adminEmail;
    writeDb(db);

    logAdminActivity(adminEmail, "message.restored", target.sourceModule, target.originalId, "Restored from soft-delete archive");
    appendImmutableAuditLog({
      admin_id: adminId,
      admin_email: adminEmail,
      action: "message.restored",
      target_table: target.sourceModule,
      target_id: target.originalId,
      payload_diff: {
        before: null,
        after: { restoredAt: now, archiveId: target.id },
        reason: "Admin restored soft-deleted message",
      },
      ip_address: req.ip || null,
      auth_assurance: "aal2",
    });

    res.json({ ok: true, archiveRecord: target });
  });

  app.delete("/api/console/messages/:id/purge", requireAdminAal2, (req: AuthedRequest, res) => {
    const db = readDb();
    const list = db.deletedMessages || [];
    const target = list.find((item) => item.id === req.params.id);
    if (!target) {
      return res.status(404).json({ error: "Archived message not found." });
    }
    const adminId = req.authUser?.id || "admin";
    const adminEmail = req.authUser?.email || "admin";
    const now = new Date().toISOString();

    target.permanentlyPurgedAt = now;
    target.payloadSnapshot = { purged: true, purgedBy: adminEmail, purgedAt: now };
    writeDb(db);

    appendImmutableAuditLog({
      admin_id: adminId,
      admin_email: adminEmail,
      action: "message.permanently_purged",
      target_table: target.sourceModule,
      target_id: target.originalId,
      payload_diff: {
        before: null,
        after: { purgedAt: now },
        reason: "Admin permanently purged archived message snapshot",
      },
      ip_address: req.ip || null,
      auth_assurance: "aal2",
    });

    res.json({ ok: true });
  });

  // ---------------------------------------------------------------------------
  // AUTOMATED BACKUP & RECOVERY ENDPOINTS
  // ---------------------------------------------------------------------------
  app.get("/api/console/backups", requireAdminAal2, (_req, res) => {
    res.json(listBackupSnapshots());
  });

  app.post("/api/console/backups/create", requireAdminAal2, (req: AuthedRequest, res) => {
    const adminEmail = req.authUser?.email || "admin";
    const note = typeof req.body?.note === "string" ? req.body.note : "Manual verified backup triggered by admin";
    const snapshot = createBackupSnapshot({
      trigger: "manual",
      createdBy: adminEmail,
      note,
    });
    appendImmutableAuditLog({
      admin_id: req.authUser?.id || "admin",
      admin_email: adminEmail,
      action: "backup.manual_created",
      target_table: "system_backups",
      target_id: snapshot.id,
      payload_diff: {
        before: null,
        after: { status: snapshot.status, totalSizeBytes: snapshot.totalSizeBytes },
        reason: note,
      },
      ip_address: req.ip || null,
      auth_assurance: "aal2",
    });
    res.status(201).json({ ok: true, backup: snapshot });
  });

  app.post("/api/console/backups/:id/verify", requireAdminAal2, (req: AuthedRequest, res) => {
    const result = verifyBackupSnapshot(req.params.id);
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.post("/api/console/backups/:id/restore", requireAdminAal2, (req: AuthedRequest, res) => {
    const adminEmail = req.authUser?.email || "admin";
    const result = restoreBackupSnapshot(req.params.id, adminEmail);
    appendImmutableAuditLog({
      admin_id: req.authUser?.id || "admin",
      admin_email: adminEmail,
      action: result.ok ? "backup.restored" : "backup.restore_failed",
      target_table: "system_backups",
      target_id: req.params.id,
      payload_diff: {
        before: null,
        after: { safetyCheckpointId: result.safetyCheckpointId },
        reason: result.message,
      },
      ip_address: req.ip || null,
      auth_assurance: "aal2",
    });
    if (!result.ok) {
      return res.status(400).json({ error: result.message });
    }
    res.json(result);
  });

  // ---------------------------------------------------------------------------
  // MARUTHAM SAFETY CENTRE — REAL VERIFIED STATUS MATRIX
  // ---------------------------------------------------------------------------
  app.get("/api/console/safety-centre/status", requireAdminAal2, async (_req, res) => {
    const nowIso = new Date().toISOString();
    const db = readDb();
    const shield = getShieldSummaryAndEvents();
    const incidents = listAllSelfHealingIncidents();
    const backupsInfo = listBackupSnapshots();
    const cacheStats = getAssistantCacheStats();
    const auditLogs = listImmutableAuditLogs(40);
    const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY?.trim());
    const hasSupabaseUrl = Boolean(process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL);
    const hasSupabaseService = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());

    let supabaseStatus: "green" | "yellow" | "red" | "grey" = "grey";
    let supabaseDetail = "Supabase service credentials not configured on server.";
    let supabaseLatencyMs: number | null = null;

    if (supabaseServerAdmin) {
      const start = Date.now();
      try {
        const { error: sbErr } = await supabaseServerAdmin
          .from("profiles")
          .select("id", { count: "exact", head: true });
        supabaseLatencyMs = Date.now() - start;
        if (!sbErr) {
          supabaseStatus = "green";
          supabaseDetail = `Supabase PostgreSQL reachable (${supabaseLatencyMs} ms).`;
        } else {
          supabaseStatus = "yellow";
          supabaseDetail = `Supabase responded with schema/query warning: ${sbErr.message}`;
        }
      } catch (err) {
        supabaseLatencyMs = Date.now() - start;
        supabaseStatus = "red";
        supabaseDetail = err instanceof Error ? err.message : "Supabase unreachable.";
      }
    } else if (hasSupabaseUrl) {
      supabaseStatus = "yellow";
      supabaseDetail = "Client Supabase URL present; server service role key not set.";
    }

    const avgAiLatencyMs =
      aiMetrics.completedRequests > 0
        ? Math.round(aiMetrics.totalLatencyMs / aiMetrics.completedRequests)
        : null;

    const aiErrorRate =
      aiMetrics.assistantCalls > 0
        ? aiMetrics.assistantErrors / aiMetrics.assistantCalls
        : 0;

    const aiStatus: "green" | "yellow" | "red" | "grey" = !hasGeminiKey
      ? "grey"
      : aiErrorRate > 0.25
      ? "red"
      : aiErrorRate > 0.05 || aiMetrics.fallbackActivations > 3
      ? "yellow"
      : "green";

    const shieldStatus: "green" | "yellow" | "red" | "grey" =
      shield.highSeverityOpenCount > 0
        ? "red"
        : shield.openAlertsCount > 0 || shield.failedLogins24h >= 5
        ? "yellow"
        : "green";

    const pendingHealCount = incidents.filter(
      (i) => i.stage !== "verified" && i.stage !== "rolled_back"
    ).length;

    const selfHealingStatus: "green" | "yellow" | "red" | "grey" =
      incidents.some((i) => i.severity === "critical" && i.stage !== "verified")
        ? "red"
        : pendingHealCount > 0
        ? "yellow"
        : "green";

    const latestBackup = backupsInfo.backups[0];
    const backupStatus: "green" | "yellow" | "red" | "grey" = !latestBackup
      ? "yellow"
      : latestBackup.status === "tampered"
      ? "red"
      : latestBackup.status === "incomplete"
      ? "yellow"
      : "green";

    const mem = process.memoryUsage();
    const deletedCount = (db.deletedMessages || []).filter((m) => !m.permanentlyPurgedAt).length;
    const restoredCount = (db.deletedMessages || []).filter((m) => Boolean(m.restoredAt)).length;

    res.json({
      checkedAt: nowIso,
      domains: {
        securityShield: {
          status: shieldStatus,
          detail:
            shieldStatus === "green"
              ? "CORS allowlist, security headers, rate limits & injection checks active with zero open high alerts."
              : `${shield.openAlertsCount} open Shield alert(s) and ${shield.failedLogins24h} failed login(s) recorded.`,
          openAlertsCount: shield.openAlertsCount,
          highSeverityOpenCount: shield.highSeverityOpenCount,
          failedLogins24h: shield.failedLogins24h,
          blockedRequestsCount: shield.blockedRequestsCount,
          recentEvents: shield.events.slice(0, 30),
        },
        aiEngine: {
          status: aiStatus,
          detail: !hasGeminiKey
            ? "GEMINI_API_KEY is not configured in the server environment."
            : `Primary model active with ${cacheStats.activeEntries} cached FAQ entries & automatic fallback.`,
          geminiConfigured: hasGeminiKey,
          assistantCalls: aiMetrics.assistantCalls,
          assistantErrors: aiMetrics.assistantErrors,
          cropDoctorCalls: aiMetrics.cropDoctorCalls,
          cropDoctorErrors: aiMetrics.cropDoctorErrors,
          completedRequests: aiMetrics.completedRequests,
          avgLatencyMs: avgAiLatencyMs,
          fallbackActivations: aiMetrics.fallbackActivations,
          cacheStats,
          recentErrorLogs: aiMetrics.recentErrorLogs.slice(0, 10),
        },
        databases: {
          supabase: {
            status: supabaseStatus,
            detail: supabaseDetail,
            latencyMs: supabaseLatencyMs,
            configured: hasSupabaseUrl && hasSupabaseService,
          },
          localStore: {
            status: "green" as const,
            usersCount: db.users.length,
            smartDataProfilesCount: Object.keys(db.smartDataProfiles || {}).length,
            schemesCount: db.schemes.length,
            datasetsCount: db.datasets.length,
          },
        },
        selfHealing: {
          status: selfHealingStatus,
          pendingCount: pendingHealCount,
          totalIncidents: incidents.length,
          verifiedCount: incidents.filter((i) => i.stage === "verified").length,
          rolledBackCount: incidents.filter((i) => i.stage === "rolled_back").length,
        },
        backups: {
          status: backupStatus,
          lastVerifiedBackupAt: backupsInfo.lastVerifiedBackupAt,
          totalSnapshots: backupsInfo.backups.length,
          schemaStatus: backupsInfo.schemaStatus,
          recentSnapshots: backupsInfo.backups.slice(0, 8),
        },
        deletedMessages: {
          activeArchivedCount: deletedCount,
          restoredCount,
        },
        runtimePerformance: {
          status: mem.heapUsed / mem.heapTotal > 0.9 ? ("yellow" as const) : ("green" as const),
          uptimeSeconds: Math.round(process.uptime()),
          heapUsedMb: Math.round(mem.heapUsed / (1024 * 1024)),
          heapTotalMb: Math.round(mem.heapTotal / (1024 * 1024)),
          rssMb: Math.round(mem.rss / (1024 * 1024)),
          nodeVersion: process.version,
        },
      },
      recentAuditLogs: auditLogs,
    });
  });

  startScheduledBackupLoop();

  // Periodic background link-health refresh every 6 hours (non-blocking)
  setInterval(() => {
    void checkProductLinksHealth().catch(() => {});
  }, 6 * 60 * 60 * 1000).unref();

  const httpServer = http.createServer(app);

  // ---------------------------------------------------------------------------
  // REAL-TIME FARMER COMMUNITY WEBSOCKET & REST API
  // ---------------------------------------------------------------------------
  const communityUserSockets = new Map<string, Set<WebSocket>>();
  const communityGuestSockets = new Set<WebSocket>();
  const socketToUserId = new Map<WebSocket, string | null>();

  function sendWsFrame(ws: WebSocket, payload: CommunityWsEvent | { type: "pong" } | { type: "auth:ok"; userId: string }) {
    if (ws.readyState === 1) {
      try {
        ws.send(JSON.stringify(payload));
      } catch {
        // ignore closed socket race
      }
    }
  }

  function broadcastCommunityPublic(event: CommunityWsEvent) {
    for (const sock of communityGuestSockets) {
      sendWsFrame(sock, event);
    }
    for (const sockSet of communityUserSockets.values()) {
      for (const sock of sockSet) {
        sendWsFrame(sock, event);
      }
    }
  }

  function sendCommunityToUsers(userIds: string[], event: CommunityWsEvent) {
    const unique = new Set(userIds);
    for (const uid of unique) {
      const sockSet = communityUserSockets.get(uid);
      if (!sockSet) continue;
      for (const sock of sockSet) {
        sendWsFrame(sock, event);
      }
    }
  }

  function emitRealtimeCommunityNotification(notification: CommunityNotificationItem) {
    sendCommunityToUsers([notification.recipientUid], {
      type: "notification:created",
      notification,
    });
  }

  function toCommunityActor(user: AuthenticatedUser): CommunityActor {
    const db = readDb();
    const rec = db.users.find((u) => u.id === user.id);
    const smart = db.smartDataProfiles?.[user.id];
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      district: rec?.district,
      state: rec?.state,
      primaryCrops: rec?.primaryCrops,
      preferredLanguage: smart?.language,
    };
  }

  function handleCommunityRouteError(res: Response, err: unknown) {
    if (err instanceof CommunityHttpError) {
      return res.status(err.status).json({ error: err.message });
    }
    return res.status(500).json({
      error: err instanceof Error ? err.message : "Community request failed.",
    });
  }

  const wss = new WebSocketServer({ noServer: true });

  httpServer.on("upgrade", (req, socket, head) => {
    try {
      const reqUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      if (reqUrl.pathname === "/ws/community") {
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit("connection", ws, req);
        });
      }
      // Non-matching WebSocket upgrades (e.g., Vite client / HMR) are left for their own upgrade handlers.
    } catch {
      socket.destroy();
    }
  });

  wss.on("connection", async (ws, req) => {
    const reqUrl = new URL(req.url || "/ws/community", `http://${req.headers.host || "localhost"}`);
    const queryToken = reqUrl.searchParams.get("token")?.trim() || "";
    const headerAuth = req.headers.authorization?.startsWith("Bearer ")
      ? req.headers.authorization.slice("Bearer ".length).trim()
      : "";
    const initialToken = queryToken || headerAuth;

    let currentUser: AuthenticatedUser | null = initialToken
      ? await resolveAuthUserFromToken(initialToken)
      : null;

    if (currentUser) {
      socketToUserId.set(ws, currentUser.id);
      if (!communityUserSockets.has(currentUser.id)) {
        communityUserSockets.set(currentUser.id, new Set());
      }
      communityUserSockets.get(currentUser.id)!.add(ws);
      const updatedProfile = setCommunityUserOnline(currentUser.id, true);
      if (updatedProfile && updatedProfile.showOnlineStatus !== false) {
        broadcastCommunityPublic({
          type: "presence:update",
          userId: currentUser.id,
          isOnline: true,
          lastActiveAt: updatedProfile.lastActiveAt || new Date().toISOString(),
        });
      }
    } else {
      socketToUserId.set(ws, null);
      communityGuestSockets.add(ws);
    }

    sendWsFrame(ws, {
      type: "connected",
      userId: currentUser?.id || null,
      onlineUserIds: getCommunityOnlineUserIds(),
    });

    ws.on("message", async (raw) => {
      try {
        const msg = JSON.parse(raw.toString("utf-8")) as {
          type?: string;
          token?: string;
          conversationId?: string;
          isTyping?: boolean;
        };
        if (msg.type === "ping") {
          sendWsFrame(ws, { type: "pong" });
          return;
        }
        if (msg.type === "auth" && typeof msg.token === "string") {
          const verified = await resolveAuthUserFromToken(msg.token.trim());
          if (!verified) return;
          communityGuestSockets.delete(ws);
          if (currentUser && currentUser.id !== verified.id) {
            communityUserSockets.get(currentUser.id)?.delete(ws);
          }
          currentUser = verified;
          socketToUserId.set(ws, verified.id);
          if (!communityUserSockets.has(verified.id)) {
            communityUserSockets.set(verified.id, new Set());
          }
          communityUserSockets.get(verified.id)!.add(ws);
          const prof = setCommunityUserOnline(verified.id, true);
          sendWsFrame(ws, { type: "auth:ok", userId: verified.id });
          if (prof && prof.showOnlineStatus !== false) {
            broadcastCommunityPublic({
              type: "presence:update",
              userId: verified.id,
              isOnline: true,
              lastActiveAt: prof.lastActiveAt || new Date().toISOString(),
            });
          }
          return;
        }
        if (
          (msg.type === "typing:start" || msg.type === "typing:stop") &&
          currentUser &&
          typeof msg.conversationId === "string"
        ) {
          const db = readCommunityDb();
          const conv = db.conversations.find((c) => c.id === msg.conversationId);
          if (!conv || !canUserAccessConversation(db, conv, currentUser.id)) return;
          const targets = conv.participantUids.filter((uid) => uid !== currentUser!.id);
          const prof = db.profiles[currentUser.id];
          sendCommunityToUsers(targets, {
            type: "typing:update",
            conversationId: conv.id,
            userId: currentUser.id,
            displayName: prof?.displayName || currentUser.fullName,
            isTyping: msg.type === "typing:start",
          });
        }
      } catch {
        // ignore malformed client frames
      }
    });

    ws.on("close", () => {
      communityGuestSockets.delete(ws);
      const uid = socketToUserId.get(ws);
      socketToUserId.delete(ws);
      if (uid) {
        const sockSet = communityUserSockets.get(uid);
        sockSet?.delete(ws);
        if (!sockSet || sockSet.size === 0) {
          communityUserSockets.delete(uid);
          const updatedProfile = setCommunityUserOnline(uid, false);
          if (updatedProfile && updatedProfile.showOnlineStatus !== false) {
            broadcastCommunityPublic({
              type: "presence:update",
              userId: uid,
              isOnline: false,
              lastActiveAt: new Date().toISOString(),
            });
          }
        }
      }
    });
  });

  // Public / Viewer-Aware Community Endpoints
  app.get("/api/community/bootstrap", async (req, res) => {
    try {
      const authUser = await resolveAuthUser(req);
      const actor = authUser ? toCommunityActor(authUser) : null;
      return res.json(listCommunityBootstrap(actor));
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.get("/api/community/posts", async (req, res) => {
    try {
      const authUser = await resolveAuthUser(req);
      const actor = authUser ? toCommunityActor(authUser) : null;
      const result = queryCommunityPosts({
        viewer: actor,
        groupId: typeof req.query.groupId === "string" ? req.query.groupId : undefined,
        category: typeof req.query.category === "string" ? req.query.category : undefined,
        crop: typeof req.query.crop === "string" ? req.query.crop : undefined,
        language: typeof req.query.language === "string" ? req.query.language : undefined,
        search: typeof req.query.search === "string" ? req.query.search : undefined,
        bookmarkedOnly: req.query.bookmarked === "true",
        authorUid: typeof req.query.authorUid === "string" ? req.query.authorUid : undefined,
        sort: req.query.sort === "popular" ? "popular" : "recent",
        limit: Number(req.query.limit) || 20,
        offset: Number(req.query.offset) || 0,
      });
      return res.json(result);
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.get("/api/community/posts/:id", async (req, res) => {
    try {
      const authUser = await resolveAuthUser(req);
      const post = getCommunityPostById(req.params.id, authUser ? toCommunityActor(authUser) : null);
      return res.json({ post });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.get("/api/community/groups", async (req, res) => {
    try {
      const authUser = await resolveAuthUser(req);
      return res.json({ groups: listCommunityGroups(authUser ? toCommunityActor(authUser) : null) });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.get("/api/community/groups/:id", async (req, res) => {
    try {
      const authUser = await resolveAuthUser(req);
      return res.json({
        group: getCommunityGroupDetail(req.params.id, authUser ? toCommunityActor(authUser) : null),
      });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.get("/api/community/profiles", async (req, res) => {
    try {
      const authUser = await resolveAuthUser(req);
      return res.json({ profiles: listPublicProfiles(authUser ? toCommunityActor(authUser) : null) });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.get("/api/community/profiles/:uid", async (req, res) => {
    try {
      const authUser = await resolveAuthUser(req);
      return res.json({
        profile: getPublicProfileByUid(req.params.uid, authUser ? toCommunityActor(authUser) : null),
      });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.get("/api/community/search", async (req, res) => {
    try {
      const authUser = await resolveAuthUser(req);
      const results = searchCommunity({
        viewer: authUser ? toCommunityActor(authUser) : null,
        query: typeof req.query.q === "string" ? req.query.q : "",
        crop: typeof req.query.crop === "string" ? req.query.crop : undefined,
        location: typeof req.query.location === "string" ? req.query.location : undefined,
        language: typeof req.query.language === "string" ? req.query.language : undefined,
        category: typeof req.query.category === "string" ? req.query.category : undefined,
        sort: req.query.sort === "popular" ? "popular" : "recent",
      });
      return res.json(results);
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.get("/api/community/media/:filename", (req, res) => {
    try {
      const { fullPath, mimeType } = resolveCommunityMediaFile(req.params.filename);
      res.setHeader("Content-Type", mimeType);
      res.setHeader("Cache-Control", "public, max-age=604800");
      return res.sendFile(fullPath);
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  // Authenticated Farmer Community Endpoints
  app.post("/api/community/upload", requireAuth, upload.single("file"), async (req: AuthedRequest, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "Please attach an image or video file to upload." });
      }
      const scanResult = await scanUploadPayload(req.file.buffer, req.file.originalname, req.file.mimetype);
      if (!scanResult.clean) {
        recordShieldEvent({
          eventType: "malicious_upload",
          severity: "critical",
          sourceIp: getClientIp(req),
          targetPath: "/api/community/upload",
          actorHint: req.authUser?.email,
          summary: scanResult.reason || "Blocked community media flagged by malware scanner.",
          incrementBlocked: true,
        });
        return res.status(400).json({ error: scanResult.reason || "Media upload failed security scan." });
      }
      const saved = saveUploadedCommunityMedia(toCommunityActor(req.authUser!), req.file);
      return res.status(201).json(saved);
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.post("/api/community/translate", requireAuth, async (req: AuthedRequest, res) => {
    const perMinRate = checkAiRateLimit(req, (readDb().aiConfig || getDefaultAiConfig()).rateLimitPerMinute);
    if (!perMinRate.allowed) {
      res.setHeader("Retry-After", String(perMinRate.retryAfterSec));
      return res.status(429).json({
        error: `Too many translation requests. Please wait ${perMinRate.retryAfterSec} seconds.`,
      });
    }
    try {
      const { title, body, targetLanguage } = req.body || {};
      if (typeof body !== "string" || !body.trim()) {
        return res.status(400).json({ error: "Post text is required for translation." });
      }
      const translated = await translateCommunityPostText({
        title: typeof title === "string" ? title : "",
        body,
        targetLanguage: typeof targetLanguage === "string" ? targetLanguage : "English",
      });
      return res.json(translated);
    } catch (err) {
      return res.status(503).json({
        error: formatGeminiErrorMessage(err),
      });
    }
  });

  app.post("/api/community/posts", requireAuth, (req: AuthedRequest, res) => {
    try {
      const { post } = createCommunityPost(
        toCommunityActor(req.authUser!),
        req.body || {},
        emitRealtimeCommunityNotification
      );
      broadcastCommunityPublic({ type: "post:created", post });
      return res.status(201).json({ post });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.patch("/api/community/posts/:id", requireAuth, (req: AuthedRequest, res) => {
    try {
      const post = updateCommunityPost(toCommunityActor(req.authUser!), req.params.id, req.body || {});
      broadcastCommunityPublic({ type: "post:updated", post });
      return res.json({ post });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.delete("/api/community/posts/:id", requireAuth, (req: AuthedRequest, res) => {
    try {
      const { deletedPostId } = deleteCommunityPost(toCommunityActor(req.authUser!), req.params.id);
      broadcastCommunityPublic({ type: "post:deleted", postId: deletedPostId });
      return res.json({ ok: true, deletedPostId });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.post("/api/community/posts/:id/share", requireAuth, (req: AuthedRequest, res) => {
    try {
      const post = shareCommunityPost(req.params.id);
      broadcastCommunityPublic({ type: "post:updated", post });
      return res.json({ post });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.post("/api/community/posts/:id/react", requireAuth, (req: AuthedRequest, res) => {
    try {
      const reactionType =
        req.body?.reactionType === "helpful" || req.body?.reactionType === "celebrate"
          ? req.body.reactionType
          : "like";
      const { post, active } = toggleReactionOnPost(
        toCommunityActor(req.authUser!),
        req.params.id,
        reactionType,
        emitRealtimeCommunityNotification
      );
      broadcastCommunityPublic({
        type: "reaction:updated",
        postId: post.id,
        likesCount: post.likesCount,
        likedByUids: post.likedByUids,
        reactionMap: post.reactionMap,
        reactionCounts: post.reactionCounts,
      });
      return res.json({ post, active });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.post("/api/community/posts/:id/bookmark", requireAuth, (req: AuthedRequest, res) => {
    try {
      const result = toggleBookmarkPost(toCommunityActor(req.authUser!), req.params.id);
      return res.json(result);
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.post("/api/community/posts/:id/comments", requireAuth, (req: AuthedRequest, res) => {
    try {
      const { comment, post } = addCommentToPost(
        toCommunityActor(req.authUser!),
        req.params.id,
        req.body || {},
        emitRealtimeCommunityNotification
      );
      broadcastCommunityPublic({
        type: "comment:created",
        postId: post.id,
        comment,
        commentsCount: post.commentsCount,
      });
      return res.status(201).json({ comment, post });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.patch("/api/community/comments/:id", requireAuth, (req: AuthedRequest, res) => {
    try {
      const comment = updateComment(toCommunityActor(req.authUser!), req.params.id, req.body?.body || "");
      broadcastCommunityPublic({
        type: "comment:updated",
        postId: comment.postId,
        comment,
      });
      return res.json({ comment });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.delete("/api/community/comments/:id", requireAuth, (req: AuthedRequest, res) => {
    try {
      const deleted = deleteComment(toCommunityActor(req.authUser!), req.params.id);
      broadcastCommunityPublic({
        type: "comment:deleted",
        postId: deleted.postId,
        commentId: deleted.commentId,
        commentsCount: deleted.commentsCount,
      });
      return res.json({ ok: true, ...deleted });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.post("/api/community/posts/:id/report", requireAuth, (req: AuthedRequest, res) => {
    try {
      const report = reportCommunityContent(
        toCommunityActor(req.authUser!),
        req.params.id,
        req.body || {}
      );
      return res.status(201).json({ report });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.put("/api/community/profile", requireAuth, (req: AuthedRequest, res) => {
    try {
      const profile = updateMyProfile(toCommunityActor(req.authUser!), req.body || {});
      broadcastCommunityPublic({ type: "profile:updated", profile });
      return res.json({ profile });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.post("/api/community/profiles/:uid/follow", requireAuth, (req: AuthedRequest, res) => {
    try {
      const result = toggleFollowFarmer(toCommunityActor(req.authUser!), req.params.uid);
      broadcastCommunityPublic({ type: "profile:updated", profile: result.targetProfile });
      return res.json(result);
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.post("/api/community/groups", requireAuth, (req: AuthedRequest, res) => {
    try {
      const group = createCommunityGroup(toCommunityActor(req.authUser!), req.body || {});
      broadcastCommunityPublic({ type: "group:updated", group });
      return res.status(201).json({ group });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.post("/api/community/groups/:id/join", requireAuth, (req: AuthedRequest, res) => {
    try {
      const group = joinCommunityGroup(toCommunityActor(req.authUser!), req.params.id);
      broadcastCommunityPublic({ type: "group:updated", group });
      return res.json({ group });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.post("/api/community/groups/:id/leave", requireAuth, (req: AuthedRequest, res) => {
    try {
      const group = leaveCommunityGroup(toCommunityActor(req.authUser!), req.params.id);
      broadcastCommunityPublic({ type: "group:updated", group });
      return res.json({ group });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.post("/api/community/groups/:id/members/:memberUid/role", requireAuth, (req: AuthedRequest, res) => {
    try {
      const nextRole =
        req.body?.role === "admin" || req.body?.role === "moderator" ? req.body.role : "member";
      const group = updateGroupMemberRole(
        toCommunityActor(req.authUser!),
        req.params.id,
        req.params.memberUid,
        nextRole
      );
      broadcastCommunityPublic({ type: "group:updated", group });
      return res.json({ group });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.post("/api/community/groups/:id/invite", requireAuth, (req: AuthedRequest, res) => {
    try {
      const targetUserId = typeof req.body?.targetUserId === "string" ? req.body.targetUserId : "";
      const group = inviteFarmerToGroup(
        toCommunityActor(req.authUser!),
        req.params.id,
        targetUserId,
        emitRealtimeCommunityNotification
      );
      broadcastCommunityPublic({ type: "group:updated", group });
      return res.json({ group });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.post("/api/community/groups/:id/announcements", requireAuth, (req: AuthedRequest, res) => {
    try {
      const { post } = createCommunityPost(
        toCommunityActor(req.authUser!),
        {
          ...(req.body || {}),
          groupId: req.params.id,
          category: "Government Scheme Info",
          isGroupAnnouncement: true,
        },
        emitRealtimeCommunityNotification
      );
      broadcastCommunityPublic({ type: "post:created", post });
      return res.status(201).json({ post });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  // Private & Group Messaging (Strict Participant-Only Access)
  app.get("/api/community/conversations", requireAuth, (req: AuthedRequest, res) => {
    try {
      const conversations = listMyConversations(toCommunityActor(req.authUser!));
      return res.json({ conversations });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.post("/api/community/conversations/direct", requireAuth, (req: AuthedRequest, res) => {
    try {
      const targetUserId = typeof req.body?.targetUserId === "string" ? req.body.targetUserId : "";
      const conversation = startOrGetDirectConversation(toCommunityActor(req.authUser!), targetUserId);
      return res.status(201).json({ conversation });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.get("/api/community/conversations/group/:groupId", requireAuth, (req: AuthedRequest, res) => {
    try {
      const conversation = getOrCreateGroupConversation(
        toCommunityActor(req.authUser!),
        req.params.groupId
      );
      return res.json({ conversation });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.get("/api/community/conversations/:id/messages", requireAuth, (req: AuthedRequest, res) => {
    try {
      const messages = listConversationMessages(toCommunityActor(req.authUser!), req.params.id);
      return res.json({ messages });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.post("/api/community/conversations/:id/messages", requireAuth, (req: AuthedRequest, res) => {
    try {
      const { message, conversation, recipientUids } = sendConversationMessage(
        toCommunityActor(req.authUser!),
        req.params.id,
        req.body || {},
        emitRealtimeCommunityNotification
      );
      sendCommunityToUsers([req.authUser!.id, ...recipientUids], {
        type: "message:created",
        conversationId: conversation.id,
        message,
        conversation,
      });
      return res.status(201).json({ message, conversation });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.post("/api/community/conversations/:id/read", requireAuth, (req: AuthedRequest, res) => {
    try {
      const result = markConversationMessagesRead(toCommunityActor(req.authUser!), req.params.id);
      if (result.messageIds.length > 0) {
        sendCommunityToUsers(result.participantUids, {
          type: "message:read",
          conversationId: req.params.id,
          readerUid: req.authUser!.id,
          messageIds: result.messageIds,
          readAt: result.readAt,
        });
      }
      return res.json({ ok: true, ...result });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  // Real-Time Community Notifications
  app.get("/api/community/notifications", requireAuth, (req: AuthedRequest, res) => {
    try {
      return res.json(listMyCommunityNotifications(toCommunityActor(req.authUser!)));
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.post("/api/community/notifications/read-all", requireAuth, (req: AuthedRequest, res) => {
    try {
      return res.json(markAllCommunityNotificationsRead(toCommunityActor(req.authUser!)));
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.post("/api/community/notifications/:id/read", requireAuth, (req: AuthedRequest, res) => {
    try {
      const notification = markCommunityNotificationRead(
        toCommunityActor(req.authUser!),
        req.params.id
      );
      return res.json({ notification });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.delete("/api/community/notifications/:id", requireAuth, (req: AuthedRequest, res) => {
    try {
      return res.json(deleteCommunityNotification(toCommunityActor(req.authUser!), req.params.id));
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.put("/api/community/notifications/preferences", requireAuth, (req: AuthedRequest, res) => {
    try {
      const preferences = updateCommunityNotificationPreferences(
        toCommunityActor(req.authUser!),
        req.body || {}
      );
      return res.json({ preferences });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  // Admin Community Management Endpoints (Requires MFA aal2 + Audit Logging)
  app.get("/api/console/community/overview", requireAdminAal2, (req: AuthedRequest, res) => {
    try {
      return res.json(getAdminCommunityOverview(toCommunityActor(req.authUser!)));
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.patch("/api/console/community/posts/:id/moderate", requireAdminAal2, (req: AuthedRequest, res) => {
    try {
      const status =
        req.body?.status === "flagged" || req.body?.status === "removed" ? req.body.status : "active";
      const reason = typeof req.body?.reason === "string" ? req.body.reason : "";
      const post = adminModeratePost(req.params.id, status, reason);
      if (status === "removed") {
        broadcastCommunityPublic({ type: "post:deleted", postId: post.id });
      } else {
        broadcastCommunityPublic({ type: "post:updated", post });
      }
      appendImmutableAuditLog({
        admin_id: req.authUser!.id,
        admin_email: req.authUser!.email,
        action: `community.post_${status}`,
        target_table: "community_posts",
        target_id: post.id,
        payload_diff: { before: null, after: { status }, reason },
        ip_address: req.ip || null,
        auth_assurance: "aal2",
      });
      return res.json({ post });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.patch("/api/console/community/reports/:id", requireAdminAal2, (req: AuthedRequest, res) => {
    try {
      const status =
        req.body?.status === "reviewed" ||
        req.body?.status === "action_taken" ||
        req.body?.status === "dismissed"
          ? req.body.status
          : "reviewed";
      const postAction =
        req.body?.postAction === "flagged" ||
        req.body?.postAction === "removed" ||
        req.body?.postAction === "active"
          ? req.body.postAction
          : undefined;
      const result = adminReviewReport(
        toCommunityActor(req.authUser!),
        req.params.id,
        status,
        postAction
      );
      if (result.updatedPost) {
        if (result.updatedPost.moderationStatus === "removed") {
          broadcastCommunityPublic({ type: "post:deleted", postId: result.updatedPost.id });
        } else {
          broadcastCommunityPublic({ type: "post:updated", post: result.updatedPost });
        }
      }
      appendImmutableAuditLog({
        admin_id: req.authUser!.id,
        admin_email: req.authUser!.email,
        action: `community.report_${status}`,
        target_table: "community_reports",
        target_id: req.params.id,
        payload_diff: { before: null, after: { status, postAction: postAction || null } },
        ip_address: req.ip || null,
        auth_assurance: "aal2",
      });
      return res.json(result);
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.post("/api/console/community/users/:uid/suspend", requireAdminAal2, (req: AuthedRequest, res) => {
    try {
      const hours = Number(req.body?.hours) || 0;
      const reason = typeof req.body?.reason === "string" ? req.body.reason : "";
      const profile = adminSuspendUserCommunity(
        req.params.uid,
        hours,
        reason,
        emitRealtimeCommunityNotification
      );
      broadcastCommunityPublic({ type: "profile:updated", profile });
      appendImmutableAuditLog({
        admin_id: req.authUser!.id,
        admin_email: req.authUser!.email,
        action: hours > 0 ? "community.user_suspended" : "community.user_unsuspended",
        target_table: "community_profiles",
        target_id: req.params.uid,
        payload_diff: { before: null, after: { hours }, reason },
        ip_address: req.ip || null,
        auth_assurance: "aal2",
      });
      return res.json({ profile });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.post("/api/console/community/groups/:id/manage", requireAdminAal2, (req: AuthedRequest, res) => {
    try {
      const action =
        req.body?.action === "delete" || req.body?.action === "toggle_official"
          ? req.body.action
          : "update";
      const result = adminManageCommunityGroup(req.params.id, action, req.body || {});
      if (result.group) {
        broadcastCommunityPublic({ type: "group:updated", group: result.group });
      }
      appendImmutableAuditLog({
        admin_id: req.authUser!.id,
        admin_email: req.authUser!.email,
        action: `community.group_${action}`,
        target_table: "community_groups",
        target_id: req.params.id,
        payload_diff: req.body || {},
        ip_address: req.ip || null,
        auth_assurance: "aal2",
      });
      return res.json(result);
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  app.post("/api/console/community/announcements", requireAdminAal2, (req: AuthedRequest, res) => {
    try {
      const { post, deliveredCount } = adminPublishCommunityAnnouncement(
        toCommunityActor(req.authUser!),
        req.body || {},
        emitRealtimeCommunityNotification
      );
      broadcastCommunityPublic({ type: "post:created", post });
      appendImmutableAuditLog({
        admin_id: req.authUser!.id,
        admin_email: req.authUser!.email,
        action: "community.announcement_published",
        target_table: "community_posts",
        target_id: post.id,
        payload_diff: {
          before: null,
          after: { title: post.title, groupId: post.groupId, deliveredCount },
        },
        ip_address: req.ip || null,
        auth_assurance: "aal2",
      });
      return res.status(201).json({ post, deliveredCount });
    } catch (err) {
      return handleCommunityRouteError(res, err);
    }
  });

  // ---------------------------------------------------------------------------
  // STATIC ASSET ROUTES FOR /src/assets AND /assets
  // ---------------------------------------------------------------------------
  app.use("/src/assets", express.static(path.resolve(process.cwd(), "src/assets")));
  app.use("/assets", express.static(path.resolve(process.cwd(), "public/assets")));

  const distPath = path.resolve(process.cwd(), "dist");
  const hasDist = fs.existsSync(path.join(distPath, "index.html"));

  if (process.env.NODE_ENV !== "production" || !hasDist) {
    if (!hasDist) {
      console.log("Production build /dist/index.html not found; starting Vite development middleware for preview.");
    }
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server: httpServer },
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith("index.html") ||
            filePath.endsWith("sw.js") ||
            filePath.endsWith("service-worker.js") ||
            filePath.endsWith("registerSW.js") ||
            filePath.endsWith("version.json")
          ) {
            res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
          }
        },
      })
    );
    app.get("*", (_req, res) => {
      res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
      res.sendFile(path.resolve(distPath, "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`MARUTHAM server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start MARUTHAM server:", err);
  process.exit(1);
});

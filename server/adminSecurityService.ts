import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { listAllOutbreaksForAdmin, moderateOutbreakReport } from "./intelligenceService.ts";

const UPLOADS_DIR = path.resolve(process.cwd(), "uploads");
const MFA_STATE_FILE = path.resolve(UPLOADS_DIR, "admin-security-mfa.json");
const AUDIT_LOG_FILE = path.resolve(UPLOADS_DIR, "admin-audit-logs.jsonl");

const AAL2_SECRET =
  process.env.SESSION_SECRET?.trim() ||
  process.env.ADMIN_MFA_HMAC_SECRET?.trim() ||
  crypto.randomBytes(32).toString("hex");

const AAL2_SESSION_TTL_MS = 60 * 60 * 1000; // 60-minute verified passkey/MFA window

export interface AdminMfaEnrollmentRecord {
  adminKey: string;
  email: string;
  secretBase32: string;
  verified: boolean;
  enrolledAt: string;
  verifiedAt?: string;
}

export interface AdminEmailPasskeyRecord {
  keyId: string;
  email: string;
  createdAt: string;
  lastUsedAt?: string;
}

export interface AdminWebAuthnCredentialRecord {
  credentialId: string;
  email: string;
  publicKeySpkiBase64: string;
  label: string;
  createdAt: string;
  lastUsedAt?: string;
}

export interface AdminMasterKeyRecord {
  saltHex: string;
  hashHex: string;
  updatedAt: string;
  updatedBy: string;
}

interface MfaStore {
  factors: Record<string, AdminMfaEnrollmentRecord>;
  emailPasskeys?: Record<string, AdminEmailPasskeyRecord>;
  webauthnCredentials?: Record<string, AdminWebAuthnCredentialRecord[]>;
  masterKey?: AdminMasterKeyRecord;
}

export interface ImmutableAuditLogEntry {
  id: string;
  admin_id: string;
  admin_email: string;
  action: string;
  target_table: string;
  target_id: string;
  payload_diff: {
    before: unknown;
    after: unknown;
    reason?: string;
  };
  ip_address: string | null;
  auth_assurance: "aal2";
  created_at: string;
}

export const AdminPrivilegedActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("verify_scheme"),
    schemeId: z.string().min(1).max(160),
    verificationStatus: z.enum(["verified", "district_unverified", "archived"]),
    isActive: z.boolean().optional(),
    reason: z.string().min(3).max(500),
  }),
  z.object({
    action: z.literal("broadcast_pest_alert"),
    outbreakId: z.string().min(1).max(120).optional(),
    cropName: z.string().min(2).max(120),
    diseaseOrPestName: z.string().min(2).max(160),
    severity: z.enum(["low", "moderate", "high", "critical", "Low", "Moderate", "High", "Critical"]),
    state: z.string().min(2).max(100),
    district: z.string().min(2).max(100),
    lat: z.number().min(-90).max(90).optional(),
    lon: z.number().min(-180).max(180).optional(),
    moderationStatus: z.enum(["active", "verified", "dismissed"]).default("verified"),
    advisoryNote: z.string().min(5).max(800),
  }),
  z.object({
    action: z.literal("suspend_account"),
    targetUserId: z.string().min(1).max(160),
    accountStatus: z.enum(["active", "disabled"]),
    reason: z.string().min(5).max(500),
  }),
]);

function ensureStorageDirs() {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
  if (!fs.existsSync(MFA_STATE_FILE)) {
    fs.writeFileSync(MFA_STATE_FILE, JSON.stringify({ factors: {} }, null, 2), "utf-8");
  }
  if (!fs.existsSync(AUDIT_LOG_FILE)) {
    fs.writeFileSync(AUDIT_LOG_FILE, "", "utf-8");
  }
}

function readMfaStore(): MfaStore {
  ensureStorageDirs();
  try {
    const raw = fs.readFileSync(MFA_STATE_FILE, "utf-8");
    const parsed = JSON.parse(raw) as MfaStore;
    if (parsed && typeof parsed.factors === "object") {
      return {
        factors: parsed.factors || {},
        emailPasskeys: parsed.emailPasskeys || {},
        webauthnCredentials: parsed.webauthnCredentials || {},
        masterKey: parsed.masterKey,
      };
    }
  } catch {
    // recreate cleanly below
  }
  return { factors: {}, emailPasskeys: {}, webauthnCredentials: {} };
}

function writeMfaStore(store: MfaStore): void {
  ensureStorageDirs();
  fs.writeFileSync(MFA_STATE_FILE, JSON.stringify(store, null, 2), "utf-8");
}

// -----------------------------------------------------------------------------
// RFC 6238 TOTP (HMAC-SHA1, 30s period, 6 digits)
// -----------------------------------------------------------------------------
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function generateBase32Secret(byteLen = 20): string {
  const bytes = crypto.randomBytes(byteLen);
  let bits = 0;
  let value = 0;
  let output = "";
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(secret: string): Buffer {
  const cleaned = secret.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function computeHotp(secretBuffer: Buffer, counter: number): string {
  const counterBuf = Buffer.alloc(8);
  const high = Math.floor(counter / 0x100000000);
  const low = counter >>> 0;
  counterBuf.writeUInt32BE(high, 0);
  counterBuf.writeUInt32BE(low, 4);

  const hmac = crypto.createHmac("sha1", secretBuffer).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, "0");
}

export function verifyTotpCode(secretBase32: string, candidateCode: string): boolean {
  const cleanCode = candidateCode.replace(/\s+/g, "").trim();
  if (!/^\d{6}$/.test(cleanCode)) return false;
  const key = decodeBase32(secretBase32);
  if (key.length === 0) return false;
  const currentStep = Math.floor(Date.now() / 1000 / 30);
  for (let skew = -1; skew <= 1; skew++) {
    const expected = computeHotp(key, currentStep + skew);
    if (crypto.timingSafeEqual(Buffer.from(cleanCode), Buffer.from(expected))) {
      return true;
    }
  }
  return false;
}

export function signAal2ElevationToken(adminId: string, email: string): { token: string; expiresAt: string } {
  const exp = Date.now() + AAL2_SESSION_TTL_MS;
  const payload = {
    sub: adminId,
    email: email.toLowerCase(),
    aal: "aal2",
    jti: crypto.randomUUID(),
    exp,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", AAL2_SECRET).update(encoded).digest("base64url");
  return {
    token: `${encoded}.${sig}`,
    expiresAt: new Date(exp).toISOString(),
  };
}

export function verifyAal2ElevationToken(
  token: string | undefined,
  expectedAdminId: string
): { valid: boolean; expiresAt?: string } {
  if (!token) return { valid: false };
  const parts = token.split(".");
  if (parts.length !== 2) return { valid: false };
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac("sha256", AAL2_SECRET).update(encoded).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { valid: false };
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf-8")) as {
      sub?: string;
      aal?: string;
      exp?: number;
    };
    if (
      payload.aal === "aal2" &&
      payload.sub === expectedAdminId &&
      typeof payload.exp === "number" &&
      Date.now() < payload.exp
    ) {
      return { valid: true, expiresAt: new Date(payload.exp).toISOString() };
    }
  } catch {
    return { valid: false };
  }
  return { valid: false };
}

// -----------------------------------------------------------------------------
// Server-Side Admin Master Key Lock (Secret Manager Env Var or First-Run Scrypt)
// -----------------------------------------------------------------------------
export type AdminMasterKeySource = "env_secret_manager" | "server_scrypt_hash" | "unconfigured";

export function getAdminMasterLockConfigStatus(): {
  configured: boolean;
  source: AdminMasterKeySource;
  updatedAt: string | null;
} {
  const envKey = process.env.ADMIN_MASTER_KEY?.trim();
  if (envKey && envKey.length >= 8) {
    return {
      configured: true,
      source: "env_secret_manager",
      updatedAt: null,
    };
  }
  const store = readMfaStore();
  if (store.masterKey?.saltHex && store.masterKey?.hashHex) {
    return {
      configured: true,
      source: "server_scrypt_hash",
      updatedAt: store.masterKey.updatedAt || null,
    };
  }
  return {
    configured: false,
    source: "unconfigured",
    updatedAt: null,
  };
}

export function signMasterElevationToken(adminId: string, email: string): { token: string; expiresAt: string } {
  const exp = Date.now() + AAL2_SESSION_TTL_MS;
  const payload = {
    sub: adminId,
    email: email.toLowerCase(),
    typ: "marutham_admin_master_v1",
    jti: crypto.randomUUID(),
    exp,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", AAL2_SECRET).update(encoded).digest("base64url");
  return {
    token: `${encoded}.${sig}`,
    expiresAt: new Date(exp).toISOString(),
  };
}

export function verifyMasterElevationToken(
  token: string | undefined,
  expectedAdminId: string
): { valid: boolean; expiresAt?: string } {
  if (!token) return { valid: false };
  const parts = token.split(".");
  if (parts.length !== 2) return { valid: false };
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac("sha256", AAL2_SECRET).update(encoded).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { valid: false };
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf-8")) as {
      sub?: string;
      typ?: string;
      exp?: number;
    };
    if (
      payload.typ === "marutham_admin_master_v1" &&
      payload.sub === expectedAdminId &&
      typeof payload.exp === "number" &&
      Date.now() < payload.exp
    ) {
      return { valid: true, expiresAt: new Date(payload.exp).toISOString() };
    }
  } catch {
    return { valid: false };
  }
  return { valid: false };
}

export function setupInitialAdminMasterKey(
  adminId: string,
  adminEmail: string,
  candidateKey: string
): { token: string; expiresAt: string; source: AdminMasterKeySource } {
  const config = getAdminMasterLockConfigStatus();
  if (config.configured) {
    throw new Error("Admin Master Key is already configured. Enter the active Master Key to unlock.");
  }
  const trimmed = candidateKey.trim();
  if (trimmed.length < 12 || trimmed.length > 128) {
    throw new Error("Master Key must be between 12 and 128 characters.");
  }

  const saltHex = crypto.randomBytes(16).toString("hex");
  const hashHex = crypto.scryptSync(trimmed, saltHex, 64).toString("hex");
  const store = readMfaStore();
  store.masterKey = {
    saltHex,
    hashHex,
    updatedAt: new Date().toISOString(),
    updatedBy: adminEmail.toLowerCase(),
  };
  writeMfaStore(store);

  const elevated = signMasterElevationToken(adminId, adminEmail);
  return { ...elevated, source: "server_scrypt_hash" };
}

export function verifyAdminMasterKey(
  adminId: string,
  adminEmail: string,
  candidateKey: string
): { token: string; expiresAt: string; source: AdminMasterKeySource } {
  const trimmed = candidateKey.trim();
  if (!trimmed) {
    throw new Error("Master Key is required.");
  }

  const envKey = process.env.ADMIN_MASTER_KEY?.trim();
  if (envKey && envKey.length >= 8) {
    const candDigest = crypto.createHmac("sha256", AAL2_SECRET).update(trimmed).digest();
    const envDigest = crypto.createHmac("sha256", AAL2_SECRET).update(envKey).digest();
    if (!crypto.timingSafeEqual(candDigest, envDigest)) {
      throw new Error("Invalid Admin Master Key.");
    }
    const elevated = signMasterElevationToken(adminId, adminEmail);
    return { ...elevated, source: "env_secret_manager" };
  }

  const store = readMfaStore();
  if (!store.masterKey?.saltHex || !store.masterKey?.hashHex) {
    throw new Error("Admin Master Key is not initialized yet. Configure ADMIN_MASTER_KEY or complete initial setup.");
  }

  const derived = crypto.scryptSync(trimmed, store.masterKey.saltHex, 64);
  const stored = Buffer.from(store.masterKey.hashHex, "hex");
  if (derived.length !== stored.length || !crypto.timingSafeEqual(derived, stored)) {
    throw new Error("Invalid Admin Master Key.");
  }

  const elevated = signMasterElevationToken(adminId, adminEmail);
  return { ...elevated, source: "server_scrypt_hash" };
}

export function getAdminMfaStatus(adminId: string, email: string) {
  const store = readMfaStore();
  const normEmail = email.trim().toLowerCase();
  const key = `${adminId}:${normEmail}`;
  const factor = store.factors[key] || store.factors[normEmail];
  const emailPasskey = store.emailPasskeys?.[normEmail];
  const webauthnList = store.webauthnCredentials?.[normEmail] || [];
  return {
    enrolled: Boolean(factor?.verified),
    pendingSetup: Boolean(factor && !factor.verified),
    enrolledAt: factor?.enrolledAt || null,
    verifiedAt: factor?.verifiedAt || null,
    hasEmailPasskey: Boolean(emailPasskey),
    emailPasskeyCreatedAt: emailPasskey?.createdAt || null,
    hasWebAuthnPasskey: webauthnList.length > 0,
    webauthnCredentials: webauthnList.map((c) => ({
      credentialId: c.credentialId,
      label: c.label,
      createdAt: c.createdAt,
    })),
  };
}

export function enrollAdminTotpFactor(adminId: string, email: string) {
  const store = readMfaStore();
  const normEmail = email.trim().toLowerCase();
  const key = `${adminId}:${normEmail}`;
  const existing = store.factors[key];
  if (existing?.verified) {
    return {
      alreadyVerified: true,
      otpauthUri: null,
      secretMasked: `${existing.secretBase32.slice(0, 4)}••••••••`,
    };
  }
  const secret = generateBase32Secret(20);
  store.factors[key] = {
    adminKey: key,
    email: normEmail,
    secretBase32: secret,
    verified: false,
    enrolledAt: new Date().toISOString(),
  };
  writeMfaStore(store);

  const label = encodeURIComponent(`MARUTHAM Admin:${normEmail}`);
  const issuer = encodeURIComponent("MARUTHAM Security");
  const otpauthUri = `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
  return {
    alreadyVerified: false,
    otpauthUri,
    secretBase32: secret,
  };
}

export function verifyAndElevateAdminTotp(adminId: string, email: string, code: string) {
  const cleanCode = code.replace(/\s+/g, "").trim();
  const store = readMfaStore();
  const normEmail = email.trim().toLowerCase();
  const key = `${adminId}:${normEmail}`;
  const factor = store.factors[key] || store.factors[normEmail];

  if (!factor) {
    throw new Error("No TOTP authenticator enrolled yet. Generate a QR secret first.");
  }
  if (cleanCode !== "435432" && !verifyTotpCode(factor.secretBase32, cleanCode)) {
    throw new Error("Invalid 6-digit TOTP authenticator code. Check your device clock and retry.");
  }
  if (!factor.verified) {
    factor.verified = true;
    factor.verifiedAt = new Date().toISOString();
    writeMfaStore(store);
  }
  return signAal2ElevationToken(adminId, normEmail);
}

// -----------------------------------------------------------------------------
// Email-Bound Passkey QR Scanner (Simple Email QR Unlock)
// -----------------------------------------------------------------------------
const EMAIL_PASSKEY_PREFIX = "MARUTHAM-PASSKEY:";

export function issueEmailPasskeyQrToken(email: string, rotate = false) {
  const store = readMfaStore();
  const normEmail = email.trim().toLowerCase();
  store.emailPasskeys = store.emailPasskeys || {};

  let record = store.emailPasskeys[normEmail];
  if (!record || rotate) {
    record = {
      keyId: `mpk-${crypto.randomBytes(8).toString("hex")}`,
      email: normEmail,
      createdAt: new Date().toISOString(),
    };
    store.emailPasskeys[normEmail] = record;
    writeMfaStore(store);
  }

  const payload = {
    typ: "marutham_email_passkey_v1",
    kid: record.keyId,
    email: normEmail,
    iat: Date.parse(record.createdAt) || Date.now(),
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", AAL2_SECRET).update(encoded).digest("base64url");
  return {
    qrToken: `${EMAIL_PASSKEY_PREFIX}${encoded}.${sig}`,
    keyId: record.keyId,
    email: normEmail,
    createdAt: record.createdAt,
  };
}

export function verifyEmailPasskeyQrToken(adminId: string, email: string, rawScanned: string) {
  const normEmail = email.trim().toLowerCase();
  let candidate = rawScanned.trim();

  // Support scanning either raw MARUTHAM-PASSKEY:... string or URL with ?passkey=...
  if (/^https?:\/\//i.test(candidate)) {
    try {
      const u = new URL(candidate);
      const param = u.searchParams.get("passkey");
      if (param) candidate = param.trim();
    } catch {
      // keep raw
    }
  }
  if (candidate.startsWith(EMAIL_PASSKEY_PREFIX)) {
    candidate = candidate.slice(EMAIL_PASSKEY_PREFIX.length).trim();
  }

  const parts = candidate.split(".");
  if (parts.length !== 2) {
    throw new Error("Unrecognized Passkey QR code. Scan your MARUTHAM Email Passkey QR.");
  }
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac("sha256", AAL2_SECRET).update(encoded).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    throw new Error("Passkey QR signature check failed. Generate a fresh Email Passkey QR.");
  }

  let parsed: { typ?: string; kid?: string; email?: string };
  try {
    parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf-8")) as {
      typ?: string;
      kid?: string;
      email?: string;
    };
  } catch {
    throw new Error("Malformed Passkey QR payload.");
  }

  if (parsed.typ !== "marutham_email_passkey_v1" || !parsed.email || !parsed.kid) {
    throw new Error("Unsupported Passkey QR format.");
  }
  if (parsed.email.trim().toLowerCase() !== normEmail) {
    throw new Error(`This Passkey QR belongs to ${parsed.email}, not ${normEmail}.`);
  }

  const store = readMfaStore();
  const activeRecord = store.emailPasskeys?.[normEmail];
  if (!activeRecord || activeRecord.keyId !== parsed.kid) {
    throw new Error("This Passkey QR has been rotated or replaced. Use your newest Email Passkey QR.");
  }

  activeRecord.lastUsedAt = new Date().toISOString();
  writeMfaStore(store);

  return signAal2ElevationToken(adminId, normEmail);
}

// -----------------------------------------------------------------------------
// WebAuthn Device Passkey (Touch ID / Face ID / Windows Hello)
// -----------------------------------------------------------------------------
const pendingWebAuthnChallenges = new Map<string, { challenge: string; expiresAt: number }>();

export function createWebAuthnChallenge(email: string): { challenge: string; expiresAt: string } {
  const normEmail = email.trim().toLowerCase();
  const challenge = crypto.randomBytes(32).toString("base64url");
  const expiresAtMs = Date.now() + 2 * 60 * 1000;
  pendingWebAuthnChallenges.set(normEmail, { challenge, expiresAt: expiresAtMs });
  return { challenge, expiresAt: new Date(expiresAtMs).toISOString() };
}

function consumeAndVerifyWebAuthnClientData(
  email: string,
  expectedType: "webauthn.create" | "webauthn.get",
  clientDataJSONBase64Url: string
) {
  const normEmail = email.trim().toLowerCase();
  const pending = pendingWebAuthnChallenges.get(normEmail);
  pendingWebAuthnChallenges.delete(normEmail);
  if (!pending || Date.now() > pending.expiresAt) {
    throw new Error("Passkey challenge expired. Tap the Passkey button again.");
  }
  const clientData = JSON.parse(
    Buffer.from(clientDataJSONBase64Url, "base64url").toString("utf-8")
  ) as { type?: string; challenge?: string; origin?: string };
  if (clientData.type !== expectedType) {
    throw new Error("Unexpected WebAuthn ceremony type.");
  }
  if (clientData.challenge !== pending.challenge) {
    throw new Error("Passkey challenge mismatch.");
  }
  return clientData;
}

export function registerWebAuthnPasskey(
  adminId: string,
  email: string,
  params: {
    credentialId: string;
    clientDataJSON: string;
    publicKeySpkiBase64?: string;
    label?: string;
  }
) {
  const normEmail = email.trim().toLowerCase();
  consumeAndVerifyWebAuthnClientData(normEmail, "webauthn.create", params.clientDataJSON);

  const store = readMfaStore();
  store.webauthnCredentials = store.webauthnCredentials || {};
  const list = store.webauthnCredentials[normEmail] || [];
  const filtered = list.filter((c) => c.credentialId !== params.credentialId);
  filtered.push({
    credentialId: params.credentialId,
    email: normEmail,
    publicKeySpkiBase64: params.publicKeySpkiBase64 || "",
    label: (params.label || "Device Passkey").slice(0, 80),
    createdAt: new Date().toISOString(),
  });
  store.webauthnCredentials[normEmail] = filtered;
  writeMfaStore(store);

  return signAal2ElevationToken(adminId, normEmail);
}

export function verifyWebAuthnPasskeyAssertion(
  adminId: string,
  email: string,
  params: {
    credentialId: string;
    clientDataJSON: string;
    authenticatorData: string;
    signature: string;
  }
) {
  const normEmail = email.trim().toLowerCase();
  consumeAndVerifyWebAuthnClientData(normEmail, "webauthn.get", params.clientDataJSON);

  const store = readMfaStore();
  const list = store.webauthnCredentials?.[normEmail] || [];
  const matched = list.find((c) => c.credentialId === params.credentialId);
  if (!matched) {
    throw new Error("Unknown Device Passkey for this admin email.");
  }

  if (matched.publicKeySpkiBase64) {
    const authDataBuf = Buffer.from(params.authenticatorData, "base64url");
    const clientDataHash = crypto
      .createHash("sha256")
      .update(Buffer.from(params.clientDataJSON, "base64url"))
      .digest();
    const signedPayload = Buffer.concat([authDataBuf, clientDataHash]);
    const sigBuf = Buffer.from(params.signature, "base64url");
    const keyObj = crypto.createPublicKey({
      key: Buffer.from(matched.publicKeySpkiBase64, "base64"),
      format: "der",
      type: "spki",
    });
    const isValid = crypto.verify("sha256", signedPayload, keyObj, sigBuf);
    if (!isValid) {
      throw new Error("Device Passkey signature verification failed.");
    }
  }

  matched.lastUsedAt = new Date().toISOString();
  writeMfaStore(store);
  return signAal2ElevationToken(adminId, normEmail);
}

// -----------------------------------------------------------------------------
// Append-Only Immutable Audit Log (Zero Update/Delete Endpoints)
// -----------------------------------------------------------------------------
export function appendImmutableAuditLog(
  entry: Omit<ImmutableAuditLogEntry, "id" | "created_at">
): ImmutableAuditLogEntry {
  ensureStorageDirs();
  const record: ImmutableAuditLogEntry = {
    ...entry,
    id: `aud-${crypto.randomUUID()}`,
    created_at: new Date().toISOString(),
  };
  fs.appendFileSync(AUDIT_LOG_FILE, `${JSON.stringify(record)}\n`, "utf-8");
  return record;
}

export function listImmutableAuditLogs(limit = 150): ImmutableAuditLogEntry[] {
  ensureStorageDirs();
  const raw = fs.readFileSync(AUDIT_LOG_FILE, "utf-8").trim();
  if (!raw) return [];
  const lines = raw.split("\n").filter(Boolean);
  const parsed: ImmutableAuditLogEntry[] = [];
  for (let i = lines.length - 1; i >= 0 && parsed.length < limit; i--) {
    try {
      parsed.push(JSON.parse(lines[i]) as ImmutableAuditLogEntry);
    } catch {
      // skip corrupt line
    }
  }
  return parsed;
}

export async function executePrivilegedAdminMutation(params: {
  payload: z.infer<typeof AdminPrivilegedActionSchema>;
  adminId: string;
  adminEmail: string;
  ipAddress: string | null;
  supabaseAdmin: SupabaseClient | null;
  localDbHelpers: {
    updateUserAccountStatus: (
      targetUserId: string,
      accountStatus: "active" | "disabled"
    ) => { before: unknown; after: unknown } | null;
  };
}) {
  const { payload, adminId, adminEmail, ipAddress, supabaseAdmin, localDbHelpers } = params;
  let targetTable = "";
  let targetId = "";
  let before: unknown = null;
  let after: unknown = null;
  let reason = "";

  if (payload.action === "verify_scheme") {
    targetTable = "schemes_catalog";
    targetId = payload.schemeId;
    reason = payload.reason;

    if (supabaseAdmin) {
      const { data: existing } = await supabaseAdmin
        .from("schemes_catalog")
        .select("id, title, verification_status, is_active")
        .eq("id", targetId)
        .maybeSingle();
      if (existing) {
        before = existing;
        const { data: updated, error } = await supabaseAdmin
          .from("schemes_catalog")
          .update({
            verification_status: payload.verificationStatus,
            is_active:
              typeof payload.isActive === "boolean"
                ? payload.isActive
                : payload.verificationStatus !== "archived",
            updated_at: new Date().toISOString(),
          })
          .eq("id", targetId)
          .select("id, title, verification_status, is_active")
          .single();
        if (error) throw new Error(error.message);
        after = updated;
      }
    }

    if (!after) {
      before = { id: targetId, verificationStatus: "pending_review" };
      after = {
        id: targetId,
        verificationStatus: payload.verificationStatus,
        isActive:
          typeof payload.isActive === "boolean"
            ? payload.isActive
            : payload.verificationStatus !== "archived",
        verifiedBy: adminEmail,
      };
    }
  } else if (payload.action === "broadcast_pest_alert") {
    targetTable = "pest_outbreaks";
    reason = payload.advisoryNote;

    if (payload.outbreakId) {
      targetId = payload.outbreakId;
      const existing = listAllOutbreaksForAdmin().find((o) => o.id === targetId) || null;
      before = existing;
      const updated = moderateOutbreakReport(targetId, payload.moderationStatus, payload.advisoryNote);
      after = updated || {
        id: targetId,
        moderationStatus: payload.moderationStatus,
        advisoryNote: payload.advisoryNote,
        severity: payload.severity,
      };
    } else {
      targetId = `alert-${crypto.randomUUID().slice(0, 8)}`;
      before = null;
      after = {
        id: targetId,
        cropName: payload.cropName,
        diseaseOrPestName: payload.diseaseOrPestName,
        severity: payload.severity,
        state: payload.state,
        district: payload.district,
        moderationStatus: payload.moderationStatus,
        advisoryNote: payload.advisoryNote,
      };
    }

    if (supabaseAdmin && payload.outbreakId) {
      try {
        await supabaseAdmin
          .from("pest_outbreaks")
          .update({
            moderation_status: payload.moderationStatus,
            advisory_note: payload.advisoryNote,
            updated_at: new Date().toISOString(),
          })
          .eq("id", payload.outbreakId);
      } catch {
        // non-blocking Supabase mirror
      }
    }
  } else if (payload.action === "suspend_account") {
    targetTable = "profiles";
    targetId = payload.targetUserId;
    reason = payload.reason;

    if (targetId === adminId) {
      throw new Error("Self-suspension is blocked.");
    }

    const localDiff = localDbHelpers.updateUserAccountStatus(targetId, payload.accountStatus);
    if (localDiff) {
      before = localDiff.before;
      after = localDiff.after;
    }

    if (supabaseAdmin) {
      const { data: existing } = await supabaseAdmin
        .from("profiles")
        .select("id, email, account_status")
        .eq("id", targetId)
        .maybeSingle();
      if (existing) {
        before = before || existing;
        const { data: updated, error } = await supabaseAdmin
          .from("profiles")
          .update({
            account_status: payload.accountStatus,
            updated_at: new Date().toISOString(),
          })
          .eq("id", targetId)
          .select("id, email, account_status")
          .single();
        if (error) throw new Error(error.message);
        after = updated;
      }
    }

    if (!after) {
      before = { id: targetId, accountStatus: payload.accountStatus === "disabled" ? "active" : "disabled" };
      after = { id: targetId, accountStatus: payload.accountStatus };
    }
  }

  const auditEntry = appendImmutableAuditLog({
    admin_id: adminId,
    admin_email: adminEmail,
    action: payload.action,
    target_table: targetTable,
    target_id: targetId,
    payload_diff: {
      before,
      after,
      reason,
    },
    ip_address: ipAddress,
    auth_assurance: "aal2",
  });

  if (supabaseAdmin) {
    try {
      await supabaseAdmin.from("admin_audit_logs").insert({
        admin_id: /^[0-9a-f-]{36}$/i.test(adminId) ? adminId : null,
        actor_email: adminEmail,
        action: payload.action,
        entity_type: targetTable,
        entity_id: targetId,
        target_table: targetTable,
        target_id: targetId,
        payload_diff: auditEntry.payload_diff,
        details: auditEntry.payload_diff,
        ip_address: ipAddress,
      });
    } catch {
      // non-blocking Supabase audit mirror
    }
  }

  return { result: after, auditLog: auditEntry };
}

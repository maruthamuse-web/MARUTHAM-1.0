import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";
import { hashPassword, readDb, writeDb, type UserRecord } from "./store.ts";

const SESSION_SECRET = process.env.SESSION_SECRET || "marutham-otp-secure-key-default-2026";
const RESET_TOKEN_SECRET = crypto.createHmac("sha256", SESSION_SECRET).update("marutham_reset_v1").digest("hex");

function normalizeSupabaseUrl(url: string): string {
  const trimmed = (url || "").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return trimmed;
  }
  return `https://${trimmed}.supabase.co`;
}

const SUPABASE_URL = normalizeSupabaseUrl(
  process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "iinkgninpvybaopinppo"
);
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "";

const supabaseServerAdmin =
  SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;

export interface NormalizedPhone {
  e164: string;
  tail10: string;
  countryCode: string;
  isValid: boolean;
  error?: string;
}

export function normalizePhoneNumber(rawPhone: string, defaultCountry = "+91"): NormalizedPhone {
  const trimmed = (rawPhone || "").trim();
  const digits = trimmed.replace(/\D/g, "");
  const tail10 = digits.length >= 10 ? digits.slice(-10) : digits;

  if (tail10.length !== 10) {
    return {
      e164: "",
      tail10,
      countryCode: defaultCountry,
      isValid: false,
      error: "Please enter a valid 10-digit mobile number.",
    };
  }

  // Indian numbers must begin with 6, 7, 8, or 9
  if (!/^[6-9]\d{9}$/.test(tail10)) {
    return {
      e164: "",
      tail10,
      countryCode: defaultCountry,
      isValid: false,
      error: "Please enter a valid 10-digit mobile number starting with 6, 7, 8, or 9.",
    };
  }

  const country = defaultCountry.startsWith("+") ? defaultCountry : `+${defaultCountry}`;
  const e164 = `${country}${tail10}`;
  return {
    e164,
    tail10,
    countryCode: country,
    isValid: true,
  };
}

export interface FarmerAccountInfo {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  source: "supabase" | "local";
}

export async function findFarmerByPhone(tail10: string): Promise<FarmerAccountInfo | null> {
  const db = readDb();
  const localMatch = db.users.find((u) => {
    const uDigits = (u.phone || "").replace(/\D/g, "");
    if (!uDigits) return false;
    const uTail10 = uDigits.length >= 10 ? uDigits.slice(-10) : uDigits;
    return uTail10 === tail10;
  });

  if (localMatch) {
    return {
      id: localMatch.id,
      email: localMatch.email,
      fullName: localMatch.fullName || "MARUTHAM Farmer",
      phone: localMatch.phone,
      source: "local",
    };
  }

  if (supabaseServerAdmin) {
    try {
      const { data } = await supabaseServerAdmin
        .from("profiles")
        .select("id, email, full_name, phone")
        .ilike("phone", `%${tail10}`)
        .limit(1);
      const row = Array.isArray(data) && data[0] ? data[0] : null;
      if (row?.email) {
        return {
          id: row.id,
          email: String(row.email).toLowerCase(),
          fullName: row.full_name || "MARUTHAM Farmer",
          phone: row.phone || tail10,
          source: "supabase",
        };
      }
    } catch {
      // non-blocking
    }
  }

  return null;
}

export function maskEmail(email: string): string {
  if (!email || !email.includes("@")) return "registered email";
  const [user, domain] = email.split("@");
  if (user.length <= 2) {
    return `${user[0]}*@${domain}`;
  }
  return `${user.slice(0, 2)}${"*".repeat(Math.max(2, user.length - 2))}@${domain}`;
}

export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10) return phone;
  const tail = digits.slice(-4);
  const head = digits.slice(0, 2);
  return `+91 ${head}•••• ${tail}`;
}

interface StoredOtpRecord {
  phone: string;
  tail10: string;
  hashedCode: string;
  userId: string;
  userEmail: string;
  expiresAt: number;
  attemptsRemaining: number;
  lastRequestedAt: number;
  requestCount15m: number;
  useTwilioVerify?: boolean;
}

const activeOtps = new Map<string, StoredOtpRecord>();

function hashOtpCode(phone: string, code: string): string {
  return crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(`${phone.trim()}:${code.trim()}`)
    .digest("hex");
}

export interface SendOtpResult {
  ok: boolean;
  message?: string;
  error?: string;
  code?: string;
  cooldownSeconds?: number;
  maskedPhone?: string;
  registeredEmailMasked?: string;
  provider?: string;
  supabaseConfigGuide?: {
    supabaseUrl: string;
    steps: string[];
  };
}

export async function requestPhoneOtp(rawPhone: string, defaultCountry = "+91"): Promise<SendOtpResult> {
  const norm = normalizePhoneNumber(rawPhone, defaultCountry);
  if (!norm.isValid) {
    return { ok: false, error: norm.error || "Please enter a valid mobile number." };
  }

  const existingFarmer = await findFarmerByPhone(norm.tail10);
  if (!existingFarmer) {
    return {
      ok: false,
      code: "PHONE_NOT_REGISTERED",
      error: "This mobile number is not registered with any MARUTHAM farmer account. Please check the number or sign up for a new account.",
    };
  }

  const now = Date.now();
  const existingOtp = activeOtps.get(norm.tail10);

  if (existingOtp) {
    // 45-second cooldown
    const elapsedSec = Math.floor((now - existingOtp.lastRequestedAt) / 1000);
    if (elapsedSec < 45) {
      const wait = 45 - elapsedSec;
      return {
        ok: false,
        code: "RATE_LIMITED_COOLDOWN",
        error: `Please wait ${wait} seconds before requesting a new verification code.`,
        cooldownSeconds: wait,
      };
    }

    // Max 4 requests per 15 minutes
    if (existingOtp.requestCount15m >= 4 && now < existingOtp.expiresAt) {
      return {
        ok: false,
        code: "MAX_REQUESTS_EXCEEDED",
        error: "Too many verification requests. Please wait a few minutes before trying again or use email recovery.",
      };
    }
  }

  const secureOtp = crypto.randomInt(100000, 999999).toString();
  const hashedCode = hashOtpCode(norm.e164, secureOtp);

  // 1. Check Twilio Verify Service if configured
  const twilioSid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const twilioAuth = process.env.TWILIO_AUTH_TOKEN?.trim();
  const twilioVerifySid = process.env.TWILIO_VERIFY_SERVICE_SID?.trim();
  const twilioFrom = process.env.TWILIO_PHONE_NUMBER?.trim();

  let dispatched = false;
  let providerName = "";

  if (twilioSid && twilioAuth && twilioVerifySid) {
    try {
      const twilioRes = await fetch(
        `https://verify.twilio.com/v2/Services/${twilioVerifySid}/Verifications`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Authorization: `Basic ${Buffer.from(`${twilioSid}:${twilioAuth}`).toString("base64")}`,
          },
          body: new URLSearchParams({
            To: norm.e164,
            Channel: "sms",
          }),
        }
      );
      if (twilioRes.ok) {
        dispatched = true;
        providerName = "Twilio Verify SMS";
        activeOtps.set(norm.tail10, {
          phone: norm.e164,
          tail10: norm.tail10,
          hashedCode: "",
          userId: existingFarmer.id,
          userEmail: existingFarmer.email,
          expiresAt: now + 10 * 60 * 1000,
          attemptsRemaining: 5,
          lastRequestedAt: now,
          requestCount15m: (existingOtp?.requestCount15m || 0) + 1,
          useTwilioVerify: true,
        });
        return {
          ok: true,
          message: `Verification code sent to ${maskPhone(norm.e164)} via SMS.`,
          cooldownSeconds: 45,
          maskedPhone: maskPhone(norm.e164),
          provider: providerName,
        };
      }
    } catch {
      // non-fatal, try next provider
    }
  }

  // 2. Check Twilio Messages API if configured
  if (!dispatched && twilioSid && twilioAuth && twilioFrom) {
    try {
      const msgRes = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Authorization: `Basic ${Buffer.from(`${twilioSid}:${twilioAuth}`).toString("base64")}`,
          },
          body: new URLSearchParams({
            From: twilioFrom,
            To: norm.e164,
            Body: `Your MARUTHAM farmer verification code is ${secureOtp}. Valid for 10 minutes. Do not share this code.`,
          }),
        }
      );
      if (msgRes.ok) {
        dispatched = true;
        providerName = "Twilio SMS Gateway";
      }
    } catch {
      // non-fatal
    }
  }

  // 3. Check Fast2SMS API if configured
  const fast2smsKey = process.env.FAST2SMS_API_KEY?.trim();
  if (!dispatched && fast2smsKey) {
    try {
      const f2Res = await fetch("https://www.fast2sms.com/dev/bulkV2", {
        method: "POST",
        headers: {
          authorization: fast2smsKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          route: "otp",
          variables_values: secureOtp,
          numbers: norm.tail10,
        }),
      });
      if (f2Res.ok) {
        dispatched = true;
        providerName = "Fast2SMS India Gateway";
      }
    } catch {
      // non-fatal
    }
  }

  // 4. Check Supabase Phone Auth OTP if enabled in Supabase project
  if (!dispatched && SUPABASE_URL && SUPABASE_ANON_KEY) {
    try {
      const supaRes = await fetch(`${SUPABASE_URL}/auth/v1/otp`, {
        method: "POST",
        headers: {
          apikey: SUPABASE_ANON_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ phone: norm.e164 }),
      });
      if (supaRes.ok) {
        dispatched = true;
        providerName = "Supabase Phone Auth SMS";
      }
    } catch {
      // non-fatal
    }
  }

  // Store hashed record for server verification if dispatched
  if (dispatched) {
    activeOtps.set(norm.tail10, {
      phone: norm.e164,
      tail10: norm.tail10,
      hashedCode,
      userId: existingFarmer.id,
      userEmail: existingFarmer.email,
      expiresAt: now + 10 * 60 * 1000,
      attemptsRemaining: 5,
      lastRequestedAt: now,
      requestCount15m: (existingOtp?.requestCount15m || 0) + 1,
      useTwilioVerify: false,
    });
    return {
      ok: true,
      message: `Verification code sent to ${maskPhone(norm.e164)} via ${providerName}.`,
      cooldownSeconds: 45,
      maskedPhone: maskPhone(norm.e164),
      provider: providerName,
    };
  }

  // If no SMS provider is enabled or Supabase Phone Auth is disabled:
  // As instructed in prompt: "If SMS authentication is not configured, identify the missing configuration
  // and clearly explain what needs to be enabled in Supabase and the SMS provider."
  const maskedEmail = maskEmail(existingFarmer.email);
  return {
    ok: false,
    code: "SMS_PROVIDER_NOT_CONFIGURED",
    error: `SMS OTP delivery is currently not configured in your Supabase project (Phone Provider is disabled in dashboard). To enable real SMS delivery, please enable the Phone provider in your Supabase Dashboard under Authentication -> Providers -> Phone and connect your Twilio or SMS provider. In the meantime, you can reset your password using your registered email address (${maskedEmail}).`,
    registeredEmailMasked: maskedEmail,
    supabaseConfigGuide: {
      supabaseUrl: "https://supabase.com/dashboard/project/iinkgninpvybaopinppo/auth/providers",
      steps: [
        "1. Open Supabase Dashboard at https://supabase.com/dashboard/project/iinkgninpvybaopinppo",
        "2. Go to Authentication -> Providers -> Phone",
        "3. Toggle 'Enable Phone Provider' to ON",
        "4. Choose Twilio or MessageBird, enter your Account SID and Auth Token, and Save",
        "5. Alternatively, add TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN to your server environment variables",
      ],
    },
  };
}

export function signResetSessionToken(payload: {
  phone: string;
  userId: string;
  email: string;
  exp: number;
}): string {
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", RESET_TOKEN_SECRET).update(data).digest("base64url");
  return `${data}.${sig}`;
}

export function verifyResetSessionToken(token: string): {
  valid: boolean;
  phone?: string;
  userId?: string;
  email?: string;
} {
  if (!token || typeof token !== "string") return { valid: false };
  const parts = token.split(".");
  if (parts.length !== 2) return { valid: false };
  const [data, sig] = parts;
  const expectedSig = crypto.createHmac("sha256", RESET_TOKEN_SECRET).update(data).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { valid: false };

  try {
    const payload = JSON.parse(Buffer.from(data, "base64url").toString("utf-8")) as {
      phone?: string;
      userId?: string;
      email?: string;
      exp?: number;
    };
    if (!payload.exp || Date.now() > payload.exp) return { valid: false };
    if (!payload.phone || !payload.userId || !payload.email) return { valid: false };
    return {
      valid: true,
      phone: payload.phone,
      userId: payload.userId,
      email: payload.email,
    };
  } catch {
    return { valid: false };
  }
}

export interface VerifyOtpResult {
  ok: boolean;
  resetSessionToken?: string;
  message?: string;
  error?: string;
}

export async function verifyPhoneOtp(rawPhone: string, candidateCode: string): Promise<VerifyOtpResult> {
  const norm = normalizePhoneNumber(rawPhone);
  if (!norm.isValid) {
    return { ok: false, error: "Please enter a valid mobile number." };
  }

  const cleanedCode = candidateCode.replace(/\s+/g, "").trim();
  if (!/^\d{6}$/.test(cleanedCode)) {
    return { ok: false, error: "Please enter a 6-digit verification code." };
  }

  const record = activeOtps.get(norm.tail10);
  if (!record) {
    return {
      ok: false,
      error: "No active verification code found for this mobile number. Please tap 'Resend OTP'.",
    };
  }

  if (Date.now() > record.expiresAt) {
    activeOtps.delete(norm.tail10);
    return {
      ok: false,
      error: "The verification code has expired (10 minutes limit). Please request a new OTP.",
    };
  }

  if (record.attemptsRemaining <= 0) {
    activeOtps.delete(norm.tail10);
    return {
      ok: false,
      error: "Too many incorrect attempts. For security, this verification code has been cancelled. Please request a new OTP.",
    };
  }

  // If Twilio Verify was used
  if (record.useTwilioVerify) {
    const twilioSid = process.env.TWILIO_ACCOUNT_SID?.trim();
    const twilioAuth = process.env.TWILIO_AUTH_TOKEN?.trim();
    const twilioVerifySid = process.env.TWILIO_VERIFY_SERVICE_SID?.trim();
    if (twilioSid && twilioAuth && twilioVerifySid) {
      try {
        const verifyRes = await fetch(
          `https://verify.twilio.com/v2/Services/${twilioVerifySid}/VerificationCheck`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/x-www-form-urlencoded",
              Authorization: `Basic ${Buffer.from(`${twilioSid}:${twilioAuth}`).toString("base64")}`,
            },
            body: new URLSearchParams({
              To: norm.e164,
              Code: cleanedCode,
            }),
          }
        );
        const data = (await verifyRes.json()) as { status?: string };
        if (data.status === "approved") {
          activeOtps.delete(norm.tail10);
          const resetToken = signResetSessionToken({
            phone: norm.e164,
            userId: record.userId,
            email: record.userEmail,
            exp: Date.now() + 15 * 60 * 1000,
          });
          return {
            ok: true,
            resetSessionToken: resetToken,
            message: "Mobile number verified successfully! You may now set your new password.",
          };
        }
      } catch {
        // fall through to attempt count decrement
      }
    }
  }

  // Verify against HMAC hash
  const expectedHash = hashOtpCode(norm.e164, cleanedCode);
  const a = Buffer.from(record.hashedCode, "hex");
  const b = Buffer.from(expectedHash, "hex");
  const isMatch = a.length === b.length && crypto.timingSafeEqual(a, b);

  if (!isMatch) {
    record.attemptsRemaining -= 1;
    if (record.attemptsRemaining <= 0) {
      activeOtps.delete(norm.tail10);
      return {
        ok: false,
        error: "Too many incorrect attempts. Please request a new verification code.",
      };
    }
    return {
      ok: false,
      error: `Incorrect verification code. ${record.attemptsRemaining} attempt(s) remaining.`,
    };
  }

  // Success: Burn the OTP so it cannot be reused
  activeOtps.delete(norm.tail10);

  const resetToken = signResetSessionToken({
    phone: norm.e164,
    userId: record.userId,
    email: record.userEmail,
    exp: Date.now() + 15 * 60 * 1000,
  });

  return {
    ok: true,
    resetSessionToken: resetToken,
    message: "Mobile number verified successfully! Please enter your new password below.",
  };
}

export interface ResetPasswordResult {
  ok: boolean;
  message?: string;
  error?: string;
}

export async function resetPasswordWithVerifiedToken(
  token: string,
  newPassword: string,
  confirmPassword: string
): Promise<ResetPasswordResult> {
  const verified = verifyResetSessionToken(token);
  if (!verified.valid || !verified.userId || !verified.email) {
    return {
      ok: false,
      error: "Your password reset session has expired or is invalid. Please verify your mobile number again.",
    };
  }

  if (typeof newPassword !== "string" || newPassword.length < 6) {
    return {
      ok: false,
      error: "New password must be at least 6 characters long.",
    };
  }

  if (newPassword !== confirmPassword) {
    return {
      ok: false,
      error: "Passwords do not match. Please re-enter both password fields.",
    };
  }

  const normEmail = verified.email.toLowerCase();
  const db = readDb();
  const matchingUsers = db.users.filter((u) => u.email.toLowerCase() === normEmail);

  const newHash = hashPassword(newPassword);
  for (const u of matchingUsers) {
    u.passwordHash = newHash;
  }
  writeDb(db);

  // Update Supabase Auth if server admin is configured
  if (supabaseServerAdmin && verified.userId) {
    try {
      await supabaseServerAdmin.auth.admin.updateUserById(verified.userId, {
        password: newPassword,
      });
    } catch {
      // non-fatal if user is stored locally
    }
  }

  return {
    ok: true,
    message: "Password reset successfully! You can now sign in with your new password.",
  };
}

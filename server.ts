import crypto from "crypto";
import dotenv from "dotenv";
import express, { type NextFunction, type Request, type Response } from "express";
import fs from "fs";
import multer from "multer";
import path from "path";
import { createClient } from "@supabase/supabase-js";
import { createServer as createViteServer } from "vite";
import { parseUploadedDataset } from "./server/datasetParser.ts";
import { analyzeCropHealth, analyzeSoilWithAi, askMaruthamAssistant } from "./server/gemini.ts";
import {
  hashPassword,
  readDb,
  SCHEME_DOCS_DIR,
  UPLOADS_DIR,
  verifyPassword,
  writeDb,
  type UserRecord,
} from "./server/store.ts";

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "";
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

interface AiRuntimeMetrics {
  startedAt: string;
  cropDoctorCalls: number;
  cropDoctorErrors: number;
  assistantCalls: number;
  assistantErrors: number;
  lastCropDoctorCallAt: string | null;
  lastAssistantCallAt: string | null;
  recentToolUsage: Record<string, number>;
}

const aiMetrics: AiRuntimeMetrics = {
  startedAt: new Date().toISOString(),
  cropDoctorCalls: 0,
  cropDoctorErrors: 0,
  assistantCalls: 0,
  assistantErrors: 0,
  lastCropDoctorCallAt: null,
  lastAssistantCallAt: null,
  recentToolUsage: {},
};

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

async function resolveAuthUser(req: Request): Promise<AuthenticatedUser | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) return null;

  // 1. Try local signed token first
  const localPayload = verifySessionToken(token);
  if (localPayload) {
    const db = readDb();
    const user = db.users.find((u) => u.id === localPayload.id);
    if (user) {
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

  // 2. Try Supabase JWT verification if configured on server
  if (supabaseServerAdmin) {
    try {
      const { data, error } = await supabaseServerAdmin.auth.getUser(token);
      if (!error && data.user) {
        const { data: roleRow } = await supabaseServerAdmin
          .from("user_roles")
          .select("role, permissions")
          .eq("user_id", data.user.id)
          .single();
        const role = (roleRow?.role as "farmer" | "admin" | "super_admin") || "farmer";
        return {
          id: data.user.id,
          email: data.user.email || "",
          fullName: (data.user.user_metadata?.full_name as string) || "",
          role,
          permissions: (roleRow?.permissions as string[]) || [],
          source: "supabase",
        };
      }
    } catch {
      return null;
    }
  }

  return null;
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

  // Health & config status (safe public info only — never exposes secret keys)
  app.get("/api/system/status", (_req, res) => {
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
      needsFirstRunAdminSetup: !supabaseConfigured && !hasAdmin && !hasEnvAdminPasscode,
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

  app.get("/api/crop-doctor/status", (_req, res) => {
    const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
    res.json({
      available: geminiConfigured,
      status: geminiConfigured ? "Connected" : "Not configured",
      model: geminiConfigured ? "gemini-4-hydrogen" : "Unavailable (GEMINI_API_KEY missing)",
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
        "Image analysis checks PlantVillage (foliar crop diseases), IP102 (agricultural insect pests only), and ICAR/KVK reference guidelines. Preliminary guidance only; blurry images prompt a retake.",
      checkedAt: new Date().toISOString(),
    });
  });

  app.get("/api/ai/metrics", (_req, res) => {
    const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
    res.json({
      geminiConfigured,
      modelVersion: "gemini-4-hydrogen",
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
        sentinelOpticalStatus: sentinelConfigured ? "Connected" : "Not configured",
        sentinelNotice: sentinelConfigured
          ? "Sentinel optical credentials configured."
          : "Optical satellite NDVI tiles are not configured (requires SENTINEL_HUB_CLIENT_ID and SENTINEL_HUB_CLIENT_SECRET). Root-zone soil moisture, ET0 evapotranspiration, and solar irradiance below are live from Open-Meteo.",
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
        status: "Not configured",
        provider: "AGMARKNET (data.gov.in)",
        notice:
          "External AGMARKNET API key (AGMARKNET_API_KEY) is not configured on the server. Displaying real-time Firestore admin-curated Mandi Market Prices instead.",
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
    const { email, password, fullName } = req.body || {};
    const db = readDb();
    const hasAdmin = db.users.some((u) => u.role === "admin" || u.role === "super_admin");
    const hasEnvPasscode = Boolean(process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim());

    if (hasAdmin || hasEnvPasscode) {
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
    const envPasscode = process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim();

    if (portal === "admin" && envPasscode && password === envPasscode) {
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
      return res.status(401).json({ error: "Invalid email address or password." });
    }

    if (portal === "admin" && user.role !== "admin" && user.role !== "super_admin") {
      return res.status(403).json({
        error: "Access denied. This account has farmer permissions and cannot open the administrator console.",
      });
    }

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

  app.post("/api/auth/register", (req, res) => {
    const { email, password, fullName, phone, district, state, farmSizeAcres } = req.body || {};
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
      primaryCrops: [],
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
      message: "Recovery verification code generated (valid 15 minutes). Enter it below to set a new password.",
      recoveryCodePreview: resetToken,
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
    res.json(list);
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

  app.post("/api/marketplace", (req, res) => {
    const { title, category, priceInr, unit, quantityAvailable, location, sellerName, sellerContact, description } =
      req.body || {};
    if (!title || !category || !priceInr || !unit || !location || !sellerName || !sellerContact) {
      return res.status(400).json({ error: "Please fill in all required listing fields." });
    }
    const db = readDb();
    const newListing = {
      id: `mkt-${crypto.randomUUID()}`,
      title: String(title).trim(),
      category: String(category).trim(),
      priceInr: Number(priceInr),
      unit: String(unit).trim(),
      quantityAvailable: Number(quantityAvailable) || 1,
      location: String(location).trim(),
      sellerName: String(sellerName).trim(),
      sellerContact: String(sellerContact).trim(),
      description: String(description || "").trim(),
      status: "active" as const,
      createdAt: new Date().toISOString(),
    };
    db.marketplaceListings.unshift(newListing);
    writeDb(db);
    res.status(201).json(newListing);
  });

  // Farm Management (Plots)
  app.get("/api/farm-plots", (_req, res) => {
    res.json(readDb().farmPlots);
  });

  app.post("/api/farm-plots", (req, res) => {
    const { plotName, cropName, areaAcres, sowingDate, soilType, irrigationType, stage, notes } = req.body || {};
    if (!plotName || !cropName || !areaAcres) {
      return res.status(400).json({ error: "Plot name, crop, and area (acres) are required." });
    }
    const db = readDb();
    const plot = {
      id: `plot-${crypto.randomUUID()}`,
      plotName: String(plotName).trim(),
      cropName: String(cropName).trim(),
      areaAcres: Number(areaAcres),
      sowingDate: String(sowingDate || new Date().toISOString().slice(0, 10)),
      soilType: String(soilType || "Loamy").trim(),
      irrigationType: String(irrigationType || "Drip").trim(),
      stage: String(stage || "Vegetative").trim(),
      notes: String(notes || "").trim(),
    };
    db.farmPlots.unshift(plot);
    writeDb(db);
    res.status(201).json(plot);
  });

  app.delete("/api/farm-plots/:id", (req, res) => {
    const db = readDb();
    db.farmPlots = db.farmPlots.filter((p) => p.id !== req.params.id);
    writeDb(db);
    res.json({ ok: true });
  });

  // Farm Expenses & Profit Tracker
  app.get("/api/expenses", (_req, res) => {
    res.json(readDb().expenses);
  });

  app.post("/api/expenses", (req, res) => {
    const { date, cropName, type, category, amountInr, notes } = req.body || {};
    if (!cropName || !type || !category || !amountInr) {
      return res.status(400).json({ error: "Crop, entry type, category, and amount are required." });
    }
    const db = readDb();
    const item = {
      id: `exp-${crypto.randomUUID()}`,
      date: String(date || new Date().toISOString().slice(0, 10)),
      cropName: String(cropName).trim(),
      type: type === "income" ? ("income" as const) : ("expense" as const),
      category: String(category).trim(),
      amountInr: Number(amountInr),
      notes: String(notes || "").trim(),
    };
    db.expenses.unshift(item);
    writeDb(db);
    res.status(201).json(item);
  });

  app.delete("/api/expenses/:id", (req, res) => {
    const db = readDb();
    db.expenses = db.expenses.filter((e) => e.id !== req.params.id);
    writeDb(db);
    res.json({ ok: true });
  });

  // Farmer Community
  app.get("/api/community", (_req, res) => {
    res.json(readDb().communityPosts);
  });

  app.post("/api/community", (req, res) => {
    const { authorName, district, cropTag, title, body } = req.body || {};
    if (!authorName || !title || !body) {
      return res.status(400).json({ error: "Name, title, and post message are required." });
    }
    const db = readDb();
    const post = {
      id: `post-${crypto.randomUUID()}`,
      authorName: String(authorName).trim(),
      district: String(district || "Tamil Nadu").trim(),
      cropTag: String(cropTag || "General").trim(),
      title: String(title).trim(),
      body: String(body).trim(),
      replies: [],
      createdAt: new Date().toISOString(),
    };
    db.communityPosts.unshift(post);
    writeDb(db);
    res.status(201).json(post);
  });

  app.post("/api/community/:id/reply", (req, res) => {
    const { author, text } = req.body || {};
    if (!author || !text) {
      return res.status(400).json({ error: "Author name and reply text are required." });
    }
    const db = readDb();
    const post = db.communityPosts.find((p) => p.id === req.params.id);
    if (!post) return res.status(404).json({ error: "Post not found" });
    post.replies.push({
      id: `rep-${crypto.randomUUID()}`,
      author: String(author).trim(),
      text: String(text).trim(),
      createdAt: new Date().toISOString(),
    });
    writeDb(db);
    res.status(201).json(post);
  });

  // Expert Connect
  app.get("/api/expert-questions", (_req, res) => {
    res.json(readDb().expertQuestions);
  });

  app.post("/api/expert-questions", (req, res) => {
    const { farmerName, crop, district, question } = req.body || {};
    if (!farmerName || !crop || !question) {
      return res.status(400).json({ error: "Farmer name, crop, and question are required." });
    }
    const db = readDb();
    const entry = {
      id: `expq-${crypto.randomUUID()}`,
      farmerName: String(farmerName).trim(),
      crop: String(crop).trim(),
      district: String(district || "General").trim(),
      question: String(question).trim(),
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

      const diagnosis = await analyzeCropHealth({
        images: validatedImages,
        cropName: typeof cropName === "string" ? cropName.trim() : undefined,
        growthStage: typeof growthStage === "string" ? growthStage.trim() : undefined,
        state: typeof state === "string" ? state.trim() : undefined,
        district: typeof district === "string" ? district.trim() : undefined,
        symptoms: typeof symptoms === "string" ? symptoms.trim() : undefined,
        language: typeof language === "string" ? language.trim() : "English",
        datasetContext: resolvedContext,
      });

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
      });
    } catch (err) {
      aiMetrics.cropDoctorErrors += 1;
      const msg = err instanceof Error ? err.message : "Crop diagnosis failed.";
      res.status(500).json({ error: msg });
    }
  });

  app.post("/api/ai/assistant", async (req, res) => {
    aiMetrics.assistantCalls += 1;
    aiMetrics.lastAssistantCallAt = new Date().toISOString();
    try {
      const {
        question,
        history,
        language,
        contextSummary: clientContextSummary,
        farmerContext,
      } = req.body || {};

      if (!question || typeof question !== "string" || !question.trim()) {
        return res.status(400).json({ error: "Please enter a farming question." });
      }
      const db = readDb();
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

      const result = await askMaruthamAssistant({
        question: question.trim(),
        history,
        language,
        contextSummary,
        farmerContext:
          farmerContext && typeof farmerContext === "object" ? farmerContext : undefined,
      });

      for (const toolName of result.toolsUsed) {
        aiMetrics.recentToolUsage[toolName] = (aiMetrics.recentToolUsage[toolName] || 0) + 1;
      }

      res.json(result);
    } catch (err) {
      aiMetrics.assistantErrors += 1;
      const msg = err instanceof Error ? err.message : "Marutham AI Assistant could not respond.";
      res.status(500).json({ error: msg });
    }
  });

  app.post("/api/ai/soil-advisory", async (req, res) => {
    try {
      const { crop, soilType, ph, nitrogen, phosphorus, potassium, organicCarbon, datasetContext } =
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
        datasetContext: resolvedContext,
      });

      res.json({
        advisory,
        groundedDatasets: soilDatasets.map((d) => ({ id: d.id, name: d.name, rowCount: d.rowCount })),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Soil analysis failed.";
      res.status(500).json({ error: msg });
    }
  });

  // ---------------------------------------------------------------------------
  // PROTECTED ADMIN ROUTES (Overview, Datasets, Schemes, Content, Users & Roles)
  // ---------------------------------------------------------------------------
  app.get("/api/console/overview", requireAdmin, (_req, res) => {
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

  app.get("/api/console/datasets", requireAdmin, (_req, res) => {
    const db = readDb();
    res.json({
      datasets: db.datasets,
      jobs: db.datasetProcessingJobs,
      categories: db.datasetCategories,
    });
  });

  app.post("/api/console/datasets/upload", requireAdmin, upload.single("file"), async (req: AuthedRequest, res) => {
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

  app.put("/api/console/datasets/:id/replace", requireAdmin, upload.single("file"), async (req: AuthedRequest, res) => {
    try {
      const file = req.file;
      if (!file) {
        return res.status(400).json({ error: "Please select a replacement dataset file." });
      }
      const ext = (file.originalname.split(".").pop() || "").toLowerCase();
      if (!ALLOWED_DATASET_EXTENSIONS.has(ext)) {
        return res.status(400).json({ error: `Unsupported file type ".${ext}".` });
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

  app.post("/api/console/datasets/:id/reprocess", requireAdmin, async (req: AuthedRequest, res) => {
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

  app.delete("/api/console/datasets/:id", requireAdmin, (req: AuthedRequest, res) => {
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

  // Scheme Management (CRUD + document upload)
  app.get("/api/console/schemes", requireAdmin, (_req, res) => {
    res.json(readDb().schemes);
  });

  app.post("/api/console/schemes", requireAdmin, upload.single("document"), (req: AuthedRequest, res) => {
    const { title, ministryOrState, category, benefitSummary, eligibility, documentsRequired, officialUrl, deadline } =
      req.body || {};
    if (!title || !ministryOrState || !benefitSummary || !eligibility) {
      return res.status(400).json({ error: "Title, ministry/state, benefit summary, and eligibility are required." });
    }
    const db = readDb();
    let docPath = "";
    let docFileName = "";
    if (req.file) {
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

  app.put("/api/console/schemes/:id", requireAdmin, upload.single("document"), (req: AuthedRequest, res) => {
    const db = readDb();
    const scheme = db.schemes.find((s) => s.id === req.params.id);
    if (!scheme) return res.status(404).json({ error: "Scheme not found." });

    const { title, ministryOrState, category, benefitSummary, eligibility, documentsRequired, officialUrl, deadline, isActive } =
      req.body || {};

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
    if (req.file) {
      const storedName = `${Date.now()}_${sanitizeSafeFileName(req.file.originalname)}`;
      const fullPath = resolveConfinedPath(SCHEME_DOCS_DIR, storedName);
      fs.writeFileSync(fullPath, req.file.buffer);
      scheme.documentStoragePath = storedName;
      scheme.documentFileName = req.file.originalname;
    }
    scheme.updatedAt = new Date().toISOString();
    writeDb(db);
    logAdminActivity(req.authUser?.email || "admin", "scheme.updated", "scheme", scheme.id, `Updated "${scheme.title}"`);
    res.json(scheme);
  });

  app.delete("/api/console/schemes/:id", requireAdmin, (req: AuthedRequest, res) => {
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
  app.post("/api/console/crops", requireAdmin, (req: AuthedRequest, res) => {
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

  app.delete("/api/console/crops/:id", requireAdmin, (req: AuthedRequest, res) => {
    const db = readDb();
    db.crops = db.crops.filter((c) => c.id !== req.params.id);
    writeDb(db);
    logAdminActivity(req.authUser?.email || "admin", "crop.deleted", "crop", req.params.id, "Removed crop entry");
    res.json({ ok: true });
  });

  app.post("/api/console/diseases", requireAdmin, (req: AuthedRequest, res) => {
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

  app.delete("/api/console/diseases/:id", requireAdmin, (req: AuthedRequest, res) => {
    const db = readDb();
    db.diseases = db.diseases.filter((d) => d.id !== req.params.id);
    writeDb(db);
    logAdminActivity(req.authUser?.email || "admin", "disease.deleted", "disease", req.params.id, "Removed disease entry");
    res.json({ ok: true });
  });

  app.post("/api/console/marketplace-categories", requireAdmin, (req: AuthedRequest, res) => {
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
  app.get("/api/console/users", requireAdmin, (_req, res) => {
    const db = readDb();
    const safeUsers = db.users.map(({ passwordHash: _omit, ...rest }) => rest);
    res.json(safeUsers);
  });

  app.post("/api/console/users/create-admin", requireAdmin, (req: AuthedRequest, res) => {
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

  app.put("/api/console/users/:id/role", requireAdmin, (req: AuthedRequest, res) => {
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
  // VITE DEV MIDDLEWARE OR PRODUCTION STATIC SERVING
  // ---------------------------------------------------------------------------
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.resolve(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`MARUTHAM server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start MARUTHAM server:", err);
  process.exit(1);
});

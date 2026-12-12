import crypto from "crypto";
import fs from "fs";
import path from "path";
import { queryMarketplaceCatalog } from "./marketplaceService.ts";

const INTELLIGENCE_FILE = path.resolve(process.cwd(), "uploads", "intelligence-state.json");

export interface PestOutbreakReportRecord {
  id: string;
  reporterUid: string;
  cropName: string;
  diseaseOrPestName: string;
  severity: "Low" | "Moderate" | "High" | "Critical";
  confidenceScore: number | null;
  state: string;
  district: string;
  gridLat: number;
  gridLon: number;
  moderationStatus: "active" | "verified" | "dismissed";
  advisoryNote: string;
  observedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface AnonymizedOutbreakCluster {
  clusterKey: string;
  cropName: string;
  diseaseOrPestName: string;
  maxSeverity: "Low" | "Moderate" | "High" | "Critical";
  reportCount: number;
  approxLat: number;
  approxLon: number;
  distanceKm: number;
  state: string;
  district: string;
  latestObservedAt: string;
  moderationStatus: "active" | "verified";
}

export interface FarmFieldPolygonRecord {
  id: string;
  ownerUid: string;
  fieldName: string;
  cropName: string;
  sowingDate: string;
  soilType: string;
  areaAcres: number;
  centroidLat: number;
  centroidLon: number;
  coordinates: Array<[number, number]>; // [lat, lon] ring
  createdAt: string;
  updatedAt: string;
}

export interface SoilTestRecord {
  id: string;
  ownerUid: string;
  cropName: string;
  soilType: string;
  nitrogenKgHa: number | null;
  phosphorusKgHa: number | null;
  potassiumKgHa: number | null;
  ph: number | null;
  organicCarbonPct: number | null;
  ecDsM: number | null;
  sulphurPpm: number | null;
  zincPpm: number | null;
  boronPpm: number | null;
  testDate: string | null;
  labName: string | null;
  extractionSource: "manual" | "ocr_verified";
  advisorySummary: string;
  createdAt: string;
}

export interface OndcEnquiryRecord {
  id: string;
  ownerUid: string;
  farmerName: string;
  productId: string;
  productName: string;
  sellerName: string;
  quantity: number;
  deliveryPinCode: string;
  notes: string;
  status: "logged_pending_ondc_onboarding";
  createdAt: string;
}

interface IntelligenceDbState {
  outbreaks: PestOutbreakReportRecord[];
  farmFields: FarmFieldPolygonRecord[];
  soilTests: SoilTestRecord[];
  ondcEnquiries: OndcEnquiryRecord[];
}

function ensureIntelligenceFile(): IntelligenceDbState {
  const dir = path.dirname(INTELLIGENCE_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(INTELLIGENCE_FILE)) {
    const initial: IntelligenceDbState = {
      outbreaks: [],
      farmFields: [],
      soilTests: [],
      ondcEnquiries: [],
    };
    fs.writeFileSync(INTELLIGENCE_FILE, JSON.stringify(initial, null, 2), "utf-8");
    return initial;
  }
  try {
    const raw = fs.readFileSync(INTELLIGENCE_FILE, "utf-8");
    const parsed = JSON.parse(raw) as Partial<IntelligenceDbState>;
    return {
      outbreaks: Array.isArray(parsed.outbreaks) ? parsed.outbreaks : [],
      farmFields: Array.isArray(parsed.farmFields) ? parsed.farmFields : [],
      soilTests: Array.isArray(parsed.soilTests) ? parsed.soilTests : [],
      ondcEnquiries: Array.isArray(parsed.ondcEnquiries) ? parsed.ondcEnquiries : [],
    };
  } catch {
    return { outbreaks: [], farmFields: [], soilTests: [], ondcEnquiries: [] };
  }
}

function writeIntelligenceState(state: IntelligenceDbState) {
  const dir = path.dirname(INTELLIGENCE_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(INTELLIGENCE_FILE, JSON.stringify(state, null, 2), "utf-8");
}

// Privacy snap to ~1.5 km grid (0.015 deg) so individual farm GPS is never exposed to peers
export function snapCoordinateToPrivacyGrid(lat: number, lon: number): { gridLat: number; gridLon: number } {
  const step = 0.015;
  return {
    gridLat: Number((Math.round(lat / step) * step).toFixed(4)),
    gridLon: Number((Math.round(lon / step) * step).toFixed(4)),
  };
}

export function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Number((2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(1));
}

const SEVERITY_RANK: Record<PestOutbreakReportRecord["severity"], number> = {
  Low: 1,
  Moderate: 2,
  High: 3,
  Critical: 4,
};

export function reportOutbreakObservation(input: {
  reporterUid: string;
  cropName: string;
  diseaseOrPestName: string;
  severity: string;
  confidenceScore: number | null;
  state: string;
  district: string;
  lat: number;
  lon: number;
}): PestOutbreakReportRecord {
  const state = ensureIntelligenceFile();
  const snapped = snapCoordinateToPrivacyGrid(input.lat, input.lon);
  const normalizedSev: PestOutbreakReportRecord["severity"] =
    input.severity === "Critical" || input.severity === "High" || input.severity === "Low"
      ? input.severity
      : "Moderate";
  const now = new Date().toISOString();
  const record: PestOutbreakReportRecord = {
    id: `out-${crypto.randomUUID().slice(0, 10)}`,
    reporterUid: input.reporterUid,
    cropName: input.cropName.trim().slice(0, 100) || "Crop",
    diseaseOrPestName: input.diseaseOrPestName.trim().slice(0, 140) || "Reported Stress",
    severity: normalizedSev,
    confidenceScore: input.confidenceScore,
    state: input.state.trim().slice(0, 80),
    district: input.district.trim().slice(0, 80),
    gridLat: snapped.gridLat,
    gridLon: snapped.gridLon,
    moderationStatus: "active",
    advisoryNote: "",
    observedAt: now,
    createdAt: now,
    updatedAt: now,
  };
  state.outbreaks.unshift(record);
  writeIntelligenceState(state);
  return record;
}

export function getNearbyOutbreakClusters(input: {
  lat: number;
  lon: number;
  radiusKm?: number;
  daysBack?: number;
  crop?: string;
}): AnonymizedOutbreakCluster[] {
  const state = ensureIntelligenceFile();
  const radiusKm = Math.min(25, Math.max(1, input.radiusKm || 10));
  const daysBack = Math.min(90, Math.max(1, input.daysBack || 30));
  const cutoffMs = Date.now() - daysBack * 24 * 60 * 60 * 1000;
  const cropFilter = (input.crop || "").trim().toLowerCase();

  const buckets = new Map<string, AnonymizedOutbreakCluster>();

  for (const row of state.outbreaks) {
    if (row.moderationStatus === "dismissed") continue;
    const obsMs = new Date(row.observedAt).getTime();
    if (Number.isFinite(obsMs) && obsMs < cutoffMs) continue;
    if (cropFilter && !row.cropName.toLowerCase().includes(cropFilter)) continue;

    const dist = haversineDistanceKm(input.lat, input.lon, row.gridLat, row.gridLon);
    if (dist > radiusKm) continue;

    const key = `${row.gridLat}:${row.gridLon}:${row.cropName.toLowerCase()}:${row.diseaseOrPestName.toLowerCase()}`;
    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, {
        clusterKey: crypto.createHash("md5").update(key).digest("hex").slice(0, 12),
        cropName: row.cropName,
        diseaseOrPestName: row.diseaseOrPestName,
        maxSeverity: row.severity,
        reportCount: 1,
        approxLat: row.gridLat,
        approxLon: row.gridLon,
        distanceKm: dist,
        state: row.state,
        district: row.district,
        latestObservedAt: row.observedAt,
        moderationStatus: row.moderationStatus === "verified" ? "verified" : "active",
      });
    } else {
      existing.reportCount += 1;
      if (SEVERITY_RANK[row.severity] > SEVERITY_RANK[existing.maxSeverity]) {
        existing.maxSeverity = row.severity;
      }
      if (row.observedAt > existing.latestObservedAt) {
        existing.latestObservedAt = row.observedAt;
      }
      if (row.moderationStatus === "verified") {
        existing.moderationStatus = "verified";
      }
    }
  }

  return Array.from(buckets.values()).sort((a, b) =>
    b.latestObservedAt.localeCompare(a.latestObservedAt)
  );
}

export function listAllOutbreaksForAdmin(): PestOutbreakReportRecord[] {
  return ensureIntelligenceFile().outbreaks;
}

export function moderateOutbreakReport(
  id: string,
  moderationStatus: "active" | "verified" | "dismissed",
  advisoryNote?: string
): PestOutbreakReportRecord | null {
  const state = ensureIntelligenceFile();
  const idx = state.outbreaks.findIndex((o) => o.id === id);
  if (idx < 0) return null;
  state.outbreaks[idx] = {
    ...state.outbreaks[idx],
    moderationStatus,
    advisoryNote: typeof advisoryNote === "string" ? advisoryNote.trim().slice(0, 400) : state.outbreaks[idx].advisoryNote,
    updatedAt: new Date().toISOString(),
  };
  writeIntelligenceState(state);
  return state.outbreaks[idx];
}

export interface LiveWeatherTelemetrySummary {
  lat: number;
  lon: number;
  temperatureC: number | null;
  humidityPct: number | null;
  windKmh: number | null;
  rain24hMm: number | null;
  forecastMaxTempC: number | null;
  forecastMinTempC: number | null;
  forecast7DayRainMm: number | null;
  spraySuitability: string;
  extremeWeatherFlags: string[];
  fetchedAt: string;
  source: string;
}

export async function fetchWeatherForCoords(lat: number, lon: number): Promise<LiveWeatherTelemetrySummary | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(
      lat
    )}&longitude=${encodeURIComponent(
      lon
    )}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,precipitation&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max&timezone=auto&forecast_days=7`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      current?: {
        temperature_2m?: number;
        relative_humidity_2m?: number;
        wind_speed_10m?: number;
        precipitation?: number;
      };
      daily?: {
        temperature_2m_max?: number[];
        temperature_2m_min?: number[];
        precipitation_sum?: number[];
        wind_speed_10m_max?: number[];
      };
    };

    const tempC = typeof data.current?.temperature_2m === "number" ? data.current.temperature_2m : null;
    const humidity = typeof data.current?.relative_humidity_2m === "number" ? data.current.relative_humidity_2m : null;
    const wind = typeof data.current?.wind_speed_10m === "number" ? data.current.wind_speed_10m : null;
    const rainToday = typeof data.daily?.precipitation_sum?.[0] === "number" ? data.daily.precipitation_sum[0] : null;
    const maxTemps = Array.isArray(data.daily?.temperature_2m_max) ? data.daily.temperature_2m_max : [];
    const minTemps = Array.isArray(data.daily?.temperature_2m_min) ? data.daily.temperature_2m_min : [];
    const rains = Array.isArray(data.daily?.precipitation_sum) ? data.daily.precipitation_sum : [];
    const maxWinds = Array.isArray(data.daily?.wind_speed_10m_max) ? data.daily.wind_speed_10m_max : [];

    const forecast7Rain = rains.reduce((s, v) => s + (Number.isFinite(v) ? v : 0), 0);
    const max7Temp = maxTemps.length ? Math.max(...maxTemps) : null;
    const min7Temp = minTemps.length ? Math.min(...minTemps) : null;
    const peakWind = maxWinds.length ? Math.max(...maxWinds) : 0;

    const flags: string[] = [];
    if (rains.some((r) => r >= 50)) flags.push("Heavy rainfall forecast (>=50 mm/day)");
    if (max7Temp !== null && max7Temp >= 40) flags.push("Heat stress alert (>=40°C forecast)");
    if (min7Temp !== null && min7Temp <= 4) flags.push("Frost risk watch (<=4°C forecast)");
    if (peakWind >= 40) flags.push("High wind alert (>=40 km/h gusts)");

    let spraySuitability = "Moderate spray conditions";
    if ((wind ?? 0) > 18 || (rainToday ?? 0) > 5) {
      spraySuitability = "Avoid foliar spraying today (high wind or rainfall risk)";
    } else if ((humidity ?? 0) >= 85 && (tempC ?? 25) >= 20 && (tempC ?? 25) <= 32) {
      spraySuitability = "High humidity window — elevated fungal disease pressure; inspect crops closely";
    } else {
      spraySuitability = "Favorable early-morning/late-afternoon spray window";
    }

    return {
      lat,
      lon,
      temperatureC: tempC,
      humidityPct: humidity,
      windKmh: wind,
      rain24hMm: rainToday,
      forecastMaxTempC: max7Temp,
      forecastMinTempC: min7Temp,
      forecast7DayRainMm: Number(forecast7Rain.toFixed(1)),
      spraySuitability,
      extremeWeatherFlags: flags,
      fetchedAt: new Date().toISOString(),
      source: "Open-Meteo Forecast API",
    };
  } catch {
    return null;
  }
}

export function computePolygonAreaAcres(coordinates: Array<[number, number]>): number {
  if (coordinates.length < 3) return 0;
  // Shoelace approximation projected near centroid
  const avgLat = coordinates.reduce((s, p) => s + p[0], 0) / coordinates.length;
  const metersPerDegLat = 111132.92;
  const metersPerDegLon = 111412.84 * Math.cos((avgLat * Math.PI) / 180);
  let areaSqM = 0;
  for (let i = 0; i < coordinates.length; i += 1) {
    const [lat1, lon1] = coordinates[i];
    const [lat2, lon2] = coordinates[(i + 1) % coordinates.length];
    const x1 = lon1 * metersPerDegLon;
    const y1 = lat1 * metersPerDegLat;
    const x2 = lon2 * metersPerDegLon;
    const y2 = lat2 * metersPerDegLat;
    areaSqM += x1 * y2 - x2 * y1;
  }
  const acres = Math.abs(areaSqM) / 2 / 4046.8564224;
  return Number(acres.toFixed(2));
}

export function listFarmFieldsForUser(ownerUid: string): FarmFieldPolygonRecord[] {
  return ensureIntelligenceFile().farmFields.filter((f) => f.ownerUid === ownerUid);
}

export function saveFarmFieldForUser(input: {
  ownerUid: string;
  fieldName: string;
  cropName: string;
  sowingDate?: string;
  soilType?: string;
  coordinates: Array<[number, number]>;
}): FarmFieldPolygonRecord {
  const state = ensureIntelligenceFile();
  const validCoords = input.coordinates.filter(
    (pair) =>
      Array.isArray(pair) &&
      pair.length === 2 &&
      Number.isFinite(pair[0]) &&
      Number.isFinite(pair[1]) &&
      pair[0] >= -90 &&
      pair[0] <= 90 &&
      pair[1] >= -180 &&
      pair[1] <= 180
  );
  if (validCoords.length < 3) {
    throw new Error("A farm boundary polygon requires at least 3 valid coordinate vertices.");
  }
  const centroidLat = Number(
    (validCoords.reduce((s, p) => s + p[0], 0) / validCoords.length).toFixed(5)
  );
  const centroidLon = Number(
    (validCoords.reduce((s, p) => s + p[1], 0) / validCoords.length).toFixed(5)
  );
  const now = new Date().toISOString();
  const record: FarmFieldPolygonRecord = {
    id: `fld-${crypto.randomUUID().slice(0, 10)}`,
    ownerUid: input.ownerUid,
    fieldName: input.fieldName.trim().slice(0, 120) || "Farm Plot",
    cropName: input.cropName.trim().slice(0, 100) || "Mixed Crop",
    sowingDate: input.sowingDate?.trim() || "",
    soilType: input.soilType?.trim() || "",
    areaAcres: computePolygonAreaAcres(validCoords),
    centroidLat,
    centroidLon,
    coordinates: validCoords,
    createdAt: now,
    updatedAt: now,
  };
  state.farmFields.unshift(record);
  writeIntelligenceState(state);
  return record;
}

export function deleteFarmFieldForUser(ownerUid: string, fieldId: string): boolean {
  const state = ensureIntelligenceFile();
  const prevLen = state.farmFields.length;
  state.farmFields = state.farmFields.filter(
    (f) => !(f.id === fieldId && f.ownerUid === ownerUid)
  );
  if (state.farmFields.length === prevLen) return false;
  writeIntelligenceState(state);
  return true;
}

export function getSatelliteNdviStatusForField(fieldId?: string) {
  const sentinelConfigured = Boolean(
    process.env.SENTINEL_HUB_CLIENT_ID?.trim() && process.env.SENTINEL_HUB_CLIENT_SECRET?.trim()
  );
  const agroConfigured = Boolean(process.env.AGROMONITORING_API_KEY?.trim());
  const configured = sentinelConfigured || agroConfigured;

  return {
    fieldId: fieldId || null,
    configured,
    provider: sentinelConfigured
      ? "Sentinel Hub Sentinel-2 L2A"
      : agroConfigured
      ? "AgroMonitoring Optical NDVI"
      : "Sentinel-2 / AgroMonitoring (Unconfigured)",
    status: configured ? "ready" : "not_configured",
    requiredEnvVars: ["SENTINEL_HUB_CLIENT_ID", "SENTINEL_HUB_CLIENT_SECRET", "AGROMONITORING_API_KEY"],
    resolutionMeters: 10,
    cloudCoverPct: null as number | null,
    acquisitionDate: null as string | null,
    meanNdvi: null as number | null,
    stressBands: [
      { label: "Healthy Vegetation", range: "NDVI 0.60 – 0.90", color: "#16A34A" },
      { label: "Moderate Stress", range: "NDVI 0.30 – 0.59", color: "#D97706" },
      { label: "Severe Stress / Bare Soil", range: "NDVI < 0.30", color: "#DC2626" },
    ],
    message: configured
      ? "Satellite optical provider credentials detected. Select a saved field polygon to query latest Sentinel-2 pass."
      : "Live Sentinel-2 optical NDVI tiles require server-side Sentinel Hub or AgroMonitoring API credentials. Your drawn field boundaries and area calculations are saved safely.",
    disclaimer: "NDVI is an indicator of vegetation canopy vigor/stress, not a confirmed disease diagnosis.",
  };
}

export function listSoilTestsForUser(ownerUid: string): SoilTestRecord[] {
  return ensureIntelligenceFile().soilTests.filter((t) => t.ownerUid === ownerUid);
}

export function saveSoilTestForUser(input: Omit<SoilTestRecord, "id" | "createdAt">): SoilTestRecord {
  const state = ensureIntelligenceFile();
  const record: SoilTestRecord = {
    ...input,
    id: `soil-${crypto.randomUUID().slice(0, 10)}`,
    createdAt: new Date().toISOString(),
  };
  state.soilTests.unshift(record);
  writeIntelligenceState(state);
  return record;
}

export function getOndcStatus() {
  const configured = Boolean(
    process.env.ONDC_BAP_ID?.trim() &&
      process.env.ONDC_SUBSCRIBER_URL?.trim() &&
      process.env.ONDC_SIGNING_PRIVATE_KEY?.trim()
  );
  return {
    configured,
    network: "ONDC Agriculture & Inputs Network",
    environment: process.env.ONDC_ENVIRONMENT || (configured ? "preprod" : "not_configured"),
    bapId: configured ? process.env.ONDC_BAP_ID?.trim() : null,
    requiredEnvVars: ["ONDC_BAP_ID", "ONDC_SUBSCRIBER_URL", "ONDC_SIGNING_PRIVATE_KEY"],
    message: configured
      ? "ONDC Buyer App participant configuration present."
      : "ONDC live network transactions require registered ONDC BAP participant keys and Beckn gateway onboarding. Verified Agri Catalog price discovery and enquiry tracking remain available.",
  };
}

export function searchOndcBridgeCatalog(q: string, category?: string) {
  const status = getOndcStatus();
  const catalog = queryMarketplaceCatalog(
    {
      q: q || undefined,
      category: category || undefined,
      limit: 24,
    },
    "local_store"
  );
  return {
    ondcStatus: status,
    results: catalog.products.map((p) => ({
      id: p.id,
      name: p.name,
      brand: p.brand,
      categoryName: p.categoryName,
      sellerName: p.sellerName,
      verificationStatus: p.sellerVerificationStatus,
      currentPriceInr: p.currentPriceInr,
      priceStatus: p.priceStatus,
      purchaseUrl: p.purchaseUrl,
      imageUrl: p.images?.[0] || "",
      fulfillmentSource: status.configured ? "ONDC Gateway + Verified Retailer" : "Verified Retailer Catalog",
    })),
  };
}

export function recordOndcEnquiry(input: {
  ownerUid: string;
  farmerName: string;
  productId: string;
  productName: string;
  sellerName: string;
  quantity: number;
  deliveryPinCode: string;
  notes?: string;
}): OndcEnquiryRecord {
  const state = ensureIntelligenceFile();
  const rec: OndcEnquiryRecord = {
    id: `ondc-enq-${crypto.randomUUID().slice(0, 8)}`,
    ownerUid: input.ownerUid,
    farmerName: input.farmerName,
    productId: input.productId,
    productName: input.productName,
    sellerName: input.sellerName,
    quantity: Math.max(1, Number(input.quantity) || 1),
    deliveryPinCode: input.deliveryPinCode.trim().slice(0, 10),
    notes: (input.notes || "").trim().slice(0, 300),
    status: "logged_pending_ondc_onboarding",
    createdAt: new Date().toISOString(),
  };
  state.ondcEnquiries.unshift(rec);
  writeIntelligenceState(state);
  return rec;
}

export function listOndcEnquiriesForUser(ownerUid: string): OndcEnquiryRecord[] {
  return ensureIntelligenceFile().ondcEnquiries.filter((e) => e.ownerUid === ownerUid);
}

export async function getAdminIntegrationsStatusMatrix() {
  const now = new Date().toISOString();
  const geminiKey = Boolean(process.env.GEMINI_API_KEY?.trim());
  const supabaseConfigured = Boolean(
    (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL) &&
      (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY)
  );
  const agmarknetKey = Boolean(process.env.AGMARKNET_API_KEY?.trim() || process.env.ENAM_API_KEY?.trim());
  const satelliteConfigured = Boolean(
    (process.env.SENTINEL_HUB_CLIENT_ID?.trim() && process.env.SENTINEL_HUB_CLIENT_SECRET?.trim()) ||
      process.env.AGROMONITORING_API_KEY?.trim()
  );
  const ondcConfigured = getOndcStatus().configured;
  const bhashiniConfigured = Boolean(process.env.BHASHINI_API_KEY?.trim());

  let openMeteoLive = false;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const probe = await fetch(
      "https://api.open-meteo.com/v1/forecast?latitude=12.97&longitude=77.59&current=temperature_2m",
      { signal: controller.signal }
    );
    clearTimeout(timer);
    openMeteoLive = probe.ok;
  } catch {
    openMeteoLive = false;
  }

  return [
    {
      id: "gemini",
      name: "Google Gemini Multimodal AI",
      category: "AI Inference & Vision OCR",
      status: geminiKey ? "Connected" : "Not configured",
      configured: geminiKey,
      envVars: ["GEMINI_API_KEY"],
      details: geminiKey
        ? "Server-side Gemini SDK active for Assistant, Geo-Aware Crop Doctor, and Soil Health Card OCR."
        : "Set GEMINI_API_KEY in server secrets.",
      checkedAt: now,
    },
    {
      id: "supabase",
      name: "Supabase PostgreSQL & PostGIS",
      category: "Database & Spatial Queries",
      status: supabaseConfigured ? "Connected" : "Not configured",
      configured: supabaseConfigured,
      envVars: ["VITE_SUPABASE_URL", "VITE_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"],
      details: supabaseConfigured
        ? "Supabase project credentials detected."
        : "Set Supabase URL and keys to enable cloud PostgreSQL + PostGIS migrations.",
      checkedAt: now,
    },
    {
      id: "open_meteo",
      name: "Open-Meteo Weather & Forecast API",
      category: "Weather & Field Risk Alerts",
      status: openMeteoLive ? "Connected" : "Degraded",
      configured: true,
      envVars: [],
      details: openMeteoLive
        ? "Live weather probe succeeded (no API key required)."
        : "Open-Meteo probe timed out or unreachable from current host.",
      checkedAt: now,
    },
    {
      id: "satellite",
      name: "Sentinel-2 / AgroMonitoring NDVI",
      category: "Satellite Farm Twin",
      status: satelliteConfigured ? "Connected" : "Not configured",
      configured: satelliteConfigured,
      envVars: ["SENTINEL_HUB_CLIENT_ID", "SENTINEL_HUB_CLIENT_SECRET", "AGROMONITORING_API_KEY"],
      details: satelliteConfigured
        ? "Satellite optical provider credentials configured."
        : "Requires Sentinel Hub OAuth or AgroMonitoring API key for live optical NDVI tiles.",
      checkedAt: now,
    },
    {
      id: "ondc",
      name: "ONDC Agriculture Buyer Network",
      category: "Digital Commerce",
      status: ondcConfigured ? "Connected" : "Not configured",
      configured: ondcConfigured,
      envVars: ["ONDC_BAP_ID", "ONDC_SUBSCRIBER_URL", "ONDC_SIGNING_PRIVATE_KEY"],
      details: ondcConfigured
        ? "ONDC BAP subscriber keys present."
        : "Awaiting ONDC subscriber onboarding & Beckn signing keys; local verified catalog search active.",
      checkedAt: now,
    },
    {
      id: "enam",
      name: "e-NAM / AGMARKNET Mandi API",
      category: "Market Intelligence",
      status: agmarknetKey ? "Connected" : "Not configured",
      configured: agmarknetKey,
      envVars: ["AGMARKNET_API_KEY", "ENAM_API_KEY"],
      details: agmarknetKey
        ? "Live government mandi API key configured."
        : "Using Firebase admin-synced + curated benchmark rates until AGMARKNET_API_KEY / ENAM_API_KEY is added.",
      checkedAt: now,
    },
    {
      id: "bhashini",
      name: "Bhashini / Server Regional Speech API",
      category: "Multilingual Voice",
      status: bhashiniConfigured ? "Connected" : "Browser Speech Fallback",
      configured: bhashiniConfigured,
      envVars: ["BHASHINI_API_KEY"],
      details: bhashiniConfigured
        ? "Bhashini server speech gateway key configured."
        : "Using Web Speech API (STT/TTS) in supported browsers with text-input fallback.",
      checkedAt: now,
    },
    {
      id: "firebase",
      name: "Firebase Auth, Firestore & Storage",
      category: "Realtime & Authentication",
      status: "Connected",
      configured: true,
      envVars: ["firebase-applet-config.json"],
      details: "Firebase Auth, Firestore security rules, and Storage buckets active.",
      checkedAt: now,
    },
  ];
}

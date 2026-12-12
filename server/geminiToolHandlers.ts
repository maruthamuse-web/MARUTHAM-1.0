import { Type, type FunctionDeclaration } from "@google/genai";
import {
  CURATED_CROP_CATALOG,
  CURATED_VERIFIED_DISEASES,
  CURATED_VERIFIED_SCHEMES,
  REGIONAL_MANDI_RATES,
} from "../src/data/curatedAgriCatalog.ts";
import {
  ADDITIONAL_CALENDAR_CROPS,
  CROP_CALENDAR_TEMPLATES,
} from "../src/data/cropCalendarCatalog.ts";
import { findDistrictGeo } from "../src/data/indiaLocations.ts";
import { evaluateSchemeEligibility } from "../src/services/schemeEligibilityEngine.ts";
import type { FarmerScheme, MandiPriceEntry } from "../src/types/marutham.ts";
import { readDb } from "./store.ts";

export interface AssistantFarmerContext {
  uid?: string;
  fullName?: string;
  state?: string;
  district?: string;
  taluk?: string;
  village?: string;
  agroClimaticZone?: string;
  farmSizeAcres?: number;
  soilType?: string;
  irrigationAvailability?: string;
  farmerCategory?: string;
  incomeBracket?: string;
  landOwnershipType?: string;
  rationCardCategory?: string;
  mainCrops?: string[];
  hasLivestock?: boolean;
  activePlots?: Array<{
    cropName: string;
    growthStage?: string;
    areaAcres?: number;
    plantingDate?: string;
    soilType?: string;
    irrigationType?: string;
  }>;
  expenses?: Array<{
    date: string;
    cropName: string;
    type: "expense" | "income";
    category: string;
    amountInr: number;
    notes?: string;
  }>;
  liveSchemes?: Array<{
    id: string;
    title: string;
    ministryOrState: string;
    level?: "Central" | "State" | "District";
    stateApplicability?: string;
    category: string;
    benefitSummary: string;
    eligibility: string;
    officialUrl: string;
    deadline: string;
    helpline?: string;
    isActive: boolean;
  }>;
  liveMandiRates?: Array<Partial<MandiPriceEntry>>;
}

export interface SuggestedModuleLink {
  label: string;
  path: string;
  reason?: string;
}

export interface PendingReminderAction {
  title: string;
  cropName: string;
  reminderType:
    | "irrigation"
    | "fertilizer"
    | "crop_inspection"
    | "pest_monitoring"
    | "weed_management"
    | "harvesting"
    | "scheme_deadline"
    | "weather_alert";
  dueDate: string;
  priority: "Critical" | "High" | "Medium" | "Low";
  message: string;
}

export interface ToolExecutionContext {
  farmerContext?: AssistantFarmerContext;
  citations: Set<string>;
  suggestedLinks: Map<string, SuggestedModuleLink>;
  toolsUsed: string[];
  pendingReminderAction: PendingReminderAction | null;
}

export const MARUTHAM_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "search_verified_schemes",
    description:
      "Search verified Indian Central and State government agriculture, irrigation, subsidy, credit, and livestock schemes.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: "Keyword such as drip irrigation, KCC, solar pump, paddy, organic, FPO" },
        state: { type: Type.STRING, description: "Indian State or UT name, optional" },
        category: { type: Type.STRING, description: "Optional scheme category" },
        limit: { type: Type.INTEGER, description: "Max items to return (default 8)" },
      },
    },
  },
  {
    name: "check_scheme_eligibility",
    description:
      "Evaluate the authenticated farmer's eligibility for verified government schemes based on state, district, landholding, crops, irrigation, and income.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        state: { type: Type.STRING },
        district: { type: Type.STRING },
        landAcres: { type: Type.NUMBER },
        crops: { type: Type.ARRAY, items: { type: Type.STRING } },
        irrigationAvailability: { type: Type.STRING },
        query: { type: Type.STRING, description: "Optional keyword filter across eligible schemes" },
      },
    },
  },
  {
    name: "get_weather",
    description:
      "Fetch live weather forecast (temperature, humidity, wind speed, rainfall probability, and 3-day outlook) for an Indian district or state via Open-Meteo.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        state: { type: Type.STRING },
        district: { type: Type.STRING },
      },
    },
  },
  {
    name: "get_mandi_prices",
    description:
      "Look up APMC / regulated mandi market prices (min, modal, max rates per quintal) by commodity, state, or district.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        commodity: { type: Type.STRING },
        state: { type: Type.STRING },
        district: { type: Type.STRING },
      },
    },
  },
  {
    name: "search_crop_knowledge",
    description:
      "Search MARUTHAM crop cultivation guides: soil, water requirement, sowing/harvest windows, growing duration, and fertilizer recommendations.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        cropName: { type: Type.STRING },
        season: { type: Type.STRING },
      },
    },
  },
  {
    name: "search_knowledge_library",
    description:
      "Search verified crop disease and agricultural insect pest knowledge (PlantVillage foliar diseases, IP102 insect pests, ICAR/KVK advisories).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: "Disease, pest, crop, or symptom keyword" },
        pathogenType: { type: Type.STRING, description: "Fungal, Bacterial, Viral, Nutrient, or Pest" },
      },
    },
  },
  {
    name: "get_crop_calendar",
    description:
      "Get stage-by-stage crop calendar milestones and check farmer's active crop plots and growth stages.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        cropName: { type: Type.STRING },
        state: { type: Type.STRING },
      },
    },
  },
  {
    name: "get_farm_profile",
    description:
      "Retrieve the signed-in farmer's stored profile: state, district, farmland size, soil type, irrigation, active plots, and livestock status.",
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: "get_soil_information",
    description:
      "Get soil characteristics, district dominant soil types, agro-climatic zone, and typical annual rainfall.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        state: { type: Type.STRING },
        district: { type: Type.STRING },
      },
    },
  },
  {
    name: "calculate_fertiliser",
    description:
      "Calculate practical Urea, DAP, and MOP fertilizer quantities per acre or given area in acres based on ICAR crop nutrient norms.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        cropName: { type: Type.STRING, description: "Crop name e.g., Paddy, Wheat, Maize, Tomato, Cotton" },
        areaAcres: { type: Type.NUMBER, description: "Cultivated area in acres (defaults to farmer area or 1)" },
        soilNitrogenStatus: { type: Type.STRING, description: "Low, Medium, or High (optional)" },
      },
      required: ["cropName"],
    },
  },
  {
    name: "get_farm_expenses",
    description:
      "Summarize the signed-in farmer's recorded farm expenses from their personal expense ledger.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        cropName: { type: Type.STRING, description: "Optional crop filter" },
      },
    },
  },
  {
    name: "get_farm_income",
    description:
      "Summarize the signed-in farmer's recorded harvest income and net cash flow from their personal ledger.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        cropName: { type: Type.STRING, description: "Optional crop filter" },
      },
    },
  },
  {
    name: "search_agricultural_experts",
    description:
      "Find relevant Krishi Vigyan Kendra (KVK) Q&A answers and route the farmer to Expert Connect.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        crop: { type: Type.STRING },
        district: { type: Type.STRING },
      },
    },
  },
  {
    name: "analyse_crop_image",
    description:
      "Provide guidance on diagnosing a crop photo and generate a direct deep-link to MARUTHAM AI Crop Doctor.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        cropName: { type: Type.STRING },
        symptoms: { type: Type.STRING },
      },
    },
  },
  {
    name: "create_farm_reminder",
    description:
      "Prepare or confirm a farm reminder (irrigation, fertilizer, pest scouting, harvest, or scheme deadline). Always pass confirmed=false unless the user explicitly confirmed creation.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        cropName: { type: Type.STRING },
        reminderType: {
          type: Type.STRING,
          description:
            "One of: irrigation, fertilizer, crop_inspection, pest_monitoring, weed_management, harvesting, scheme_deadline, weather_alert",
        },
        dueDate: { type: Type.STRING, description: "YYYY-MM-DD format" },
        priority: { type: Type.STRING, description: "Critical, High, Medium, or Low" },
        message: { type: Type.STRING },
        confirmed: { type: Type.BOOLEAN },
      },
      required: ["title", "reminderType", "dueDate"],
    },
  },
  {
    name: "calculate_farm_profit",
    description:
      "Calculate estimated farm revenue, total costs, net profit, ROI %, and break-even mandi price for a crop and acreage.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        cropName: { type: Type.STRING, description: "Crop name e.g., Paddy, Tomato, Cotton, Groundnut" },
        areaAcres: { type: Type.NUMBER, description: "Cultivated area in acres" },
        expectedYieldQuintalsPerAcre: { type: Type.NUMBER, description: "Expected harvest yield in quintals per acre" },
        expectedPricePerQuintalInr: { type: Type.NUMBER, description: "Expected selling rate in INR per quintal" },
        estimatedTotalCostInr: { type: Type.NUMBER, description: "Optional total cultivation cost across the area in INR" },
      },
      required: ["cropName"],
    },
  },
  {
    name: "get_irrigation_advice",
    description:
      "Provide irrigation scheduling and water-conservation advice tailored to crop growth stage, soil type, and district weather.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        cropName: { type: Type.STRING },
        growthStage: { type: Type.STRING },
        soilType: { type: Type.STRING },
        irrigationMethod: { type: Type.STRING },
      },
      required: ["cropName"],
    },
  },
  {
    name: "navigate_to_module",
    description:
      "Generate a clickable navigation button to an internal MARUTHAM feature module (Crop Doctor, Schemes, Weather, Crop Calendar, Soil Health, Fertilizer Calculator, Mandi Prices, My Farm, Expense Tracker, Livestock, Post-Harvest, Machinery, Expert Connect, Pest Library, Crop Library, Community, Smart Irrigation).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        moduleName: { type: Type.STRING },
        reason: { type: Type.STRING },
      },
      required: ["moduleName"],
    },
  },
];

const MODULE_ROUTE_MAP: Array<{ keys: string[]; label: string; path: string }> = [
  { keys: ["crop doctor", "photo", "leaf", "diagnos", "disease scan"], label: "Open AI Crop Doctor", path: "/crop-doctor" },
  { keys: ["scheme", "subsidy", "yojana", "kcc", "pm-kisan"], label: "Explore Government Schemes", path: "/schemes" },
  { keys: ["weather", "rain", "forecast", "wind"], label: "Open Smart Weather", path: "/weather" },
  { keys: ["calendar", "schedule", "reminder", "sowing"], label: "Open Crop Calendar", path: "/crop-calendar" },
  { keys: ["soil", "npk", "ph"], label: "Open Soil Health", path: "/soil-health" },
  { keys: ["fertilizer", "fertiliser", "urea", "dap", "mop"], label: "Open Fertilizer Calculator", path: "/fertilizer-calculator" },
  { keys: ["mandi", "market price", "apmc", "rate"], label: "View Mandi Prices", path: "/mandi-prices" },
  { keys: ["my farm", "plot", "farmland"], label: "Open My Farm", path: "/my-farm" },
  { keys: ["expense", "income", "ledger", "cost"], label: "Open Expense Tracker", path: "/expense-tracker" },
  { keys: ["pest", "disease library", "plantvillage", "ip102"], label: "Open Pest & Disease Library", path: "/pest-library" },
  { keys: ["crop library", "cultivation"], label: "Open Crop Library", path: "/crop-library" },
  { keys: ["expert", "kvk", "agronomist"], label: "Open Expert Connect", path: "/expert-connect" },
  { keys: ["livestock", "dairy", "cattle", "goat"], label: "Open Livestock Care", path: "/livestock" },
  { keys: ["post harvest", "storage", "warehouse"], label: "Open Post-Harvest Storage", path: "/post-harvest" },
  { keys: ["machinery", "tractor", "harvester"], label: "Open Machinery Rental", path: "/machinery" },
  { keys: ["irrigation", "drip", "valve"], label: "Open Smart Irrigation", path: "/smart-irrigation" },
  { keys: ["community", "forum"], label: "Open Farmer Community", path: "/community" },
];

const FERTILIZER_ICAR_NORMS: Array<{
  keys: string[];
  crop: string;
  nKgAc: number;
  pKgAc: number;
  kKgAc: number;
  notes: string;
}> = [
  { keys: ["paddy", "rice"], crop: "Paddy (Rice)", nKgAc: 48, pKgAc: 20, kKgAc: 20, notes: "Apply P & K 100% basal; split Urea into 3 equal doses (basal, active tillering, panicle initiation)." },
  { keys: ["wheat"], crop: "Wheat", nKgAc: 48, pKgAc: 24, kKgAc: 16, notes: "Apply 50% N + full P & K at sowing; top-dress remaining N at CRI (21 DAS) & first node." },
  { keys: ["maize", "corn"], crop: "Maize", nKgAc: 50, pKgAc: 24, kKgAc: 16, notes: "Apply basal P & K at sowing; split N at sowing, knee-high, and tasseling stages." },
  { keys: ["cotton"], crop: "Cotton", nKgAc: 40, pKgAc: 20, kKgAc: 20, notes: "Split N at 30, 60, and 90 DAS; avoid excess N to prevent sucking-pest flare-ups." },
  { keys: ["tomato"], crop: "Tomato", nKgAc: 45, pKgAc: 30, kKgAc: 30, notes: "Prefer split fertigation or soil drenching; supplement calcium/boron at flowering." },
  { keys: ["groundnut", "peanut"], crop: "Groundnut", nKgAc: 10, pKgAc: 20, kKgAc: 18, notes: "Include gypsum (200 kg/ac) at pegging stage for well-filled pods." },
  { keys: ["sugarcane"], crop: "Sugarcane", nKgAc: 100, pKgAc: 40, kKgAc: 45, notes: "Split N over 30, 60, and 90 days after planting during earthing-up." },
  { keys: ["pulses", "tur", "gram", "moong", "urad"], crop: "Pulses", nKgAc: 8, pKgAc: 18, kKgAc: 10, notes: "Treat seed with Rhizobium + PSB to enhance biological nitrogen fixation." },
];

function getCombinedSchemes(farmerContext?: AssistantFarmerContext): FarmerScheme[] {
  const now = new Date().toISOString();
  const map = new Map<string, FarmerScheme>();
  for (const s of CURATED_VERIFIED_SCHEMES) {
    map.set(s.id, { ...s, createdAt: now, updatedAt: now });
  }
  for (const s of farmerContext?.liveSchemes || []) {
    if (!s.id || !s.title) continue;
    const existing = map.get(s.id);
    map.set(s.id, {
      id: s.id,
      title: s.title,
      ministryOrState: s.ministryOrState || existing?.ministryOrState || "Government of India",
      level: s.level || existing?.level || "Central",
      stateApplicability: s.stateApplicability || existing?.stateApplicability || "All India",
      category: s.category || existing?.category || "Financial Assistance",
      benefitSummary: s.benefitSummary || existing?.benefitSummary || "",
      eligibility: s.eligibility || existing?.eligibility || "",
      documentsRequired: existing?.documentsRequired || ["Aadhaar", "Bank Passbook", "Land Record"],
      officialUrl: s.officialUrl || existing?.officialUrl || "",
      documentStoragePath: existing?.documentStoragePath || "",
      deadline: s.deadline || existing?.deadline || "Open Year-Round",
      helpline: s.helpline || existing?.helpline,
      isActive: s.isActive !== false,
      createdAt: now,
      updatedAt: now,
    });
  }
  return Array.from(map.values()).filter((s) => s.isActive);
}

export async function executeMaruthamTool(
  toolName: string,
  rawArgs: Record<string, unknown>,
  ctx: ToolExecutionContext
): Promise<Record<string, unknown>> {
  ctx.toolsUsed.push(toolName);
  const fc = ctx.farmerContext;

  if (toolName === "search_verified_schemes") {
    const q = String(rawArgs.query || "").trim().toLowerCase();
    const state = String(rawArgs.state || fc?.state || "").trim().toLowerCase();
    const category = String(rawArgs.category || "").trim().toLowerCase();
    const limit = Math.min(12, Math.max(1, Number(rawArgs.limit) || 8));

    const all = getCombinedSchemes(fc);
    const filtered = all.filter((s) => {
      const text = `${s.title} ${s.alternativeName || ""} ${s.category} ${s.benefitSummary} ${s.eligibility} ${s.stateApplicability || ""} ${s.ministryOrState}`.toLowerCase();
      const qOk = !q || q.split(/\s+/).some((tok) => tok.length > 2 && text.includes(tok));
      const stOk =
        !state ||
        (s.stateApplicability || "").toLowerCase().includes("all india") ||
        s.level === "Central" ||
        (s.stateApplicability || "").toLowerCase().includes(state) ||
        s.ministryOrState.toLowerCase().includes(state);
      const catOk = !category || s.category.toLowerCase().includes(category);
      return qOk && stOk && catOk;
    });

    ctx.citations.add("MARUTHAM Verified Central & State Government Schemes Catalog");
    ctx.suggestedLinks.set("/schemes", {
      label: "Open Scheme Discovery",
      path: "/schemes",
      reason: "Compare benefits and check personal eligibility",
    });

    return {
      count: filtered.length,
      schemes: filtered.slice(0, limit).map((s) => ({
        id: s.id,
        title: s.title,
        level: s.level || "Central",
        stateApplicability: s.stateApplicability || "All India",
        category: s.category,
        benefitSummary: s.benefitSummary,
        officialUrl: s.officialUrl,
        deadline: s.deadline,
        helpline: s.helpline || null,
      })),
    };
  }

  if (toolName === "check_scheme_eligibility") {
    const allSchemes = getCombinedSchemes(fc);
    const q = String(rawArgs.query || "").trim().toLowerCase();
    const crops = Array.isArray(rawArgs.crops)
      ? rawArgs.crops.map(String)
      : fc?.activePlots?.map((p) => p.cropName) || fc?.mainCrops || [];

    const evaluated = evaluateSchemeEligibility(
      {
        state: String(rawArgs.state || fc?.state || "Karnataka"),
        district: String(rawArgs.district || fc?.district || ""),
        landAcres: Number(rawArgs.landAcres) || Number(fc?.farmSizeAcres) || 2,
        crops,
        farmerCategory: fc?.farmerCategory || "Small (2.5 to 5 acres / 1 to 2 ha)",
        irrigationAvailability:
          String(rawArgs.irrigationAvailability || fc?.irrigationAvailability || "Mixed (Rainfed + Supplemental Borewell)"),
        hasLivestock: Boolean(fc?.hasLivestock),
        profileCompleted: Boolean(fc?.state || rawArgs.state),
      },
      allSchemes
    );

    const eligibleMatches = evaluated
      .filter((r) => r.status === "eligible" || r.status === "likely_eligible")
      .filter((r) => !q || `${r.scheme.title} ${r.scheme.category} ${r.scheme.benefitSummary}`.toLowerCase().includes(q))
      .slice(0, 8);

    ctx.citations.add("MARUTHAM Scheme Eligibility Engine");
    ctx.suggestedLinks.set("/schemes", {
      label: "Check All Eligible Schemes",
      path: "/schemes",
      reason: "View document checklists and official portals",
    });

    return {
      evaluatedFor: {
        state: String(rawArgs.state || fc?.state || "Karnataka"),
        district: String(rawArgs.district || fc?.district || ""),
        landAcres: Number(rawArgs.landAcres) || Number(fc?.farmSizeAcres) || 2,
        crops,
      },
      matchingCount: eligibleMatches.length,
      topMatches: eligibleMatches.map((m) => ({
        title: m.scheme.title,
        status: m.status,
        reasons: m.reasons,
        benefitSummary: m.scheme.benefitSummary,
        officialUrl: m.scheme.officialUrl,
      })),
    };
  }

  if (toolName === "get_weather") {
    const state = String(rawArgs.state || fc?.state || "").trim();
    const district = String(rawArgs.district || fc?.district || "").trim();
    const geo = findDistrictGeo(state || undefined, district || undefined);
    let lat = geo.lat;
    let lon = geo.lon;
    let locationLabel = `${geo.name}, ${geo.state}`;

    if (district && !district.toLowerCase().includes(geo.name.toLowerCase())) {
      try {
        const geoRes = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(district)}&count=3&language=en&format=json`,
          { signal: AbortSignal.timeout(8000) }
        );
        if (geoRes.ok) {
          const geoJson = (await geoRes.json()) as {
            results?: Array<{ name: string; admin1?: string; country_code?: string; latitude: number; longitude: number }>;
          };
          const inIndia = (geoJson.results || []).find((r) => r.country_code === "IN") || geoJson.results?.[0];
          if (inIndia) {
            lat = inIndia.latitude;
            lon = inIndia.longitude;
            locationLabel = [inIndia.name, inIndia.admin1].filter(Boolean).join(", ");
          }
        }
      } catch {
        // fallback to district catalog coordinates
      }
    }

    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(
        String(lat)
      )}&longitude=${encodeURIComponent(
        String(lon)
      )}&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max&forecast_days=4&timezone=auto`;

      const upstream = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!upstream.ok) {
        return { error: `Weather service unavailable (HTTP ${upstream.status})`, locationLabel };
      }
      const weatherData = (await upstream.json()) as {
        current?: Record<string, number>;
        daily?: {
          time?: string[];
          temperature_2m_max?: number[];
          temperature_2m_min?: number[];
          precipitation_sum?: number[];
          precipitation_probability_max?: number[];
        };
      };

      ctx.citations.add("Open-Meteo Live Weather Forecast API");
      ctx.suggestedLinks.set("/weather", {
        label: "Open Smart Weather",
        path: "/weather",
        reason: "View 7-day spray & irrigation advisories",
      });

      return {
        location: locationLabel,
        lastUpdated: new Date().toISOString(),
        current: weatherData.current || null,
        forecastNextDays: (weatherData.daily?.time || []).map((d, idx) => ({
          date: d,
          maxTempC: weatherData.daily?.temperature_2m_max?.[idx],
          minTempC: weatherData.daily?.temperature_2m_min?.[idx],
          rainMm: weatherData.daily?.precipitation_sum?.[idx],
          rainProbPct: weatherData.daily?.precipitation_probability_max?.[idx],
        })),
      };
    } catch (err) {
      return {
        error: err instanceof Error ? err.message : "Failed to reach Open-Meteo.",
        location: locationLabel,
      };
    }
  }

  if (toolName === "get_mandi_prices") {
    const commodity = String(rawArgs.commodity || "").trim().toLowerCase();
    const state = String(rawArgs.state || "").trim().toLowerCase();
    const district = String(rawArgs.district || "").trim().toLowerCase();
    const pool = [...(fc?.liveMandiRates || []), ...REGIONAL_MANDI_RATES];
    const matches = pool
      .filter((r) => {
        const cOk = !commodity || (r.commodity || "").toLowerCase().includes(commodity);
        const sOk = !state || (r.state || "").toLowerCase().includes(state);
        const dOk = !district || (r.district || "").toLowerCase().includes(district);
        return cOk && sOk && dOk;
      })
      .slice(0, 8);

    ctx.citations.add("MARUTHAM Mandi Market Benchmarks (AGMARKNET / Curated APMC Rates)");
    ctx.suggestedLinks.set("/mandi-prices", {
      label: "View Live Mandi Rates",
      path: "/mandi-prices",
      reason: "Compare nearby APMC markets",
    });

    return { count: matches.length, lastUpdated: new Date().toISOString(), rates: matches };
  }

  if (toolName === "search_crop_knowledge") {
    const cropQuery = String(rawArgs.cropName || "").trim().toLowerCase();
    const season = String(rawArgs.season || "").trim().toLowerCase();
    const db = readDb();
    const allCrops = [...CURATED_CROP_CATALOG, ...ADDITIONAL_CALENDAR_CROPS];
    const matched = allCrops
      .filter((c) => {
        const nameOk = !cropQuery || c.cropName.toLowerCase().includes(cropQuery) || c.scientificName.toLowerCase().includes(cropQuery);
        const seasonOk = !season || c.suitableSeasons.some((s) => s.toLowerCase().includes(season));
        return nameOk && seasonOk;
      })
      .slice(0, 6);

    const legacyExtra = db.crops
      .filter((c) => !cropQuery || c.cropName.toLowerCase().includes(cropQuery))
      .slice(0, 4);

    ctx.citations.add("MARUTHAM Crop Knowledge Catalog (ICAR / State Agricultural Universities)");
    ctx.suggestedLinks.set("/crop-library", {
      label: "Browse Crop Library",
      path: "/crop-library",
      reason: "Detailed sowing, soil & fertilizer guides",
    });

    return {
      crops: matched.map((c) => ({
        cropName: c.cropName,
        scientificName: c.scientificName,
        suitableSeasons: c.suitableSeasons,
        growingDurationDays: c.growingDurationDays,
        soilRequirements: c.soilRequirements,
        waterRequirements: c.waterRequirements,
        sowingMonths: c.sowingMonths,
        harvestMonths: c.harvestMonths,
        fertilizerGuidance: c.fertilizerGuidance,
        cultivationGuidance: c.cultivationGuidance,
      })),
      additionalRecords: legacyExtra.map((c) => ({
        cropName: c.cropName,
        season: c.season,
        soilType: c.soilType,
        recommendedFertilizer: c.recommendedFertilizer,
      })),
    };
  }

  if (toolName === "search_knowledge_library") {
    const q = String(rawArgs.query || "").trim().toLowerCase();
    const pType = String(rawArgs.pathogenType || "").trim().toLowerCase();
    const matches = CURATED_VERIFIED_DISEASES.filter((d) => {
      const tOk = !pType || d.pathogenType.toLowerCase() === pType;
      const qOk =
        !q ||
        `${d.diseaseName} ${d.affectedCrop} ${d.symptoms} ${d.datasetSource || ""}`
          .toLowerCase()
          .includes(q);
      return tOk && qOk;
    }).slice(0, 6);

    ctx.citations.add(
      "PlantVillage (foliar diseases), IP102 (agricultural insect pests only), and ICAR/KVK Verified Advisories"
    );
    ctx.suggestedLinks.set("/pest-library", {
      label: "Open Pest & Disease Library",
      path: "/pest-library",
      reason: "Inspect verified organic & IPM remedies",
    });

    return {
      scopeNote:
        "PlantVillage covers foliar crop diseases while IP102 is primarily an insect pest dataset (not a complete crop disease dataset).",
      count: matches.length,
      entries: matches,
    };
  }

  if (toolName === "get_crop_calendar") {
    const cropQuery = String(rawArgs.cropName || "").trim().toLowerCase();
    const templates = CROP_CALENDAR_TEMPLATES.filter(
      (t) => !cropQuery || t.cropName.toLowerCase().includes(cropQuery)
    ).slice(0, 3);

    ctx.citations.add("MARUTHAM Stage-by-Stage Crop Calendar Templates");
    ctx.suggestedLinks.set("/crop-calendar", {
      label: "Open Crop Calendar",
      path: "/crop-calendar",
      reason: "Track sowing dates & field milestones",
    });

    return {
      farmerActivePlots: fc?.activePlots || [],
      matchingTemplates: templates.map((t) => ({
        cropName: t.cropName,
        season: t.season,
        durationDays: t.durationDays,
        steps: t.steps.map((s) => ({
          activityName: s.activityName,
          growthStage: s.growthStage,
          dayOffsetStart: s.dayOffsetStart,
          dayOffsetEnd: s.dayOffsetEnd,
          priority: s.priority,
          instructions: s.instructions,
        })),
      })),
    };
  }

  if (toolName === "get_farm_profile") {
    ctx.suggestedLinks.set("/my-farm", {
      label: "Open My Farm",
      path: "/my-farm",
      reason: "View or update plots, crops, and profile",
    });
    if (!fc?.uid) {
      return {
        signedIn: false,
        note: "Farmer is not currently signed in; ask them for their State, District, land size, and crop.",
      };
    }
    return {
      signedIn: true,
      fullName: fc.fullName || "MARUTHAM Farmer",
      state: fc.state || "",
      district: fc.district || "",
      village: fc.village || "",
      agroClimaticZone: fc.agroClimaticZone || "",
      farmSizeAcres: fc.farmSizeAcres || 0,
      soilType: fc.soilType || "",
      irrigationAvailability: fc.irrigationAvailability || "",
      farmerCategory: fc.farmerCategory || "",
      landOwnershipType: fc.landOwnershipType || "",
      mainCrops: fc.mainCrops || [],
      activePlots: fc.activePlots || [],
      hasLivestock: Boolean(fc.hasLivestock),
    };
  }

  if (toolName === "get_soil_information") {
    const state = String(rawArgs.state || fc?.state || "").trim();
    const district = String(rawArgs.district || fc?.district || "").trim();
    const geo = findDistrictGeo(state || undefined, district || undefined);
    ctx.citations.add("MARUTHAM District Soil & Agro-Climatic Reference");
    ctx.suggestedLinks.set("/soil-health", {
      label: "Open Soil Health",
      path: "/soil-health",
      reason: "Run NPK + pH soil advisory",
    });
    return {
      farmerReportedSoilType: fc?.soilType || "Not specified in profile",
      districtReference: {
        state: geo.state,
        district: geo.name,
        agroClimaticZone: geo.agroClimaticZone,
        dominantSoils: geo.dominantSoils,
        typicalAnnualRainfallMm: geo.typicalAnnualRainfallMm,
      },
    };
  }

  if (toolName === "calculate_fertiliser") {
    const cropQuery = String(rawArgs.cropName || "").trim().toLowerCase();
    const acres = Math.max(0.1, Number(rawArgs.areaAcres) || Number(fc?.farmSizeAcres) || 1);
    const nStatus = String(rawArgs.soilNitrogenStatus || "Medium").toLowerCase();
    const match =
      FERTILIZER_ICAR_NORMS.find((f) => f.keys.some((k) => cropQuery.includes(k))) ||
      FERTILIZER_ICAR_NORMS[0];

    const nFactor = nStatus === "low" ? 1.15 : nStatus === "high" ? 0.8 : 1.0;
    const reqN = Number((match.nKgAc * acres * nFactor).toFixed(1));
    const reqP = Number((match.pKgAc * acres).toFixed(1));
    const reqK = Number((match.kKgAc * acres).toFixed(1));

    // Standard nutrient grades: DAP 18-46-0, MOP 0-0-60, Urea 46-0-0
    const dapKg = Number((reqP / 0.46).toFixed(1));
    const nFromDap = dapKg * 0.18;
    const ureaKg = Number((Math.max(0, reqN - nFromDap) / 0.46).toFixed(1));
    const mopKg = Number((reqK / 0.6).toFixed(1));

    ctx.citations.add("ICAR General Nutrient Dose Calculator (verify with Soil Health Card)");
    ctx.suggestedLinks.set("/fertilizer-calculator", {
      label: "Open Fertilizer Calculator",
      path: "/fertilizer-calculator",
      reason: "Customize NPK splits and organic manures",
    });

    return {
      cropMatched: match.crop,
      areaAcres: acres,
      soilNitrogenAssumption: nStatus,
      totalNutrientsKg: { nitrogenN: reqN, phosphorusP2O5: reqP, potashK2O: reqK },
      estimatedFertilizerBags: {
        ureaKg,
        dapKg,
        mopKg,
        note: "Values assume Urea (46% N), DAP (18% N, 46% P2O5), and MOP (60% K2O). Adjust with your Soil Health Card.",
      },
      applicationAdvice: match.notes,
    };
  }

  if (toolName === "get_farm_expenses" || toolName === "get_farm_income") {
    const cropFilter = String(rawArgs.cropName || "").trim().toLowerCase();
    const list = (fc?.expenses || []).filter(
      (e) => !cropFilter || e.cropName.toLowerCase().includes(cropFilter)
    );
    const totalExpenseInr = list
      .filter((e) => e.type === "expense")
      .reduce((sum, e) => sum + (Number(e.amountInr) || 0), 0);
    const totalIncomeInr = list
      .filter((e) => e.type === "income")
      .reduce((sum, e) => sum + (Number(e.amountInr) || 0), 0);

    ctx.suggestedLinks.set("/expense-tracker", {
      label: "Open Expense & Income Ledger",
      path: "/expense-tracker",
      reason: "Log field costs and harvest revenues",
    });

    return {
      signedIn: Boolean(fc?.uid),
      entriesCount: list.length,
      totalExpenseInr,
      totalIncomeInr,
      netBalanceInr: totalIncomeInr - totalExpenseInr,
      recentEntries: list.slice(0, 8),
    };
  }

  if (toolName === "search_agricultural_experts") {
    const crop = String(rawArgs.crop || "").trim().toLowerCase();
    const district = String(rawArgs.district || fc?.district || "").trim().toLowerCase();
    const db = readDb();
    const answered = db.expertQuestions
      .filter((q) => {
        const cOk = !crop || q.crop.toLowerCase().includes(crop) || q.question.toLowerCase().includes(crop);
        const dOk = !district || q.district.toLowerCase().includes(district);
        return q.status === "Answered" && (cOk || dOk);
      })
      .slice(0, 5);

    ctx.suggestedLinks.set("/expert-connect", {
      label: "Ask a KVK Expert",
      path: "/expert-connect",
      reason: "Consult a Krishi Vigyan Kendra agronomist",
    });

    return {
      answeredQuestionsCount: answered.length,
      examples: answered.map((q) => ({
        crop: q.crop,
        district: q.district,
        question: q.question,
        answer: q.answer,
        expertName: q.expertName,
      })),
    };
  }

  if (toolName === "analyse_crop_image") {
    ctx.suggestedLinks.set("/crop-doctor", {
      label: "Open AI Crop Doctor",
      path: "/crop-doctor",
      reason: "Upload up to 4 clear photos for AI visual inspection",
    });
    return {
      actionRequired: "Farmer needs to upload clear daylight leaf/stem/pest photos on the AI Crop Doctor page.",
      cropName: String(rawArgs.cropName || ""),
      symptoms: String(rawArgs.symptoms || ""),
      route: "/crop-doctor",
    };
  }

  if (toolName === "create_farm_reminder") {
    const allowedTypes = new Set([
      "irrigation",
      "fertilizer",
      "crop_inspection",
      "pest_monitoring",
      "weed_management",
      "harvesting",
      "scheme_deadline",
      "weather_alert",
    ]);
    const rTypeRaw = String(rawArgs.reminderType || "crop_inspection");
    const reminderType = (
      allowedTypes.has(rTypeRaw) ? rTypeRaw : "crop_inspection"
    ) as PendingReminderAction["reminderType"];
    const priorityRaw = String(rawArgs.priority || "Medium");
    const priority = (
      ["Critical", "High", "Medium", "Low"].includes(priorityRaw) ? priorityRaw : "Medium"
    ) as PendingReminderAction["priority"];

    const action: PendingReminderAction = {
      title: String(rawArgs.title || "Farm Field Reminder").slice(0, 160),
      cropName: String(rawArgs.cropName || "").slice(0, 120),
      reminderType,
      dueDate: String(rawArgs.dueDate || new Date().toISOString().slice(0, 10)).slice(0, 20),
      priority,
      message: String(rawArgs.message || rawArgs.title || "").slice(0, 400),
    };

    ctx.pendingReminderAction = action;
    ctx.suggestedLinks.set("/crop-calendar", {
      label: "Open Crop Calendar & Reminders",
      path: "/crop-calendar",
      reason: "Manage upcoming farm tasks",
    });

    if (rawArgs.confirmed !== true) {
      return {
        requiresConfirmation: true,
        proposedReminder: action,
        instruction:
          "Show the farmer the reminder details and tell them to click the 'Confirm & Save Reminder' button below the chat message to save it to their Crop Calendar.",
      };
    }

    return {
      requiresConfirmation: false,
      readyToSaveReminder: action,
    };
  }

  if (toolName === "calculate_farm_profit") {
    const cropName = String(rawArgs.cropName || "Paddy").trim();
    const acres = Math.max(0.25, Number(rawArgs.areaAcres) || Number(fc?.farmSizeAcres) || 1);
    const mandiMatch = [...(fc?.liveMandiRates || []), ...REGIONAL_MANDI_RATES].find((r) =>
      (r.commodity || "").toLowerCase().includes(cropName.toLowerCase())
    );
    const defaultYieldQAc = cropName.toLowerCase().includes("tomato")
      ? 110
      : cropName.toLowerCase().includes("sugarcane")
      ? 350
      : cropName.toLowerCase().includes("cotton")
      ? 9
      : cropName.toLowerCase().includes("groundnut")
      ? 9
      : 22;
    const yieldQAc =
      Number(rawArgs.expectedYieldQuintalsPerAcre) > 0
        ? Number(rawArgs.expectedYieldQuintalsPerAcre)
        : defaultYieldQAc;
    const pricePerQ =
      Number(rawArgs.expectedPricePerQuintalInr) > 0
        ? Number(rawArgs.expectedPricePerQuintalInr)
        : Number(mandiMatch?.modalPrice) || 2400;

    const ledgerExpenses = (fc?.expenses || [])
      .filter((e) => e.type === "expense" && e.cropName.toLowerCase().includes(cropName.toLowerCase()))
      .reduce((sum, e) => sum + (Number(e.amountInr) || 0), 0);
    const totalCostInr =
      Number(rawArgs.estimatedTotalCostInr) > 0
        ? Number(rawArgs.estimatedTotalCostInr)
        : ledgerExpenses > 0
        ? ledgerExpenses
        : Math.round(acres * 26000);

    const totalYieldQuintals = Number((yieldQAc * acres).toFixed(1));
    const grossRevenueInr = Math.round(totalYieldQuintals * pricePerQ);
    const netProfitInr = grossRevenueInr - totalCostInr;
    const roiPct = totalCostInr > 0 ? Number(((netProfitInr / totalCostInr) * 100).toFixed(1)) : 0;
    const breakEvenPricePerQuintal =
      totalYieldQuintals > 0 ? Math.round(totalCostInr / totalYieldQuintals) : 0;

    ctx.citations.add("MARUTHAM Farm Profit & APMC Market Benchmark Calculator");
    ctx.suggestedLinks.set("/expense-tracker", {
      label: "Open Expense & Profit Ledger",
      path: "/expense-tracker",
      reason: "Track actual input bills and harvest earnings",
    });

    return {
      cropName,
      areaAcres: acres,
      expectedYieldQuintalsPerAcre: yieldQAc,
      totalEstimatedYieldQuintals: totalYieldQuintals,
      priceBasisPerQuintalInr: pricePerQ,
      priceSource: mandiMatch
        ? `${mandiMatch.market || mandiMatch.district} Mandi benchmark`
        : "Standard reference estimate",
      totalCostInr,
      grossRevenueInr,
      netProfitInr,
      roiPct,
      breakEvenPricePerQuintal,
    };
  }

  if (toolName === "get_irrigation_advice") {
    const cropName = String(rawArgs.cropName || "Crop").trim();
    const growthStage = String(rawArgs.growthStage || "Vegetative").trim();
    const soilType = String(rawArgs.soilType || fc?.soilType || "Loamy soil").trim();
    const irrigationMethod = String(
      rawArgs.irrigationMethod || fc?.irrigationAvailability || "Drip / Surface"
    ).trim();

    ctx.citations.add("ICAR / FAO Irrigation Scheduling Guidelines");
    ctx.suggestedLinks.set("/smart-irrigation", {
      label: "Open Smart Irrigation",
      path: "/smart-irrigation",
      reason: "Check moisture thresholds and zone valves",
    });

    const isSandy = soilType.toLowerCase().includes("sand") || soilType.toLowerCase().includes("red");
    const intervalDays = isSandy ? "4–6 days (lighter, more frequent wetting)" : "7–10 days (deep root zone wetting)";

    return {
      cropName,
      growthStage,
      soilType,
      irrigationMethod,
      recommendedInterval: intervalDays,
      criticalStagesNote:
        "Protect flowering, active tillering/CRI, and grain/pod filling stages from moisture stress. Prefer early morning or late evening watering to minimize evaporation loss.",
      waterSavingTip:
        "Mulching crop rows with straw or opting for PMKSY drip irrigation reduces evaporation by 30–45%.",
    };
  }

  if (toolName === "navigate_to_module") {
    const mod = String(rawArgs.moduleName || "").toLowerCase();
    const matched =
      MODULE_ROUTE_MAP.find((entry) => entry.keys.some((k) => mod.includes(k))) ||
      MODULE_ROUTE_MAP[0];
    ctx.suggestedLinks.set(matched.path, {
      label: matched.label,
      path: matched.path,
      reason: String(rawArgs.reason || ""),
    });
    return {
      label: matched.label,
      path: matched.path,
    };
  }

  return { error: `Unknown tool "${toolName}".` };
}

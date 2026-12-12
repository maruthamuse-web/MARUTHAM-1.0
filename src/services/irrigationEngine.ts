export type IrrigationRecommendationStatus =
  | "Irrigation Required"
  | "Irrigation Not Required"
  | "Rainfall Expected – Postpone Irrigation"
  | "Soil Moisture Sufficient"
  | "Waterlogging Risk – Check Drainage";

export interface IrrigationEvaluationInput {
  cropType: string;
  growthStage: string;
  soilType: string;
  acreage: number;
  dripFlowLph: number;
  /** Actual observed field rainfall in mm (past 24–48h) — separate from forecast */
  observedRainfallMm: number;
  /** Current measured/estimated field root-zone soil moisture % (0-100) */
  soilMoisturePct: number;
  /** Forecast rainfall in next 24h (mm) */
  forecastRainfall24hMm: number;
  /** Forecast rainfall in next 72h (mm) */
  forecastRainfall72hMm?: number;
  /** Forecast probability of precipitation today (%) */
  forecastRainProbPct?: number;
  /** Current air temperature (°C) */
  temperatureC?: number;
  /** Whether standing water or saturated mud is observed in the field */
  waterloggingObserved?: boolean;
  /** Whether a recurring calendar/scheduled irrigation date has arrived */
  scheduledDateReached?: boolean;
  /** Days since last irrigation */
  daysSinceLastIrrigation?: number;
}

export interface IrrigationEvaluationResult {
  status: IrrigationRecommendationStatus;
  shouldIrrigate: boolean;
  waterloggingRisk: boolean;
  drainageRequired: boolean;
  recommendedDepthMm: number;
  litresPerAcre: number;
  totalLitres: number;
  dripRuntimeMinutes: number;
  nextCheckHours: number;
  explanation: string;
  actionSteps: string[];
  /** Explicit separation between field conditions vs weather forecast */
  fieldMoistureSummary: string;
  forecastSummary: string;
  scheduledOverrideNote: string | null;
}

const CROP_BASE_DAILY_MM: Record<string, Record<string, number>> = {
  Paddy: {
    "Land Preparation": 8,
    "Sowing / Nursery": 6,
    Germination: 5,
    Vegetative: 7,
    Flowering: 9,
    "Fruiting / Grain Fill": 8,
    Maturity: 0,
  },
  Tomato: {
    "Land Preparation": 4,
    "Sowing / Nursery": 3,
    Germination: 3.5,
    Vegetative: 4.5,
    Flowering: 6.5,
    "Fruiting / Grain Fill": 7,
    Maturity: 2,
  },
  Maize: {
    "Land Preparation": 4,
    "Sowing / Nursery": 3.5,
    Germination: 3.5,
    Vegetative: 5,
    Flowering: 7.5,
    "Fruiting / Grain Fill": 6.5,
    Maturity: 1.5,
  },
  Cotton: {
    "Land Preparation": 4,
    "Sowing / Nursery": 3.5,
    Germination: 3.5,
    Vegetative: 5,
    Flowering: 7,
    "Fruiting / Grain Fill": 6,
    Maturity: 1,
  },
  Groundnut: {
    "Land Preparation": 3.5,
    "Sowing / Nursery": 3,
    Germination: 3,
    Vegetative: 4.5,
    Flowering: 6,
    "Fruiting / Grain Fill": 5.5,
    Maturity: 1,
  },
  Sugarcane: {
    "Land Preparation": 6,
    "Sowing / Nursery": 5,
    Germination: 5,
    Vegetative: 7.5,
    Flowering: 8.5,
    "Fruiting / Grain Fill": 7.5,
    Maturity: 2.5,
  },
  Wheat: {
    "Land Preparation": 4,
    "Sowing / Nursery": 3.5,
    Germination: 3.5,
    Vegetative: 4.5,
    Flowering: 6,
    "Fruiting / Grain Fill": 5.5,
    Maturity: 1,
  },
  Ragi: {
    "Land Preparation": 3,
    "Sowing / Nursery": 2.5,
    Germination: 2.5,
    Vegetative: 3.8,
    Flowering: 5,
    "Fruiting / Grain Fill": 4.5,
    Maturity: 0.5,
  },
};

function getSoilThresholds(soilType: string): {
  refillThresholdPct: number;
  sufficientThresholdPct: number;
  waterloggingThresholdPct: number;
  drainageSensitivity: number;
} {
  const s = soilType.toLowerCase();
  if (s.includes("clay") || s.includes("black")) {
    return {
      refillThresholdPct: 42,
      sufficientThresholdPct: 62,
      waterloggingThresholdPct: 78,
      drainageSensitivity: 1.25, // holds water longer, clogs easier
    };
  }
  if (s.includes("sand")) {
    return {
      refillThresholdPct: 30,
      sufficientThresholdPct: 50,
      waterloggingThresholdPct: 84,
      drainageSensitivity: 0.75, // drains fast
    };
  }
  // Loamy / Red Loam / Alluvial / Laterite default
  return {
    refillThresholdPct: 36,
    sufficientThresholdPct: 56,
    waterloggingThresholdPct: 80,
    drainageSensitivity: 1.0,
  };
}

function getCropDailyMm(cropType: string, growthStage: string): number {
  const cropKey =
    Object.keys(CROP_BASE_DAILY_MM).find((k) =>
      cropType.toLowerCase().includes(k.toLowerCase())
    ) || "Tomato";
  const stageMap = CROP_BASE_DAILY_MM[cropKey];
  if (stageMap[growthStage] !== undefined) return stageMap[growthStage];
  if (growthStage.toLowerCase().includes("flower")) return stageMap.Flowering;
  if (growthStage.toLowerCase().includes("fruit") || growthStage.toLowerCase().includes("pod")) {
    return stageMap["Fruiting / Grain Fill"];
  }
  if (growthStage.toLowerCase().includes("matur") || growthStage.toLowerCase().includes("harvest")) {
    return stageMap.Maturity;
  }
  return stageMap.Vegetative ?? 5;
}

export function evaluateWeatherAwareIrrigation(
  input: IrrigationEvaluationInput
): IrrigationEvaluationResult {
  const acreage = Math.max(0.1, Number(input.acreage) || 1);
  const dripFlowLph = Math.max(200, Number(input.dripFlowLph) || 3500);
  const observedRain = Math.max(0, Number(input.observedRainfallMm) || 0);
  const soilMoisture = Math.min(100, Math.max(0, Number(input.soilMoisturePct) || 0));
  const forecast24h = Math.max(0, Number(input.forecastRainfall24hMm) || 0);
  const forecast72h = Math.max(forecast24h, Number(input.forecastRainfall72hMm) || forecast24h);
  const rainProb = Math.min(100, Math.max(0, Number(input.forecastRainProbPct) || 0));
  const tempC = Number.isFinite(input.temperatureC) ? Number(input.temperatureC) : 29;
  const scheduledDue = Boolean(input.scheduledDateReached);

  const soilNorms = getSoilThresholds(input.soilType || "Loamy");
  const isDrainageProne = soilNorms.drainageSensitivity >= 1.0;
  const isPaddyField = input.cropType.toLowerCase().includes("paddy");
  const isMaturityOrHarvest =
    input.growthStage.toLowerCase().includes("matur") ||
    input.growthStage.toLowerCase().includes("harvest");

  const fieldMoistureSummary = `Observed field rain: ${observedRain.toFixed(
    1
  )} mm · Root-zone soil moisture: ${soilMoisture.toFixed(0)}% (${input.soilType})`;
  const forecastSummary = `Forecast rain: ${forecast24h.toFixed(
    1
  )} mm in next 24h (${forecast72h.toFixed(1)} mm in 72h, ${rainProb}% chance) — treated strictly as upcoming weather, not water already in soil.`;

  const scheduledOverrideNote = scheduledDue
    ? "Scheduled irrigation date was checked against live field moisture and rain data before deciding—never watering solely by calendar date."
    : null;

  // -------------------------------------------------------------------------
  // 1. WATERLOGGING RISK – CHECK DRAINAGE
  // -------------------------------------------------------------------------
  const heavyObservedRain = observedRain >= 35;
  const saturatedField =
    Boolean(input.waterloggingObserved) ||
    soilMoisture >= soilNorms.waterloggingThresholdPct ||
    (observedRain >= 20 && soilMoisture >= (isDrainageProne ? 68 : 74)) ||
    (heavyObservedRain && !isPaddyField);

  // Also flag waterlogging if field is already near saturation (>= 70%) AND heavy rain (>= 25mm) is forecast
  const combinedFloodRisk = soilMoisture >= 70 && forecast24h >= 25 && !isPaddyField;

  if (
    saturatedField ||
    combinedFloodRisk ||
    (Boolean(input.waterloggingObserved) && isPaddyField && observedRain >= 60)
  ) {
    const reasonParts: string[] = [];
    if (input.waterloggingObserved) reasonParts.push("standing water was observed in the field");
    if (heavyObservedRain) reasonParts.push(`${observedRain.toFixed(1)} mm of heavy rainfall has already occurred`);
    if (soilMoisture >= soilNorms.waterloggingThresholdPct) {
      reasonParts.push(`root-zone moisture is saturated at ${soilMoisture.toFixed(0)}%`);
    }
    if (combinedFloodRisk) {
      reasonParts.push(`heavy forecast rainfall (${forecast24h.toFixed(1)} mm) risks flooding wet ${input.soilType}`);
    }

    return {
      status: "Waterlogging Risk – Check Drainage",
      shouldIrrigate: false,
      waterloggingRisk: true,
      drainageRequired: true,
      recommendedDepthMm: 0,
      litresPerAcre: 0,
      totalLitres: 0,
      dripRuntimeMinutes: 0,
      nextCheckHours: 12,
      explanation: `Do NOT irrigate. Excess water is putting ${input.cropType} (${input.growthStage}) roots at oxygen-starvation and fungal rot risk because ${reasonParts.join(
        " and "
      )}.`,
      actionSteps: [
        "Shut off drip/borewell valves immediately and skip any scheduled irrigation.",
        `Clear field bund outlets and open surface drainage furrows across ${input.soilType} plots.`,
        "Avoid top-dressing urea or spraying until excess water drains out of the root zone.",
        "Inspect lower stems for collar rot or root damping-off over the next 24–48 hours.",
      ],
      fieldMoistureSummary,
      forecastSummary,
      scheduledOverrideNote,
    };
  }

  // -------------------------------------------------------------------------
  // 2. SOIL MOISTURE SUFFICIENT (incl. recent rainfall already hydrated field)
  // -------------------------------------------------------------------------
  const effectiveObservedRainBonus = observedRain >= 18 && soilMoisture >= soilNorms.refillThresholdPct + 6;
  if (soilMoisture >= soilNorms.sufficientThresholdPct || effectiveObservedRainBonus) {
    const whySufficient =
      observedRain >= 18
        ? `Recent observed rainfall (${observedRain.toFixed(
            1
          )} mm) and current soil moisture (${soilMoisture.toFixed(
            0
          )}%) already meet ${input.cropType}'s water need at the ${input.growthStage} stage.`
        : `Measured root-zone soil moisture (${soilMoisture.toFixed(
            0
          )}%) is already above the ${soilNorms.sufficientThresholdPct}% sufficiency mark for ${input.soilType}.`;

    return {
      status: "Soil Moisture Sufficient",
      shouldIrrigate: false,
      waterloggingRisk: false,
      drainageRequired: false,
      recommendedDepthMm: 0,
      litresPerAcre: 0,
      totalLitres: 0,
      dripRuntimeMinutes: 0,
      nextCheckHours: 24,
      explanation: `${whySufficient} Additional irrigation is unnecessary${
        scheduledDue ? " even though your scheduled irrigation date has arrived" : ""
      } and could leach nutrients or stress roots.`,
      actionSteps: [
        "Hold irrigation today; root-zone moisture is adequate.",
        "Check field moisture by hand-feel or sensor again after 24 hours.",
        scheduledDue
          ? "Reset next scheduled irrigation date based on actual soil drying, not a fixed timer."
          : "Maintain organic mulch between rows to preserve existing moisture.",
      ],
      fieldMoistureSummary,
      forecastSummary,
      scheduledOverrideNote,
    };
  }

  // -------------------------------------------------------------------------
  // 3. RAINFALL EXPECTED – POSTPONE IRRIGATION (Strict Forecast Separation)
  // -------------------------------------------------------------------------
  const imminentSignificantRain =
    (forecast24h >= 12 && (rainProb >= 45 || forecast24h >= 18)) ||
    (forecast72h >= 22 && rainProb >= 55);
  const emergencyWilting = soilMoisture < 20 && observedRain < 2;

  if (imminentSignificantRain && !emergencyWilting && !isMaturityOrHarvest) {
    return {
      status: "Rainfall Expected – Postpone Irrigation",
      shouldIrrigate: false,
      waterloggingRisk: false,
      drainageRequired: forecast24h >= 25,
      recommendedDepthMm: 0,
      litresPerAcre: 0,
      totalLitres: 0,
      dripRuntimeMinutes: 0,
      nextCheckHours: 24,
      explanation: `Postpone irrigation for 24–48 hours. Forecast indicates ${forecast24h.toFixed(
        1
      )} mm of upcoming rain in the next 24h (${forecast72h.toFixed(
        1
      )} mm over 3 days). Note: forecast rain has NOT yet fallen in your field (current moisture is ${soilMoisture.toFixed(
        0
      )}%), so verify actual rainfall tomorrow and irrigate if rain misses your village.`,
      actionSteps: [
        "Delay drip/pump run for 24 hours to save water, electricity, and avoid post-rain waterlogging.",
        "Record actual rainfall received on your farm tomorrow in the Observation Log below.",
        `If actual rain is less than 8 mm and moisture drops below ${soilNorms.refillThresholdPct}%, resume a light irrigation cycle.`,
      ],
      fieldMoistureSummary,
      forecastSummary,
      scheduledOverrideNote,
    };
  }

  // -------------------------------------------------------------------------
  // 4. IRRIGATION NOT REQUIRED (Maturity / Comfortable Moisture Buffer)
  // -------------------------------------------------------------------------
  if (isMaturityOrHarvest && soilMoisture >= 25) {
    return {
      status: "Irrigation Not Required",
      shouldIrrigate: false,
      waterloggingRisk: false,
      drainageRequired: false,
      recommendedDepthMm: 0,
      litresPerAcre: 0,
      totalLitres: 0,
      dripRuntimeMinutes: 0,
      nextCheckHours: 48,
      explanation: `${input.cropType} is in the ${input.growthStage} stage where soil moisture (${soilMoisture.toFixed(
        0
      )}%) is already adequate. Stopping or minimizing irrigation now improves grain/fruit quality, sugar/oil content, and safe harvesting.`,
      actionSteps: [
        "Allow gradual field dry-down before harvest unless severe leaf wilting appears.",
        "Keep drainage channels clear ahead of harvest.",
      ],
      fieldMoistureSummary,
      forecastSummary,
      scheduledOverrideNote,
    };
  }

  if (soilMoisture >= soilNorms.refillThresholdPct && observedRain >= 5) {
    return {
      status: "Irrigation Not Required",
      shouldIrrigate: false,
      waterloggingRisk: false,
      drainageRequired: false,
      recommendedDepthMm: 0,
      litresPerAcre: 0,
      totalLitres: 0,
      dripRuntimeMinutes: 0,
      nextCheckHours: 24,
      explanation: `Current soil moisture (${soilMoisture.toFixed(
        0
      )}%) aided by ${observedRain.toFixed(
        1
      )} mm recent rainfall stays above the ${soilNorms.refillThresholdPct}% refill trigger for ${input.soilType}. Irrigation is not needed right now${
        scheduledDue ? ", overriding the scheduled calendar date" : ""
      }.`,
      actionSteps: [
        "Skip irrigation today and inspect crop leaves around midday tomorrow.",
        "Only irrigate once soil moisture drops below the refill threshold or leaves show early afternoon curling.",
      ],
      fieldMoistureSummary,
      forecastSummary,
      scheduledOverrideNote,
    };
  }

  // Also check if moisture is moderately okay (between refill and sufficient) with low heat & light recent rain
  if (soilMoisture >= soilNorms.refillThresholdPct + 6 && tempC < 32 && forecast24h >= 5) {
    return {
      status: "Irrigation Not Required",
      shouldIrrigate: false,
      waterloggingRisk: false,
      drainageRequired: false,
      recommendedDepthMm: 0,
      litresPerAcre: 0,
      totalLitres: 0,
      dripRuntimeMinutes: 0,
      nextCheckHours: 24,
      explanation: `Soil moisture (${soilMoisture.toFixed(
        0
      )}%) remains comfortably above the ${soilNorms.refillThresholdPct}% stress threshold under mild ${tempC.toFixed(
        0
      )}°C weather, with ${forecast24h.toFixed(1)} mm light rain possible.`,
      actionSteps: [
        "Hold pump operation for 24 hours and re-evaluate soil moisture tomorrow.",
      ],
      fieldMoistureSummary,
      forecastSummary,
      scheduledOverrideNote,
    };
  }

  // -------------------------------------------------------------------------
  // 5. IRRIGATION REQUIRED
  // -------------------------------------------------------------------------
  const baseDailyMm = getCropDailyMm(input.cropType, input.growthStage);
  const tempMultiplier = tempC >= 35 ? 1.2 : tempC <= 22 ? 0.85 : 1.0;
  const deficitRatio = Math.max(
    0.5,
    (soilNorms.sufficientThresholdPct - soilMoisture) /
      Math.max(10, soilNorms.sufficientThresholdPct - 15)
  );
  // Irrigation depth for a 2–3 day cycle minus any light observed rainfall
  const grossMm = Math.max(
    4,
    Math.round(baseDailyMm * 2.2 * tempMultiplier * Math.min(1.35, deficitRatio) - observedRain * 0.6)
  );
  // 1 mm over 1 acre (4,046.86 m²) = 4,047 litres
  const litresPerAcre = Math.round(grossMm * 4047);
  const totalLitres = Math.round(litresPerAcre * acreage);
  const dripRuntimeMinutes = Math.round((totalLitres / dripFlowLph) * 60);

  const stageNote =
    input.growthStage.toLowerCase().includes("flower") ||
    input.growthStage.toLowerCase().includes("fruit")
      ? `${input.growthStage} is moisture-critical — delaying water now directly reduces yield.`
      : `Low soil moisture requires replenishment for healthy ${input.growthStage} growth.`;

  const forecastReminder =
    forecast24h > 0 && forecast24h < 12
      ? ` Light forecast rain (${forecast24h.toFixed(1)} mm) is insufficient to refill the root zone.`
      : " No significant rainfall is expected in the next 24 hours.";

  return {
    status: "Irrigation Required",
    shouldIrrigate: true,
    waterloggingRisk: false,
    drainageRequired: false,
    recommendedDepthMm: grossMm,
    litresPerAcre,
    totalLitres,
    dripRuntimeMinutes,
    nextCheckHours: input.soilType.toLowerCase().includes("sand") ? 24 : 48,
    explanation: `Irrigate now (${grossMm} mm ≈ ${totalLitres.toLocaleString()} L for ${acreage} acre). Observed rainfall (${observedRain.toFixed(
      1
    )} mm) is insufficient and soil moisture (${soilMoisture.toFixed(
      0
    )}%) has fallen below the ${soilNorms.refillThresholdPct}% threshold for ${
      input.soilType
    }. ${stageNote}${forecastReminder}`,
    actionSteps: [
      `Run drip system for ~${dripRuntimeMinutes} minutes (${(dripRuntimeMinutes / 60).toFixed(
        1
      )} hrs) during early morning (5:30–8:30 AM) or evening to cut evaporation.`,
      `Target ${litresPerAcre.toLocaleString()} L/acre across ${input.cropType} root zone.`,
      "Log this irrigation cycle below so future recommendations reflect field water applied.",
    ],
    fieldMoistureSummary,
    forecastSummary,
    scheduledOverrideNote,
  };
}

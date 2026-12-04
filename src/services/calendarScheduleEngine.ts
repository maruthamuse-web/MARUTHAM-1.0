import {
  ADDITIONAL_CALENDAR_CROPS,
  CROP_CALENDAR_TEMPLATES,
  DISTRICT_CROP_MAPPINGS,
} from "../data/cropCalendarCatalog";
import { CURATED_CROP_CATALOG } from "../data/curatedAgriCatalog";
import type {
  CalendarActivityCategory,
  CalendarActivityTemplateItem,
  CropActivityRecord,
  CropCalendarTemplate,
  CropCatalogItem,
  CropGrowthStage,
  FarmerCropRecord,
  FarmerReminderRecord,
  WeatherRecord,
} from "../types/marutham";

export function addDaysToIsoDate(baseIsoDate: string, deltaDays: number): string {
  const clean = (baseIsoDate || "").slice(0, 10);
  const parts = clean.split("-").map(Number);
  const dt =
    parts.length === 3 && !parts.some(Number.isNaN)
      ? new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]))
      : new Date();
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function normalizeCropKey(name: string): string {
  return name.toLowerCase().split("(")[0].trim();
}

export function isSameCropName(a: string, b: string): boolean {
  const na = normalizeCropKey(a);
  const nb = normalizeCropKey(b);
  return (
    a.toLowerCase() === b.toLowerCase() ||
    na === nb ||
    (na.length > 2 && nb.includes(na)) ||
    (nb.length > 2 && na.includes(nb))
  );
}

function makeDeterministicActivityId(farmerCropId: string, stepId: string): string {
  const safeCrop = farmerCropId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 68);
  const safeStep = stepId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48);
  return `act-${safeCrop}-${safeStep}`;
}

function makeDeterministicReminderId(activityId: string): string {
  const safeAct = activityId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 118);
  return `rem-${safeAct}`;
}

export function synthesizeTemplateFromCatalog(
  cropName: string,
  catalog: Array<Omit<CropCatalogItem, "updatedAt">> = []
): Omit<CropCalendarTemplate, "updatedAt"> {
  const allCatalog = [...catalog, ...CURATED_CROP_CATALOG, ...ADDITIONAL_CALENDAR_CROPS];
  const matched = allCatalog.find((c) => isSameCropName(c.cropName, cropName));
  const duration = matched?.growingDurationDays || 120;
  const vegEnd = Math.round(duration * 0.42);
  const flowerDay = Math.round(duration * 0.62);
  const podDay = Math.round(duration * 0.8);

  const steps: CalendarActivityTemplateItem[] = [
    {
      stepId: "syn-1",
      activityName: `Land Preparation & Basal FYM for ${matched?.cropName || cropName}`,
      category: "land_preparation",
      dayOffsetStart: -10,
      dayOffsetEnd: -3,
      growthStage: "Land Preparation",
      explanation: `Prepares fine tilth and moisture retention aligned with ${matched?.soilRequirements || "regional soil requirements"}.`,
      instructions: matched?.cultivationGuidance || "Plough field, incorporate well-rotted FYM/compost, and level bunds for drainage.",
      priority: "High",
      weatherSensitive: false,
      weatherRiskType: "none",
    },
    {
      stepId: "syn-2",
      activityName: "Seed Selection, Treatment & Sowing",
      category: "sowing",
      dayOffsetStart: 0,
      dayOffsetEnd: 2,
      growthStage: "Sowing / Planting",
      explanation: "Ensures uniform plant stand and early protection against soil-borne pathogens.",
      instructions: `Use certified regional variety suited to ${matched?.suitableSeasons.join("/") || "current"} season. Ensure proper seed spacing.`,
      priority: "Critical",
      weatherSensitive: true,
      weatherRiskType: "rain",
    },
    {
      stepId: "syn-3",
      activityName: "Germination Check & Moisture Irrigation",
      category: "irrigation",
      dayOffsetStart: 8,
      dayOffsetEnd: 12,
      growthStage: "Germination",
      explanation: "Confirms uniform emergence and allows timely gap filling within 10–12 DAS.",
      instructions: `${matched?.waterRequirements || "Maintain uniform root-zone moisture without waterlogging."} Gap-fill sparse patches.`,
      priority: "High",
      weatherSensitive: true,
      weatherRiskType: "dry",
    },
    {
      stepId: "syn-4",
      activityName: "First Weeding & Inter-cultivation",
      category: "weed_management",
      dayOffsetStart: 20,
      dayOffsetEnd: 26,
      growthStage: "Vegetative",
      explanation: "Removes early weed competition during the critical establishment window.",
      instructions: "Carry out hand weeding or shallow inter-cultivation when field soil is workable.",
      priority: "High",
      weatherSensitive: true,
      weatherRiskType: "rain",
    },
    {
      stepId: "syn-5",
      activityName: "Top-Dressing & Nutrient Management",
      category: "fertilization",
      dayOffsetStart: Math.max(25, Math.round(vegEnd * 0.75)),
      dayOffsetEnd: Math.max(30, Math.round(vegEnd * 0.85)),
      growthStage: "Vegetative",
      explanation: "Supplies peak vegetative growth nutrients based on soil health guidance.",
      instructions: matched?.fertilizerGuidance || "Apply soil-test guided NPK top dressing when soil has light moisture.",
      priority: "High",
      weatherSensitive: true,
      weatherRiskType: "rain",
    },
    {
      stepId: "syn-6",
      activityName: "Flowering Stage Pest & Disease Monitoring",
      category: "pest_monitoring",
      dayOffsetStart: flowerDay,
      dayOffsetEnd: flowerDay + 5,
      growthStage: "Flowering",
      explanation: "Protects blossoms and pollination under humid or warm spells.",
      instructions: "Inspect undersides of leaves and flower buds weekly; use sticky/pheromone traps and KVK-recommended IPM.",
      priority: "High",
      weatherSensitive: true,
      weatherRiskType: "wind",
    },
    {
      stepId: "syn-7",
      activityName: "Critical Pod / Grain Filling Irrigation Check",
      category: "irrigation",
      dayOffsetStart: podDay,
      dayOffsetEnd: podDay + 4,
      growthStage: "Fruiting / Grain Fill",
      explanation: "Moisture stress during grain/fruit filling lowers seed weight.",
      instructions: "Provide light supplemental irrigation if rainfall is insufficient during grain/fruit filling.",
      priority: "High",
      weatherSensitive: true,
      weatherRiskType: "dry",
    },
    {
      stepId: "syn-8",
      activityName: "Physiological Maturity & Harvest Operations",
      category: "harvesting",
      dayOffsetStart: Math.max(duration - 7, podDay + 12),
      dayOffsetEnd: duration,
      growthStage: "Maturity",
      explanation: "Harvesting at physiological maturity minimizes shattering and storage spoilage.",
      instructions: "Stop irrigation 7–10 days before harvest, dry produce to safe moisture level, and store in clean gunny/hermetic bags.",
      priority: "Critical",
      weatherSensitive: true,
      weatherRiskType: "rain",
    },
  ];

  return {
    id: `tpl-syn-${normalizeCropKey(cropName).replace(/[^a-z0-9]/g, "-")}`,
    cropId: matched?.id || `cat-crop-${normalizeCropKey(cropName).replace(/[^a-z0-9]/g, "-")}`,
    cropName: matched?.cropName || cropName,
    applicableStates: ["All India"],
    applicableDistricts: [],
    season: matched?.suitableSeasons[0] || "Kharif",
    durationDays: duration,
    steps,
    officialSource: matched?.officialSource || matched?.officialResourceName || "ICAR / State Agriculture University Package of Practices",
    lastVerifiedDate: matched?.lastVerifiedDate || "2026-11-01",
    status: "published",
  };
}

export function findMatchingCalendarTemplate(
  cropName: string,
  state: string,
  district: string,
  templates: Array<Omit<CropCalendarTemplate, "updatedAt">> = [],
  catalog: Array<Omit<CropCatalogItem, "updatedAt">> = []
): Omit<CropCalendarTemplate, "updatedAt"> {
  const pool = (templates.length > 0 ? templates : CROP_CALENDAR_TEMPLATES).filter(
    (t) => t.status !== "archived"
  );
  const cropMatches = pool.filter((t) => isSameCropName(t.cropName, cropName));

  if (cropMatches.length > 0) {
    const distMatch = cropMatches.find((t) =>
      t.applicableDistricts.some((d) => d.toLowerCase() === district.toLowerCase())
    );
    if (distMatch) return distMatch;

    const stateMatch = cropMatches.find((t) =>
      t.applicableStates.some((s) => s.toLowerCase() === state.toLowerCase())
    );
    if (stateMatch) return stateMatch;

    return cropMatches[0];
  }

  return synthesizeTemplateFromCatalog(cropName, catalog);
}

export function buildScheduleForCrop(params: {
  ownerUid: string;
  farmerCropId: string;
  cropName: string;
  state: string;
  district: string;
  plantingDate: string;
  soilType?: string;
  irrigationType?: string;
  templates?: Array<Omit<CropCalendarTemplate, "updatedAt">>;
  catalog?: Array<Omit<CropCatalogItem, "updatedAt">>;
}): {
  template: Omit<CropCalendarTemplate, "updatedAt">;
  expectedHarvestDate: string;
  activities: CropActivityRecord[];
} {
  const template = findMatchingCalendarTemplate(
    params.cropName,
    params.state,
    params.district,
    params.templates,
    params.catalog
  );
  const nowIso = new Date().toISOString();
  const plantingIso = (params.plantingDate || getTodayIsoDate()).slice(0, 10);
  const expectedHarvestDate = addDaysToIsoDate(plantingIso, template.durationDays);

  const distGuidance = DISTRICT_CROP_MAPPINGS.find(
    (d) =>
      d.state.toLowerCase() === params.state.toLowerCase() &&
      d.district.toLowerCase() === params.district.toLowerCase()
  );

  const soilTail =
    params.soilType && !params.soilType.toLowerCase().includes("not sure")
      ? ` Soil context (${params.soilType}): adjust tillage & drainage accordingly.`
      : "";
  const waterTail = params.irrigationType
    ? ` Irrigation method (${params.irrigationType}): schedule water cycles during cool morning/evening hours.`
    : "";

  const activities: CropActivityRecord[] = template.steps.map((step, idx) => {
    const scheduledDate = addDaysToIsoDate(plantingIso, step.dayOffsetStart);
    const scheduledEndDate = addDaysToIsoDate(
      plantingIso,
      Math.max(step.dayOffsetStart, step.dayOffsetEnd)
    );
    const districtHint =
      idx === 1 && distGuidance?.sowingWindowNotes
        ? ` [${params.district} Note: ${distGuidance.sowingWindowNotes}]`
        : "";
    const extraTail =
      step.category === "irrigation"
        ? waterTail
        : step.category === "land_preparation"
        ? soilTail
        : "";

    return {
      id: makeDeterministicActivityId(params.farmerCropId, step.stepId),
      ownerUid: params.ownerUid,
      farmerCropId: params.farmerCropId,
      cropName: params.cropName,
      state: params.state,
      district: params.district,
      activityName: step.activityName,
      category: step.category,
      growthStage: step.growthStage,
      scheduledDate,
      scheduledEndDate,
      explanation: step.explanation,
      instructions: `${step.instructions}${districtHint}${extraTail}`.slice(0, 980),
      priority: step.priority,
      status: "pending",
      reminderEnabled: true,
      weatherSensitive: Boolean(step.weatherSensitive),
      weatherRiskType: step.weatherRiskType || "none",
      completedAt: "",
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  });

  return {
    template,
    expectedHarvestDate,
    activities,
  };
}

function mapActivityCategoryToReminderType(
  category: CalendarActivityCategory
): FarmerReminderRecord["reminderType"] {
  switch (category) {
    case "irrigation":
      return "irrigation";
    case "fertilization":
      return "fertilizer";
    case "pest_monitoring":
      return "pest_monitoring";
    case "weed_management":
      return "weed_management";
    case "harvesting":
    case "post_harvest":
      return "harvesting";
    default:
      return "crop_inspection";
  }
}

export function generateRemindersFromActivities(
  activities: CropActivityRecord[]
): FarmerReminderRecord[] {
  const nowIso = new Date().toISOString();
  return activities
    .filter((act) => act.reminderEnabled)
    .map((act) => ({
      id: makeDeterministicReminderId(act.id),
      ownerUid: act.ownerUid,
      farmerCropId: act.farmerCropId,
      activityId: act.id,
      cropName: act.cropName,
      reminderType: mapActivityCategoryToReminderType(act.category),
      title: `${act.cropName}: ${act.activityName}`,
      message: act.instructions.slice(0, 560),
      dueDate: act.scheduledDate,
      priority: act.priority,
      status: act.status === "completed" ? "completed" : "pending",
      snoozedUntil: "",
      createdAt: nowIso,
      updatedAt: nowIso,
    }));
}

export interface WeatherConflictSuggestion {
  activity: CropActivityRecord;
  riskLabel: string;
  reason: string;
  currentScheduledDate: string;
  proposedScheduledDate: string;
  proposedEndDate: string;
}

export function evaluateWeatherImpactOnActivities(
  activities: CropActivityRecord[],
  weather: WeatherRecord | null
): WeatherConflictSuggestion[] {
  if (!weather) return [];
  const today = getTodayIsoDate();
  const horizonEnd = addDaysToIsoDate(today, 5);
  const suggestions: WeatherConflictSuggestion[] = [];

  const heavyRain =
    weather.advisoryAlertType === "heavy_rain" ||
    weather.rainTodayMm >= 25 ||
    weather.rain7DayMm >= 90;
  const highWind = weather.advisoryAlertType === "high_wind" || weather.windKmh >= 35;
  const drySpell =
    weather.advisoryAlertType === "dry_spell" ||
    (weather.rain7DayMm < 5 && weather.temperatureC >= 35);

  for (const act of activities) {
    if (act.status !== "pending" || !act.weatherSensitive) continue;
    if (act.scheduledDate < today || act.scheduledDate > horizonEnd) continue;

    if (
      heavyRain &&
      (act.weatherRiskType === "rain" ||
        act.category === "fertilization" ||
        act.category === "pest_monitoring" ||
        act.category === "sowing" ||
        act.category === "harvesting")
    ) {
      const span = Math.max(
        0,
        Math.round(
          (new Date(act.scheduledEndDate).getTime() - new Date(act.scheduledDate).getTime()) /
            86400000
        ) || 0
      );
      const proposedStart = addDaysToIsoDate(act.scheduledDate, 2);
      suggestions.push({
        activity: act,
        riskLabel: "Heavy Rain Advisory",
        reason: `Open-Meteo forecasts ~${weather.rain7DayMm.toFixed(1)} mm 7-day rain (${weather.rainTodayMm.toFixed(1)} mm today) in ${weather.district}. Deferring avoids fertilizer runoff, wash-off, or wet harvest loss.`,
        currentScheduledDate: act.scheduledDate,
        proposedScheduledDate: proposedStart,
        proposedEndDate: addDaysToIsoDate(proposedStart, span),
      });
      continue;
    }

    if (highWind && (act.weatherRiskType === "wind" || act.category === "pest_monitoring")) {
      const span = Math.max(
        0,
        Math.round(
          (new Date(act.scheduledEndDate).getTime() - new Date(act.scheduledDate).getTime()) /
            86400000
        ) || 0
      );
      const proposedStart = addDaysToIsoDate(act.scheduledDate, 2);
      suggestions.push({
        activity: act,
        riskLabel: "High Wind Advisory",
        reason: `Winds around ${weather.windKmh} km/h can cause spray drift or crop lodging. Confirm rescheduling to calmer days.`,
        currentScheduledDate: act.scheduledDate,
        proposedScheduledDate: proposedStart,
        proposedEndDate: addDaysToIsoDate(proposedStart, span),
      });
      continue;
    }

    if (drySpell && (act.weatherRiskType === "dry" || act.category === "irrigation")) {
      suggestions.push({
        activity: act,
        riskLabel: "Dry Spell Heat Alert",
        reason: `Warm conditions (${weather.temperatureC}°C, ${weather.rain7DayMm.toFixed(1)} mm 7-day rain) require prioritizing root-zone moisture today morning/evening rather than delaying.`,
        currentScheduledDate: act.scheduledDate,
        proposedScheduledDate: today,
        proposedEndDate: addDaysToIsoDate(today, 1),
      });
    }
  }

  return suggestions;
}

export function computeCropGrowthProgress(
  crop: FarmerCropRecord,
  cropActivities: CropActivityRecord[]
): {
  percentComplete: number;
  completedTasks: number;
  totalTasks: number;
  daysElapsed: number;
  totalDays: number;
  nextActivity: CropActivityRecord | null;
  currentEstimatedStage: CropGrowthStage;
} {
  const today = getTodayIsoDate();
  const plantMs = new Date(`${(crop.plantingDate || today).slice(0, 10)}T00:00:00Z`).getTime();
  const harvestMs = new Date(
    `${(crop.expectedHarvestDate || addDaysToIsoDate(crop.plantingDate || today, 120)).slice(0, 10)}T00:00:00Z`
  ).getTime();
  const todayMs = new Date(`${today}T00:00:00Z`).getTime();

  const totalDays = Math.max(1, Math.round((harvestMs - plantMs) / 86400000));
  const daysElapsed = Math.max(0, Math.min(totalDays, Math.round((todayMs - plantMs) / 86400000)));
  const timePct = Math.round((daysElapsed / totalDays) * 100);

  const totalTasks = cropActivities.length;
  const completedTasks = cropActivities.filter((a) => a.status === "completed").length;
  const taskPct = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : timePct;

  const percentComplete =
    crop.status === "harvested" || crop.growthStage === "Harvested"
      ? 100
      : totalTasks > 0
      ? Math.round(timePct * 0.55 + taskPct * 0.45)
      : timePct;

  const nextActivity =
    cropActivities
      .filter((a) => a.status === "pending")
      .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))[0] || null;

  let currentEstimatedStage: CropGrowthStage = crop.growthStage || "Vegetative";
  if (crop.status === "harvested") {
    currentEstimatedStage = "Harvested";
  } else if (percentComplete < 10) {
    currentEstimatedStage = "Sowing / Planting";
  } else if (percentComplete < 25) {
    currentEstimatedStage = "Germination";
  } else if (percentComplete < 55) {
    currentEstimatedStage = "Vegetative";
  } else if (percentComplete < 75) {
    currentEstimatedStage = "Flowering";
  } else if (percentComplete < 92) {
    currentEstimatedStage = "Fruiting / Grain Fill";
  } else {
    currentEstimatedStage = "Maturity";
  }

  return {
    percentComplete: Math.max(0, Math.min(100, percentComplete)),
    completedTasks,
    totalTasks,
    daysElapsed,
    totalDays,
    nextActivity,
    currentEstimatedStage,
  };
}

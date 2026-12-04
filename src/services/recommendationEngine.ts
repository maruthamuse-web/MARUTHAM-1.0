import {
  ADDITIONAL_CALENDAR_CROPS,
  ALL_STATE_CROP_MAPPINGS,
  DISTRICT_CROP_MAPPINGS,
} from "../data/cropCalendarCatalog";
import { CURATED_CROP_CATALOG, CURATED_CROP_RECOMMENDATIONS } from "../data/curatedAgriCatalog";
import { findDistrictGeo, inferCurrentAgriSeason } from "../data/indiaLocations";
import type {
  CropCatalogItem,
  CropRecommendationRule,
  DistrictCropMapping,
  StateCropMapping,
} from "../types/marutham";

export interface CropRecommendationContext {
  state: string;
  district: string;
  season?: "Kharif" | "Rabi" | "Zaid" | "All";
  soilType?: string;
  irrigationAvailability?: string;
  liveTempC?: number | null;
  liveRainMm7Day?: number | null;
  liveHumidity?: number | null;
}

export interface EvaluatedCropRecommendation {
  ruleId: string;
  crop: CropCatalogItem;
  suitabilityScore: number;
  suitabilityBand: "High Suitability" | "Moderate Suitability" | "Conditional";
  whySuitable: string[];
  cautionNotes: string[];
  matchedDistrict: boolean;
  matchedSeason: boolean;
  matchedSoil: boolean;
  matchedWater: boolean;
}

export function mergeFullCuratedCatalog(catalogRows: CropCatalogItem[] = []): CropCatalogItem[] {
  const now = new Date().toISOString();
  const baseMerged: CropCatalogItem[] = [];
  const seen = new Set<string>();

  for (const row of catalogRows) {
    if (row.status === "archived") continue;
    const key = row.id || row.cropName.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      baseMerged.push(row);
    }
  }

  for (const item of [...CURATED_CROP_CATALOG, ...ADDITIONAL_CALENDAR_CROPS]) {
    const byName = baseMerged.some(
      (c) => c.cropName.toLowerCase() === item.cropName.toLowerCase()
    );
    if (!seen.has(item.id) && !byName) {
      seen.add(item.id);
      baseMerged.push({ ...item, updatedAt: now });
    }
  }
  return baseMerged;
}

function hydrateRules(ruleRows: CropRecommendationRule[]): CropRecommendationRule[] {
  if (ruleRows.length > 0) return ruleRows;
  const now = new Date().toISOString();
  return CURATED_CROP_RECOMMENDATIONS.map((r) => ({ ...r, updatedAt: now }));
}

function matchesCropName(a: string, b: string): boolean {
  const normA = a.toLowerCase().split("(")[0].trim();
  const normB = b.toLowerCase().split("(")[0].trim();
  return normA === normB || a.toLowerCase() === b.toLowerCase();
}

export function evaluateDistrictCropRecommendations(
  ctx: CropRecommendationContext,
  catalogRows: CropCatalogItem[] = [],
  ruleRows: CropRecommendationRule[] = [],
  districtMappingRows: DistrictCropMapping[] = [],
  stateMappingRows: StateCropMapping[] = []
): EvaluatedCropRecommendation[] {
  const catalog = mergeFullCuratedCatalog(catalogRows);
  const rules = hydrateRules(ruleRows);
  const geo = findDistrictGeo(ctx.state, ctx.district);
  const activeSeason =
    ctx.season && ctx.season !== "All" ? ctx.season : inferCurrentAgriSeason();

  const effectiveDistrictMappings: Array<Omit<DistrictCropMapping, "updatedAt">> =
    districtMappingRows.length > 0 ? districtMappingRows : DISTRICT_CROP_MAPPINGS;
  const effectiveStateMappings: Array<Omit<StateCropMapping, "updatedAt">> =
    stateMappingRows.length > 0 ? stateMappingRows : ALL_STATE_CROP_MAPPINGS;

  const districtEntry = effectiveDistrictMappings.find(
    (d) =>
      d.state.toLowerCase() === geo.state.toLowerCase() &&
      d.district.toLowerCase() === geo.name.toLowerCase()
  );
  const stateEntry = effectiveStateMappings.find(
    (s) => s.state.toLowerCase() === geo.state.toLowerCase()
  );

  const stateRules = rules.filter(
    (r) => r.state.toLowerCase() === geo.state.toLowerCase()
  );

  // Build candidate rules from explicit state rules plus district/state crop mappings for all 28 States + 8 UTs
  const candidateRules: CropRecommendationRule[] = [...stateRules];
  const mappedCropNames = Array.from(
    new Set([
      ...(districtEntry?.suitableCrops || []),
      ...(stateEntry?.crops || []),
    ])
  );

  for (const cropLabel of mappedCropNames) {
    const isAlreadyInStateRules = candidateRules.some((r) =>
      matchesCropName(r.cropName, cropLabel)
    );
    if (isAlreadyInStateRules) continue;
    const catMatch = catalog.find((c) => matchesCropName(c.cropName, cropLabel));
    if (!catMatch) continue;
    candidateRules.push({
      id: `dyn-${geo.state.toLowerCase().replace(/[^a-z0-9]/g, "-")}-${catMatch.id}`,
      cropId: catMatch.id,
      cropName: catMatch.cropName,
      state: geo.state,
      districts: districtEntry ? [geo.name] : [geo.name],
      agroClimaticZones: [geo.agroClimaticZone],
      seasons: catMatch.suitableSeasons,
      soilTypes: geo.dominantSoils,
      waterAvailability: [catMatch.waterRequirements],
      minRainfallMm: 350,
      maxRainfallMm: 3200,
      suitabilitySummary:
        districtEntry?.soilAndIrrigationNotes ||
        stateEntry?.agroClimaticSummary ||
        `${catMatch.cropName} aligns with ${geo.state} regional cropping seasons (${stateEntry?.seasonsSummary || catMatch.suitableSeasons.join(", ")}).`,
      districtSpecificNote:
        districtEntry?.sowingWindowNotes ||
        `Source: ${districtEntry?.officialSource || stateEntry?.officialSource || catMatch.officialSource || "ICAR / State Agriculture Dept."}`,
      priorityWeight: districtEntry?.suitableCrops.some((s) => matchesCropName(s, catMatch.cropName))
        ? 90
        : 78,
      updatedAt: new Date().toISOString(),
    });
  }

  const finalRules =
    candidateRules.length > 0
      ? candidateRules
      : rules.filter((r) => r.seasons.includes(activeSeason));

  const scored: EvaluatedCropRecommendation[] = [];

  for (const rule of finalRules) {
    const crop = catalog.find(
      (c) =>
        c.id === rule.cropId ||
        matchesCropName(c.cropName, rule.cropName)
    );
    if (!crop) continue;

    // Respect explicit district agro-climatic exclusions (e.g., Coffee excluded in Mandya; Tea excluded in Barpeta)
    const isExcludedInDistrict = Boolean(
      districtEntry?.excludedOrLimitedCrops.some((ex) =>
        matchesCropName(ex, crop.cropName)
      )
    );
    if (isExcludedInDistrict) continue;

    const whySuitable: string[] = [];
    const cautionNotes: string[] = [];
    let score = Math.round((rule.priorityWeight || 75) * 0.45);

    const districtInMapping = Boolean(
      districtEntry?.suitableCrops.some((sc) => matchesCropName(sc, crop.cropName))
    );
    const districtExact =
      districtInMapping ||
      rule.districts.some((d) => d.toLowerCase() === geo.name.toLowerCase());
    const zoneMatch = (rule.agroClimaticZones || []).some((z) =>
      geo.agroClimaticZone.toLowerCase().includes(z.toLowerCase())
    );

    if (districtExact) {
      score += 22;
      whySuitable.push(
        `${geo.name} (${geo.agroClimaticZone}) is a well-matched agro-climatic district for ${crop.cropName}.`
      );
    } else if (zoneMatch) {
      score += 12;
      whySuitable.push(
        `Compatible with ${geo.agroClimaticZone} agro-climatic conditions in ${geo.state}.`
      );
    } else {
      cautionNotes.push(
        `${crop.cropName} is grown in specific districts of ${geo.state} (${rule.districts.slice(0, 3).join(", ")}); verify micro-climate suitability at your block Krishi Kendra.`
      );
    }

    const seasonMatch =
      ctx.season === "All" ||
      rule.seasons.includes(activeSeason) ||
      crop.suitableSeasons.includes("Perennial");

    if (seasonMatch) {
      score += 15;
      whySuitable.push(
        `Fits the ${ctx.season === "All" ? crop.suitableSeasons.join(" / ") : activeSeason} agricultural window.`
      );
    } else {
      score -= 10;
      cautionNotes.push(
        `Typically sown in ${rule.seasons.join(" / ")} rather than ${activeSeason}.`
      );
    }

    const userSoil = (ctx.soilType || "").trim();
    const soilNeutral =
      !userSoil || userSoil.toLowerCase().includes("not sure");
    const soilMatch =
      soilNeutral ||
      rule.soilTypes.some((s) =>
        s.toLowerCase().includes(userSoil.toLowerCase().split(" ")[0])
      );

    if (soilNeutral) {
      score += 6;
      whySuitable.push(
        `District soils (${geo.dominantSoils.join(", ")}) generally align with ${crop.cropName} needs.`
      );
    } else if (soilMatch) {
      score += 12;
      whySuitable.push(`Compatible with your reported ${userSoil}.`);
    } else {
      score -= 8;
      cautionNotes.push(
        `Prefers ${crop.soilRequirements}; your reported soil (${userSoil}) may need organic amendment or drainage.`
      );
    }

    const userWater = (ctx.irrigationAvailability || "").trim();
    const waterNeutral = !userWater;
    const waterMatch =
      waterNeutral ||
      rule.waterAvailability.some((w) =>
        w.toLowerCase().includes(userWater.toLowerCase().split(" ")[0])
      );

    if (waterMatch && !waterNeutral) {
      score += 10;
      whySuitable.push(`Matches your ${userWater} water availability.`);
    } else if (!waterMatch) {
      score -= 12;
      cautionNotes.push(
        `Check water supply carefully: ${crop.cropName} requires ${crop.waterRequirements}`
      );
    }

    // Rainfall & live Open-Meteo checks
    if (
      geo.typicalAnnualRainfallMm >= rule.minRainfallMm &&
      geo.typicalAnnualRainfallMm <= rule.maxRainfallMm
    ) {
      score += 6;
    } else if (geo.typicalAnnualRainfallMm < rule.minRainfallMm) {
      cautionNotes.push(
        `Average annual rainfall in ${geo.name} (~${geo.typicalAnnualRainfallMm} mm) is below ideal; supplemental irrigation is advised.`
      );
    }

    if (typeof ctx.liveTempC === "number") {
      if (ctx.liveTempC > 38) {
        cautionNotes.push(
          `Current high heat (${ctx.liveTempC}°C) calls for morning sowing or mulching to protect moisture.`
        );
      } else if (ctx.liveTempC < 12 && crop.cropName.includes("Paddy")) {
        cautionNotes.push(
          `Cool current temperature (${ctx.liveTempC}°C) can slow paddy germination; delay nursery until mild warmth.`
        );
      } else {
        whySuitable.push(
          `Current local weather (~${ctx.liveTempC}°C${
            typeof ctx.liveHumidity === "number" ? `, ${ctx.liveHumidity}% humidity` : ""
          }) is workable for field operations.`
        );
      }
    }

    if (typeof ctx.liveRainMm7Day === "number" && ctx.liveRainMm7Day > 60) {
      whySuitable.push(
        `7-day forecast shows ${ctx.liveRainMm7Day.toFixed(1)} mm rainfall — plan bund drainage for upland crops.`
      );
    }

    if (rule.districtSpecificNote) {
      whySuitable.push(rule.districtSpecificNote);
    }

    const clampedScore = Math.max(25, Math.min(99, score));
    const suitabilityBand: EvaluatedCropRecommendation["suitabilityBand"] =
      clampedScore >= 78 && districtExact
        ? "High Suitability"
        : clampedScore >= 58
        ? "Moderate Suitability"
        : "Conditional";

    scored.push({
      ruleId: rule.id,
      crop,
      suitabilityScore: clampedScore,
      suitabilityBand,
      whySuitable: Array.from(new Set(whySuitable)).slice(0, 4),
      cautionNotes: Array.from(new Set(cautionNotes)).slice(0, 3),
      matchedDistrict: districtExact,
      matchedSeason: seasonMatch,
      matchedSoil: soilMatch,
      matchedWater: waterMatch,
    });
  }

  return scored.sort((a, b) => b.suitabilityScore - a.suitabilityScore);
}

import { STATE_DISTRICT_DATA } from "../data/indiaLocations.ts";

export type QuantityUnit = "kg" | "quintal" | "tonne";

export interface NormalizedMandiRecord {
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
}

export interface EvaluatedMandiOption extends NormalizedMandiRecord {
  modalPerKg: number;
  modalPerQuintal: number;
  minPerQuintal: number;
  maxPerQuintal: number;
  distanceKm: number | null;
  distanceKnown: boolean;
  sameState: boolean;
  sameDistrict: boolean;
  estimatedGrossInr: number;
  estimatedMinInr: number;
  estimatedMaxInr: number;
  formulaLabel: string;
  freshness: PriceFreshnessInfo;
}

export interface PriceFreshnessInfo {
  status: "live_today" | "stale" | "reference";
  ageHours: number | null;
  formattedTimestamp: string;
  warningText: string | null;
}

export function quantityToKg(quantity: number, unit: QuantityUnit): number {
  const safeQty = Math.max(0, Number(quantity) || 0);
  if (unit === "quintal") return safeQty * 100;
  if (unit === "tonne") return safeQty * 1000;
  return safeQty;
}

export function rateUnitToKg(unit: string): number {
  const u = (unit || "").trim().toLowerCase();
  if (u.includes("50 kg") || u.includes("50kg")) return 50;
  if (u.includes("tonne") || u === "mt" || u.includes("metric ton")) return 1000;
  if (u.includes("kg")) return 1;
  // Standard Indian APMC quote is per Quintal (100 kg)
  return 100;
}

export function normalizePricePerKg(price: number, rateUnit: string): number {
  const safePrice = Math.max(0, Number(price) || 0);
  const kgFactor = rateUnitToKg(rateUnit);
  return safePrice / kgFactor;
}

export function normalizePricePerQuintal(price: number, rateUnit: string): number {
  return Math.round(normalizePricePerKg(price, rateUnit) * 100);
}

export function computeGrossSellingValue(params: {
  pricePerRateUnit: number;
  rateUnit: string;
  quantity: number;
  quantityUnit: QuantityUnit;
}): number {
  const qtyKg = quantityToKg(params.quantity, params.quantityUnit);
  const perKg = normalizePricePerKg(params.pricePerRateUnit, params.rateUnit);
  return Math.round(qtyKg * perKg);
}

export function findExactDistrictCoordinates(
  stateName?: string,
  districtName?: string
): { lat: number; lon: number; state: string; district: string } | null {
  const cleanDistrict = (districtName || "").trim().toLowerCase();
  if (!cleanDistrict) return null;

  const cleanState = (stateName || "").trim().toLowerCase();
  if (cleanState) {
    const stateKey = Object.keys(STATE_DISTRICT_DATA).find(
      (k) => k.toLowerCase() === cleanState
    );
    if (stateKey) {
      const exact = STATE_DISTRICT_DATA[stateKey].find(
        (d) => d.name.toLowerCase() === cleanDistrict
      );
      if (exact && Number.isFinite(exact.lat) && Number.isFinite(exact.lon)) {
        return {
          lat: exact.lat,
          lon: exact.lon,
          state: exact.state,
          district: exact.name,
        };
      }
      return null;
    }
  }

  for (const list of Object.values(STATE_DISTRICT_DATA)) {
    const found = list.find((d) => d.name.toLowerCase() === cleanDistrict);
    if (found && Number.isFinite(found.lat) && Number.isFinite(found.lon)) {
      return {
        lat: found.lat,
        lon: found.lon,
        state: found.state,
        district: found.name,
      };
    }
  }
  return null;
}

export function computeHaversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371; // Earth radius in km
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function resolveMandiDistanceKm(
  farmerState: string,
  farmerDistrict: string,
  mandiState: string,
  mandiDistrict: string
): number | null {
  const origin = findExactDistrictCoordinates(farmerState, farmerDistrict);
  const dest = findExactDistrictCoordinates(mandiState, mandiDistrict);
  if (!origin || !dest) return null;
  if (
    origin.state.toLowerCase() === dest.state.toLowerCase() &&
    origin.district.toLowerCase() === dest.district.toLowerCase()
  ) {
    return 0;
  }
  return computeHaversineDistanceKm(origin.lat, origin.lon, dest.lat, dest.lon);
}

export function assessPriceFreshness(
  updatedAtIso: string,
  isReferenceFallback: boolean,
  nowMs = Date.now()
): PriceFreshnessInfo {
  const parsed = updatedAtIso ? Date.parse(updatedAtIso) : NaN;
  const validDate = Number.isFinite(parsed);
  const ageHours = validDate ? Math.max(0, Math.round((nowMs - parsed) / 3600000)) : null;

  const formattedTimestamp = validDate
    ? new Date(parsed).toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "Date unavailable";

  if (isReferenceFallback || !validDate) {
    return {
      status: "reference",
      ageHours,
      formattedTimestamp,
      warningText:
        "Reference regional benchmark rate — not today's live APMC auction price. Verify current local mandi rate before transporting produce.",
    };
  }

  if (ageHours !== null && ageHours > 24) {
    return {
      status: "stale",
      ageHours,
      formattedTimestamp,
      warningText: `Last updated ${Math.round(ageHours / 24)} day(s) ago (${formattedTimestamp}). Local auction rates may have changed today.`,
    };
  }

  return {
    status: "live_today",
    ageHours,
    formattedTimestamp,
    warningText: null,
  };
}

export function evaluateMandiOptions(params: {
  records: NormalizedMandiRecord[];
  commodity: string;
  variety?: string;
  quantity: number;
  quantityUnit: QuantityUnit;
  farmerState: string;
  farmerDistrict: string;
}): {
  matchedOptions: EvaluatedMandiOption[];
  sameStateCount: number;
  bestMandi: EvaluatedMandiOption | null;
  minPricePerQuintal: number | null;
  avgPricePerQuintal: number | null;
  maxPricePerQuintal: number | null;
} {
  const cleanCrop = params.commodity.trim().toLowerCase();
  const cleanVariety = (params.variety || "").trim().toLowerCase();
  const safeQty = Math.max(0.01, Number(params.quantity) || 1);

  const cropMatches = params.records.filter((r) => {
    const rCrop = r.commodity.toLowerCase();
    const cropOk = !cleanCrop || rCrop === cleanCrop || rCrop.includes(cleanCrop) || cleanCrop.includes(rCrop);
    if (!cropOk) return false;
    if (cleanVariety && cleanVariety !== "all") {
      return r.variety.toLowerCase().includes(cleanVariety);
    }
    return true;
  });

  const evaluated: EvaluatedMandiOption[] = cropMatches.map((r) => {
    const distanceKm = resolveMandiDistanceKm(
      params.farmerState,
      params.farmerDistrict,
      r.state,
      r.district
    );
    const sameState = r.state.toLowerCase() === params.farmerState.trim().toLowerCase();
    const sameDistrict =
      sameState && r.district.toLowerCase() === params.farmerDistrict.trim().toLowerCase();

    const modalPerKg = normalizePricePerKg(r.modalPrice, r.unit);
    const modalPerQuintal = normalizePricePerQuintal(r.modalPrice, r.unit);
    const minPerQuintal = normalizePricePerQuintal(r.minPrice, r.unit);
    const maxPerQuintal = normalizePricePerQuintal(r.maxPrice, r.unit);

    const estimatedGrossInr = computeGrossSellingValue({
      pricePerRateUnit: r.modalPrice,
      rateUnit: r.unit,
      quantity: safeQty,
      quantityUnit: params.quantityUnit,
    });
    const estimatedMinInr = computeGrossSellingValue({
      pricePerRateUnit: r.minPrice,
      rateUnit: r.unit,
      quantity: safeQty,
      quantityUnit: params.quantityUnit,
    });
    const estimatedMaxInr = computeGrossSellingValue({
      pricePerRateUnit: r.maxPrice,
      rateUnit: r.unit,
      quantity: safeQty,
      quantityUnit: params.quantityUnit,
    });

    const perQtyUnitPrice =
      params.quantityUnit === "kg"
        ? Math.round(modalPerKg * 100) / 100
        : params.quantityUnit === "tonne"
        ? modalPerQuintal * 10
        : modalPerQuintal;

    const unitLabel =
      params.quantityUnit === "kg"
        ? "kg"
        : params.quantityUnit === "tonne"
        ? "tonne"
        : "quintal";

    const formulaLabel = `${safeQty} ${unitLabel} × ₹${perQtyUnitPrice.toLocaleString(
      "en-IN"
    )}/${unitLabel} = ₹${estimatedGrossInr.toLocaleString("en-IN")}`;

    return {
      ...r,
      modalPerKg,
      modalPerQuintal,
      minPerQuintal,
      maxPerQuintal,
      distanceKm,
      distanceKnown: distanceKm !== null,
      sameState,
      sameDistrict,
      estimatedGrossInr,
      estimatedMinInr,
      estimatedMaxInr,
      formulaLabel,
      freshness: assessPriceFreshness(r.updatedAt, r.isReferenceFallback),
    };
  });

  // Sort nearby options first: same district -> known close distance (<250km) & high price -> highest modal
  const sorted = [...evaluated].sort((a, b) => {
    if (a.sameDistrict !== b.sameDistrict) return a.sameDistrict ? -1 : 1;
    if (a.sameState !== b.sameState) return a.sameState ? -1 : 1;
    if (a.distanceKm !== null && b.distanceKm !== null) {
      if (Math.abs(a.distanceKm - b.distanceKm) > 40) {
        return a.distanceKm - b.distanceKm;
      }
    }
    return b.modalPerQuintal - a.modalPerQuintal;
  });

  const sameStateOptions = sorted.filter((o) => o.sameState);
  const pricePool = sameStateOptions.length > 0 ? sameStateOptions : sorted;

  const minPricePerQuintal =
    pricePool.length > 0 ? Math.min(...pricePool.map((p) => p.minPerQuintal)) : null;
  const maxPricePerQuintal =
    pricePool.length > 0 ? Math.max(...pricePool.map((p) => p.maxPerQuintal)) : null;
  const avgPricePerQuintal =
    pricePool.length > 0
      ? Math.round(
          pricePool.reduce((acc, p) => acc + p.modalPerQuintal, 0) / pricePool.length
        )
      : null;

  // Best nearby mandi prioritizes within same state (or nearest 250 km) with highest modal price
  const nearbyPool = sameStateOptions.length > 0
    ? sameStateOptions
    : sorted.filter((o) => o.distanceKm === null || o.distanceKm <= 300);
  const candidateBestPool = nearbyPool.length > 0 ? nearbyPool : sorted;
  const bestMandi =
    candidateBestPool.length > 0
      ? [...candidateBestPool].sort((a, b) => b.modalPerQuintal - a.modalPerQuintal)[0]
      : null;

  return {
    matchedOptions: sorted,
    sameStateCount: sameStateOptions.length,
    bestMandi,
    minPricePerQuintal,
    avgPricePerQuintal,
    maxPricePerQuintal,
  };
}

export function parseVoiceMandiQuery(
  transcript: string,
  knownCrops: string[],
  knownStates: string[]
): {
  commodity?: string;
  quantity?: number;
  unit?: QuantityUnit;
  state?: string;
  district?: string;
} {
  const lower = (transcript || "").trim().toLowerCase();
  const result: {
    commodity?: string;
    quantity?: number;
    unit?: QuantityUnit;
    state?: string;
    district?: string;
  } = {};
  if (!lower) return result;

  // Parse quantity + unit e.g. "10 quintal", "500 kg", "2 ton"
  const qtyMatch = lower.match(/(\d+(?:\.\d+)?)\s*(kg|kilo|kilogram|quintal|quintals|qtl|ton|tons|tonne|tonnes)/i);
  if (qtyMatch) {
    result.quantity = Number(qtyMatch[1]);
    const u = qtyMatch[2].toLowerCase();
    if (u.startsWith("kg") || u.startsWith("kilo")) result.unit = "kg";
    else if (u.startsWith("ton")) result.unit = "tonne";
    else result.unit = "quintal";
  } else {
    const numOnly = lower.match(/\b(\d+(?:\.\d+)?)\b/);
    if (numOnly) result.quantity = Number(numOnly[1]);
  }

  // Parse crop match
  const matchedCrop = knownCrops.find((crop) => {
    const baseWord = crop.split("(")[0].trim().toLowerCase();
    return lower.includes(crop.toLowerCase()) || (baseWord.length >= 3 && lower.includes(baseWord));
  });
  if (matchedCrop) result.commodity = matchedCrop;

  // Parse state/district match
  for (const st of knownStates) {
    if (lower.includes(st.toLowerCase())) {
      result.state = st;
    }
    const districts = STATE_DISTRICT_DATA[st] || [];
    for (const d of districts) {
      if (lower.includes(d.name.toLowerCase())) {
        result.state = st;
        result.district = d.name;
        break;
      }
    }
  }

  return result;
}

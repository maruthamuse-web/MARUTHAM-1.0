import {
  CURATED_SCHEME_ELIGIBILITY,
  CURATED_VERIFIED_SCHEMES,
} from "../data/curatedAgriCatalog.ts";
import type {
  AuthUser,
  FarmerCropRecord,
  FarmerScheme,
  LandOwnershipType,
  RationCardCategory,
  SchemeEligibilityRule,
  SchemeEligibilityStatus,
} from "../types/marutham";

export interface EligibilityEvaluationInput {
  state: string;
  district: string;
  taluk?: string;
  landAcres: number;
  crops: string[];
  farmerCategory: string;
  irrigationAvailability: string;
  annualIncomeInr?: number;
  landOwnershipType?: LandOwnershipType;
  rationCardCategory?: RationCardCategory;
  hasLivestock?: boolean;
  isWomanFarmer?: boolean;
  socialCategory?: string;
  profileCompleted?: boolean;
}

export interface EvaluatedSchemeResult {
  scheme: FarmerScheme;
  rule: SchemeEligibilityRule | null;
  status: SchemeEligibilityStatus;
  reasons: string[];
  missingChecks: string[];
}

export function parseIncomeBracketToApproxInr(bracket?: string): number | undefined {
  if (!bracket || bracket === "Prefer not to say") return undefined;
  if (bracket.includes("Below Rs. 1,00,000")) return 90000;
  if (bracket.includes("1,00,000")) return 220000;
  if (bracket.includes("2,50,000")) return 450000;
  if (bracket.includes("Above Rs. 5,00,000")) return 600000;
  return undefined;
}

export function buildEvaluationInputFromProfile(
  user: AuthUser | null,
  farmerCrops: FarmerCropRecord[] = []
): EligibilityEvaluationInput {
  const activeCropNames = Array.from(
    new Set([...(user?.mainCrops || []), ...farmerCrops.map((c) => c.cropName)])
  ).filter(Boolean);

  return {
    state: user?.state || "Karnataka",
    district: user?.district || "",
    taluk: user?.taluk || "",
    landAcres: Number(user?.farmSizeAcres) || 2,
    crops: activeCropNames,
    farmerCategory: user?.farmerCategory || "Small (2.5 to 5 acres / 1 to 2 ha)",
    irrigationAvailability:
      user?.irrigationAvailability || "Mixed (Rainfed + Supplemental Borewell)",
    annualIncomeInr: parseIncomeBracketToApproxInr(user?.incomeBracket),
    landOwnershipType: user?.landOwnershipType || "Owner",
    rationCardCategory: user?.rationCardCategory || "Prefer not to say",
    profileCompleted: Boolean(user?.state && user?.district),
  };
}

function isIsoDeadlinePast(deadline?: string): boolean {
  const isoMatch = /\b(20\d{2}-\d{2}-\d{2})\b/.exec(deadline || "");
  if (!isoMatch) return false;
  const dt = new Date(`${isoMatch[1]}T23:59:59Z`);
  return !Number.isNaN(dt.getTime()) && dt.getTime() < Date.now();
}

export function evaluateSchemeEligibility(
  input: EligibilityEvaluationInput,
  schemesInput: FarmerScheme[] = [],
  rulesInput: SchemeEligibilityRule[] = []
): EvaluatedSchemeResult[] {
  const now = new Date().toISOString();
  const schemes: FarmerScheme[] =
    schemesInput.length > 0
      ? schemesInput
      : CURATED_VERIFIED_SCHEMES.map((s) => ({ ...s, createdAt: now, updatedAt: now }));

  const rules: SchemeEligibilityRule[] =
    rulesInput.length > 0
      ? rulesInput
      : CURATED_SCHEME_ELIGIBILITY.map((r) => ({ ...r, updatedAt: now }));

  return schemes.map((scheme) => {
    const rule = rules.find((r) => r.schemeId === scheme.id) || null;
    const reasons: string[] = [];
    const missingChecks: string[] = [];

    if (scheme.schemeStatus === "closed" || scheme.schemeStatus === "suspended" || scheme.workflowStatus === "closed") {
      missingChecks.push(`Scheme is currently "${scheme.schemeStatus || "closed"}". Verify active replacement programmes on official portal.`);
      return {
        scheme,
        rule,
        status: "not_eligible",
        reasons,
        missingChecks,
      };
    }

    if (scheme.workflowStatus === "update_required" || isIsoDeadlinePast(scheme.deadline)) {
      missingChecks.push("Application window or annual cycle requires verification on official department portal.");
    }

    if (!rule) {
      const appState = (scheme.stateApplicability || scheme.ministryOrState || "").toLowerCase();
      const isAllIndia =
        appState.includes("all india") ||
        appState.includes("central") ||
        scheme.level === "Central";
      const matchesState =
        isAllIndia || (input.state && appState.includes(input.state.toLowerCase()));

      if (matchesState) {
        reasons.push(
          isAllIndia
            ? "Central / All-India scheme available across states."
            : `Applicable in ${input.state}.`
        );
      } else {
        missingChecks.push(
          `Administered for ${scheme.stateApplicability || scheme.ministryOrState}.`
        );
      }

      if (scheme.womenEligibility && !input.isWomanFarmer) {
        missingChecks.push("Priority or reserved component for women farmers / SHGs.");
      }

      return {
        scheme,
        rule: null,
        status: matchesState
          ? scheme.verificationStatus === "district_unverified" || scheme.workflowStatus === "needs_verification"
            ? "verification_required"
            : "likely_eligible"
          : "not_eligible",
        reasons,
        missingChecks,
      };
    }

    let failedHardRule = false;
    let needsMoreInfo = false;
    let needsVerification = scheme.verificationStatus === "district_unverified" || scheme.schemeStatus === "unverified";
    let isLikelyOnly = false;

    // 1. State applicability
    const stateMatch =
      rule.applicableStates.includes("All India") ||
      rule.applicableStates.some(
        (st) => st.toLowerCase() === input.state.trim().toLowerCase()
      );
    if (!input.state.trim()) {
      needsMoreInfo = true;
      missingChecks.push("Select your State in your farmer profile to confirm regional eligibility.");
    } else if (stateMatch) {
      reasons.push(
        rule.applicableStates.includes("All India")
          ? `Available in ${input.state} (All-India scheme).`
          : `State criterion satisfied (${input.state}).`
      );
    } else {
      failedHardRule = true;
      missingChecks.push(
        `Limited to ${rule.applicableStates.join(", ")}; profile lists ${input.state}.`
      );
    }

    // 2. District & Taluk awareness
    if (rule.applicableDistricts.length > 0) {
      if (!input.district) {
        needsMoreInfo = true;
        missingChecks.push(
          `Notified for select districts (${rule.applicableDistricts.slice(0, 4).join(", ")}). Add your district to verify.`
        );
      } else if (
        rule.applicableDistricts.some(
          (d) => d.toLowerCase() === input.district.trim().toLowerCase()
        )
      ) {
        reasons.push(
          input.taluk
            ? `District match verified for ${input.district} (${input.taluk} block).`
            : `District match verified for ${input.district}.`
        );
      } else {
        failedHardRule = true;
        missingChecks.push(
          `Currently targeted at ${rule.applicableDistricts.join(", ")}; ${input.district} may not be covered.`
        );
      }
    }

    // 3. Landholding check
    if (input.landAcres <= 0 && rule.minLandAcres > 0) {
      needsMoreInfo = true;
      missingChecks.push("Add your farmland area in acres to verify landholding threshold.");
    } else if (input.landAcres < rule.minLandAcres) {
      failedHardRule = true;
      missingChecks.push(
        `Requires minimum ${rule.minLandAcres} acres; profile lists ${input.landAcres} acres.`
      );
    } else if (rule.maxLandAcres > 0 && input.landAcres > rule.maxLandAcres) {
      failedHardRule = true;
      missingChecks.push(
        `Capped at ${rule.maxLandAcres} acres; profile lists ${input.landAcres} acres.`
      );
    } else {
      reasons.push(`Farm area (${input.landAcres} acres) falls within scheme limits.`);
    }

    // 4. Ownership type check (applied when rule specifies ownershipTypes or farmerCategory says Tenant)
    const effectiveOwnership: LandOwnershipType =
      input.landOwnershipType ||
      (input.farmerCategory.toLowerCase().includes("tenant") ? "Tenant" : "Owner");

    if (rule.ownershipTypes && rule.ownershipTypes.length > 0) {
      if (rule.ownershipTypes.includes(effectiveOwnership)) {
        reasons.push(`Land ownership type (${effectiveOwnership}) qualifies.`);
      } else {
        failedHardRule = true;
        missingChecks.push(
          `Requires land ownership type: ${rule.ownershipTypes.join(" / ")} (your profile lists ${effectiveOwnership}).`
        );
      }
    } else if (
      scheme.id === "sch-pm-kisan" &&
      (effectiveOwnership === "Tenant" || effectiveOwnership === "Sharecropper")
    ) {
      failedHardRule = true;
      missingChecks.push(
        "PM-KISAN requires cultivable land ownership records in the farmer's family name."
      );
    }

    // 5. Ration card category (ONLY evaluated where explicitly required by official rule)
    if (rule.rationCardCategories && rule.rationCardCategories.length > 0) {
      const card = input.rationCardCategory || "Prefer not to say";
      if (card === "Prefer not to say") {
        isLikelyOnly = true;
        missingChecks.push(
          `Ration card category (${rule.rationCardCategories.join("/")}) may affect priority tier.`
        );
      } else if (rule.rationCardCategories.includes(card)) {
        reasons.push(`Ration card tier (${card}) aligns with state eligibility norms.`);
      } else {
        isLikelyOnly = true;
        missingChecks.push(`Priority norms typically check ${rule.rationCardCategories.join(" / ")} category.`);
      }
    }

    // 6. Farmer category check
    if (rule.farmerCategories.length > 0) {
      const catMatch = rule.farmerCategories.some((c) =>
        c.toLowerCase().includes(input.farmerCategory.toLowerCase().split(" ")[0])
      );
      if (catMatch) {
        reasons.push(`Matches farmer category: ${input.farmerCategory}.`);
      } else {
        failedHardRule = true;
        missingChecks.push(
          `Restricted to ${rule.farmerCategories.join(" / ")}; profile shows ${input.farmerCategory}.`
        );
      }
    }

    // 7. Crop-specific check
    if (rule.eligibleCrops.length > 0) {
      const cropMatch = input.crops.some((farmerCrop) =>
        rule.eligibleCrops.some(
          (reqCrop) =>
            farmerCrop.toLowerCase().includes(reqCrop.toLowerCase()) ||
            reqCrop.toLowerCase().includes(farmerCrop.toLowerCase())
        )
      );
      if (input.crops.length === 0) {
        needsMoreInfo = true;
        missingChecks.push(
          `Applies to ${rule.eligibleCrops.join(", ")} growers; add cultivated crops to confirm.`
        );
      } else if (cropMatch) {
        reasons.push(`Your cultivated crop matches (${rule.eligibleCrops.join(", ")}).`);
      } else {
        failedHardRule = true;
        missingChecks.push(`Requires cultivation of ${rule.eligibleCrops.join(" / ")}.`);
      }
    }

    // 8. Irrigation requirement
    if (rule.requiresIrrigation === "yes") {
      const isRainfedOnly = input.irrigationAvailability.toLowerCase() === "rainfed only";
      if (isRainfedOnly) {
        isLikelyOnly = true;
        missingChecks.push(
          "Requires an existing water source (borewell/pond/canal) before installing micro-irrigation."
        );
      } else {
        reasons.push(`Water source requirement satisfied (${input.irrigationAvailability}).`);
      }
    }

    // 9. Livestock requirement
    if (rule.requiresLivestock && !input.hasLivestock) {
      isLikelyOnly = true;
      missingChecks.push(
        "Primarily for dairy, poultry, goat/sheep, or fodder entrepreneurs (manage animals in Livestock module)."
      );
    }

    // 10. Income threshold if specified
    if (rule.maxAnnualIncomeInr > 0) {
      if (typeof input.annualIncomeInr === "number") {
        if (input.annualIncomeInr <= rule.maxAnnualIncomeInr) {
          reasons.push(
            `Estimated annual income meets criterion (<= Rs. ${rule.maxAnnualIncomeInr.toLocaleString()}).`
          );
        } else {
          failedHardRule = true;
          missingChecks.push(
            `Exceeds indicated income criterion of Rs. ${rule.maxAnnualIncomeInr.toLocaleString()}.`
          );
        }
      } else {
        needsMoreInfo = true;
        missingChecks.push("Verify annual income criterion with your local Agriculture Officer.");
      }
    }

    if (needsVerification) {
      missingChecks.push(
        "Confirm active district window and taluk quota at your local Agriculture Office / KVK / RSK."
      );
    }

    const status: SchemeEligibilityStatus = failedHardRule
      ? "not_eligible"
      : needsMoreInfo
      ? "more_info_required"
      : needsVerification
      ? "verification_required"
      : isLikelyOnly
      ? "likely_eligible"
      : "eligible";

    return {
      scheme,
      rule,
      status,
      reasons,
      missingChecks,
    };
  });
}

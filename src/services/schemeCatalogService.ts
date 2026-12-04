import type {
  FarmerScheme,
  SchemeOperationalStatus,
  SchemeWorkflowStatus,
} from "../types/marutham";

export const VERIFIED_GOV_HOST_SUFFIXES = [
  ".gov.in",
  ".nic.in",
  ".ac.in",
  ".org.in",
  "nabard.org",
  "nddb.coop",
  "sfacindia.com",
  "jaivikkheti.in",
  "agriclinics.net",
  "indianspices.com",
  "rubberboard.org.in",
  "madhukranti.in",
  "mahadiscom.in",
  "agrimachinerypb.com",
  "arias.in",
  "maandhan.in",
  "indiaseeds.com",
];

export function normalizeSchemeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function buildSchemeDedupeKey(scheme: {
  title: string;
  level?: string;
  stateApplicability?: string;
  ministryOrState?: string;
}): string {
  const titleNorm = normalizeSchemeText(scheme.title);
  const regionNorm = normalizeSchemeText(
    scheme.stateApplicability || scheme.ministryOrState || scheme.level || "central"
  );
  return `${titleNorm}::${regionNorm}`;
}

export function validateOfficialGovernmentUrl(url: string): {
  valid: boolean;
  isOfficialGovDomain: boolean;
  reason: string;
} {
  const trimmed = (url || "").trim();
  if (!trimmed) {
    return {
      valid: false,
      isOfficialGovDomain: false,
      reason: "Official government URL is required.",
    };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return {
        valid: false,
        isOfficialGovDomain: false,
        reason: "URL must begin with https:// or http://.",
      };
    }
    const host = parsed.hostname.toLowerCase();
    const isGov = VERIFIED_GOV_HOST_SUFFIXES.some(
      (suffix) => host === suffix.replace(/^\./, "") || host.endsWith(suffix)
    );
    return {
      valid: true,
      isOfficialGovDomain: isGov,
      reason: isGov
        ? `Verified official domain (${host})`
        : `Domain "${host}" is not a recognized .gov.in/.nic.in/statutory board domain — manual verification required.`,
    };
  } catch {
    return {
      valid: false,
      isOfficialGovDomain: false,
      reason: "Invalid URL format.",
    };
  }
}

export function deriveWorkflowStatus(scheme: FarmerScheme): SchemeWorkflowStatus {
  if (scheme.workflowStatus) return scheme.workflowStatus;
  if (scheme.schemeStatus === "closed" || !scheme.isActive) return "closed";
  if (scheme.verificationStatus === "district_unverified" || scheme.schemeStatus === "unverified") {
    return "needs_verification";
  }
  return "published";
}

export function checkSchemeDeadlineExpired(deadlineText: string): boolean {
  const isoMatch = /\b(20\d{2}-\d{2}-\d{2})\b/.exec(deadlineText || "");
  if (!isoMatch) return false;
  const parsed = new Date(`${isoMatch[1]}T23:59:59Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.getTime() < Date.now();
}

export function computeHonestSchemeCounts(schemes: FarmerScheme[]): {
  total: number;
  published: number;
  verified: number;
  needsVerification: number;
  imported: number;
  updateRequired: number;
  closed: number;
  centralCount: number;
  stateCount: number;
  districtCount: number;
} {
  let published = 0;
  let verified = 0;
  let needsVerification = 0;
  let imported = 0;
  let updateRequired = 0;
  let closed = 0;
  let centralCount = 0;
  let stateCount = 0;
  let districtCount = 0;

  for (const s of schemes) {
    const wf = deriveWorkflowStatus(s);
    if (wf === "published") published += 1;
    else if (wf === "verified") verified += 1;
    else if (wf === "needs_verification") needsVerification += 1;
    else if (wf === "imported") imported += 1;
    else if (wf === "update_required") updateRequired += 1;
    else if (wf === "closed") closed += 1;

    if ((s.level || "Central") === "Central") centralCount += 1;
    else if (s.level === "District") districtCount += 1;
    else stateCount += 1;
  }

  return {
    total: schemes.length,
    published,
    verified,
    needsVerification,
    imported,
    updateRequired,
    closed,
    centralCount,
    stateCount,
    districtCount,
  };
}

export function mergeAndDeduplicateSchemes(
  firestoreSchemes: FarmerScheme[],
  curatedSchemes: FarmerScheme[]
): FarmerScheme[] {
  const byId = new Map<string, FarmerScheme>();
  const byTitleRegion = new Set<string>();

  for (const s of firestoreSchemes) {
    const key = buildSchemeDedupeKey(s);
    byId.set(s.id, s);
    byTitleRegion.add(key);
  }

  for (const c of curatedSchemes) {
    if (byId.has(c.id)) continue;
    const key = buildSchemeDedupeKey(c);
    if (byTitleRegion.has(key)) continue;
    byId.set(c.id, c);
    byTitleRegion.add(key);
  }

  return Array.from(byId.values());
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export interface ParsedBulkSchemeCandidate {
  scheme: Omit<FarmerScheme, "id" | "createdAt" | "updatedAt">;
  isDuplicate: boolean;
  validationIssues: string[];
  officialUrlChecked: ReturnType<typeof validateOfficialGovernmentUrl>;
}

export function parseSchemesBulkImport(
  rawText: string,
  format: "csv" | "json",
  existingSchemes: FarmerScheme[]
): {
  candidates: ParsedBulkSchemeCandidate[];
  parseError?: string;
} {
  const existingKeys = new Set(existingSchemes.map((s) => buildSchemeDedupeKey(s)));
  const seenInBatch = new Set<string>();
  const rows: Array<Record<string, unknown>> = [];

  try {
    if (format === "json") {
      const parsed = JSON.parse(rawText);
      const arr = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.schemes)
        ? parsed.schemes
        : null;
      if (!arr) {
        return {
          candidates: [],
          parseError: "JSON must be an array of scheme objects or { \"schemes\": [...] }.",
        };
      }
      for (const item of arr) {
        if (item && typeof item === "object") rows.push(item as Record<string, unknown>);
      }
    } else {
      const lines = rawText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) {
        return {
          candidates: [],
          parseError: "CSV must contain a header row and at least one scheme row.",
        };
      }
      const headers = parseCsvLine(lines[0]).map((h) => normalizeSchemeText(h));
      for (let i = 1; i < lines.length; i += 1) {
        const cols = parseCsvLine(lines[i]);
        const obj: Record<string, unknown> = {};
        headers.forEach((h, idx) => {
          obj[h] = cols[idx] ?? "";
        });
        rows.push(obj);
      }
    }
  } catch (err) {
    return {
      candidates: [],
      parseError: err instanceof Error ? err.message : "Could not parse import file.",
    };
  }

  const pick = (row: Record<string, unknown>, ...keys: string[]): string => {
    for (const k of keys) {
      const direct = row[k];
      if (typeof direct === "string" && direct.trim()) return direct.trim();
      const norm = row[normalizeSchemeText(k)];
      if (typeof norm === "string" && norm.trim()) return norm.trim();
    }
    return "";
  };

  const candidates: ParsedBulkSchemeCandidate[] = rows.map((row) => {
    const title = pick(row, "title", "scheme_name", "schemeName", "name");
    const ministryOrState = pick(
      row,
      "ministryOrState",
      "ministry",
      "department",
      "implementing_agency"
    );
    const department = pick(row, "department", "implementing_agency", "ministryOrState");
    const rawLevel = pick(row, "level", "government_level").toLowerCase();
    const level: "Central" | "State" | "District" =
      rawLevel.includes("district")
        ? "District"
        : rawLevel.includes("state") || rawLevel.includes("ut")
        ? "State"
        : "Central";
    const stateApplicability =
      pick(row, "stateApplicability", "state", "applicable_states") ||
      (level === "Central" ? "All India" : "");
    const districtRaw = pick(row, "districtApplicability", "districts", "applicable_districts");
    const districtApplicability = districtRaw
      ? districtRaw.split(/[;|,]/).map((d) => d.trim()).filter(Boolean)
      : [];
    const category = pick(row, "category", "sector") || "Financial Assistance";
    const benefitSummary = pick(
      row,
      "benefitSummary",
      "shortDesc",
      "benefits",
      "benefit_summary",
      "description"
    );
    const eligibility = pick(
      row,
      "eligibility",
      "eligibility_criteria",
      "targetBeneficiaries"
    );
    const docsRaw = pick(row, "documentsRequired", "documents_required", "documents");
    const documentsRequired = Array.isArray(row.documentsRequired)
      ? row.documentsRequired.map(String)
      : docsRaw
      ? docsRaw.split(/[;|]/).map((d) => d.trim()).filter(Boolean)
      : [];
    const officialUrl = pick(
      row,
      "officialUrl",
      "official_url",
      "source_url",
      "application_portal",
      "portal_url"
    );
    const officialSourceName = pick(row, "officialSourceName", "official_source", "source_name");
    const helpline = pick(row, "helpline", "helpline_number");
    const deadline = pick(row, "deadline", "closing_date") || "Check official notification";
    const subsidyPercentage = pick(row, "subsidyPercentage", "subsidy_percentage");
    const benefitAmount = pick(row, "benefitAmount", "benefit_amount");
    const applicationProcedure = pick(row, "applicationProcedure", "application_process", "how_to_apply");

    const urlCheck = validateOfficialGovernmentUrl(officialUrl);
    const issues: string[] = [];
    if (!title) issues.push("Missing scheme title.");
    if (!benefitSummary) issues.push("Missing benefit summary.");
    if (!eligibility) issues.push("Missing eligibility criteria.");
    if (!urlCheck.valid) issues.push(urlCheck.reason);
    if (level !== "Central" && !stateApplicability) {
      issues.push("State/District scheme must specify applicable state(s).");
    }

    const dedupeKey = buildSchemeDedupeKey({
      title,
      level,
      stateApplicability,
      ministryOrState,
    });
    const isDuplicate =
      Boolean(title) && (existingKeys.has(dedupeKey) || seenInBatch.has(dedupeKey));
    if (title) seenInBatch.add(dedupeKey);

    const isExpired = checkSchemeDeadlineExpired(deadline);
    const workflowStatus: SchemeWorkflowStatus = isExpired
      ? "update_required"
      : urlCheck.isOfficialGovDomain
      ? "needs_verification"
      : "imported";
    const schemeStatus: SchemeOperationalStatus = isExpired ? "unverified" : "active";

    return {
      scheme: {
        title,
        alternativeName: pick(row, "alternativeName", "alternative_name") || undefined,
        shortDesc: benefitSummary.slice(0, 240),
        ministryOrState: ministryOrState || (level === "Central" ? "Government of India" : `Government of ${stateApplicability}`),
        department: department || undefined,
        level,
        stateApplicability: stateApplicability || "All India",
        districtApplicability,
        category,
        targetBeneficiaries: pick(row, "targetBeneficiaries", "target_beneficiaries") || undefined,
        subsidyPercentage: subsidyPercentage || undefined,
        benefitAmount: benefitAmount || undefined,
        benefitSummary,
        eligibility,
        applicationProcedure: applicationProcedure || undefined,
        documentsRequired,
        officialUrl,
        officialSourceName: officialSourceName || undefined,
        helpline: helpline || undefined,
        documentStoragePath: "",
        deadline,
        lastVerifiedDate: new Date().toISOString().slice(0, 10),
        verificationStatus: urlCheck.isOfficialGovDomain ? "district_unverified" : "district_unverified",
        workflowStatus,
        schemeStatus,
        isActive: !isExpired,
      },
      isDuplicate,
      validationIssues: issues,
      officialUrlChecked: urlCheck,
    };
  });

  return { candidates };
}

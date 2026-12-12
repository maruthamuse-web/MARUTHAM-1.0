import {
  AlertTriangle,
  ArrowUpDown,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Download,
  ExternalLink,
  FileCheck2,
  FileUp,
  Filter,
  GitCompareArrows,
  Globe,
  HelpCircle,
  Info,
  Landmark,
  Phone,
  Search,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { PageHeader } from "../../components/PageHeader";
import { useAuth } from "../../context/AuthContext";
import { useDemoSimulator } from "../../context/DemoSimulatorContext";
import { useLanguage } from "../../context/LanguageContext";
import { CURATED_VERIFIED_SCHEMES } from "../../data/curatedAgriCatalog";
import {
  FARMER_CATEGORY_OPTIONS,
  getDistrictsForState,
  INCOME_BRACKET_OPTIONS,
  INDIAN_STATES,
  IRRIGATION_AVAILABILITY_OPTIONS,
} from "../../data/indiaLocations";
import { getSchemePageTranslations } from "../../data/translations";
import { subscribeSchemes } from "../../services/firestoreService";
import { cacheOfflineRecords, readOfflineCachedRecords } from "../../services/offlineDb";
import {
  deleteSchemeApplicationInFirebase,
  saveSchemeApplicationInFirebase,
  subscribeLivestockRecords,
  subscribeSavedSchemes,
  subscribeSchemeApplications,
  toggleSavedSchemeInFirebase,
  uploadSchemeChecklistDocInFirebase,
} from "../../services/modulesFirestoreService";
import {
  saveFarmerSchemeMatchesInFirebase,
  subscribeFarmerCrops,
  subscribeSchemeEligibilityRules,
} from "../../services/personalizedFirestoreService";
import {
  computeHonestSchemeCounts,
  deriveWorkflowStatus,
  mergeAndDeduplicateSchemes,
} from "../../services/schemeCatalogService";
import {
  buildEvaluationInputFromProfile,
  evaluateSchemeEligibility,
  parseIncomeBracketToApproxInr,
  type EvaluatedSchemeResult,
} from "../../services/schemeEligibilityEngine";
import type {
  FarmerCropRecord,
  FarmerScheme,
  LandOwnershipType,
  LivestockRecord,
  PreferredLanguage,
  RationCardCategory,
  SavedSchemeRecord,
  SchemeApplicationRecord,
  SchemeApplicationStatus,
  SchemeEligibilityRule,
  SchemeEligibilityStatus,
} from "../../types/marutham";

type SchemeTab = "discover" | "saved" | "tracker";

const OWNERSHIP_OPTIONS: LandOwnershipType[] = ["Owner", "Tenant", "Sharecropper", "Joint"];
const RATION_OPTIONS: RationCardCategory[] = [
  "Prefer not to say",
  "None",
  "APL",
  "BPL",
  "Antyodaya",
];

const APPLICATION_STATUS_LABELS: Record<SchemeApplicationStatus, string> = {
  draft: "Draft",
  preparing: "Preparing Documents",
  submitted_externally: "Submitted on Official Portal",
  approved: "Approved",
  rejected: "Rejected",
};

function getEligibilityBadgeMeta(status: SchemeEligibilityStatus) {
  switch (status) {
    case "eligible":
      return {
        label: "Eligible",
        boxClass: "border-[#BBF7D0] bg-[#F0FDF4]",
        textClass: "text-[#166534]",
        icon: <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />,
      };
    case "likely_eligible":
      return {
        label: "Likely Eligible",
        boxClass: "border-[#BBF7D0] bg-[#F7FEF9]",
        textClass: "text-[#15803D]",
        icon: <ShieldCheck className="w-4 h-4 text-[#16A34A]" />,
      };
    case "more_info_required":
      return {
        label: "More Information Required",
        boxClass: "border-[#FDE68A] bg-[#FFFBEB]",
        textClass: "text-[#92400E]",
        icon: <HelpCircle className="w-4 h-4 text-[#D97706]" />,
      };
    case "verification_required":
      return {
        label: "Verification Required at Agriculture Office",
        boxClass: "border-[#FDE68A] bg-[#FFFBEB]",
        textClass: "text-[#92400E]",
        icon: <AlertTriangle className="w-4 h-4 text-[#D97706]" />,
      };
    case "not_eligible":
    default:
      return {
        label: "Not Eligible",
        boxClass: "border-[#E5E7EB] bg-[#F9FAFB]",
        textClass: "text-[#475569]",
        icon: <XCircle className="w-4 h-4 text-[#6B7280]" />,
      };
  }
}

export function SchemeDiscoveryPage() {
  const { user } = useAuth();
  const { demo } = useDemoSimulator();
  const { language, setLanguage, availableLanguages, overrides, t: tr } = useLanguage();
  const [activeTab, setActiveTab] = useState<SchemeTab>("discover");
  const [firestoreSchemes, setFirestoreSchemes] = useState<FarmerScheme[]>([]);
  const [cachedOfflineSchemes, setCachedOfflineSchemes] = useState<FarmerScheme[]>([]);
  const [rules, setRules] = useState<SchemeEligibilityRule[]>([]);
  const [farmerCrops, setFarmerCrops] = useState<FarmerCropRecord[]>([]);
  const [livestock, setLivestock] = useState<LivestockRecord[]>([]);
  const [savedSchemes, setSavedSchemes] = useState<SavedSchemeRecord[]>([]);
  const [applications, setApplications] = useState<SchemeApplicationRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const t = useMemo(
    () => getSchemePageTranslations(language, overrides),
    [language, overrides]
  );

  // Location, category, sort & pagination state
  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState<string>(user?.state || "All");
  const [districtFilter, setDistrictFilter] = useState<string>(user?.district || "All");
  const [levelFilter, setLevelFilter] = useState<string>("All");
  const [categoryFilter, setCategoryFilter] = useState<string>("All");
  const [statusFilter, setStatusFilter] = useState<string>("All");
  const [sortBy, setSortBy] = useState<"eligibility" | "title_asc" | "newest_verified">(
    "eligibility"
  );
  const [currentPage, setCurrentPage] = useState<number>(1);
  const ITEMS_PER_PAGE = 24;

  // Scheme Comparison state (up to 3 schemes)
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareDrawerOpen, setCompareDrawerOpen] = useState(false);

  // Interactive Eligibility Checker inputs
  const [checkerOpen, setCheckerOpen] = useState(true);
  const [evalState, setEvalState] = useState(user?.state || "Karnataka");
  const [evalDistrict, setEvalDistrict] = useState(user?.district || "");
  const [evalTaluk, setEvalTaluk] = useState(user?.taluk || "");
  const [evalLandAcres, setEvalLandAcres] = useState(String(user?.farmSizeAcres || 2));
  const [evalOwnership, setEvalOwnership] = useState<LandOwnershipType>(
    user?.landOwnershipType || "Owner"
  );
  const [evalRationCard, setEvalRationCard] = useState<RationCardCategory>(
    user?.rationCardCategory || "Prefer not to say"
  );
  const [evalCropsText, setEvalCropsText] = useState((user?.mainCrops || []).join(", "));
  const [evalCategory, setEvalCategory] = useState(
    user?.farmerCategory || FARMER_CATEGORY_OPTIONS[1]
  );
  const [evalIrrigation, setEvalIrrigation] = useState(
    user?.irrigationAvailability || IRRIGATION_AVAILABILITY_OPTIONS[5]
  );
  const [evalIncomeBracket, setEvalIncomeBracket] = useState(
    user?.incomeBracket || INCOME_BRACKET_OPTIONS[0]
  );
  const [evalHasLivestock, setEvalHasLivestock] = useState(false);

  const [savingMatches, setSavingMatches] = useState(false);
  const [matchNotice, setMatchNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Application tracker editor state
  const [trackerDraft, setTrackerDraft] = useState<{
    scheme: FarmerScheme | null;
    existing?: SchemeApplicationRecord;
    referenceNumber: string;
    submissionDate: string;
    reminderDate: string;
    status: SchemeApplicationStatus;
    checklistCompleted: string[];
    notes: string;
  }>({
    scheme: null,
    referenceNumber: "",
    submissionDate: "",
    reminderDate: "",
    status: "preparing",
    checklistCompleted: [],
    notes: "",
  });
  const [uploadingChecklistDoc, setUploadingChecklistDoc] = useState(false);
  const [savingApplication, setSavingApplication] = useState(false);

  useEffect(() => {
    const unsubs = [
      subscribeSchemes(
        (rows) => {
          setFirestoreSchemes(rows);
          setLoading(false);
        },
        () => setLoading(false),
        true
      ),
      subscribeSchemeEligibilityRules(setRules),
    ];

    if (user?.id && user.emailVerified) {
      unsubs.push(
        subscribeFarmerCrops(user.id, setFarmerCrops),
        subscribeLivestockRecords(user.id, setLivestock),
        subscribeSavedSchemes(user.id, setSavedSchemes),
        subscribeSchemeApplications(user.id, setApplications)
      );
    }

    return () => unsubs.forEach((u) => u());
  }, [user?.id, user?.emailVerified]);

  useEffect(() => {
    if (livestock.length > 0) {
      setEvalHasLivestock(true);
    }
  }, [livestock.length]);

  useEffect(() => {
    if (!user) return;
    if (user.state) {
      setStateFilter(user.state);
      setEvalState(user.state);
    }
    if (user.district) {
      setDistrictFilter(user.district);
      setEvalDistrict(user.district);
    }
    if (user.taluk) setEvalTaluk(user.taluk);
    if (user.farmSizeAcres) setEvalLandAcres(String(user.farmSizeAcres));
    if (user.landOwnershipType) setEvalOwnership(user.landOwnershipType);
    if (user.rationCardCategory) setEvalRationCard(user.rationCardCategory);
    if (user.farmerCategory) setEvalCategory(user.farmerCategory);
    if (user.irrigationAvailability) setEvalIrrigation(user.irrigationAvailability);
    if (user.incomeBracket) setEvalIncomeBracket(user.incomeBracket);
    const base = buildEvaluationInputFromProfile(user, farmerCrops);
    if (base.crops.length > 0) {
      setEvalCropsText(base.crops.join(", "));
    }
  }, [user, farmerCrops]);

  useEffect(() => {
    void readOfflineCachedRecords<FarmerScheme>("schemes").then((rows) => {
      if (rows.length > 0) setCachedOfflineSchemes(rows);
    });
  }, []);

  const mergedSchemes = useMemo<FarmerScheme[]>(() => {
    const now = new Date().toISOString();
    const curatedWithTimestamps: FarmerScheme[] = CURATED_VERIFIED_SCHEMES.map((s) => ({
      ...s,
      createdAt: now,
      updatedAt: now,
    }));
    const sourceSchemes =
      firestoreSchemes.length > 0 ? firestoreSchemes : cachedOfflineSchemes;
    const deduplicated = mergeAndDeduplicateSchemes(sourceSchemes, curatedWithTimestamps);
    return deduplicated.filter((s) => s.isActive && deriveWorkflowStatus(s) !== "closed");
  }, [firestoreSchemes, cachedOfflineSchemes]);

  useEffect(() => {
    if (mergedSchemes.length > 0 && navigator.onLine) {
      void cacheOfflineRecords("schemes", mergedSchemes.slice(0, 120));
    }
  }, [mergedSchemes]);

  const catalogCounts = useMemo(
    () => computeHonestSchemeCounts(mergedSchemes),
    [mergedSchemes]
  );

  const categories = useMemo(
    () => ["All", ...Array.from(new Set(mergedSchemes.map((s) => s.category)))],
    [mergedSchemes]
  );

  const filterDistrictOptions = useMemo(
    () => (stateFilter !== "All" ? getDistrictsForState(stateFilter) : []),
    [stateFilter]
  );

  const evalDistrictOptions = useMemo(
    () => getDistrictsForState(evalState),
    [evalState]
  );

  const evaluatedResults = useMemo<EvaluatedSchemeResult[]>(() => {
    const cropList = evalCropsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    return evaluateSchemeEligibility(
      {
        state: evalState,
        district: evalDistrict,
        taluk: evalTaluk,
        landAcres: Math.max(0, Number(evalLandAcres) || 0),
        crops: cropList,
        farmerCategory: evalCategory,
        irrigationAvailability: evalIrrigation,
        annualIncomeInr: parseIncomeBracketToApproxInr(evalIncomeBracket),
        landOwnershipType: evalOwnership,
        rationCardCategory: evalRationCard,
        hasLivestock: evalHasLivestock,
        profileCompleted: Boolean(evalState && evalDistrict),
      },
      mergedSchemes,
      rules
    );
  }, [
    evalState,
    evalDistrict,
    evalTaluk,
    evalLandAcres,
    evalCropsText,
    evalCategory,
    evalIrrigation,
    evalIncomeBracket,
    evalOwnership,
    evalRationCard,
    evalHasLivestock,
    mergedSchemes,
    rules,
  ]);

  const savedMap = useMemo(() => {
    const m = new Map<string, SavedSchemeRecord>();
    savedSchemes.forEach((s) => m.set(s.schemeId, s));
    return m;
  }, [savedSchemes]);

  const applicationsMap = useMemo(() => {
    const m = new Map<string, SchemeApplicationRecord>();
    applications.forEach((a) => m.set(a.schemeId, a));
    return m;
  }, [applications]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const statusPriority: Record<SchemeEligibilityStatus, number> = {
      eligible: 0,
      likely_eligible: 1,
      more_info_required: 2,
      verification_required: 3,
      not_eligible: 4,
    };

    const list = evaluatedResults.filter(({ scheme, status }) => {
      if (activeTab === "saved" && !savedMap.has(scheme.id)) return false;

      const catOk = categoryFilter === "All" || scheme.category === categoryFilter;
      const levelOk = levelFilter === "All" || (scheme.level || "Central") === levelFilter;
      const statusOk = statusFilter === "All" || status === statusFilter;

      const stateApp = (scheme.stateApplicability || "All India").toLowerCase();
      const stateOk =
        stateFilter === "All" ||
        stateApp.includes("all india") ||
        scheme.level === "Central" ||
        stateApp.includes(stateFilter.toLowerCase());

      const distList = scheme.districtApplicability || [];
      const distOk =
        districtFilter === "All" ||
        distList.length === 0 ||
        distList.some((d) => d.toLowerCase() === districtFilter.toLowerCase());

      const searchOk =
        !q ||
        scheme.title.toLowerCase().includes(q) ||
        (scheme.alternativeName || "").toLowerCase().includes(q) ||
        scheme.benefitSummary.toLowerCase().includes(q) ||
        scheme.eligibility.toLowerCase().includes(q) ||
        (scheme.department || scheme.ministryOrState).toLowerCase().includes(q) ||
        (scheme.stateApplicability || "").toLowerCase().includes(q);

      return catOk && levelOk && statusOk && stateOk && distOk && searchOk;
    });

    return list.sort((a, b) => {
      if (sortBy === "title_asc") {
        return a.scheme.title.localeCompare(b.scheme.title);
      }
      if (sortBy === "newest_verified") {
        return (b.scheme.lastVerifiedDate || "").localeCompare(a.scheme.lastVerifiedDate || "");
      }
      const rankDiff = statusPriority[a.status] - statusPriority[b.status];
      if (rankDiff !== 0) return rankDiff;
      return a.scheme.title.localeCompare(b.scheme.title);
    });
  }, [
    evaluatedResults,
    activeTab,
    savedMap,
    search,
    categoryFilter,
    levelFilter,
    statusFilter,
    stateFilter,
    districtFilter,
    sortBy,
  ]);

  useEffect(() => {
    setCurrentPage(1);
  }, [activeTab, search, categoryFilter, levelFilter, statusFilter, stateFilter, districtFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedResults = useMemo(() => {
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return filtered.slice(start, start + ITEMS_PER_PAGE);
  }, [filtered, safePage]);

  const compareSchemes = useMemo(
    () =>
      compareIds
        .map((id) => evaluatedResults.find((r) => r.scheme.id === id))
        .filter((r): r is EvaluatedSchemeResult => Boolean(r)),
    [compareIds, evaluatedResults]
  );

  const toggleCompareScheme = (schemeId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(schemeId)) {
        return prev.filter((id) => id !== schemeId);
      }
      if (prev.length >= 3) {
        setActionError("Select up to 3 schemes at a time for side-by-side comparison.");
        return prev;
      }
      return [...prev, schemeId];
    });
  };

  const counts = useMemo(
    () => ({
      eligible: evaluatedResults.filter((r) => r.status === "eligible").length,
      likely: evaluatedResults.filter((r) => r.status === "likely_eligible").length,
      moreInfo: evaluatedResults.filter((r) => r.status === "more_info_required").length,
      verify: evaluatedResults.filter((r) => r.status === "verification_required").length,
      notEligible: evaluatedResults.filter((r) => r.status === "not_eligible").length,
    }),
    [evaluatedResults]
  );

  const handleSaveEligibilityMatches = async () => {
    if (!user?.id || !user.emailVerified) {
      setMatchNotice(
        "Eligibility checked locally. Sign in with your verified farmer account to save results to your farm profile."
      );
      return;
    }
    setSavingMatches(true);
    setMatchNotice(null);
    setActionError(null);
    try {
      await saveFarmerSchemeMatchesInFirebase(
        user.id,
        evaluatedResults.map((r) => ({
          schemeId: r.scheme.id,
          schemeTitle: r.scheme.title,
          status: r.status,
          reasons: [...r.reasons, ...r.missingChecks],
        }))
      );
      setMatchNotice(
        `Saved ${evaluatedResults.length} scheme eligibility evaluations to your MARUTHAM profile.`
      );
    } catch {
      setMatchNotice("Evaluated schemes locally. Sign in with a verified email to persist matches.");
    } finally {
      setSavingMatches(false);
    }
  };

  const handleToggleSave = async (scheme: FarmerScheme) => {
    if (!user?.id || !user.emailVerified) {
      setActionError("Sign in with your verified farmer account to bookmark schemes.");
      return;
    }
    setActionError(null);
    try {
      const existing = savedMap.get(scheme.id);
      await toggleSavedSchemeInFirebase({
        ownerUid: user.id,
        schemeId: scheme.id,
        schemeTitle: scheme.title,
        ministryOrState: scheme.ministryOrState,
        officialUrl: scheme.officialUrl,
        currentlySavedId: existing?.id,
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not update saved schemes.");
    }
  };

  const openTrackerForScheme = (scheme: FarmerScheme) => {
    const existing = applicationsMap.get(scheme.id);
    setTrackerDraft({
      scheme,
      existing,
      referenceNumber: existing?.referenceNumber || "",
      submissionDate: existing?.submissionDate || "",
      reminderDate: existing?.reminderDate || "",
      status: existing?.status || "preparing",
      checklistCompleted: existing?.checklistCompleted || [],
      notes: existing?.notes || "",
    });
    setActiveTab("tracker");
    setActionError(null);
  };

  const handleToggleChecklistItem = (docLabel: string) => {
    setTrackerDraft((prev) => {
      const exists = prev.checklistCompleted.includes(docLabel);
      return {
        ...prev,
        checklistCompleted: exists
          ? prev.checklistCompleted.filter((d) => d !== docLabel)
          : [...prev.checklistCompleted, docLabel],
      };
    });
  };

  const handleUploadSupportingFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user?.id) return;
    setUploadingChecklistDoc(true);
    setActionError(null);
    try {
      const uploaded = await uploadSchemeChecklistDocInFirebase(user.id, file);
      setTrackerDraft((prev) => ({
        ...prev,
        notes: [
          prev.notes,
          `Uploaded support file (${uploaded.fileName}): ${uploaded.downloadUrl}`,
        ]
          .filter(Boolean)
          .join("\n"),
      }));
      setMatchNotice(`Uploaded "${uploaded.fileName}" privately to your scheme folder.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to upload checklist document.");
    } finally {
      setUploadingChecklistDoc(false);
    }
  };

  const handleSaveTracker = async () => {
    if (!user?.id || !user.emailVerified) {
      setActionError("Please sign in with a verified farmer account to save tracker entries.");
      return;
    }
    if (!trackerDraft.scheme) return;
    setSavingApplication(true);
    setActionError(null);
    try {
      await saveSchemeApplicationInFirebase({
        existing: trackerDraft.existing,
        ownerUid: user.id,
        schemeId: trackerDraft.scheme.id,
        schemeTitle: trackerDraft.scheme.title,
        officialUrl: trackerDraft.scheme.officialUrl,
        referenceNumber: trackerDraft.referenceNumber,
        submissionDate: trackerDraft.submissionDate,
        reminderDate: trackerDraft.reminderDate,
        status: trackerDraft.status,
        checklistCompleted: trackerDraft.checklistCompleted,
        notes: trackerDraft.notes,
      });
      setMatchNotice(`Saved application tracker entry for "${trackerDraft.scheme.title}".`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not save tracker entry.");
    } finally {
      setSavingApplication(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
      <PageHeader
        title={t.pageTitle}
        subtitle={t.pageSubtitle}
      />

      {demo.active && demo.scenario === "scheme_matching" && (
        <div className="mb-5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs sm:text-sm text-[#92400E]">
          <strong>Admin Demo Scenario Active — Personalized Scheme Matching:</strong> Eligibility scores below highlight Central &amp; State subsidies matched against your sample Karnataka smallholder profile without modifying production records.
        </div>
      )}

      {/* Segmented Navigation + Compact 12-Language & Compare Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#EAF2EC] w-fit">
          <button
            type="button"
            onClick={() => setActiveTab("discover")}
            className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
              activeTab === "discover"
                ? "bg-white text-[#0f4c29] shadow-sm"
                : "text-[#334438] hover:text-[#0f4c29]"
            }`}
          >
            {t.discoverTab} ({mergedSchemes.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("saved")}
            className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
              activeTab === "saved"
                ? "bg-white text-[#0f4c29] shadow-sm"
                : "text-[#334438] hover:text-[#0f4c29]"
            }`}
          >
            {t.savedTab} ({savedSchemes.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("tracker")}
            className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
              activeTab === "tracker"
                ? "bg-white text-[#0f4c29] shadow-sm"
                : "text-[#334438] hover:text-[#0f4c29]"
            }`}
          >
            {t.trackerTab} ({applications.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {compareIds.length > 0 && (
            <button
              type="button"
              onClick={() => setCompareDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0f4c29] text-white text-xs font-semibold min-h-[38px]"
            >
              <GitCompareArrows className="w-3.5 h-3.5" />
              <span className="tabular-nums">
                {t.compareBtn} ({compareIds.length}/3)
              </span>
            </button>
          )}
          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[#CBD8CB] bg-white text-xs text-[#14532D]">
            <Globe className="w-3.5 h-3.5 text-[#16A34A]" />
            <select
              aria-label={tr("common.selectLanguage")}
              value={language}
              onChange={(e) => void setLanguage(e.target.value)}
              className="bg-transparent font-semibold focus:outline-none"
            >
              {availableLanguages.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.nativeLabel}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Honest Database Coverage Strip (strictly computed from live records) */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-5">
        <div className="rounded-xl border border-[#DCE8DC] bg-white px-4 py-3">
          <p className="text-[11px] font-medium text-[#5E7263]">{t.verifiedCountLabel}</p>
          <p className="text-xl font-display font-bold text-[#0F1F14] font-mono tabular-nums mt-0.5">
            {catalogCounts.total}
          </p>
        </div>
        <div className="rounded-xl border border-[#DCE8DC] bg-white px-4 py-3">
          <p className="text-[11px] font-medium text-[#5E7263]">Central Schemes</p>
          <p className="text-xl font-display font-bold text-[#0f4c29] font-mono tabular-nums mt-0.5">
            {catalogCounts.centralCount}
          </p>
        </div>
        <div className="rounded-xl border border-[#DCE8DC] bg-white px-4 py-3">
          <p className="text-[11px] font-medium text-[#5E7263]">State &amp; UT Schemes</p>
          <p className="text-xl font-display font-bold text-[#0f4c29] font-mono tabular-nums mt-0.5">
            {catalogCounts.stateCount + catalogCounts.districtCount}
          </p>
        </div>
        <div className="rounded-xl border border-[#DCE8DC] bg-white px-4 py-3">
          <p className="text-[11px] font-medium text-[#5E7263]">Eligible / Likely</p>
          <p className="text-xl font-display font-bold text-[#16A34A] font-mono tabular-nums mt-0.5">
            {counts.eligible + counts.likely}
          </p>
        </div>
        <div className="rounded-xl border border-[#DCE8DC] bg-white px-4 py-3 col-span-2 sm:col-span-1">
          <p className="text-[11px] font-medium text-[#5E7263]">Need Info / Verify</p>
          <p className="text-xl font-display font-bold text-[#B45309] font-mono tabular-nums mt-0.5">
            {counts.moreInfo + counts.verify}
          </p>
        </div>
      </div>

      {/* Verification & Integrity Notice */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-[#F4F9F4] p-4 mb-6 flex items-start gap-3">
        <Info className="w-5 h-5 text-[#14532D] shrink-0 mt-0.5" />
        <div className="text-xs sm:text-sm text-[#334438]">
          <p className="font-semibold text-[#14532D]">
            Verified Government Portals · No Unverified Aadhaar Collection
          </p>
          <p className="mt-0.5">
            Every card displays its verification date and official source portal. Final scheme submission and DBT verification happen on official government portals (PM-KISAN, PMFBY, State Agri Portals) or your nearest CSC / Raitha Samparka Kendra. MARUTHAM never collects Aadhaar numbers.
          </p>
        </div>
      </div>

      {actionError && (
        <div className="mb-5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-sm text-[#991B1B]">
          {actionError}
        </div>
      )}

      {matchNotice && (
        <div className="mb-5 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 text-sm text-[#166534]">
          {matchNotice}
        </div>
      )}

      {/* TAB 3: APPLICATION TRACKER */}
      {activeTab === "tracker" && (
        <div className="space-y-6 mb-10">
          {trackerDraft.scheme && (
            <section className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#EEF4EE] pb-4">
                <div>
                  <p className="text-xs font-semibold text-[#166534]">
                    Tracking Official Application Preparation
                  </p>
                  <h2 className="font-display text-xl font-bold text-[#0F1F14] mt-0.5">
                    {trackerDraft.scheme.title}
                  </h2>
                  <p className="text-xs text-[#4B5E50] mt-1">
                    {trackerDraft.scheme.ministryOrState} · Status:{" "}
                    {APPLICATION_STATUS_LABELS[trackerDraft.status]}
                  </p>
                </div>
                {/^https?:\/\//i.test(trackerDraft.scheme.officialUrl) && (
                  <a
                    href={trackerDraft.scheme.officialUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0f4c29] text-white text-xs font-semibold"
                  >
                    <span>Open Official Portal to Submit</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-[#0F1F14]">
                    Required Document Readiness Checklist
                  </h3>
                  <div className="space-y-2">
                    {(trackerDraft.scheme.documentsRequired.length > 0
                      ? trackerDraft.scheme.documentsRequired
                      : [
                          "Bank Passbook / DBT Seeded Account",
                          "Land Record (RTC / Patta / Khata / Lease)",
                          "State Farmer ID / Registration",
                        ]
                    ).map((docName) => {
                      const checked = trackerDraft.checklistCompleted.includes(docName);
                      return (
                        <label
                          key={docName}
                          className="flex items-center gap-2.5 p-2.5 rounded-xl border border-[#E2ECE2] bg-[#FAFDFA] cursor-pointer text-sm"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleToggleChecklistItem(docName)}
                            className="w-4 h-4 accent-[#0f4c29]"
                          />
                          <span className={checked ? "line-through text-[#5E7263]" : "text-[#0F1F14]"}>
                            {docName}
                          </span>
                        </label>
                      );
                    })}
                  </div>

                  <div className="pt-2">
                    <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#CBD8CB] hover:bg-[#EFF7F0] text-xs font-semibold text-[#14532D] cursor-pointer">
                      <FileUp className="w-4 h-4" />
                      <span>
                        {uploadingChecklistDoc
                          ? "Uploading..."
                          : "Attach Private Supporting File (PDF/Image, <=10MB)"}
                      </span>
                      <input
                        type="file"
                        accept=".pdf,image/jpeg,image/png,image/webp"
                        onChange={(e) => void handleUploadSupportingFile(e)}
                        className="sr-only"
                      />
                    </label>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#0F1F14] mb-1">
                        Application Stage
                      </label>
                      <select
                        value={trackerDraft.status}
                        onChange={(e) =>
                          setTrackerDraft((p) => ({
                            ...p,
                            status: e.target.value as SchemeApplicationStatus,
                          }))
                        }
                        className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
                      >
                        {Object.entries(APPLICATION_STATUS_LABELS).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#0F1F14] mb-1">
                        Portal Reference / Acknowledgement No.
                      </label>
                      <input
                        type="text"
                        value={trackerDraft.referenceNumber}
                        onChange={(e) =>
                          setTrackerDraft((p) => ({ ...p, referenceNumber: e.target.value }))
                        }
                        placeholder="e.g., PMK-KA-2026-00412"
                        className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[42px]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#0F1F14] mb-1">
                        Submission Date
                      </label>
                      <input
                        type="date"
                        value={trackerDraft.submissionDate}
                        onChange={(e) =>
                          setTrackerDraft((p) => ({ ...p, submissionDate: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[42px]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#0F1F14] mb-1">
                        Follow-up / Cut-off Reminder
                      </label>
                      <input
                        type="date"
                        value={trackerDraft.reminderDate}
                        onChange={(e) =>
                          setTrackerDraft((p) => ({ ...p, reminderDate: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[42px]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#0F1F14] mb-1">
                      Personal Notes / CSC Officer Contact
                    </label>
                    <textarea
                      rows={3}
                      value={trackerDraft.notes}
                      onChange={(e) =>
                        setTrackerDraft((p) => ({ ...p, notes: e.target.value }))
                      }
                      placeholder="Track CSC receipt details, officer remarks, or pending papers..."
                      className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={savingApplication}
                      onClick={() => void handleSaveTracker()}
                      className="px-5 py-2.5 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] disabled:opacity-60 text-white text-xs font-semibold min-h-[42px]"
                    >
                      {savingApplication ? "Saving Tracker..." : "Save Application Tracker"}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setTrackerDraft((p) => ({ ...p, scheme: null }))
                      }
                      className="px-4 py-2.5 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#334438] min-h-[42px]"
                    >
                      Close Editor
                    </button>
                  </div>
                </div>
              </div>
            </section>
          )}

          <section className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileCheck2 className="w-5 h-5 text-[#16A34A]" />
                <h2 className="font-display text-lg font-bold text-[#0F1F14]">
                  Your Tracked Scheme Applications ({applications.length})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab("discover")}
                className="text-xs font-semibold text-[#0f4c29] hover:underline"
              >
                + Pick a Scheme to Track
              </button>
            </div>

            {applications.length === 0 ? (
              <p className="text-sm text-[#4B5E50]">
                No schemes tracked yet. Open any scheme in Discover or Saved Schemes and click{" "}
                <strong>Track Application</strong> to manage your readiness checklist and official portal reference ID.
              </p>
            ) : (
              <div className="divide-y divide-[#EEF4EE]">
                {applications.map((app) => {
                  const matchedScheme = mergedSchemes.find((s) => s.id === app.schemeId);
                  return (
                    <div
                      key={app.id}
                      className="py-4 flex flex-col md:flex-row md:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-display text-base font-bold text-[#0F1F14]">
                            {app.schemeTitle}
                          </h3>
                          <span className="text-xs font-semibold px-2.5 py-0.5 rounded-md bg-[#EAF5EC] text-[#14532D]">
                            {APPLICATION_STATUS_LABELS[app.status]}
                          </span>
                        </div>
                        <p className="text-xs text-[#4B5E50] font-mono tabular-nums">
                          Checklist: {app.checklistCompleted.length} items ready
                          {app.referenceNumber ? ` · Ref: ${app.referenceNumber}` : ""}
                          {app.submissionDate ? ` · Submitted: ${app.submissionDate}` : ""}
                          {app.reminderDate ? ` · Reminder: ${app.reminderDate}` : ""}
                        </p>
                        {app.notes && (
                          <p className="text-xs text-[#334438] whitespace-pre-wrap">{app.notes}</p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {matchedScheme && (
                          <button
                            type="button"
                            onClick={() => openTrackerForScheme(matchedScheme)}
                            className="px-3.5 py-2 rounded-lg border border-[#CBD8CB] hover:bg-[#EFF7F0] text-xs font-semibold text-[#14532D]"
                          >
                            Edit / Checklist
                          </button>
                        )}
                        {/^https?:\/\//i.test(app.officialUrl) && (
                          <a
                            href={app.officialUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#0f4c29] text-white text-xs font-semibold"
                          >
                            <span>Portal</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => void deleteSchemeApplicationInFirebase(app.id)}
                          aria-label={`Delete tracker entry for ${app.schemeTitle}`}
                          className="p-2 rounded-lg border border-[#FECACA] text-[#991B1B] hover:bg-[#FEF2F2]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* DISCOVER & SAVED VIEWS */}
      {activeTab !== "tracker" && (
        <>
          {/* Interactive Eligibility Checker */}
          <section className="rounded-2xl border border-[#DCE8DC] bg-white p-5 mb-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <ClipboardCheck className="w-5 h-5 text-[#16A34A]" />
                <div>
                  <h2 className="font-display text-lg font-bold text-[#0F1F14]">
                    {t.eligibilityHeading}
                  </h2>
                  <p className="text-xs text-[#4B5E50] tabular-nums">
                    {counts.eligible} Eligible · {counts.likely} Likely Eligible ·{" "}
                    {counts.moreInfo} More Info Needed · {counts.verify} Verify at Office ·{" "}
                    {counts.notEligible} Not Eligible
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCheckerOpen((v) => !v)}
                className="px-3.5 py-2 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#14532D] hover:bg-[#EFF7F0]"
              >
                {checkerOpen ? "Hide Checker Inputs" : "Edit Eligibility Profile"}
              </button>
            </div>

            {checkerOpen && (
              <div className="mt-4 pt-4 border-t border-[#EEF4EE] space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#0F1F14] mb-1">
                      State / UT
                    </label>
                    <select
                      value={evalState}
                      onChange={(e) => {
                        const next = e.target.value;
                        setEvalState(next);
                        setStateFilter(next);
                        const dists = getDistrictsForState(next);
                        setEvalDistrict(dists[0]?.name || "");
                        setDistrictFilter("All");
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
                    >
                      {INDIAN_STATES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#0F1F14] mb-1">
                      District
                    </label>
                    <select
                      value={evalDistrict}
                      onChange={(e) => setEvalDistrict(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
                    >
                      <option value="">All / Specify District</option>
                      {evalDistrictOptions.map((d) => (
                        <option key={d.name} value={d.name}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#0F1F14] mb-1">
                      Taluk / Block (Optional)
                    </label>
                    <input
                      type="text"
                      value={evalTaluk}
                      onChange={(e) => setEvalTaluk(e.target.value)}
                      placeholder="e.g., Pollachi / Kolar"
                      className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#0F1F14] mb-1">
                      Landholding (Acres)
                    </label>
                    <input
                      type="number"
                      step="0.25"
                      min="0"
                      value={evalLandAcres}
                      onChange={(e) => setEvalLandAcres(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[42px]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#0F1F14] mb-1">
                      Land Ownership Type
                    </label>
                    <select
                      value={evalOwnership}
                      onChange={(e) => setEvalOwnership(e.target.value as LandOwnershipType)}
                      className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
                    >
                      {OWNERSHIP_OPTIONS.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#0F1F14] mb-1">
                      Farmer Category
                    </label>
                    <select
                      value={evalCategory}
                      onChange={(e) => setEvalCategory(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
                    >
                      {FARMER_CATEGORY_OPTIONS.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#0F1F14] mb-1">
                      Irrigation Source
                    </label>
                    <select
                      value={evalIrrigation}
                      onChange={(e) => setEvalIrrigation(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
                    >
                      {IRRIGATION_AVAILABILITY_OPTIONS.map((i) => (
                        <option key={i} value={i}>
                          {i}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#0F1F14] mb-1">
                      Ration Card Category (Optional)
                    </label>
                    <select
                      value={evalRationCard}
                      onChange={(e) => setEvalRationCard(e.target.value as RationCardCategory)}
                      className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
                    >
                      {RATION_OPTIONS.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-[#0F1F14] mb-1">
                      Cultivated Crops (comma separated)
                    </label>
                    <input
                      type="text"
                      value={evalCropsText}
                      onChange={(e) => setEvalCropsText(e.target.value)}
                      placeholder="e.g., Ragi, Paddy, Coffee, Tea, Mustard"
                      className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#0F1F14] mb-1">
                      Income Bracket (Optional)
                    </label>
                    <select
                      value={evalIncomeBracket}
                      onChange={(e) => setEvalIncomeBracket(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
                    >
                      {INCOME_BRACKET_OPTIONS.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-end pb-1">
                    <label className="flex items-center gap-2 text-xs font-semibold text-[#0F1F14] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={evalHasLivestock}
                        onChange={(e) => setEvalHasLivestock(e.target.checked)}
                        className="w-4 h-4 accent-[#0f4c29]"
                      />
                      <span>Dairy / Livestock Keeper</span>
                    </label>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => void handleSaveEligibilityMatches()}
                    disabled={savingMatches}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] disabled:opacity-60 text-white text-xs font-semibold min-h-[40px]"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>
                      {savingMatches ? "Saving Matches..." : "Check & Save Eligibility Results"}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Search, Sort & Multi-Facet Filter Bar */}
          <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 mb-6 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <div className="relative lg:col-span-2">
                <Search className="w-4 h-4 text-[#5E7263] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t.searchPlaceholder}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                />
              </div>

              <select
                aria-label="Filter by state"
                value={stateFilter}
                onChange={(e) => {
                  setStateFilter(e.target.value);
                  setDistrictFilter("All");
                }}
                className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
              >
                <option value="All">All 28 States &amp; 8 UTs + Central</option>
                {INDIAN_STATES.map((st) => (
                  <option key={st} value={st}>
                    {st} + Central
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by district"
                value={districtFilter}
                onChange={(e) => setDistrictFilter(e.target.value)}
                className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
              >
                <option value="All">All Districts</option>
                {filterDistrictOptions.map((d) => (
                  <option key={d.name} value={d.name}>
                    {d.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by eligibility match"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
              >
                <option value="All">All Eligibility Statuses</option>
                <option value="eligible">Eligible ({counts.eligible})</option>
                <option value="likely_eligible">Likely Eligible ({counts.likely})</option>
                <option value="more_info_required">More Info Needed ({counts.moreInfo})</option>
                <option value="verification_required">Verify at Office ({counts.verify})</option>
                <option value="not_eligible">Not Eligible ({counts.notEligible})</option>
              </select>

              <div className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white min-h-[44px]">
                <ArrowUpDown className="w-3.5 h-3.5 text-[#5E7263] shrink-0" />
                <select
                  aria-label="Sort schemes"
                  value={sortBy}
                  onChange={(e) =>
                    setSortBy(
                      e.target.value as "eligibility" | "title_asc" | "newest_verified"
                    )
                  }
                  className="w-full bg-transparent text-sm focus:outline-none"
                >
                  <option value="eligibility">Sort: Eligibility Match</option>
                  <option value="title_asc">Sort: Title (A–Z)</option>
                  <option value="newest_verified">Sort: Recently Verified</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EEF4EE]">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#4B5E50] mr-1">
                  <Filter className="w-3.5 h-3.5" />
                  Level:
                </span>
                {["All", "Central", "State", "District"].map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setLevelFilter(lvl)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      levelFilter === lvl
                        ? "bg-[#0f4c29] text-white"
                        : "bg-[#F4F9F4] text-[#334438] hover:bg-[#EAF5EC]"
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      categoryFilter === cat
                        ? "bg-[#166534] text-white"
                        : "bg-[#F4F9F4] text-[#334438] hover:bg-[#EAF5EC]"
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Scheme Results */}
          {loading && mergedSchemes.length === 0 ? (
            <div className="rounded-2xl border border-[#DCE8DC] bg-white p-8 text-sm text-[#4B5E50]">
              {tr("common.loading")}
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl border border-[#DCE8DC] bg-white p-8 text-sm text-[#4B5E50]">
              {activeTab === "saved"
                ? tr("common.noData")
                : tr("common.noData")}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-xs text-[#4B5E50] tabular-nums">
                <span>
                  Showing {(safePage - 1) * ITEMS_PER_PAGE + 1}–
                  {Math.min(safePage * ITEMS_PER_PAGE, filtered.length)} of {filtered.length}{" "}
                  matching verified schemes
                </span>
                {compareIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCompareDrawerOpen(true)}
                    className="font-semibold text-[#0f4c29] hover:underline"
                  >
                    Open Side-by-Side Comparison ({compareIds.length}/3) →
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {paginatedResults.map(({ scheme, status, reasons, missingChecks }) => {
                  const badgeMeta = getEligibilityBadgeMeta(status);
                  const isSaved = savedMap.has(scheme.id);
                  const trackedApp = applicationsMap.get(scheme.id);
                  const isCompared = compareIds.includes(scheme.id);
                  const wfStatus = deriveWorkflowStatus(scheme);

                  return (
                    <article
                      key={scheme.id}
                      className="rounded-2xl border border-[#DCE8DC] bg-white p-6 flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-1">
                            <p className="text-xs font-semibold text-[#4B5E50]">
                              <span>{scheme.level || "Central"} Level</span>
                              <span aria-hidden="true"> · </span>
                              <span>{scheme.category}</span>
                              <span aria-hidden="true"> · </span>
                              <span
                                className={
                                  wfStatus === "needs_verification" ||
                                  wfStatus === "update_required" ||
                                  scheme.verificationStatus === "district_unverified"
                                    ? "text-[#92400E]"
                                    : "text-[#166534]"
                                }
                              >
                                {wfStatus === "update_required"
                                  ? "Check Renewal Window"
                                  : scheme.verificationStatus === "district_unverified" ||
                                    wfStatus === "needs_verification"
                                  ? t.needsVerificationLabel
                                  : "Verified Official Source"}
                              </span>
                            </p>
                            <h2 className="font-display text-xl font-bold text-[#0F1F14] pt-0.5">
                              {scheme.title}
                            </h2>
                            {scheme.alternativeName && (
                              <p className="text-xs font-medium text-[#5E7263]">
                                Also known as: {scheme.alternativeName}
                              </p>
                            )}
                            <p className="text-xs text-[#4B5E50]">
                              {scheme.department || scheme.ministryOrState}
                            </p>
                            <p className="text-xs font-medium text-[#166534]">
                              Applicability: {scheme.stateApplicability || scheme.ministryOrState}
                              {scheme.districtApplicability &&
                              scheme.districtApplicability.length > 0
                                ? ` (${scheme.districtApplicability.join(", ")})`
                                : ""}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => toggleCompareScheme(scheme.id)}
                              aria-label={
                                isCompared
                                  ? `Remove ${scheme.title} from compare`
                                  : `Compare ${scheme.title}`
                              }
                              title={isCompared ? "Selected for comparison" : "Compare scheme"}
                              className={`p-2 rounded-lg border transition-colors ${
                                isCompared
                                  ? "border-[#0f4c29] bg-[#0f4c29] text-white"
                                  : "border-[#DCE8DC] text-[#5E7263] hover:text-[#0f4c29]"
                              }`}
                            >
                              <GitCompareArrows className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleSave(scheme)}
                              aria-label={
                                isSaved ? `Unsave ${scheme.title}` : `Save ${scheme.title}`
                              }
                              className={`p-2 rounded-lg border transition-colors ${
                                isSaved
                                  ? "border-[#0f4c29] bg-[#EAF5EC] text-[#0f4c29]"
                                  : "border-[#DCE8DC] text-[#5E7263] hover:text-[#0f4c29]"
                              }`}
                            >
                              {isSaved ? (
                                <BookmarkCheck className="w-4 h-4" />
                              ) : (
                                <Bookmark className="w-4 h-4" />
                              )}
                            </button>
                            <Landmark className="w-5 h-5 text-[#16A34A]" />
                          </div>
                        </div>

                        {(scheme.benefitAmount || scheme.subsidyPercentage || scheme.maxBenefitLimit) && (
                          <div className="mt-3 flex flex-wrap gap-2 text-xs">
                            {scheme.benefitAmount && (
                              <span className="px-2.5 py-1 rounded-lg bg-[#EAF5EC] text-[#14532D] font-semibold">
                                Benefit: {scheme.benefitAmount}
                              </span>
                            )}
                            {scheme.subsidyPercentage && (
                              <span className="px-2.5 py-1 rounded-lg bg-[#F4F9F4] border border-[#DCE8DC] text-[#166534] font-semibold">
                                Subsidy: {scheme.subsidyPercentage}
                              </span>
                            )}
                            {scheme.maxBenefitLimit && (
                              <span className="px-2.5 py-1 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-[#334438]">
                                Cap: {scheme.maxBenefitLimit}
                              </span>
                            )}
                          </div>
                        )}

                        <p className="text-sm text-[#334438] mt-3 leading-relaxed">
                          {scheme.benefitSummary}
                        </p>

                        {/* Eligibility Breakdown */}
                        <div className={`mt-4 rounded-xl border p-3.5 text-xs space-y-2 ${badgeMeta.boxClass}`}>
                          <div className="flex items-center justify-between gap-2">
                            <span className={`font-bold flex items-center gap-1.5 ${badgeMeta.textClass}`}>
                              {badgeMeta.icon}
                              <span>
                                {t.eligibilityHeading}: {badgeMeta.label}
                              </span>
                            </span>
                          </div>

                          {reasons.length > 0 && (
                            <ul className="space-y-1 text-[#166534]">
                              {reasons.map((r, i) => (
                                <li key={i}>• {r}</li>
                              ))}
                            </ul>
                          )}

                          {missingChecks.length > 0 && (
                            <ul className="space-y-1 text-[#92400E]">
                              {missingChecks.map((m, i) => (
                                <li key={i}>• {m}</li>
                              ))}
                            </ul>
                          )}
                        </div>

                        <div className="mt-4 pt-3 border-t border-[#EEF4EE] space-y-2.5 text-xs sm:text-sm">
                          <div>
                            <p className="font-semibold text-[#0F1F14]">Official Eligibility Criteria</p>
                            <p className="text-[#4B5E50] mt-0.5">{scheme.eligibility}</p>
                          </div>

                          {scheme.documentsRequired.length > 0 && (
                            <div>
                              <p className="font-semibold text-[#0F1F14]">Required Documents</p>
                              <p className="text-[#4B5E50] mt-0.5">
                                {scheme.documentsRequired.join(" · ")}
                              </p>
                            </div>
                          )}

                          {scheme.applicationProcedure && (
                            <div>
                              <p className="font-semibold text-[#0F1F14]">How to Apply</p>
                              <p className="text-[#4B5E50] mt-0.5">{scheme.applicationProcedure}</p>
                            </div>
                          )}

                          {scheme.helpline && (
                            <p className="text-xs text-[#14532D] inline-flex items-center gap-1.5">
                              <Phone className="w-3.5 h-3.5" />
                              <span>Official Helpline: {scheme.helpline}</span>
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="mt-5 pt-4 border-t border-[#EEF4EE] space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5E7263] tabular-nums">
                          <span>Deadline: {scheme.deadline}</span>
                          <span>
                            {scheme.officialSourceName ? `${scheme.officialSourceName} · ` : ""}
                            {scheme.lastVerifiedDate
                              ? `Last verified: ${scheme.lastVerifiedDate}`
                              : "Verify latest dates on official portal"}
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {/^https?:\/\//i.test(scheme.officialUrl) && (
                            <a
                              href={scheme.officialUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] text-white text-xs font-semibold min-h-[40px]"
                            >
                              <span>{t.officialPortalBtn}</span>
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => openTrackerForScheme(scheme)}
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#CBD8CB] hover:bg-[#EFF7F0] text-[#14532D] text-xs font-semibold min-h-[40px]"
                          >
                            <FileCheck2 className="w-3.5 h-3.5" />
                            <span>
                              {trackedApp
                                ? `Tracked (${APPLICATION_STATUS_LABELS[trackedApp.status]})`
                                : t.trackBtn}
                            </span>
                          </button>
                          {(scheme.documentDownloadUrl && /^https?:\/\//i.test(scheme.documentDownloadUrl)) ||
                          (scheme.officialInfoUrl && /^https?:\/\//i.test(scheme.officialInfoUrl)) ? (
                            <a
                              href={scheme.documentDownloadUrl || scheme.officialInfoUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#CBD8CB] hover:bg-[#EFF7F0] text-[#14532D] text-xs font-semibold min-h-[40px]"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Guideline</span>
                            </a>
                          ) : null}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>

              {totalPages > 1 && (
                <div className="mt-6 flex items-center justify-between gap-3 rounded-2xl border border-[#DCE8DC] bg-white px-4 py-3 text-xs">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-[#CBD8CB] text-[#14532D] font-semibold disabled:opacity-40"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span>Previous</span>
                  </button>
                  <span className="font-mono tabular-nums text-[#334438]">
                    Page {safePage} of {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-[#CBD8CB] text-[#14532D] font-semibold disabled:opacity-40"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}

      {/* Side-by-Side Comparison Drawer */}
      {compareDrawerOpen && compareSchemes.length > 0 && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Compare government schemes"
        >
          <div className="bg-white w-full max-w-5xl max-h-[88vh] rounded-t-2xl sm:rounded-2xl border border-[#DCE8DC] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-[#EEF4EE] flex items-center justify-between gap-3 bg-[#F4F9F4]">
              <div className="flex items-center gap-2">
                <GitCompareArrows className="w-5 h-5 text-[#0f4c29]" />
                <h2 className="font-display text-lg font-bold text-[#0F1F14]">
                  Side-by-Side Scheme Comparison ({compareSchemes.length}/3)
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCompareIds([]);
                    setCompareDrawerOpen(false);
                  }}
                  className="text-xs font-semibold text-[#991B1B] hover:underline px-2 py-1"
                >
                  Clear All
                </button>
                <button
                  type="button"
                  onClick={() => setCompareDrawerOpen(false)}
                  aria-label="Close comparison drawer"
                  className="p-2 rounded-lg border border-[#CBD8CB] bg-white text-[#0F1F14]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 overflow-auto">
              <table className="w-full text-left text-xs sm:text-sm border-collapse">
                <thead>
                  <tr className="border-b border-[#DCE8DC]">
                    <th className="py-3 pr-4 font-semibold text-[#5E7263] w-40 align-top">
                      Attribute
                    </th>
                    {compareSchemes.map(({ scheme }) => (
                      <th key={scheme.id} className="py-3 px-3 font-display font-bold text-[#0F1F14] align-top min-w-[210px]">
                        <div className="flex items-start justify-between gap-2">
                          <span>{scheme.title}</span>
                          <button
                            type="button"
                            onClick={() => toggleCompareScheme(scheme.id)}
                            className="text-[11px] font-sans font-semibold text-[#991B1B] hover:underline shrink-0"
                          >
                            Remove
                          </button>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF4EE]">
                  <tr>
                    <td className="py-3 pr-4 font-semibold text-[#5E7263]">Level &amp; State</td>
                    {compareSchemes.map(({ scheme }) => (
                      <td key={scheme.id} className="py-3 px-3 text-[#334438]">
                        {scheme.level || "Central"} · {scheme.stateApplicability || "All India"}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 font-semibold text-[#5E7263]">Your Eligibility</td>
                    {compareSchemes.map(({ scheme, status }) => (
                      <td key={scheme.id} className="py-3 px-3 font-semibold text-[#14532D]">
                        {getEligibilityBadgeMeta(status).label}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 font-semibold text-[#5E7263]">Benefit / Subsidy</td>
                    {compareSchemes.map(({ scheme }) => (
                      <td key={scheme.id} className="py-3 px-3 text-[#334438]">
                        {[scheme.benefitAmount, scheme.subsidyPercentage, scheme.maxBenefitLimit]
                          .filter(Boolean)
                          .join(" · ") || scheme.benefitSummary}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 font-semibold text-[#5E7263]">Eligibility Norms</td>
                    {compareSchemes.map(({ scheme }) => (
                      <td key={scheme.id} className="py-3 px-3 text-[#4B5E50]">
                        {scheme.eligibility}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 font-semibold text-[#5E7263]">Documents</td>
                    {compareSchemes.map(({ scheme }) => (
                      <td key={scheme.id} className="py-3 px-3 text-[#4B5E50]">
                        {scheme.documentsRequired.join(", ") || "Verify on official portal"}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 font-semibold text-[#5E7263]">Deadline &amp; Helpline</td>
                    {compareSchemes.map(({ scheme }) => (
                      <td key={scheme.id} className="py-3 px-3 text-[#4B5E50]">
                        <p>{scheme.deadline}</p>
                        {scheme.helpline && <p className="text-xs text-[#14532D] mt-1">{scheme.helpline}</p>}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 font-semibold text-[#5E7263]">Official Portal</td>
                    {compareSchemes.map(({ scheme }) => (
                      <td key={scheme.id} className="py-3 px-3">
                        {/^https?:\/\//i.test(scheme.officialUrl) ? (
                          <a
                            href={scheme.officialUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#0f4c29] hover:underline"
                          >
                            <span>Open Official Site</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        ) : (
                          "—"
                        )}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

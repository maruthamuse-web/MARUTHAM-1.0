import {
  Activity,
  AlertCircle,
  Bell,
  BookOpen,
  CheckCircle2,
  Clock,
  Compass,
  Database,
  Download,
  Droplets,
  ExternalLink,
  FileUp,
  Landmark,
  Languages,
  LayoutDashboard,
  Lock,
  LogOut,
  Microscope,
  Pencil,
  Plug,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sprout,
  Store,
  Trash2,
  TrendingUp,
  Upload,
  Users,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AdminAiMonitoringManager } from "../../components/admin/AdminAiMonitoringManager";
import { AdminMarketplaceManager } from "../../components/admin/AdminMarketplaceManager";
import { AdminModerationManager } from "../../components/admin/AdminModerationManager";
import { AdminNotificationsManager } from "../../components/admin/AdminNotificationsManager";
import { AdminSchemesBulkManager } from "../../components/admin/AdminSchemesBulkManager";
import { AdminSessionsManager } from "../../components/admin/AdminSessionsManager";
import { CatalogIntelligenceManager } from "../../components/admin/CatalogIntelligenceManager";
import { CropDiagnosticsManager } from "../../components/admin/CropDiagnosticsManager";
import { FieldTelemetryManager } from "../../components/admin/FieldTelemetryManager";
import { MandiPricesManager } from "../../components/admin/MandiPricesManager";
import { SystemLogsManager } from "../../components/admin/SystemLogsManager";
import { AutoRepairDashboard } from "../../components/admin/AutoRepairDashboard";
import { AdminFarmerAnalytics } from "../../components/admin/AdminFarmerAnalytics";
import { AdminIntegrationsPanel } from "../../components/admin/AdminIntegrationsPanel";
import { AdminDemoSimulatorPanel } from "../../components/admin/AdminDemoSimulatorPanel";
import { useAdminSecurity } from "../../components/admin/AdminMfaGate";
import { AdminSecurityAuditPanel } from "../../components/admin/AdminSecurityAuditPanel";
import { AdminTranslationsManager } from "../../components/admin/AdminTranslationsManager";
import { SafetyCentrePanel } from "../../components/admin/SafetyCentrePanel";
import { AdminDeleteConfirmModal } from "../../components/admin/AdminDeleteConfirmModal";
import { ChatbotHealthIndicator } from "../../components/ChatbotHealthIndicator";
import { LanguageSelector } from "../../components/LanguageSelector";
import { apiFetch } from "../../services/apiClient";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import { useAdminIdleTimeout } from "../../hooks/useAdminIdleTimeout";
import {
  subscribeCropDiagnosesQueue,
  subscribeFieldTelemetryZones,
  subscribeMandiPrices,
  type TelemetrySyncTransport,
} from "../../services/adminRealtimeService";
import {
  addMarketplaceCategoryInFirebase,
  answerExpertQuestionInFirebase,
  createCropInFirebase,
  createDiseaseInFirebase,
  DEFAULT_DATASET_CATEGORIES,
  deleteCropFromFirebase,
  deleteDatasetFromFirebase,
  deleteDiseaseFromFirebase,
  deleteExpertQuestionInFirebase,
  deleteSchemeFromFirebase,
  replaceDatasetInFirebase,
  reprocessDatasetInFirebase,
  saveSchemeToFirebase,
  subscribeAdminUsersAndLogs,
  subscribeAllMarketplaceListingsForAdmin,
  subscribeCommunityPosts,
  subscribeCrops,
  subscribeDatasetCategories,
  subscribeDatasets,
  subscribeDiseases,
  subscribeExpertQuestions,
  subscribeMarketplace,
  subscribeProcessingJobs,
  subscribeSchemes,
  toggleDatasetActiveStatusInFirebase,
  toggleUserAccountStatusInFirebase,
  updateUserRoleInFirebase,
  uploadDatasetToFirebase,
} from "../../services/firestoreService";
import { ensureCropCalendarCatalogSeeded } from "../../services/cropCalendarService";
import { subscribeCommunityReports } from "../../services/modulesFirestoreService";
import { updateDatasetVerificationStatusInFirebase } from "../../services/personalizedFirestoreService";
import {
  subscribeAuthActivityLogs,
  subscribeUserSessions,
} from "../../services/sessionService";
import type {
  AdminActivityLog,
  AuthActivityLogRecord,
  AuthUser,
  CommunityPost,
  CommunityReportRecord,
  CropDiagnosisReview,
  CropInfo,
  DatasetCategory,
  DatasetItem,
  DatasetProcessingJob,
  DiseaseInfo,
  ExpertQuestion,
  FarmerScheme,
  FieldTelemetryZone,
  MandiPriceEntry,
  MarketplaceListing,
  UserRole,
  UserSessionRecord,
} from "../../types/marutham";

type AdminTab =
  | "overview"
  | "mandi"
  | "diagnostics"
  | "outbreaks"
  | "ai_monitoring"
  | "telemetry"
  | "logs"
  | "sessions"
  | "moderation"
  | "datasets"
  | "notifications"
  | "schemes"
  | "marketplace"
  | "agronomy"
  | "content"
  | "users"
  | "auto_repair"
  | "farmer_analytics"
  | "integrations"
  | "security_audit"
  | "safety_centre"
  | "translations"
  | "settings";

function formatErrorMessage(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  try {
    const parsed = JSON.parse(err.message) as { error?: string; path?: string };
    if (parsed?.error) {
      return `${parsed.error}${parsed.path ? ` (${parsed.path})` : ""}`;
    }
  } catch {
    // not JSON
  }
  return err.message || fallback;
}

interface AdminDashboardPageProps {
  onReplaySplash?: () => void;
}

export function AdminDashboardPage({ onReplaySplash }: AdminDashboardPageProps) {
  const navigate = useNavigate();
  const { user, logout, connectionStatus, refreshConnectionStatus, createAdminAccount } = useAuth();
  const { t } = useLanguage();
  const { aalLevel, downgradeMfaSession } = useAdminSecurity();
  const { isWarningVisible, formattedRemaining, resetTimer } = useAdminIdleTimeout({
    timeoutMs: 60 * 60 * 1000,
    warningMs: 2 * 60 * 1000,
    enabled: aalLevel === "aal2",
    onTimeout: () => {
      void downgradeMfaSession("60-minute inactivity auto-lock");
    },
  });
  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [testingConn, setTestingConn] = useState(false);

  // Real-time Firestore & RTDB state
  const [mandiPrices, setMandiPrices] = useState<MandiPriceEntry[]>([]);
  const [cropDiagnoses, setCropDiagnoses] = useState<CropDiagnosisReview[]>([]);
  const [telemetryZones, setTelemetryZones] = useState<FieldTelemetryZone[]>([]);
  const [telemetryTransport, setTelemetryTransport] =
    useState<TelemetrySyncTransport>("firestore_mirror");
  const [datasets, setDatasets] = useState<DatasetItem[]>([]);
  const [jobs, setJobs] = useState<DatasetProcessingJob[]>([]);
  const [categories, setCategories] = useState<DatasetCategory[]>(DEFAULT_DATASET_CATEGORIES);
  const [schemes, setSchemes] = useState<FarmerScheme[]>([]);
  const [crops, setCrops] = useState<CropInfo[]>([]);
  const [diseases, setDiseases] = useState<DiseaseInfo[]>([]);
  const [mktCategories, setMktCategories] = useState<string[]>([]);
  const [mktListings, setMktListings] = useState<MarketplaceListing[]>([]);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [activityLogs, setActivityLogs] = useState<AdminActivityLog[]>([]);
  const [expertQuestions, setExpertQuestions] = useState<ExpertQuestion[]>([]);
  const [userSessions, setUserSessions] = useState<UserSessionRecord[]>([]);
  const [authLogs, setAuthLogs] = useState<AuthActivityLogRecord[]>([]);
  const [communityReports, setCommunityReports] = useState<CommunityReportRecord[]>([]);
  const [communityPosts, setCommunityPosts] = useState<CommunityPost[]>([]);
  const [adminMktListings, setAdminMktListings] = useState<MarketplaceListing[]>([]);
  const [userSearch, setUserSearch] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState<"all" | UserRole>("all");
  const [userStatusFilter, setUserStatusFilter] = useState<"all" | "active" | "disabled">("all");

  // Dataset Management state
  const [dsForm, setDsForm] = useState({
    name: "",
    description: "",
    categorySlug: "crop-diseases",
    tags: "",
    source: "",
    sourceUrl: "",
    region: "All India",
  });
  const [dsSearch, setDsSearch] = useState("");
  const [dsCategoryFilter, setDsCategoryFilter] = useState("all");
  const [dsStatusFilter, setDsStatusFilter] = useState<"all" | "active" | "inactive" | "verified">("all");
  const [dsFile, setDsFile] = useState<File | null>(null);
  const dsFileInputRef = useRef<HTMLInputElement | null>(null);
  const schemeDocInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingDs, setUploadingDs] = useState(false);
  const [confirmDeleteDsId, setConfirmDeleteDsId] = useState<string | null>(null);
  const [replacingDsId, setReplacingDsId] = useState<string | null>(null);
  const [inspectDs, setInspectDs] = useState<DatasetItem | null>(null);

  // Scheme Management state
  const [editingSchemeId, setEditingSchemeId] = useState<string | null>(null);
  const [schemeForm, setSchemeForm] = useState({
    title: "",
    ministryOrState: "",
    department: "",
    level: "Central" as "Central" | "State" | "District",
    stateApplicability: "All India",
    districtApplicability: "",
    category: "Financial Assistance",
    benefitSummary: "",
    eligibility: "",
    applicationProcedure: "",
    documentsRequired: "",
    officialUrl: "",
    deadline: "Open Year-Round",
    lastVerifiedDate: new Date().toISOString().slice(0, 10),
    verificationStatus: "verified" as "verified" | "district_unverified",
  });
  const [schemeDoc, setSchemeDoc] = useState<File | null>(null);
  const [savingScheme, setSavingScheme] = useState(false);
  const [confirmDeleteSchemeId, setConfirmDeleteSchemeId] = useState<string | null>(null);

  // Content Management state
  const [newMktCat, setNewMktCat] = useState("");
  const [cropForm, setCropForm] = useState({
    cropName: "",
    scientificName: "",
    season: "Kharif",
    soilType: "",
    waterRequirement: "",
    durationDays: "110",
    recommendedFertilizer: "",
    sowingGuide: "",
    harvestGuide: "",
  });
  const [diseaseForm, setDiseaseForm] = useState<{
    diseaseName: string;
    affectedCrop: string;
    pathogenType: DiseaseInfo["pathogenType"];
    symptoms: string;
    organicRemedy: string;
    chemicalRemedy: string;
    preventionSteps: string;
    severity: DiseaseInfo["severity"];
  }>({
    diseaseName: "",
    affectedCrop: "",
    pathogenType: "Fungal",
    symptoms: "",
    organicRemedy: "",
    chemicalRemedy: "",
    preventionSteps: "",
    severity: "Moderate",
  });
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({});
  const [deleteExpertTarget, setDeleteExpertTarget] = useState<ExpertQuestion | null>(null);
  const [deletingExpertBusy, setDeletingExpertBusy] = useState(false);

  // User Management state
  const [newAdminForm, setNewAdminForm] = useState<{
    fullName: string;
    email: string;
    password: string;
    role: "admin" | "super_admin";
  }>({
    fullName: "",
    email: "",
    password: "",
    role: "admin",
  });

  useEffect(() => {
    if (user) {
      void ensureCropCalendarCatalogSeeded(true);
    }
  }, [user]);

  useEffect(() => {
    if (!user || user.emailVerified === false || (user.role !== "admin" && user.role !== "super_admin")) {
      return;
    }

    const onSubErr = (err: Error) => {
      setError(formatErrorMessage(err, "Failed to sync real-time Firestore data."));
    };

    const isSuper = user.role === "super_admin";
    const unsubs = [
      subscribeMandiPrices(setMandiPrices, onSubErr),
      subscribeCropDiagnosesQueue(setCropDiagnoses, onSubErr),
      subscribeFieldTelemetryZones((zones, transport) => {
        setTelemetryZones(zones);
        setTelemetryTransport(transport);
      }, onSubErr),
      subscribeDatasetCategories(setCategories, onSubErr),
      subscribeDatasets(setDatasets, onSubErr),
      subscribeProcessingJobs(setJobs, onSubErr),
      subscribeSchemes(setSchemes, onSubErr, false),
      subscribeCrops(setCrops, onSubErr),
      subscribeDiseases(setDiseases, onSubErr),
      subscribeMarketplace(({ categories: cats, listings }) => {
        setMktCategories(cats);
        setMktListings(listings);
      }, onSubErr),
      subscribeAdminUsersAndLogs(setUsers, setActivityLogs, onSubErr),
      subscribeExpertQuestions(setExpertQuestions, onSubErr),
      subscribeUserSessions(isSuper, setUserSessions, onSubErr),
      subscribeAuthActivityLogs(isSuper, setAuthLogs, onSubErr),
      subscribeCommunityReports(setCommunityReports, onSubErr),
      subscribeCommunityPosts(setCommunityPosts, onSubErr, true),
      subscribeAllMarketplaceListingsForAdmin(setAdminMktListings, onSubErr),
    ];

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [user?.id, user?.role, user?.emailVerified]);

  const overviewStats = useMemo(() => {
    const totalFarmers = users.filter((u) => u.role === "farmer").length;
    const now = Date.now();
    const activeSessionUserIds = new Set(
      userSessions
        .filter((s) => {
          if (s.sessionStatus !== "active") return false;
          const beatMs = s.lastActivityAt ? new Date(s.lastActivityAt).getTime() : new Date(s.loginAt).getTime();
          return now - beatMs < 15 * 60 * 1000;
        })
        .map((s) => s.userId)
    );
    const onlineFarmers = users.filter((u) => {
      if (u.role !== "farmer") return false;
      const t = u.lastLoginAt ? new Date(u.lastLoginAt).getTime() : 0;
      return activeSessionUserIds.has(u.id) || (t > 0 && now - t < 15 * 60 * 1000);
    }).length;
    const active30dFarmers = users.filter((u) => {
      if (u.role !== "farmer") return false;
      const t = u.lastLoginAt ? new Date(u.lastLoginAt).getTime() : (u.createdAt ? new Date(u.createdAt).getTime() : 0);
      return t > 0 && now - t < 30 * 24 * 60 * 60 * 1000;
    }).length;
    const totalLogins =
      authLogs.filter((l) => l.eventType === "login_success").length ||
      activityLogs.filter((a) => a.action === "farmer.login" || a.action === "admin.login").length;
    const pendingDiagnoses = cropDiagnoses.filter((d) => d.reviewStatus === "pending_review").length;
    const avgSoilMoisture =
      telemetryZones.length > 0
        ? Math.round(
            telemetryZones.reduce((acc, z) => acc + z.soilMoisturePct, 0) / telemetryZones.length
          )
        : 0;
    const activePumps = telemetryZones.filter((z) => z.pumpActive || z.valveOpen).length;
    return {
      totalFarmers,
      onlineFarmers,
      active30dFarmers,
      totalLogins,
      pendingDiagnoses,
      avgSoilMoisture,
      activePumps,
      totalZones: telemetryZones.length,
      totalDatasets: datasets.length,
      totalSchemes: schemes.filter((s) => s.isActive).length,
      activeMarketplaceListings: mktListings.length,
    };
  }, [users, userSessions, cropDiagnoses, telemetryZones, datasets, schemes, mktListings, authLogs, activityLogs]);

  const overviewChartData = useMemo(() => {
    if (telemetryZones.length === 0) return [];
    const maxLen = Math.max(...telemetryZones.map((z) => z.history.length), 0);
    const points: Array<Record<string, string | number>> = [];
    for (let i = 0; i < maxLen; i += 1) {
      const row: Record<string, string | number> = {
        time: telemetryZones[0]?.history[i]?.timeLabel || `T${i + 1}`,
      };
      telemetryZones.forEach((z) => {
        row[z.zoneName] = z.history[i]?.soilMoisturePct ?? z.soilMoisturePct;
      });
      points.push(row);
    }
    return points;
  }, [telemetryZones]);

  const handleTestConnection = async () => {
    setTestingConn(true);
    try {
      const res = await refreshConnectionStatus();
      if (res.connected) {
        setNotice(`Verified live Cloud Firestore connection (${res.projectId}).`);
      } else {
        setError(`Firestore connection check failed: ${res.message}`);
      }
    } finally {
      setTestingConn(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate("/console/login");
  };

  const handleDatasetUpload = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!dsFile) {
      setError("Please select a dataset file (CSV, Excel, JSON, Image, or ZIP).");
      return;
    }
    if (dsFile.size > 25 * 1024 * 1024) {
      setError("Dataset file must be 25 MB or smaller.");
      return;
    }
    setUploadingDs(true);
    setError(null);
    setNotice(null);

    try {
      const category =
        categories.find((c) => c.slug === dsForm.categorySlug) || categories[0] || DEFAULT_DATASET_CATEGORIES[0];
      const result = await uploadDatasetToFirebase({
        file: dsFile,
        name: dsForm.name,
        description: dsForm.description,
        category,
        tags: dsForm.tags,
        source: dsForm.source,
        sourceUrl: dsForm.sourceUrl,
        region: dsForm.region,
        actor: user,
      });

      setNotice(
        `Dataset "${dsForm.name}" uploaded to Firebase Storage and indexed (${result.rowCount} unique records, ${result.duplicateRowsSkipped} duplicate rows skipped) for ${result.targetModule}.`
      );
      setDsForm({
        name: "",
        description: "",
        categorySlug: dsForm.categorySlug,
        tags: "",
        source: "",
        sourceUrl: "",
        region: "All India",
      });
      setDsFile(null);
      if (dsFileInputRef.current) dsFileInputRef.current.value = "";
    } catch (err) {
      setError(formatErrorMessage(err, "Failed to upload dataset."));
    } finally {
      setUploadingDs(false);
    }
  };

  const handleReplaceFile = async (dataset: DatasetItem, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    setReplacingDsId(dataset.id);
    setError(null);
    setNotice(null);
    try {
      const res = await replaceDatasetInFirebase({ dataset, file, actor: user });
      setNotice(`Dataset replaced with v${res.version} (${res.fileName}).`);
    } catch (err) {
      setError(formatErrorMessage(err, "Failed to replace dataset."));
    } finally {
      setReplacingDsId(null);
      e.target.value = "";
    }
  };

  const handleReprocessDataset = async (dataset: DatasetItem) => {
    if (!user) return;
    setError(null);
    setNotice(null);
    try {
      await reprocessDatasetInFirebase(dataset, user);
      setNotice("Dataset schema re-validated and processing job logged in Firestore.");
    } catch (err) {
      setError(formatErrorMessage(err, "Reprocess failed."));
    }
  };

  const handleDeleteDataset = async (dataset: DatasetItem) => {
    if (!user) return;
    setError(null);
    setNotice(null);
    try {
      await deleteDatasetFromFirebase(dataset, user);
      setConfirmDeleteDsId(null);
      if (inspectDs?.id === dataset.id) setInspectDs(null);
      setNotice("Dataset removed from Firebase Storage and Firestore.");
    } catch (err) {
      setError(formatErrorMessage(err, "Delete failed."));
    }
  };

  const handleSaveScheme = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingScheme(true);
    setError(null);
    setNotice(null);
    try {
      const editingScheme = editingSchemeId
        ? schemes.find((s) => s.id === editingSchemeId) || null
        : null;
      await saveSchemeToFirebase({
        editingScheme,
        form: schemeForm,
        documentFile: schemeDoc,
        actor: user,
      });

      setNotice(editingSchemeId ? "Farmer scheme updated in Firestore." : "New farmer scheme published.");
      setEditingSchemeId(null);
      setSchemeForm({
        title: "",
        ministryOrState: "",
        department: "",
        level: "Central",
        stateApplicability: "All India",
        districtApplicability: "",
        category: "Financial Assistance",
        benefitSummary: "",
        eligibility: "",
        applicationProcedure: "",
        documentsRequired: "",
        officialUrl: "",
        deadline: "Open Year-Round",
        lastVerifiedDate: new Date().toISOString().slice(0, 10),
        verificationStatus: "verified",
      });
      setSchemeDoc(null);
      if (schemeDocInputRef.current) schemeDocInputRef.current.value = "";
    } catch (err) {
      setError(formatErrorMessage(err, "Failed to save scheme."));
    } finally {
      setSavingScheme(false);
    }
  };

  const handleDeleteScheme = async (scheme: FarmerScheme) => {
    if (!user) return;
    setError(null);
    try {
      await deleteSchemeFromFirebase(scheme, user);
      setConfirmDeleteSchemeId(null);
      setNotice("Scheme deleted.");
    } catch (err) {
      setError(formatErrorMessage(err, "Failed to delete scheme."));
    }
  };

  const handleAddCrop = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError(null);
    try {
      await createCropInFirebase(
        { ...cropForm, durationDays: Number(cropForm.durationDays) },
        user
      );
      setCropForm({
        cropName: "",
        scientificName: "",
        season: "Kharif",
        soilType: "",
        waterRequirement: "",
        durationDays: "110",
        recommendedFertilizer: "",
        sowingGuide: "",
        harvestGuide: "",
      });
      setNotice("Crop guide added to Firestore Crop Knowledge Library.");
    } catch (err) {
      setError(formatErrorMessage(err, "Failed to save crop entry."));
    }
  };

  const handleAddDisease = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError(null);
    try {
      await createDiseaseInFirebase(diseaseForm, user);
      setDiseaseForm({
        diseaseName: "",
        affectedCrop: "",
        pathogenType: "Fungal",
        symptoms: "",
        organicRemedy: "",
        chemicalRemedy: "",
        preventionSteps: "",
        severity: "Moderate",
      });
      setNotice("Disease entry added to Firestore Pest & Weed Library.");
    } catch (err) {
      setError(formatErrorMessage(err, "Failed to save disease entry."));
    }
  };

  const handleAddMktCategory = async (e: FormEvent) => {
    e.preventDefault();
    if (!newMktCat.trim() || !user) return;
    setError(null);
    try {
      await addMarketplaceCategoryInFirebase(mktCategories, newMktCat, user);
      setNewMktCat("");
      setNotice("Marketplace category updated in Firestore.");
    } catch (err) {
      setError(formatErrorMessage(err, "Failed to add marketplace category."));
    }
  };

  const handleAnswerExpertQuestion = async (questionId: string) => {
    if (!user) return;
    const answer = (answerDrafts[questionId] || "").trim();
    if (!answer) return;
    setError(null);
    try {
      await answerExpertQuestionInFirebase(questionId, answer, user.fullName, user);
      setAnswerDrafts((prev) => ({ ...prev, [questionId]: "" }));
      setNotice("Specialist response published to Expert Connect.");
    } catch (err) {
      setError(formatErrorMessage(err, "Failed to publish answer."));
    }
  };

  const handleConfirmDeleteExpertQuestion = async (reason: string) => {
    if (!user || !deleteExpertTarget) return;
    setDeletingExpertBusy(true);
    setError(null);
    try {
      await apiFetch("/api/console/messages/soft-delete", {
        method: "POST",
        body: JSON.stringify({
          sourceModule: "expert_question",
          originalId: deleteExpertTarget.id,
          titleOrPreview: deleteExpertTarget.question,
          authorName: deleteExpertTarget.farmerName,
          payloadSnapshot: deleteExpertTarget,
          deletionReason: reason,
        }),
      });
      await deleteExpertQuestionInFirebase(deleteExpertTarget.id, user);
      setDeleteExpertTarget(null);
      setNotice("Expert question archived in Safety Centre and removed.");
    } catch (err) {
      setError(formatErrorMessage(err, "Failed to delete expert question."));
    } finally {
      setDeletingExpertBusy(false);
    }
  };

  const handleCreateAdmin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await createAdminAccount(newAdminForm);
      setNewAdminForm({ fullName: "", email: "", password: "", role: "admin" });
      setNotice("New administrator account created and verification email dispatched.");
    } catch (err) {
      setError(formatErrorMessage(err, "Could not create administrator."));
    }
  };

  const handleUpdateUserRole = async (targetUser: AuthUser, role: UserRole) => {
    if (!user) return;
    setError(null);
    setNotice(null);
    try {
      await updateUserRoleInFirebase(targetUser, role, user);
      setNotice(`Updated permissions for ${targetUser.email}.`);
    } catch (err) {
      setError(formatErrorMessage(err, "Failed to update user role."));
    }
  };

  const handleToggleAccountStatus = async (
    targetUser: AuthUser,
    nextStatus: "active" | "disabled"
  ) => {
    if (!user) return;
    setError(null);
    setNotice(null);
    try {
      await toggleUserAccountStatusInFirebase(targetUser, nextStatus, user);
      setNotice(`Account for ${targetUser.email} marked as ${nextStatus}.`);
    } catch (err) {
      setError(formatErrorMessage(err, "Failed to update account status."));
    }
  };

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      const roleOk = userRoleFilter === "all" || u.role === userRoleFilter;
      const st = u.accountStatus === "disabled" ? "disabled" : "active";
      const statusOk = userStatusFilter === "all" || st === userStatusFilter;
      const qOk =
        !q ||
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.district || "").toLowerCase().includes(q) ||
        (u.state || "").toLowerCase().includes(q) ||
        (u.taluk || "").toLowerCase().includes(q);
      return roleOk && statusOk && qOk;
    });
  }, [users, userSearch, userRoleFilter, userStatusFilter]);

  const openReportsCount = useMemo(
    () => communityReports.filter((r) => r.status === "open").length,
    [communityReports]
  );

  const primarySectionsNav: Array<{
    id: AdminTab;
    label: string;
    icon: typeof LayoutDashboard;
    matchTabs: AdminTab[];
    badgeCount?: number;
  }> = [
    { id: "overview", label: t("admin.overview"), icon: LayoutDashboard, matchTabs: ["overview"] },
    {
      id: "diagnostics",
      label: t("admin.diagnostics"),
      icon: Microscope,
      matchTabs: ["diagnostics", "outbreaks", "ai_monitoring", "auto_repair"],
      badgeCount: overviewStats.pendingDiagnoses,
    },
    { id: "datasets", label: t("admin.datasets"), icon: Database, matchTabs: ["datasets"] },
    { id: "notifications", label: t("admin.notifications"), icon: Bell, matchTabs: ["notifications"] },
    {
      id: "marketplace",
      label: t("admin.marketplace"),
      icon: Store,
      matchTabs: ["marketplace", "moderation"],
      badgeCount: openReportsCount,
    },
    { id: "schemes", label: t("admin.schemes"), icon: Landmark, matchTabs: ["schemes"] },
    {
      id: "users",
      label: t("admin.users"),
      icon: Users,
      matchTabs: ["users", "farmer_analytics", "sessions"],
    },
    {
      id: "integrations",
      label: t("admin.integrations"),
      icon: Plug,
      matchTabs: ["integrations"],
    },
    {
      id: "translations",
      label: t("admin.translations"),
      icon: Languages,
      matchTabs: ["translations"],
    },
    {
      id: "safety_centre",
      label: t("admin.safetyCentre"),
      icon: ShieldAlert,
      matchTabs: ["safety_centre"],
    },
    {
      id: "security_audit",
      label: t("admin.securityAudit"),
      icon: ShieldCheck,
      matchTabs: ["security_audit"],
    },
    {
      id: "settings",
      label: t("admin.settings"),
      icon: Settings,
      matchTabs: ["settings", "mandi", "telemetry", "agronomy", "content", "logs"],
    },
  ];

  const isAiSection = ["diagnostics", "outbreaks", "ai_monitoring", "auto_repair"].includes(activeTab);
  const isMarketplaceSection = ["marketplace", "moderation"].includes(activeTab);
  const isUsersSection = ["users", "farmer_analytics", "sessions"].includes(activeTab);
  const isSettingsSection = ["settings", "mandi", "telemetry", "agronomy", "content", "logs"].includes(activeTab);

  const tabTitles: Record<AdminTab, { title: string; subtitle: string }> = {
    overview: {
      title: "Operations Overview",
      subtitle: "Real-time farmer reach, AI plant diagnostics queue, field moisture, and active pumps.",
    },
    mandi: {
      title: "Settings · Mandi Market Prices",
      subtitle: "Manage live APMC commodity benchmark rates synced immediately to farmer screens.",
    },
    diagnostics: {
      title: "AI Diagnostics · Crop Scan Review",
      subtitle: "Inspect Gemini AI leaf scan predictions, confidence scores, and issue agronomist overrides.",
    },
    outbreaks: {
      title: "AI Diagnostics · 10 km Outbreak Radar Moderation",
      subtitle: "Verify or dismiss anonymized 1.5 km grid-snapped pest and disease outbreak clusters.",
    },
    ai_monitoring: {
      title: "AI Diagnostics · Engine & Grounding Monitor",
      subtitle: "Live server-side Gemini metrics, tool invocation counts, anonymized feedback ratings, and scheme health.",
    },
    telemetry: {
      title: "Settings · Field Telemetry & IoT Control",
      subtitle: "Monitor soil moisture, NPK concentrations, and operate automated Zone A/B/C drip valves.",
    },
    logs: {
      title: "Settings · System Logs & Firebase Health",
      subtitle: "Live audit trail of database mutations, API status probes, and administrator activity.",
    },
    sessions: {
      title: "Users · Sessions & Auth Security Logs",
      subtitle: "Track verified login/logout timestamps, active sessions, and immutable auth security trails.",
    },
    moderation: {
      title: "Marketplace · Community & Post Moderation",
      subtitle: "Review farmer reports, moderate community posts, and manage marketplace listings.",
    },
    datasets: {
      title: "Dataset Pipeline Management",
      subtitle: "Upload, validate, and sync CSV, Excel, JSON, or image datasets with Firebase Storage.",
    },
    notifications: {
      title: "Farmer Notifications & Broadcasts",
      subtitle: "Compose targeted advisories across 10 categories with live preview, read stats, and instant delivery.",
    },
    schemes: {
      title: "Government Schemes & Bulk Importer",
      subtitle: "Publish, verify, and bulk import official Central, State, and UT agricultural schemes.",
    },
    marketplace: {
      title: "Agri E-Commerce Catalog & Seller Verification",
      subtitle: "Manage verified agricultural products, prices, authorized sellers, CSV imports, and external link health.",
    },
    agronomy: {
      title: "Settings · Crops, Rules & Calendar Intelligence",
      subtitle: "Maintain district-level crop suitability, advisories, and crop calendar templates.",
    },
    content: {
      title: "Settings · Knowledge Library & Q&A",
      subtitle: "Manage verified crop profiles, pest remedies, expert Q&A, and marketplace categories.",
    },
    users: {
      title: "Users & Role-Based Access",
      subtitle: "Manage registered farmers and Super Admin / Administrator role assignments.",
    },
    auto_repair: {
      title: "AI Diagnostics · Self-Healing Engine",
      subtitle: "Autonomous self-healing monitoring, circuit breaker retry logs, and database recovery control.",
    },
    farmer_analytics: {
      title: "Users · Farmer Registration & Activity Analytics",
      subtitle: "Accurate database counters, active sessions, registration trends, and state distributions.",
    },
    integrations: {
      title: "External API Integrations & Outbreak Queue",
      subtitle: "Inspect live health of Gemini, Supabase PostGIS, Open-Meteo, Sentinel-2, ONDC, e-NAM, and Bhashini.",
    },
    safety_centre: {
      title: "MARUTHAM Safety Centre",
      subtitle: "Verified live health lights, Shield alerts, soft-delete archive, backups, and self-healing readiness.",
    },
    security_audit: {
      title: "Zero-Trust Security & Immutable Audit Logs",
      subtitle: "Live append-only admin audit trail, before/after JSON diffs, AAL2 MFA enforcement, and privileged action proxy.",
    },
    translations: {
      title: t("admin.i18n.heading"),
      subtitle: t("admin.i18n.subtitle"),
    },
    settings: {
      title: "Platform Settings & Demo Mode Simulator",
      subtitle: "Launch isolated admin demo walkthroughs, configure agronomy rules, mandi feeds, and audit logs.",
    },
  };

  const adminInitials = (user?.fullName || user?.email || "MA")
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="min-h-screen bg-[#f5f9f6] text-[#0f172a] flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="lg:w-[260px] bg-[#ffffff] border-b lg:border-b-0 lg:border-r border-[#DCE8DC] p-4 flex flex-col justify-between shrink-0">
        <div>
          <div className="flex items-center justify-between lg:justify-start gap-2.5 px-2 py-2 mb-5">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#0f4c29] flex items-center justify-center text-white shrink-0">
                <Sprout className="w-5 h-5" />
              </div>
              <div>
                <span className="font-display font-bold text-base text-[#0f4c29] block leading-tight">
                  MARUTHAM
                </span>
                <span className="text-[11px] font-medium text-[#64748B]">Admin Operations</span>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <p className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                Admin Operations
              </p>
              <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
                {primarySectionsNav.map((item) => {
                  const Icon = item.icon;
                  const active = item.matchTabs.includes(activeTab);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveTab(item.id)}
                      className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors min-h-[42px] ${
                        active
                          ? "bg-[#0f4c29] text-white"
                          : "text-[#334155] hover:bg-[#f5f9f6]"
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{item.label}</span>
                      </span>
                      {typeof item.badgeCount === "number" && item.badgeCount > 0 && (
                        <span
                          className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums font-bold ${
                            active
                              ? "bg-[#f59e0b] text-[#0f172a]"
                              : "bg-[#FEF3C7] text-[#92400E]"
                          }`}
                        >
                          {item.badgeCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>
            </div>
          </div>
        </div>

        <div className="hidden lg:block pt-5 mt-5 border-t border-[#EEF4EE] space-y-2">
          <Link
            to="/"
            className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-[#0f4c29] hover:bg-[#f5f9f6]"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Open Farmer Portal</span>
          </Link>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-[#DC2626] hover:bg-[#FEF2F2]"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Branded Header */}
        <header className="bg-[#ffffff] border-b border-[#DCE8DC] px-4 sm:px-8 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-xl font-bold text-[#0f172a] truncate">
              {tabTitles[activeTab].title}
            </h1>
            <p className="text-xs text-[#64748B] truncate">{tabTitles[activeTab].subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <LanguageSelector variant="compact" />

            {/* Live Firebase Sync Badge */}
            <button
              type="button"
              onClick={() => void handleTestConnection()}
              disabled={testingConn}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] text-xs font-semibold text-[#0f4c29] hover:bg-[#DCFCE7] transition-colors whitespace-nowrap"
              title="Verify live Firebase connection"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A]" />
              <span>{connectionStatus.connected ? "Firebase Sync Active" : "Reconnecting Firebase..."}</span>
              <RefreshCw className={`w-3 h-3 ${testingConn ? "animate-spin" : ""}`} />
            </button>

            {/* Passkey Session Timer */}
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-[#DCE8DC] bg-[#F7FAF7] text-xs font-mono tabular-nums text-[#0f4c29]">
              <Clock className="w-3.5 h-3.5 text-[#0f4c29]" />
              <span>{formattedRemaining}</span>
              <button
                type="button"
                onClick={() => void downgradeMfaSession("manual lock")}
                className="ml-1 px-2 py-0.5 rounded-md bg-white border border-[#CBD8CB] hover:bg-[#FEF2F2] hover:border-[#FECACA] hover:text-[#DC2626] font-sans font-semibold text-[11px] inline-flex items-center gap-1 transition-colors"
                title="Lock admin console"
              >
                <Lock className="w-3 h-3" />
                <span>Lock</span>
              </button>
            </div>

            {/* Replay Splash Trigger */}
            <button
              type="button"
              onClick={() => {
                if (onReplaySplash) {
                  onReplaySplash();
                } else {
                  window.dispatchEvent(new CustomEvent("marutham:replay-splash"));
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#CBD8CB] bg-[#ffffff] hover:bg-[#f5f9f6] text-xs font-semibold text-[#0f4c29] whitespace-nowrap"
              title="Replay animated farmer-plowing splash screen"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#f59e0b]" />
              <span>Replay Intro</span>
            </button>

            {/* Admin Profile Widget */}
            <div className="flex items-center gap-2.5 pl-2 border-l border-[#E2E8F0]">
              <div className="w-8 h-8 rounded-full bg-[#0f4c29] text-white text-xs font-bold flex items-center justify-center shrink-0">
                {adminInitials}
              </div>
              <div className="hidden sm:block text-left leading-tight">
                <p className="text-xs font-semibold text-[#0f172a] max-w-[140px] truncate">
                  {user?.fullName || "Platform Admin"}
                </p>
                <p className="text-[11px] text-[#64748B] capitalize">
                  {user?.role ? user.role.replace("_", " ") : "Admin"}
                </p>
              </div>
            </div>

            <div className="flex lg:hidden items-center gap-1.5">
              <Link
                to="/"
                className="px-2.5 py-1.5 rounded-lg border border-[#CBD8CB] text-xs font-semibold text-[#0f4c29]"
              >
                Site
              </Link>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="px-2.5 py-1.5 rounded-lg border border-[#FECACA] text-xs font-semibold text-[#DC2626]"
              >
                Out
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full">
          {isWarningVisible && (
            <div className="mb-5 rounded-2xl border border-[#F59E0B] bg-[#FFFBEB] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs text-[#92400E]">
                <ShieldAlert className="w-4 h-4 text-[#D97706] shrink-0" />
                <span>
                  <strong>Inactivity Warning:</strong> Admin console will lock in{" "}
                  <span className="font-mono font-bold tabular-nums">{formattedRemaining}</span>.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={resetTimer}
                  className="px-3 py-1.5 rounded-lg bg-[#0f4c29] text-white text-xs font-semibold hover:bg-[#0b3a1f]"
                >
                  Stay Signed In
                </button>
                <button
                  type="button"
                  onClick={() => void downgradeMfaSession("manual admin session lock")}
                  className="px-3 py-1.5 rounded-lg border border-[#F59E0B] bg-white text-[#92400E] text-xs font-semibold hover:bg-[#FEF3C7]"
                >
                  Lock Now
                </button>
              </div>
            </div>
          )}

          {/* Contextual Sub-Navigation Tabs inside Grouped Sections */}
          {isAiSection && (
            <div className="mb-5 flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-white border border-[#DCE8DC] w-fit">
              {(
                [
                  { id: "diagnostics", label: "Crop Scan Queue" },
                  { id: "outbreaks", label: "Outbreak Radar Queue" },
                  { id: "ai_monitoring", label: "AI Engine Monitor" },
                  { id: "auto_repair", label: "Self-Healing Diagnostics" },
                ] as const
              ).map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setActiveTab(sub.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    activeTab === sub.id
                      ? "bg-[#0f4c29] text-white"
                      : "text-[#334155] hover:bg-[#f5f9f6]"
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>
          )}

          {isMarketplaceSection && (
            <div className="mb-5 flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-white border border-[#DCE8DC] w-fit">
              {(
                [
                  { id: "marketplace", label: "Retail Catalog & Sellers" },
                  { id: "moderation", label: `Community Moderation (${openReportsCount})` },
                ] as const
              ).map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setActiveTab(sub.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    activeTab === sub.id
                      ? "bg-[#0f4c29] text-white"
                      : "text-[#334155] hover:bg-[#f5f9f6]"
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>
          )}

          {isUsersSection && (
            <div className="mb-5 flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-white border border-[#DCE8DC] w-fit">
              {(
                [
                  { id: "users", label: "Accounts & Roles" },
                  { id: "farmer_analytics", label: "Farmer Analytics" },
                  { id: "sessions", label: "Sessions & Auth Logs" },
                ] as const
              ).map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setActiveTab(sub.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    activeTab === sub.id
                      ? "bg-[#0f4c29] text-white"
                      : "text-[#334155] hover:bg-[#f5f9f6]"
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>
          )}

          {isSettingsSection && (
            <div className="mb-5 flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-white border border-[#DCE8DC] w-fit">
              {(
                [
                  { id: "settings", label: "Demo Simulator", icon: Sparkles },
                  { id: "mandi", label: "Mandi Rates" },
                  { id: "telemetry", label: "Field Telemetry & IoT" },
                  { id: "agronomy", label: "Agronomy & Rules" },
                  { id: "content", label: "Knowledge & Q&A" },
                  { id: "logs", label: "System Logs" },
                ] as Array<{ id: AdminTab; label: string }>
              ).map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setActiveTab(sub.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    activeTab === sub.id
                      ? "bg-[#0f4c29] text-white"
                      : "text-[#334155] hover:bg-[#f5f9f6]"
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>
          )}

          {error && (
            <div className="mb-5 flex items-center justify-between gap-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-sm text-[#991B1B]">
              <div className="flex items-center gap-2.5">
                <AlertCircle className="w-5 h-5 shrink-0" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={() => setError(null)}
                className="text-xs font-semibold underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {notice && (
            <div className="mb-5 flex items-center justify-between gap-2.5 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 text-sm text-[#166534]">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 shrink-0" />
                <span>{notice}</span>
              </div>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="text-xs font-semibold underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* 1. OVERVIEW */}
          {activeTab === "overview" && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="rounded-2xl border border-[#DCE8DC] bg-[#ffffff] p-5">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#64748B]">
                    <span>Total Registered Farmers</span>
                    <Users className="w-4 h-4 text-[#0f4c29]" />
                  </div>
                  <div className="flex items-baseline gap-2.5 mt-2">
                    <p className="text-3xl font-display font-bold text-[#0f172a] font-mono tabular-nums">
                      {overviewStats.totalFarmers}
                    </p>
                    {overviewStats.onlineFarmers > 0 ? (
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        {overviewStats.onlineFarmers} online now
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 bg-emerald-50/60 px-2 py-0.5 rounded-full">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                        Real-time live
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#64748B] mt-1">
                    {overviewStats.active30dFarmers} active (30d) · {overviewStats.totalLogins} total real-time logins
                  </p>
                </div>

                <div className="rounded-2xl border border-[#DCE8DC] bg-[#ffffff] p-5">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#64748B]">
                    <span>Pending AI Diagnoses</span>
                    <Microscope className="w-4 h-4 text-[#f59e0b]" />
                  </div>
                  <p className="text-3xl font-display font-bold text-[#f59e0b] mt-2 font-mono tabular-nums">
                    {overviewStats.pendingDiagnoses}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("diagnostics")}
                    className="text-[11px] font-semibold text-[#0f4c29] hover:underline mt-1"
                  >
                    Open Crop Diagnostics Queue →
                  </button>
                </div>

                <div className="rounded-2xl border border-[#DCE8DC] bg-[#ffffff] p-5">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#64748B]">
                    <span>Average Soil Moisture</span>
                    <Droplets className="w-4 h-4 text-[#0f4c29]" />
                  </div>
                  <p className="text-3xl font-display font-bold text-[#0f4c29] mt-2 font-mono tabular-nums">
                    {overviewStats.totalZones > 0 ? `${overviewStats.avgSoilMoisture}%` : "—"}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("telemetry")}
                    className="text-[11px] font-semibold text-[#0f4c29] hover:underline mt-1"
                  >
                    {overviewStats.totalZones > 0
                      ? `Across ${overviewStats.totalZones} IoT Zones →`
                      : "Initialize Telemetry Zones →"}
                  </button>
                </div>

                <div className="rounded-2xl border border-[#DCE8DC] bg-[#ffffff] p-5">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#64748B]">
                    <span>Active Drip Irrigation Pumps</span>
                    <Activity className="w-4 h-4 text-[#16A34A]" />
                  </div>
                  <p className="text-3xl font-display font-bold text-[#0f172a] mt-2 font-mono tabular-nums">
                    {overviewStats.activePumps}
                    <span className="text-base font-normal text-[#64748B]">
                      /{overviewStats.totalZones || 3}
                    </span>
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("telemetry")}
                    className="text-[11px] font-semibold text-[#0f4c29] hover:underline mt-1"
                  >
                    Control Zone Valves →
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Live Telemetry Snapshot */}
                <div className="lg:col-span-7 rounded-2xl border border-[#DCE8DC] bg-[#ffffff] p-5">
                  <div className="flex items-center justify-between mb-3">
                    <div>
                      <h2 className="font-display text-base font-bold text-[#0f172a]">
                        Live Zone Soil Moisture Pulse (%)
                      </h2>
                      <p className="text-xs text-[#64748B]">
                        Real-time moisture curves from Field Telemetry Zones A, B, and C
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab("telemetry")}
                      className="text-xs font-semibold text-[#0f4c29] hover:underline"
                    >
                      View IoT Console
                    </button>
                  </div>

                  {overviewChartData.length === 0 ? (
                    <div className="h-52 flex flex-col items-center justify-center rounded-xl border border-dashed border-[#CBD8CB] bg-[#f5f9f6] p-6 text-center">
                      <p className="text-xs font-medium text-[#475569] mb-2">
                        Telemetry zones have not been initialized yet.
                      </p>
                      <button
                        type="button"
                        onClick={() => setActiveTab("telemetry")}
                        className="px-3.5 py-2 rounded-xl bg-[#0f4c29] text-white text-xs font-semibold"
                      >
                        Go to Field Telemetry & IoT
                      </button>
                    </div>
                  ) : (
                    <div className="h-56 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={overviewChartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#EEF4EE" />
                          <XAxis dataKey="time" tick={{ fontSize: 11, fill: "#64748B" }} />
                          <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: "#64748B" }} />
                          <Tooltip />
                          <Line type="monotone" dataKey="Zone A" stroke="#0f4c29" strokeWidth={2} dot={false} />
                          <Line type="monotone" dataKey="Zone B" stroke="#16A34A" strokeWidth={2} dot={false} />
                          <Line type="monotone" dataKey="Zone C" stroke="#f59e0b" strokeWidth={2} dot={false} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>

                {/* Recent Activity & Pipeline */}
                <div className="lg:col-span-5 rounded-2xl border border-[#DCE8DC] bg-[#ffffff] p-5 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <h2 className="font-display text-base font-bold text-[#0f172a]">
                        Recent System Activity
                      </h2>
                      <button
                        type="button"
                        onClick={() => setActiveTab("logs")}
                        className="text-xs font-semibold text-[#0f4c29] hover:underline"
                      >
                        All Logs →
                      </button>
                    </div>
                    {activityLogs.length === 0 ? (
                      <p className="text-sm text-[#64748B]">No activity recorded yet.</p>
                    ) : (
                      <div className="divide-y divide-[#EEF4EE]">
                        {activityLogs.slice(0, 6).map((log) => {
                          const isFarmer = log.action.startsWith("farmer.") || log.entityType === "farmer";
                          const isAdminLog = log.action.startsWith("admin.") || log.action === "admin.login";
                          return (
                            <div key={log.id} className="py-2.5 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <p className="font-semibold text-[#0f172a] truncate">{log.details}</p>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono uppercase font-bold shrink-0 ${
                                    isFarmer
                                      ? "bg-emerald-100 text-emerald-800"
                                      : isAdminLog
                                      ? "bg-blue-100 text-blue-800"
                                      : "bg-slate-100 text-slate-700"
                                  }`}
                                >
                                  {log.action}
                                </span>
                              </div>
                              <p className="text-[#64748B] font-mono tabular-nums mt-0.5 flex items-center justify-between">
                                <span className="truncate">{log.actorEmail}</span>
                                <span className="shrink-0">{new Date(log.createdAt).toLocaleTimeString()}</span>
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="pt-4 mt-4 border-t border-[#EEF4EE] grid grid-cols-3 gap-2 text-center">
                    <button
                      type="button"
                      onClick={() => setActiveTab("mandi")}
                      className="rounded-xl bg-[#f5f9f6] hover:bg-[#EAF5EC] p-2.5 text-left transition-colors"
                    >
                      <p className="text-[11px] text-[#64748B]">Mandi Rates</p>
                      <p className="font-mono tabular-nums text-base font-bold text-[#0f4c29]">
                        {mandiPrices.length}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("datasets")}
                      className="rounded-xl bg-[#f5f9f6] hover:bg-[#EAF5EC] p-2.5 text-left transition-colors"
                    >
                      <p className="text-[11px] text-[#64748B]">Datasets</p>
                      <p className="font-mono tabular-nums text-base font-bold text-[#0f172a]">
                        {overviewStats.totalDatasets}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab("schemes")}
                      className="rounded-xl bg-[#f5f9f6] hover:bg-[#EAF5EC] p-2.5 text-left transition-colors"
                    >
                      <p className="text-[11px] text-[#64748B]">Schemes</p>
                      <p className="font-mono tabular-nums text-base font-bold text-[#0f172a]">
                        {overviewStats.totalSchemes}
                      </p>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 2. MANDI MARKET PRICES */}
          {activeTab === "mandi" && user && (
            <MandiPricesManager
              rates={mandiPrices}
              actor={user}
              onNotice={(m) => {
                setError(null);
                setNotice(m);
              }}
              onError={(m) => {
                setNotice(null);
                setError(m);
              }}
            />
          )}

          {/* 3. CROP DIAGNOSTICS AI */}
          {activeTab === "diagnostics" && user && (
            <CropDiagnosticsManager
              diagnoses={cropDiagnoses}
              actor={user}
              onNotice={(m) => {
                setError(null);
                setNotice(m);
              }}
              onError={(m) => {
                setNotice(null);
                setError(m);
              }}
            />
          )}

          {/* 4. FIELD TELEMETRY & IoT */}
          {activeTab === "telemetry" && user && (
            <FieldTelemetryManager
              zones={telemetryZones}
              transport={telemetryTransport}
              actor={user}
              onNotice={(m) => {
                setError(null);
                setNotice(m);
              }}
              onError={(m) => {
                setNotice(null);
                setError(m);
              }}
            />
          )}

          {/* 5. SYSTEM LOGS */}
          {activeTab === "logs" && (
            <SystemLogsManager
              logs={activityLogs}
              connectionStatus={connectionStatus}
              telemetryTransport={telemetryTransport}
              onRefreshConnection={async () => {
                await refreshConnectionStatus();
              }}
            />
          )}

          {/* 6. SESSIONS & AUTH LOGS */}
          {activeTab === "sessions" && user && (
            <AdminSessionsManager
              sessions={userSessions}
              authLogs={authLogs}
              actor={user}
              onNotice={(m) => {
                setError(null);
                setNotice(m);
              }}
              onError={(m) => {
                setNotice(null);
                setError(m);
              }}
            />
          )}

          {/* 7. MODERATION QUEUE */}
          {activeTab === "moderation" && user && (
            <AdminModerationManager
              reports={communityReports}
              posts={communityPosts}
              listings={adminMktListings}
              actor={user}
              onNotice={(m) => {
                setError(null);
                setNotice(m);
              }}
              onError={(m) => {
                setNotice(null);
                setError(m);
              }}
            />
          )}

        {/* B. DATASET MANAGEMENT */}
        {activeTab === "datasets" && (() => {
          const totalDatasetRecords = datasets.reduce((sum, d) => sum + (d.rowCount || 0), 0);
          const activeDatasetCount = datasets.filter((d) => d.isActive !== false).length;
          const totalDuplicatesSkipped = datasets.reduce(
            (sum, d) => sum + (d.duplicateRowsSkipped || 0),
            0
          );
          const filteredDatasets = datasets.filter((ds) => {
            if (dsCategoryFilter !== "all" && ds.categorySlug !== dsCategoryFilter) return false;
            if (dsStatusFilter === "active" && ds.isActive === false) return false;
            if (dsStatusFilter === "inactive" && ds.isActive !== false) return false;
            if (dsStatusFilter === "verified" && ds.processingStatus !== "verified") return false;
            const q = dsSearch.trim().toLowerCase();
            if (!q) return true;
            return (
              ds.name.toLowerCase().includes(q) ||
              ds.targetModule.toLowerCase().includes(q) ||
              (ds.source || "").toLowerCase().includes(q) ||
              (ds.region || "").toLowerCase().includes(q) ||
              ds.tags.some((t) => t.toLowerCase().includes(q))
            );
          });

          return (
          <div className="space-y-6">
            {/* Dataset Ingestion Progress vs 1,000+ Target */}
            <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div>
                <p className="text-xs font-semibold text-[#5E7263]">Uploaded Datasets</p>
                <p className="text-2xl font-display font-bold text-[#0F1F14] mt-1 font-mono tabular-nums">
                  {datasets.length} <span className="text-xs font-normal text-[#5E7263]">({activeDatasetCount} active)</span>
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-[#5E7263]">Ingested Unique Records</p>
                <p className="text-2xl font-display font-bold text-[#14532D] mt-1 font-mono tabular-nums">
                  {totalDatasetRecords.toLocaleString("en-IN")} <span className="text-xs font-normal text-[#5E7263]">/ 1,000+ target</span>
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-[#5E7263]">Duplicates Deduplicated</p>
                <p className="text-2xl font-display font-bold text-[#0F1F14] mt-1 font-mono tabular-nums">
                  {totalDuplicatesSkipped.toLocaleString("en-IN")}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-[#5E7263]">Pipeline Processing Logs</p>
                <p className="text-2xl font-display font-bold text-[#0F1F14] mt-1 font-mono tabular-nums">
                  {jobs.length}
                </p>
              </div>
            </div>

            <form
              onSubmit={handleDatasetUpload}
              className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-4"
            >
              <div className="flex items-center gap-2 text-[#14532D]">
                <FileUp className="w-5 h-5 text-[#16A34A]" />
                <h2 className="font-display text-lg font-bold">
                  Upload Real Agricultural Dataset
                </h2>
              </div>
              <p className="text-xs text-[#4B5E50]">
                Supports CSV, Excel (.xlsx/.xls), JSON, Plant/Crop Images (.jpg/.png/.webp), and ZIP archives (max 25 MB). Automatic duplicate-row detection &amp; SHA-256 content hashing run before Cloud Firestore indexing.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="ds-name" className="block text-xs font-semibold mb-1">
                    Dataset Name *
                  </label>
                  <input
                    id="ds-name"
                    type="text"
                    required
                    value={dsForm.name}
                    onChange={(e) => setDsForm({ ...dsForm, name: e.target.value })}
                    placeholder="e.g., Tamil Nadu District Soil NPK 2026"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                  />
                </div>

                <div>
                  <label htmlFor="ds-cat" className="block text-xs font-semibold mb-1">
                    Dataset Category &amp; Target Module *
                  </label>
                  <select
                    id="ds-cat"
                    value={dsForm.categorySlug}
                    onChange={(e) => setDsForm({ ...dsForm, categorySlug: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
                  >
                    {categories.map((cat) => (
                      <option key={cat.slug} value={cat.slug}>
                        {cat.name} → {cat.targetModule}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="ds-source" className="block text-xs font-semibold mb-1">
                    Dataset Source
                  </label>
                  <input
                    id="ds-source"
                    type="text"
                    value={dsForm.source}
                    onChange={(e) => setDsForm({ ...dsForm, source: e.target.value })}
                    placeholder="e.g., ICAR / data.gov.in / KVK"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                  />
                </div>
                <div>
                  <label htmlFor="ds-source-url" className="block text-xs font-semibold mb-1">
                    Official Source URL
                  </label>
                  <input
                    id="ds-source-url"
                    type="url"
                    value={dsForm.sourceUrl}
                    onChange={(e) => setDsForm({ ...dsForm, sourceUrl: e.target.value })}
                    placeholder="https://data.gov.in/..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                  />
                </div>
                <div>
                  <label htmlFor="ds-region" className="block text-xs font-semibold mb-1">
                    Region / State Coverage
                  </label>
                  <input
                    id="ds-region"
                    type="text"
                    value={dsForm.region}
                    onChange={(e) => setDsForm({ ...dsForm, region: e.target.value })}
                    placeholder="All India / Tamil Nadu"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="ds-desc" className="block text-xs font-semibold mb-1">
                    Description
                  </label>
                  <input
                    id="ds-desc"
                    type="text"
                    value={dsForm.description}
                    onChange={(e) => setDsForm({ ...dsForm, description: e.target.value })}
                    placeholder="Sampling notes, methodology, and crop coverage..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                  />
                </div>
                <div>
                  <label htmlFor="ds-tags" className="block text-xs font-semibold mb-1">
                    Tags (comma separated)
                  </label>
                  <input
                    id="ds-tags"
                    type="text"
                    value={dsForm.tags}
                    onChange={(e) => setDsForm({ ...dsForm, tags: e.target.value })}
                    placeholder="paddy, kharif, npk"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="ds-file" className="block text-xs font-semibold mb-1">
                  Dataset File (CSV, XLSX, XLS, JSON, Image, ZIP) *
                </label>
                <input
                  ref={dsFileInputRef}
                  id="ds-file"
                  type="file"
                  accept=".csv,.xlsx,.xls,.json,.zip,.jpg,.jpeg,.png,.webp"
                  onChange={(e) => setDsFile(e.target.files?.[0] || null)}
                  className="block w-full text-sm text-[#334438] disabled:opacity-50 file:mr-4 file:py-2.5 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-[#EAF5EC] file:text-[#14532D] hover:file:bg-[#DCE8DC]"
                />
              </div>

              <button
                type="submit"
                disabled={uploadingDs}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#14532D] hover:bg-[#166534] disabled:opacity-50 text-white text-sm font-semibold min-h-[44px]"
              >
                <Upload className="w-4 h-4" />
                <span>{uploadingDs ? "Uploading & Deduplicating..." : "Upload Dataset"}</span>
              </button>
            </form>

            {/* Uploaded Datasets List */}
            <div className="rounded-2xl border border-[#DCE8DC] bg-white overflow-hidden">
              <div className="px-5 py-4 border-b border-[#EEF4EE] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <h2 className="font-display text-base font-bold text-[#0F1F14]">
                  Uploaded Datasets ({filteredDatasets.length} / {datasets.length})
                </h2>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-[200px]">
                    <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={dsSearch}
                      onChange={(e) => setDsSearch(e.target.value)}
                      placeholder="Search name, source, region..."
                      className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-[#CBD8CB] text-xs min-h-[36px]"
                    />
                  </div>
                  <select
                    aria-label="Filter datasets by category"
                    value={dsCategoryFilter}
                    onChange={(e) => setDsCategoryFilter(e.target.value)}
                    className="px-2.5 py-1.5 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[36px]"
                  >
                    <option value="all">All Categories</option>
                    {categories.map((c) => (
                      <option key={c.slug} value={c.slug}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Filter datasets by status"
                    value={dsStatusFilter}
                    onChange={(e) =>
                      setDsStatusFilter(e.target.value as "all" | "active" | "inactive" | "verified")
                    }
                    className="px-2.5 py-1.5 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[36px]"
                  >
                    <option value="all">All Statuses</option>
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                    <option value="verified">Verified</option>
                  </select>
                </div>
              </div>

              {filteredDatasets.length === 0 ? (
                <div className="p-8 text-center text-sm text-[#4B5E50]">
                  {datasets.length === 0
                    ? "No real datasets have been uploaded yet. Use the upload form above to attach your first CSV, Excel, JSON, image, or ZIP archive."
                    : "No uploaded datasets match your current search or filter."}
                </div>
              ) : (
                <div className="divide-y divide-[#EEF4EE]">
                  {filteredDatasets.map((ds) => {
                    const isDatasetActive = ds.isActive !== false;
                    return (
                    <div key={ds.id} className="p-5 space-y-3">
                      <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#166534]">
                            <span>
                              {ds.targetModule} · v{ds.version} · {ds.fileType.toUpperCase()} ·{" "}
                              {(ds.fileSizeBytes / 1024).toFixed(1)} KB
                            </span>
                            {ds.region && (
                              <span className="px-2 py-0.5 rounded bg-[#EAF5EC] text-[#14532D] text-[11px]">
                                {ds.region}
                              </span>
                            )}
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                                isDatasetActive
                                  ? "bg-[#DCFCE7] text-[#166534]"
                                  : "bg-[#FEE2E2] text-[#991B1B]"
                              }`}
                            >
                              {isDatasetActive ? "Active" : "Inactive"}
                            </span>
                          </div>
                          <h3 className="font-display text-lg font-bold text-[#0F1F14] mt-0.5">
                            {ds.name}
                          </h3>
                          {ds.description && (
                            <p className="text-sm text-[#4B5E50] mt-0.5">{ds.description}</p>
                          )}
                          {(ds.source || ds.sourceUrl) && (
                            <p className="text-xs text-[#334438] mt-1">
                              Source: <span className="font-semibold">{ds.source || "Official Source"}</span>
                              {ds.sourceUrl && /^https?:\/\//i.test(ds.sourceUrl) && (
                                <>
                                  {" · "}
                                  <a
                                    href={ds.sourceUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#14532D] underline"
                                  >
                                    {ds.sourceUrl}
                                  </a>
                                </>
                              )}
                            </p>
                          )}
                          <p className="text-xs text-[#5E7263] mt-1 font-mono tabular-nums">
                            File: {ds.fileName} · Records: {ds.rowCount.toLocaleString()}
                            {ds.duplicateRowsSkipped ? ` (${ds.duplicateRowsSkipped} dupes skipped)` : ""} ·{" "}
                            {ds.processingStatus} · Uploaded {new Date(ds.createdAt).toLocaleString()}
                          </p>
                          {ds.tags.length > 0 && (
                            <p className="text-xs text-[#4B5E50] mt-1">
                              Tags: {ds.tags.join(" · ")}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {ds.downloadUrl && (
                            <a
                              href={ds.downloadUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#14532D] hover:bg-[#EFF7F0] min-h-[38px]"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>File</span>
                            </a>
                          )}

                          <button
                            type="button"
                            onClick={() => setInspectDs(inspectDs?.id === ds.id ? null : ds)}
                            className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#14532D] hover:bg-[#EFF7F0] min-h-[38px]"
                          >
                            {inspectDs?.id === ds.id ? "Hide Preview" : "Inspect Data"}
                          </button>

                          <label className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#14532D] min-h-[38px] flex items-center hover:bg-[#EFF7F0] cursor-pointer">
                            <span>{replacingDsId === ds.id ? "Replacing..." : "Replace File"}</span>
                            <input
                              type="file"
                              accept=".csv,.xlsx,.xls,.json,.zip,.jpg,.jpeg,.png,.webp"
                              onChange={(e) => void handleReplaceFile(ds, e)}
                              className="sr-only"
                            />
                          </label>

                          <button
                            type="button"
                            onClick={() => void handleReprocessDataset(ds)}
                            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#334438] hover:bg-[#F7FAF7] disabled:opacity-50 min-h-[38px]"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Reprocess</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              user &&
                                void toggleDatasetActiveStatusInFirebase(ds.id, !isDatasetActive, user).then(
                                  () => setNotice(`Dataset "${ds.name}" marked ${!isDatasetActive ? "Active" : "Inactive"}.`)
                                );
                            }}
                            className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#334438] hover:bg-[#F7FAF7] disabled:opacity-50 min-h-[38px]"
                          >
                            {isDatasetActive ? "Deactivate" : "Activate"}
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              user &&
                                void updateDatasetVerificationStatusInFirebase(
                                  ds.id,
                                  ds.processingStatus === "verified" ? "parsed_ready_for_ml" : "verified",
                                  user
                                ).then(() => setNotice(`Updated verification status for "${ds.name}".`));
                            }}
                            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] text-xs font-semibold text-[#166534] disabled:opacity-50 min-h-[38px]"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>
                              {ds.processingStatus === "verified" ? "Verified" : "Mark Verified"}
                            </span>
                          </button>

                          {confirmDeleteDsId === ds.id ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleDeleteDataset(ds)}
                                className="px-3 py-2 rounded-xl bg-[#DC2626] disabled:opacity-50 text-white text-xs font-semibold min-h-[38px]"
                              >
                                Confirm Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteDsId(null)}
                                className="px-2.5 py-2 rounded-xl border border-[#CBD8CB] text-xs min-h-[38px]"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteDsId(ds.id)}
                              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[#FECACA] text-xs font-semibold text-[#991B1B] hover:bg-[#FEF2F2] disabled:opacity-50 min-h-[38px]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {inspectDs?.id === ds.id && ds.previewRows.length > 0 && (
                        <div className="overflow-x-auto rounded-xl border border-[#E2ECE2] mt-2">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-[#F4F9F4] text-[#14532D]">
                              <tr>
                                {ds.schemaColumns.slice(0, 8).map((col) => (
                                  <th key={col} className="px-3 py-2 font-semibold whitespace-nowrap">
                                    {col}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#EEF4EE]">
                              {ds.previewRows.map((row, idx) => (
                                <tr key={idx}>
                                  {ds.schemaColumns.slice(0, 8).map((col) => (
                                    <td key={col} className="px-3 py-2 font-mono tabular-nums text-[#334438]">
                                      {String(row[col] ?? "")}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  );
                  })}
                </div>
              )}
            </div>

            {jobs.length > 0 && (
              <div className="rounded-2xl border border-[#DCE8DC] bg-white overflow-hidden">
                <div className="px-5 py-4 border-b border-[#EEF4EE]">
                  <h2 className="font-display text-base font-bold text-[#0F1F14]">
                    Dataset Import &amp; Validation Logs ({jobs.length})
                  </h2>
                </div>
                <div className="divide-y divide-[#EEF4EE] max-h-72 overflow-y-auto">
                  {jobs.map((job) => (
                    <div key={job.id} className="px-5 py-3 text-xs flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-[#0F1F14]">
                          {job.datasetName} · {job.jobType}
                        </p>
                        <p className="text-[#4B5E50]">{job.pipelineNotes}</p>
                      </div>
                      <span className="font-mono text-[#14532D] font-semibold">
                        {job.recordsParsed} rows · {job.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          );
        })()}

        {/* C. SCHEME MANAGEMENT & BULK IMPORTER */}
        {activeTab === "schemes" && (
          <div className="space-y-6">
            {user && (
              <AdminSchemesBulkManager
                firestoreSchemes={schemes}
                actor={user}
                onNotice={(msg) => setNotice(msg)}
                onError={(msg) => setError(msg)}
              />
            )}
            <form onSubmit={handleSaveScheme} className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-4">
              <h2 className="font-display text-lg font-bold text-[#14532D]">
                {editingSchemeId ? "Edit Farmer Scheme" : "Add New Farmer Scheme"}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <input
                  type="text"
                  required
                  placeholder="Scheme Title *"
                  value={schemeForm.title}
                  onChange={(e) => setSchemeForm({ ...schemeForm, title: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                />
                <input
                  type="text"
                  required
                  placeholder="Ministry / State Department *"
                  value={schemeForm.ministryOrState}
                  onChange={(e) => setSchemeForm({ ...schemeForm, ministryOrState: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                />
                <input
                  type="text"
                  placeholder="Category (e.g., Subsidy, Crop Insurance)"
                  value={schemeForm.category}
                  onChange={(e) => setSchemeForm({ ...schemeForm, category: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                />
                <input
                  type="text"
                  placeholder="Application Deadline"
                  value={schemeForm.deadline}
                  onChange={(e) => setSchemeForm({ ...schemeForm, deadline: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                />
                <input
                  type="url"
                  placeholder="Official Government Link (https://...)"
                  value={schemeForm.officialUrl}
                  onChange={(e) => setSchemeForm({ ...schemeForm, officialUrl: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                />
                <input
                  type="text"
                  placeholder="Required Documents (comma separated)"
                  value={schemeForm.documentsRequired}
                  onChange={(e) => setSchemeForm({ ...schemeForm, documentsRequired: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                />
                <select
                  value={schemeForm.level}
                  onChange={(e) =>
                    setSchemeForm({
                      ...schemeForm,
                      level: e.target.value as "Central" | "State" | "District",
                    })
                  }
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
                >
                  <option value="Central">Central Level</option>
                  <option value="State">State Level</option>
                  <option value="District">District Level</option>
                </select>
                <input
                  type="text"
                  placeholder="State Applicability (e.g., Karnataka, Assam, All India)"
                  value={schemeForm.stateApplicability}
                  onChange={(e) =>
                    setSchemeForm({ ...schemeForm, stateApplicability: e.target.value })
                  }
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                />
                <input
                  type="text"
                  placeholder="District Applicability (comma separated, optional)"
                  value={schemeForm.districtApplicability}
                  onChange={(e) =>
                    setSchemeForm({ ...schemeForm, districtApplicability: e.target.value })
                  }
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                />
                <select
                  value={schemeForm.verificationStatus}
                  onChange={(e) =>
                    setSchemeForm({
                      ...schemeForm,
                      verificationStatus: e.target.value as "verified" | "district_unverified",
                    })
                  }
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
                >
                  <option value="verified">Verified Scheme</option>
                  <option value="district_unverified">Verify District Cycle Locally</option>
                </select>
              </div>
              <textarea
                rows={2}
                required
                placeholder="Benefit Summary *"
                value={schemeForm.benefitSummary}
                onChange={(e) => setSchemeForm({ ...schemeForm, benefitSummary: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm"
              />
              <textarea
                rows={2}
                required
                placeholder="Eligibility Criteria *"
                value={schemeForm.eligibility}
                onChange={(e) => setSchemeForm({ ...schemeForm, eligibility: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm"
              />
              <textarea
                rows={2}
                placeholder="Application Procedure (steps & portal)"
                value={schemeForm.applicationProcedure}
                onChange={(e) =>
                  setSchemeForm({ ...schemeForm, applicationProcedure: e.target.value })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm"
              />
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Upload Official Scheme Document (PDF/DOC, optional)
                </label>
                <input
                  ref={schemeDocInputRef}
                  type="file"
                  onChange={(e) => setSchemeDoc(e.target.files?.[0] || null)}
                  className="block text-xs text-[#334438] disabled:opacity-50"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={savingScheme}
                  className="px-5 py-2.5 rounded-xl bg-[#14532D] hover:bg-[#166534] disabled:opacity-50 text-white text-sm font-semibold min-h-[44px]"
                >
                  {savingScheme ? "Saving..." : editingSchemeId ? "Save Changes" : "Publish Scheme"}
                </button>
                {editingSchemeId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSchemeId(null);
                      setSchemeForm({
                        title: "",
                        ministryOrState: "",
                        department: "",
                        level: "Central",
                        stateApplicability: "All India",
                        districtApplicability: "",
                        category: "Financial Assistance",
                        benefitSummary: "",
                        eligibility: "",
                        applicationProcedure: "",
                        documentsRequired: "",
                        officialUrl: "",
                        deadline: "Open Year-Round",
                        lastVerifiedDate: new Date().toISOString().slice(0, 10),
                        verificationStatus: "verified",
                      });
                    }}
                    className="px-4 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-semibold"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>
            </form>

            <div className="rounded-2xl border border-[#DCE8DC] bg-white divide-y divide-[#EEF4EE]">
              {schemes.map((s) => (
                <div key={s.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-[#166534]">
                      {s.level || "Central"} · {s.category} · {s.stateApplicability || s.ministryOrState}
                    </p>
                    <h3 className="font-display text-base font-bold text-[#0F1F14] mt-0.5">{s.title}</h3>
                    <p className="text-xs text-[#4B5E50] mt-1">{s.benefitSummary}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSchemeId(s.id);
                        setSchemeForm({
                          title: s.title,
                          ministryOrState: s.ministryOrState,
                          department: s.department || s.ministryOrState,
                          level: s.level || "Central",
                          stateApplicability: s.stateApplicability || "All India",
                          districtApplicability: (s.districtApplicability || []).join(", "),
                          category: s.category,
                          benefitSummary: s.benefitSummary,
                          eligibility: s.eligibility,
                          applicationProcedure: s.applicationProcedure || "",
                          documentsRequired: s.documentsRequired.join(", "),
                          officialUrl: s.officialUrl,
                          deadline: s.deadline,
                          lastVerifiedDate: s.lastVerifiedDate || new Date().toISOString().slice(0, 10),
                          verificationStatus: s.verificationStatus || "verified",
                        });
                      }}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#14532D] disabled:opacity-50 min-h-[38px]"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    {confirmDeleteSchemeId === s.id ? (
                      <button
                        type="button"
                        onClick={() => void handleDeleteScheme(s)}
                        className="px-3 py-2 rounded-xl bg-[#DC2626] disabled:opacity-50 text-white text-xs font-semibold min-h-[38px]"
                      >
                        Confirm Delete
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteSchemeId(s.id)}
                        className="px-3 py-2 rounded-xl border border-[#FECACA] text-xs font-semibold text-[#991B1B] disabled:opacity-50 min-h-[38px]"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* C2. PERSONALIZED CROPS, RULES & ADVISORIES */}
        {activeTab === "agronomy" && user && (
          <CatalogIntelligenceManager
            user={user}
            schemes={schemes}
            onNotice={(msg) => {
              setError(null);
              setNotice(msg);
            }}
            onError={(msg) => {
              setNotice(null);
              setError(msg);
            }}
          />
        )}

        {/* D. CONTENT MANAGEMENT */}
        {activeTab === "content" && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form onSubmit={handleAddCrop} className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-3">
                <h2 className="font-display text-lg font-bold text-[#14532D]">Add Crop Guide</h2>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    placeholder="Crop Name *"
                    value={cropForm.cropName}
                    onChange={(e) => setCropForm({ ...cropForm, cropName: e.target.value })}
                    className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Season *"
                    value={cropForm.season}
                    onChange={(e) => setCropForm({ ...cropForm, season: e.target.value })}
                    className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Soil Type *"
                    value={cropForm.soilType}
                    onChange={(e) => setCropForm({ ...cropForm, soilType: e.target.value })}
                    className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
                  />
                  <input
                    type="text"
                    placeholder="Water Requirement"
                    value={cropForm.waterRequirement}
                    onChange={(e) => setCropForm({ ...cropForm, waterRequirement: e.target.value })}
                    className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
                  />
                </div>
                <input
                  type="text"
                  placeholder="Recommended Fertilizer"
                  value={cropForm.recommendedFertilizer}
                  onChange={(e) => setCropForm({ ...cropForm, recommendedFertilizer: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
                />
                <textarea
                  rows={2}
                  required
                  placeholder="Sowing Guide *"
                  value={cropForm.sowingGuide}
                  onChange={(e) => setCropForm({ ...cropForm, sowingGuide: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm"
                />
                <button
                  type="submit"
                  className="px-4 py-2.5 rounded-xl bg-[#14532D] text-white text-xs font-semibold min-h-[40px]"
                >
                  Save Crop Entry
                </button>

                <div className="pt-3 border-t border-[#EEF4EE] divide-y divide-[#EEF4EE]">
                  {crops.map((c) => (
                    <div key={c.id} className="py-2 flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#0F1F14]">
                        {c.cropName} ({c.season})
                      </span>
                      <button
                        type="button"
                        onClick={() => user && void deleteCropFromFirebase(c.id, user)}
                        className="text-[#991B1B] hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </form>

              <form onSubmit={handleAddDisease} className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-3">
                <h2 className="font-display text-lg font-bold text-[#14532D]">Add Disease / Pest Entry</h2>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    placeholder="Disease / Pest Name *"
                    value={diseaseForm.diseaseName}
                    onChange={(e) => setDiseaseForm({ ...diseaseForm, diseaseName: e.target.value })}
                    className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Affected Crop *"
                    value={diseaseForm.affectedCrop}
                    onChange={(e) => setDiseaseForm({ ...diseaseForm, affectedCrop: e.target.value })}
                    className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
                  />
                  <select
                    value={diseaseForm.pathogenType}
                    onChange={(e) =>
                      setDiseaseForm({
                        ...diseaseForm,
                        pathogenType: e.target.value as DiseaseInfo["pathogenType"],
                      })
                    }
                    className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
                  >
                    <option value="Fungal">Fungal</option>
                    <option value="Bacterial">Bacterial</option>
                    <option value="Viral">Viral</option>
                    <option value="Pest">Pest</option>
                    <option value="Nutrient">Nutrient</option>
                  </select>
                  <select
                    value={diseaseForm.severity}
                    onChange={(e) =>
                      setDiseaseForm({
                        ...diseaseForm,
                        severity: e.target.value as DiseaseInfo["severity"],
                      })
                    }
                    className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
                  >
                    <option value="Low">Low Severity</option>
                    <option value="Moderate">Moderate Severity</option>
                    <option value="High">High Severity</option>
                  </select>
                </div>
                <textarea
                  rows={2}
                  required
                  placeholder="Visible Symptoms *"
                  value={diseaseForm.symptoms}
                  onChange={(e) => setDiseaseForm({ ...diseaseForm, symptoms: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm"
                />
                <input
                  type="text"
                  required
                  placeholder="Organic Remedy *"
                  value={diseaseForm.organicRemedy}
                  onChange={(e) => setDiseaseForm({ ...diseaseForm, organicRemedy: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
                />
                <input
                  type="text"
                  placeholder="Chemical Remedy"
                  value={diseaseForm.chemicalRemedy}
                  onChange={(e) => setDiseaseForm({ ...diseaseForm, chemicalRemedy: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
                />
                <button
                  type="submit"
                  className="px-4 py-2.5 rounded-xl bg-[#14532D] text-white text-xs font-semibold min-h-[40px]"
                >
                  Save Disease Entry
                </button>

                <div className="pt-3 border-t border-[#EEF4EE] divide-y divide-[#EEF4EE]">
                  {diseases.map((d) => (
                    <div key={d.id} className="py-2 flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#0F1F14]">
                        {d.diseaseName} ({d.affectedCrop})
                      </span>
                      <button
                        type="button"
                        onClick={() => user && void deleteDiseaseFromFirebase(d.id, user)}
                        className="text-[#991B1B] hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </form>
            </div>

            <form onSubmit={handleAddMktCategory} className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-3">
              <h2 className="font-display text-lg font-bold text-[#14532D]">Marketplace Categories</h2>
              <p className="text-xs text-[#4B5E50]">Active categories: {mktCategories.join(" · ")}</p>
              <div className="flex gap-2 max-w-md">
                <input
                  type="text"
                  placeholder="New Category Name"
                  value={newMktCat}
                  onChange={(e) => setNewMktCat(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#14532D] text-white text-xs font-semibold min-h-[42px]"
                >
                  Add Category
                </button>
              </div>
            </form>

            {expertQuestions.length > 0 && (
              <div className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-4">
                <h2 className="font-display text-lg font-bold text-[#14532D]">
                  Agricultural Expert Connect Questions ({expertQuestions.filter((q) => q.status === "Open").length} Open)
                </h2>
                <div className="divide-y divide-[#EEF4EE]">
                  {expertQuestions.slice(0, 10).map((q) => (
                    <div key={q.id} className="py-3 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#166534]">
                          {q.farmerName} · {q.crop} · {q.district}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[#0F1F14]">{q.status}</span>
                          <button
                            type="button"
                            onClick={() => setDeleteExpertTarget(q)}
                            className="px-2 py-1 rounded-lg bg-red-50 text-red-700 text-[11px] font-semibold hover:bg-red-100 transition-colors"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                      <p className="text-sm text-[#0F1F14]">{q.question}</p>
                      {q.answer ? (
                        <p className="text-xs text-[#4B5E50] bg-[#F7FAF7] p-2.5 rounded-lg">
                          Answer: {q.answer}
                        </p>
                      ) : (
                        <div className="flex gap-2">
                          <input
                            type="text"
                            placeholder="Write specialist answer..."
                            value={answerDrafts[q.id] || ""}
                            onChange={(e) =>
                              setAnswerDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))
                            }
                            className="flex-1 px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => void handleAnswerExpertQuestion(q.id)}
                            className="px-3.5 py-2 rounded-xl bg-[#14532D] text-white text-xs font-semibold"
                          >
                            Publish Answer
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* E. USER & ADMIN MANAGEMENT */}
        {activeTab === "users" && (
          <div className="space-y-6">
            <form onSubmit={handleCreateAdmin} className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-4">
              <h2 className="font-display text-lg font-bold text-[#14532D]">
                Create Administrator Account
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Full Name"
                  value={newAdminForm.fullName}
                  onChange={(e) => setNewAdminForm({ ...newAdminForm, fullName: e.target.value })}
                  className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                />
                <input
                  type="email"
                  required
                  placeholder="Admin Email"
                  value={newAdminForm.email}
                  onChange={(e) => setNewAdminForm({ ...newAdminForm, email: e.target.value })}
                  className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  placeholder="Password (8+ chars)"
                  value={newAdminForm.password}
                  onChange={(e) => setNewAdminForm({ ...newAdminForm, password: e.target.value })}
                  className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                />
                <select
                  value={newAdminForm.role}
                  onChange={(e) =>
                    setNewAdminForm({
                      ...newAdminForm,
                      role: e.target.value === "super_admin" ? "super_admin" : "admin",
                    })
                  }
                  className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
                >
                  <option value="admin">Admin</option>
                  <option value="super_admin">Super Admin</option>
                </select>
              </div>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-[#14532D] hover:bg-[#166534] disabled:opacity-50 text-white text-sm font-semibold min-h-[44px]"
              >
                Create Administrator
              </button>
            </form>

            <div className="rounded-2xl border border-[#DCE8DC] bg-white overflow-hidden">
              <div className="px-5 py-4 border-b border-[#EEF4EE] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <h2 className="font-display text-base font-bold text-[#0F1F14]">
                  Registered Farmers &amp; Administrators ({filteredUsers.length} / {users.length})
                </h2>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-[200px]">
                    <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search name, email, district..."
                      className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-[#CBD8CB] text-xs min-h-[36px]"
                    />
                  </div>
                  <select
                    aria-label="Filter users by role"
                    value={userRoleFilter}
                    onChange={(e) => setUserRoleFilter(e.target.value as "all" | UserRole)}
                    className="px-2.5 py-1.5 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[36px]"
                  >
                    <option value="all">All Roles</option>
                    <option value="farmer">Farmer</option>
                    <option value="admin">Admin</option>
                    <option value="super_admin">Super Admin</option>
                  </select>
                  <select
                    aria-label="Filter users by account status"
                    value={userStatusFilter}
                    onChange={(e) =>
                      setUserStatusFilter(e.target.value as "all" | "active" | "disabled")
                    }
                    className="px-2.5 py-1.5 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[36px]"
                  >
                    <option value="all">All Statuses</option>
                    <option value="active">Active</option>
                    <option value="disabled">Disabled</option>
                  </select>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#F7FAF7] text-[#14532D] text-xs">
                    <tr>
                      <th className="px-5 py-3 font-semibold">User</th>
                      <th className="px-5 py-3 font-semibold">Location / Farm</th>
                      <th className="px-5 py-3 font-semibold">Last Login</th>
                      <th className="px-5 py-3 font-semibold">Role</th>
                      <th className="px-5 py-3 font-semibold">Status &amp; Access</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF4EE]">
                    {filteredUsers.map((u) => {
                      const acctStatus = u.accountStatus === "disabled" ? "disabled" : "active";
                      return (
                        <tr key={u.id}>
                          <td className="px-5 py-3">
                            <p className="font-semibold text-[#0F1F14]">{u.fullName}</p>
                            <p className="text-xs text-[#5E7263]">{u.email}</p>
                          </td>
                          <td className="px-5 py-3 text-xs text-[#4B5E50]">
                            <p>
                              {[u.taluk, u.district, u.state].filter(Boolean).join(", ") || "—"}
                            </p>
                            <p className="text-[11px] text-[#64748B]">
                              {u.farmSizeAcres ? `${u.farmSizeAcres} acres` : "0 acres"}
                              {u.landOwnershipType ? ` · ${u.landOwnershipType}` : ""}
                            </p>
                          </td>
                          <td className="px-5 py-3 text-xs font-mono tabular-nums text-[#4B5E50]">
                            {(() => {
                              const lastMs = u.lastLoginAt ? new Date(u.lastLoginAt).getTime() : 0;
                              const isOnline = Date.now() - lastMs < 15 * 60 * 1000;
                              return (
                                <div>
                                  {isOnline ? (
                                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200">
                                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                      Online Now
                                    </span>
                                  ) : null}
                                  <p className={isOnline ? "text-[11px] text-[#64748B] mt-0.5" : ""}>
                                    {u.lastLoginAt
                                      ? new Date(u.lastLoginAt).toLocaleString()
                                      : "No recorded login"}
                                  </p>
                                </div>
                              );
                            })()}
                          </td>
                          <td className="px-5 py-3">
                            {u.id === user?.id ? (
                              <div className="flex items-center gap-2">
                                <span className="px-2.5 py-1.5 rounded-lg border border-[#DCE8DC] bg-[#F7FAF7] text-xs font-semibold text-[#14532D]">
                                  {u.role === "super_admin" ? "Super Admin" : "Admin"}
                                </span>
                                <span className="text-[11px] text-[#5E7263]">Your active session</span>
                              </div>
                            ) : (
                              <select
                                aria-label={`Role for ${u.email}`}
                                value={u.role}
                                onChange={(e) => void handleUpdateUserRole(u, e.target.value as UserRole)}
                                className="px-2.5 py-1.5 rounded-lg border border-[#CBD8CB] text-xs bg-white font-medium disabled:opacity-50"
                              >
                                <option value="farmer">Farmer</option>
                                <option value="admin">Admin</option>
                                <option value="super_admin">Super Admin</option>
                              </select>
                            )}
                          </td>
                          <td className="px-5 py-3 text-xs text-[#4B5E50]">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                                  acctStatus === "disabled"
                                    ? "bg-[#FEE2E2] text-[#991B1B]"
                                    : "bg-[#DCFCE7] text-[#166534]"
                                }`}
                              >
                                {acctStatus}
                              </span>
                              {user?.role === "super_admin" && u.id !== user.id && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleToggleAccountStatus(
                                      u,
                                      acctStatus === "disabled" ? "active" : "disabled"
                                    )
                                  }
                                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold disabled:opacity-50 ${
                                    acctStatus === "disabled"
                                      ? "border-[#BBF7D0] text-[#166534] hover:bg-[#F0FDF4]"
                                      : "border-[#FECACA] text-[#991B1B] hover:bg-[#FEF2F2]"
                                  }`}
                                >
                                  {acctStatus === "disabled" ? "Enable" : "Disable"}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* AI ENGINE MONITORING */}
        {activeTab === "ai_monitoring" && (
          <AdminAiMonitoringManager firestoreSchemes={schemes} />
        )}

        {/* AI AUTO REPAIR DASHBOARD */}
        {activeTab === "auto_repair" && (
          <AutoRepairDashboard />
        )}

        {/* FARMER NOTIFICATIONS MANAGER */}
        {activeTab === "notifications" && <AdminNotificationsManager />}

        {/* AGRI E-COMMERCE MARKETPLACE MANAGER */}
        {activeTab === "marketplace" && <AdminMarketplaceManager />}

        {/* FARMER ANALYTICS DASHBOARD */}
        {activeTab === "farmer_analytics" && (
          <AdminFarmerAnalytics
            users={users}
            userSessions={userSessions}
            authLogs={authLogs}
            onRefresh={() => refreshConnectionStatus()}
          />
        )}

        {/* OUTBREAK RADAR MODERATION */}
        {activeTab === "outbreaks" && <AdminIntegrationsPanel showOutbreaksOnly />}

        {/* EXTERNAL INTEGRATIONS & OUTBREAK QUEUE */}
        {activeTab === "integrations" && <AdminIntegrationsPanel />}

        {/* MARUTHAM SAFETY CENTRE */}
        {activeTab === "safety_centre" && (
          <SafetyCentrePanel onOpenSelfHealing={() => setActiveTab("auto_repair")} />
        )}

        {/* ZERO-TRUST SECURITY & IMMUTABLE AUDIT LOGS */}
        {activeTab === "security_audit" && (
          <AdminSecurityAuditPanel
            schemes={schemes}
            users={users}
            formattedRemaining={formattedRemaining}
            onForceLock={() => downgradeMfaSession("manual admin session lock")}
          />
        )}

        {/* MULTILINGUAL & TRANSLATION MANAGER */}
        {activeTab === "translations" && <AdminTranslationsManager />}

        {/* SETTINGS & ADMIN DEMO SIMULATOR */}
        {activeTab === "settings" && <AdminDemoSimulatorPanel />}
        </main>
      </div>
      <AdminDeleteConfirmModal
        open={Boolean(deleteExpertTarget)}
        title="Delete Expert Connect Question"
        sourceLabel={
          deleteExpertTarget
            ? `Expert Q&A · ${deleteExpertTarget.farmerName} (${deleteExpertTarget.crop})`
            : ""
        }
        previewText={deleteExpertTarget?.question || ""}
        busy={deletingExpertBusy}
        onCancel={() => setDeleteExpertTarget(null)}
        onConfirm={handleConfirmDeleteExpertQuestion}
      />
      <ChatbotHealthIndicator />
    </div>
  );
}

import {
  AlertCircle,
  Calendar,
  Camera,
  CheckCircle2,
  Edit3,
  History,
  LogOut,
  MapPin,
  Plus,
  Sprout,
  Tractor,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { PageHeader } from "../../components/PageHeader";
import { PWAInstallButton } from "../../components/PWAInstallButton";
import { SmartImage } from "../../components/SmartImage";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import { ADDITIONAL_CALENDAR_CROPS } from "../../data/cropCalendarCatalog";
import { CURATED_CROP_CATALOG } from "../../data/curatedAgriCatalog";
import {
  DEMO_CROP_ACTIVITIES,
  DEMO_CROP_HISTORY,
  DEMO_FARMER_CROPS,
  DEMO_FARMER_PROFILE,
  DEMO_FARM_PLOTS,
} from "../../data/publicDemoData";
import {
  CROP_GROWTH_STAGE_OPTIONS,
  FARMER_CATEGORY_OPTIONS,
  FARMING_TYPE_OPTIONS,
  getDistrictsForState,
  INDIAN_SOIL_TYPES,
  INDIAN_STATES,
  IRRIGATION_AVAILABILITY_OPTIONS,
  SUPPORTED_LANGUAGES,
} from "../../data/indiaLocations";
import {
  computeCropGrowthProgress,
  isSameCropName,
} from "../../services/calendarScheduleEngine";
import {
  enrollCropWithScheduleInFirebase,
  harvestAndArchiveCropInFirebase,
  subscribeCropCalendarTemplates,
  subscribeFarmerCropActivities,
  subscribeFarmerCropHistory,
} from "../../services/cropCalendarService";
import {
  createFarmPlotInFirebase,
  deleteFarmPlotFromFirebase,
  subscribeFarmPlots,
} from "../../services/firestoreService";
import {
  deleteCropImageFromFirebase,
  deleteFarmerCropFromFirebase,
  subscribeFarmerCropImages,
  subscribeFarmerCrops,
  updateFarmerCropInFirebase,
  uploadFarmerCropPhotosInFirebase,
} from "../../services/personalizedFirestoreService";
import type {
  CropActivityRecord,
  CropCalendarTemplate,
  CropGrowthStage,
  CropHistoryRecord,
  CropImageRecord,
  FarmerCropRecord,
  FarmPlot,
  LandOwnershipType,
  PreferredLanguage,
  RationCardCategory,
} from "../../types/marutham";

const ALL_CURATED_CROPS = [...CURATED_CROP_CATALOG, ...ADDITIONAL_CALENDAR_CROPS];

function estimateHarvestDate(cropName: string, plantingDate: string): string {
  const match = ALL_CURATED_CROPS.find((c) => isSameCropName(c.cropName, cropName));
  const days = match?.growingDurationDays || 115;
  const dt = new Date(`${plantingDate}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return "";
  dt.setDate(dt.getDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function MyFarmPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, updateFarmerProfile, resendVerificationEmail, reloadCurrentUser, logout } = useAuth();
  const { availableLanguages, setLanguage, t } = useLanguage();

  const [crops, setCrops] = useState<FarmerCropRecord[]>([]);
  const [cropImages, setCropImages] = useState<CropImageRecord[]>([]);
  const [cropActivities, setCropActivities] = useState<CropActivityRecord[]>([]);
  const [cropHistory, setCropHistory] = useState<CropHistoryRecord[]>([]);
  const [templates, setTemplates] = useState<CropCalendarTemplate[]>([]);
  const [plots, setPlots] = useState<FarmPlot[]>([]);
  const [archivingCropId, setArchivingCropId] = useState<string | null>(null);
  const [tab, setTab] = useState<"active" | "history" | "plots">("active");
  const [showAddCrop, setShowAddCrop] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  const [editingCrop, setEditingCrop] = useState<FarmerCropRecord | null>(null);
  const [uploadingCropId, setUploadingCropId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(
    () => (location.state as { notice?: string } | null)?.notice || null
  );

  const [cropForm, setCropForm] = useState({
    cropName: "Ragi (Finger Millet)",
    variety: "",
    areaAcres: "1.5",
    plantingDate: new Date().toISOString().slice(0, 10),
    growthStage: "Sowing / Planting" as CropGrowthStage,
    expectedHarvestDate: estimateHarvestDate("Ragi (Finger Millet)", new Date().toISOString().slice(0, 10)),
    soilType: user?.soilType || INDIAN_SOIL_TYPES[1],
    irrigationType: user?.irrigationAvailability || IRRIGATION_AVAILABILITY_OPTIONS[1],
    notes: "",
  });
  const [initialFiles, setInitialFiles] = useState<File[]>([]);

  const [profileDraft, setProfileDraft] = useState({
    fullName: "",
    phone: "",
    state: "Karnataka",
    district: "Mandya",
    taluk: "",
    village: "",
    pinCode: "",
    preferredLanguage: "English" as PreferredLanguage,
    totalFarmlandArea: "2.5",
    soilType: INDIAN_SOIL_TYPES[0],
    irrigationAvailability: IRRIGATION_AVAILABILITY_OPTIONS[0],
    farmingType: FARMING_TYPE_OPTIONS[0],
    farmerCategory: FARMER_CATEGORY_OPTIONS[1],
    landOwnershipType: "Owner" as LandOwnershipType,
    rationCardCategory: "Prefer not to say" as RationCardCategory,
    mainCropsText: "",
  });

  const [plotForm, setPlotForm] = useState({
    plotName: "",
    cropName: "",
    areaAcres: "1.0",
    sowingDate: new Date().toISOString().slice(0, 10),
    soilType: "Clay Loam",
    irrigationType: "Drip Irrigation",
    stage: "Vegetative",
    notes: "",
  });

  useEffect(() => {
    if (!user) return;
    const st = user.state && INDIAN_STATES.includes(user.state) ? user.state : "Karnataka";
    const districts = getDistrictsForState(st);
    setProfileDraft({
      fullName: user.fullName || "",
      phone: user.phone || "",
      state: st,
      district:
        user.district && districts.some((d) => d.name === user.district)
          ? user.district
          : districts[0]?.name || "",
      taluk: user.taluk || "",
      village: user.village || "",
      pinCode: user.pinCode || "",
      preferredLanguage: user.preferredLanguage || "English",
      totalFarmlandArea: String(user.farmSizeAcres || 2),
      soilType: user.soilType || INDIAN_SOIL_TYPES[0],
      irrigationAvailability: user.irrigationAvailability || IRRIGATION_AVAILABILITY_OPTIONS[0],
      farmingType: user.farmingType || FARMING_TYPE_OPTIONS[0],
      farmerCategory: user.farmerCategory || FARMER_CATEGORY_OPTIONS[1],
      landOwnershipType: user.landOwnershipType || "Owner",
      rationCardCategory: user.rationCardCategory || "Prefer not to say",
      mainCropsText: (user.mainCrops || []).join(", "),
    });
  }, [user]);

  useEffect(() => {
    const unsubTemplates = subscribeCropCalendarTemplates(setTemplates);
    if (!user) {
      setCrops(DEMO_FARMER_CROPS);
      setCropImages([]);
      setCropActivities(DEMO_CROP_ACTIVITIES);
      setCropHistory(DEMO_CROP_HISTORY);
      setPlots(DEMO_FARM_PLOTS);
      return () => unsubTemplates();
    }
    if (!user.emailVerified) {
      setCrops([]);
      setCropImages([]);
      setCropActivities([]);
      setCropHistory([]);
      setPlots([]);
      return () => unsubTemplates();
    }
    const unsubCrops = subscribeFarmerCrops(user.id, setCrops, (e) => setError(e.message));
    const unsubImgs = subscribeFarmerCropImages(user.id, setCropImages, (e) => setError(e.message));
    const unsubActs = subscribeFarmerCropActivities(user.id, setCropActivities, (e) =>
      setError(e.message)
    );
    const unsubHist = subscribeFarmerCropHistory(user.id, setCropHistory, (e) => setError(e.message));
    const unsubPlots = subscribeFarmPlots(user.id, setPlots, (e) => setError(e.message));
    return () => {
      unsubTemplates();
      unsubCrops();
      unsubImgs();
      unsubActs();
      unsubHist();
      unsubPlots();
    };
  }, [user]);

  const activeCrops = useMemo(() => crops.filter((c) => c.status !== "harvested"), [crops]);
  const harvestedCrops = useMemo(() => crops.filter((c) => c.status === "harvested"), [crops]);

  const activeCropAcres = useMemo(
    () => activeCrops.reduce((sum, c) => sum + (Number(c.areaAcres) || 0), 0),
    [activeCrops]
  );

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      const cropsList = profileDraft.mainCropsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      await updateFarmerProfile({
        fullName: profileDraft.fullName,
        phone: profileDraft.phone,
        state: profileDraft.state,
        district: profileDraft.district,
        taluk: profileDraft.taluk,
        village: profileDraft.village,
        pinCode: profileDraft.pinCode,
        preferredLanguage: profileDraft.preferredLanguage,
        totalFarmlandArea: Number(profileDraft.totalFarmlandArea) || 0,
        soilType: profileDraft.soilType,
        irrigationAvailability: profileDraft.irrigationAvailability,
        mainCrops: cropsList,
        farmingType: profileDraft.farmingType,
        farmerCategory: profileDraft.farmerCategory,
        landOwnershipType: profileDraft.landOwnershipType,
        rationCardCategory: profileDraft.rationCardCategory,
      });
      await setLanguage(profileDraft.preferredLanguage, { syncProfile: false });
      setEditingProfile(false);
      setNotice("Farm profile and location updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update farm profile.");
    } finally {
      setSaving(false);
    }
  };

  const isPublicDemo = !user;

  const handleCreateCrop = async (e: FormEvent) => {
    e.preventDefault();
    if (isPublicDemo) {
      const now = new Date().toISOString();
      const simulatedCrop: FarmerCropRecord = {
        id: `demo-crop-${Date.now()}`,
        ownerUid: "public-demo",
        farmId: "demo-farm-1",
        cropName: cropForm.cropName,
        variety: cropForm.variety,
        areaAcres: Number(cropForm.areaAcres) || 1,
        plantingDate: cropForm.plantingDate,
        growthStage: cropForm.growthStage,
        expectedHarvestDate: cropForm.expectedHarvestDate,
        status: "active",
        soilType: cropForm.soilType,
        irrigationType: cropForm.irrigationType,
        notes: cropForm.notes || "Simulated locally in Public Read-Only Demo Mode.",
        createdAt: now,
        updatedAt: now,
      };
      setCrops((prev) => [simulatedCrop, ...prev]);
      setShowAddCrop(false);
      setInitialFiles([]);
      setNotice(
        `Simulated adding "${cropForm.cropName}" locally in Demo Mode (live database unchanged).`
      );
      return;
    }
    if (!user || !user.emailVerified) {
      setError("Please sign in with a verified farmer account.");
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const enrolled = await enrollCropWithScheduleInFirebase({
        cropName: cropForm.cropName,
        variety: cropForm.variety,
        state: user.state || profileDraft.state || "Karnataka",
        district: user.district || profileDraft.district || "Mandya",
        areaAcres: Number(cropForm.areaAcres) || 1,
        plantingDate: cropForm.plantingDate,
        growthStage: cropForm.growthStage,
        expectedHarvestDate: cropForm.expectedHarvestDate,
        soilType: cropForm.soilType,
        irrigationType: cropForm.irrigationType,
        notes: cropForm.notes,
        templates,
      });

      if (initialFiles.length > 0) {
        await uploadFarmerCropPhotosInFirebase({
          farmerCropId: enrolled.farmerCropId,
          cropName: cropForm.cropName,
          files: initialFiles,
          caption: `${cropForm.cropName} (${cropForm.growthStage})`,
        });
      }

      setShowAddCrop(false);
      setInitialFiles([]);
      setNotice(
        `Added "${cropForm.cropName}" and auto-generated ${enrolled.activitiesCount} crop calendar activities & ${enrolled.remindersCount} reminders.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save crop record.");
    } finally {
      setSaving(false);
    }
  };

  const handleHarvestAndArchive = async (crop: FarmerCropRecord) => {
    if (isPublicDemo) {
      setCrops((prev) => prev.map((c) => (c.id === crop.id ? { ...c, status: "harvested", growthStage: "Harvested" } : c)));
      setCropHistory((prev) => [
        {
          id: `demo-hist-${Date.now()}`,
          ownerUid: "public-demo",
          farmerCropId: crop.id,
          cropName: crop.cropName,
          variety: crop.variety,
          state: DEMO_FARMER_PROFILE.state,
          district: DEMO_FARMER_PROFILE.district,
          areaAcres: crop.areaAcres,
          plantingDate: crop.plantingDate,
          harvestedDate: new Date().toISOString().slice(0, 10),
          totalActivitiesCount: 10,
          completedActivitiesCount: 9,
          notes: "Simulated harvest archive in Demo Mode.",
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      setNotice(`Simulated archiving "${crop.cropName}" locally in Demo Mode.`);
      return;
    }
    if (!user || !user.emailVerified) return;
    setArchivingCropId(crop.id);
    setError(null);
    setNotice(null);
    try {
      await harvestAndArchiveCropInFirebase({
        crop,
        state: user.state || profileDraft.state || "Karnataka",
        district: user.district || profileDraft.district || "Mandya",
        activities: cropActivities,
      });
      setNotice(`Archived "${crop.cropName}" into Crop History with completed activity metrics.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to archive harvested crop.");
    } finally {
      setArchivingCropId(null);
    }
  };

  const handleUpdateCropSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingCrop) return;
    if (isPublicDemo) {
      setCrops((prev) =>
        prev.map((c) =>
          c.id === editingCrop.id
            ? {
                ...editingCrop,
                status: editingCrop.growthStage === "Harvested" ? "harvested" : "active",
              }
            : c
        )
      );
      setEditingCrop(null);
      setNotice("Simulated crop update locally in Demo Mode.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await updateFarmerCropInFirebase(editingCrop, {
        cropName: editingCrop.cropName,
        variety: editingCrop.variety,
        areaAcres: editingCrop.areaAcres,
        plantingDate: editingCrop.plantingDate,
        growthStage: editingCrop.growthStage,
        expectedHarvestDate: editingCrop.expectedHarvestDate,
        status: editingCrop.growthStage === "Harvested" ? "harvested" : "active",
        notes: editingCrop.notes,
      });
      setEditingCrop(null);
      setNotice("Crop record updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update crop.");
    } finally {
      setSaving(false);
    }
  };

  const handleQuickPhotoUpload = async (crop: FarmerCropRecord, files: FileList | null) => {
    if (!files || files.length === 0) return;
    if (isPublicDemo) {
      setNotice("Photo uploads are disabled in Public Read-Only Demo Mode. Sign in with a farmer account to store crop field images.");
      return;
    }
    setUploadingCropId(crop.id);
    setError(null);
    setNotice(null);
    try {
      const uploaded = await uploadFarmerCropPhotosInFirebase({
        farmerCropId: crop.id,
        cropName: crop.cropName,
        files: Array.from(files),
        caption: `${crop.cropName} — ${crop.growthStage}`,
      });
      setNotice(`Uploaded ${uploaded.length} photograph(s) for ${crop.cropName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Photo upload failed.");
    } finally {
      setUploadingCropId(null);
    }
  };

  const handleAddPlot = async (e: FormEvent) => {
    e.preventDefault();
    if (isPublicDemo) {
      setPlots((prev) => [
        {
          id: `demo-plot-${Date.now()}`,
          ownerUid: "public-demo",
          ...plotForm,
          areaAcres: Number(plotForm.areaAcres) || 1,
          notes: plotForm.notes || "Simulated locally in Public Demo Mode.",
        },
        ...prev,
      ]);
      setPlotForm({
        plotName: "",
        cropName: "",
        areaAcres: "1.0",
        sowingDate: new Date().toISOString().slice(0, 10),
        soilType: "Clay Loam",
        irrigationType: "Drip Irrigation",
        stage: "Vegetative",
        notes: "",
      });
      setNotice("Simulated plot added locally in Demo Mode (live database unchanged).");
      return;
    }
    if (!user || !user.emailVerified) return;
    setError(null);
    try {
      await createFarmPlotInFirebase({
        ...plotForm,
        areaAcres: Number(plotForm.areaAcres),
      });
      setPlotForm({
        plotName: "",
        cropName: "",
        areaAcres: "1.0",
        sowingDate: new Date().toISOString().slice(0, 10),
        soilType: "Clay Loam",
        irrigationType: "Drip Irrigation",
        stage: "Vegetative",
        notes: "",
      });
      setNotice("Farm plot saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save plot.");
    }
  };

  const districtsForDraft = getDistrictsForState(profileDraft.state);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <PageHeader
          title={t("myFarm.title")}
          subtitle={t("myFarm.subtitle")}
        />
        {isPublicDemo ? (
          <div className="flex flex-wrap gap-2 self-start sm:self-center">
            <button
              type="button"
              onClick={() => setShowAddCrop((s) => !s)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-sm font-semibold min-h-[44px]"
            >
              {showAddCrop ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              <span>{showAddCrop ? t("common.cancel") : "Simulate Add Crop"}</span>
            </button>
            <Link
              to="/sign-in"
              className="inline-flex items-center px-4 py-2.5 rounded-xl border border-[#CBD8CB] hover:bg-[#EFF7F0] text-[#14532D] text-xs font-semibold min-h-[44px]"
            >
              {t("nav.signIn")}
            </Link>
          </div>
        ) : user && user.emailVerified ? (
          <div className="flex flex-wrap gap-2 self-start sm:self-center">
            <button
              type="button"
              onClick={() => setEditingProfile((p) => !p)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#CBD8CB] hover:bg-[#EFF7F0] text-[#14532D] text-xs font-semibold min-h-[44px]"
            >
              <Edit3 className="w-4 h-4" />
              <span>{editingProfile ? t("common.close") : t("myFarm.editProfile")}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowAddCrop((s) => !s)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-sm font-semibold min-h-[44px]"
            >
              {showAddCrop ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              <span>{showAddCrop ? t("common.cancel") : t("myFarm.addCrop")}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                void logout().then(() => navigate("/sign-in", { replace: true }));
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#FECACA] text-[#991B1B] hover:bg-[#FEF2F2] text-xs font-semibold min-h-[44px]"
            >
              <LogOut className="w-4 h-4" />
              <span>{t("nav.signOut")}</span>
            </button>
          </div>
        ) : null}
      </div>

      {isPublicDemo ? (
        <div className="rounded-2xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 mb-6 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm text-[#14532D]">
          <div>
            <strong>Read-Only Demo · Sample Farm Profile:</strong> Showing synthetic farm data for{" "}
            <strong>{DEMO_FARMER_PROFILE.fullName}</strong> ({DEMO_FARMER_PROFILE.district}, {DEMO_FARMER_PROFILE.state}). Any additions or stage edits below run locally in your browser without writing to Firebase.
          </div>
          <Link
            to="/sign-in"
            className="shrink-0 inline-flex items-center px-4 py-2 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-xs font-semibold"
          >
            Sign In for Live Farm
          </Link>
        </div>
      ) : !user.emailVerified ? (
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-3 mb-6">
          <h2 className="font-display text-lg font-bold text-[#14532D]">
            Verify your email to manage private farm records
          </h2>
          <p className="text-sm text-[#4B5E50]">
            Click the verification link sent to {user.email}, then refresh status below.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setNotice(null);
                void reloadCurrentUser()
                  .then((updated) => {
                    if (updated?.emailVerified) {
                      setNotice("Email verified! Private farm tools are unlocked.");
                    } else {
                      setNotice("Not verified yet. Open the verification link in your inbox first.");
                    }
                  })
                  .catch((err) =>
                    setError(err instanceof Error ? err.message : "Could not check verification status.")
                  );
              }}
              className="px-4 py-2 rounded-xl bg-[#14532D] text-white text-xs font-semibold min-h-[40px]"
            >
              I Verified My Email
            </button>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setNotice(null);
                void resendVerificationEmail()
                  .then(() => setNotice("Verification email resent."))
                  .catch((err) =>
                    setError(err instanceof Error ? err.message : "Could not resend verification email.")
                  );
              }}
              className="px-4 py-2 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#14532D] min-h-[40px]"
            >
              Resend Verification Link
            </button>
          </div>
        </div>
      ) : null}

      {error && (
        <div className="mb-5 flex items-center gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-sm text-[#991B1B]">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="mb-5 flex items-center gap-2 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 text-sm text-[#166534]">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Farmer Profile & Farm Location Summary */}
      {(user || isPublicDemo) && (
        <section className="rounded-2xl border border-[#DCE8DC] bg-white p-5 mb-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <p className="text-xs text-[#5E7263] font-medium">
                {isPublicDemo ? "Sample Farm Profile (Demo)" : "Farmer Profile"}
              </p>
              <p className="font-display text-lg font-bold text-[#0F1F14] mt-0.5">
                {user ? user.fullName : DEMO_FARMER_PROFILE.fullName}
              </p>
              <p className="text-xs text-[#4B5E50]">
                {user ? user.preferredLanguage || "English" : "English"} ·{" "}
                {user ? user.farmingType || "Mixed Farming" : DEMO_FARMER_PROFILE.farmingType}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#5E7263] font-medium">Farm Location & Zone</p>
              <p className="font-semibold text-sm text-[#14532D] mt-0.5 flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {user
                    ? user.district && user.state
                      ? `${user.district}, ${user.state}`
                      : "Complete location in profile"
                    : `${DEMO_FARMER_PROFILE.district}, ${DEMO_FARMER_PROFILE.state}`}
                </span>
              </p>
              <p className="text-xs text-[#4B5E50]">
                {user
                  ? `${user.taluk ? `${user.taluk} · ` : ""}${user.village ? `${user.village} · ` : ""}${user.agroClimaticZone || "Set district for agro-zone"}`
                  : `${DEMO_FARMER_PROFILE.taluk} · ${DEMO_FARMER_PROFILE.agroClimaticZone}`}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#5E7263] font-medium">Total Land & Active Crops</p>
              <p className="font-display text-2xl font-bold text-[#14532D] mt-0.5 font-mono tabular-nums">
                {((user ? user.farmSizeAcres : DEMO_FARMER_PROFILE.farmSizeAcres) || activeCropAcres).toFixed(2)} acres
              </p>
              <p className="text-xs text-[#4B5E50]">
                {(user ? user.landOwnershipType : DEMO_FARMER_PROFILE.landOwnershipType) || "Owner"} · {activeCrops.length} active · {harvestedCrops.length} harvested
              </p>
            </div>
            <div>
              <p className="text-xs text-[#5E7263] font-medium">Soil & Irrigation</p>
              <p className="text-sm font-semibold text-[#0F1F14] mt-0.5">
                {(user ? user.soilType : DEMO_FARMER_PROFILE.soilType) || "Optional"}
              </p>
              <p className="text-xs text-[#4B5E50]">
                {(user ? user.irrigationAvailability : DEMO_FARMER_PROFILE.irrigationAvailability) || "Specify irrigation"}
              </p>
            </div>
          </div>

          <div className="mt-4 pt-4 border-t border-[#EEF4EE]">
            <PWAInstallButton variant="card" />
          </div>

          {editingProfile && (
            <form
              onSubmit={handleSaveProfile}
              className="mt-5 pt-5 border-t border-[#EEF4EE] space-y-4"
            >
              <h3 className="font-display text-base font-bold text-[#14532D]">
                Edit Farm Location & Profile Information
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <input
                  type="text"
                  required
                  placeholder="Full Name *"
                  value={profileDraft.fullName}
                  onChange={(e) => setProfileDraft({ ...profileDraft, fullName: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                />
                <select
                  value={profileDraft.state}
                  onChange={(e) => {
                    const st = e.target.value;
                    const d = getDistrictsForState(st)[0]?.name || "";
                    setProfileDraft({ ...profileDraft, state: st, district: d });
                  }}
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
                >
                  {INDIAN_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
                <select
                  value={profileDraft.district}
                  onChange={(e) => setProfileDraft({ ...profileDraft, district: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
                >
                  {districtsForDraft.map((d) => (
                    <option key={d.name} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="Taluk / Block"
                  value={profileDraft.taluk}
                  onChange={(e) => setProfileDraft({ ...profileDraft, taluk: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                />
                <input
                  type="text"
                  placeholder="Village / Panchayat"
                  value={profileDraft.village}
                  onChange={(e) => setProfileDraft({ ...profileDraft, village: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                />
                <input
                  type="text"
                  maxLength={6}
                  placeholder="PIN Code"
                  value={profileDraft.pinCode}
                  onChange={(e) => setProfileDraft({ ...profileDraft, pinCode: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[44px]"
                />
                <input
                  type="number"
                  step="0.25"
                  min="0.1"
                  required
                  placeholder="Total Land (Acres)"
                  value={profileDraft.totalFarmlandArea}
                  onChange={(e) =>
                    setProfileDraft({ ...profileDraft, totalFarmlandArea: e.target.value })
                  }
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[44px]"
                />
                <select
                  value={profileDraft.soilType}
                  onChange={(e) => setProfileDraft({ ...profileDraft, soilType: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
                >
                  {INDIAN_SOIL_TYPES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <select
                  value={profileDraft.irrigationAvailability}
                  onChange={(e) =>
                    setProfileDraft({ ...profileDraft, irrigationAvailability: e.target.value })
                  }
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
                >
                  {IRRIGATION_AVAILABILITY_OPTIONS.map((i) => (
                    <option key={i} value={i}>
                      {i}
                    </option>
                  ))}
                </select>
                <select
                  value={profileDraft.preferredLanguage}
                  onChange={(e) =>
                    setProfileDraft({
                      ...profileDraft,
                      preferredLanguage: e.target.value as PreferredLanguage,
                    })
                  }
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
                >
                  {(availableLanguages.length > 0 ? availableLanguages : SUPPORTED_LANGUAGES).map((l) => (
                    <option key={l.value} value={l.value}>
                      {l.nativeLabel}
                    </option>
                  ))}
                </select>
                <select
                  value={profileDraft.landOwnershipType}
                  onChange={(e) =>
                    setProfileDraft({
                      ...profileDraft,
                      landOwnershipType: e.target.value as LandOwnershipType,
                    })
                  }
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
                >
                  {(["Owner", "Tenant", "Sharecropper", "Joint"] as LandOwnershipType[]).map((o) => (
                    <option key={o} value={o}>
                      Land Ownership: {o}
                    </option>
                  ))}
                </select>
                <select
                  value={profileDraft.rationCardCategory}
                  onChange={(e) =>
                    setProfileDraft({
                      ...profileDraft,
                      rationCardCategory: e.target.value as RationCardCategory,
                    })
                  }
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
                >
                  {(["Prefer not to say", "None", "APL", "BPL", "Antyodaya"] as RationCardCategory[]).map(
                    (r) => (
                      <option key={r} value={r}>
                        Ration Card: {r}
                      </option>
                    )
                  )}
                </select>
              </div>
              <input
                type="text"
                placeholder="Main crops (comma separated, e.g., Ragi, Paddy, Arecanut)"
                value={profileDraft.mainCropsText}
                onChange={(e) =>
                  setProfileDraft({ ...profileDraft, mainCropsText: e.target.value })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
              />
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-xs font-semibold min-h-[42px]"
              >
                {saving ? t("common.saving") : t("common.save")}
              </button>
            </form>
          )}
        </section>
      )}

      {/* Add New Crop Form */}
      {showAddCrop && (isPublicDemo || (user && user.emailVerified)) && (
        <form
          onSubmit={handleCreateCrop}
          className="mb-6 rounded-2xl border border-[#16A34A]/40 bg-white p-6 space-y-4"
        >
          <h2 className="font-display text-lg font-bold text-[#14532D]">
            Add New Crop to My Farm
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1">Crop Name *</label>
              <input
                type="text"
                list="marutham-crop-suggestions"
                required
                value={cropForm.cropName}
                onChange={(e) => {
                  const val = e.target.value;
                  setCropForm((prev) => ({
                    ...prev,
                    cropName: val,
                    expectedHarvestDate: estimateHarvestDate(val, prev.plantingDate),
                  }));
                }}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
              />
              <datalist id="marutham-crop-suggestions">
                {ALL_CURATED_CROPS.map((c) => (
                  <option key={c.id} value={c.cropName} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Variety (Optional)</label>
              <input
                type="text"
                placeholder="e.g., GPU-28 / Ranjit / Arabica"
                value={cropForm.variety}
                onChange={(e) => setCropForm({ ...cropForm, variety: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Planted Area (Acres) *</label>
              <input
                type="number"
                step="0.1"
                min="0.05"
                required
                value={cropForm.areaAcres}
                onChange={(e) => setCropForm({ ...cropForm, areaAcres: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Planting Date *</label>
              <input
                type="date"
                required
                value={cropForm.plantingDate}
                onChange={(e) => {
                  const dt = e.target.value;
                  setCropForm((prev) => ({
                    ...prev,
                    plantingDate: dt,
                    expectedHarvestDate: estimateHarvestDate(prev.cropName, dt),
                  }));
                }}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Current Growth Stage *</label>
              <select
                value={cropForm.growthStage}
                onChange={(e) =>
                  setCropForm({ ...cropForm, growthStage: e.target.value as CropGrowthStage })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
              >
                {CROP_GROWTH_STAGE_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Expected Harvest Date *</label>
              <input
                type="date"
                required
                value={cropForm.expectedHarvestDate}
                onChange={(e) => setCropForm({ ...cropForm, expectedHarvestDate: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Field Soil Type</label>
              <select
                value={cropForm.soilType}
                onChange={(e) => setCropForm({ ...cropForm, soilType: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
              >
                {INDIAN_SOIL_TYPES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Irrigation Method</label>
              <select
                value={cropForm.irrigationType}
                onChange={(e) => setCropForm({ ...cropForm, irrigationType: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
              >
                {IRRIGATION_AVAILABILITY_OPTIONS.map((i) => (
                  <option key={i} value={i}>
                    {i}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">
              Upload Crop Photographs (Multiple Photos Supported)
            </label>
            <input
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => setInitialFiles(Array.from(e.target.files || []))}
              className="block w-full text-sm text-[#334438] file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-[#EAF5EC] file:text-[#14532D]"
            />
            {initialFiles.length > 0 && (
              <p className="text-xs text-[#166534] mt-1">
                {initialFiles.length} photograph(s) selected for upload to Firebase Storage.
              </p>
            )}
          </div>

          <textarea
            rows={2}
            placeholder="Field observations, fertilizer schedule, or nursery notes..."
            value={cropForm.notes}
            onChange={(e) => setCropForm({ ...cropForm, notes: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm"
          />

          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-sm font-semibold min-h-[44px]"
          >
            {saving ? "Saving Crop & Uploading Photos..." : "Save Crop Record"}
          </button>
        </form>
      )}

      {/* Tabs: Active Crops | Crop History | Legacy Farm Plots */}
      <div className="flex flex-wrap gap-2 mb-5">
        <button
          type="button"
          onClick={() => setTab("active")}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold min-h-[40px] ${
            tab === "active"
              ? "bg-[#14532D] text-white"
              : "bg-white border border-[#DCE8DC] text-[#334438]"
          }`}
        >
          <Sprout className="w-4 h-4" />
          <span>{t("myFarm.activeCropsTab")} ({activeCrops.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("history")}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold min-h-[40px] ${
            tab === "history"
              ? "bg-[#14532D] text-white"
              : "bg-white border border-[#DCE8DC] text-[#334438]"
          }`}
        >
          <History className="w-4 h-4" />
          <span>{t("myFarm.historyTab")} ({Math.max(harvestedCrops.length, cropHistory.length)})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("plots")}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold min-h-[40px] ${
            tab === "plots"
              ? "bg-[#14532D] text-white"
              : "bg-white border border-[#DCE8DC] text-[#334438]"
          }`}
        >
          <Tractor className="w-4 h-4" />
          <span>{t("myFarm.plotsTab")} ({plots.length})</span>
        </button>
      </div>

      {/* Active Crops Cards */}
      {tab === "active" && (
        <div className="space-y-5">
          {activeCrops.length === 0 ? (
            <div className="rounded-2xl border border-[#DCE8DC] bg-white p-8 text-sm text-[#4B5E50]">
              No active crops added yet. Tap &quot;Add New Crop&quot; above to track planting dates, auto-generate your Smart Crop Calendar schedule, and upload field photographs.
            </div>
          ) : (
            activeCrops.map((crop) => {
              const photos = cropImages.filter((img) => img.farmerCropId === crop.id);
              const cropActs = cropActivities.filter((a) => a.farmerCropId === crop.id);
              const progress = computeCropGrowthProgress(crop, cropActs);
              const isEditingThis = editingCrop?.id === crop.id;

              return (
                <article
                  key={crop.id}
                  className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2.5 py-1 rounded-lg bg-[#EAF5EC] text-[#14532D] text-xs font-semibold">
                          {crop.growthStage}
                        </span>
                        <span className="text-xs font-mono text-[#5E7263]">
                          {crop.areaAcres} acres
                        </span>
                        {crop.soilType && (
                          <span className="text-xs text-[#5E7263]">· {crop.soilType}</span>
                        )}
                      </div>
                      <h3 className="font-display text-xl font-bold text-[#0F1F14] mt-1.5">
                        {crop.cropName}
                        {crop.variety ? ` (${crop.variety})` : ""}
                      </h3>
                      <p className="text-xs text-[#4B5E50] mt-1 flex flex-wrap gap-x-4 gap-y-1">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-[#16A34A]" />
                          Planted: <strong className="font-mono">{crop.plantingDate}</strong>
                        </span>
                        <span>
                          Expected Harvest:{" "}
                          <strong className="font-mono">{crop.expectedHarvestDate || "TBD"}</strong>
                        </span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label={`Update growth stage for ${crop.cropName}`}
                        value={crop.growthStage}
                        onChange={(e) => {
                          const nextStage = e.target.value as CropGrowthStage;
                          if (isPublicDemo) {
                            setCrops((prev) =>
                              prev.map((c) =>
                                c.id === crop.id ? { ...c, growthStage: nextStage } : c
                              )
                            );
                            setNotice(`Simulated updating "${crop.cropName}" stage locally in Demo Mode.`);
                            return;
                          }
                          void updateFarmerCropInFirebase(crop, {
                            growthStage: nextStage,
                          });
                        }}
                        className="px-3 py-1.5 rounded-xl border border-[#CBD8CB] text-xs font-semibold bg-white min-h-[38px]"
                      >
                        {CROP_GROWTH_STAGE_OPTIONS.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        disabled={archivingCropId === crop.id}
                        onClick={() => void handleHarvestAndArchive(crop)}
                        className="px-3 py-1.5 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] text-xs font-semibold text-[#166534] hover:bg-[#DCFCE7] min-h-[38px]"
                      >
                        {archivingCropId === crop.id ? "Archiving..." : "Mark Harvested & Archive"}
                      </button>

                      <button
                        type="button"
                        onClick={() => setEditingCrop(isEditingThis ? null : { ...crop })}
                        className="px-3 py-1.5 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#14532D] hover:bg-[#EFF7F0] min-h-[38px]"
                      >
                        {isEditingThis ? "Close" : "Edit"}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (isPublicDemo) {
                            setCrops((prev) => prev.filter((c) => c.id !== crop.id));
                            setNotice(`Simulated removing "${crop.cropName}" locally in Demo Mode.`);
                            return;
                          }
                          void deleteFarmerCropFromFirebase(crop.id, photos);
                        }}
                        className="p-2 rounded-xl border border-[#FECACA] text-[#991B1B] hover:bg-[#FEF2F2] min-h-[38px]"
                        aria-label={`Delete ${crop.cropName}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Growth Progress & Next Smart Calendar Task */}
                  <div className="rounded-xl bg-[#F7FAF7] border border-[#E2ECE2] p-3.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#14532D]">
                        Growth Progress: {progress.percentComplete}% · Day {progress.daysElapsed} of{" "}
                        {progress.totalDays} ({progress.currentEstimatedStage})
                      </span>
                      <span className="font-mono text-[#4B5E50]">
                        {progress.completedTasks}/{progress.totalTasks} scheduled tasks completed
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-[#DCE8DC] overflow-hidden">
                      <div
                        className="h-full bg-[#16A34A] transition-all duration-300"
                        style={{ width: `${progress.percentComplete}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                      <span className="text-[#334438]">
                        {progress.nextActivity ? (
                          <>
                            Next Task: <strong>{progress.nextActivity.activityName}</strong> (
                            <span className="font-mono">{progress.nextActivity.scheduledDate}</span>)
                          </>
                        ) : (
                          "All generated calendar tasks complete or sync in Smart Crop Calendar."
                        )}
                      </span>
                      <Link
                        to="/crop-calendar"
                        className="font-semibold text-[#14532D] hover:underline"
                      >
                        View Crop Calendar →
                      </Link>
                    </div>
                  </div>

                  {isEditingThis && editingCrop && (
                    <form
                      onSubmit={handleUpdateCropSubmit}
                      className="rounded-xl bg-[#F7FAF7] border border-[#DCE8DC] p-4 grid grid-cols-1 sm:grid-cols-3 gap-3"
                    >
                      <input
                        type="text"
                        required
                        value={editingCrop.cropName}
                        onChange={(e) =>
                          setEditingCrop({ ...editingCrop, cropName: e.target.value })
                        }
                        className="px-3 py-2 rounded-lg border border-[#CBD8CB] text-xs bg-white"
                      />
                      <input
                        type="number"
                        step="0.1"
                        required
                        value={editingCrop.areaAcres}
                        onChange={(e) =>
                          setEditingCrop({
                            ...editingCrop,
                            areaAcres: Number(e.target.value) || 1,
                          })
                        }
                        className="px-3 py-2 rounded-lg border border-[#CBD8CB] text-xs bg-white font-mono"
                      />
                      <input
                        type="date"
                        value={editingCrop.expectedHarvestDate}
                        onChange={(e) =>
                          setEditingCrop({
                            ...editingCrop,
                            expectedHarvestDate: e.target.value,
                          })
                        }
                        className="px-3 py-2 rounded-lg border border-[#CBD8CB] text-xs bg-white font-mono"
                      />
                      <input
                        type="text"
                        placeholder="Field notes"
                        value={editingCrop.notes}
                        onChange={(e) =>
                          setEditingCrop({ ...editingCrop, notes: e.target.value })
                        }
                        className="sm:col-span-2 px-3 py-2 rounded-lg border border-[#CBD8CB] text-xs bg-white"
                      />
                      <button
                        type="submit"
                        disabled={saving}
                        className="px-4 py-2 rounded-lg bg-[#14532D] text-white text-xs font-semibold"
                      >
                        Save Crop Edit
                      </button>
                    </form>
                  )}

                  {crop.notes && <p className="text-sm text-[#334438]">{crop.notes}</p>}

                  {/* Crop Photographs Gallery + Multi-Photo Upload */}
                  <div className="pt-3 border-t border-[#EEF4EE] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[#14532D] flex items-center gap-1.5">
                        <Camera className="w-4 h-4 text-[#16A34A]" />
                        <span>Crop Photographs ({photos.length})</span>
                      </p>
                      <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#CBD8CB] hover:bg-[#EFF7F0] text-xs font-semibold text-[#14532D] cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {uploadingCropId === crop.id ? "Uploading..." : "Add Photos"}
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          onChange={(e) => void handleQuickPhotoUpload(crop, e.target.files)}
                          className="sr-only"
                        />
                      </label>
                    </div>

                    {photos.length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        {photos.map((img) => (
                          <div
                            key={img.id}
                            className="relative group rounded-xl overflow-hidden border border-[#DCE8DC] bg-[#F7FAF7]"
                          >
                            <a href={img.downloadUrl} target="_blank" rel="noopener noreferrer" className="block h-28">
                              <SmartImage
                                src={img.downloadUrl}
                                alt={img.caption || crop.cropName}
                                fallbackTitle={crop.cropName}
                                className="w-full h-28 object-cover"
                              />
                            </a>
                            <button
                              type="button"
                              onClick={() => void deleteCropImageFromFirebase(img)}
                              className="absolute top-1.5 right-1.5 p-1.5 rounded-lg bg-white/90 text-[#991B1B] opacity-90 hover:opacity-100 shadow-sm"
                              aria-label="Delete photograph"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                            <p className="px-2 py-1 text-[11px] text-[#4B5E50] truncate">
                              {new Date(img.createdAt).toLocaleDateString()}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      )}

      {/* Crop History Tab */}
      {tab === "history" && (
        <div className="space-y-5">
          {cropHistory.length === 0 && harvestedCrops.length === 0 ? (
            <div className="rounded-2xl border border-[#DCE8DC] bg-white p-8 text-sm text-[#4B5E50]">
              No completed crop history yet. Click &quot;Mark Harvested &amp; Archive&quot; on an active crop to preserve its harvest timeline and completed tasks here.
            </div>
          ) : (
            <>
              {cropHistory.map((h) => (
                <article
                  key={h.id}
                  className="rounded-2xl border border-[#DCE8DC] bg-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-1 rounded-lg bg-[#EAF5EC] text-[#14532D] text-xs font-semibold">
                        Harvested Archive
                      </span>
                      <span className="text-xs font-mono text-[#5E7263]">
                        {h.areaAcres} acres · {h.district}, {h.state}
                      </span>
                    </div>
                    <h3 className="font-display text-xl font-bold text-[#0F1F14] mt-1.5">
                      {h.cropName}
                      {h.variety ? ` (${h.variety})` : ""}
                    </h3>
                    <p className="text-xs text-[#4B5E50] mt-1 font-mono">
                      Planted: {h.plantingDate} → Harvested: {h.harvestedDate}
                    </p>
                    {h.notes && <p className="text-xs text-[#334438] mt-2">{h.notes}</p>}
                  </div>
                  <div className="rounded-xl bg-[#F4F9F4] border border-[#DCE8DC] px-4 py-3 text-right shrink-0">
                    <p className="text-[11px] text-[#5E7263] font-medium">Activities Completed</p>
                    <p className="font-display text-lg font-bold text-[#14532D] font-mono">
                      {h.completedActivitiesCount} / {h.totalActivitiesCount}
                    </p>
                  </div>
                </article>
              ))}

              {harvestedCrops
                .filter((c) => !cropHistory.some((h) => h.farmerCropId === c.id))
                .map((crop) => {
                  const photos = cropImages.filter((img) => img.farmerCropId === crop.id);
                  return (
                    <article
                      key={crop.id}
                      className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <span className="px-2.5 py-1 rounded-lg bg-[#EAF5EC] text-[#14532D] text-xs font-semibold">
                            Harvested
                          </span>
                          <h3 className="font-display text-xl font-bold text-[#0F1F14] mt-1.5">
                            {crop.cropName} ({crop.areaAcres} acres)
                          </h3>
                          <p className="text-xs text-[#4B5E50] font-mono mt-1">
                            Planted: {crop.plantingDate} · Harvested: {crop.expectedHarvestDate}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void deleteFarmerCropFromFirebase(crop.id, photos)}
                          className="p-2 rounded-xl border border-[#FECACA] text-[#991B1B] hover:bg-[#FEF2F2]"
                          aria-label={`Delete ${crop.cropName}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </article>
                  );
                })}
            </>
          )}
        </div>
      )}

      {/* Legacy Farm Plots Tab */}
      {tab === "plots" && (
        <div className="space-y-5">
          {(isPublicDemo || (user && user.emailVerified)) && (
            <form
              onSubmit={handleAddPlot}
              className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-3"
            >
              <h3 className="font-display text-base font-bold text-[#14532D]">
                {isPublicDemo ? "Simulate Adding Land Plot" : "Register Land Plot"}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  placeholder="Plot Name (e.g., East Borewell)"
                  value={plotForm.plotName}
                  onChange={(e) => setPlotForm({ ...plotForm, plotName: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
                />
                <input
                  type="text"
                  required
                  placeholder="Crop"
                  value={plotForm.cropName}
                  onChange={(e) => setPlotForm({ ...plotForm, cropName: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
                />
                <input
                  type="number"
                  step="0.1"
                  required
                  placeholder="Acres"
                  value={plotForm.areaAcres}
                  onChange={(e) => setPlotForm({ ...plotForm, areaAcres: e.target.value })}
                  className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[42px]"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#14532D] text-white text-xs font-semibold"
              >
                {isPublicDemo ? "Simulate Save Plot" : "Save Plot"}
              </button>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {plots.map((plot) => (
              <div key={plot.id} className="rounded-2xl border border-[#DCE8DC] bg-white p-5 flex justify-between gap-3">
                <div>
                  <h4 className="font-display text-base font-bold text-[#0F1F14]">{plot.plotName}</h4>
                  <p className="text-xs text-[#166534] font-medium">
                    {plot.cropName} · {plot.areaAcres} acres · {plot.stage}
                  </p>
                  {plot.notes && <p className="text-xs text-[#4B5E50] mt-2">{plot.notes}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (isPublicDemo) {
                      setPlots((prev) => prev.filter((p) => p.id !== plot.id));
                      setNotice(`Simulated removing "${plot.plotName}" locally in Demo Mode.`);
                      return;
                    }
                    void deleteFarmPlotFromFirebase(plot.id);
                  }}
                  className="text-[#991B1B] p-1.5 self-start"
                  aria-label={`Remove ${plot.plotName}`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

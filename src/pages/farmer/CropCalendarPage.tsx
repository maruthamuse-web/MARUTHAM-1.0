import {
  AlertCircle,
  AlertTriangle,
  Bell,
  BellOff,
  Calendar,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CloudRain,
  CloudSun,
  Compass,
  Droplets,
  Leaf,
  MapPin,
  Plus,
  RefreshCw,
  Sun,
  Trash2,
  Wind,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { DynamicStateCropCalendar } from "../../components/farmer/DynamicStateCropCalendar";
import { PageHeader } from "../../components/PageHeader";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import {
  ADDITIONAL_CALENDAR_CROPS,
  ALL_STATE_CROP_MAPPINGS,
  CROP_CALENDAR_TEMPLATES,
  DISTRICT_CROP_MAPPINGS,
} from "../../data/cropCalendarCatalog";
import { CURATED_CROP_CATALOG } from "../../data/curatedAgriCatalog";
import { DEMO_FARMER_CROPS, DEMO_FARMER_REMINDERS } from "../../data/publicDemoData";
import {
  findDistrictGeo,
  getDistrictsForState,
  INDIAN_SOIL_TYPES,
  INDIAN_STATES,
  inferCurrentAgriSeason,
  IRRIGATION_AVAILABILITY_OPTIONS,
} from "../../data/indiaLocations";
import { getTranslations } from "../../data/translations";
import {
  addDaysToIsoDate,
  buildScheduleForCrop,
  computeCropGrowthProgress,
  evaluateWeatherImpactOnActivities,
  generateRemindersFromActivities,
  getTodayIsoDate,
  isSameCropName,
} from "../../services/calendarScheduleEngine";
import {
  createCustomFarmerReminderInFirebase,
  deleteCropActivityFromFirebase,
  deleteFarmerReminderFromFirebase,
  enrollCropWithScheduleInFirebase,
  fetchAndCacheDistrictWeather,
  generateScheduleForExistingCropInFirebase,
  rescheduleCropActivitiesInFirebase,
  subscribeCropCalendarTemplates,
  subscribeDistrictCropMappings,
  subscribeFarmerCropActivities,
  subscribeFarmerReminders,
  subscribeFarmerWeatherRecords,
  subscribeStateCropMappings,
  toggleCropActivityCompletionInFirebase,
  updateCropActivityInFirebase,
  updateFarmerReminderInFirebase,
} from "../../services/cropCalendarService";
import {
  subscribeCropCatalog,
  subscribeFarmerCrops,
} from "../../services/personalizedFirestoreService";
import { cacheOfflineRecords, readOfflineCachedRecords } from "../../services/offlineDb";
import type {
  ActivityPriority,
  CalendarActivityCategory,
  CropActivityRecord,
  CropCalendarTemplate,
  CropCatalogItem,
  DistrictCropMapping,
  FarmerCropRecord,
  FarmerReminderRecord,
  PreferredLanguage,
  StateCropMapping,
  WeatherRecord,
} from "../../types/marutham";

type CalendarViewMode = "monthly" | "weekly" | "seasonal" | "crop" | "state" | "district";

const CATEGORY_META: Record<
  CalendarActivityCategory,
  { label: string; badgeCls: string; dotCls: string }
> = {
  land_preparation: {
    label: "Land Preparation",
    badgeCls: "bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]",
    dotCls: "bg-[#D97706]",
  },
  sowing: {
    label: "Sowing",
    badgeCls: "bg-[#DCFCE7] text-[#166534] border-[#BBF7D0]",
    dotCls: "bg-[#16A34A]",
  },
  irrigation: {
    label: "Irrigation",
    badgeCls: "bg-[#E0F2FE] text-[#075985] border-[#BAE6FD]",
    dotCls: "bg-[#0284C7]",
  },
  fertilization: {
    label: "Fertilization",
    badgeCls: "bg-[#EDE9FE] text-[#5B21B6] border-[#DDD6FE]",
    dotCls: "bg-[#7C3AED]",
  },
  weed_management: {
    label: "Weed Management",
    badgeCls: "bg-[#FEF9C3] text-[#854D0E] border-[#FEF08A]",
    dotCls: "bg-[#CA8A04]",
  },
  pest_monitoring: {
    label: "Pest Monitoring",
    badgeCls: "bg-[#FEE2E2] text-[#991B1B] border-[#FECACA]",
    dotCls: "bg-[#DC2626]",
  },
  crop_growth: {
    label: "Crop Growth",
    badgeCls: "bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]",
    dotCls: "bg-[#059669]",
  },
  harvesting: {
    label: "Harvesting",
    badgeCls: "bg-[#FFEDD5] text-[#9A3412] border-[#FED7AA]",
    dotCls: "bg-[#EA580C]",
  },
  post_harvest: {
    label: "Post-Harvest",
    badgeCls: "bg-[#F3F4F6] text-[#374151] border-[#E5E7EB]",
    dotCls: "bg-[#4B5563]",
  },
};

function getLangCode(lang?: PreferredLanguage): "en" | "kn" | "hi" | "ta" | "as" {
  switch (lang) {
    case "Kannada":
      return "kn";
    case "Hindi":
      return "hi";
    case "Tamil":
      return "ta";
    case "Assamese":
      return "as";
    default:
      return "en";
  }
}

export function CropCalendarPage() {
  const { user } = useAuth();
  const { language, overrides, t: tr } = useLanguage();
  const t = useMemo(() => getTranslations(language, overrides), [language, overrides]);
  const langCode = useMemo(() => getLangCode(language), [language]);
  const todayIso = useMemo(() => getTodayIsoDate(), []);

  // Location & seasonal context auto-loaded from saved farmer profile
  const [selectedState, setSelectedState] = useState(
    user?.state && INDIAN_STATES.includes(user.state) ? user.state : "Karnataka"
  );
  const [selectedDistrict, setSelectedDistrict] = useState(
    user?.district || getDistrictsForState("Karnataka")[0]?.name || "Mandya"
  );

  // Firestore synced datasets & farmer state
  const [catalog, setCatalog] = useState<CropCatalogItem[]>([]);
  const [stateMappings, setStateMappings] = useState<StateCropMapping[]>([]);
  const [districtMappings, setDistrictMappings] = useState<DistrictCropMapping[]>([]);
  const [templates, setTemplates] = useState<CropCalendarTemplate[]>([]);
  const [farmerCrops, setFarmerCrops] = useState<FarmerCropRecord[]>([]);
  const [activities, setActivities] = useState<CropActivityRecord[]>([]);
  const [reminders, setReminders] = useState<FarmerReminderRecord[]>([]);
  const [weatherRecords, setWeatherRecords] = useState<WeatherRecord[]>([]);
  const [liveWeather, setLiveWeather] = useState<WeatherRecord | null>(null);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);

  // UI View & Filtering State
  const [viewMode, setViewMode] = useState<CalendarViewMode>("monthly");
  const [categoryFilter, setCategoryFilter] = useState<CalendarActivityCategory | "all">("all");
  const [selectedCropFilter, setSelectedCropFilter] = useState<string>("all");
  const [monthCursor, setMonthCursor] = useState(() => todayIso.slice(0, 7)); // YYYY-MM
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [showScheduleForm, setShowScheduleForm] = useState(false);
  const [showRemindersDrawer, setShowRemindersDrawer] = useState(false);
  const [editingActivityId, setEditingActivityId] = useState<string | null>(null);
  const [editDateDraft, setEditDateDraft] = useState("");
  const [dismissedWeatherSuggestions, setDismissedWeatherSuggestions] = useState<string[]>([]);

  // Feedback state
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Automatic crop scheduler form — initialized from user profile / state mapping (never hardcoded to Karnataka)
  const [scheduleForm, setScheduleForm] = useState(() => {
    const initState = user?.state && INDIAN_STATES.includes(user.state) ? user.state : "Karnataka";
    const initDistrict = user?.district || getDistrictsForState(initState)[0]?.name || "Mandya";
    const initStateMap =
      ALL_STATE_CROP_MAPPINGS.find((s) => s.state.toLowerCase() === initState.toLowerCase()) ||
      ALL_STATE_CROP_MAPPINGS[0];
    const initDistMap = DISTRICT_CROP_MAPPINGS.find(
      (d) =>
        d.state.toLowerCase() === initState.toLowerCase() &&
        d.district.toLowerCase() === initDistrict.toLowerCase()
    );
    const defaultCrop =
      user?.mainCrops?.[0] ||
      initDistMap?.suitableCrops[0] ||
      initStateMap?.crops[0] ||
      "Paddy (Rice)";
    return {
      cropName: defaultCrop,
      state: initState,
      district: initDistrict,
      sowingDate: todayIso,
      areaAcres: "1.5",
      soilType: user?.soilType || INDIAN_SOIL_TYPES[1],
      irrigationType: user?.irrigationAvailability || IRRIGATION_AVAILABILITY_OPTIONS[5],
      variety: "",
      notes: "",
    };
  });

  // Custom reminder form
  const [reminderForm, setReminderForm] = useState({
    title: "",
    cropName: "",
    reminderType: "irrigation" as FarmerReminderRecord["reminderType"],
    dueDate: addDaysToIsoDate(todayIso, 2),
    priority: "High" as ActivityPriority,
    message: "",
  });

  // Sync saved Firebase location profile cleanly
  useEffect(() => {
    if (!user?.state || !INDIAN_STATES.includes(user.state)) return;
    setSelectedState(user.state);
    const districts = getDistrictsForState(user.state);
    const distName =
      user.district && districts.some((d) => d.name === user.district)
        ? user.district
        : districts[0]?.name || "";
    setSelectedDistrict(distName);
    const stMap = ALL_STATE_CROP_MAPPINGS.find(
      (s) => s.state.toLowerCase() === user.state?.toLowerCase()
    );
    const distMap = DISTRICT_CROP_MAPPINGS.find(
      (d) =>
        d.state.toLowerCase() === user.state?.toLowerCase() &&
        d.district.toLowerCase() === distName.toLowerCase()
    );
    setScheduleForm((prev) => ({
      ...prev,
      state: user.state || prev.state,
      district: distName || prev.district,
      soilType: user.soilType || prev.soilType,
      irrigationType: user.irrigationAvailability || prev.irrigationType,
      cropName:
        user.mainCrops?.[0] ||
        distMap?.suitableCrops[0] ||
        stMap?.crops[0] ||
        prev.cropName,
    }));
  }, [user]);

  // Subscribe to shared agronomy & calendar collections
  useEffect(() => {
    const unsubs = [
      subscribeCropCatalog(setCatalog),
      subscribeStateCropMappings(setStateMappings),
      subscribeDistrictCropMappings(setDistrictMappings),
      subscribeCropCalendarTemplates(setTemplates),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  // Subscribe to private farmer calendar records + IndexedDB offline hydration
  useEffect(() => {
    void readOfflineCachedRecords<CropActivityRecord>("cropCalendar").then((cached) => {
      if (cached.length > 0 && !navigator.onLine) {
        setActivities((prev) => (prev.length === 0 ? cached : prev));
      }
    });
  }, []);

  useEffect(() => {
    if (!user) {
      setFarmerCrops(DEMO_FARMER_CROPS);
      setActivities([]);
      setReminders(DEMO_FARMER_REMINDERS);
      setWeatherRecords([]);
      return;
    }
    if (!user.emailVerified) {
      setFarmerCrops([]);
      setActivities([]);
      setReminders([]);
      setWeatherRecords([]);
      return;
    }
    const unsubs = [
      subscribeFarmerCrops(user.id, setFarmerCrops, (e) => setError(e.message)),
      subscribeFarmerCropActivities(
        user.id,
        (rows) => {
          setActivities(rows);
          if (rows.length > 0 && navigator.onLine) {
            void cacheOfflineRecords("cropCalendar", rows.slice(0, 200));
          }
        },
        (e) => setError(e.message)
      ),
      subscribeFarmerReminders(user.id, setReminders, (e) => setError(e.message)),
      subscribeFarmerWeatherRecords(user.id, setWeatherRecords),
    ];
    return () => unsubs.forEach((u) => u());
  }, [user]);

  // Live Open-Meteo fetch + fallback to cached weather record
  const refreshWeather = async () => {
    setWeatherLoading(true);
    setWeatherError(null);
    try {
      const rec = await fetchAndCacheDistrictWeather({
        ownerUid: user?.emailVerified ? user.id : undefined,
        state: selectedState,
        district: selectedDistrict,
      });
      setLiveWeather(rec);
    } catch (err) {
      const cached = weatherRecords.find(
        (w) =>
          w.state.toLowerCase() === selectedState.toLowerCase() &&
          w.district.toLowerCase() === selectedDistrict.toLowerCase()
      );
      if (cached) {
        setLiveWeather(cached);
      }
      setWeatherError(
        err instanceof Error
          ? `Live Open-Meteo check unavailable (${err.message}). Showing last saved local snapshot if present.`
          : "Live weather check temporarily unavailable."
      );
    } finally {
      setWeatherLoading(false);
    }
  };

  useEffect(() => {
    void refreshWeather();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedState, selectedDistrict, user?.id]);

  const allCropsList = useMemo(() => {
    if (catalog.length > 0) return catalog;
    const now = new Date().toISOString();
    return [...CURATED_CROP_CATALOG, ...ADDITIONAL_CALENDAR_CROPS].map((c) => ({
      ...c,
      updatedAt: now,
    }));
  }, [catalog]);

  const geo = useMemo(
    () => findDistrictGeo(selectedState, selectedDistrict),
    [selectedState, selectedDistrict]
  );
  const districtsForSelectedState = useMemo(
    () => getDistrictsForState(selectedState),
    [selectedState]
  );

  const activeStateMapping = useMemo(() => {
    const pool = stateMappings.length > 0 ? stateMappings : ALL_STATE_CROP_MAPPINGS;
    return pool.find((s) => s.state.toLowerCase() === selectedState.toLowerCase()) || pool[0];
  }, [stateMappings, selectedState]);

  const activeDistrictMappingsForState = useMemo(() => {
    const pool = districtMappings.length > 0 ? districtMappings : DISTRICT_CROP_MAPPINGS;
    return pool.filter((d) => d.state.toLowerCase() === selectedState.toLowerCase());
  }, [districtMappings, selectedState]);

  const activeDistrictMapping = useMemo(() => {
    return (
      activeDistrictMappingsForState.find(
        (d) => d.district.toLowerCase() === selectedDistrict.toLowerCase()
      ) || null
    );
  }, [activeDistrictMappingsForState, selectedDistrict]);

  const regionalCropPool = useMemo(() => {
    const rawNames = activeDistrictMapping?.suitableCrops?.length
      ? activeDistrictMapping.suitableCrops
      : activeStateMapping?.crops || [];
    const matched = allCropsList.filter((c) =>
      rawNames.some((n) => isSameCropName(n, c.cropName))
    );
    return matched.length > 0 ? matched : allCropsList;
  }, [activeDistrictMapping, activeStateMapping, allCropsList]);

  // Whenever state or district changes, reset preview & scheduler crop if it does not fit the active region
  useEffect(() => {
    const regionalNames = activeDistrictMapping?.suitableCrops?.length
      ? activeDistrictMapping.suitableCrops
      : activeStateMapping?.crops || [];
    if (regionalNames.length === 0) return;

    const currentMatchesRegion = regionalNames.some((n) =>
      isSameCropName(n, scheduleForm.cropName)
    );
    if (!currentMatchesRegion) {
      setScheduleForm((prev) => ({
        ...prev,
        state: selectedState,
        district: selectedDistrict,
        cropName: regionalNames[0],
      }));
    }
    if (
      selectedCropFilter !== "all" &&
      !regionalNames.some((n) => isSameCropName(n, selectedCropFilter))
    ) {
      setSelectedCropFilter("all");
    }
  }, [
    selectedState,
    selectedDistrict,
    activeStateMapping,
    activeDistrictMapping,
    scheduleForm.cropName,
    selectedCropFilter,
  ]);

  // If user isn't signed in or has zero enrolled crops yet, synthesize preview activities for their selected state/crop so calendar views are genuinely interactive
  const guestPreviewActivities = useMemo(() => {
    if (user && activities.length > 0) return [];
    const defaultRegionalCrop =
      activeDistrictMapping?.suitableCrops[0] ||
      activeStateMapping?.crops[0] ||
      "Paddy (Rice)";
    const cropChoice =
      selectedCropFilter !== "all"
        ? selectedCropFilter
        : scheduleForm.cropName || defaultRegionalCrop;
    const preview = buildScheduleForCrop({
      ownerUid: user?.id || "preview",
      farmerCropId: "preview-crop",
      cropName: cropChoice,
      state: selectedState,
      district: selectedDistrict,
      plantingDate: scheduleForm.sowingDate || todayIso,
      soilType: scheduleForm.soilType,
      irrigationType: scheduleForm.irrigationType,
      templates,
      catalog: allCropsList,
    });
    return preview.activities;
  }, [
    user,
    activities.length,
    selectedCropFilter,
    scheduleForm.cropName,
    scheduleForm.sowingDate,
    scheduleForm.soilType,
    scheduleForm.irrigationType,
    selectedState,
    selectedDistrict,
    activeDistrictMapping,
    activeStateMapping,
    todayIso,
    templates,
    allCropsList,
  ]);

  const displayedActivities = useMemo(() => {
    const base = activities.length > 0 ? activities : guestPreviewActivities;
    return base.filter((act) => {
      const catOk = categoryFilter === "all" || act.category === categoryFilter;
      const cropOk =
        selectedCropFilter === "all" || isSameCropName(act.cropName, selectedCropFilter);
      return catOk && cropOk;
    });
  }, [activities, guestPreviewActivities, categoryFilter, selectedCropFilter]);

  const isPreviewMode = activities.length === 0;

  const weatherConflicts = useMemo(() => {
    const raw = evaluateWeatherImpactOnActivities(activities, liveWeather);
    return raw.filter((item) => !dismissedWeatherSuggestions.includes(item.activity.id));
  }, [activities, liveWeather, dismissedWeatherSuggestions]);

  const pendingRemindersCount = useMemo(
    () => reminders.filter((r) => r.status === "pending" || r.status === "snoozed").length,
    [reminders]
  );

  // Active farmer crops that don't yet have scheduled activities
  const unscheduledActiveCrops = useMemo(() => {
    return farmerCrops.filter(
      (c) => c.status === "active" && !activities.some((a) => a.farmerCropId === c.id)
    );
  }, [farmerCrops, activities]);

  // Month grid cells (Sunday-Saturday layout)
  const monthGrid = useMemo(() => {
    const [yrStr, moStr] = monthCursor.split("-");
    const year = Number(yrStr) || new Date().getFullYear();
    const monthIdx = (Number(moStr) || 1) - 1;
    const firstDay = new Date(Date.UTC(year, monthIdx, 1));
    const startWeekday = firstDay.getUTCDay();
    const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();

    const cells: Array<{ iso: string | null; dayNum: number | null; tasks: CropActivityRecord[] }> = [];
    for (let i = 0; i < startWeekday; i++) {
      cells.push({ iso: null, dayNum: null, tasks: [] });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${year}-${String(monthIdx + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const tasks = displayedActivities.filter(
        (a) => iso >= a.scheduledDate && iso <= (a.scheduledEndDate || a.scheduledDate)
      );
      cells.push({ iso, dayNum: d, tasks });
    }
    return {
      monthLabel: firstDay.toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }),
      cells,
    };
  }, [monthCursor, displayedActivities]);

  const weeklyDays = useMemo(() => {
    return Array.from({ length: 7 }, (_, idx) => {
      const iso = addDaysToIsoDate(selectedDate, idx);
      const tasks = displayedActivities.filter(
        (a) => iso >= a.scheduledDate && iso <= (a.scheduledEndDate || a.scheduledDate)
      );
      return { iso, tasks };
    });
  }, [selectedDate, displayedActivities]);

  const shiftMonth = (delta: number) => {
    const [y, m] = monthCursor.split("-").map(Number);
    const dt = new Date(Date.UTC(y, (m - 1) + delta, 1));
    setMonthCursor(`${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`);
  };

  const handleScheduleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      const now = new Date().toISOString();
      const simCropId = `demo-cal-crop-${Date.now()}`;
      const built = buildScheduleForCrop({
        ownerUid: "public-demo",
        farmerCropId: simCropId,
        cropName: scheduleForm.cropName,
        state: scheduleForm.state,
        district: scheduleForm.district,
        plantingDate: scheduleForm.sowingDate || todayIso,
        soilType: scheduleForm.soilType,
        irrigationType: scheduleForm.irrigationType,
        templates,
        catalog: allCropsList,
      });
      setFarmerCrops((prev) => [
        {
          id: simCropId,
          ownerUid: "public-demo",
          farmId: "demo-farm-1",
          cropName: scheduleForm.cropName,
          variety: scheduleForm.variety,
          areaAcres: Number(scheduleForm.areaAcres) || 1,
          plantingDate: scheduleForm.sowingDate || todayIso,
          growthStage: "Sowing / Planting",
          expectedHarvestDate: built.expectedHarvestDate,
          status: "active",
          soilType: scheduleForm.soilType,
          irrigationType: scheduleForm.irrigationType,
          notes: scheduleForm.notes || "Simulated locally in Public Demo Mode.",
          createdAt: now,
          updatedAt: now,
        },
        ...prev,
      ]);
      const builtReminders = generateRemindersFromActivities(built.activities);
      setActivities((prev) => [...built.activities, ...prev]);
      setReminders((prev) => [...builtReminders, ...prev]);
      setMonthCursor(scheduleForm.sowingDate.slice(0, 7));
      setSelectedDate(scheduleForm.sowingDate);
      setShowScheduleForm(false);
      setNotice(
        `Simulated scheduling ${built.activities.length} activities & ${builtReminders.length} reminders for ${scheduleForm.cropName} locally in Demo Mode (live database unchanged).`
      );
      return;
    }
    if (!user.emailVerified) {
      setError("Please sign in with a verified farmer account to save crop schedules to Firebase.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await enrollCropWithScheduleInFirebase({
        cropName: scheduleForm.cropName,
        variety: scheduleForm.variety,
        state: scheduleForm.state,
        district: scheduleForm.district,
        areaAcres: Number(scheduleForm.areaAcres) || 1,
        plantingDate: scheduleForm.sowingDate,
        soilType: scheduleForm.soilType,
        irrigationType: scheduleForm.irrigationType,
        notes: scheduleForm.notes,
        templates,
      });
      setMonthCursor(scheduleForm.sowingDate.slice(0, 7));
      setSelectedDate(scheduleForm.sowingDate);
      setShowScheduleForm(false);
      setNotice(
        `Scheduled ${res.activitiesCount} tailored farming activities and ${res.remindersCount} smart reminders for ${scheduleForm.cropName} (Expected harvest: ${res.expectedHarvestDate}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate crop calendar schedule.");
    } finally {
      setBusy(false);
    }
  };

  const handleSyncMissingSchedules = async () => {
    if (!user?.emailVerified || unscheduledActiveCrops.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      let totalActs = 0;
      for (const crop of unscheduledActiveCrops) {
        const res = await generateScheduleForExistingCropInFirebase(
          crop,
          selectedState,
          selectedDistrict,
          templates
        );
        totalActs += res.activitiesCount;
      }
      setNotice(`Synced ${totalActs} calendar activities for your active My Farm crops.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to sync active crop schedules.");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmWeatherReschedule = async (
    activity: CropActivityRecord,
    newStart: string,
    newEnd: string
  ) => {
    setBusy(true);
    setError(null);
    try {
      const linkedReminder = reminders.find((r) => r.activityId === activity.id);
      await rescheduleCropActivitiesInFirebase([
        {
          activityId: activity.id,
          newScheduledDate: newStart,
          newScheduledEndDate: newEnd,
          relatedReminderId: linkedReminder?.id,
        },
      ]);
      setNotice(`Rescheduled "${activity.activityName}" to ${newStart} based on your confirmation.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reschedule activity.");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateReminder = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      const now = new Date().toISOString();
      setReminders((prev) => [
        {
          id: `demo-rem-${Date.now()}`,
          ownerUid: "public-demo",
          farmerCropId: "demo-crop-paddy-1",
          activityId: "",
          cropName: reminderForm.cropName || "Paddy (Rice)",
          reminderType: reminderForm.reminderType,
          title: reminderForm.title,
          message: reminderForm.message || "Simulated locally in Public Demo Mode.",
          dueDate: reminderForm.dueDate,
          priority: reminderForm.priority,
          status: "pending",
          snoozedUntil: "",
          createdAt: now,
          updatedAt: now,
        },
        ...prev,
      ]);
      setReminderForm({
        title: "",
        cropName: "",
        reminderType: "irrigation",
        dueDate: addDaysToIsoDate(todayIso, 2),
        priority: "High",
        message: "",
      });
      setNotice("Simulated adding smart reminder locally in Demo Mode (live database unchanged).");
      return;
    }
    if (!user.emailVerified) return;
    setBusy(true);
    setError(null);
    try {
      await createCustomFarmerReminderInFirebase(reminderForm);
      setReminderForm({
        title: "",
        cropName: "",
        reminderType: "irrigation",
        dueDate: addDaysToIsoDate(todayIso, 2),
        priority: "High",
        message: "",
      });
      setNotice("Smart farm reminder added.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save reminder.");
    } finally {
      setBusy(false);
    }
  };

  const getCropLocalLabel = (cropName: string) => {
    const match = allCropsList.find((c) => isSameCropName(c.cropName, cropName));
    const local = match?.localNames?.[langCode];
    return local && local !== cropName ? `${cropName} (${local})` : cropName;
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      {/* Header & Top Action Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 mb-6">
        <PageHeader
          title={t.smartCropCalendar}
          subtitle={tr("calendar.subtitle")}
        />
        <div className="flex flex-wrap items-center gap-2.5 self-start lg:self-center">
          <button
            type="button"
            onClick={() => setShowRemindersDrawer((prev) => !prev)}
            className="relative inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#CBD8CB] bg-white hover:bg-[#EFF7F0] text-[#14532D] text-xs sm:text-sm font-semibold min-h-[44px]"
          >
            <Bell className="w-4 h-4 text-[#16A34A]" />
            <span>{t.smartReminders}</span>
            {pendingRemindersCount > 0 && (
              <span className="px-2 py-0.5 rounded-md bg-[#14532D] text-white text-[11px] font-mono">
                {pendingRemindersCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowScheduleForm((prev) => !prev)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-xs sm:text-sm font-semibold min-h-[44px]"
          >
            {showScheduleForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            <span>{showScheduleForm ? "Close Scheduler" : "Add Crop & Auto-Schedule"}</span>
          </button>
        </div>
      </div>

      {/* Personalized Location & Live Weather Strip */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 mb-6">
        <div className="lg:col-span-7 rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[#14532D]">
              <MapPin className="w-4 h-4 text-[#16A34A]" />
              <h2 className="font-display text-base font-bold">
                Personalized Farm Location & Context
              </h2>
            </div>
            {user ? (
              <Link
                to="/my-farm"
                className="text-xs font-semibold text-[#166534] hover:underline"
              >
                Update Saved Profile Location →
              </Link>
            ) : (
              <Link
                to="/farmer-auth"
                className="text-xs font-semibold text-[#166534] hover:underline"
              >
                Sign In to Save Your Schedule →
              </Link>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#5E7263] mb-1">
                {tr("common.state")}
              </label>
              <select
                aria-label="Select State or UT"
                value={selectedState}
                onChange={(e) => {
                  const nextState = e.target.value;
                  setSelectedState(nextState);
                  const first = getDistrictsForState(nextState)[0]?.name || "";
                  setSelectedDistrict(first);
                  setSelectedCropFilter("all");
                  const stMap = ALL_STATE_CROP_MAPPINGS.find(
                    (s) => s.state.toLowerCase() === nextState.toLowerCase()
                  );
                  setScheduleForm((prev) => ({
                    ...prev,
                    state: nextState,
                    district: first,
                    cropName: stMap?.crops[0] || prev.cropName,
                  }));
                }}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs font-medium bg-white min-h-[40px]"
              >
                {INDIAN_STATES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#5E7263] mb-1">
                {tr("common.district")}
              </label>
              <select
                aria-label="Select District"
                value={selectedDistrict}
                onChange={(e) => {
                  const nextDist = e.target.value;
                  setSelectedDistrict(nextDist);
                  setSelectedCropFilter("all");
                  const distMap = DISTRICT_CROP_MAPPINGS.find(
                    (d) =>
                      d.state.toLowerCase() === selectedState.toLowerCase() &&
                      d.district.toLowerCase() === nextDist.toLowerCase()
                  );
                  setScheduleForm((prev) => ({
                    ...prev,
                    district: nextDist,
                    cropName: distMap?.suitableCrops[0] || prev.cropName,
                  }));
                }}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs font-medium bg-white min-h-[40px]"
              >
                {districtsForSelectedState.map((d) => (
                  <option key={d.name} value={d.name}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#5E7263] mb-1">
                Filter Crop ({selectedState})
              </label>
              <select
                aria-label="Filter Calendar Crop"
                value={selectedCropFilter}
                onChange={(e) => setSelectedCropFilter(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs font-medium bg-white min-h-[40px]"
              >
                <option value="all">
                  {farmerCrops.length > 0
                    ? `All My Scheduled Crops (${farmerCrops.length})`
                    : `All ${selectedState} Crops (${regionalCropPool.length})`}
                </option>
                {regionalCropPool.map((c) => (
                  <option key={c.id} value={c.cropName}>
                    {c.cropName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="rounded-xl bg-[#F4F9F4] border border-[#E2EFE2] px-3.5 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#334438]">
            <span className="inline-flex items-center gap-1 font-semibold text-[#14532D]">
              <Compass className="w-3.5 h-3.5 text-[#16A34A]" />
              {geo.agroClimaticZone}
            </span>
            <span>Soils: {user?.soilType || geo.dominantSoils.join(", ")}</span>
            <span>Season: {inferCurrentAgriSeason()}</span>
            {user?.village && <span>Village: {user.village}</span>}
          </div>
        </div>

        {/* Weather-Integrated Calendar Card */}
        <div className="lg:col-span-5 rounded-2xl border border-[#DCE8DC] bg-white p-5 flex flex-col justify-between space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold text-[#0F1F14] flex items-center gap-1.5">
                <CloudSun className="w-4 h-4 text-[#16A34A]" />
                <span>Live Weather Calendar Sync ({geo.name})</span>
              </h2>
              <p className="text-[11px] text-[#5E7263]">
                Source: {liveWeather?.sourceName || "Open-Meteo Meteorological API"}
                {liveWeather?.fetchedAt &&
                  ` · Updated ${new Date(liveWeather.fetchedAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void refreshWeather()}
              disabled={weatherLoading}
              aria-label="Refresh Open-Meteo Forecast"
              className="p-2 rounded-xl border border-[#CBD8CB] hover:bg-[#F7FAF7] text-[#14532D]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${weatherLoading ? "animate-spin" : ""}`} />
            </button>
          </div>

          {liveWeather ? (
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-[#F4F9F4] p-2">
                  <p className="text-[10px] text-[#5E7263]">Temp / RH</p>
                  <p className="text-xs font-bold font-mono text-[#14532D]">
                    {liveWeather.temperatureC}°C / {liveWeather.humidityPct}%
                  </p>
                </div>
                <div className="rounded-xl bg-[#F4F9F4] p-2">
                  <p className="text-[10px] text-[#5E7263] inline-flex items-center gap-0.5">
                    <CloudRain className="w-3 h-3" /> 7-Day Rain
                  </p>
                  <p className="text-xs font-bold font-mono text-[#14532D]">
                    {liveWeather.rain7DayMm} mm
                  </p>
                </div>
                <div className="rounded-xl bg-[#F4F9F4] p-2">
                  <p className="text-[10px] text-[#5E7263] inline-flex items-center gap-0.5">
                    <Wind className="w-3 h-3" /> Wind
                  </p>
                  <p className="text-xs font-bold font-mono text-[#14532D]">
                    {liveWeather.windKmh} km/h
                  </p>
                </div>
              </div>
              <p
                className={`text-xs rounded-xl px-3 py-2 border ${
                  liveWeather.advisoryAlertType === "normal"
                    ? "bg-[#FAFDFA] border-[#DCE8DC] text-[#334438]"
                    : "bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]"
                }`}
              >
                {liveWeather.advisoryMessage}
              </p>
            </div>
          ) : (
            <p className="text-xs text-[#5E7263]">
              {weatherError || `Fetching live Open-Meteo conditions for ${geo.name}...`}
            </p>
          )}
        </div>
      </section>

      {error && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-sm text-[#991B1B]">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 text-sm text-[#166534]">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Unscheduled Active Farm Crops Banner */}
      {user?.emailVerified && unscheduledActiveCrops.length > 0 && (
        <div className="mb-5 rounded-2xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs sm:text-sm text-[#14532D]">
            <strong>{unscheduledActiveCrops.length} active crop(s)</strong> from My Farm (
            {unscheduledActiveCrops.map((c) => c.cropName).join(", ")}) do not have Smart Calendar timelines yet.
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSyncMissingSchedules()}
            className="px-4 py-2 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-xs font-semibold min-h-[38px]"
          >
            Generate Schedules for My Farm Crops
          </button>
        </div>
      )}

      {/* Weather Conflict Confirmation Banner */}
      {weatherConflicts.length > 0 && (
        <section className="mb-6 rounded-2xl border border-[#FCD34D] bg-[#FFFBEB] p-5 space-y-3">
          <div className="flex items-center gap-2 text-[#92400E]">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <h2 className="font-display text-base font-bold">
              Weather Advisory: Explicit Confirmation Required to Reschedule ({weatherConflicts.length})
            </h2>
          </div>
          <div className="space-y-2.5">
            {weatherConflicts.map((item) => (
              <div
                key={item.activity.id}
                className="rounded-xl bg-white border border-[#FDE68A] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-0.5 text-xs">
                  <p className="font-bold text-[#0F1F14]">
                    {item.riskLabel}: {item.activity.cropName} — {item.activity.activityName}
                  </p>
                  <p className="text-[#4B5E50]">{item.reason}</p>
                  <p className="font-mono text-[#92400E]">
                    Current: {item.currentScheduledDate} → Proposed: {item.proposedScheduledDate}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void handleConfirmWeatherReschedule(
                        item.activity,
                        item.proposedScheduledDate,
                        item.proposedEndDate
                      )
                    }
                    className="px-3.5 py-2 rounded-lg bg-[#14532D] text-white text-xs font-semibold"
                  >
                    Confirm Reschedule
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDismissedWeatherSuggestions((prev) => [...prev, item.activity.id])
                    }
                    className="px-3 py-2 rounded-lg border border-[#CBD8CB] text-xs font-semibold text-[#4B5E50]"
                  >
                    Keep Current Date
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Automatic Crop Activity Scheduling Form */}
      {showScheduleForm && (
        <form
          onSubmit={handleScheduleSubmit}
          className="mb-6 rounded-2xl border border-[#16A34A]/40 bg-white p-6 space-y-4"
        >
          <div>
            <h2 className="font-display text-lg font-bold text-[#14532D]">
              Automatic Crop Activity Schedule Generator
            </h2>
            <p className="text-xs text-[#4B5E50] mt-0.5">
              Enrolls your crop in My Farm and generates crop- and district-specific milestone activities & reminders automatically.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1">Crop Name *</label>
              <select
                value={scheduleForm.cropName}
                onChange={(e) => setScheduleForm({ ...scheduleForm, cropName: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
              >
                {allCropsList.map((c) => (
                  <option key={c.id} value={c.cropName}>
                    {c.cropName} ({c.growingDurationDays}d)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">State *</label>
              <select
                value={scheduleForm.state}
                onChange={(e) => {
                  const st = e.target.value;
                  const d = getDistrictsForState(st)[0]?.name || "";
                  setScheduleForm({ ...scheduleForm, state: st, district: d });
                }}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
              >
                {INDIAN_STATES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">District *</label>
              <select
                value={scheduleForm.district}
                onChange={(e) => setScheduleForm({ ...scheduleForm, district: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
              >
                {getDistrictsForState(scheduleForm.state).map((d) => (
                  <option key={d.name} value={d.name}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Sowing / Planting Date *</label>
              <input
                type="date"
                required
                value={scheduleForm.sowingDate}
                onChange={(e) => setScheduleForm({ ...scheduleForm, sowingDate: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Field Area (Acres) *</label>
              <input
                type="number"
                step="0.1"
                min="0.05"
                required
                value={scheduleForm.areaAcres}
                onChange={(e) => setScheduleForm({ ...scheduleForm, areaAcres: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Soil Type *</label>
              <select
                value={scheduleForm.soilType}
                onChange={(e) => setScheduleForm({ ...scheduleForm, soilType: e.target.value })}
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
              <label className="block text-xs font-semibold mb-1">Irrigation Method *</label>
              <select
                value={scheduleForm.irrigationType}
                onChange={(e) => setScheduleForm({ ...scheduleForm, irrigationType: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
              >
                {IRRIGATION_AVAILABILITY_OPTIONS.map((i) => (
                  <option key={i} value={i}>
                    {i}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Variety (Optional)</label>
              <input
                type="text"
                placeholder="e.g., GPU-28 / Ranjit / HD-2967"
                value={scheduleForm.variety}
                onChange={(e) => setScheduleForm({ ...scheduleForm, variety: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Field Notes (Optional)</label>
              <input
                type="text"
                placeholder="Plot boundary or organic input notes"
                value={scheduleForm.notes}
                onChange={(e) => setScheduleForm({ ...scheduleForm, notes: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="px-5 py-2.5 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-sm font-semibold min-h-[44px]"
          >
            {busy ? "Generating Calendar & Reminders..." : "Save Crop & Generate Calendar"}
          </button>
        </form>
      )}

      {/* Smart Farm Reminders Drawer */}
      {showRemindersDrawer && (
        <section className="mb-6 rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold text-[#0F1F14] flex items-center gap-2">
                <Bell className="w-5 h-5 text-[#16A34A]" />
                <span>{t.smartReminders} & Alert History</span>
              </h2>
              <p className="text-xs text-[#4B5E50] mt-0.5">
                In-app farm reminders synced via Firestore for irrigation, fertilization, pest monitoring, weeding, harvesting, and scheme deadlines.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowRemindersDrawer(false)}
              className="text-xs font-semibold text-[#5E7263] hover:text-[#0F1F14]"
            >
              Close Panel
            </button>
          </div>

          {user?.emailVerified && (
            <form
              onSubmit={handleCreateReminder}
              className="rounded-xl bg-[#F7FAF7] border border-[#DCE8DC] p-4 grid grid-cols-1 sm:grid-cols-5 gap-3"
            >
              <input
                type="text"
                required
                placeholder="Reminder Title *"
                value={reminderForm.title}
                onChange={(e) => setReminderForm({ ...reminderForm, title: e.target.value })}
                className="sm:col-span-2 px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[40px]"
              />
              <select
                value={reminderForm.reminderType}
                onChange={(e) =>
                  setReminderForm({
                    ...reminderForm,
                    reminderType: e.target.value as FarmerReminderRecord["reminderType"],
                  })
                }
                className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[40px]"
              >
                <option value="irrigation">Irrigation Reminder</option>
                <option value="fertilizer">Fertilizer Reminder</option>
                <option value="crop_inspection">Crop Inspection</option>
                <option value="pest_monitoring">Pest Monitoring</option>
                <option value="weed_management">Weed Control</option>
                <option value="harvesting">Harvesting Reminder</option>
                <option value="scheme_deadline">Scheme Application Deadline</option>
                <option value="weather_alert">Weather Alert</option>
              </select>
              <input
                type="date"
                required
                value={reminderForm.dueDate}
                onChange={(e) => setReminderForm({ ...reminderForm, dueDate: e.target.value })}
                className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs bg-white font-mono min-h-[40px]"
              />
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-[#14532D] text-white text-xs font-semibold min-h-[40px]"
              >
                Add Reminder
              </button>
            </form>
          )}

          {reminders.length === 0 ? (
            <p className="text-xs text-[#4B5E50]">
              {user
                ? "No saved reminders yet. Add a crop above or create a custom reminder to see alerts here."
                : "Sign in to manage personalized farm reminders saved to your account."}
            </p>
          ) : (
            <div className="divide-y divide-[#EEF4EE] max-h-80 overflow-y-auto">
              {reminders.map((rem) => {
                const isOverdue = rem.status === "pending" && rem.dueDate < todayIso;
                return (
                  <div
                    key={rem.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded-md bg-[#EAF5EC] text-[#14532D] text-[10px] font-semibold uppercase">
                          {rem.reminderType.replace("_", " ")}
                        </span>
                        <span className="text-xs font-mono text-[#5E7263]">
                          Due: {rem.dueDate}
                        </span>
                        {isOverdue && (
                          <span className="px-2 py-0.5 rounded-md bg-[#FEE2E2] text-[#991B1B] text-[10px] font-semibold">
                            Overdue
                          </span>
                        )}
                        {rem.status === "completed" && (
                          <span className="px-2 py-0.5 rounded-md bg-[#DCFCE7] text-[#166534] text-[10px] font-semibold">
                            {t.completedLabel}
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-semibold text-[#0F1F14]">{rem.title}</p>
                      {rem.message && <p className="text-xs text-[#4B5E50]">{rem.message}</p>}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {rem.status !== "completed" && (
                        <button
                          type="button"
                          onClick={() =>
                            void updateFarmerReminderInFirebase(rem.id, { status: "completed" })
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-[#14532D] text-white text-[11px] font-semibold"
                        >
                          {t.markCompleted}
                        </button>
                      )}
                      {rem.status === "pending" && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextDue = addDaysToIsoDate(rem.dueDate, 2);
                            void updateFarmerReminderInFirebase(rem.id, {
                              status: "snoozed",
                              dueDate: nextDue,
                              snoozedUntil: nextDue,
                            });
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-[#CBD8CB] text-[11px] font-semibold text-[#14532D]"
                        >
                          {t.snoozeLabel} (+2d)
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void deleteFarmerReminderFromFirebase(rem.id)}
                        className="p-1.5 rounded-lg text-[#991B1B] hover:bg-[#FEF2F2]"
                        aria-label={`Delete reminder ${rem.title}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 6 Calendar View Tabs */}
      <div className="flex flex-wrap gap-2 mb-4" role="tablist" aria-label="Calendar views">
        {[
          { id: "monthly", label: t.monthlyView },
          { id: "weekly", label: t.weeklyView },
          { id: "seasonal", label: t.seasonalView },
          { id: "crop", label: t.cropWiseView },
          { id: "state", label: `${t.stateWiseView} (All 36)` },
          { id: "district", label: t.districtWiseView },
        ].map((tabItem) => (
          <button
            key={tabItem.id}
            type="button"
            role="tab"
            aria-selected={viewMode === tabItem.id}
            onClick={() => setViewMode(tabItem.id as CalendarViewMode)}
            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold min-h-[40px] transition-colors ${
              viewMode === tabItem.id
                ? "bg-[#14532D] text-white"
                : "bg-white border border-[#DCE8DC] text-[#334438] hover:bg-[#F4F9F4]"
            }`}
          >
            {tabItem.label}
          </button>
        ))}
      </div>

      {/* Category Filter Legend */}
      {(viewMode === "monthly" || viewMode === "weekly" || viewMode === "seasonal" || viewMode === "crop") && (
        <div className="flex flex-wrap items-center gap-2 mb-6">
          <button
            type="button"
            onClick={() => setCategoryFilter("all")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
              categoryFilter === "all"
                ? "bg-[#14532D] text-white border-[#14532D]"
                : "bg-white text-[#334438] border-[#DCE8DC]"
            }`}
          >
            {tr("notifications.allCategories")} ({displayedActivities.length})
          </button>
          {(Object.keys(CATEGORY_META) as CalendarActivityCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border ${
                categoryFilter === cat
                  ? "ring-2 ring-[#14532D] " + CATEGORY_META[cat].badgeCls
                  : "bg-white text-[#334438] border-[#DCE8DC]"
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${CATEGORY_META[cat].dotCls}`} />
              <span>{CATEGORY_META[cat].label}</span>
            </button>
          ))}
        </div>
      )}

      {isPreviewMode && (viewMode === "monthly" || viewMode === "weekly" || viewMode === "crop") && (
        <div className="mb-4 rounded-xl border border-[#DCE8DC] bg-[#F7FAF7] px-4 py-2.5 text-xs text-[#4B5E50] flex items-center justify-between gap-2">
          <span>
            Previewing recommended schedule for <strong>{scheduleForm.cropName}</strong> in{" "}
            <strong>{selectedDistrict}, {selectedState}</strong>. Click "Add Crop & Auto-Schedule" to track and check off tasks under your farm account.
          </span>
        </div>
      )}

      {/* VIEW 1: MONTHLY INTERACTIVE CALENDAR */}
      {viewMode === "monthly" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-2xl border border-[#DCE8DC] bg-white p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-lg font-bold text-[#0F1F14]">{monthGrid.monthLabel}</h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  aria-label="Previous Month"
                  className="p-2 rounded-xl border border-[#CBD8CB] hover:bg-[#F7FAF7]"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMonthCursor(todayIso.slice(0, 7));
                    setSelectedDate(todayIso);
                  }}
                  className="px-3 py-1.5 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#14532D]"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  aria-label="Next Month"
                  className="p-2 rounded-xl border border-[#CBD8CB] hover:bg-[#F7FAF7]"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-[#5E7263] mb-1">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                <div key={d} className="py-1">
                  {d}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {monthGrid.cells.map((cell, idx) =>
                cell.iso === null ? (
                  <div key={`empty-${idx}`} className="h-16 sm:h-20 rounded-xl bg-[#FAFDFA]" />
                ) : (
                  <button
                    key={cell.iso}
                    type="button"
                    onClick={() => setSelectedDate(cell.iso!)}
                    className={`h-16 sm:h-20 rounded-xl border p-1.5 text-left flex flex-col justify-between transition-colors ${
                      selectedDate === cell.iso
                        ? "border-[#14532D] bg-[#EAF5EC]"
                        : cell.iso === todayIso
                        ? "border-[#16A34A] bg-[#F7FAF7]"
                        : "border-[#EEF4EE] hover:border-[#CBD8CB] bg-white"
                    }`}
                  >
                    <span className="text-xs font-mono font-semibold text-[#0F1F14]">
                      {cell.dayNum}
                    </span>
                    {cell.tasks.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        {cell.tasks.slice(0, 3).map((task) => (
                          <span
                            key={task.id}
                            title={task.activityName}
                            className={`w-2 h-2 rounded-full ${CATEGORY_META[task.category].dotCls}`}
                          />
                        ))}
                        {cell.tasks.length > 3 && (
                          <span className="text-[9px] font-mono text-[#14532D]">
                            +{cell.tasks.length - 3}
                          </span>
                        )}
                      </div>
                    )}
                  </button>
                )
              )}
            </div>
          </div>

          {/* Selected Day & Upcoming Activities List */}
          <div className="lg:col-span-5 rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-4">
            <h3 className="font-display text-base font-bold text-[#14532D]">
              Activities on <span className="font-mono">{selectedDate}</span>
            </h3>
            <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
              {(displayedActivities.filter(
                (a) =>
                  selectedDate >= a.scheduledDate &&
                  selectedDate <= (a.scheduledEndDate || a.scheduledDate)
              ).length > 0
                ? displayedActivities.filter(
                    (a) =>
                      selectedDate >= a.scheduledDate &&
                      selectedDate <= (a.scheduledEndDate || a.scheduledDate)
                  )
                : displayedActivities.slice(0, 8)
              ).map((act) => (
                <ActivityCard
                  key={act.id}
                  act={act}
                  t={t}
                  localCropTitle={getCropLocalLabel(act.cropName)}
                  readOnly={isPreviewMode}
                  editing={editingActivityId === act.id}
                  editDateDraft={editDateDraft}
                  onStartEdit={() => {
                    setEditingActivityId(act.id);
                    setEditDateDraft(act.scheduledDate);
                  }}
                  onChangeEditDate={setEditDateDraft}
                  onSaveEdit={async () => {
                    await updateCropActivityInFirebase(act.id, {
                      scheduledDate: editDateDraft,
                      scheduledEndDate: editDateDraft,
                    });
                    setEditingActivityId(null);
                    setNotice(`Updated "${act.activityName}" to ${editDateDraft}.`);
                  }}
                  onCancelEdit={() => setEditingActivityId(null)}
                  onToggleComplete={() =>
                    void toggleCropActivityCompletionInFirebase(act, reminders)
                  }
                  onToggleReminder={() =>
                    void updateCropActivityInFirebase(act.id, {
                      reminderEnabled: !act.reminderEnabled,
                    })
                  }
                  onDelete={() => void deleteCropActivityFromFirebase(act.id)}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2: WEEKLY PLANNER */}
      {viewMode === "weekly" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#DCE8DC] bg-white px-5 py-3">
            <p className="text-sm font-semibold text-[#14532D]">
              7-Day Window starting <span className="font-mono">{selectedDate}</span>
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedDate(addDaysToIsoDate(selectedDate, -7))}
                className="px-3 py-1.5 rounded-xl border border-[#CBD8CB] text-xs font-semibold"
              >
                ← Previous Week
              </button>
              <button
                type="button"
                onClick={() => setSelectedDate(todayIso)}
                className="px-3 py-1.5 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#14532D]"
              >
                This Week
              </button>
              <button
                type="button"
                onClick={() => setSelectedDate(addDaysToIsoDate(selectedDate, 7))}
                className="px-3 py-1.5 rounded-xl border border-[#CBD8CB] text-xs font-semibold"
              >
                Next Week →
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {weeklyDays.map((day) => (
              <div key={day.iso} className="rounded-2xl border border-[#DCE8DC] bg-white p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-[#EEF4EE] pb-2">
                  <span className="font-mono text-sm font-bold text-[#0F1F14]">{day.iso}</span>
                  <span className="text-xs text-[#5E7263]">{day.tasks.length} tasks</span>
                </div>
                {day.tasks.length === 0 ? (
                  <p className="text-xs text-[#5E7263] py-2">
                    Routine field check & soil moisture observation.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {day.tasks.map((act) => (
                      <ActivityCard
                        key={act.id}
                        act={act}
                        t={t}
                        localCropTitle={getCropLocalLabel(act.cropName)}
                        readOnly={isPreviewMode}
                        editing={editingActivityId === act.id}
                        editDateDraft={editDateDraft}
                        onStartEdit={() => {
                          setEditingActivityId(act.id);
                          setEditDateDraft(act.scheduledDate);
                        }}
                        onChangeEditDate={setEditDateDraft}
                        onSaveEdit={async () => {
                          await updateCropActivityInFirebase(act.id, {
                            scheduledDate: editDateDraft,
                            scheduledEndDate: editDateDraft,
                          });
                          setEditingActivityId(null);
                        }}
                        onCancelEdit={() => setEditingActivityId(null)}
                        onToggleComplete={() =>
                          void toggleCropActivityCompletionInFirebase(act, reminders)
                        }
                        onToggleReminder={() =>
                          void updateCropActivityInFirebase(act.id, {
                            reminderEnabled: !act.reminderEnabled,
                          })
                        }
                        onDelete={() => void deleteCropActivityFromFirebase(act.id)}
                      />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* VIEW 3: SEASONAL CALENDAR */}
      {viewMode === "seasonal" && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {[
            {
              season: "Kharif",
              months: "June – October (Southwest Monsoon)",
              filterMatch: "Kharif",
              desc: "Monsoon-fed cereals, millets, pulses, cotton, jute, groundnut, and soybean.",
            },
            {
              season: "Rabi",
              months: "November – February (Post-Monsoon / Winter)",
              filterMatch: "Rabi",
              desc: "Wheat, mustard/toria, rabi jowar, potato, onion, winter pulses, and Boro rice.",
            },
            {
              season: "Zaid / Summer & Perennial",
              months: "March – May / Year-Round",
              filterMatch: "Zaid",
              desc: "Irrigated summer groundnut, green gram, banana, sugarcane, coffee, and tea cycles.",
            },
          ].map((block) => {
            const matchingCrops = regionalCropPool.filter(
              (c) =>
                c.suitableSeasons.some(
                  (s) =>
                    s.toLowerCase().includes(block.filterMatch.toLowerCase()) ||
                    (block.filterMatch === "Zaid" && s.toLowerCase() === "perennial")
                ) &&
                (!activeDistrictMapping ||
                  !activeDistrictMapping.excludedOrLimitedCrops.some((ex) =>
                    isSameCropName(ex, c.cropName)
                  ))
            );

            return (
              <div key={block.season} className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-3">
                <div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#EAF5EC] text-[#14532D] text-xs font-semibold">
                    <Sun className="w-3.5 h-3.5 text-[#16A34A]" />
                    {block.season}
                  </span>
                  <p className="text-xs font-mono text-[#5E7263] mt-1.5">{block.months}</p>
                  <p className="text-xs text-[#4B5E50] mt-1">{block.desc}</p>
                </div>

                <div className="space-y-2 pt-2 border-t border-[#EEF4EE]">
                  {matchingCrops.map((crop) => (
                    <div
                      key={crop.id}
                      className="rounded-xl border border-[#EEF4EE] bg-[#FAFDFA] p-3 flex items-center justify-between gap-2"
                    >
                      <div>
                        <p className="text-sm font-bold text-[#0F1F14]">
                          {getCropLocalLabel(crop.cropName)}
                        </p>
                        <p className="text-[11px] text-[#5E7263]">
                          Sowing: {crop.sowingMonths || crop.suitableSeasons.join("/")} ·{" "}
                          {crop.growingDurationDays} days
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setScheduleForm((prev) => ({ ...prev, cropName: crop.cropName }));
                          setShowScheduleForm(true);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-[#14532D] text-white text-[11px] font-semibold shrink-0"
                      >
                        Schedule
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* VIEW 4: CROP-WISE TIMELINE */}
      {viewMode === "crop" && (
        <div className="space-y-6">
          {(farmerCrops.filter((c) => c.status === "active").length > 0
            ? farmerCrops.filter((c) => c.status === "active")
            : [
                {
                  id: "preview-crop",
                  ownerUid: "preview",
                  farmId: "preview",
                  cropName: scheduleForm.cropName,
                  variety: "",
                  areaAcres: Number(scheduleForm.areaAcres) || 1.5,
                  plantingDate: scheduleForm.sowingDate || todayIso,
                  growthStage: "Sowing / Planting",
                  expectedHarvestDate: addDaysToIsoDate(scheduleForm.sowingDate || todayIso, 115),
                  status: "active",
                  soilType: scheduleForm.soilType,
                  irrigationType: scheduleForm.irrigationType,
                  notes: "",
                  createdAt: todayIso,
                  updatedAt: todayIso,
                } satisfies FarmerCropRecord,
              ]
          ).map((crop) => {
            const cropActs = displayedActivities.filter(
              (a) => a.farmerCropId === crop.id || isSameCropName(a.cropName, crop.cropName)
            );
            const progress = computeCropGrowthProgress(crop, cropActs);

            return (
              <section key={crop.id} className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-xl font-bold text-[#14532D]">
                      {getCropLocalLabel(crop.cropName)}
                    </h2>
                    <p className="text-xs text-[#4B5E50]">
                      Planted: <strong className="font-mono">{crop.plantingDate}</strong> · Expected Harvest:{" "}
                      <strong className="font-mono">{crop.expectedHarvestDate || "TBD"}</strong> · Stage:{" "}
                      <strong>{progress.currentEstimatedStage}</strong>
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-semibold text-[#14532D] font-mono">
                      {progress.completedTasks}/{progress.totalTasks} tasks · {progress.percentComplete}%
                    </p>
                    <div className="w-48 h-2.5 rounded-full bg-[#EAF5EC] overflow-hidden mt-1">
                      <div
                        className="h-full bg-[#16A34A] transition-all"
                        style={{ width: `${progress.percentComplete}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {cropActs.map((act) => (
                    <ActivityCard
                      key={act.id}
                      act={act}
                      t={t}
                      localCropTitle={getCropLocalLabel(act.cropName)}
                      readOnly={isPreviewMode}
                      editing={editingActivityId === act.id}
                      editDateDraft={editDateDraft}
                      onStartEdit={() => {
                        setEditingActivityId(act.id);
                        setEditDateDraft(act.scheduledDate);
                      }}
                      onChangeEditDate={setEditDateDraft}
                      onSaveEdit={async () => {
                        await updateCropActivityInFirebase(act.id, {
                          scheduledDate: editDateDraft,
                          scheduledEndDate: editDateDraft,
                        });
                        setEditingActivityId(null);
                      }}
                      onCancelEdit={() => setEditingActivityId(null)}
                      onToggleComplete={() =>
                        void toggleCropActivityCompletionInFirebase(act, reminders)
                      }
                      onToggleReminder={() =>
                        void updateCropActivityInFirebase(act.id, {
                          reminderEnabled: !act.reminderEnabled,
                        })
                      }
                      onDelete={() => void deleteCropActivityFromFirebase(act.id)}
                    />
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* VIEW 5: STATE-WISE CALENDAR (ALL 28 STATES & 8 UTs) */}
      {viewMode === "state" && activeStateMapping && (
        <div className="space-y-5">
          <DynamicStateCropCalendar
            state={selectedState}
            district={selectedDistrict}
            liveRain24hMm={liveWeather?.rain7DayMm ? Number((liveWeather.rain7DayMm / 7).toFixed(1)) : null}
            liveTempC={liveWeather?.temperatureC ?? null}
            onSelectCropForSchedule={(cropName) => {
              setScheduleForm((prev) => ({
                ...prev,
                cropName,
                state: selectedState,
                district: selectedDistrict,
              }));
              setShowScheduleForm(true);
            }}
          />

          {/* Compact Reference Grid across all 28 States & 8 UTs */}
          <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5">
            <h3 className="font-display text-base font-bold text-[#0F1F14] mb-3">
              All 28 States & 8 Union Territories Quick Switcher
            </h3>
            <div className="flex flex-wrap gap-2">
              {(stateMappings.length > 0 ? stateMappings : ALL_STATE_CROP_MAPPINGS).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => {
                    setSelectedState(st.state);
                    const firstDist = getDistrictsForState(st.state)[0]?.name || "";
                    setSelectedDistrict(firstDist);
                    setSelectedCropFilter("all");
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                    selectedState === st.state
                      ? "bg-[#14532D] text-white border-[#14532D]"
                      : "bg-[#F7FAF7] text-[#334438] border-[#DCE8DC] hover:border-[#16A34A]"
                  }`}
                >
                  {st.state}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* VIEW 6: DISTRICT-WISE VARIATION CALENDAR */}
      {viewMode === "district" && (
        <div className="space-y-5">
          <DynamicStateCropCalendar
            state={selectedState}
            district={selectedDistrict}
            liveRain24hMm={liveWeather?.rain7DayMm ? Number((liveWeather.rain7DayMm / 7).toFixed(1)) : null}
            liveTempC={liveWeather?.temperatureC ?? null}
            onSelectCropForSchedule={(cropName) => {
              setScheduleForm((prev) => ({
                ...prev,
                cropName,
                state: selectedState,
                district: selectedDistrict,
              }));
              setShowScheduleForm(true);
            }}
          />

          {/* Verified district profiles across India for quick comparison */}
          <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-[#0F1F14]">
              Verified District-Level Agro-Climatic Profiles
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {(districtMappings.length > 0 ? districtMappings : DISTRICT_CROP_MAPPINGS).map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => {
                    setSelectedState(d.state);
                    setSelectedDistrict(d.district);
                    setSelectedCropFilter("all");
                  }}
                  className={`text-left rounded-xl border p-3.5 transition-colors ${
                    d.district === selectedDistrict && d.state === selectedState
                      ? "border-[#14532D] bg-[#EAF5EC]"
                      : "border-[#DCE8DC] hover:border-[#16A34A]"
                  }`}
                >
                  <p className="text-sm font-bold text-[#0F1F14]">
                    {d.district}, {d.state}
                  </p>
                  <p className="text-[11px] text-[#5E7263]">{d.agroClimaticZone}</p>
                  <p className="text-xs text-[#166534] mt-1 line-clamp-1">
                    Suited: {d.suitableCrops.slice(0, 4).join(", ")}
                  </p>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Always show unified Dynamic State & District Package below Monthly/Weekly/Seasonal/Crop tabs */}
      {viewMode !== "state" && viewMode !== "district" && (
        <div className="mt-8">
          <DynamicStateCropCalendar
            state={selectedState}
            district={selectedDistrict}
            liveRain24hMm={liveWeather?.rain7DayMm ? Number((liveWeather.rain7DayMm / 7).toFixed(1)) : null}
            liveTempC={liveWeather?.temperatureC ?? null}
            onSelectCropForSchedule={(cropName) => {
              setScheduleForm((prev) => ({
                ...prev,
                cropName,
                state: selectedState,
                district: selectedDistrict,
              }));
              setShowScheduleForm(true);
            }}
          />
        </div>
      )}
    </div>
  );
}

interface ActivityCardProps {
  act: CropActivityRecord;
  t: ReturnType<typeof getTranslations>;
  localCropTitle: string;
  readOnly: boolean;
  editing: boolean;
  editDateDraft: string;
  onStartEdit: () => void;
  onChangeEditDate: (val: string) => void;
  onSaveEdit: () => Promise<void>;
  onCancelEdit: () => void;
  onToggleComplete: () => void;
  onToggleReminder: () => void;
  onDelete: () => void;
}

function ActivityCard({
  act,
  t,
  localCropTitle,
  readOnly,
  editing,
  editDateDraft,
  onStartEdit,
  onChangeEditDate,
  onSaveEdit,
  onCancelEdit,
  onToggleComplete,
  onToggleReminder,
  onDelete,
}: ActivityCardProps) {
  const catMeta = CATEGORY_META[act.category] || CATEGORY_META.crop_growth;
  const isCompleted = act.status === "completed";

  return (
    <article
      className={`rounded-xl border p-4 space-y-2.5 transition-colors ${
        isCompleted ? "border-[#BBF7D0] bg-[#F0FDF4]/60" : "border-[#DCE8DC] bg-[#FAFDFA]"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${catMeta.badgeCls}`}>
            {catMeta.label}
          </span>
          <span
            className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
              act.priority === "Critical"
                ? "bg-[#FEE2E2] text-[#991B1B]"
                : act.priority === "High"
                ? "bg-[#FEF3C7] text-[#92400E]"
                : "bg-[#F3F4F6] text-[#374151]"
            }`}
          >
            {act.priority}
          </span>
        </div>

        <span className="text-[11px] font-mono text-[#5E7263] inline-flex items-center gap-1">
          <Calendar className="w-3 h-3 text-[#16A34A]" />
          {act.scheduledDate}
          {act.scheduledEndDate && act.scheduledEndDate !== act.scheduledDate
            ? ` – ${act.scheduledEndDate}`
            : ""}
        </span>
      </div>

      <div>
        <p className="text-[11px] font-semibold text-[#166534] inline-flex items-center gap-1">
          <Leaf className="w-3 h-3" />
          <span>
            {localCropTitle} · {act.growthStage}
          </span>
        </p>
        <h4
          className={`font-display text-sm font-bold mt-0.5 ${
            isCompleted ? "line-through text-[#5E7263]" : "text-[#0F1F14]"
          }`}
        >
          {act.activityName}
        </h4>
      </div>

      <p className="text-xs text-[#4B5E50] leading-relaxed">{act.explanation}</p>
      <p className="text-xs text-[#0F1F14] bg-white rounded-lg border border-[#EEF4EE] p-2.5 leading-relaxed">
        <strong>Action Guide:</strong> {act.instructions}
      </p>

      {editing && !readOnly && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <input
            type="date"
            value={editDateDraft}
            onChange={(e) => onChangeEditDate(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-[#CBD8CB] text-xs font-mono bg-white"
          />
          <button
            type="button"
            onClick={() => void onSaveEdit()}
            className="px-3 py-1.5 rounded-lg bg-[#14532D] text-white text-xs font-semibold"
          >
            Save Date
          </button>
          <button
            type="button"
            onClick={onCancelEdit}
            className="px-2.5 py-1.5 rounded-lg border border-[#CBD8CB] text-xs"
          >
            Cancel
          </button>
        </div>
      )}

      {!readOnly && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EEF4EE]">
          <button
            type="button"
            onClick={onToggleComplete}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
              isCompleted
                ? "bg-[#DCFCE7] text-[#166534]"
                : "bg-[#14532D] hover:bg-[#166534] text-white"
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{isCompleted ? t.completedLabel : t.markCompleted}</span>
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleReminder}
              title={act.reminderEnabled ? "Disable reminder" : "Enable reminder"}
              className="p-1.5 rounded-lg border border-[#CBD8CB] text-[#14532D] hover:bg-white"
            >
              {act.reminderEnabled ? (
                <Bell className="w-3.5 h-3.5 text-[#16A34A]" />
              ) : (
                <BellOff className="w-3.5 h-3.5 text-[#5E7263]" />
              )}
            </button>
            <button
              type="button"
              onClick={onStartEdit}
              title="Reschedule date"
              className="p-1.5 rounded-lg border border-[#CBD8CB] text-[#14532D] hover:bg-white"
            >
              <Clock className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onDelete}
              title="Remove activity"
              className="p-1.5 rounded-lg border border-[#FECACA] text-[#991B1B] hover:bg-[#FEF2F2]"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

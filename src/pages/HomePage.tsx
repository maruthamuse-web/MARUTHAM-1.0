import {
  ArrowRight,
  Bell,
  BookOpen,
  Bot,
  Bug,
  Calculator,
  CalendarDays,
  CheckCheck,
  CheckCircle2,
  Clock,
  CloudSun,
  Compass,
  Droplets,
  Globe2,
  HeartPulse,
  Landmark,
  Layers,
  MapPin,
  ShieldCheck,
  ShoppingBasket,
  Sprout,
  Stethoscope,
  Tractor,
  Trash2,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
  Warehouse,
  Wrench,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { SmartImage } from "../components/SmartImage";
import { LanguageSelector } from "../components/LanguageSelector";
import { PWAInstallButton } from "../components/PWAInstallButton";
import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../context/LanguageContext";
import { CURATED_VERIFIED_SCHEMES, REGIONAL_MANDI_RATES } from "../data/curatedAgriCatalog";
import { findDistrictGeo, inferCurrentAgriSeason } from "../data/indiaLocations";
import { SERVICE_GROUPS, SERVICES_CATALOG, type ServiceDefinition } from "../data/servicesCatalog";
import { getTranslations } from "../data/translations";
import {
  addDaysToIsoDate,
  computeCropGrowthProgress,
  getTodayIsoDate,
} from "../services/calendarScheduleEngine";
import {
  subscribeDistrictCropMappings,
  subscribeFarmerCropActivities,
  subscribeFarmerReminders,
  subscribeStateCropMappings,
  toggleCropActivityCompletionInFirebase,
  updateFarmerReminderInFirebase,
} from "../services/cropCalendarService";
import { subscribeSchemes } from "../services/firestoreService";
import {
  subscribeCropCatalog,
  subscribeCropRecommendations,
  subscribeFarmerCropImages,
  subscribeFarmerCrops,
  subscribeSchemeEligibilityRules,
} from "../services/personalizedFirestoreService";
import {
  formatNotificationDateTime,
  getNotificationCategoryMeta,
} from "../services/notificationCatalog";
import {
  deleteUserNotification,
  markAllNotificationsRead,
  markNotificationRead,
  subscribeFarmerNotifications,
} from "../services/notificationService";
import { evaluateDistrictCropRecommendations } from "../services/recommendationEngine";
import {
  buildEvaluationInputFromProfile,
  evaluateSchemeEligibility,
} from "../services/schemeEligibilityEngine";
import type {
  CropActivityRecord,
  CropCatalogItem,
  CropImageRecord,
  CropRecommendationRule,
  DistrictCropMapping,
  FarmerCropRecord,
  FarmerReminderRecord,
  FarmerScheme,
  NotificationItem,
  PreferredLanguage,
  SchemeEligibilityRule,
  StateCropMapping,
} from "../types/marutham";

interface HomeWeatherSnapshot {
  tempC: number;
  humidity: number;
  windKmh: number;
  rainMm7Day: number;
  rainProbToday: number;
  fetchedAt: string;
}

function renderServiceIcon(iconName: ServiceDefinition["iconName"]) {
  const cls = "w-6 h-6 text-[#14532D]";
  switch (iconName) {
    case "stethoscope":
      return <Stethoscope className={cls} />;
    case "cloud-sun":
      return <CloudSun className={cls} />;
    case "landmark":
      return <Landmark className={cls} />;
    case "shopping-basket":
      return <ShoppingBasket className={cls} />;
    case "calendar-days":
      return <CalendarDays className={cls} />;
    case "layers":
      return <Layers className={cls} />;
    case "calculator":
      return <Calculator className={cls} />;
    case "trending-up":
      return <TrendingUp className={cls} />;
    case "droplets":
      return <Droplets className={cls} />;
    case "tractor":
      return <Tractor className={cls} />;
    case "bot":
      return <Bot className={cls} />;
    case "users":
      return <Users className={cls} />;
    case "book-open":
      return <BookOpen className={cls} />;
    case "bug":
      return <Bug className={cls} />;
    case "user-check":
      return <UserCheck className={cls} />;
    case "wallet":
      return <Wallet className={cls} />;
    case "wrench":
      return <Wrench className={cls} />;
    case "heart-pulse":
      return <HeartPulse className={cls} />;
    case "shield-check":
      return <ShieldCheck className={cls} />;
    case "warehouse":
      return <Warehouse className={cls} />;
    case "compass":
      return <Compass className={cls} />;
  }
}

const SERVICE_I18N_MAP: Record<string, { titleKey: string; descKey: string }> = {
  "ai-crop-doctor": { titleKey: "cropDoctor.title", descKey: "home.service.cropDoctorDesc" },
  "marutham-ai-assistant": { titleKey: "assistant.title", descKey: "home.service.assistantDesc" },
  "soil-health": { titleKey: "soil.title", descKey: "home.service.soilDesc" },
  "pest-weed-library": { titleKey: "pestLibrary.title", descKey: "home.service.pestLibraryDesc" },
  "smart-weather": { titleKey: "weather.title", descKey: "home.service.weatherDesc" },
  "crop-calendar": { titleKey: "calendar.title", descKey: "home.service.calendarDesc" },
  "fertilizer-calculator": { titleKey: "fertilizer.title", descKey: "home.service.fertilizerDesc" },
  "smart-irrigation": { titleKey: "irrigation.title", descKey: "home.service.irrigationDesc" },
  "scheme-discovery": { titleKey: "schemes.title", descKey: "home.service.schemesDesc" },
  "mandi-prices": { titleKey: "mandi.title", descKey: "home.service.mandiDesc" },
  "agri-marketplace": { titleKey: "marketplace.title", descKey: "home.service.marketplaceDesc" },
  "expense-profit": { titleKey: "expense.title", descKey: "home.service.expenseDesc" },
  "my-farm": { titleKey: "myFarm.title", descKey: "myFarm.subtitle" },
  "satellite-farm-map": { titleKey: "skyWatch.title", descKey: "home.service.skyWatchDesc" },
  "crop-library": { titleKey: "cropLibrary.title", descKey: "home.service.cropLibraryDesc" },
  "farmer-community": { titleKey: "community.title", descKey: "home.service.communityDesc" },
  "expert-connect": { titleKey: "expertConnect.title", descKey: "home.service.expertConnectDesc" },
  "machinery-rental": { titleKey: "machinery.title", descKey: "home.service.machineryDesc" },
  "post-harvest": { titleKey: "postHarvest.title", descKey: "home.service.postHarvestDesc" },
  "dairy-livestock": { titleKey: "livestock.title", descKey: "home.service.livestockDesc" },
};

export function HomePage() {
  const { user } = useAuth();
  const { language, overrides, t: tr } = useLanguage();

  // Personalized Firestore streams when signed in
  const [farmerCrops, setFarmerCrops] = useState<FarmerCropRecord[]>([]);
  const [cropImages, setCropImages] = useState<CropImageRecord[]>([]);
  const [cropActivities, setCropActivities] = useState<CropActivityRecord[]>([]);
  const [farmerReminders, setFarmerReminders] = useState<FarmerReminderRecord[]>([]);
  const [catalog, setCatalog] = useState<CropCatalogItem[]>([]);
  const [cropRules, setCropRules] = useState<CropRecommendationRule[]>([]);
  const [stateMappings, setStateMappings] = useState<StateCropMapping[]>([]);
  const [districtMappings, setDistrictMappings] = useState<DistrictCropMapping[]>([]);
  const [firestoreSchemes, setFirestoreSchemes] = useState<FarmerScheme[]>([]);
  const [schemeRules, setSchemeRules] = useState<SchemeEligibilityRule[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [weather, setWeather] = useState<HomeWeatherSnapshot | null>(null);

  const t = useMemo(() => getTranslations(language, overrides), [language, overrides]);
  const geo = useMemo(
    () => findDistrictGeo(user?.state, user?.district),
    [user?.state, user?.district]
  );
  const activeSeason = useMemo(() => inferCurrentAgriSeason(), []);

  useEffect(() => {
    if (!user) return;
    const unsubs = [
      subscribeCropCatalog(setCatalog),
      subscribeCropRecommendations(setCropRules),
      subscribeStateCropMappings(setStateMappings),
      subscribeDistrictCropMappings(setDistrictMappings),
      subscribeSchemes(setFirestoreSchemes, undefined, true),
      subscribeSchemeEligibilityRules(setSchemeRules),
      subscribeFarmerNotifications(
        {
          uid: user.id,
          state: geo.state,
          district: geo.name,
          mainCrops: user.mainCrops || [],
          farmerCategory: user.farmerCategory || "",
        },
        setNotifications
      ),
    ];
    if (user.emailVerified) {
      unsubs.push(
        subscribeFarmerCrops(user.id, setFarmerCrops),
        subscribeFarmerCropImages(user.id, setCropImages),
        subscribeFarmerCropActivities(user.id, setCropActivities),
        subscribeFarmerReminders(user.id, setFarmerReminders)
      );
    }
    return () => unsubs.forEach((u) => u());
  }, [user, geo.state, geo.name]);

  // Live Open-Meteo local weather for farmer's district
  useEffect(() => {
    if (!user) return;
    let active = true;
    const fetchLocal = async () => {
      try {
        const res = await fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${geo.lat}&longitude=${geo.lon}&current=temperature_2m,relative_humidity_2m,wind_speed_10m&daily=precipitation_sum,precipitation_probability_max&timezone=auto`
        );
        if (!res.ok) return;
        const data = await res.json();
        if (!active) return;
        const sums = (data.daily?.precipitation_sum || []).slice(0, 7) as number[];
        setWeather({
          tempC: Number(data.current?.temperature_2m ?? 0),
          humidity: Number(data.current?.relative_humidity_2m ?? 0),
          windKmh: Number(data.current?.wind_speed_10m ?? 0),
          rainMm7Day: sums.reduce((acc, v) => acc + (Number(v) || 0), 0),
          rainProbToday: Number(data.daily?.precipitation_probability_max?.[0] ?? 0),
          fetchedAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        });
      } catch {
        // non-blocking weather fetch
      }
    };
    void fetchLocal();
    return () => {
      active = false;
    };
  }, [user, geo.lat, geo.lon]);

  const topRecommendedCrops = useMemo(() => {
    if (!user) return [];
    return evaluateDistrictCropRecommendations(
      {
        state: geo.state,
        district: geo.name,
        season: activeSeason,
        soilType: user.soilType,
        irrigationAvailability: user.irrigationAvailability,
        liveTempC: weather?.tempC ?? null,
        liveRainMm7Day: weather?.rainMm7Day ?? null,
        liveHumidity: weather?.humidity ?? null,
      },
      catalog,
      cropRules,
      districtMappings,
      stateMappings
    ).slice(0, 4);
  }, [
    user,
    geo.state,
    geo.name,
    activeSeason,
    weather?.tempC,
    weather?.rainMm7Day,
    weather?.humidity,
    catalog,
    cropRules,
    districtMappings,
    stateMappings,
  ]);

  const todayIso = useMemo(() => getTodayIsoDate(), []);

  const calendarOverview = useMemo(() => {
    const activeCrops = farmerCrops.filter((c) => c.status !== "harvested");
    const todaysTasks = cropActivities.filter(
      (a) => a.status === "pending" && a.scheduledDate <= todayIso && a.scheduledEndDate >= todayIso
    );
    const overdueTasks = cropActivities.filter(
      (a) => a.status === "pending" && (a.scheduledEndDate || a.scheduledDate) < todayIso
    );
    const upcomingTasks = cropActivities
      .filter((a) => a.status === "pending" && a.scheduledDate > todayIso)
      .slice(0, 3);
    const upcomingHarvests = [...activeCrops]
      .filter((c) => Boolean(c.expectedHarvestDate))
      .sort((a, b) => a.expectedHarvestDate.localeCompare(b.expectedHarvestDate))
      .slice(0, 3);
    const dueReminders = farmerReminders.filter(
      (r) => r.status === "pending" || (r.status === "snoozed" && r.snoozedUntil <= todayIso)
    );
    return {
      activeCrops,
      todaysTasks,
      overdueTasks,
      upcomingTasks,
      upcomingHarvests,
      dueReminders,
    };
  }, [farmerCrops, cropActivities, farmerReminders, todayIso]);

  const matchedSchemes = useMemo(() => {
    if (!user) return [];
    const now = new Date().toISOString();
    const map = new Map<string, FarmerScheme>();
    CURATED_VERIFIED_SCHEMES.forEach((s) =>
      map.set(s.id, { ...s, createdAt: now, updatedAt: now })
    );
    firestoreSchemes.forEach((s) => map.set(s.id, s));
    const merged = Array.from(map.values()).filter((s) => s.isActive);

    const evalInput = buildEvaluationInputFromProfile(user, farmerCrops);
    return evaluateSchemeEligibility(evalInput, merged, schemeRules)
      .filter((r) => r.status !== "not_eligible")
      .slice(0, 3);
  }, [user, firestoreSchemes, farmerCrops, schemeRules]);

  const localMandiRates = useMemo(() => {
    const stateRates = REGIONAL_MANDI_RATES.filter(
      (r) => r.state.toLowerCase() === geo.state.toLowerCase()
    );
    return (stateRates.length > 0 ? stateRates : REGIONAL_MANDI_RATES).slice(0, 3);
  }, [geo.state]);

  const unreadCount = useMemo(
    () =>
      user
        ? notifications.filter(
            (n) => !n.isRead && !n.readByUids.includes(user.id)
          ).length
        : 0,
    [notifications, user]
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 pb-12">
      {/* PERSONALIZED FARMER DASHBOARD (WHEN SIGNED IN) */}
      {user ? (
        <section className="space-y-6 mb-12" aria-label="Personalized farmer dashboard">
          {/* Welcome + Location + Language Bar */}
          <div className="rounded-3xl border border-[#DCE8DC] bg-white p-6 sm:p-7">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-[#166534]">
                  {t.platformTagline} · {tr(`season.${activeSeason.toLowerCase()}`) || activeSeason}
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0F1F14] mt-1">
                  {t.welcomeBack}, {user.fullName}
                </h1>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-[#4B5E50] mt-2">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#14532D]">
                    <MapPin className="w-4 h-4 text-[#16A34A]" />
                    {user.village ? `${user.village}, ` : ""}
                    {geo.name}, {geo.state}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Compass className="w-4 h-4 text-[#16A34A]" />
                    {t.agroClimaticZone}: <strong className="text-[#0F1F14]">{geo.agroClimaticZone}</strong>
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <LanguageSelector variant="compact" />

                <Link
                  to="/my-farm"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-xs sm:text-sm font-semibold min-h-[42px]"
                >
                  <Tractor className="w-4 h-4" />
                  <span>{t.openMyFarm}</span>
                </Link>

                <Link
                  to="/crop-doctor"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#CBD8CB] hover:bg-[#EFF7F0] text-[#14532D] text-xs sm:text-sm font-semibold min-h-[42px]"
                >
                  <Stethoscope className="w-4 h-4 text-[#16A34A]" />
                  <span>{t.openCropDoctor}</span>
                </Link>

                <PWAInstallButton variant="compact" />
              </div>
            </div>

            {!user.profileCompleted && (
              <div className="mt-4 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-[#92400E]">
                <span>
                  Complete your soil type, irrigation source, and village details to sharpen crop and scheme recommendations.
                </span>
                <Link
                  to="/my-farm"
                  className="font-bold underline text-[#78350F] hover:text-[#14532D]"
                >
                  Complete Farm Profile →
                </Link>
              </div>
            )}
          </div>

          {/* Row 1: Local Weather + My Farm Summary + Matched Schemes */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {/* Local Weather Card */}
            <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-bold text-[#0F1F14] flex items-center gap-2">
                    <CloudSun className="w-5 h-5 text-[#16A34A]" />
                    <span>{t.localWeather}</span>
                  </h2>
                  <span className="text-xs font-medium text-[#5E7263]">{geo.name}</span>
                </div>

                {weather ? (
                  <div className="mt-4 space-y-2.5">
                    <div className="flex items-baseline gap-3">
                      <span className="font-display text-3xl font-bold text-[#14532D] tabular-nums">
                        {weather.tempC}°C
                      </span>
                      <span className="text-xs text-[#4B5E50]">
                        {tr("weather.humidity") || "Humidity"} {weather.humidity}% · {tr("weather.wind") || "Wind"} {weather.windKmh} km/h
                      </span>
                    </div>
                    <p className="text-xs text-[#334438] bg-[#F4F9F4] rounded-xl p-3">
                      7-day rain outlook: <strong>{weather.rainMm7Day.toFixed(1)} mm</strong> (today{" "}
                      {weather.rainProbToday}% chance).{" "}
                      {weather.rainProbToday > 60 || weather.windKmh > 18
                        ? "Hold foliar sprays today."
                        : "Morning field operations and spraying look favorable."}
                    </p>
                    <p className="text-[11px] text-[#5E7263]">
                      Source: Open-Meteo Meteorological API · Updated {weather.fetchedAt}
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-[#5E7263] mt-4">Loading live forecast for {geo.name}...</p>
                )}
              </div>

              <Link
                to="/weather"
                className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#166534] hover:underline"
              >
                <span>{tr("weather.title")}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            {/* My Farm Summary Card */}
            <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 flex flex-col justify-between">
              <div>
                <h2 className="font-display text-lg font-bold text-[#0F1F14] flex items-center gap-2">
                  <Sprout className="w-5 h-5 text-[#16A34A]" />
                  <span>{t.myFarmSummary}</span>
                </h2>
                <div className="grid grid-cols-2 gap-3 mt-4">
                  <div className="rounded-xl bg-[#F4F9F4] p-3">
                    <p className="text-[11px] text-[#5E7263]">{t.totalFarmArea}</p>
                    <p className="font-display text-xl font-bold text-[#14532D] tabular-nums">
                      {user.farmSizeAcres || 0} ac
                    </p>
                  </div>
                  <div className="rounded-xl bg-[#F4F9F4] p-3">
                    <p className="text-[11px] text-[#5E7263]">{t.activeCropsCount}</p>
                    <p className="font-display text-xl font-bold text-[#14532D] tabular-nums">
                      {farmerCrops.filter((c) => c.status === "active").length}
                    </p>
                  </div>
                </div>
                <p className="text-xs text-[#4B5E50] mt-3">
                  Crop Photos Uploaded: <strong className="text-[#0F1F14]">{cropImages.length}</strong> ·{" "}
                  Soil: <strong className="text-[#0F1F14]">{user.soilType || "Not specified"}</strong>
                </p>
              </div>

              <Link
                to="/my-farm"
                className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#166534] hover:underline"
              >
                <span>{t.openMyFarm}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            {/* Relevant Government Schemes Card */}
            <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 flex flex-col justify-between">
              <div>
                <h2 className="font-display text-lg font-bold text-[#0F1F14] flex items-center gap-2">
                  <Landmark className="w-5 h-5 text-[#16A34A]" />
                  <span>{t.relevantSchemes}</span>
                </h2>
                <div className="mt-3 space-y-2">
                  {matchedSchemes.map(({ scheme, status }) => (
                    <div
                      key={scheme.id}
                      className="rounded-xl border border-[#EEF4EE] bg-[#FAFDFA] p-2.5 flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#0F1F14] truncate">
                          {scheme.title}
                        </p>
                        <p className="text-[11px] text-[#5E7263]">
                          {scheme.level === "State" ? tr("schemes.state") || "State" : tr("schemes.central") || "Central"} · {scheme.category}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                          status === "eligible"
                            ? "bg-[#DCFCE7] text-[#166534]"
                            : "bg-[#FEF3C7] text-[#92400E]"
                        }`}
                      >
                        {status === "eligible" ? tr("schemes.eligible") || "Eligible" : tr("schemes.verify") || "Verify"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <Link
                to="/schemes"
                className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#166534] hover:underline"
              >
                <span>{tr("schemes.discoverTab")}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>

          {/* Row 1.5: Smart Crop Calendar & Tasks Hub */}
          <div className="rounded-3xl border border-[#DCE8DC] bg-white p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-bold text-[#0F1F14] flex items-center gap-2">
                  <CalendarDays className="w-5 h-5 text-[#16A34A]" />
                  <span>{t.openCropCalendar} &amp; Daily Field Hub</span>
                </h2>
                <p className="text-xs text-[#4B5E50] mt-0.5">
                  State &amp; district crop schedule synced with {geo.name}, {geo.state}.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {calendarOverview.overdueTasks.length > 0 && (
                  <span className="px-3 py-1 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] text-xs font-semibold">
                    {calendarOverview.overdueTasks.length} {t.overdueActivities}
                  </span>
                )}
                <Link
                  to="/crop-calendar"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-xs font-semibold min-h-[38px]"
                >
                  <CalendarDays className="w-4 h-4" />
                  <span>{t.openCropCalendar}</span>
                </Link>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              {/* Today's & Upcoming Farming Tasks */}
              <div className="rounded-2xl border border-[#EEF4EE] bg-[#FAFDFA] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold text-[#14532D]">
                    {t.todaysTasks} ({calendarOverview.todaysTasks.length})
                  </h3>
                  <span className="text-[11px] font-mono text-[#5E7263]">{todayIso}</span>
                </div>
                {calendarOverview.todaysTasks.length === 0 &&
                calendarOverview.upcomingTasks.length === 0 ? (
                  <p className="text-xs text-[#4B5E50]">
                    No scheduled tasks yet. Enroll a crop in{" "}
                    <Link to="/crop-calendar" className="font-semibold text-[#14532D] underline">
                      Smart Crop Calendar
                    </Link>{" "}
                    or My Farm to auto-generate a personalized activity timeline.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {[
                      ...calendarOverview.todaysTasks.slice(0, 3),
                      ...calendarOverview.upcomingTasks.slice(0, 2),
                    ]
                      .slice(0, 4)
                      .map((act) => (
                        <div
                          key={act.id}
                          className="rounded-xl border border-[#DCE8DC] bg-white p-2.5 flex items-start justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#0F1F14] truncate">
                              {act.activityName}
                            </p>
                            <p className="text-[11px] text-[#5E7263] font-mono">
                              {act.cropName} · {act.scheduledDate}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              void toggleCropActivityCompletionInFirebase(act, farmerReminders)
                            }
                            className="shrink-0 px-2.5 py-1 rounded-lg bg-[#EAF5EC] hover:bg-[#DCFCE7] text-[#14532D] text-[11px] font-semibold"
                          >
                            {t.markCompleted}
                          </button>
                        </div>
                      ))}
                  </div>
                )}
              </div>

              {/* Active Crop Growth Progress & Upcoming Harvests */}
              <div className="rounded-2xl border border-[#EEF4EE] bg-[#FAFDFA] p-4 space-y-3">
                <h3 className="font-display text-sm font-bold text-[#14532D]">
                  {t.cropGrowthProgress} &amp; {t.upcomingHarvests}
                </h3>
                {calendarOverview.activeCrops.length === 0 ? (
                  <p className="text-xs text-[#4B5E50]">
                    Add your active crops in{" "}
                    <Link to="/my-farm" className="font-semibold text-[#14532D] underline">
                      My Farm
                    </Link>{" "}
                    to track live stage progression and harvest countdowns.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {calendarOverview.activeCrops.slice(0, 3).map((crop) => {
                      const acts = cropActivities.filter((a) => a.farmerCropId === crop.id);
                      const prog = computeCropGrowthProgress(crop, acts);
                      return (
                        <div key={crop.id} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-[#0F1F14]">
                              {crop.cropName} ({prog.currentEstimatedStage})
                            </span>
                            <span className="font-mono text-[#166534] font-semibold">
                              {prog.percentComplete}%
                            </span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-[#DCE8DC] overflow-hidden">
                            <div
                              className="h-full bg-[#16A34A]"
                              style={{ width: `${prog.percentComplete}%` }}
                            />
                          </div>
                          <p className="text-[11px] text-[#5E7263] font-mono">
                            Harvest target: {crop.expectedHarvestDate || "TBD"} ·{" "}
                            {prog.completedTasks}/{prog.totalTasks} tasks
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Smart Farm Reminders */}
              <div className="rounded-2xl border border-[#EEF4EE] bg-[#FAFDFA] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold text-[#14532D] flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-[#16A34A]" />
                    <span>
                      {t.smartReminders} ({calendarOverview.dueReminders.length})
                    </span>
                  </h3>
                  <Link
                    to="/crop-calendar"
                    className="text-[11px] font-semibold text-[#166534] hover:underline"
                  >
                    {tr("common.open")} →
                  </Link>
                </div>
                {calendarOverview.dueReminders.length === 0 ? (
                  <p className="text-xs text-[#4B5E50]">
                    No pending reminders right now. Calendar reminders appear automatically when crops are scheduled.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {calendarOverview.dueReminders.slice(0, 3).map((rem) => (
                      <div
                        key={rem.id}
                        className="rounded-xl border border-[#DCE8DC] bg-white p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-[#0F1F14] truncate">
                            {rem.title}
                          </p>
                          <span className="text-[10px] font-mono text-[#5E7263] shrink-0">
                            {rem.dueDate}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void updateFarmerReminderInFirebase(rem.id, { status: "completed" })
                            }
                            className="px-2 py-1 rounded-md bg-[#14532D] text-white text-[10px] font-semibold"
                          >
                            {t.markCompleted}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void updateFarmerReminderInFirebase(rem.id, {
                                status: "snoozed",
                                dueDate: addDaysToIsoDate(rem.dueDate || todayIso, 2),
                                snoozedUntil: addDaysToIsoDate(todayIso, 2),
                              })
                            }
                            className="px-2 py-1 rounded-md border border-[#CBD8CB] text-[#14532D] text-[10px] font-semibold"
                          >
                            {t.snoozeLabel} +2d
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Row 2: State & District Crop Recommendations */}
          <div className="rounded-3xl border border-[#DCE8DC] bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="font-display text-xl font-bold text-[#0F1F14]">
                  {t.recommendedCrops} ({geo.name}, {geo.state})
                </h2>
                <p className="text-xs text-[#4B5E50]">
                  Evaluated using agro-climatic zone, {activeSeason} season, soil ({user.soilType || "district loam"}), irrigation ({user.irrigationAvailability || "mixed"}), and live weather.
                </p>
              </div>
              <Link
                to="/crop-library"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#14532D] hover:underline"
              >
                <span>{tr("cropLibrary.title")}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {topRecommendedCrops.map((rec) => (
                <Link
                  key={rec.ruleId}
                  to="/crop-library"
                  className="group rounded-2xl border border-[#DCE8DC] overflow-hidden hover:border-[#16A34A] transition-colors flex flex-col bg-[#FAFDFA]"
                >
                  <div className="aspect-[16/10] bg-[#EAF5EC] overflow-hidden">
                    <SmartImage
                      src={rec.crop.imageUrl || "/assets/images/hero_marutham_field_1796187732251.jpg"}
                      alt={rec.crop.cropName}
                      fallbackTitle={rec.crop.cropName}
                      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                    />
                  </div>
                  <div className="p-3.5 flex-1 flex flex-col justify-between">
                    <div>
                      <span className="inline-block px-2 py-0.5 rounded-md bg-[#DCFCE7] text-[#166534] text-[10px] font-semibold">
                        {rec.suitabilityBand}
                      </span>
                      <h3 className="font-display text-base font-bold text-[#0F1F14] mt-1">
                        {rec.crop.cropName}
                      </h3>
                      <p className="text-xs text-[#4B5E50] mt-1 line-clamp-2">
                        {rec.whySuitable[0] || rec.crop.cultivationGuidance}
                      </p>
                    </div>
                    <p className="text-[11px] font-medium text-[#166534] mt-2">
                      {rec.crop.growingDurationDays} days · {rec.crop.suitableSeasons.join("/")}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          </div>

          {/* Row 3: Local Mandi Snapshot + Seasonal Guidance & Notifications */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 rounded-2xl border border-[#DCE8DC] bg-white p-5 flex flex-col justify-between">
              <div>
                <h2 className="font-display text-lg font-bold text-[#0F1F14] flex items-center gap-2 mb-3">
                  <TrendingUp className="w-5 h-5 text-[#16A34A]" />
                  <span>
                    {t.localMandiPrices} ({geo.state})
                  </span>
                </h2>
                <div className="divide-y divide-[#EEF4EE]">
                  {localMandiRates.map((rate) => (
                    <div
                      key={`${rate.commodity}-${rate.market}`}
                      className="py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-[#0F1F14]">{rate.commodity}</p>
                        <p className="text-[#5E7263]">
                          {rate.market} · per {rate.unit}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono font-bold text-[#14532D]">
                          Rs. {rate.modalPrice.toLocaleString()}
                        </p>
                        <p className="text-[11px] text-[#166534]">{rate.trend}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-[#EEF4EE] flex flex-wrap gap-2">
                <Link
                  to="/mandi-prices"
                  className="text-xs font-semibold text-[#14532D] hover:underline"
                >
                  {tr("mandi.title")} →
                </Link>
                <span className="text-[#CBD8CB]">|</span>
                <Link
                  to="/crop-doctor"
                  className="text-xs font-semibold text-[#166534] hover:underline"
                >
                  {t.cropHealthHelp} →
                </Link>
                <span className="text-[#CBD8CB]">|</span>
                <Link
                  to="/crop-calendar"
                  className="text-xs font-semibold text-[#166534] hover:underline"
                >
                  {t.seasonalGuidance} →
                </Link>
              </div>
            </div>

            {/* Notifications & Advisories */}
            <div className="lg:col-span-7 rounded-2xl border border-[#DCE8DC] bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h2 className="font-display text-lg font-bold text-[#0F1F14] flex items-center gap-2">
                  <Bell className="w-5 h-5 text-[#16A34A]" />
                  <span>{t.notificationsTitle}</span>
                  {unreadCount > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-[#FEE2E2] text-[#B91C1C] text-xs font-bold tabular-nums">
                      {unreadCount} New
                    </span>
                  )}
                </h2>
                <div className="flex items-center gap-2">
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void markAllNotificationsRead(notifications, user.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#CBD8CB] text-[11px] font-semibold text-[#166534] hover:bg-[#F0FDF4]"
                    >
                      <CheckCheck className="w-3.5 h-3.5" />
                      <span>{tr("notifications.markAllRead")}</span>
                    </button>
                  )}
                  <Link
                    to="/notifications"
                    className="text-xs font-semibold text-[#166534] hover:underline"
                  >
                    {tr("common.viewAll")} →
                  </Link>
                </div>
              </div>

              <div className="space-y-2.5">
                {notifications.length === 0 ? (
                  <div className="rounded-xl border border-[#EEF4EE] bg-[#FAFDFA] p-4 text-xs text-[#4B5E50]">
                    You&apos;re all caught up. New crop alerts, weather advisories, and schemes from Marutham admins will appear here immediately.
                  </div>
                ) : (
                  notifications.slice(0, 4).map((n) => {
                    const isRead = Boolean(n.isRead || n.readByUids.includes(user.id));
                    const meta = getNotificationCategoryMeta(n.category);
                    const { dateLabel, relativeLabel } = formatNotificationDateTime(n.createdAt);
                    return (
                      <div
                        key={n.id}
                        className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          isRead
                            ? "border-[#EEF4EE] bg-[#FAFDFA]"
                            : "border-[#BBF7D0] bg-[#F0FDF4]"
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border ${meta.badgeClass}`}
                            >
                              {meta.shortLabel}
                            </span>
                            <span className="text-[10px] text-[#5E7263] tabular-nums">
                              {relativeLabel} • {dateLabel}
                            </span>
                          </div>
                          <p className="text-xs font-bold text-[#14532D]">
                            {n.title}{" "}
                            <span className="font-normal text-[#5E7263]">
                              ({n.targetState === "All" ? "All India" : n.targetState})
                            </span>
                          </p>
                          <p className="text-xs text-[#334438] leading-relaxed">{n.message}</p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Link
                            to={n.actionPath || "/notifications"}
                            onClick={() => {
                              if (!isRead) void markNotificationRead(n, user.id);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#14532D] text-white text-[11px] font-semibold"
                          >
                            {tr("common.open")}
                          </Link>
                          {!isRead && (
                            <button
                              type="button"
                              onClick={() => void markNotificationRead(n, user.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#CBD8CB] text-[11px] font-semibold text-[#14532D] hover:bg-white"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              <span>Read</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void deleteUserNotification(n, user.id)}
                            aria-label="Delete notification"
                            className="p-1.5 rounded-lg border border-[#FECACA] text-[#991B1B] hover:bg-[#FEF2F2]"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </section>
      ) : (
        /* GUEST / PUBLIC HERO BANNER */
        <section className="rounded-3xl overflow-hidden border border-[#DCE8DC] bg-white mb-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
            <div className="lg:col-span-6 p-6 sm:p-10 flex flex-col justify-center">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <p className="text-sm font-medium text-[#166534]">{t.platformTagline}</p>
                <div className="sm:hidden">
                  <LanguageSelector variant="compact" />
                </div>
              </div>
              <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-bold text-[#0F1F14] tracking-tight leading-[1.12] text-balance">
                {t.heroTitle}
              </h1>
              <p className="text-base sm:text-lg text-[#4B5E50] mt-4 leading-relaxed max-w-xl">
                {t.heroSubtitle}
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Link
                  to="/sign-up"
                  className="inline-flex items-center gap-2.5 px-6 py-3.5 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white font-semibold text-base transition-colors min-h-[48px]"
                >
                  <Sprout className="w-5 h-5" />
                  <span>{tr("home.heroCreateAccountBtn")}</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  to="/crop-doctor"
                  className="inline-flex items-center gap-2 px-5 py-3.5 rounded-xl border border-[#CBD8CB] hover:bg-[#EFF7F0] text-[#14532D] font-semibold text-base transition-colors min-h-[48px]"
                >
                  <Stethoscope className="w-5 h-5 text-[#16A34A]" />
                  <span>{t.openCropDoctor}</span>
                </Link>
                <PWAInstallButton variant="hero" />
              </div>
            </div>

            <div className="lg:col-span-6 relative min-h-[240px] sm:min-h-[300px] lg:min-h-[380px] bg-[#E8F3E8]">
              <SmartImage
                src="/assets/images/hero_marutham_field_1796187732251.jpg"
                alt="Lush green terraced paddy fields in morning sunlight"
                fallbackTitle="MARUTHAM Smart Agriculture"
                priority
                sizes="(max-width: 1024px) 100vw, 50vw"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0F1F14]/70 via-transparent to-transparent flex items-end p-5 sm:p-6">
                <p className="text-white text-sm sm:text-base font-medium">
                  {SERVICES_CATALOG.length} farmer services · State &amp; district crop intelligence · Verified scheme matching
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {!user && (
        <section
          className="rounded-2xl border border-[#BBF7D0] bg-[#F0FDF4]/70 p-4 sm:p-5 mb-10"
          aria-label="Public Demonstration Sandbox Overview"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded-md bg-[#14532D] text-white text-[11px] font-bold uppercase tracking-wide">
                  Interactive Demo Sandbox
                </span>
                <span className="text-xs font-medium text-[#166534]">
                  Single-Link Stakeholder Preview · Zero Login Required
                </span>
              </div>
              <h2 className="font-display text-lg font-bold text-[#0F1F14]">
                Explore Sample Farm Records &amp; Live Agronomic Modules
              </h2>
              <p className="text-xs sm:text-sm text-[#334438] max-w-3xl">
                <strong className="text-[#14532D]">Live Public Tools:</strong> Weather (Open-Meteo), SkyWatch Map, Crop &amp; Pest Libraries, Schemes, Mandi Rates &amp; Marketplace.{" "}
                <strong className="text-[#14532D]">Read-Only Sample Modules:</strong> Test My Farm, Crop Calendar, Expense Ledger, Livestock &amp; Post-Harvest locally without altering live databases.
              </p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <Link
                to="/my-farm"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-xs font-semibold min-h-[38px]"
              >
                <Tractor className="w-3.5 h-3.5" />
                <span>Sample My Farm</span>
              </Link>
              <Link
                to="/expense-tracker"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#14532D]/30 bg-white hover:bg-[#EAF5EC] text-[#14532D] text-xs font-semibold min-h-[38px]"
              >
                <Wallet className="w-3.5 h-3.5" />
                <span>Sample Expense Ledger</span>
              </Link>
              <Link
                to="/livestock"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#14532D]/30 bg-white hover:bg-[#EAF5EC] text-[#14532D] text-xs font-semibold min-h-[38px]"
              >
                <HeartPulse className="w-3.5 h-3.5" />
                <span>Sample Livestock</span>
              </Link>
              <Link
                to="/post-harvest"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#14532D]/30 bg-white hover:bg-[#EAF5EC] text-[#14532D] text-xs font-semibold min-h-[38px]"
              >
                <Warehouse className="w-3.5 h-3.5" />
                <span>Sample Post-Harvest</span>
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* Featured Field Tools Visual Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-12" aria-label="Priority farming actions">
        <Link
          to="/crop-doctor"
          className="group rounded-2xl border border-[#DCE8DC] bg-white overflow-hidden hover:border-[#16A34A] transition-colors flex flex-col"
        >
          <div className="aspect-[4/3] bg-[#EFF7F0] overflow-hidden">
            <SmartImage
              src="/assets/images/crop_doctor_leaf_1796187733257.jpg"
              alt="Farmer inspecting crop leaf for plant disease"
              fallbackTitle="AI Crop Doctor"
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
            />
          </div>
          <div className="p-4">
            <h2 className="font-display text-lg font-semibold text-[#14532D]">{tr("cropDoctor.title")}</h2>
            <p className="text-sm text-[#4B5E50] mt-1">{tr("home.service.cropDoctorDesc")}</p>
          </div>
        </Link>

        <Link
          to="/soil-health"
          className="group rounded-2xl border border-[#DCE8DC] bg-white overflow-hidden hover:border-[#16A34A] transition-colors flex flex-col"
        >
          <div className="aspect-[4/3] bg-[#EFF7F0] overflow-hidden">
            <SmartImage
              src="/assets/images/soil_health_hands_1796187733091.jpg"
              alt="Fertile agricultural soil held in farmer hands"
              fallbackTitle="Soil Health"
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
            />
          </div>
          <div className="p-4">
            <h2 className="font-display text-lg font-semibold text-[#14532D]">{tr("soil.title")}</h2>
            <p className="text-sm text-[#4B5E50] mt-1">{tr("home.service.soilDesc")}</p>
          </div>
        </Link>

        <Link
          to="/smart-irrigation"
          className="group rounded-2xl border border-[#DCE8DC] bg-white overflow-hidden hover:border-[#16A34A] transition-colors flex flex-col"
        >
          <div className="aspect-[4/3] bg-[#EFF7F0] overflow-hidden">
            <SmartImage
              src="/assets/images/smart_irrigation_drip_1796187733292.jpg"
              alt="Drip irrigation lines watering parallel vegetable rows"
              fallbackTitle="Smart Irrigation"
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
            />
          </div>
          <div className="p-4">
            <h2 className="font-display text-lg font-semibold text-[#14532D]">{tr("irrigation.title")}</h2>
            <p className="text-sm text-[#4B5E50] mt-1">{tr("home.service.irrigationDesc")}</p>
          </div>
        </Link>

        <Link
          to="/marketplace"
          className="group rounded-2xl border border-[#DCE8DC] bg-white overflow-hidden hover:border-[#16A34A] transition-colors flex flex-col"
        >
          <div className="aspect-[4/3] bg-[#EFF7F0] overflow-hidden">
            <SmartImage
              src="/assets/images/agri_marketplace_produce_1796187734209.jpg"
              alt="Fresh harvested agricultural produce in woven baskets"
              fallbackTitle="Agri Marketplace"
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
            />
          </div>
          <div className="p-4">
            <h2 className="font-display text-lg font-semibold text-[#14532D]">{tr("marketplace.title")}</h2>
            <p className="text-sm text-[#4B5E50] mt-1">{tr("home.service.marketplaceDesc")}</p>
          </div>
        </Link>
      </section>

      {/* All Services Organized Into 4 Clear Sections */}
      <div className="space-y-12">
        <div className="mb-2">
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0F1F14] tracking-tight">
            {t.allServicesHeading}
          </h2>
          <p className="text-sm sm:text-base text-[#4B5E50] mt-1">{tr("home.allServicesSubtitle")}</p>
        </div>

        {SERVICE_GROUPS.map((group) => {
          const items = SERVICES_CATALOG.filter((s) => s.group === group.id);
          return (
            <section key={group.id} aria-labelledby={`group-${group.id}`}>
              <div className="mb-5">
                <h2
                  id={`group-${group.id}`}
                  className="font-display text-xl sm:text-2xl font-bold text-[#0F1F14] tracking-tight"
                >
                  {group.heading}
                </h2>
                <p className="text-sm sm:text-base text-[#4B5E50] mt-1">{group.subtitle}</p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {items.map((service) => {
                  const mapped = SERVICE_I18N_MAP[service.id];
                  const localizedTitle = mapped ? tr(mapped.titleKey) : service.title;
                  const localizedDesc = mapped ? tr(mapped.descKey) : service.shortDesc;
                  return (
                    <Link
                      key={service.id}
                      to={service.path}
                      className="group rounded-2xl border border-[#DCE8DC] bg-white p-5 hover:border-[#16A34A] hover:bg-[#FAFDFA] transition-colors flex flex-col justify-between min-h-[148px]"
                    >
                      <div>
                        <div className="w-12 h-12 rounded-xl bg-[#EAF5EC] flex items-center justify-center mb-4">
                          {renderServiceIcon(service.iconName)}
                        </div>
                        <h3 className="font-display text-lg font-semibold text-[#0F1F14] group-hover:text-[#14532D]">
                          {localizedTitle}
                        </h3>
                        <p className="text-sm text-[#4B5E50] mt-1.5 leading-relaxed">
                          {localizedDesc}
                        </p>
                      </div>
                      <div className="mt-4 flex items-center gap-1.5 text-sm font-semibold text-[#166534]">
                        <span>{tr("common.open")}</span>
                        <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {/* Community Highlight Strip */}
      <section className="mt-14 rounded-3xl border border-[#DCE8DC] bg-white overflow-hidden">
        <div className="grid grid-cols-1 md:grid-cols-12 items-stretch">
          <div className="md:col-span-5 bg-[#EFF7F0] min-h-[220px]">
            <SmartImage
              src="/assets/images/farmer_community_field_1796187734610.jpg"
              alt="Farmers reviewing crop records beside a green paddy field"
              fallbackTitle="Farmer Network & Support"
              sizes="(max-width: 768px) 100vw, 40vw"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="md:col-span-7 p-6 sm:p-8 flex flex-col justify-center">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#166534] mb-2">
              <Sprout className="w-4 h-4" />
              <span>{tr("community.title")}</span>
            </div>
            <h2 className="font-display text-2xl font-bold text-[#0F1F14] text-balance">
              {tr("community.subtitle")}
            </h2>
            <p className="text-base text-[#4B5E50] mt-2 leading-relaxed">
              {tr("expertConnect.subtitle")}
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link
                to="/community"
                className="px-5 py-3 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-sm font-semibold transition-colors min-h-[44px] flex items-center"
              >
                {tr("community.title")}
              </Link>
              <Link
                to="/expert-connect"
                className="px-5 py-3 rounded-xl border border-[#CBD8CB] hover:bg-[#EFF7F0] text-[#14532D] text-sm font-semibold transition-colors min-h-[44px] flex items-center"
              >
                {tr("expertConnect.title")}
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

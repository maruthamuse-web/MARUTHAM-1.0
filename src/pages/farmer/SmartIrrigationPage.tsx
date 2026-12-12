import {
  AlertTriangle,
  CalendarCheck2,
  CheckCircle2,
  CloudRain,
  Droplets,
  Info,
  Loader2,
  MapPin,
  PlusCircle,
  RefreshCw,
  ShieldAlert,
  Timer,
  Waves,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { PageHeader } from "../../components/PageHeader";
import { SmartImage } from "../../components/SmartImage";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import {
  findDistrictGeo,
  getDistrictsForState,
  INDIAN_STATES,
} from "../../data/indiaLocations";
import { apiFetch } from "../../services/apiClient";
import {
  evaluateWeatherAwareIrrigation,
  type IrrigationRecommendationStatus,
} from "../../services/irrigationEngine";

interface WeatherSnapshot {
  tempC: number;
  past48hObservedRainMm: number;
  forecast24hMm: number;
  forecast72hMm: number;
  forecastRainProbPct: number;
  rootSoilMoisturePct: number | null;
  fetchedAt: string;
}

interface IrrigationObservationEntry {
  id: string;
  observedAt: string;
  state: string;
  district: string;
  cropName: string;
  growthStage: string;
  soilType: string;
  observedRainfallMm: number;
  forecastRainfall24hMm: number;
  soilMoisturePct: number;
  waterloggingObserved: boolean;
  scheduledDateReached: boolean;
  irrigationAppliedLitres: number;
  recommendationStatus: string;
  notes: string;
}

const LOCAL_OBS_STORAGE_KEY = "marutham_irrigation_observations_v1";

const CROPS_LIST = [
  "Tomato",
  "Paddy",
  "Maize",
  "Cotton",
  "Groundnut",
  "Sugarcane",
  "Wheat",
  "Ragi",
];

const STAGES_LIST = [
  "Land Preparation",
  "Sowing / Nursery",
  "Germination",
  "Vegetative",
  "Flowering",
  "Fruiting / Grain Fill",
  "Maturity",
];

const SOILS_LIST = ["Red Loam", "Sandy Loam", "Clay Loam", "Black Cotton", "Loamy"];

function getStatusVisual(status: IrrigationRecommendationStatus) {
  switch (status) {
    case "Waterlogging Risk – Check Drainage":
      return {
        boxCls: "border-[#FECACA] bg-[#FEF2F2]",
        titleCls: "text-[#991B1B]",
        icon: <ShieldAlert className="w-6 h-6 text-[#DC2626]" />,
      };
    case "Rainfall Expected – Postpone Irrigation":
      return {
        boxCls: "border-[#FDE68A] bg-[#FFFBEB]",
        titleCls: "text-[#92400E]",
        icon: <CloudRain className="w-6 h-6 text-[#D97706]" />,
      };
    case "Soil Moisture Sufficient":
      return {
        boxCls: "border-[#BBF7D0] bg-[#F0FDF4]",
        titleCls: "text-[#166534]",
        icon: <CheckCircle2 className="w-6 h-6 text-[#16A34A]" />,
      };
    case "Irrigation Not Required":
      return {
        boxCls: "border-[#BFDBFE] bg-[#EFF6FF]",
        titleCls: "text-[#1E40AF]",
        icon: <Info className="w-6 h-6 text-[#2563EB]" />,
      };
    case "Irrigation Required":
    default:
      return {
        boxCls: "border-[#86EFAC] bg-[#14532D] text-white",
        titleCls: "text-white",
        icon: <Droplets className="w-6 h-6 text-[#86EFAC]" />,
      };
  }
}

export function SmartIrrigationPage() {
  const { user } = useAuth();
  const { t } = useLanguage();

  const [selectedState, setSelectedState] = useState<string>(() =>
    user?.state && INDIAN_STATES.includes(user.state) ? user.state : "Karnataka"
  );
  const [selectedDistrict, setSelectedDistrict] = useState<string>(() =>
    user?.district || getDistrictsForState("Karnataka")[0]?.name || "Mandya"
  );

  const [cropType, setCropType] = useState<string>(() => {
    const firstCrop = user?.mainCrops?.[0] || "";
    const match = CROPS_LIST.find((c) => firstCrop.toLowerCase().includes(c.toLowerCase()));
    return match || "Tomato";
  });
  const [growthStage, setGrowthStage] = useState("Flowering");
  const [soilType, setSoilType] = useState<string>(() => {
    const uSoil = user?.soilType || "";
    const match = SOILS_LIST.find((s) => uSoil.toLowerCase().includes(s.toLowerCase().split(" ")[0]));
    return match || "Red Loam";
  });
  const [acreage, setAcreage] = useState(String(user?.farmSizeAcres || 1.5));
  const [dripFlowLph, setDripFlowLph] = useState("4000");

  // Strictly separated Field Observations vs Forecast Weather
  const [observedRainfallMm, setObservedRainfallMm] = useState("0");
  const [soilMoisturePct, setSoilMoisturePct] = useState("34");
  const [waterloggingObserved, setWaterloggingObserved] = useState(false);
  const [scheduledDateReached, setScheduledDateReached] = useState(false);
  const [irrigationAppliedLitres, setIrrigationAppliedLitres] = useState("0");
  const [observationNote, setObservationNote] = useState("");

  const [weather, setWeather] = useState<WeatherSnapshot | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);

  const [observations, setObservations] = useState<IrrigationObservationEntry[]>(() => {
    try {
      const raw = localStorage.getItem(LOCAL_OBS_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as IrrigationObservationEntry[]) : [];
    } catch {
      return [];
    }
  });
  const [savingObs, setSavingObs] = useState(false);
  const [obsNotice, setObsNotice] = useState<string | null>(null);

  useEffect(() => {
    if (user?.state && INDIAN_STATES.includes(user.state)) {
      setSelectedState(user.state);
      const districts = getDistrictsForState(user.state);
      setSelectedDistrict(
        user.district && districts.some((d) => d.name === user.district)
          ? user.district
          : districts[0]?.name || ""
      );
    }
  }, [user?.state, user?.district]);

  const districtsForState = useMemo(() => getDistrictsForState(selectedState), [selectedState]);
  const geo = useMemo(
    () => findDistrictGeo(selectedState, selectedDistrict),
    [selectedState, selectedDistrict]
  );

  const fetchLiveWeatherAndSoil = async (applyToInputs = true) => {
    setWeatherLoading(true);
    setWeatherError(null);
    try {
      const [wxRes, skyRes] = await Promise.all([
        fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${geo.lat}&longitude=${geo.lon}&past_days=2&forecast_days=4&current=temperature_2m,precipitation&daily=precipitation_sum,precipitation_probability_max&timezone=auto`
        ),
        fetch(`/api/skywatch/telemetry?lat=${geo.lat}&lon=${geo.lon}`).catch(() => null),
      ]);

      if (!wxRes.ok) {
        throw new Error(`Open-Meteo returned HTTP ${wxRes.status}`);
      }
      const wxJson = (await wxRes.json()) as {
        current?: { temperature_2m?: number };
        daily?: {
          time?: string[];
          precipitation_sum?: number[];
          precipitation_probability_max?: number[];
        };
      };

      const times = wxJson.daily?.time || [];
      const sums = wxJson.daily?.precipitation_sum || [];
      const probs = wxJson.daily?.precipitation_probability_max || [];
      // past_days=2 -> indices 0 and 1 are past 2 days observed; index 2 is today; indices 2..4 are 72h forecast
      const past48h = (Number(sums[0]) || 0) + (Number(sums[1]) || 0);
      const forecast24h = Number(sums[2]) || 0;
      const forecast72h = (Number(sums[2]) || 0) + (Number(sums[3]) || 0) + (Number(sums[4]) || 0);
      const forecastProb = Number(probs[2]) || 0;

      let rootMoisturePct: number | null = null;
      if (skyRes && skyRes.ok) {
        const skyJson = (await skyRes.json()) as {
          points?: Array<{ rootMoistureM3?: number }>;
        };
        const m3 = skyJson.points?.[0]?.rootMoistureM3;
        if (typeof m3 === "number" && Number.isFinite(m3)) {
          // Volumetric water content ~0.08..0.48 mapped to relative % scale (20..95%)
          rootMoisturePct = Math.min(95, Math.max(15, Math.round((m3 / 0.45) * 100)));
        }
      }

      const snap: WeatherSnapshot = {
        tempC: Number(wxJson.current?.temperature_2m ?? 29),
        past48hObservedRainMm: Number(past48h.toFixed(1)),
        forecast24hMm: Number(forecast24h.toFixed(1)),
        forecast72hMm: Number(forecast72h.toFixed(1)),
        forecastRainProbPct: Math.round(forecastProb),
        rootSoilMoisturePct: rootMoisturePct,
        fetchedAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };

      setWeather(snap);

      if (applyToInputs && times.length > 0) {
        setObservedRainfallMm(String(snap.past48hObservedRainMm));
        if (rootMoisturePct !== null) {
          setSoilMoisturePct(String(rootMoisturePct));
        }
      }
    } catch (err) {
      setWeatherError(
        err instanceof Error
          ? `Weather refresh error (${err.message}). Using your manual field entries.`
          : "Live weather unavailable; enter observed rainfall manually."
      );
    } finally {
      setWeatherLoading(false);
    }
  };

  useEffect(() => {
    void fetchLiveWeatherAndSoil(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo.lat, geo.lon]);

  useEffect(() => {
    if (!user?.id) return;
    void apiFetch<{ observations: IrrigationObservationEntry[] }>("/api/irrigation/observations")
      .then((res) => {
        if (Array.isArray(res.observations) && res.observations.length > 0) {
          setObservations(res.observations);
        }
      })
      .catch(() => {
        // stay on local storage logs if offline or guest
      });
  }, [user?.id]);

  const evaluation = useMemo(() => {
    return evaluateWeatherAwareIrrigation({
      cropType,
      growthStage,
      soilType,
      acreage: Math.max(0.1, Number(acreage) || 1),
      dripFlowLph: Math.max(200, Number(dripFlowLph) || 3500),
      observedRainfallMm: Math.max(0, Number(observedRainfallMm) || 0),
      soilMoisturePct: Math.min(100, Math.max(0, Number(soilMoisturePct) || 0)),
      forecastRainfall24hMm: weather?.forecast24hMm ?? 0,
      forecastRainfall72hMm: weather?.forecast72hMm ?? 0,
      forecastRainProbPct: weather?.forecastRainProbPct ?? 0,
      temperatureC: weather?.tempC ?? 29,
      waterloggingObserved,
      scheduledDateReached,
    });
  }, [
    cropType,
    growthStage,
    soilType,
    acreage,
    dripFlowLph,
    observedRainfallMm,
    soilMoisturePct,
    weather,
    waterloggingObserved,
    scheduledDateReached,
  ]);

  const statusVisual = getStatusVisual(evaluation.status);

  const handleSaveObservation = async (e: FormEvent) => {
    e.preventDefault();
    setSavingObs(true);
    setObsNotice(null);

    const newEntry: IrrigationObservationEntry = {
      id: `obs-${Date.now()}`,
      observedAt: new Date().toISOString().slice(0, 10),
      state: selectedState,
      district: selectedDistrict,
      cropName: cropType,
      growthStage,
      soilType,
      observedRainfallMm: Math.max(0, Number(observedRainfallMm) || 0),
      forecastRainfall24hMm: weather?.forecast24hMm ?? 0,
      soilMoisturePct: Math.min(100, Math.max(0, Number(soilMoisturePct) || 0)),
      waterloggingObserved,
      scheduledDateReached,
      irrigationAppliedLitres: Math.max(0, Number(irrigationAppliedLitres) || 0),
      recommendationStatus: evaluation.status,
      notes: observationNote.trim(),
    };

    try {
      const updated = [newEntry, ...observations].slice(0, 25);
      setObservations(updated);
      try {
        localStorage.setItem(LOCAL_OBS_STORAGE_KEY, JSON.stringify(updated));
      } catch {
        // ignore quota errors
      }

      if (user?.id) {
        await apiFetch("/api/irrigation/observations", {
          method: "POST",
          body: JSON.stringify(newEntry),
        }).catch(() => {});
      }

      setObservationNote("");
      setIrrigationAppliedLitres("0");
      setObsNotice("Field rainfall & irrigation observation logged.");
    } finally {
      setSavingObs(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <PageHeader
        title={t("irrigation.title")}
        subtitle={t("irrigation.subtitle")}
      />

      {/* Top Location & Weather Strip */}
      <section className="rounded-2xl border border-[#DCE8DC] bg-white p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
            <div>
              <label htmlFor="irr-state" className="block text-xs font-semibold text-[#4B5E50] mb-1">
                {t("common.state")}
              </label>
              <select
                id="irr-state"
                value={selectedState}
                onChange={(e) => {
                  const st = e.target.value;
                  setSelectedState(st);
                  setSelectedDistrict(getDistrictsForState(st)[0]?.name || "");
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
              <label htmlFor="irr-district" className="block text-xs font-semibold text-[#4B5E50] mb-1">
                {t("common.district")}
              </label>
              <select
                id="irr-district"
                value={selectedDistrict}
                onChange={(e) => setSelectedDistrict(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
              >
                {districtsForState.map((d) => (
                  <option key={d.name} value={d.name}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-xs text-[#4B5E50]">
              <p className="flex items-center gap-1 font-semibold text-[#14532D]">
                <MapPin className="w-3.5 h-3.5 text-[#16A34A]" />
                <span>
                  {geo.name}, {geo.state}
                </span>
              </p>
              {weather ? (
                <p className="font-mono mt-0.5 tabular-nums">
                  Temp {weather.tempC}°C · Forecast 24h: {weather.forecast24hMm} mm ({weather.forecastRainProbPct}%)
                </p>
              ) : (
                <p className="text-[#5E7263] mt-0.5">Fetching live Open-Meteo data...</p>
              )}
            </div>
            <button
              type="button"
              disabled={weatherLoading}
              onClick={() => void fetchLiveWeatherAndSoil(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] hover:bg-[#EFF7F0] text-xs font-semibold text-[#14532D] min-h-[44px] shrink-0"
            >
              {weatherLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#16A34A]" />
              ) : (
                <RefreshCw className="w-4 h-4 text-[#16A34A]" />
              )}
              <span>Sync Live Weather</span>
            </button>
          </div>
        </div>

        {weatherError && (
          <p className="mt-3 text-xs text-[#92400E] bg-[#FFFBEB] border border-[#FDE68A] rounded-xl px-3.5 py-2">
            {weatherError}
          </p>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Crop & Actual Field Conditions + Forecast Separation */}
        <section className="lg:col-span-6 rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-5">
          <h2 className="font-display text-lg font-bold text-[#0F1F14]">
            Field Crop, Soil &amp; Observed Moisture
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label htmlFor="irr-crop" className="block text-xs font-semibold text-[#334438] mb-1">
                {t("common.crop")}
              </label>
              <select
                id="irr-crop"
                value={cropType}
                onChange={(e) => setCropType(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
              >
                {CROPS_LIST.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="irr-stage" className="block text-xs font-semibold text-[#334438] mb-1">
                Growth Stage
              </label>
              <select
                id="irr-stage"
                value={growthStage}
                onChange={(e) => setGrowthStage(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
              >
                {STAGES_LIST.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="irr-soil" className="block text-xs font-semibold text-[#334438] mb-1">
                Soil Type
              </label>
              <select
                id="irr-soil"
                value={soilType}
                onChange={(e) => setSoilType(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
              >
                {SOILS_LIST.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="irr-acreage" className="block text-xs font-semibold text-[#334438] mb-1">
                {t("common.acres")}
              </label>
              <input
                id="irr-acreage"
                type="number"
                step="0.25"
                min="0.1"
                value={acreage}
                onChange={(e) => setAcreage(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono tabular-nums min-h-[44px]"
              />
            </div>

            <div>
              <label htmlFor="irr-rain" className="block text-xs font-semibold text-[#334438] mb-1">
                Observed Field Rainfall (Past 48h, mm)
              </label>
              <input
                id="irr-rain"
                type="number"
                step="0.5"
                min="0"
                value={observedRainfallMm}
                onChange={(e) => setObservedRainfallMm(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono tabular-nums min-h-[44px]"
              />
              <p className="text-[11px] text-[#5E7263] mt-1">
                Actual rain fallen on your field (auto-loaded or enter your rain-gauge reading).
              </p>
            </div>

            <div>
              <label htmlFor="irr-moisture" className="block text-xs font-semibold text-[#334438] mb-1">
                Current Soil Moisture ({soilMoisturePct}%)
              </label>
              <input
                id="irr-moisture"
                type="range"
                min={5}
                max={95}
                value={Number(soilMoisturePct) || 34}
                onChange={(e) => setSoilMoisturePct(e.target.value)}
                className="w-full accent-[#14532D] min-h-[44px]"
              />
              <div className="flex justify-between text-[11px] text-[#5E7263] font-mono tabular-nums">
                <span>Dry (15%)</span>
                <span>Optimum (50%)</span>
                <span>Wet (85%+)</span>
              </div>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="irr-drip" className="block text-xs font-semibold text-[#334438] mb-1">
                Drip / Pump Capacity (Litres per hour)
              </label>
              <input
                id="irr-drip"
                type="number"
                step="250"
                min="200"
                value={dripFlowLph}
                onChange={(e) => setDripFlowLph(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono tabular-nums min-h-[44px]"
              />
            </div>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-[#EEF4EE]">
            <label className="flex items-start gap-2.5 cursor-pointer text-xs text-[#334438]">
              <input
                type="checkbox"
                checked={waterloggingObserved}
                onChange={(e) => setWaterloggingObserved(e.target.checked)}
                className="mt-0.5 rounded border-[#CBD8CB] text-[#14532D]"
              />
              <span>
                <strong>Standing water or saturated mud observed</strong> in crop rows (triggers immediate drainage check)
              </span>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer text-xs text-[#334438]">
              <input
                type="checkbox"
                checked={scheduledDateReached}
                onChange={(e) => setScheduledDateReached(e.target.checked)}
                className="mt-0.5 rounded border-[#CBD8CB] text-[#14532D]"
              />
              <span className="inline-flex items-center gap-1">
                <CalendarCheck2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
                Scheduled calendar irrigation date has arrived today (automatically overridden if moisture is sufficient or rain is due)
              </span>
            </label>
          </div>
        </section>

        {/* Right: Weather-Aware Recommendation Output */}
        <section className="lg:col-span-6 space-y-5">
          <div className={`rounded-2xl border p-6 space-y-4 ${statusVisual.boxCls}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 shrink-0">{statusVisual.icon}</div>
                <div>
                  <p
                    className={`text-xs font-semibold uppercase tracking-wide ${
                      evaluation.status === "Irrigation Required" ? "text-[#A7F3D0]" : "text-[#4B5E50]"
                    }`}
                  >
                    Live Irrigation Decision
                  </p>
                  <h2 className={`font-display text-2xl font-bold mt-0.5 ${statusVisual.titleCls}`}>
                    {evaluation.status}
                  </h2>
                </div>
              </div>
            </div>

            <p
              className={`text-sm leading-relaxed ${
                evaluation.status === "Irrigation Required" ? "text-[#ECFDF5]" : "text-[#1E293B]"
              }`}
            >
              {evaluation.explanation}
            </p>

            {/* Water Quantity vs Stop Watering Metrics */}
            <div className="grid grid-cols-3 gap-3 pt-2">
              <div
                className={`rounded-xl p-3 ${
                  evaluation.status === "Irrigation Required"
                    ? "bg-white/10"
                    : "bg-white border border-black/10"
                }`}
              >
                <p
                  className={`text-[11px] font-medium ${
                    evaluation.status === "Irrigation Required" ? "text-[#A7F3D0]" : "text-[#5E7263]"
                  }`}
                >
                  Apply Water
                </p>
                <p className="font-display text-xl font-bold mt-0.5 tabular-nums">
                  {evaluation.recommendedDepthMm} mm
                </p>
              </div>
              <div
                className={`rounded-xl p-3 ${
                  evaluation.status === "Irrigation Required"
                    ? "bg-white/10"
                    : "bg-white border border-black/10"
                }`}
              >
                <p
                  className={`text-[11px] font-medium ${
                    evaluation.status === "Irrigation Required" ? "text-[#A7F3D0]" : "text-[#5E7263]"
                  }`}
                >
                  Total Volume
                </p>
                <p className="font-display text-xl font-bold mt-0.5 tabular-nums">
                  {evaluation.totalLitres.toLocaleString()} L
                </p>
              </div>
              <div
                className={`rounded-xl p-3 ${
                  evaluation.status === "Irrigation Required"
                    ? "bg-white/10"
                    : "bg-white border border-black/10"
                }`}
              >
                <p
                  className={`text-[11px] font-medium inline-flex items-center gap-1 ${
                    evaluation.status === "Irrigation Required" ? "text-[#A7F3D0]" : "text-[#5E7263]"
                  }`}
                >
                  <Timer className="w-3 h-3" />
                  <span>Drip Time</span>
                </p>
                <p className="font-display text-xl font-bold mt-0.5 tabular-nums">
                  {evaluation.dripRuntimeMinutes} min
                </p>
              </div>
            </div>

            {evaluation.scheduledOverrideNote && (
              <div
                className={`rounded-xl p-3 text-xs ${
                  evaluation.status === "Irrigation Required"
                    ? "bg-white/10 text-[#ECFDF5]"
                    : "bg-white/80 text-[#334438] border border-black/10"
                }`}
              >
                {evaluation.scheduledOverrideNote}
              </div>
            )}
          </div>

          {/* Transparent Evidence Breakdown (Observed Field vs Upcoming Forecast) */}
          <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-3">
            <div className="w-full h-44 rounded-xl overflow-hidden bg-[#EFF7F0] border border-[#DCE8DC]">
              <SmartImage
                src="/assets/images/smart_irrigation_drip_1796187733292.jpg"
                alt="Precision drip irrigation lines along crop rows"
                fallbackTitle="Smart Irrigation Guide"
                sizes="(max-width: 1024px) 100vw, 50vw"
                className="w-full h-full object-cover"
              />
            </div>
            <h3 className="font-display text-base font-bold text-[#0F1F14]">
              Why This Decision Was Made
            </h3>
            <div className="space-y-2 text-xs">
              <div className="rounded-xl bg-[#F4F9F4] border border-[#DCE8DC] p-3">
                <p className="font-semibold text-[#14532D] flex items-center gap-1.5">
                  <Waves className="w-3.5 h-3.5 text-[#16A34A]" />
                  <span>Actual Field Condition (Observed Rain &amp; Soil Moisture)</span>
                </p>
                <p className="text-[#334438] mt-1">{evaluation.fieldMoistureSummary}</p>
              </div>

              <div className="rounded-xl bg-[#FAFDFA] border border-[#E2ECE2] p-3">
                <p className="font-semibold text-[#14532D] flex items-center gap-1.5">
                  <CloudRain className="w-3.5 h-3.5 text-[#0284C7]" />
                  <span>Upcoming Weather Forecast (Not Yet Received in Field)</span>
                </p>
                <p className="text-[#334438] mt-1">{evaluation.forecastSummary}</p>
              </div>
            </div>

            <div className="pt-2">
              <p className="text-xs font-semibold text-[#14532D] mb-1.5">Recommended Field Actions</p>
              <ul className="space-y-1.5 text-xs text-[#334438]">
                {evaluation.actionSteps.map((step) => (
                  <li key={step} className="flex items-start gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0 mt-0.5" />
                    <span>{step}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      </div>

      {/* Farmer Manual Rainfall & Irrigation Observation Log */}
      <section className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-5">
        <div>
          <h2 className="font-display text-lg font-bold text-[#0F1F14]">
            Log Field Rainfall &amp; Irrigation Observation
          </h2>
          <p className="text-xs text-[#4B5E50] mt-0.5">
            Record rain fallen on your plot or water actually applied today to build accurate irrigation history.
          </p>
        </div>

        <form onSubmit={handleSaveObservation} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <label htmlFor="obs-litres" className="block text-xs font-semibold text-[#334438] mb-1">
              Irrigation Applied Today (Litres)
            </label>
            <input
              id="obs-litres"
              type="number"
              min="0"
              step="100"
              value={irrigationAppliedLitres}
              onChange={(e) => setIrrigationAppliedLitres(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono tabular-nums min-h-[44px]"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="obs-note" className="block text-xs font-semibold text-[#334438] mb-1">
              Field Observation Notes (optional)
            </label>
            <input
              id="obs-note"
              type="text"
              placeholder="e.g., Heavy evening shower in north plot, opened bund outlet"
              value={observationNote}
              onChange={(e) => setObservationNote(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
            />
          </div>

          <button
            type="submit"
            disabled={savingObs}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-sm font-semibold min-h-[44px]"
          >
            <PlusCircle className="w-4 h-4" />
            <span>{savingObs ? "Saving..." : "Record Observation"}</span>
          </button>
        </form>

        {obsNotice && (
          <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-2.5 text-xs font-medium text-[#166534] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{obsNotice}</span>
          </div>
        )}

        {observations.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-[#E2ECE2]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F7FAF7] text-[#14532D]">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Date</th>
                  <th className="px-4 py-2.5 font-semibold">Crop &amp; Stage</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Observed Rain</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Moisture</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Irrigated</th>
                  <th className="px-4 py-2.5 font-semibold">Status &amp; Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF4EE]">
                {observations.slice(0, 8).map((obs) => (
                  <tr key={obs.id} className="hover:bg-[#FAFDFA]">
                    <td className="px-4 py-2.5 font-mono text-[#0F1F14]">{obs.observedAt}</td>
                    <td className="px-4 py-2.5">
                      <span className="font-semibold text-[#0F1F14]">{obs.cropName}</span>
                      <span className="block text-[11px] text-[#5E7263]">{obs.growthStage}</span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                      {obs.observedRainfallMm} mm
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                      {obs.soilMoisturePct}%
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                      {obs.irrigationAppliedLitres.toLocaleString()} L
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="font-semibold text-[#14532D]">{obs.recommendationStatus}</span>
                      {obs.notes && (
                        <span className="block text-[11px] text-[#4B5E50]">{obs.notes}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-start gap-2 text-[11px] text-[#5E7263] pt-1">
          <AlertTriangle className="w-3.5 h-3.5 text-[#D97706] shrink-0 mt-0.5" />
          <span>
            Always inspect top 5–8 cm soil moisture by hand before starting pumps after localized village showers.
          </span>
        </div>
      </section>
    </div>
  );
}

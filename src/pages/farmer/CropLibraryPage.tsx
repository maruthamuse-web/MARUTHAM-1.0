import {
  Calculator,
  CheckCircle2,
  CloudSun,
  Droplets,
  ExternalLink,
  Info,
  Layers,
  MapPin,
  Search,
  Sprout,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { PageHeader } from "../../components/PageHeader";
import { SmartImage } from "../../components/SmartImage";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import {
  findDistrictGeo,
  getDistrictsForState,
  INDIAN_SOIL_TYPES,
  INDIAN_STATES,
  inferCurrentAgriSeason,
  IRRIGATION_AVAILABILITY_OPTIONS,
} from "../../data/indiaLocations";
import {
  subscribeDistrictCropMappings,
  subscribeStateCropMappings,
} from "../../services/cropCalendarService";
import { subscribeCrops } from "../../services/firestoreService";
import {
  subscribeCropCatalog,
  subscribeCropRecommendations,
} from "../../services/personalizedFirestoreService";
import { cacheOfflineRecords, readOfflineCachedRecords } from "../../services/offlineDb";
import { evaluateDistrictCropRecommendations } from "../../services/recommendationEngine";
import type {
  CropCatalogItem,
  CropInfo,
  CropRecommendationRule,
  DistrictCropMapping,
  StateCropMapping,
} from "../../types/marutham";

export function CropLibraryPage() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [catalog, setCatalog] = useState<CropCatalogItem[]>([]);
  const [rules, setRules] = useState<CropRecommendationRule[]>([]);
  const [stateMappings, setStateMappings] = useState<StateCropMapping[]>([]);
  const [districtMappings, setDistrictMappings] = useState<DistrictCropMapping[]>([]);
  const [legacyCrops, setLegacyCrops] = useState<CropInfo[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);

  const [selectedState, setSelectedState] = useState(
    user?.state && INDIAN_STATES.includes(user.state) ? user.state : "Karnataka"
  );
  const [selectedDistrict, setSelectedDistrict] = useState(
    user?.district || getDistrictsForState("Karnataka")[1].name
  );
  const [seasonFilter, setSeasonFilter] = useState<"Kharif" | "Rabi" | "Zaid" | "All">(() =>
    inferCurrentAgriSeason()
  );
  const [soilFilter, setSoilFilter] = useState(user?.soilType || INDIAN_SOIL_TYPES[0]);
  const [waterFilter, setWaterFilter] = useState(
    user?.irrigationAvailability || IRRIGATION_AVAILABILITY_OPTIONS[5]
  );

  const [liveWeather, setLiveWeather] = useState<{
    tempC: number | null;
    humidity: number | null;
    rainMm7Day: number | null;
  }>({ tempC: null, humidity: null, rainMm7Day: null });

  const [estCropId, setEstCropId] = useState("");
  const [estAcres, setEstAcres] = useState(String(user?.farmSizeAcres && user.farmSizeAcres > 0 ? user.farmSizeAcres : 2.5));
  const [estMandiPrice, setEstMandiPrice] = useState("2400");
  const [estInputCostPerAcre, setEstInputCostPerAcre] = useState("18500");

  // Sync defaults automatically when farmer logs in or edits profile
  useEffect(() => {
    if (!user?.state || !INDIAN_STATES.includes(user.state)) return;
    setSelectedState(user.state);
    const districts = getDistrictsForState(user.state);
    const matchedDist =
      user.district && districts.some((d) => d.name === user.district)
        ? user.district
        : districts[0]?.name || "";
    setSelectedDistrict(matchedDist);
    if (user.soilType) setSoilFilter(user.soilType);
    if (user.irrigationAvailability) setWaterFilter(user.irrigationAvailability);
  }, [user]);

  useEffect(() => {
    void readOfflineCachedRecords<CropCatalogItem>("cropGuides").then((cached) => {
      if (cached.length > 0 && !navigator.onLine) {
        setCatalog((prev) => (prev.length === 0 ? cached : prev));
        setLoading(false);
      }
    });
    const unsubCat = subscribeCropCatalog(
      (rows) => {
        setCatalog(rows);
        setLoading(false);
        if (rows.length > 0 && navigator.onLine) {
          void cacheOfflineRecords("cropGuides", rows.slice(0, 200));
        }
      },
      () => setLoading(false)
    );
    const unsubRec = subscribeCropRecommendations(setRules);
    const unsubStates = subscribeStateCropMappings(setStateMappings);
    const unsubDists = subscribeDistrictCropMappings(setDistrictMappings);
    const unsubLegacy = subscribeCrops(setLegacyCrops);
    return () => {
      unsubCat();
      unsubRec();
      unsubStates();
      unsubDists();
      unsubLegacy();
    };
  }, []);

  const geo = useMemo(
    () => findDistrictGeo(selectedState, selectedDistrict),
    [selectedState, selectedDistrict]
  );

  // Fetch live meteorological context for the chosen district
  useEffect(() => {
    let active = true;
    const fetchLocalConditions = async () => {
      try {
        const res = await fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${geo.lat}&longitude=${geo.lon}&current=temperature_2m,relative_humidity_2m&daily=precipitation_sum&timezone=auto`
        );
        if (!res.ok) return;
        const data = await res.json();
        const rainTotal = Array.isArray(data.daily?.precipitation_sum)
          ? (data.daily.precipitation_sum as number[])
              .slice(0, 7)
              .reduce((a, b) => a + (Number(b) || 0), 0)
          : null;
        if (active) {
          setLiveWeather({
            tempC: typeof data.current?.temperature_2m === "number" ? data.current.temperature_2m : null,
            humidity:
              typeof data.current?.relative_humidity_2m === "number"
                ? data.current.relative_humidity_2m
                : null,
            rainMm7Day: rainTotal,
          });
        }
      } catch {
        // non-blocking weather enrichment
      }
    };
    void fetchLocalConditions();
    return () => {
      active = false;
    };
  }, [geo.lat, geo.lon]);

  const evaluated = useMemo(() => {
    const list = evaluateDistrictCropRecommendations(
      {
        state: selectedState,
        district: selectedDistrict,
        season: seasonFilter,
        soilType: soilFilter,
        irrigationAvailability: waterFilter,
        liveTempC: liveWeather.tempC,
        liveHumidity: liveWeather.humidity,
        liveRainMm7Day: liveWeather.rainMm7Day,
      },
      catalog,
      rules,
      districtMappings,
      stateMappings
    );

    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (item) =>
        item.crop.cropName.toLowerCase().includes(q) ||
        item.crop.category.toLowerCase().includes(q) ||
        item.whySuitable.some((w) => w.toLowerCase().includes(q))
    );
  }, [
    selectedState,
    selectedDistrict,
    seasonFilter,
    soilFilter,
    waterFilter,
    liveWeather,
    catalog,
    rules,
    districtMappings,
    stateMappings,
    search,
  ]);

  const districts = getDistrictsForState(selectedState);

  const selectedEstimatorCrop = useMemo(() => {
    if (catalog.length === 0) return null;
    return catalog.find((c) => c.id === estCropId) || evaluated[0]?.crop || catalog[0];
  }, [catalog, estCropId, evaluated]);

  const yieldEstimate = useMemo(() => {
    const acres = Math.max(0.25, Math.min(1000, Number(estAcres) || 1));
    const pricePerQuintal = Math.max(100, Number(estMandiPrice) || 2400);
    const inputCostPerAcre = Math.max(0, Number(estInputCostPerAcre) || 18500);
    const cat = (selectedEstimatorCrop?.category || "").toLowerCase();

    let baseQuintalsPerAcre = 16;
    if (cat.includes("sugarcane") || cat.includes("sugar")) baseQuintalsPerAcre = 320;
    else if (cat.includes("vegetable") || cat.includes("tuber") || cat.includes("horticulture")) baseQuintalsPerAcre = 65;
    else if (cat.includes("fruit")) baseQuintalsPerAcre = 55;
    else if (cat.includes("spice")) baseQuintalsPerAcre = 14;
    else if (cat.includes("pulse") || cat.includes("oilseed")) baseQuintalsPerAcre = 8;
    else if (cat.includes("millet")) baseQuintalsPerAcre = 10;
    else if (cat.includes("cereal") || cat.includes("grain")) baseQuintalsPerAcre = 20;

    const waterFactor =
      waterFilter.toLowerCase().includes("drip") || waterFilter.toLowerCase().includes("canal")
        ? 1.12
        : waterFilter.toLowerCase().includes("rainfed")
        ? 0.85
        : 1.0;

    const expectedQuintals = Number((acres * baseQuintalsPerAcre * waterFactor).toFixed(1));
    const conservativeQuintals = Number((expectedQuintals * 0.85).toFixed(1));
    const grossRevenue = Math.round(expectedQuintals * pricePerQuintal);
    const totalInputCost = Math.round(acres * inputCostPerAcre);
    const estimatedNetMargin = grossRevenue - totalInputCost;

    return {
      acres,
      expectedQuintals,
      conservativeQuintals,
      grossRevenue,
      totalInputCost,
      estimatedNetMargin,
    };
  }, [estAcres, estMandiPrice, estInputCostPerAcre, selectedEstimatorCrop, waterFilter]);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
      <PageHeader
        title={t("cropLibrary.title")}
        subtitle={t("cropLibrary.subtitle")}
      />

      {/* Interactive Location + Agro-Climatic Filter Panel */}
      <section className="rounded-2xl border border-[#DCE8DC] bg-white p-5 mb-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-xs font-semibold text-[#4B5E50] mb-1">{t("common.state")}</label>
            <select
              value={selectedState}
              onChange={(e) => {
                const nextState = e.target.value;
                setSelectedState(nextState);
                const firstDist = getDistrictsForState(nextState)[0]?.name || "";
                setSelectedDistrict(firstDist);
              }}
              className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
            >
              {INDIAN_STATES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#4B5E50] mb-1">{t("common.district")}</label>
            <select
              value={selectedDistrict}
              onChange={(e) => setSelectedDistrict(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
            >
              {districts.map((d) => (
                <option key={d.name} value={d.name}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#4B5E50] mb-1">{t("common.season")}</label>
            <select
              value={seasonFilter}
              onChange={(e) =>
                setSeasonFilter(e.target.value as "Kharif" | "Rabi" | "Zaid" | "All")
              }
              className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
            >
              <option value="Kharif">Kharif (Jun – Oct)</option>
              <option value="Rabi">Rabi (Nov – Feb)</option>
              <option value="Zaid">Zaid / Summer (Mar – May)</option>
              <option value="All">All Seasons / Perennial</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#4B5E50] mb-1">Soil Type</label>
            <select
              value={soilFilter}
              onChange={(e) => setSoilFilter(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
            >
              {INDIAN_SOIL_TYPES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#4B5E50] mb-1">Water Availability</label>
            <select
              value={waterFilter}
              onChange={(e) => setWaterFilter(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
            >
              {IRRIGATION_AVAILABILITY_OPTIONS.map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Agro-Climatic & Live Weather Context Strip */}
        <div className="rounded-xl bg-[#F4F9F4] border border-[#DCE8DC] p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#334438]">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#14532D]">
              <MapPin className="w-4 h-4 text-[#16A34A]" />
              {geo.name}, {geo.state} · {geo.agroClimaticZone}
            </span>
            <span className="inline-flex items-center gap-1">
              <Droplets className="w-3.5 h-3.5 text-[#16A34A]" />
              Typical Annual Rainfall: ~{geo.typicalAnnualRainfallMm} mm
            </span>
            <span className="inline-flex items-center gap-1">
              <Layers className="w-3.5 h-3.5 text-[#16A34A]" />
              Soils: {geo.dominantSoils.join(", ")}
            </span>
          </div>
          {liveWeather.tempC !== null && (
            <span className="inline-flex items-center gap-1.5 font-mono text-[#14532D] font-semibold">
              <CloudSun className="w-4 h-4 text-[#16A34A]" />
              Live: {liveWeather.tempC}°C · {liveWeather.humidity}% RH · 7d Rain{" "}
              {liveWeather.rainMm7Day?.toFixed(1) ?? "0"} mm
            </span>
          )}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-[#5E7263] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter crops by name, category, or suitability notes..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
          />
        </div>
      </section>

      <div className="mb-5 rounded-xl border border-[#DCE8DC] bg-white px-4 py-3 text-xs text-[#4B5E50] flex items-center gap-2">
        <Info className="w-4 h-4 text-[#16A34A] shrink-0" />
        <span>
          Suitability assessments consider local agro-climatic patterns, soil, water access, and weather conditions. Harvest output and market prices depend on seasonal weather and local field management; consult your nearest Krishi Vigyan Kendra before sowing new varieties.
        </span>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-8 text-sm text-[#4B5E50]">
          {t("common.loading")}
        </div>
      ) : evaluated.length === 0 ? (
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-8 text-sm text-[#4B5E50]">
          {t("common.noData")}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {evaluated.map(({ crop, suitabilityBand, suitabilityScore, whySuitable, cautionNotes }) => (
            <article
              key={crop.id}
              className="rounded-2xl border border-[#DCE8DC] bg-white overflow-hidden flex flex-col"
            >
              <div className="aspect-[16/9] bg-[#EAF5EC] relative overflow-hidden">
                <SmartImage
                  src={crop.imageUrl || "/assets/images/hero_marutham_field_1796187732251.jpg"}
                  alt={crop.cropName}
                  fallbackTitle={crop.cropName}
                  sizes="(max-width: 768px) 100vw, 50vw"
                  className="w-full h-full object-cover"
                />
                <div className="absolute top-3 left-3 flex items-center gap-2">
                  <span
                    className={`px-3 py-1 rounded-lg text-xs font-semibold shadow-sm ${
                      suitabilityBand === "High Suitability"
                        ? "bg-[#14532D] text-white"
                        : suitabilityBand === "Moderate Suitability"
                        ? "bg-white text-[#14532D]"
                        : "bg-[#FEF3C7] text-[#92400E]"
                    }`}
                  >
                    {suitabilityBand} ({suitabilityScore}/100)
                  </span>
                </div>
              </div>

              <div className="p-6 space-y-4 flex-1 flex flex-col justify-between">
                <div className="space-y-3">
                  <div>
                    <p className="text-xs font-semibold text-[#166534]">
                      {crop.category} · Sowing: {crop.suitableSeasons.join(", ")} ·{" "}
                      {crop.growingDurationDays} days
                    </p>
                    <h2 className="font-display text-xl font-bold text-[#0F1F14] mt-0.5">
                      {crop.cropName}
                    </h2>
                    {crop.scientificName && (
                      <p className="text-xs italic text-[#5E7263]">{crop.scientificName}</p>
                    )}
                  </div>

                  {/* Why It Is Suitable */}
                  <div className="rounded-xl bg-[#F4F9F4] p-3.5 space-y-1.5">
                    <p className="text-xs font-bold text-[#14532D] flex items-center gap-1.5">
                      <Sprout className="w-3.5 h-3.5 text-[#16A34A]" />
                      <span>Why it is suitable for {selectedDistrict}, {selectedState}</span>
                    </p>
                    <ul className="space-y-1 text-xs text-[#334438]">
                      {whySuitable.map((reason, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0 mt-0.5" />
                          <span>{reason}</span>
                        </li>
                      ))}
                    </ul>
                    {cautionNotes.length > 0 && (
                      <div className="pt-1.5 mt-1.5 border-t border-[#DCE8DC] space-y-1 text-xs text-[#92400E]">
                        {cautionNotes.map((note, idx) => (
                          <p key={idx}>Note: {note}</p>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-2 text-xs text-[#334438]">
                    <p>
                      <strong className="text-[#0F1F14]">Soil Requirements: </strong>
                      {crop.soilRequirements}
                    </p>
                    <p>
                      <strong className="text-[#0F1F14]">Water Requirements: </strong>
                      {crop.waterRequirements}
                    </p>
                    <p>
                      <strong className="text-[#0F1F14]">Cultivation Guidance: </strong>
                      {crop.cultivationGuidance}
                    </p>
                    {crop.fertilizerGuidance && (
                      <p>
                        <strong className="text-[#0F1F14]">Nutrient Advice: </strong>
                        {crop.fertilizerGuidance}
                      </p>
                    )}
                    {(crop.rainfallRange || crop.temperatureRange || crop.sowingMonths) && (
                      <p className="text-[11px] text-[#4B5E50]">
                        {crop.rainfallRange ? `Rain: ${crop.rainfallRange}` : ""}
                        {crop.temperatureRange ? ` · Temp: ${crop.temperatureRange}` : ""}
                        {crop.sowingMonths ? ` · Sowing Window: ${crop.sowingMonths}` : ""}
                      </p>
                    )}
                    {crop.localNames && Object.keys(crop.localNames).length > 0 && (
                      <p className="text-[11px] text-[#5E7263]">
                        Regional Names:{" "}
                        {Object.entries(crop.localNames)
                          .slice(0, 4)
                          .map(([k, v]) => `${k}: ${v}`)
                          .join(" · ")}
                      </p>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-[#EEF4EE] flex flex-wrap items-center justify-between gap-2">
                  {crop.officialResourceUrl ? (
                    <a
                      href={crop.officialResourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#14532D] hover:underline"
                    >
                      <span>{crop.officialSource || crop.officialResourceName || "Official ICAR Resource"}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  ) : (
                    <span className="text-[11px] text-[#5E7263]">
                      {crop.officialSource || "ICAR / State Agri University"}
                      {crop.lastVerifiedDate ? ` · Verified ${crop.lastVerifiedDate}` : ""}
                    </span>
                  )}
                  <Link
                    to="/crop-calendar"
                    className="text-xs font-semibold text-[#166534] hover:underline"
                  >
                    Schedule in Crop Calendar →
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Additional Admin-Published Reference Guides */}
      {legacyCrops.length > 0 && (
        <section className="mt-10 space-y-4">
          <h2 className="font-display text-lg font-bold text-[#0F1F14]">
            Additional Field Guides Published by Agronomy Admins
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {legacyCrops.map((c) => (
              <div key={c.id} className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-2">
                <p className="text-xs font-semibold text-[#166534]">
                  {c.season} · {c.durationDays} days
                </p>
                <h3 className="font-display text-lg font-bold text-[#0F1F14]">{c.cropName}</h3>
                <p className="text-xs text-[#4B5E50]">
                  Soil: {c.soilType} · Water: {c.waterRequirement}
                </p>
                <p className="text-xs text-[#334438]">{c.sowingGuide}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Crop Yield & Revenue Planning Estimator */}
      <section className="mt-10 rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Calculator className="w-5 h-5 text-[#14532D]" />
            <div>
              <h2 className="font-display text-lg font-bold text-[#0F1F14]">
                {t("expense.yieldHeading")}
              </h2>
              <p className="text-xs text-[#4B5E50]">
                Interactive planning estimate factoring your selected crop group, acreage, irrigation regime ({waterFilter}), and local mandi rate.
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-[#FEF3C7] text-[#92400E] text-[11px] font-semibold">
            Planning Estimate Only
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div>
            <label htmlFor="est-crop" className="block text-xs font-semibold text-[#4B5E50] mb-1">
              Crop
            </label>
            <select
              id="est-crop"
              value={selectedEstimatorCrop?.id || ""}
              onChange={(e) => setEstCropId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
            >
              {catalog.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.cropName} ({c.category})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="est-acres" className="block text-xs font-semibold text-[#4B5E50] mb-1">
              Cultivated Area (Acres)
            </label>
            <input
              id="est-acres"
              type="number"
              min="0.25"
              step="0.25"
              value={estAcres}
              onChange={(e) => setEstAcres(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
            />
          </div>

          <div>
            <label htmlFor="est-mandi" className="block text-xs font-semibold text-[#4B5E50] mb-1">
              Expected Mandi Price (₹ / Quintal)
            </label>
            <input
              id="est-mandi"
              type="number"
              min="100"
              step="50"
              value={estMandiPrice}
              onChange={(e) => setEstMandiPrice(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
            />
          </div>

          <div>
            <label htmlFor="est-cost" className="block text-xs font-semibold text-[#4B5E50] mb-1">
              Est. Input Cost (₹ / Acre)
            </label>
            <input
              id="est-cost"
              type="number"
              min="0"
              step="500"
              value={estInputCostPerAcre}
              onChange={(e) => setEstInputCostPerAcre(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
          <div className="rounded-xl bg-[#F4F9F4] border border-[#DCE8DC] p-4">
            <p className="text-[11px] font-semibold text-[#5E7263]">Estimated Harvest Band</p>
            <p className="text-xl font-display font-bold text-[#14532D] mt-1 font-mono tabular-nums">
              {yieldEstimate.conservativeQuintals} – {yieldEstimate.expectedQuintals} qtl
            </p>
            <p className="text-[11px] text-[#4B5E50] mt-0.5">Across {yieldEstimate.acres} acres</p>
          </div>

          <div className="rounded-xl bg-[#F4F9F4] border border-[#DCE8DC] p-4">
            <p className="text-[11px] font-semibold text-[#5E7263]">Projected Gross Revenue</p>
            <p className="text-xl font-display font-bold text-[#0F1F14] mt-1 font-mono tabular-nums">
              ₹{yieldEstimate.grossRevenue.toLocaleString("en-IN")}
            </p>
            <p className="text-[11px] text-[#4B5E50] mt-0.5">At ₹{Number(estMandiPrice || 0).toLocaleString("en-IN")}/qtl</p>
          </div>

          <div className="rounded-xl bg-[#F7FAF7] border border-[#DCE8DC] p-4">
            <p className="text-[11px] font-semibold text-[#5E7263]">Estimated Input Outlay</p>
            <p className="text-xl font-display font-bold text-[#0F1F14] mt-1 font-mono tabular-nums">
              ₹{yieldEstimate.totalInputCost.toLocaleString("en-IN")}
            </p>
            <p className="text-[11px] text-[#4B5E50] mt-0.5">Seed, fertilizer &amp; field operations</p>
          </div>

          <div className="rounded-xl bg-[#F4F9F4] border border-[#DCE8DC] p-4">
            <p className="text-[11px] font-semibold text-[#5E7263]">Estimated Net Margin</p>
            <p
              className={`text-xl font-display font-bold mt-1 font-mono tabular-nums ${
                yieldEstimate.estimatedNetMargin >= 0 ? "text-[#14532D]" : "text-[#991B1B]"
              }`}
            >
              ₹{yieldEstimate.estimatedNetMargin.toLocaleString("en-IN")}
            </p>
            <p className="text-[11px] text-[#4B5E50] mt-0.5">Actual yields vary with rainfall &amp; mandi arrivals</p>
          </div>
        </div>
      </section>
    </div>
  );
}

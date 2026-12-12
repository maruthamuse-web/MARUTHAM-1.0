import {
  AlertCircle,
  Bug,
  CalendarDays,
  CloudRain,
  Droplets,
  FlaskConical,
  Loader2,
  PackageCheck,
  RefreshCw,
  Scissors,
  Sprout,
  Sun,
  Tractor,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useLanguage } from "../../context/LanguageContext";
import {
  getStateCalendarDataset,
  type StateCalendarDatasetResponse,
  type StateCropCalendarEntry,
} from "../../data/stateCropCalendarDataset";
import { apiFetch } from "../../services/apiClient";
import { isSupabaseConfigured, supabase } from "../../services/supabaseClient";

interface DynamicStateCropCalendarProps {
  state: string;
  district: string;
  liveRain24hMm?: number | null;
  liveTempC?: number | null;
  onSelectCropForSchedule?: (cropName: string) => void;
}

export function DynamicStateCropCalendar({
  state,
  district,
  liveRain24hMm,
  liveTempC,
  onSelectCropForSchedule,
}: DynamicStateCropCalendarProps) {
  const { t } = useLanguage();
  const [seasonFilter, setSeasonFilter] = useState<"All" | "Kharif" | "Rabi" | "Zaid" | "Perennial">("All");
  const [dataset, setDataset] = useState<StateCalendarDatasetResponse | null>(null);
  const [selectedEntryId, setSelectedEntryId] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadStateCalendar = async () => {
    setLoading(true);
    setError(null);
    try {
      // 1. Try querying relational Supabase tables directly when configured & populated
      if (isSupabaseConfigured && supabase) {
        try {
          const { data: stateRow } = await supabase
            .from("states")
            .select("*")
            .ilike("name", state)
            .maybeSingle();

          if (stateRow?.id) {
            const { data: entries } = await supabase
              .from("crop_calendar_entries")
              .select("*, crops(crop_name), districts(name)")
              .eq("state_id", stateRow.id);

            if (Array.isArray(entries) && entries.length > 0) {
              const baseMeta = getStateCalendarDataset({ state, district, seasonFilter: "All" });
              const mappedEntries: StateCropCalendarEntry[] = entries
                .filter((row: Record<string, unknown>) => {
                  const distObj = row.districts as { name?: string } | null;
                  if (distObj?.name && district && distObj.name.toLowerCase() !== district.toLowerCase()) {
                    return false;
                  }
                  if (seasonFilter !== "All" && String(row.season || "") !== seasonFilter) {
                    return false;
                  }
                  return true;
                })
                .map((row: Record<string, unknown>) => {
                  const cropObj = row.crops as { crop_name?: string } | null;
                  const distObj = row.districts as { name?: string } | null;
                  return {
                    id: String(row.id),
                    state: stateRow.name,
                    district: distObj?.name || district || null,
                    cropName: cropObj?.crop_name || "Regional Crop",
                    season: (row.season as StateCropCalendarEntry["season"]) || "Kharif",
                    bestSowingPeriod: String(row.best_sowing_period || ""),
                    landPreparation: String(row.land_preparation || ""),
                    seedSelection: String(row.seed_selection || ""),
                    sowingTransplanting: String(row.sowing_transplanting || ""),
                    fertilizerStages: String(row.fertilizer_stages || ""),
                    irrigationSchedule: String(row.irrigation_schedule || ""),
                    weedManagement: String(row.weed_management || ""),
                    pestDiseaseMonitoring: String(row.pest_disease_monitoring || ""),
                    harvestingPeriod: String(row.harvesting_period || ""),
                    postHarvestGuidance: String(row.post_harvest_guidance || ""),
                    monthlyActivities: Array.isArray(row.monthly_schedule)
                      ? (row.monthly_schedule as Array<{ month: string; activities: string }>)
                      : [],
                    growthStageReminders: Array.isArray(row.growth_stage_reminders)
                      ? (row.growth_stage_reminders as string[])
                      : [],
                    weatherAdjustments: String(row.weather_adjustments || ""),
                    officialSource: String(row.official_source || baseMeta.officialSource),
                    verifiedDate: String(row.verified_date || "2026-11-01"),
                  };
                });

              if (mappedEntries.length > 0) {
                setDataset({
                  ...baseMeta,
                  officialSource: `${baseMeta.officialSource} (Supabase Relational DB)`,
                  entries: mappedEntries,
                });
                setSelectedEntryId(mappedEntries[0].id);
                setLoading(false);
                return;
              }
            }
          }
        } catch {
          // Fall through cleanly to backend API / verified state dataset
        }
      }

      // 2. Fetch dynamically from backend endpoint for state + district + season
      const res = await apiFetch<StateCalendarDatasetResponse>(
        `/api/crop-calendar/state-data?state=${encodeURIComponent(
          state
        )}&district=${encodeURIComponent(district)}&season=${encodeURIComponent(seasonFilter)}`
      );
      setDataset(res);
      setSelectedEntryId(res.entries[0]?.id || "");
    } catch {
      // 3. Deterministic local fallback from structured dataset (never stale state)
      try {
        const local = getStateCalendarDataset({
          state,
          district,
          seasonFilter: seasonFilter === "All" ? undefined : seasonFilter,
        });
        setDataset(local);
        setSelectedEntryId(local.entries[0]?.id || "");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load crop calendar for this state.");
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStateCalendar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, district, seasonFilter]);

  const activeEntry = useMemo(() => {
    if (!dataset || dataset.entries.length === 0) return null;
    return dataset.entries.find((e) => e.id === selectedEntryId) || dataset.entries[0];
  }, [dataset, selectedEntryId]);

  const liveWeatherNote = useMemo(() => {
    if (typeof liveRain24hMm === "number" && liveRain24hMm >= 15) {
      return `Live Weather Alert (${district}): ${liveRain24hMm.toFixed(
        1
      )} mm rain forecast — postpone dry sowing, chemical sprays, and nitrogen top-dressing; check drainage bunds.`;
    }
    if (typeof liveTempC === "number" && liveTempC >= 37) {
      return `Heat Advisory (${district}, ${liveTempC.toFixed(
        0
      )}°C): Schedule light morning irrigation and organic mulching to protect flowering/pollination.`;
    }
    return null;
  }, [district, liveRain24hMm, liveTempC]);

  return (
    <section
      className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-5"
      aria-label="Dynamic State and District Crop Guide"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#EEF4EE] pb-4">
        <div>
          <p className="text-xs font-semibold text-[#166534]">
            State-Wise Regional Agronomy Guide · {district}, {state}
          </p>
          <h2 className="font-display text-xl font-bold text-[#0F1F14] mt-0.5">
            {state} · {t("calendar.title")}
          </h2>
          {dataset && (
            <p className="text-xs text-[#4B5E50] mt-1">
              {dataset.agroClimaticZone} · {dataset.typicalAnnualRainfallMm} mm · {dataset.officialSource}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(["All", "Kharif", "Rabi", "Zaid", "Perennial"] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSeasonFilter(s)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold border min-h-[38px] transition-colors ${
                seasonFilter === s
                  ? "bg-[#14532D] border-[#14532D] text-white"
                  : "bg-[#FAFDFA] border-[#DCE8DC] text-[#334438] hover:border-[#16A34A]"
              }`}
            >
              {s === "All" ? t("common.all") : s}
            </button>
          ))}
        </div>
      </div>

      {liveWeatherNote && (
        <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-xs text-[#92400E] flex items-start gap-2">
          <CloudRain className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
          <span>{liveWeatherNote}</span>
        </div>
      )}

      {loading ? (
        <div className="py-12 flex items-center justify-center gap-2 text-sm text-[#4B5E50]">
          <Loader2 className="w-5 h-5 animate-spin text-[#16A34A]" />
          <span>{t("common.loading")}</span>
        </div>
      ) : error ? (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-5 flex flex-wrap items-center justify-between gap-3 text-sm text-[#991B1B]">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </span>
          <button
            type="button"
            onClick={() => void loadStateCalendar()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#FECACA] text-xs font-semibold"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {t("common.retry")}
          </button>
        </div>
      ) : !dataset || dataset.entries.length === 0 ? (
        <div className="rounded-xl border border-[#E2ECE2] bg-[#FAFDFA] p-6 text-center space-y-2">
          <p className="text-sm font-semibold text-[#14532D]">
            No crops listed for {seasonFilter} season in {district}, {state}.
          </p>
          <p className="text-xs text-[#4B5E50]">
            Switch to &quot;All Seasons&quot; to inspect Kharif, Rabi, or Perennial schedules recommended for {state}.
          </p>
          <button
            type="button"
            onClick={() => setSeasonFilter("All")}
            className="px-4 py-2 rounded-xl bg-[#14532D] text-white text-xs font-semibold min-h-[38px]"
          >
            Show All Seasons for {state}
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* State & District Seasonal Summary */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl bg-[#F4F9F4] border border-[#DCE8DC] p-3.5">
              <p className="font-bold text-[#14532D]">{state} Seasonal Pattern</p>
              <p className="text-[#334438] mt-1 leading-relaxed">{dataset.seasonsSummary}</p>
            </div>
            <div className="rounded-xl bg-[#F4F9F4] border border-[#DCE8DC] p-3.5">
              <p className="font-bold text-[#14532D]">{district} Agro-Climatic Context</p>
              <p className="text-[#334438] mt-1 leading-relaxed">{dataset.agroClimaticSummary}</p>
            </div>
          </div>

          {/* Crop Picker Strip strictly scoped to this State & District */}
          <div>
            <p className="text-xs font-semibold text-[#4B5E50] mb-2">
              Select a Regional Crop for {district}, {state} ({dataset.entries.length} seasonal guides):
            </p>
            <div className="flex flex-wrap gap-2">
              {dataset.entries.map((entry) => {
                const selected = activeEntry?.id === entry.id;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => setSelectedEntryId(entry.id)}
                    className={`px-3.5 py-2 rounded-xl border text-left transition-colors min-h-[44px] ${
                      selected
                        ? "border-[#14532D] bg-[#14532D] text-white"
                        : "border-[#DCE8DC] bg-[#FAFDFA] text-[#0F1F14] hover:border-[#16A34A]"
                    }`}
                  >
                    <span className="block text-xs font-bold">{entry.cropName}</span>
                    <span
                      className={`block text-[10px] ${
                        selected ? "text-[#A7F3D0]" : "text-[#5E7263]"
                      }`}
                    >
                      {entry.season}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Crop Complete 10-Point Cultivation Guide */}
          {activeEntry && (
            <div className="rounded-2xl border border-[#DCE8DC] bg-[#FAFDFA] p-5 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2ECE2] pb-4">
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#166534]">
                    <Sun className="w-4 h-4 text-[#16A34A]" />
                    <span>
                      {activeEntry.state} · {activeEntry.season} Season
                    </span>
                  </div>
                  <h3 className="font-display text-xl font-bold text-[#0F1F14] mt-1">
                    {activeEntry.cropName} — Complete Package of Practices
                  </h3>
                  <p className="text-xs text-[#5E7263] mt-0.5">
                    Source: {activeEntry.officialSource} · Verified {activeEntry.verifiedDate}
                  </p>
                </div>

                {onSelectCropForSchedule && (
                  <button
                    type="button"
                    onClick={() => onSelectCropForSchedule(activeEntry.cropName)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-xs font-semibold min-h-[42px] shrink-0"
                  >
                    <CalendarDays className="w-4 h-4" />
                    <span>Auto-Schedule {activeEntry.cropName}</span>
                  </button>
                )}
              </div>

              {/* All 10 Required Cultivation Guidance Details */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs">
                <DetailCard
                  icon={<CalendarDays className="w-4 h-4 text-[#16A34A]" />}
                  label="1. Best Sowing Period"
                  body={activeEntry.bestSowingPeriod}
                />
                <DetailCard
                  icon={<Tractor className="w-4 h-4 text-[#D97706]" />}
                  label="2. Land Preparation"
                  body={activeEntry.landPreparation}
                />
                <DetailCard
                  icon={<Sprout className="w-4 h-4 text-[#16A34A]" />}
                  label="3. Seed Selection & Treatment"
                  body={activeEntry.seedSelection}
                />
                <DetailCard
                  icon={<Sprout className="w-4 h-4 text-[#059669]" />}
                  label="4. Sowing / Transplanting"
                  body={activeEntry.sowingTransplanting}
                />
                <DetailCard
                  icon={<FlaskConical className="w-4 h-4 text-[#7C3AED]" />}
                  label="5. Fertilizer Application Stages"
                  body={activeEntry.fertilizerStages}
                />
                <DetailCard
                  icon={<Droplets className="w-4 h-4 text-[#0284C7]" />}
                  label="6. Irrigation Schedule"
                  body={activeEntry.irrigationSchedule}
                />
                <DetailCard
                  icon={<Scissors className="w-4 h-4 text-[#CA8A04]" />}
                  label="7. Weed Management"
                  body={activeEntry.weedManagement}
                />
                <DetailCard
                  icon={<Bug className="w-4 h-4 text-[#DC2626]" />}
                  label="8. Pest & Disease Monitoring"
                  body={activeEntry.pestDiseaseMonitoring}
                />
                <DetailCard
                  icon={<Sun className="w-4 h-4 text-[#EA580C]" />}
                  label="9. Harvesting Period"
                  body={activeEntry.harvestingPeriod}
                />
                <DetailCard
                  icon={<PackageCheck className="w-4 h-4 text-[#14532D]" />}
                  label="10. Post-Harvest Guidance"
                  body={activeEntry.postHarvestGuidance}
                />
              </div>

              {/* Monthly Breakdown + Reminders + Weather Adjustments */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-2">
                <div className="lg:col-span-2 rounded-xl border border-[#DCE8DC] bg-white p-4 space-y-2.5">
                  <p className="text-xs font-bold text-[#14532D]">Monthly Crop Calendar Breakdown</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {activeEntry.monthlyActivities.map((m) => (
                      <div key={m.month} className="rounded-lg bg-[#F7FAF7] p-2.5 text-xs">
                        <p className="font-bold text-[#0F1F14]">{m.month}</p>
                        <p className="text-[#4B5E50] mt-0.5">{m.activities}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-[#DCE8DC] bg-white p-4 space-y-3 text-xs">
                  <div>
                    <p className="font-bold text-[#14532D] mb-1">Growth-Stage Reminders</p>
                    <ul className="space-y-1 text-[#334438]">
                      {activeEntry.growthStageReminders.map((r) => (
                        <li key={r}>• {r}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="pt-2 border-t border-[#EEF4EE]">
                    <p className="font-bold text-[#92400E] mb-1">Weather-Based Adjustment</p>
                    <p className="text-[#4B5E50] leading-relaxed">{activeEntry.weatherAdjustments}</p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function DetailCard({
  icon,
  label,
  body,
}: {
  icon: React.ReactNode;
  label: string;
  body: string;
}) {
  return (
    <div className="rounded-xl border border-[#DCE8DC] bg-white p-3.5 space-y-1.5">
      <p className="font-bold text-[#14532D] flex items-center gap-1.5">
        {icon}
        <span>{label}</span>
      </p>
      <p className="text-[#334438] leading-relaxed">{body}</p>
    </div>
  );
}

import { Droplets } from "lucide-react";
import { useMemo, useState } from "react";
import { PageHeader } from "../../components/PageHeader";

const CROP_WATER_MM: Record<string, Record<string, number>> = {
  Paddy: { Seedling: 4.5, Vegetative: 6.2, Flowering: 7.4, Maturity: 3.5 },
  Tomato: { Seedling: 2.8, Vegetative: 4.2, Flowering: 5.5, Maturity: 4.0 },
  Groundnut: { Seedling: 2.4, Vegetative: 3.8, Flowering: 4.9, Maturity: 3.0 },
  Turmeric: { Seedling: 3.0, Vegetative: 4.6, Flowering: 5.2, Maturity: 3.2 },
};

export function SmartIrrigationPage() {
  const [crop, setCrop] = useState("Tomato");
  const [stage, setStage] = useState("Flowering");
  const [acres, setAcres] = useState("1.5");
  const [soil, setSoil] = useState<"sandy" | "loam" | "clay">("loam");
  const [dripFlowLph, setDripFlowLph] = useState("4000");

  const plan = useMemo(() => {
    const areaAcres = Math.max(0.1, Number(acres) || 1);
    const baseMm = CROP_WATER_MM[crop]?.[stage] || 4.5;
    const soilFreqDays = soil === "sandy" ? 1 : soil === "loam" ? 2 : 3;
    // 1 mm over 1 acre (4046.86 m2) = 4047 litres
    const dailyLitres = Math.round(baseMm * 4047 * areaAcres);
    const perCycleLitres = dailyLitres * soilFreqDays;
    const flowRate = Math.max(500, Number(dripFlowLph) || 4000);
    const runtimeMinutes = Math.round((perCycleLitres / flowRate) * 60);

    return {
      dailyLitres,
      soilFreqDays,
      perCycleLitres,
      runtimeMinutes,
      tip:
        soil === "sandy"
          ? "Sandy soils drain quickly—irrigate in shorter daily pulses to avoid nutrient leaching."
          : soil === "clay"
          ? "Clay soils retain moisture longer—avoid waterlogging roots by spacing irrigation every 3 days."
          : "Irrigate early morning (6:00–9:00 AM) or late evening to minimize evaporation loss.",
    };
  }, [crop, stage, acres, soil, dripFlowLph]);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
      <PageHeader
        title="Smart Irrigation"
        subtitle="Calculate exact water volume and drip runtime duration based on crop stage, field acreage, and soil water-holding capacity."
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="irr-crop" className="block text-xs font-semibold mb-1">Crop</label>
              <select
                id="irr-crop"
                value={crop}
                onChange={(e) => setCrop(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
              >
                {Object.keys(CROP_WATER_MM).map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="irr-stage" className="block text-xs font-semibold mb-1">Growth Stage</label>
              <select
                id="irr-stage"
                value={stage}
                onChange={(e) => setStage(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
              >
                {["Seedling", "Vegetative", "Flowering", "Maturity"].map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="irr-acres" className="block text-xs font-semibold mb-1">Area (Acres)</label>
              <input
                id="irr-acres"
                type="number"
                step="0.25"
                value={acres}
                onChange={(e) => setAcres(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[44px]"
              />
            </div>
            <div>
              <label htmlFor="irr-flow" className="block text-xs font-semibold mb-1">Pump/Drip Flow (L/hr)</label>
              <input
                id="irr-flow"
                type="number"
                step="250"
                value={dripFlowLph}
                onChange={(e) => setDripFlowLph(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[44px]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1.5">Soil Texture</label>
            <div className="grid grid-cols-3 gap-2">
              {(["sandy", "loam", "clay"] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setSoil(st)}
                  className={`py-2.5 rounded-xl text-xs font-semibold capitalize min-h-[44px] ${
                    soil === st ? "bg-[#14532D] text-white" : "bg-[#F4F9F4] text-[#334438]"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 rounded-2xl border border-[#DCE8DC] bg-white overflow-hidden">
          <img
            src="/src/assets/images/smart_irrigation_drip_1796187733292.jpg"
            alt="Precision drip irrigation in crop field"
            referrerPolicy="no-referrer"
            className="w-full h-48 object-cover"
          />
          <div className="p-6 space-y-4">
            <div className="flex items-center gap-2 text-[#14532D]">
              <Droplets className="w-5 h-5 text-[#16A34A]" />
              <h2 className="font-display text-xl font-bold">Irrigation Schedule</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl bg-[#F4F9F4] p-4 border border-[#DCE8DC]">
                <p className="text-xs text-[#4B5E50]">Daily Crop Need</p>
                <p className="text-xl font-display font-bold text-[#14532D] mt-1 font-mono tabular-nums">
                  {plan.dailyLitres.toLocaleString()} L
                </p>
              </div>
              <div className="rounded-xl bg-[#F4F9F4] p-4 border border-[#DCE8DC]">
                <p className="text-xs text-[#4B5E50]">Schedule Interval</p>
                <p className="text-xl font-display font-bold text-[#14532D] mt-1 font-mono tabular-nums">
                  Every {plan.soilFreqDays} {plan.soilFreqDays === 1 ? "day" : "days"}
                </p>
              </div>
              <div className="rounded-xl bg-[#F4F9F4] p-4 border border-[#DCE8DC]">
                <p className="text-xs text-[#4B5E50]">Drip Run Time</p>
                <p className="text-xl font-display font-bold text-[#14532D] mt-1 font-mono tabular-nums">
                  {plan.runtimeMinutes} mins
                </p>
              </div>
            </div>

            <p className="text-sm text-[#334438] leading-relaxed">{plan.tip}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

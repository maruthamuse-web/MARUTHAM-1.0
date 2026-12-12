import { Calculator } from "lucide-react";
import { useMemo, useState } from "react";
import { PageHeader } from "../../components/PageHeader";
import { useLanguage } from "../../context/LanguageContext";

interface CropNpkRequirement {
  nKgPerAcre: number;
  pKgPerAcre: number;
  kKgPerAcre: number;
  note: string;
}

const CROP_NPK: Record<string, CropNpkRequirement> = {
  Paddy: { nKgPerAcre: 48, pKgPerAcre: 16, kKgPerAcre: 16, note: "Apply 50% N + 100% P + 50% K basal; split remaining N at tillering and panicle initiation." },
  Tomato: { nKgPerAcre: 60, pKgPerAcre: 32, kKgPerAcre: 32, note: "Apply 10 tonnes FYM per acre before planting; split Nitrogen & Potash every 15 days." },
  Groundnut: { nKgPerAcre: 10, pKgPerAcre: 20, kKgPerAcre: 24, note: "Add Gypsum 200 kg/acre at 40–45 DAS for healthy pod filling." },
  Maize: { nKgPerAcre: 54, pKgPerAcre: 24, kKgPerAcre: 16, note: "Split Nitrogen in 3 doses: basal, knee-high stage (25 DAS), and tasseling (45 DAS)." },
  Cotton: { nKgPerAcre: 48, pKgPerAcre: 24, kKgPerAcre: 24, note: "Apply basal DAP & Potash; top-dress Urea at square formation and boll development." },
};

export function FertilizerCalculatorPage() {
  const { t } = useLanguage();
  const [crop, setCrop] = useState("Paddy");
  const [acres, setAcres] = useState("2");
  const [soilLevel, setSoilLevel] = useState<"low" | "medium" | "high">("medium");

  const calc = useMemo(() => {
    const area = Math.max(0.1, Number(acres) || 1);
    const req = CROP_NPK[crop];
    const factor = soilLevel === "low" ? 1.15 : soilLevel === "high" ? 0.85 : 1.0;

    const targetN = req.nKgPerAcre * area * factor;
    const targetP = req.pKgPerAcre * area * factor;
    const targetK = req.kKgPerAcre * area * factor;

    // DAP (18% N, 46% P2O5) -> supplies P first
    const dapKg = targetP / 0.46;
    const nFromDap = dapKg * 0.18;
    const remainingN = Math.max(0, targetN - nFromDap);
    // Urea (46% N)
    const ureaKg = remainingN / 0.46;
    // MOP (60% K2O)
    const mopKg = targetK / 0.6;

    return {
      ureaKg: Math.round(ureaKg),
      dapKg: Math.round(dapKg),
      mopKg: Math.round(mopKg),
      ureaBags: (ureaKg / 45).toFixed(1),
      dapBags: (dapKg / 50).toFixed(1),
      mopBags: (mopKg / 50).toFixed(1),
      note: req.note,
    };
  }, [crop, acres, soilLevel]);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8">
      <PageHeader
        title={t("fertilizer.title")}
        subtitle={t("fertilizer.subtitle")}
      />

      <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
        <div className="md:col-span-5 rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-4">
          <div>
            <label htmlFor="fert-crop" className="block text-xs font-semibold text-[#0F1F14] mb-1">
              {t("common.crop")}
            </label>
            <select
              id="fert-crop"
              value={crop}
              onChange={(e) => setCrop(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
            >
              {Object.keys(CROP_NPK).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="fert-acres" className="block text-xs font-semibold text-[#0F1F14] mb-1">
              {t("common.acres")}
            </label>
            <input
              id="fert-acres"
              type="number"
              min="0.25"
              step="0.25"
              value={acres}
              onChange={(e) => setAcres(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono tabular-nums min-h-[44px]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0F1F14] mb-1.5">
              Existing Soil Fertility Status
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(["low", "medium", "high"] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setSoilLevel(lvl)}
                  className={`py-2.5 rounded-xl text-xs font-semibold capitalize min-h-[44px] ${
                    soilLevel === lvl
                      ? "bg-[#14532D] text-white"
                      : "bg-[#F4F9F4] text-[#334438] hover:bg-[#EAF5EC]"
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="md:col-span-7 rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-5">
          <div className="flex items-center gap-2 text-[#14532D]">
            <Calculator className="w-5 h-5 text-[#16A34A]" />
            <h2 className="font-display text-xl font-bold">
              Recommended Quantity for {acres || 1} Acre(s) of {crop}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-xl bg-[#F4F9F4] p-4 border border-[#DCE8DC]">
              <p className="text-xs font-medium text-[#4B5E50]">Urea (46% N)</p>
              <p className="text-2xl font-display font-bold text-[#14532D] mt-1 font-mono tabular-nums">
                {calc.ureaKg} kg
              </p>
              <p className="text-xs text-[#4B5E50] mt-1 font-mono tabular-nums">
                ≈ {calc.ureaBags} bags (45 kg)
              </p>
            </div>
            <div className="rounded-xl bg-[#F4F9F4] p-4 border border-[#DCE8DC]">
              <p className="text-xs font-medium text-[#4B5E50]">DAP (18-46-0)</p>
              <p className="text-2xl font-display font-bold text-[#14532D] mt-1 font-mono tabular-nums">
                {calc.dapKg} kg
              </p>
              <p className="text-xs text-[#4B5E50] mt-1 font-mono tabular-nums">
                ≈ {calc.dapBags} bags (50 kg)
              </p>
            </div>
            <div className="rounded-xl bg-[#F4F9F4] p-4 border border-[#DCE8DC]">
              <p className="text-xs font-medium text-[#4B5E50]">MOP Potash (60% K)</p>
              <p className="text-2xl font-display font-bold text-[#14532D] mt-1 font-mono tabular-nums">
                {calc.mopKg} kg
              </p>
              <p className="text-xs text-[#4B5E50] mt-1 font-mono tabular-nums">
                ≈ {calc.mopBags} bags (50 kg)
              </p>
            </div>
          </div>

          <div className="pt-3 border-t border-[#EEF4EE]">
            <h3 className="text-sm font-semibold text-[#0F1F14]">Application Schedule</h3>
            <p className="text-sm text-[#4B5E50] mt-1 leading-relaxed">{calc.note}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { DatasetIntegrationBanner } from "../../components/DatasetIntegrationBanner";
import { PageHeader } from "../../components/PageHeader";
import { apiFetch } from "../../services/apiClient";
import { subscribeDatasets } from "../../services/firestoreService";
import type { DatasetItem } from "../../types/marutham";

interface SoilAdvisory {
  overallStatus: string;
  phAdvice: string;
  nutrientGaps: string[];
  organicAmendments: string[];
  fertilizerPlanPerAcre: string[];
}

export function SoilHealthPage() {
  const [crop, setCrop] = useState("Paddy");
  const [soilType, setSoilType] = useState("Clay Loam");
  const [ph, setPh] = useState("6.8");
  const [nitrogen, setNitrogen] = useState("210");
  const [phosphorus, setPhosphorus] = useState("16");
  const [potassium, setPotassium] = useState("185");
  const [organicCarbon, setOrganicCarbon] = useState("0.52");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [advisory, setAdvisory] = useState<SoilAdvisory | null>(null);
  const [soilDatasets, setSoilDatasets] = useState<DatasetItem[]>([]);

  useEffect(() => {
    const unsub = subscribeDatasets(
      setSoilDatasets,
      () => {},
      "Soil Health Intelligence"
    );
    return () => unsub();
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const datasetContext = soilDatasets
        .slice(0, 2)
        .map((d) => `Dataset "${d.name}": ${JSON.stringify(d.previewRows.slice(0, 3))}`)
        .join("\n");

      const res = await apiFetch<{ advisory: SoilAdvisory }>("/api/ai/soil-advisory", {
        method: "POST",
        body: JSON.stringify({
          crop,
          soilType,
          ph: Number(ph),
          nitrogen: Number(nitrogen),
          phosphorus: Number(phosphorus),
          potassium: Number(potassium),
          organicCarbon: Number(organicCarbon),
          datasetContext: datasetContext || undefined,
        }),
      });
      setAdvisory(res.advisory);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to analyze soil values.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
      <PageHeader
        title="Soil Health Intelligence"
        subtitle="Enter your Soil Health Card NPK, pH, and organic carbon values to receive crop-specific nutrient balance recommendations."
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-4 h-fit"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="soil-crop" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                Target Crop
              </label>
              <input
                id="soil-crop"
                type="text"
                value={crop}
                onChange={(e) => setCrop(e.target.value)}
                required
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label htmlFor="soil-type" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                Soil Texture
              </label>
              <select
                id="soil-type"
                value={soilType}
                onChange={(e) => setSoilType(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
              >
                <option value="Clay Loam">Clay Loam</option>
                <option value="Red Sandy Loam">Red Sandy Loam</option>
                <option value="Black Cotton Soil">Black Cotton Soil</option>
                <option value="Alluvial Soil">Alluvial Soil</option>
                <option value="Laterite Soil">Laterite Soil</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="soil-ph" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                Soil pH
              </label>
              <input
                id="soil-ph"
                type="number"
                step="0.1"
                value={ph}
                onChange={(e) => setPh(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono tabular-nums min-h-[44px]"
              />
            </div>
            <div>
              <label htmlFor="soil-oc" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                Organic Carbon (%)
              </label>
              <input
                id="soil-oc"
                type="number"
                step="0.01"
                value={organicCarbon}
                onChange={(e) => setOrganicCarbon(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono tabular-nums min-h-[44px]"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="soil-n" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                N (kg/ha)
              </label>
              <input
                id="soil-n"
                type="number"
                value={nitrogen}
                onChange={(e) => setNitrogen(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono tabular-nums min-h-[44px]"
              />
            </div>
            <div>
              <label htmlFor="soil-p" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                P (kg/ha)
              </label>
              <input
                id="soil-p"
                type="number"
                value={phosphorus}
                onChange={(e) => setPhosphorus(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono tabular-nums min-h-[44px]"
              />
            </div>
            <div>
              <label htmlFor="soil-k" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                K (kg/ha)
              </label>
              <input
                id="soil-k"
                type="number"
                value={potassium}
                onChange={(e) => setPotassium(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono tabular-nums min-h-[44px]"
              />
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-sm text-[#991B1B]">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 px-5 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white font-semibold text-base flex items-center justify-center gap-2 min-h-[48px]"
          >
            {loading ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>Evaluating Soil Card...</span>
              </>
            ) : (
              <span>Generate Soil Advisory</span>
            )}
          </button>
        </form>

        <div className="lg:col-span-7">
          {!advisory ? (
            <div className="rounded-2xl border border-[#DCE8DC] bg-white p-6">
              <img
                src="/src/assets/images/soil_health_hands_1796187733091.jpg"
                alt="Rich fertile farm soil"
                referrerPolicy="no-referrer"
                className="w-full h-56 object-cover rounded-xl mb-5"
              />
              <h2 className="font-display text-xl font-semibold text-[#14532D]">
                Healthy Soil Benchmark Guide
              </h2>
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
                <div className="p-3 rounded-xl bg-[#F7FAF7] border border-[#E2ECE2]">
                  <p className="font-semibold text-[#0F1F14]">Ideal pH</p>
                  <p className="text-[#4B5E50] font-mono tabular-nums mt-0.5">6.0 – 7.5</p>
                </div>
                <div className="p-3 rounded-xl bg-[#F7FAF7] border border-[#E2ECE2]">
                  <p className="font-semibold text-[#0F1F14]">Organic Carbon</p>
                  <p className="text-[#4B5E50] font-mono tabular-nums mt-0.5">&gt; 0.50%</p>
                </div>
                <div className="p-3 rounded-xl bg-[#F7FAF7] border border-[#E2ECE2]">
                  <p className="font-semibold text-[#0F1F14]">Nitrogen (Medium)</p>
                  <p className="text-[#4B5E50] font-mono tabular-nums mt-0.5">280 – 560 kg/ha</p>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-5">
              <div className="flex items-center justify-between pb-3 border-b border-[#EEF4EE]">
                <h2 className="font-display text-xl font-bold text-[#14532D]">
                  {advisory.overallStatus}
                </h2>
                <CheckCircle2 className="w-5 h-5 text-[#16A34A]" />
              </div>

              <div>
                <h3 className="text-sm font-semibold text-[#0F1F14] mb-1">pH & Soil Conditioning</h3>
                <p className="text-sm text-[#334438] leading-relaxed">{advisory.phAdvice}</p>
              </div>

              <div>
                <h3 className="text-sm font-semibold text-[#0F1F14] mb-2">Identified Nutrient Gaps</h3>
                <ul className="list-disc pl-5 space-y-1 text-sm text-[#334438]">
                  {advisory.nutrientGaps.map((g, i) => (
                    <li key={i}>{g}</li>
                  ))}
                </ul>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-xl bg-[#F4F9F4] p-4 border border-[#DCE8DC]">
                  <h3 className="text-sm font-semibold text-[#14532D] mb-2">Organic Amendments</h3>
                  <ul className="list-disc pl-4 space-y-1 text-sm text-[#334438]">
                    {advisory.organicAmendments.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-xl bg-[#F8FAFC] p-4 border border-[#E2E8F0]">
                  <h3 className="text-sm font-semibold text-[#0F1F14] mb-2">Fertilizer Plan (Per Acre)</h3>
                  <ul className="list-disc pl-4 space-y-1 text-sm text-[#334438]">
                    {advisory.fertilizerPlanPerAcre.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <DatasetIntegrationBanner moduleName="Soil Health Intelligence" />
    </div>
  );
}

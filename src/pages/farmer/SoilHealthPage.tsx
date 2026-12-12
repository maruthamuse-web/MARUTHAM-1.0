import {
  AlertCircle,
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileScan,
  Loader2,
  Save,
  Upload,
} from "lucide-react";
import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { PageHeader } from "../../components/PageHeader";
import { SmartImage } from "../../components/SmartImage";
import { useAuth } from "../../context/AuthContext";
import { useDemoSimulator } from "../../context/DemoSimulatorContext";
import { useLanguage } from "../../context/LanguageContext";
import { DEMO_SOIL_ADVISORY_SAMPLE } from "../../data/publicDemoData";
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

interface SoilCardOcrExtracted {
  nitrogenKgHa: number | null;
  phosphorusKgHa: number | null;
  potassiumKgHa: number | null;
  ph: number | null;
  organicCarbonPct: number | null;
  ecDsM: number | null;
  sulphurPpm: number | null;
  zincPpm: number | null;
  boronPpm: number | null;
  testDate: string | null;
  labName: string | null;
  unreadableFields: string[];
  extractionNotes: string;
}

interface SavedSoilTest {
  id: string;
  cropName: string;
  soilType: string;
  nitrogenKgHa: number | null;
  phosphorusKgHa: number | null;
  potassiumKgHa: number | null;
  ph: number | null;
  organicCarbonPct: number | null;
  testDate: string | null;
  labName: string | null;
  extractionSource: "manual" | "ocr_verified";
  advisorySummary: string;
  createdAt: string;
}

export function SoilHealthPage() {
  const { user } = useAuth();
  const { demo, isDemoActive } = useDemoSimulator();
  const { language, t } = useLanguage();

  const [crop, setCrop] = useState(user?.mainCrops?.[0] || "Paddy");
  const [soilType, setSoilType] = useState(user?.soilType || "Clay Loam");
  const [ph, setPh] = useState("");
  const [nitrogen, setNitrogen] = useState("");
  const [phosphorus, setPhosphorus] = useState("");
  const [potassium, setPotassium] = useState("");
  const [organicCarbon, setOrganicCarbon] = useState("");
  const [ecDsM, setEcDsM] = useState("");
  const [sulphurPpm, setSulphurPpm] = useState("");
  const [zincPpm, setZincPpm] = useState("");
  const [boronPpm, setBoronPpm] = useState("");
  const [testDate, setTestDate] = useState("");
  const [labName, setLabName] = useState("");
  const [extractionSource, setExtractionSource] = useState<"manual" | "ocr_verified">("manual");

  // OCR preview & extraction state
  const [cardPreviewUrl, setCardPreviewUrl] = useState<string | null>(null);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrResult, setOcrResult] = useState<SoilCardOcrExtracted | null>(null);

  const [loading, setLoading] = useState(false);
  const [savingTest, setSavingTest] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [advisory, setAdvisory] = useState<SoilAdvisory | null>(null);
  const [soilDatasets, setSoilDatasets] = useState<DatasetItem[]>([]);
  const [savedTests, setSavedTests] = useState<SavedSoilTest[]>([]);

  useEffect(() => {
    const unsub = subscribeDatasets(
      setSoilDatasets,
      () => {},
      "Soil Health Intelligence"
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!user?.id) {
      setSavedTests([]);
      return;
    }
    void apiFetch<{ tests: SavedSoilTest[] }>("/api/soil-tests")
      .then((res) => setSavedTests(res.tests || []))
      .catch(() => {});
  }, [user?.id]);

  // Populate Demo OCR scenario strictly for Admin Demo Simulator
  useEffect(() => {
    if (isDemoActive && demo.scenario === "soil_card_ocr") {
      setNitrogen("198");
      setPhosphorus("14");
      setPotassium("210");
      setPh("6.6");
      setOrganicCarbon("0.48");
      setEcDsM("0.42");
      setZincPpm("0.55");
      setSulphurPpm("");
      setBoronPpm("");
      setTestDate("2026-11-18");
      setLabName("District Soil Testing Lab [DEMO]");
      setExtractionSource("ocr_verified");
      setOcrResult({
        nitrogenKgHa: 198,
        phosphorusKgHa: 14,
        potassiumKgHa: 210,
        ph: 6.6,
        organicCarbonPct: 0.48,
        ecDsM: 0.42,
        sulphurPpm: null,
        zincPpm: 0.55,
        boronPpm: null,
        testDate: "2026-11-18",
        labName: "District Soil Testing Lab [DEMO]",
        unreadableFields: ["Available Sulphur (ppm)", "Hot-Water Soluble Boron (ppm)"],
        extractionNotes:
          "DEMO SCENARIO: Missing values remain blank/null until manually verified.",
      });
    }
  }, [isDemoActive, demo.scenario]);

  const handleCardImageSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(file.type.toLowerCase())) {
      setError("Please upload a JPG, PNG, or WEBP image of your Soil Health Card.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError("Soil Health Card image exceeds 10 MB limit.");
      return;
    }

    setError(null);
    setNotice(null);
    setOcrResult(null);

    const dataUrl = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => resolve("");
      reader.readAsDataURL(file);
    });
    if (!dataUrl) {
      setError("Could not read selected card image.");
      return;
    }

    setCardPreviewUrl(dataUrl);
    const imageBase64 = dataUrl.split(",")[1] || "";

    setOcrLoading(true);
    try {
      const res = await apiFetch<{ extracted: SoilCardOcrExtracted }>("/api/soil-card/ocr", {
        method: "POST",
        body: JSON.stringify({ imageBase64, mimeType: file.type || "image/jpeg" }),
      });
      const ex = res.extracted;
      setOcrResult(ex);
      setExtractionSource("ocr_verified");
      setNitrogen(ex.nitrogenKgHa !== null ? String(ex.nitrogenKgHa) : "");
      setPhosphorus(ex.phosphorusKgHa !== null ? String(ex.phosphorusKgHa) : "");
      setPotassium(ex.potassiumKgHa !== null ? String(ex.potassiumKgHa) : "");
      setPh(ex.ph !== null ? String(ex.ph) : "");
      setOrganicCarbon(ex.organicCarbonPct !== null ? String(ex.organicCarbonPct) : "");
      setEcDsM(ex.ecDsM !== null ? String(ex.ecDsM) : "");
      setSulphurPpm(ex.sulphurPpm !== null ? String(ex.sulphurPpm) : "");
      setZincPpm(ex.zincPpm !== null ? String(ex.zincPpm) : "");
      setBoronPpm(ex.boronPpm !== null ? String(ex.boronPpm) : "");
      setTestDate(ex.testDate || "");
      setLabName(ex.labName || "");
      setNotice(
        "Soil Health Card OCR extraction complete. Please review all fields and fill any blank unreadable measurements before saving."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not extract Soil Health Card values.");
    } finally {
      setOcrLoading(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ph && !nitrogen && !phosphorus && !potassium) {
      setError("Please scan a Soil Health Card or enter at least pH or NPK readings.");
      return;
    }
    setLoading(true);
    setError(null);
    setNotice(null);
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
          ph: ph ? Number(ph) : 7.0,
          nitrogen: nitrogen ? Number(nitrogen) : 0,
          phosphorus: phosphorus ? Number(phosphorus) : 0,
          potassium: potassium ? Number(potassium) : 0,
          organicCarbon: organicCarbon ? Number(organicCarbon) : 0.5,
          language,
          datasetContext: datasetContext || undefined,
        }),
      });
      setAdvisory(res.advisory);
    } catch (err) {
      if (!user && !advisory) {
        setAdvisory(DEMO_SOIL_ADVISORY_SAMPLE.advisory);
        setNotice(
          "Showing offline sample soil health advisory preview (public AI quota or backend unavailable)."
        );
      } else {
        setError(err instanceof Error ? err.message : "Failed to analyze soil values.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleLoadSampleSoilReport = () => {
    setError(null);
    setCrop(DEMO_SOIL_ADVISORY_SAMPLE.crop);
    setSoilType(DEMO_SOIL_ADVISORY_SAMPLE.soilType);
    setNitrogen(DEMO_SOIL_ADVISORY_SAMPLE.nitrogen);
    setPhosphorus(DEMO_SOIL_ADVISORY_SAMPLE.phosphorus);
    setPotassium(DEMO_SOIL_ADVISORY_SAMPLE.potassium);
    setPh(DEMO_SOIL_ADVISORY_SAMPLE.ph);
    setOrganicCarbon(DEMO_SOIL_ADVISORY_SAMPLE.organicCarbon);
    setEcDsM(DEMO_SOIL_ADVISORY_SAMPLE.ecDsM);
    setZincPpm(DEMO_SOIL_ADVISORY_SAMPLE.zincPpm);
    setTestDate(DEMO_SOIL_ADVISORY_SAMPLE.testDate);
    setLabName(DEMO_SOIL_ADVISORY_SAMPLE.labName);
    setAdvisory(DEMO_SOIL_ADVISORY_SAMPLE.advisory);
    setNotice("Loaded sample Mandya Soil Health Card report & advisory (Read-Only Demo).");
  };

  const handleSaveSoilTest = async () => {
    if (!user?.id) {
      const localSample: SavedSoilTest = {
        id: `demo-soil-${Date.now()}`,
        cropName: crop,
        soilType,
        nitrogenKgHa: nitrogen === "" ? null : Number(nitrogen),
        phosphorusKgHa: phosphorus === "" ? null : Number(phosphorus),
        potassiumKgHa: potassium === "" ? null : Number(potassium),
        ph: ph === "" ? null : Number(ph),
        organicCarbonPct: organicCarbon === "" ? null : Number(organicCarbon),
        testDate: testDate || new Date().toISOString().slice(0, 10),
        labName: labName || "Demo Browser Preview",
        extractionSource,
        advisorySummary: advisory?.overallStatus || "",
        createdAt: new Date().toISOString(),
      };
      setSavedTests((prev) => [localSample, ...prev]);
      setNotice("Simulated saving soil test locally in Demo Mode (live database unchanged).");
      return;
    }
    setSavingTest(true);
    setError(null);
    try {
      const res = await apiFetch<{ test: SavedSoilTest }>("/api/soil-tests", {
        method: "POST",
        body: JSON.stringify({
          cropName: crop,
          soilType,
          nitrogenKgHa: nitrogen === "" ? null : Number(nitrogen),
          phosphorusKgHa: phosphorus === "" ? null : Number(phosphorus),
          potassiumKgHa: potassium === "" ? null : Number(potassium),
          ph: ph === "" ? null : Number(ph),
          organicCarbonPct: organicCarbon === "" ? null : Number(organicCarbon),
          ecDsM: ecDsM === "" ? null : Number(ecDsM),
          sulphurPpm: sulphurPpm === "" ? null : Number(sulphurPpm),
          zincPpm: zincPpm === "" ? null : Number(zincPpm),
          boronPpm: boronPpm === "" ? null : Number(boronPpm),
          testDate: testDate || null,
          labName: labName || null,
          extractionSource,
          advisorySummary: advisory?.overallStatus || "",
        }),
      });
      setSavedTests((prev) => [res.test, ...prev]);
      setNotice("Confirmed soil health card values saved to your farm profile history.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save soil test.");
    } finally {
      setSavingTest(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 pb-24 md:pb-10">
      <PageHeader
        title={t("soil.title")}
        subtitle={t("soil.subtitle")}
      />

      {/* Soil Health Card OCR Scanner */}
      <section className="mb-6 rounded-2xl border border-[#DCE8DC] bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#14532D] flex items-center gap-2">
              <FileScan className="w-5 h-5 text-[#16A34A]" />
              <span>{t("soil.ocrBtn")}</span>
            </h2>
            <p className="text-xs text-[#4B5E50] mt-0.5">
              Missing or blurry readings are kept blank — never assumed. You confirm every value before saving.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {!user && (
              <button
                type="button"
                onClick={handleLoadSampleSoilReport}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#14532D]/30 bg-[#F0FDF4] hover:bg-[#DCFCE7] text-[#14532D] text-xs font-semibold min-h-[40px]"
              >
                <span>Load Sample Lab Report (Demo)</span>
              </button>
            )}
            <label className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] text-white text-xs font-semibold cursor-pointer min-h-[40px]">
              <Camera className="w-4 h-4" />
              <span>{t("soil.ocrBtn")}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                onChange={handleCardImageSelected}
                className="sr-only"
              />
            </label>
            <label className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#CBD8CB] hover:bg-[#EFF7F0] text-[#14532D] text-xs font-semibold cursor-pointer min-h-[40px]">
              <Upload className="w-4 h-4" />
              <span>{t("soil.ocrBtn")}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleCardImageSelected}
                className="sr-only"
              />
            </label>
          </div>
        </div>

        {(ocrLoading || cardPreviewUrl || ocrResult) && (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 pt-2 border-t border-[#EEF4EE]">
            {cardPreviewUrl && (
              <div className="md:col-span-4 rounded-xl border border-[#DCE8DC] overflow-hidden h-44 bg-[#F7FAF7]">
                <SmartImage
                  src={cardPreviewUrl}
                  alt="Uploaded Soil Health Card"
                  fallbackTitle="Soil Health Card"
                  className="w-full h-full object-cover"
                />
              </div>
            )}
            <div className={cardPreviewUrl ? "md:col-span-8 space-y-2" : "md:col-span-12 space-y-2"}>
              {ocrLoading && (
                <div className="flex items-center gap-2 text-sm text-[#14532D] py-4">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Reading Soil Health Card parameters with OCR...</span>
                </div>
              )}
              {ocrResult && (
                <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs text-[#92400E] space-y-1.5">
                  <p className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-[#D97706]" />
                    <span>Verify Extracted Values Before Saving</span>
                  </p>
                  <p>{ocrResult.extractionNotes}</p>
                  {ocrResult.unreadableFields.length > 0 && (
                    <p>
                      <strong>Unreadable / Not Printed on Card:</strong>{" "}
                      {ocrResult.unreadableFields.join(", ")}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-4 h-fit"
        >
          <h2 className="font-display text-base font-bold text-[#14532D]">
            2. Confirm &amp; Edit Lab Values
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="soil-n" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                N (kg/ha)
              </label>
              <input
                id="soil-n"
                type="number"
                step="0.1"
                placeholder="Blank if unreadable"
                value={nitrogen}
                onChange={(e) => setNitrogen(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono tabular-nums min-h-[42px]"
              />
            </div>
            <div>
              <label htmlFor="soil-p" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                P (kg/ha)
              </label>
              <input
                id="soil-p"
                type="number"
                step="0.1"
                placeholder="Blank"
                value={phosphorus}
                onChange={(e) => setPhosphorus(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono tabular-nums min-h-[42px]"
              />
            </div>
            <div>
              <label htmlFor="soil-k" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                K (kg/ha)
              </label>
              <input
                id="soil-k"
                type="number"
                step="0.1"
                placeholder="Blank"
                value={potassium}
                onChange={(e) => setPotassium(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono tabular-nums min-h-[42px]"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="soil-ph" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                Soil pH
              </label>
              <input
                id="soil-ph"
                type="number"
                step="0.01"
                placeholder="e.g. 6.8"
                value={ph}
                onChange={(e) => setPh(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono tabular-nums min-h-[42px]"
              />
            </div>
            <div>
              <label htmlFor="soil-oc" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                OC (%)
              </label>
              <input
                id="soil-oc"
                type="number"
                step="0.01"
                placeholder="e.g. 0.52"
                value={organicCarbon}
                onChange={(e) => setOrganicCarbon(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono tabular-nums min-h-[42px]"
              />
            </div>
            <div>
              <label htmlFor="soil-ec" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                EC (dS/m)
              </label>
              <input
                id="soil-ec"
                type="number"
                step="0.01"
                placeholder="Optional"
                value={ecDsM}
                onChange={(e) => setEcDsM(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono tabular-nums min-h-[42px]"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#4B5E50] mb-1">Sulphur (ppm)</label>
              <input
                type="number"
                step="0.01"
                value={sulphurPpm}
                onChange={(e) => setSulphurPpm(e.target.value)}
                className="w-full px-2.5 py-2 rounded-xl border border-[#CBD8CB] text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#4B5E50] mb-1">Zinc (ppm)</label>
              <input
                type="number"
                step="0.01"
                value={zincPpm}
                onChange={(e) => setZincPpm(e.target.value)}
                className="w-full px-2.5 py-2 rounded-xl border border-[#CBD8CB] text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#4B5E50] mb-1">Boron (ppm)</label>
              <input
                type="number"
                step="0.01"
                value={boronPpm}
                onChange={(e) => setBoronPpm(e.target.value)}
                className="w-full px-2.5 py-2 rounded-xl border border-[#CBD8CB] text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <input
              type="text"
              placeholder="Test Date (YYYY-MM-DD)"
              value={testDate}
              onChange={(e) => setTestDate(e.target.value)}
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs font-mono"
            />
            <input
              type="text"
              placeholder="Soil Testing Lab Name"
              value={labName}
              onChange={(e) => setLabName(e.target.value)}
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs"
            />
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-sm text-[#991B1B]">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="flex items-center gap-2 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3 text-xs text-[#166534]">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="submit"
              disabled={loading}
              className="flex-1 py-3 px-4 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white font-semibold text-sm flex items-center justify-center gap-2 min-h-[44px]"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t("common.pleaseWait")}</span>
                </>
              ) : (
                <span>{t("soil.analyzeBtn")}</span>
              )}
            </button>

            <button
              type="button"
              disabled={savingTest}
              onClick={() => void handleSaveSoilTest()}
              className="py-3 px-4 rounded-xl border border-[#14532D] text-[#14532D] hover:bg-[#EFF7F0] font-semibold text-sm inline-flex items-center justify-center gap-1.5 min-h-[44px]"
            >
              <Save className="w-4 h-4" />
              <span>{savingTest ? t("common.saving") : t("common.save")}</span>
            </button>
          </div>
        </form>

        <div className="lg:col-span-7 space-y-6">
          {!advisory ? (
            <div className="rounded-2xl border border-[#DCE8DC] bg-white p-6">
              <div className="w-full h-56 rounded-xl overflow-hidden mb-5 bg-[#EFF7F0]">
                <SmartImage
                  src="/assets/images/soil_health_hands_1796187733091.jpg"
                  alt="Rich fertile farm soil held in farmer hands"
                  fallbackTitle="Healthy Soil Guide"
                  className="w-full h-full object-cover"
                />
              </div>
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
                <h3 className="text-sm font-semibold text-[#0F1F14] mb-1">pH &amp; Soil Conditioning</h3>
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

          {savedTests.length > 0 && (
            <section className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-3">
              <h3 className="font-display text-base font-bold text-[#14532D]">
                Saved Soil Test History ({savedTests.length})
              </h3>
              <div className="divide-y divide-[#EEF4EE]">
                {savedTests.slice(0, 8).map((t) => (
                  <div key={t.id} className="py-3 text-xs flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-[#0F1F14]">
                        {t.cropName || "Farm Soil"} ({t.soilType}) ·{" "}
                        <span className="font-mono">
                          N:{t.nitrogenKgHa ?? "—"} P:{t.phosphorusKgHa ?? "—"} K:{t.potassiumKgHa ?? "—"} pH:{t.ph ?? "—"}
                        </span>
                      </p>
                      <p className="text-[#5E7263]">
                        {t.extractionSource === "ocr_verified" ? "OCR Verified" : "Manual Entry"}
                        {t.testDate ? ` · Tested ${t.testDate}` : ""}
                        {t.labName ? ` · ${t.labName}` : ""}
                      </p>
                    </div>
                    <span className="font-mono text-[#5E7263]">
                      {new Date(t.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

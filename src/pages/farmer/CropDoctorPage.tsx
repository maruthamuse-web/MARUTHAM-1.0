import {
  AlertCircle,
  AlertTriangle,
  Camera,
  CheckCircle2,
  EyeOff,
  Loader2,
  Lock,
  Plus,
  Share2,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
} from "lucide-react";
import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { DatasetIntegrationBanner } from "../../components/DatasetIntegrationBanner";
import { PageHeader } from "../../components/PageHeader";
import { useAuth } from "../../context/AuthContext";
import {
  CROP_GROWTH_STAGE_OPTIONS,
  getDistrictsForState,
  INDIAN_STATES,
  SUPPORTED_LANGUAGES,
} from "../../data/indiaLocations";
import {
  saveCropDiagnosisToQueue,
  subscribeFarmerCropDiagnoses,
  updateFarmerDiagnosisMetaInFirebase,
} from "../../services/adminRealtimeService";
import { apiFetch } from "../../services/apiClient";
import { subscribeDatasets } from "../../services/firestoreService";
import type { CropDiagnosisReview, DatasetItem } from "../../types/marutham";

interface SelectedCropImage {
  id: string;
  fileName: string;
  previewUrl: string;
  imageBase64: string;
  mimeType: string;
}

interface AlternativeExplanation {
  title: string;
  category: string;
  reason: string;
}

interface DiagnosisResult {
  identifiedCrop: string;
  diagnosisTitle: string;
  pathogenCategory: string;
  severityLevel: string;
  confidenceScore: number | null;
  uncertaintyExplanation: string;
  imageQualityAdequate: boolean;
  retakePhotoGuidance: string;
  alternativeExplanations: AlternativeExplanation[];
  symptomsObserved: string[];
  organicTreatment: string[];
  chemicalTreatment: string[];
  preventionChecklist: string[];
  whenToCallExpert: string;
  modelVersion?: string;
}

interface CropDoctorStatusPayload {
  available: boolean;
  status: string;
  model: string;
  supportedMimeTypes: string[];
  maxFileSizeMb: number;
  maxImages: number;
  supportedCropExamples: string[];
  calibrationNote: string;
}

const ALLOWED_IMAGE_MIME_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_IMAGES = 4;

const COMMON_INDIAN_CROPS = [
  "Paddy (Rice)",
  "Wheat",
  "Maize (Corn)",
  "Tomato",
  "Potato",
  "Cotton",
  "Sugarcane",
  "Groundnut",
  "Chilli",
  "Soybean",
  "Pulses (Tur / Gram)",
  "Mustard",
  "Arecanut / Coconut",
  "Banana",
  "Tea / Coffee",
];

const FOLLOW_UP_OPTIONS: Array<{
  value: NonNullable<CropDiagnosisReview["followUpStatus"]>;
  label: string;
}> = [
  { value: "monitoring", label: "Monitoring" },
  { value: "treated", label: "Treatment Applied" },
  { value: "resolved", label: "Resolved" },
  { value: "escalated_to_expert", label: "Escalated to Expert" },
];

export function CropDoctorPage() {
  const { user } = useAuth();
  const [cropPreset, setCropPreset] = useState("");
  const [cropName, setCropName] = useState("");
  const [growthStage, setGrowthStage] = useState<string>(CROP_GROWTH_STAGE_OPTIONS[3]);
  const [stateName, setStateName] = useState<string>(user?.state || "");
  const [districtName, setDistrictName] = useState<string>(user?.district || "");
  const [symptoms, setSymptoms] = useState("");
  const [language, setLanguage] = useState<string>(user?.preferredLanguage || "English");
  const [isPublicShared, setIsPublicShared] = useState(false);

  const [selectedImages, setSelectedImages] = useState<SelectedCropImage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [queueNotice, setQueueNotice] = useState<string | null>(null);
  const [result, setResult] = useState<DiagnosisResult | null>(null);
  const [groundedNames, setGroundedNames] = useState<string[]>([]);
  const [liveDatasets, setLiveDatasets] = useState<DatasetItem[]>([]);
  const [recentScans, setRecentScans] = useState<CropDiagnosisReview[]>([]);
  const [doctorStatus, setDoctorStatus] = useState<CropDoctorStatusPayload | null>(null);
  const [updatingScanId, setUpdatingScanId] = useState<string | null>(null);

  const districtOptions = stateName ? getDistrictsForState(stateName) : [];

  useEffect(() => {
    const unsub = subscribeDatasets(setLiveDatasets, () => {}, "AI Crop Doctor");
    return () => unsub();
  }, []);

  useEffect(() => {
    let active = true;
    void apiFetch<CropDoctorStatusPayload>("/api/crop-doctor/status")
      .then((res) => {
        if (active) setDoctorStatus(res);
      })
      .catch(() => {
        // endpoint also validated on submit
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!user?.id || !user.emailVerified) {
      setRecentScans([]);
      return;
    }
    const unsub = subscribeFarmerCropDiagnoses(user.id, setRecentScans, () => {});
    return () => unsub();
  }, [user?.id, user?.emailVerified]);

  const handleStateChange = (nextState: string) => {
    setStateName(nextState);
    const list = nextState ? getDistrictsForState(nextState) : [];
    setDistrictName(list[0]?.name || "");
  };

  const handlePresetChange = (val: string) => {
    setCropPreset(val);
    if (val && val !== "__other__") {
      setCropName(val);
    } else if (val === "__other__") {
      setCropName("");
    }
  };

  const handleFilesAdded = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    e.target.value = "";
    if (fileList.length === 0) return;

    const remainingSlots = MAX_IMAGES - selectedImages.length;
    if (remainingSlots <= 0) {
      setError(`Maximum ${MAX_IMAGES} crop photos can be attached per diagnosis.`);
      return;
    }

    const toProcess = fileList.slice(0, remainingSlots);
    const newlyLoaded: SelectedCropImage[] = [];
    for (const file of toProcess) {
      if (!ALLOWED_IMAGE_MIME_TYPES.has(file.type.toLowerCase())) {
        setError(`"${file.name}" is not a supported JPG, PNG, or WEBP image.`);
        continue;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        setError(`"${file.name}" exceeds the 10 MB limit.`);
        continue;
      }

      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => resolve("");
        reader.readAsDataURL(file);
      });

      if (dataUrl) {
        newlyLoaded.push({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          fileName: file.name,
          previewUrl: dataUrl,
          imageBase64: dataUrl.split(",")[1] || "",
          mimeType: file.type || "image/jpeg",
        });
      }
    }

    if (newlyLoaded.length > 0) {
      setError(null);
      setSelectedImages((prev) => [...prev, ...newlyLoaded].slice(0, MAX_IMAGES));
    }
  };

  const removeImage = (id: string) => {
    setSelectedImages((prev) => prev.filter((img) => img.id !== id));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setQueueNotice(null);

    if (selectedImages.length === 0 && !symptoms.trim()) {
      setError("Please attach at least one crop photo or describe the visible symptoms.");
      return;
    }

    setLoading(true);
    try {
      const datasetContext = liveDatasets
        .slice(0, 3)
        .map(
          (d) =>
            `Dataset "${d.name}" (${d.rowCount} records, columns: ${d.schemaColumns.join(", ")}): ${JSON.stringify(
              d.previewRows.slice(0, 3)
            )}`
        )
        .join("\n");

      const res = await apiFetch<{
        diagnosis: DiagnosisResult;
        groundedDatasets: Array<{ id: string; name: string }>;
        modelVersion?: string;
      }>("/api/ai/crop-doctor", {
        method: "POST",
        body: JSON.stringify({
          images: selectedImages.map((img) => ({
            imageBase64: img.imageBase64,
            mimeType: img.mimeType,
          })),
          cropName: cropName.trim() || undefined,
          growthStage: growthStage || undefined,
          state: stateName || undefined,
          district: districtName || undefined,
          symptoms: symptoms.trim() || undefined,
          language,
          datasetContext: datasetContext || undefined,
          groundedDatasetMeta: liveDatasets.slice(0, 5).map((d) => ({
            id: d.id,
            name: d.name,
            rowCount: d.rowCount,
            updatedAt: d.updatedAt,
          })),
        }),
      });

      const resolvedResult: DiagnosisResult = {
        ...res.diagnosis,
        modelVersion: res.diagnosis.modelVersion || res.modelVersion || doctorStatus?.model || "gemini-4-hydrogen",
      };
      setResult(resolvedResult);

      const names =
        res.groundedDatasets.length > 0
          ? res.groundedDatasets.map((d) => d.name)
          : liveDatasets.map((d) => d.name);
      setGroundedNames(names);

      if (user?.id && user.emailVerified) {
        const locationLabel = [districtName || user.district, stateName || user.state]
          .filter(Boolean)
          .join(", ");
        await saveCropDiagnosisToQueue({
          farmerName: user.fullName || user.email,
          farmerLocation: locationLabel || "India",
          state: stateName || user.state || "",
          district: districtName || user.district || "",
          cropName: cropName.trim() || resolvedResult.identifiedCrop,
          growthStage,
          symptoms: symptoms.trim(),
          imageDataUrl: selectedImages[0]?.previewUrl || "",
          imageDataUrls: selectedImages.map((img) => img.previewUrl),
          isPublicShared,
          diagnosis: resolvedResult,
        });
        setQueueNotice(
          isPublicShared
            ? "Saved to your diagnosis history and shared with KVK agronomist review queue."
            : "Saved privately to your personal MARUTHAM diagnosis history."
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not analyze crop image.");
    } finally {
      setLoading(false);
    }
  };

  const handleFollowUpChange = async (
    scanId: string,
    nextStatus: NonNullable<CropDiagnosisReview["followUpStatus"]>
  ) => {
    setUpdatingScanId(scanId);
    try {
      await updateFarmerDiagnosisMetaInFirebase(scanId, { followUpStatus: nextStatus });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update follow-up status.");
    } finally {
      setUpdatingScanId(null);
    }
  };

  const handlePrivacyToggle = async (scan: CropDiagnosisReview) => {
    setUpdatingScanId(scan.id);
    try {
      await updateFarmerDiagnosisMetaInFirebase(scan.id, {
        isPublicShared: !scan.isPublicShared,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update photo visibility.");
    } finally {
      setUpdatingScanId(null);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
      <PageHeader
        title="AI Crop Doctor"
        subtitle="Capture or upload up to 4 clear crop photos, enter growth stage and field location, and receive evidence-calibrated disease & pest guidance."
      />

      {doctorStatus && (
        <div className="mb-6 rounded-2xl border border-[#DCE8DC] bg-[#F4F9F4] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#334438]">
          <div>
            <p className="font-semibold text-[#14532D]">
              Diagnostic Engine: {doctorStatus.available ? "Ready" : "Unavailable"} · Model{" "}
              <span className="font-mono">{doctorStatus.model}</span> · Up to {doctorStatus.maxImages} photos ({doctorStatus.maxFileSizeMb} MB each)
            </p>
            <p className="mt-0.5">{doctorStatus.calibrationNote}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              to="/pest-library"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white hover:bg-[#EFF7F0] text-[#14532D] font-semibold"
            >
              <span>PlantVillage &amp; IP102 Library</span>
            </Link>
            <Link
              to="/expert-connect"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#CBD8CB] bg-white hover:bg-[#EFF7F0] text-[#0f4c29] font-semibold"
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>Ask Human Agronomist</span>
            </Link>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-4 h-fit"
        >
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-sm font-semibold text-[#0F1F14]">
                1. Capture or Upload Crop Photos ({selectedImages.length}/{MAX_IMAGES})
              </label>
              <span className="text-[11px] text-[#5E7263]">JPG, PNG, WEBP</span>
            </div>

            {selectedImages.length > 0 && (
              <div className="grid grid-cols-2 gap-2.5 mb-3">
                {selectedImages.map((img) => (
                  <div
                    key={img.id}
                    className="relative rounded-xl border border-[#DCE8DC] bg-[#F7FAF7] overflow-hidden"
                  >
                    <img
                      src={img.previewUrl}
                      alt={img.fileName}
                      className="w-full h-28 object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => removeImage(img.id)}
                      aria-label={`Remove ${img.fileName}`}
                      className="absolute top-1.5 right-1.5 p-1.5 rounded-lg bg-white/90 text-[#991B1B] hover:bg-white shadow-sm"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#B7D1B7] bg-[#F7FAF7] hover:bg-[#EFF7F0] p-3.5 cursor-pointer transition-colors text-center min-h-[92px]">
                <Camera className="w-5 h-5 text-[#16A34A] mb-1.5" />
                <span className="text-xs font-semibold text-[#14532D]">Take Photo</span>
                <span className="text-[11px] text-[#5E7263]">Device camera</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  onChange={handleFilesAdded}
                  disabled={selectedImages.length >= MAX_IMAGES}
                  className="sr-only"
                />
              </label>

              <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#B7D1B7] bg-[#F7FAF7] hover:bg-[#EFF7F0] p-3.5 cursor-pointer transition-colors text-center min-h-[92px]">
                <Plus className="w-5 h-5 text-[#16A34A] mb-1.5" />
                <span className="text-xs font-semibold text-[#14532D]">Upload Images</span>
                <span className="text-[11px] text-[#5E7263]">Up to {MAX_IMAGES} files</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={handleFilesAdded}
                  disabled={selectedImages.length >= MAX_IMAGES}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="crop-preset" className="block text-sm font-semibold text-[#0F1F14] mb-1">
                2. Select Crop
              </label>
              <select
                id="crop-preset"
                value={cropPreset}
                onChange={(e) => handlePresetChange(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
              >
                <option value="">Choose crop...</option>
                {COMMON_INDIAN_CROPS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                <option value="__other__">Other Crop (type manually)</option>
              </select>
            </div>

            <div>
              <label htmlFor="growth-stage" className="block text-sm font-semibold text-[#0F1F14] mb-1">
                Growth Stage
              </label>
              <select
                id="growth-stage"
                value={growthStage}
                onChange={(e) => setGrowthStage(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
              >
                {CROP_GROWTH_STAGE_OPTIONS.map((stage) => (
                  <option key={stage} value={stage}>
                    {stage}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="crop-name" className="block text-xs font-semibold text-[#4B5E50] mb-1">
              Crop Name / Variety Detail
            </label>
            <input
              id="crop-name"
              type="text"
              value={cropName}
              onChange={(e) => setCropName(e.target.value)}
              placeholder="e.g., Samba Paddy, Hybrid Tomato, BT Cotton"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm focus:outline-none focus:border-[#16A34A] min-h-[44px]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="doctor-state" className="block text-sm font-semibold text-[#0F1F14] mb-1">
                3. State
              </label>
              <select
                id="doctor-state"
                value={stateName}
                onChange={(e) => handleStateChange(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
              >
                <option value="">Select state...</option>
                {INDIAN_STATES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="doctor-district" className="block text-sm font-semibold text-[#0F1F14] mb-1">
                District
              </label>
              <select
                id="doctor-district"
                value={districtName}
                onChange={(e) => setDistrictName(e.target.value)}
                disabled={!stateName}
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white disabled:bg-[#F7FAF7] min-h-[44px]"
              >
                <option value="">Select district...</option>
                {districtOptions.map((d) => (
                  <option key={d.name} value={d.name}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="symptoms" className="block text-sm font-semibold text-[#0F1F14] mb-1">
              4. Describe Crop Symptoms
            </label>
            <textarea
              id="symptoms"
              rows={3}
              value={symptoms}
              onChange={(e) => setSymptoms(e.target.value)}
              placeholder="e.g., Diamond-shaped grey spots on upper leaves, yellowing margins, sticky honeydew or caterpillars inside whorls..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm focus:outline-none focus:border-[#16A34A]"
            />
          </div>

          <div>
            <label htmlFor="doctor-lang" className="block text-sm font-semibold text-[#0F1F14] mb-1">
              Response Language
            </label>
            <select
              id="doctor-lang"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white focus:outline-none focus:border-[#16A34A] min-h-[44px]"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.nativeLabel}
                </option>
              ))}
            </select>
          </div>

          <label className="flex items-start gap-2.5 rounded-xl border border-[#DCE8DC] bg-[#F7FAF7] p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={isPublicShared}
              onChange={(e) => setIsPublicShared(e.target.checked)}
              className="mt-0.5 rounded border-[#CBD8CB] text-[#14532D] focus:ring-[#16A34A]"
            />
            <span className="text-xs text-[#334438]">
              <strong className="text-[#14532D] block">
                Share this diagnosis with KVK agronomist review queue
              </strong>
              Your crop photos remain private to your account unless you explicitly enable sharing.
            </span>
          </label>

          {error && (
            <div className="flex items-start gap-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-sm text-[#991B1B]">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {queueNotice && (
            <div className="flex items-start gap-2.5 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3 text-xs font-medium text-[#166534]">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{queueNotice}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 px-5 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] disabled:opacity-60 text-white font-semibold text-base flex items-center justify-center gap-2 transition-colors min-h-[48px]"
          >
            {loading ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>Analyzing {selectedImages.length || 1} Crop Input(s)...</span>
              </>
            ) : (
              <>
                <Upload className="w-5 h-5" />
                <span>Run AI Crop Diagnosis</span>
              </>
            )}
          </button>
        </form>

        <div className="lg:col-span-7 space-y-6">
          {!result && !loading && (
            <div className="rounded-2xl border border-[#DCE8DC] bg-white p-6 sm:p-8">
              <img
                src="/src/assets/images/crop_doctor_leaf_1796187733257.jpg"
                alt="Farmer inspecting crop leaves"
                referrerPolicy="no-referrer"
                className="w-full h-56 object-cover rounded-xl mb-5"
              />
              <h2 className="font-display text-xl font-semibold text-[#14532D]">
                Photo Tips for Reliable Plant Diagnosis
              </h2>
              <ul className="mt-3 space-y-2 text-sm text-[#4B5E50] list-disc pl-5">
                <li>Take up to 4 sharp daylight photos: close-up of the lesion or pest plus a wider plant view.</li>
                <li>Avoid motion blur or harsh dark shadows; if unclear, MARUTHAM will ask for a better photo instead of guessing.</li>
                <li>Select your crop growth stage and district so seasonal advisories match local farming conditions.</li>
              </ul>
            </div>
          )}

          {result && (
            <div className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-5">
              {result.imageQualityAdequate === false && (
                <div className="rounded-xl border border-[#F59E0B] bg-[#FFFBEB] p-4 flex items-start gap-3 text-sm text-[#92400E]">
                  <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-[#D97706]" />
                  <div>
                    <p className="font-bold">Clearer Photograph Needed</p>
                    <p className="mt-1 text-xs leading-relaxed">
                      {result.retakePhotoGuidance ||
                        "The uploaded image appears blurry, poorly lit, or lacks close-up symptom detail. Please capture a sharp daylight close-up and re-run diagnosis."}
                    </p>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#EEF4EE]">
                <div>
                  <p className="text-xs font-medium text-[#166534]">
                    {result.identifiedCrop} · {result.pathogenCategory} · Severity: {result.severityLevel}
                    {typeof result.confidenceScore === "number" ? (
                      <span className="font-mono tabular-nums"> · Confidence: {result.confidenceScore}%</span>
                    ) : (
                      <span> · Confidence: Unconfirmed</span>
                    )}
                  </p>
                  <h2 className="font-display text-2xl font-bold text-[#0F1F14] mt-1">
                    {result.diagnosisTitle}
                  </h2>
                  {result.modelVersion && (
                    <p className="text-[11px] text-[#5E7263] mt-1 font-mono">
                      Model: {result.modelVersion}
                    </p>
                  )}
                </div>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#166534]">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{result.imageQualityAdequate ? "Analysis Complete" : "Retake Recommended"}</span>
                </div>
              </div>

              {result.uncertaintyExplanation && (
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs text-[#334155]">
                  <span className="font-semibold text-[#0F1F14]">Diagnostic Certainty &amp; Notes: </span>
                  {result.uncertaintyExplanation}
                </div>
              )}

              {typeof result.confidenceScore === "number" && result.confidenceScore < 65 && (
                <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs text-[#92400E] flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Confidence is moderate ({result.confidenceScore}%). Please verify with an agronomist before applying chemical sprays.
                  </span>
                  <Link to="/expert-connect" className="font-bold underline text-[#78350F]">
                    Consult Expert Connect →
                  </Link>
                </div>
              )}

              {result.alternativeExplanations.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-[#14532D] mb-2">
                    Alternative Possible Explanations
                  </h3>
                  <div className="space-y-2">
                    {result.alternativeExplanations.map((alt, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl border border-[#E2EDE2] bg-[#FAFDF9] px-3.5 py-2.5 text-xs"
                      >
                        <p className="font-semibold text-[#0F1F14]">
                          {alt.title}{" "}
                          <span className="font-normal text-[#5E7263]">({alt.category})</span>
                        </p>
                        <p className="text-[#4B5E50] mt-0.5">{alt.reason}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {groundedNames.length > 0 && (
                <p className="text-xs text-[#4B5E50]">
                  Reference datasets consulted: {groundedNames.join(", ")}
                </p>
              )}

              {result.symptomsObserved.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-[#14532D] mb-2">Observed Symptoms</h3>
                  <ul className="list-disc pl-5 space-y-1 text-sm text-[#334438]">
                    {result.symptomsObserved.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                <div className="rounded-xl bg-[#F4F9F4] p-4 border border-[#DCE8DC]">
                  <h3 className="text-sm font-semibold text-[#14532D] mb-2">
                    Recommended Next Steps &amp; Organic IPM
                  </h3>
                  {result.organicTreatment.length > 0 ? (
                    <ul className="list-disc pl-4 space-y-1.5 text-sm text-[#334438]">
                      {result.organicTreatment.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-[#5E7263]">
                      No treatment listed until symptoms or clearer photos are confirmed.
                    </p>
                  )}
                </div>

                <div className="rounded-xl bg-[#F8FAFC] p-4 border border-[#E2E8F0]">
                  <h3 className="text-sm font-semibold text-[#0F1F14] mb-2">
                    Chemical Option (Verify Label &amp; KVK Advice)
                  </h3>
                  {result.chemicalTreatment.length > 0 ? (
                    <ul className="list-disc pl-4 space-y-1.5 text-sm text-[#334438]">
                      {result.chemicalTreatment.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-[#5E7263]">
                      Chemical control withheld until diagnosis clarity is sufficient.
                    </p>
                  )}
                </div>
              </div>

              {result.preventionChecklist.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-[#14532D] mb-2">Prevention Checklist</h3>
                  <ul className="list-disc pl-5 space-y-1 text-sm text-[#334438]">
                    {result.preventionChecklist.map((p, i) => (
                      <li key={i}>{p}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="pt-3 border-t border-[#EEF4EE] text-sm text-[#4B5E50] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-[#0F1F14]">Expert Consultation: </span>
                  {result.whenToCallExpert}
                </div>
                <Link
                  to="/expert-connect"
                  className="text-xs font-semibold text-[#0f4c29] hover:underline shrink-0"
                >
                  Open Expert Connect →
                </Link>
              </div>
            </div>
          )}

          {recentScans.length > 0 && (
            <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-[#14532D]">
                  Your Diagnosis History &amp; Follow-up ({recentScans.length})
                </h3>
                <span className="text-xs text-[#5E7263]">Private unless shared</span>
              </div>
              <div className="divide-y divide-[#EEF4EE]">
                {recentScans.slice(0, 8).map((scan) => (
                  <div key={scan.id} className="py-3.5 space-y-2 text-sm">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                      <div className="flex items-start gap-3">
                        {scan.imageDataUrl && (
                          <img
                            src={scan.imageDataUrl}
                            alt={scan.identifiedCrop}
                            className="w-14 h-14 rounded-lg object-cover border border-[#DCE8DC] shrink-0"
                          />
                        )}
                        <div>
                          <p className="font-semibold text-[#0F1F14]">
                            {scan.agronomistOverrideTitle || scan.diagnosisTitle}
                          </p>
                          <p className="text-xs text-[#5E7263]">
                            {scan.identifiedCrop}
                            {scan.growthStage ? ` · ${scan.growthStage}` : ""}
                            {scan.confidenceScore !== null ? (
                              <span className="font-mono tabular-nums"> · {scan.confidenceScore}%</span>
                            ) : (
                              " · Confidence unconfirmed"
                            )}
                            {scan.modelVersion ? ` · ${scan.modelVersion}` : ""}
                          </p>
                          {scan.agronomistNotes && (
                            <p className="text-xs text-[#166534] mt-0.5">
                              Agronomist note: {scan.agronomistNotes}
                            </p>
                          )}
                        </div>
                      </div>

                      <span
                        className={`text-xs font-semibold px-2.5 py-1 rounded-md border w-fit shrink-0 ${
                          scan.reviewStatus === "overridden"
                            ? "bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]"
                            : scan.reviewStatus === "approved"
                            ? "bg-[#DCFCE7] text-[#166534] border-[#BBF7D0]"
                            : "bg-[#F8FAFC] text-[#475569] border-[#E2E8F0]"
                        }`}
                      >
                        {scan.reviewStatus === "overridden"
                          ? "Agronomist Updated"
                          : scan.reviewStatus === "approved"
                          ? "Verified"
                          : scan.isPublicShared
                          ? "Queued for Review"
                          : "Private Draft"}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-2">
                        <label
                          htmlFor={`followup-${scan.id}`}
                          className="text-xs text-[#5E7263] font-medium"
                        >
                          Follow-up:
                        </label>
                        <select
                          id={`followup-${scan.id}`}
                          value={scan.followUpStatus || "monitoring"}
                          disabled={updatingScanId === scan.id}
                          onChange={(e) =>
                            void handleFollowUpChange(
                              scan.id,
                              e.target.value as NonNullable<CropDiagnosisReview["followUpStatus"]>
                            )
                          }
                          className="px-2.5 py-1 rounded-lg border border-[#CBD8CB] bg-white text-xs font-medium text-[#0F1F14]"
                        >
                          {FOLLOW_UP_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <button
                        type="button"
                        disabled={updatingScanId === scan.id}
                        onClick={() => void handlePrivacyToggle(scan)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-lg border border-[#DCE8DC] bg-[#F7FAF7] hover:bg-[#EAF5EC] text-[#334438]"
                      >
                        {scan.isPublicShared ? (
                          <>
                            <Share2 className="w-3.5 h-3.5 text-[#16A34A]" />
                            <span>Shared with KVK Queue (Make Private)</span>
                          </>
                        ) : (
                          <>
                            <Lock className="w-3.5 h-3.5 text-[#5E7263]" />
                            <span>Private Photo (Share with KVK)</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <DatasetIntegrationBanner moduleName="AI Crop Doctor" />
    </div>
  );
}

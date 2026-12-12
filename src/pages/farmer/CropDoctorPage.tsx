import {
  AlertCircle,
  AlertTriangle,
  Camera,
  CheckCircle2,
  CloudSun,
  FlaskConical,
  Loader2,
  Lock,
  MapPin,
  Mic,
  MicOff,
  Plus,
  RefreshCw,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  WifiOff,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { PageHeader } from "../../components/PageHeader";
import { SmartImage } from "../../components/SmartImage";
import { useAuth } from "../../context/AuthContext";
import { useDemoSimulator } from "../../context/DemoSimulatorContext";
import { useLanguage } from "../../context/LanguageContext";
import {
  DEMO_CROP_DOCTOR_SAMPLE,
  DEMO_CROP_DOCTOR_WEATHER,
} from "../../data/publicDemoData";
import {
  CROP_GROWTH_STAGE_OPTIONS,
  findDistrictGeo,
  getDistrictsForState,
  INDIAN_STATES,
} from "../../data/indiaLocations";
import { useOnlineStatus } from "../../hooks/useOnlineStatus";
import {
  saveCropDiagnosisToQueue,
  subscribeFarmerCropDiagnoses,
  updateFarmerDiagnosisMetaInFirebase,
} from "../../services/adminRealtimeService";
import { apiFetch } from "../../services/apiClient";
import { subscribeDatasets } from "../../services/firestoreService";
import {
  enqueueOfflineCropScan,
  listOfflineCropScans,
  removeOfflineCropScan,
  type OfflineCropScanRecord,
} from "../../services/offlineDb";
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
  expertVerificationRequired?: boolean;
  uncertaintyExplanation: string;
  imageQualityAdequate: boolean;
  retakePhotoGuidance: string;
  weatherInteractionNote?: string;
  possibleCauses?: string[];
  alternativeExplanations: AlternativeExplanation[];
  symptomsObserved: string[];
  organicTreatment: string[];
  chemicalTreatment: string[];
  preventionChecklist: string[];
  whenToCallExpert: string;
  referenceSources?: string[];
}

interface WeatherSnapshotPayload {
  temperatureC: number | null;
  humidityPct: number | null;
  windKmh: number | null;
  forecast7DayRainMm: number | null;
  spraySuitability: string;
}

interface CropDoctorStatusPayload {
  available: boolean;
  supportedMimeTypes: string[];
  maxFileSizeMb: number;
  maxImages: number;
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
  const { demo, isDemoActive } = useDemoSimulator();
  const { language, setLanguage, availableLanguages, speechLocale, t } = useLanguage();
  const browserOnline = useOnlineStatus();
  const effectiveOnline = browserOnline && !(isDemoActive && demo.scenario === "offline_field");

  const [cropPreset, setCropPreset] = useState("");
  const [cropName, setCropName] = useState("");
  const [growthStage, setGrowthStage] = useState<string>(CROP_GROWTH_STAGE_OPTIONS[3]);
  const [stateName, setStateName] = useState<string>(user?.state || "Karnataka");
  const [districtName, setDistrictName] = useState<string>(user?.district || "Mandya");
  const [symptoms, setSymptoms] = useState("");
  const [isPublicShared, setIsPublicShared] = useState(false);
  const [outbreakOptIn, setOutbreakOptIn] = useState(false);

  // Consented Geo & Weather context
  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lon: number; accuracyM?: number } | null>(
    null
  );
  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsNotice, setGpsNotice] = useState<string | null>(null);
  const [weatherContext, setWeatherContext] = useState<WeatherSnapshotPayload | null>(null);

  const [syncingOffline, setSyncingOffline] = useState(false);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<any | null>(null);

  const handleToggleListening = () => {
    if (listening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      setListening(false);
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: new () => any;
      webkitSpeechRecognition?: new () => any;
    };
    const RecCtor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!RecCtor) {
      setError("Speech recognition is not supported in this browser. Please use Chrome, Edge, or Safari.");
      return;
    }

    try {
      const rec = new RecCtor();
      rec.lang = speechLocale || "en-IN";
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event: any) => {
        const transcript = event.results?.[0]?.[0]?.transcript || "";
        if (transcript.trim()) {
          setSymptoms((prev) => (prev ? `${prev} ${transcript.trim()}` : transcript.trim()));
        }
      };
      rec.onerror = () => {
        setListening(false);
      };
      rec.onend = () => {
        setListening(false);
      };
      recognitionRef.current = rec;
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  };

  const districtOptions = stateName ? getDistrictsForState(stateName) : [];
  const districtGeo = useMemo(
    () => findDistrictGeo(stateName, districtName),
    [stateName, districtName]
  );
  const scanLat = gpsCoords?.lat ?? districtGeo.lat;
  const scanLon = gpsCoords?.lon ?? districtGeo.lon;
  const [selectedImages, setSelectedImages] = useState<SelectedCropImage[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [queueNotice, setQueueNotice] = useState<string | null>(null);
  const [result, setResult] = useState<DiagnosisResult | null>(null);
  const [liveDatasets, setLiveDatasets] = useState<DatasetItem[]>([]);
  const [recentScans, setRecentScans] = useState<CropDiagnosisReview[]>([]);
  const [doctorStatus, setDoctorStatus] = useState<CropDoctorStatusPayload | null>(null);
  const [updatingScanId, setUpdatingScanId] = useState<string | null>(null);
  const [offlineScans, setOfflineScans] = useState<OfflineCropScanRecord[]>([]);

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
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    void listOfflineCropScans().then(setOfflineScans);
  }, []);

  useEffect(() => {
    if (!user?.id || !user.emailVerified) {
      setRecentScans([]);
      return;
    }
    const unsub = subscribeFarmerCropDiagnoses(user.id, setRecentScans, () => {});
    return () => unsub();
  }, [user?.id, user?.emailVerified]);

  const handleRequestGps = () => {
    if (!("geolocation" in navigator)) {
      setGpsNotice("Browser geolocation unavailable; using district center coordinates.");
      return;
    }
    setLocatingGps(true);
    setGpsNotice(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsCoords({
          lat: Number(pos.coords.latitude.toFixed(5)),
          lon: Number(pos.coords.longitude.toFixed(5)),
          accuracyM: Math.round(pos.coords.accuracy),
        });
        setGpsNotice("Farm GPS linked for live local weather & 10 km radar alerts.");
        setLocatingGps(false);
      },
      () => {
        setGpsNotice(
          "Location permission declined. Using your selected district center instead."
        );
        setLocatingGps(false);
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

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

    // Honest Offline Field Mode handling: queue inside IndexedDB cleanly instead of faking inference
    if (!effectiveOnline) {
      await enqueueOfflineCropScan({
        cropName: cropName.trim() || cropPreset || "Unspecified Crop",
        growthStage,
        state: stateName,
        district: districtName,
        symptoms: symptoms.trim(),
        language,
        lat: scanLat,
        lon: scanLon,
        images: selectedImages.map((img) => ({
          imageBase64: img.imageBase64,
          mimeType: img.mimeType,
          fileName: img.fileName,
        })),
        outbreakOptIn,
      });
      setOfflineScans(await listOfflineCropScans());
      setQueueNotice(
        "Offline — your crop scan is safely queued on this device (IndexedDB) and will upload for AI analysis once connectivity returns."
      );
      return;
    }

    setLoading(true);
    try {
      const datasetContext = liveDatasets
        .slice(0, 3)
        .map(
          (d) =>
            `Dataset "${d.name}" (${d.rowCount} records): ${JSON.stringify(
              d.previewRows.slice(0, 3)
            )}`
        )
        .join("\n");

      const soilSummary = user?.soilType
        ? `Farmer Soil Profile: ${user.soilType}, Irrigation: ${user.irrigationAvailability || "Standard"}`
        : undefined;

      const res = await apiFetch<{
        diagnosis: DiagnosisResult;
        weatherContext?: WeatherSnapshotPayload | null;
        outbreakClusterRecorded?: boolean;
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
          lat: scanLat,
          lon: scanLon,
          soilSummary,
          outbreakOptIn,
          symptoms: symptoms.trim() || undefined,
          language,
          datasetContext: datasetContext || undefined,
        }),
      });

      setResult(res.diagnosis);
      setWeatherContext(res.weatherContext || null);


      if (user?.id) {
        const locationLabel = [districtName || user.district, stateName || user.state]
          .filter(Boolean)
          .join(", ");
        await saveCropDiagnosisToQueue({
          farmerName: user.fullName || user.email,
          farmerLocation: locationLabel || "India",
          state: stateName || user.state || "",
          district: districtName || user.district || "",
          cropName: cropName.trim() || res.diagnosis.identifiedCrop,
          growthStage,
          symptoms: symptoms.trim(),
          imageDataUrl: selectedImages[0]?.previewUrl || "",
          imageDataUrls: selectedImages.map((img) => img.previewUrl),
          isPublicShared,
          diagnosis: res.diagnosis,
        });
        setQueueNotice(
          res.outbreakClusterRecorded
            ? "Saved to your diagnosis history and contributed anonymously to the 10 km Outbreak Radar."
            : isPublicShared
            ? "Saved to your diagnosis history and shared with KVK agronomist review queue."
            : "Saved privately to your personal MARUTHAM diagnosis history."
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not analyze crop image.";
      if (!user) {
        if (!result) {
          setResult(DEMO_CROP_DOCTOR_SAMPLE);
          setWeatherContext(DEMO_CROP_DOCTOR_WEATHER);
        }
        setQueueNotice(
          "Public Demo limit reached or live AI backend offline — displaying sample Paddy Leaf Blast preview. Sign in for full authenticated diagnostics."
        );
        setError(null);
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleLoadSampleDiagnosis = () => {
    setCropPreset("Paddy (Rice)");
    setCropName("Paddy (MTU-1010)");
    setGrowthStage("Vegetative");
    setStateName("Karnataka");
    setDistrictName("Mandya");
    setSymptoms(
      "Spindle-shaped necrotic spots with ash-grey centers and brown margins on lower and middle paddy leaves."
    );
    setResult(DEMO_CROP_DOCTOR_SAMPLE);
    setWeatherContext(DEMO_CROP_DOCTOR_WEATHER);
    setError(null);
    setQueueNotice(
      "Sample Demonstration Diagnosis loaded (Mandya Paddy Block). Read-only preview — nothing was saved to the database."
    );
  };

  const handleSyncQueuedScans = async () => {
    if (!effectiveOnline || offlineScans.length === 0) return;
    setSyncingOffline(true);
    setError(null);
    const pending = offlineScans.filter((s) => s.syncStatus !== "synced");
    for (const item of pending) {
      try {
        const res = await apiFetch<{ diagnosis: DiagnosisResult }>("/api/ai/crop-doctor", {
          method: "POST",
          body: JSON.stringify({
            images: item.images,
            cropName: item.cropName,
            growthStage: item.growthStage,
            state: item.state,
            district: item.district,
            lat: item.lat,
            lon: item.lon,
            symptoms: item.symptoms || undefined,
            language: item.language,
            outbreakOptIn: item.outbreakOptIn,
          }),
        });
        setResult(res.diagnosis);
        await removeOfflineCropScan(item.queueId);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Some offline scans could not sync.");
      }
    }
    setOfflineScans(await listOfflineCropScans());
    setSyncingOffline(false);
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
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 pb-24 md:pb-10">
      <PageHeader
        title={t("cropDoctor.title")}
        subtitle={t("cropDoctor.subtitle")}
      />

      {!effectiveOnline && (
        <div className="mb-5 rounded-2xl border border-amber-300 bg-amber-50 p-4 flex items-center justify-between gap-3 text-xs sm:text-sm text-amber-950">
          <div className="flex items-center gap-2.5">
            <WifiOff className="w-5 h-5 text-amber-700 shrink-0" />
            <span>{t("cropDoctor.offlineBanner")}</span>
          </div>
          <Link to="/pest-library" className="font-semibold underline shrink-0">
            {t("nav.pestLibrary")}
          </Link>
        </div>
      )}

      {offlineScans.length > 0 && (
        <div className="mb-5 rounded-2xl border border-[#DCE8DC] bg-white p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs sm:text-sm text-[#14532D]">
            <strong>{offlineScans.length}</strong> offline crop scan(s) queued in device IndexedDB
            storage.
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!effectiveOnline || syncingOffline}
              onClick={() => void handleSyncQueuedScans()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0f4c29] disabled:opacity-50 text-white text-xs font-semibold min-h-[38px]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingOffline ? "animate-spin" : ""}`} />
              <span>{syncingOffline ? t("common.pleaseWait") : t("cropDoctor.syncOfflineBtn")}</span>
            </button>
          </div>
        </div>
      )}

      {(doctorStatus || !user) && (
        <div className="mb-6 rounded-2xl border border-[#DCE8DC] bg-[#F4F9F4] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#334438]">
          <div>
            <p className="font-semibold text-[#14532D]">
              {t("cropDoctor.title")} · {t("cropDoctor.uploadPhotos")} ({doctorStatus?.maxFileSizeMb ?? 10} MB)
            </p>
            <p className="mt-0.5">
              {doctorStatus?.calibrationNote ||
                "Explore Crop Doctor using sample diagnostics or upload a crop photo (public demo rate limits apply)."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!user && (
              <button
                type="button"
                onClick={handleLoadSampleDiagnosis}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] text-white font-semibold"
              >
                <FlaskConical className="w-3.5 h-3.5" />
                <span>Load Sample Diagnosis (Demo)</span>
              </button>
            )}
            <Link
              to="/pest-library"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white hover:bg-[#EFF7F0] text-[#14532D] font-semibold"
            >
              <span>{t("nav.pestLibrary")}</span>
            </Link>
            <Link
              to="/expert-connect"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#CBD8CB] bg-white hover:bg-[#EFF7F0] text-[#0f4c29] font-semibold"
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>{t("nav.expertConnect")}</span>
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
                {t("cropDoctor.uploadPhotos")} ({selectedImages.length}/{MAX_IMAGES})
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
                    <SmartImage
                      src={img.previewUrl}
                      alt={img.fileName}
                      fallbackTitle={img.fileName}
                      containerClassName="w-full h-28"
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

          {/* Geo Permission Request & District Selector */}
          <div className="rounded-xl border border-[#DCE8DC] bg-[#F7FAF7] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#14532D] flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#16A34A]" />
                <span>Farm Location &amp; Live Weather Context</span>
              </span>
              <button
                type="button"
                onClick={handleRequestGps}
                disabled={locatingGps}
                className="px-2.5 py-1.5 rounded-lg border border-[#B7D1B7] bg-white text-[11px] font-semibold text-[#14532D] hover:bg-[#EAF5EC] min-h-[32px]"
              >
                {locatingGps
                  ? "Locating..."
                  : gpsCoords
                  ? "GPS Active ✓"
                  : "Use Farm GPS"}
              </button>
            </div>
            {gpsNotice && <p className="text-[11px] text-[#4B5E50]">{gpsNotice}</p>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <select
                aria-label="State"
                value={stateName}
                onChange={(e) => handleStateChange(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB] text-xs bg-white min-h-[40px]"
              >
                <option value="">Select state...</option>
                {INDIAN_STATES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>

              <select
                aria-label="District"
                value={districtName}
                onChange={(e) => setDistrictName(e.target.value)}
                disabled={!stateName}
                className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB] text-xs bg-white min-h-[40px]"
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="crop-preset" className="block text-sm font-semibold text-[#0F1F14] mb-1">
                {t("cropDoctor.cropLabel")}
              </label>
              <select
                id="crop-preset"
                value={cropPreset}
                onChange={(e) => handlePresetChange(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
              >
                <option value="">{t("cropDoctor.cropLabel")}...</option>
                {COMMON_INDIAN_CROPS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                <option value="__other__">Other Crop</option>
              </select>
            </div>

            <div>
              <label htmlFor="growth-stage" className="block text-sm font-semibold text-[#0F1F14] mb-1">
                {t("cropDoctor.growthStageLabel")}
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
              {t("cropDoctor.cropLabel")}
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

          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="symptoms" className="block text-sm font-semibold text-[#0F1F14]">
                {t("cropDoctor.symptomsLabel")}
              </label>
              <button
                type="button"
                onClick={handleToggleListening}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  listening
                    ? "bg-red-600 text-white animate-pulse"
                    : "bg-[#EAF5EC] hover:bg-[#D5EEDB] text-[#14532D]"
                }`}
                title={listening ? t("assistant.voiceStop") : t("cropDoctor.speakSymptoms")}
              >
                {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                <span>{listening ? t("assistant.voiceStop") : t("cropDoctor.speakSymptoms")}</span>
              </button>
            </div>
            <textarea
              id="symptoms"
              rows={3}
              value={symptoms}
              onChange={(e) => setSymptoms(e.target.value)}
              placeholder={t("cropDoctor.symptomsPlaceholder")}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm focus:outline-none focus:border-[#16A34A]"
            />
          </div>

          <div>
            <label htmlFor="doctor-lang" className="block text-sm font-semibold text-[#0F1F14] mb-1">
              {t("common.language")}
            </label>
            <select
              id="doctor-lang"
              value={language}
              onChange={(e) => void setLanguage(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white focus:outline-none focus:border-[#16A34A] min-h-[44px]"
            >
              {availableLanguages.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.nativeLabel}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <label className="flex items-start gap-2.5 rounded-xl border border-[#DCE8DC] bg-[#F7FAF7] p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={outbreakOptIn}
                onChange={(e) => setOutbreakOptIn(e.target.checked)}
                className="mt-0.5 rounded border-[#CBD8CB] text-[#14532D]"
              />
              <span className="text-xs text-[#334438]">
                <strong className="text-[#14532D] block">
                  Contribute anonymously to 10 km Outbreak Radar
                </strong>
                Only a ~1.5 km anonymized grid cell &amp; disease label are shared to warn nearby farmers—your exact farm GPS is never exposed.
              </span>
            </label>

            <label className="flex items-start gap-2.5 rounded-xl border border-[#DCE8DC] bg-[#F7FAF7] p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={isPublicShared}
                onChange={(e) => setIsPublicShared(e.target.checked)}
                className="mt-0.5 rounded border-[#CBD8CB] text-[#14532D]"
              />
              <span className="text-xs text-[#334438]">
                <strong className="text-[#14532D] block">
                  Share this diagnosis with KVK agronomist review queue
                </strong>
                Photos remain private unless explicitly shared.
              </span>
            </label>
          </div>

          {error && (
            <div className="flex items-start justify-between gap-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs sm:text-sm text-[#991B1B]">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-red-600" />
                <span className="leading-snug">{error}</span>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 transition-colors"
              >
                Retry
              </button>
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
                <span>{t("cropDoctor.analyzing")}</span>
              </>
            ) : !effectiveOnline ? (
              <>
                <WifiOff className="w-5 h-5" />
                <span>{t("cropDoctor.queueOfflineBtn")}</span>
              </>
            ) : (
              <>
                <Upload className="w-5 h-5" />
                <span>{t("cropDoctor.analyzeBtn")}</span>
              </>
            )}
          </button>
        </form>

        <div className="lg:col-span-7 space-y-6">
          {!result && !loading && (
            <div className="rounded-2xl border border-[#DCE8DC] bg-white p-6 sm:p-8">
              <div className="w-full h-56 rounded-xl overflow-hidden mb-5 bg-[#EFF7F0]">
                <SmartImage
                  src="/assets/images/crop_doctor_leaf_1796187733257.jpg"
                  alt="Farmer inspecting crop leaves for early signs of disease"
                  fallbackTitle="AI Crop Doctor"
                  className="w-full h-full object-cover"
                />
              </div>
              <h2 className="font-display text-xl font-semibold text-[#14532D]">
                Photo Tips for Reliable Plant Diagnosis
              </h2>
              <ul className="mt-3 space-y-2 text-sm text-[#4B5E50] list-disc pl-5">
                <li>Take up to 4 sharp daylight photos: close-up of the lesion or pest plus a wider plant view.</li>
                <li>Enable Farm GPS or choose your district so live humidity, temperature, and rain data refine spray &amp; fungal advisories.</li>
                <li>Confidence scores below 75% automatically recommend Expert Connect verification before chemical spraying.</li>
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
                        "The uploaded image appears blurry or poorly lit. Please capture a sharp daylight close-up and re-run diagnosis."}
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
                </div>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#166534]">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{result.imageQualityAdequate ? "Analysis Complete" : "Retake Recommended"}</span>
                </div>
              </div>

              {weatherContext && (
                <div className="rounded-xl border border-[#DCE8DC] bg-[#F4F9F4] p-3.5 text-xs text-[#14532D] space-y-1">
                  <p className="font-semibold flex items-center gap-1.5">
                    <CloudSun className="w-4 h-4 text-[#16A34A]" />
                    <span>
                      Live Local Weather: {weatherContext.temperatureC ?? "—"}°C ·{" "}
                      {weatherContext.humidityPct ?? "—"}% RH · Wind{" "}
                      {weatherContext.windKmh ?? "—"} km/h
                    </span>
                  </p>
                  <p className="text-[#334438]">{weatherContext.spraySuitability}</p>
                  {result.weatherInteractionNote && (
                    <p className="text-[#4B5E50]">{result.weatherInteractionNote}</p>
                  )}
                </div>
              )}

              {(result.expertVerificationRequired ||
                result.confidenceScore === null ||
                result.confidenceScore < 75) && (
                <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs text-[#92400E] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0 text-[#D97706]" />
                    <span>
                      <strong>{t("cropDoctor.expertWarning")}:</strong>{" "}
                      {result.confidenceScore !== null ? `${result.confidenceScore}% (<75%)` : "—"}
                    </span>
                  </div>
                  <Link to="/expert-connect" className="font-bold underline text-[#78350F]">
                    {t("nav.expertConnect")} →
                  </Link>
                </div>
              )}

              {result.uncertaintyExplanation && (
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs text-[#334155]">
                  <span className="font-semibold text-[#0F1F14]">{t("cropDoctor.diagnosisHeading")}: </span>
                  {result.uncertaintyExplanation}
                </div>
              )}

              {result.possibleCauses && result.possibleCauses.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-[#14532D] mb-1.5">Possible Causes</h3>
                  <ul className="list-disc pl-5 space-y-1 text-sm text-[#334438]">
                    {result.possibleCauses.map((c, idx) => (
                      <li key={idx}>{c}</li>
                    ))}
                  </ul>
                </div>
              )}

              {result.symptomsObserved.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-[#14532D] mb-1.5">Visible Symptoms</h3>
                  <ul className="list-disc pl-5 space-y-1 text-sm text-[#334438]">
                    {result.symptomsObserved.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                <div className="rounded-xl bg-[#F4F9F4] p-4 border border-[#DCE8DC]">
                  <h3 className="text-sm font-semibold text-[#14532D] mb-2">
                    {t("cropDoctor.organicTitle")}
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
                  <h3 className="text-sm font-semibold text-[#0F1F14] mb-1">
                    {t("cropDoctor.chemicalTitle")}
                  </h3>
                  <p className="text-[11px] text-[#64748B] mb-2">
                    Follow approved product labels, wear PPE, and observe Pre-Harvest Intervals (PHI).
                  </p>
                  {result.chemicalTreatment.length > 0 ? (
                    <ul className="list-disc pl-4 space-y-1.5 text-sm text-[#334438]">
                      {result.chemicalTreatment.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-[#5E7263]">
                      Chemical option withheld until diagnosis clarity is sufficient.
                    </p>
                  )}
                </div>
              </div>

              {result.preventionChecklist.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-[#14532D] mb-1.5">
                    {t("cropDoctor.preventionTitle")}
                  </h3>
                  <ul className="list-disc pl-5 space-y-1 text-sm text-[#334438]">
                    {result.preventionChecklist.map((p, i) => (
                      <li key={i}>{p}</li>
                    ))}
                  </ul>
                </div>
              )}

              {result.referenceSources && result.referenceSources.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#EEF4EE] text-[11px] text-[#4B5E50]">
                  <span className="font-semibold text-[#14532D]">Sources:</span>
                  {result.referenceSources.map((src, i) => (
                    <span
                      key={i}
                      className="px-2 py-0.5 rounded-md bg-[#F4F9F4] border border-[#DCE8DC]"
                    >
                      {src}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}



          {recentScans.length > 0 && (
            <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-[#14532D]">
                  {t("cropDoctor.recentScans")} ({recentScans.length})
                </h3>
                <span className="text-xs text-[#5E7263]">Private unless shared</span>
              </div>
              <div className="divide-y divide-[#EEF4EE]">
                {recentScans.slice(0, 8).map((scan) => (
                  <div key={scan.id} className="py-3.5 space-y-2 text-sm">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                      <div className="flex items-start gap-3">
                        {scan.imageDataUrl && (
                          <SmartImage
                            src={scan.imageDataUrl}
                            alt={scan.identifiedCrop}
                            fallbackTitle={scan.identifiedCrop}
                            containerClassName="w-14 h-14 rounded-lg border border-[#DCE8DC] overflow-hidden shrink-0"
                            className="w-14 h-14 rounded-lg object-cover"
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
    </div>
  );
}

import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from "firebase/firestore";
import { onValue, ref as rtdbRef, set as rtdbSet, update as rtdbUpdate } from "firebase/database";
import { REGIONAL_MANDI_RATES } from "../data/curatedAgriCatalog";
import type {
  AuthUser,
  CropDiagnosisReview,
  FieldTelemetryZone,
  MandiPriceEntry,
  TelemetryHistoryPoint,
} from "../types/marutham";
import {
  auth,
  db,
  handleFirestoreError,
  hasFirebaseSessionForUid,
  OperationType,
  rtdb,
  sanitizeText,
  timestampToIso,
} from "./firebase";
import { logAdminActivityInFirebase } from "./firestoreService";

function makeSafeDocId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "item";
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9]/g, "").slice(0, 14)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${cleanPrefix}_${rand}`;
}

function clampNumber(val: unknown, min: number, max: number, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeStringArray(arr: unknown, maxItems = 15, maxLen = 280): string[] {
  if (!Array.isArray(arr)) return [];
  return arr
    .map((item) => sanitizeText(item, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

export async function compressLeafDataUrl(dataUrl: string, maxLength = 240000): Promise<string> {
  if (!dataUrl || typeof dataUrl !== "string") return "";
  if (dataUrl.length <= maxLength) return dataUrl;
  if (typeof document === "undefined") return dataUrl.slice(0, maxLength);

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 640;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round((img.width || maxDim) * scale));
        canvas.height = Math.max(1, Math.round((img.height || maxDim) * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve("");
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        let compressed = canvas.toDataURL("image/jpeg", 0.72);
        if (compressed.length > maxLength) {
          compressed = canvas.toDataURL("image/jpeg", 0.45);
        }
        resolve(compressed.length <= maxLength ? compressed : "");
      } catch {
        resolve("");
      }
    };
    img.onerror = () => resolve("");
    img.src = dataUrl;
  });
}

// ---------------------------------------------------------------------------
// 1. LIVE MANDI MARKET PRICES (/mandi_prices)
// ---------------------------------------------------------------------------

function mapMandiDoc(raw: Record<string, unknown>, id: string): MandiPriceEntry {
  return {
    id: String(raw.id || id),
    commodity: String(raw.commodity || ""),
    variety: String(raw.variety || ""),
    state: String(raw.state || ""),
    district: String(raw.district || ""),
    market: String(raw.market || ""),
    unit: String(raw.unit || "Quintal"),
    minPrice: Number(raw.minPrice) || 0,
    modalPrice: Number(raw.modalPrice) || 0,
    maxPrice: Number(raw.maxPrice) || 0,
    trend: String(raw.trend || "Steady"),
    updatedByEmail: String(raw.updatedByEmail || ""),
    createdAt: timestampToIso(raw.createdAt),
    updatedAt: timestampToIso(raw.updatedAt),
  };
}

export function subscribeMandiPrices(
  onData: (rows: MandiPriceEntry[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, "mandi_prices"), orderBy("updatedAt", "desc"));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => mapMandiDoc(d.data(), d.id)));
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, "mandi_prices");
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export async function seedInitialMandiPricesInFirebase(actorEmail: string): Promise<number> {
  const existing = await getDocs(collection(db, "mandi_prices"));
  if (!existing.empty) return 0;

  let count = 0;
  for (let i = 0; i < REGIONAL_MANDI_RATES.length; i += 1) {
    const rate = REGIONAL_MANDI_RATES[i];
    const id = `mandi_${i + 1}_${rate.commodity
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 32)}`;
    try {
      await setDoc(doc(db, "mandi_prices", id), {
        id,
        commodity: sanitizeText(rate.commodity, 140),
        variety: sanitizeText(rate.variety, 140),
        state: sanitizeText(rate.state, 100),
        district: sanitizeText(rate.district, 100),
        market: sanitizeText(rate.market, 160),
        unit: sanitizeText(rate.unit, 60),
        minPrice: clampNumber(rate.minPrice, 0, 1000000, 0),
        modalPrice: clampNumber(rate.modalPrice, 0, 1000000, 0),
        maxPrice: clampNumber(rate.maxPrice, 0, 1000000, 0),
        trend: sanitizeText(rate.trend, 80) || "Steady",
        updatedByEmail: sanitizeText(actorEmail, 200),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      count += 1;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `mandi_prices/${id}`);
    }
  }

  await logAdminActivityInFirebase(
    actorEmail,
    "MANDI_SEED",
    "mandi_prices",
    "seed_batch",
    `Initialized ${count} regional APMC mandi benchmark rates in Firestore`
  );
  return count;
}

export async function saveMandiPriceInFirebase(
  input: {
    id?: string;
    commodity: string;
    variety: string;
    state: string;
    district: string;
    market: string;
    unit: string;
    minPrice: number;
    modalPrice: number;
    maxPrice: number;
    trend: string;
  },
  actor: AuthUser
): Promise<string> {
  const minP = clampNumber(input.minPrice, 0, 1000000, 0);
  const modalP = clampNumber(input.modalPrice, 0, 1000000, minP);
  const maxP = Math.max(modalP, clampNumber(input.maxPrice, 0, 1000000, modalP));
  const isEdit = Boolean(input.id);
  const id = input.id ? sanitizeText(input.id, 128) : makeSafeDocId("mandi");

  const payload = {
    commodity: sanitizeText(input.commodity, 140),
    variety: sanitizeText(input.variety, 140),
    state: sanitizeText(input.state, 100),
    district: sanitizeText(input.district, 100),
    market: sanitizeText(input.market, 160),
    unit: sanitizeText(input.unit || "Quintal", 60),
    minPrice: minP,
    modalPrice: modalP,
    maxPrice: maxP,
    trend: sanitizeText(input.trend || "Steady", 80),
    updatedByEmail: sanitizeText(actor.email, 200),
    updatedAt: serverTimestamp(),
  };

  try {
    if (isEdit) {
      await updateDoc(doc(db, "mandi_prices", id), payload);
    } else {
      await setDoc(doc(db, "mandi_prices", id), {
        id,
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, isEdit ? OperationType.UPDATE : OperationType.CREATE, `mandi_prices/${id}`);
  }

  await logAdminActivityInFirebase(
    actor.email,
    isEdit ? "MANDI_UPDATE" : "MANDI_CREATE",
    "mandi_price",
    id,
    `${isEdit ? "Updated" : "Added"} ${payload.commodity} (${payload.market}, ${payload.state}) at Rs. ${payload.modalPrice}/${payload.unit}`
  );
  return id;
}

export async function deleteMandiPriceInFirebase(
  entry: MandiPriceEntry,
  actor: AuthUser
): Promise<void> {
  try {
    await deleteDoc(doc(db, "mandi_prices", entry.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `mandi_prices/${entry.id}`);
  }

  await logAdminActivityInFirebase(
    actor.email,
    "MANDI_DELETE",
    "mandi_price",
    entry.id,
    `Deleted mandi rate for ${entry.commodity} (${entry.market}, ${entry.state})`
  );
}

// ---------------------------------------------------------------------------
// 2. CROP DIAGNOSTICS AI QUEUE (/crop_diagnoses)
// ---------------------------------------------------------------------------

function mapDiagnosisDoc(raw: Record<string, unknown>, id: string): CropDiagnosisReview {
  const status = raw.reviewStatus;
  const followUp = raw.followUpStatus;
  const rawScore = raw.confidenceScore;
  const confidenceScore =
    typeof rawScore === "number" && Number.isFinite(rawScore)
      ? Math.max(0, Math.min(100, Math.round(rawScore)))
      : null;

  const altList = Array.isArray(raw.alternativeExplanations)
    ? raw.alternativeExplanations
        .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
        .map((item) => ({
          title: String(item.title || ""),
          category: String(item.category || ""),
          reason: String(item.reason || ""),
        }))
        .filter((item) => item.title)
    : [];

  return {
    id: String(raw.id || id),
    farmerUid: String(raw.farmerUid || ""),
    farmerName: String(raw.farmerName || "MARUTHAM Farmer"),
    farmerLocation: String(raw.farmerLocation || ""),
    state: typeof raw.state === "string" ? raw.state : undefined,
    district: typeof raw.district === "string" ? raw.district : undefined,
    cropName: String(raw.cropName || ""),
    growthStage: typeof raw.growthStage === "string" ? raw.growthStage : undefined,
    symptoms: String(raw.symptoms || ""),
    imageDataUrl: String(raw.imageDataUrl || ""),
    imageUrls: Array.isArray(raw.imageUrls) ? raw.imageUrls.map(String).filter(Boolean) : undefined,
    identifiedCrop: String(raw.identifiedCrop || "Unknown Crop"),
    diagnosisTitle: String(raw.diagnosisTitle || "Crop Assessment"),
    pathogenCategory: String(raw.pathogenCategory || "General"),
    severityLevel: String(raw.severityLevel || "Moderate"),
    confidenceScore,
    uncertaintyExplanation:
      typeof raw.uncertaintyExplanation === "string" ? raw.uncertaintyExplanation : undefined,
    imageQualityAdequate:
      typeof raw.imageQualityAdequate === "boolean" ? raw.imageQualityAdequate : true,
    retakePhotoGuidance:
      typeof raw.retakePhotoGuidance === "string" ? raw.retakePhotoGuidance : undefined,
    alternativeExplanations: altList.length > 0 ? altList : undefined,
    modelVersion: typeof raw.modelVersion === "string" ? raw.modelVersion : undefined,
    isPublicShared: typeof raw.isPublicShared === "boolean" ? raw.isPublicShared : false,
    followUpStatus:
      followUp === "treated" || followUp === "resolved" || followUp === "escalated_to_expert"
        ? followUp
        : "monitoring",
    organicTreatment: Array.isArray(raw.organicTreatment) ? raw.organicTreatment.map(String) : [],
    chemicalTreatment: Array.isArray(raw.chemicalTreatment) ? raw.chemicalTreatment.map(String) : [],
    preventionChecklist: Array.isArray(raw.preventionChecklist) ? raw.preventionChecklist.map(String) : [],
    whenToCallExpert: String(raw.whenToCallExpert || ""),
    reviewStatus:
      status === "approved" || status === "overridden" ? status : "pending_review",
    agronomistOverrideTitle: String(raw.agronomistOverrideTitle || ""),
    agronomistNotes: String(raw.agronomistNotes || ""),
    reviewedByEmail: String(raw.reviewedByEmail || ""),
    createdAt: timestampToIso(raw.createdAt),
    updatedAt: timestampToIso(raw.updatedAt),
  };
}

export async function saveCropDiagnosisToQueue(input: {
  farmerName: string;
  farmerLocation: string;
  state?: string;
  district?: string;
  cropName: string;
  growthStage?: string;
  symptoms: string;
  imageDataUrl: string;
  imageDataUrls?: string[];
  isPublicShared?: boolean;
  diagnosis: {
    identifiedCrop: string;
    diagnosisTitle: string;
    pathogenCategory: string;
    severityLevel: string;
    confidenceScore?: number | null;
    uncertaintyExplanation?: string;
    imageQualityAdequate?: boolean;
    retakePhotoGuidance?: string;
    alternativeExplanations?: Array<{ title: string; category: string; reason: string }>;
    modelVersion?: string;
    organicTreatment: string[];
    chemicalTreatment: string[];
    preventionChecklist: string[];
    whenToCallExpert: string;
  };
}): Promise<string | null> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) {
    return null;
  }

  const id = makeSafeDocId("diag");
  const rawSources =
    Array.isArray(input.imageDataUrls) && input.imageDataUrls.length > 0
      ? input.imageDataUrls.slice(0, 4)
      : input.imageDataUrl
      ? [input.imageDataUrl]
      : [];

  const compressedImages: string[] = [];
  const perImageCap = rawSources.length > 1 ? 85000 : 200000;
  for (const src of rawSources) {
    const thumb = await compressLeafDataUrl(src, perImageCap);
    if (thumb) compressedImages.push(thumb);
  }
  const primaryThumb = compressedImages[0] || "";

  const normalizedScore =
    typeof input.diagnosis.confidenceScore === "number" &&
    Number.isFinite(input.diagnosis.confidenceScore)
      ? clampNumber(input.diagnosis.confidenceScore, 0, 100, 0)
      : null;

  const cleanAlts = Array.isArray(input.diagnosis.alternativeExplanations)
    ? input.diagnosis.alternativeExplanations.slice(0, 5).map((alt) => ({
        title: sanitizeText(alt.title, 160),
        category: sanitizeText(alt.category, 80),
        reason: sanitizeText(alt.reason, 280),
      }))
    : [];

  try {
    await setDoc(doc(db, "crop_diagnoses", id), {
      id,
      farmerUid: fbUser.uid,
      farmerName:
        sanitizeText(input.farmerName || fbUser.displayName || "MARUTHAM Farmer", 120) ||
        "MARUTHAM Farmer",
      farmerLocation: sanitizeText(input.farmerLocation, 160),
      state: sanitizeText(input.state || "", 100),
      district: sanitizeText(input.district || "", 100),
      cropName: sanitizeText(input.cropName, 140),
      growthStage: sanitizeText(input.growthStage || "", 80),
      symptoms: sanitizeText(input.symptoms, 1500),
      imageDataUrl: primaryThumb,
      imageUrls: compressedImages,
      identifiedCrop: sanitizeText(input.diagnosis.identifiedCrop || "Unconfirmed Crop", 140) || "Unconfirmed Crop",
      diagnosisTitle:
        sanitizeText(input.diagnosis.diagnosisTitle || "Needs Closer Inspection", 200) ||
        "Needs Closer Inspection",
      pathogenCategory: sanitizeText(input.diagnosis.pathogenCategory || "Undetermined", 80) || "Undetermined",
      severityLevel: sanitizeText(input.diagnosis.severityLevel || "Undetermined", 60) || "Undetermined",
      confidenceScore: normalizedScore,
      uncertaintyExplanation: sanitizeText(input.diagnosis.uncertaintyExplanation || "", 800),
      imageQualityAdequate: input.diagnosis.imageQualityAdequate !== false,
      retakePhotoGuidance: sanitizeText(input.diagnosis.retakePhotoGuidance || "", 600),
      alternativeExplanations: cleanAlts,
      modelVersion: sanitizeText(input.diagnosis.modelVersion || "gemini-4-hydrogen", 80),
      isPublicShared: input.isPublicShared === true,
      followUpStatus: "monitoring",
      organicTreatment: sanitizeStringArray(input.diagnosis.organicTreatment, 15, 320),
      chemicalTreatment: sanitizeStringArray(input.diagnosis.chemicalTreatment, 15, 320),
      preventionChecklist: sanitizeStringArray(input.diagnosis.preventionChecklist, 15, 320),
      whenToCallExpert: sanitizeText(input.diagnosis.whenToCallExpert, 1000),
      reviewStatus: "pending_review",
      agronomistOverrideTitle: "",
      agronomistNotes: "",
      reviewedByEmail: "",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `crop_diagnoses/${id}`);
  }
}

export async function updateFarmerDiagnosisMetaInFirebase(
  diagnosisId: string,
  patch: Partial<{
    followUpStatus: "monitoring" | "treated" | "resolved" | "escalated_to_expert";
    isPublicShared: boolean;
  }>
): Promise<void> {
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.followUpStatus) {
    payload.followUpStatus = patch.followUpStatus;
  }
  if (typeof patch.isPublicShared === "boolean") {
    payload.isPublicShared = patch.isPublicShared;
  }
  try {
    await updateDoc(doc(db, "crop_diagnoses", diagnosisId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `crop_diagnoses/${diagnosisId}`);
  }
}

export function subscribeCropDiagnosesQueue(
  onData: (items: CropDiagnosisReview[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, "crop_diagnoses"), orderBy("createdAt", "desc"));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => mapDiagnosisDoc(d.data(), d.id)));
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, "crop_diagnoses");
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export function subscribeFarmerCropDiagnoses(
  farmerUid: string,
  onData: (items: CropDiagnosisReview[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!hasFirebaseSessionForUid(farmerUid)) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, "crop_diagnoses"), where("farmerUid", "==", farmerUid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapDiagnosisDoc(d.data(), d.id))
        .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
      onData(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, "crop_diagnoses");
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export async function reviewCropDiagnosisInFirebase(input: {
  diagnosis: CropDiagnosisReview;
  reviewStatus: "approved" | "overridden";
  agronomistOverrideTitle?: string;
  agronomistNotes?: string;
  confidenceScore?: number | null;
  severityLevel?: string;
  actor: AuthUser;
}): Promise<void> {
  const { diagnosis, reviewStatus, actor } = input;
  const overrideTitle =
    reviewStatus === "overridden"
      ? sanitizeText(input.agronomistOverrideTitle || diagnosis.diagnosisTitle, 200)
      : "";
  const notes = sanitizeText(input.agronomistNotes || "", 1500);
  const candidateScore = input.confidenceScore !== undefined ? input.confidenceScore : diagnosis.confidenceScore;
  const nextConfidence =
    typeof candidateScore === "number" && Number.isFinite(candidateScore)
      ? clampNumber(candidateScore, 0, 100, 0)
      : null;
  const nextSeverity = sanitizeText(input.severityLevel || diagnosis.severityLevel, 60);

  try {
    await updateDoc(doc(db, "crop_diagnoses", diagnosis.id), {
      reviewStatus,
      agronomistOverrideTitle: overrideTitle,
      agronomistNotes: notes,
      reviewedByEmail: sanitizeText(actor.email, 200),
      confidenceScore: nextConfidence,
      severityLevel: nextSeverity,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `crop_diagnoses/${diagnosis.id}`);
  }

  await logAdminActivityInFirebase(
    actor.email,
    reviewStatus === "overridden" ? "DIAGNOSIS_OVERRIDDEN" : "DIAGNOSIS_APPROVED",
    "crop_diagnosis",
    diagnosis.id,
    reviewStatus === "overridden"
      ? `Overrode AI diagnosis "${diagnosis.diagnosisTitle}" -> "${overrideTitle}" for ${diagnosis.farmerName}`
      : `Verified AI diagnosis "${diagnosis.diagnosisTitle}"${
          nextConfidence !== null ? ` (${nextConfidence}%)` : ""
        } for ${diagnosis.farmerName}`
  );
}

// ---------------------------------------------------------------------------
// 3. FIELD TELEMETRY & IoT IRRIGATION VALVES (RTDB + FIRESTORE MIRROR)
// ---------------------------------------------------------------------------

export type TelemetrySyncTransport = "rtdb_and_firestore" | "firestore_mirror";

const DEFAULT_IOT_ZONES: Array<Omit<FieldTelemetryZone, "updatedAt">> = [
  {
    id: "zone_a",
    zoneName: "Zone A",
    cropName: "Paddy (Samba / Ponni)",
    locationLabel: "Thanjavur Basin Block 1",
    soilMoisturePct: 68,
    nitrogenMgKg: 142,
    phosphorusMgKg: 54,
    potassiumMgKg: 186,
    soilPh: 6.4,
    temperatureC: 29.4,
    valveOpen: true,
    pumpActive: true,
    flowRateLpm: 28,
    automationMode: "auto",
    moistureThresholdPct: 55,
    updatedByEmail: "system@marutham.in",
    history: [
      { timeLabel: "06:00", soilMoisturePct: 62, nitrogenMgKg: 140, phosphorusMgKg: 53, potassiumMgKg: 184 },
      { timeLabel: "08:00", soilMoisturePct: 64, nitrogenMgKg: 141, phosphorusMgKg: 54, potassiumMgKg: 185 },
      { timeLabel: "10:00", soilMoisturePct: 65, nitrogenMgKg: 142, phosphorusMgKg: 54, potassiumMgKg: 185 },
      { timeLabel: "12:00", soilMoisturePct: 63, nitrogenMgKg: 141, phosphorusMgKg: 53, potassiumMgKg: 186 },
      { timeLabel: "14:00", soilMoisturePct: 66, nitrogenMgKg: 142, phosphorusMgKg: 54, potassiumMgKg: 186 },
      { timeLabel: "16:00", soilMoisturePct: 68, nitrogenMgKg: 142, phosphorusMgKg: 54, potassiumMgKg: 186 },
    ],
  },
  {
    id: "zone_b",
    zoneName: "Zone B",
    cropName: "Hybrid Tomato (Drip Row)",
    locationLabel: "Mandya Drip Station 2",
    soilMoisturePct: 49,
    nitrogenMgKg: 118,
    phosphorusMgKg: 62,
    potassiumMgKg: 210,
    soilPh: 6.7,
    temperatureC: 30.8,
    valveOpen: false,
    pumpActive: false,
    flowRateLpm: 0,
    automationMode: "manual",
    moistureThresholdPct: 45,
    updatedByEmail: "system@marutham.in",
    history: [
      { timeLabel: "06:00", soilMoisturePct: 55, nitrogenMgKg: 120, phosphorusMgKg: 63, potassiumMgKg: 212 },
      { timeLabel: "08:00", soilMoisturePct: 53, nitrogenMgKg: 119, phosphorusMgKg: 63, potassiumMgKg: 211 },
      { timeLabel: "10:00", soilMoisturePct: 52, nitrogenMgKg: 119, phosphorusMgKg: 62, potassiumMgKg: 211 },
      { timeLabel: "12:00", soilMoisturePct: 50, nitrogenMgKg: 118, phosphorusMgKg: 62, potassiumMgKg: 210 },
      { timeLabel: "14:00", soilMoisturePct: 50, nitrogenMgKg: 118, phosphorusMgKg: 62, potassiumMgKg: 210 },
      { timeLabel: "16:00", soilMoisturePct: 49, nitrogenMgKg: 118, phosphorusMgKg: 62, potassiumMgKg: 210 },
    ],
  },
  {
    id: "zone_c",
    zoneName: "Zone C",
    cropName: "Ragi & Groundnut Intercrop",
    locationLabel: "Tumakuru Ridge Sensor 3",
    soilMoisturePct: 38,
    nitrogenMgKg: 94,
    phosphorusMgKg: 41,
    potassiumMgKg: 148,
    soilPh: 6.2,
    temperatureC: 32.1,
    valveOpen: true,
    pumpActive: true,
    flowRateLpm: 22,
    automationMode: "auto",
    moistureThresholdPct: 42,
    updatedByEmail: "system@marutham.in",
    history: [
      { timeLabel: "06:00", soilMoisturePct: 44, nitrogenMgKg: 96, phosphorusMgKg: 42, potassiumMgKg: 150 },
      { timeLabel: "08:00", soilMoisturePct: 42, nitrogenMgKg: 95, phosphorusMgKg: 42, potassiumMgKg: 149 },
      { timeLabel: "10:00", soilMoisturePct: 40, nitrogenMgKg: 95, phosphorusMgKg: 41, potassiumMgKg: 149 },
      { timeLabel: "12:00", soilMoisturePct: 37, nitrogenMgKg: 94, phosphorusMgKg: 41, potassiumMgKg: 148 },
      { timeLabel: "14:00", soilMoisturePct: 36, nitrogenMgKg: 94, phosphorusMgKg: 41, potassiumMgKg: 148 },
      { timeLabel: "16:00", soilMoisturePct: 38, nitrogenMgKg: 94, phosphorusMgKg: 41, potassiumMgKg: 148 },
    ],
  },
];

function mapTelemetryDoc(raw: Record<string, unknown>, id: string): FieldTelemetryZone {
  const histRaw = Array.isArray(raw.history) ? raw.history : [];
  const history: TelemetryHistoryPoint[] = histRaw
    .map((pt) => {
      const p = (pt || {}) as Record<string, unknown>;
      return {
        timeLabel: String(p.timeLabel || ""),
        soilMoisturePct: clampNumber(p.soilMoisturePct, 0, 100, 0),
        nitrogenMgKg: clampNumber(p.nitrogenMgKg, 0, 2000, 0),
        phosphorusMgKg: clampNumber(p.phosphorusMgKg, 0, 2000, 0),
        potassiumMgKg: clampNumber(p.potassiumMgKg, 0, 2000, 0),
      };
    })
    .slice(-24);

  return {
    id: String(raw.id || id),
    zoneName: String(raw.zoneName || id),
    cropName: String(raw.cropName || ""),
    locationLabel: String(raw.locationLabel || ""),
    soilMoisturePct: clampNumber(raw.soilMoisturePct, 0, 100, 0),
    nitrogenMgKg: clampNumber(raw.nitrogenMgKg, 0, 2000, 0),
    phosphorusMgKg: clampNumber(raw.phosphorusMgKg, 0, 2000, 0),
    potassiumMgKg: clampNumber(raw.potassiumMgKg, 0, 2000, 0),
    soilPh: clampNumber(raw.soilPh, 0, 14, 6.5),
    temperatureC: clampNumber(raw.temperatureC, -20, 70, 28),
    valveOpen: Boolean(raw.valveOpen),
    pumpActive: Boolean(raw.pumpActive),
    flowRateLpm: clampNumber(raw.flowRateLpm, 0, 10000, 0),
    automationMode: raw.automationMode === "manual" ? "manual" : "auto",
    moistureThresholdPct: clampNumber(raw.moistureThresholdPct, 5, 95, 45),
    history,
    updatedByEmail: String(raw.updatedByEmail || ""),
    updatedAt: timestampToIso(raw.updatedAt),
  };
}

export function subscribeFieldTelemetryZones(
  onData: (zones: FieldTelemetryZone[], transport: TelemetrySyncTransport) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (rtdb) {
    const zonesRef = rtdbRef(rtdb, "iot_zones");
    const unsubRtdb = onValue(
      zonesRef,
      (snapshot) => {
        const val = snapshot.val() as Record<string, Record<string, unknown>> | null;
        if (val && typeof val === "object") {
          const list = Object.entries(val)
            .map(([key, zoneObj]) => mapTelemetryDoc(zoneObj, key))
            .sort((a, b) => a.zoneName.localeCompare(b.zoneName));
          onData(list, "rtdb_and_firestore");
        }
      },
      (err) => {
        onError?.(err instanceof Error ? err : new Error("Realtime Database listener failed."));
      }
    );

    const unsubFs = onSnapshot(
      collection(db, "field_telemetry"),
      (snap) => {
        if (!snap.empty) {
          const list = snap.docs
            .map((d) => mapTelemetryDoc(d.data(), d.id))
            .sort((a, b) => a.zoneName.localeCompare(b.zoneName));
          onData(list, "rtdb_and_firestore");
        }
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, "field_telemetry");
        } catch (wrapped) {
          onError?.(wrapped as Error);
        }
      }
    );

    return () => {
      unsubRtdb();
      unsubFs();
    };
  }

  return onSnapshot(
    collection(db, "field_telemetry"),
    (snap) => {
      const list = snap.docs
        .map((d) => mapTelemetryDoc(d.data(), d.id))
        .sort((a, b) => a.zoneName.localeCompare(b.zoneName));
      onData(list, "firestore_mirror");
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, "field_telemetry");
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export async function seedInitialFieldTelemetryZones(actorEmail: string): Promise<number> {
  const existing = await getDocs(collection(db, "field_telemetry"));
  if (!existing.empty) return 0;

  let seeded = 0;
  for (const zone of DEFAULT_IOT_ZONES) {
    const payload = {
      ...zone,
      updatedByEmail: sanitizeText(actorEmail || "system@marutham.in", 200),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, "field_telemetry", zone.id), payload);
      if (rtdb) {
        await rtdbSet(rtdbRef(rtdb, `iot_zones/${zone.id}`), {
          ...zone,
          updatedByEmail: sanitizeText(actorEmail || "system@marutham.in", 200),
          updatedAt: new Date().toISOString(),
        });
      }
      seeded += 1;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `field_telemetry/${zone.id}`);
    }
  }

  await logAdminActivityInFirebase(
    actorEmail,
    "TELEMETRY_INIT",
    "field_telemetry",
    "zones_a_b_c",
    `Initialized Zone A, Zone B, and Zone C soil moisture & NPK telemetry nodes`
  );
  return seeded;
}

function nowTimeLabel(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export async function toggleZoneValveInFirebase(
  zone: FieldTelemetryZone,
  actor: AuthUser
): Promise<boolean> {
  const nextOpen = !zone.valveOpen;
  const nextFlow = nextOpen ? (zone.id === "zone_a" ? 28 : zone.id === "zone_b" ? 24 : 22) : 0;
  const nextHistory = [
    ...zone.history.slice(-15),
    {
      timeLabel: nowTimeLabel(),
      soilMoisturePct: zone.soilMoisturePct,
      nitrogenMgKg: zone.nitrogenMgKg,
      phosphorusMgKg: zone.phosphorusMgKg,
      potassiumMgKg: zone.potassiumMgKg,
    },
  ];

  const updateFields = {
    valveOpen: nextOpen,
    pumpActive: nextOpen,
    flowRateLpm: nextFlow,
    history: nextHistory,
    updatedByEmail: sanitizeText(actor.email, 200),
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(doc(db, "field_telemetry", zone.id), updateFields);
    if (rtdb) {
      await rtdbUpdate(rtdbRef(rtdb, `iot_zones/${zone.id}`), {
        valveOpen: nextOpen,
        pumpActive: nextOpen,
        flowRateLpm: nextFlow,
        history: nextHistory,
        updatedByEmail: sanitizeText(actor.email, 200),
        updatedAt: new Date().toISOString(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `field_telemetry/${zone.id}`);
  }

  await logAdminActivityInFirebase(
    actor.email,
    nextOpen ? "VALVE_OPENED" : "VALVE_CLOSED",
    "iot_zone",
    zone.id,
    `${nextOpen ? "Opened" : "Closed"} drip irrigation valve & pump for ${zone.zoneName} (${zone.cropName})`
  );
  return nextOpen;
}

export async function toggleZoneAutomationModeInFirebase(
  zone: FieldTelemetryZone,
  actor: AuthUser
): Promise<"auto" | "manual"> {
  const nextMode = zone.automationMode === "auto" ? "manual" : "auto";
  try {
    await updateDoc(doc(db, "field_telemetry", zone.id), {
      automationMode: nextMode,
      updatedByEmail: sanitizeText(actor.email, 200),
      updatedAt: serverTimestamp(),
    });
    if (rtdb) {
      await rtdbUpdate(rtdbRef(rtdb, `iot_zones/${zone.id}`), {
        automationMode: nextMode,
        updatedByEmail: sanitizeText(actor.email, 200),
        updatedAt: new Date().toISOString(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `field_telemetry/${zone.id}`);
  }

  await logAdminActivityInFirebase(
    actor.email,
    "ZONE_MODE_CHANGED",
    "iot_zone",
    zone.id,
    `Switched ${zone.zoneName} automation mode to ${nextMode.toUpperCase()}`
  );
  return nextMode;
}

export async function syncTelemetrySampleInFirebase(
  zone: FieldTelemetryZone,
  actorEmail: string
): Promise<void> {
  // Reflect real hydrological delta based on current valve state (+2% when drip open, -1% evaporation when closed)
  const deltaMoisture = zone.valveOpen ? 2 : -1;
  const nextMoisture = clampNumber(zone.soilMoisturePct + deltaMoisture, 12, 92, zone.soilMoisturePct);
  const nextPoint: TelemetryHistoryPoint = {
    timeLabel: nowTimeLabel(),
    soilMoisturePct: nextMoisture,
    nitrogenMgKg: zone.nitrogenMgKg,
    phosphorusMgKg: zone.phosphorusMgKg,
    potassiumMgKg: zone.potassiumMgKg,
  };
  const nextHistory = [...zone.history.slice(-15), nextPoint];

  const autoValve =
    zone.automationMode === "auto"
      ? nextMoisture <= zone.moistureThresholdPct
        ? true
        : nextMoisture >= zone.moistureThresholdPct + 20
        ? false
        : zone.valveOpen
      : zone.valveOpen;

  const nextFlow = autoValve ? (zone.id === "zone_a" ? 28 : zone.id === "zone_b" ? 24 : 22) : 0;

  try {
    await updateDoc(doc(db, "field_telemetry", zone.id), {
      soilMoisturePct: nextMoisture,
      valveOpen: autoValve,
      pumpActive: autoValve,
      flowRateLpm: nextFlow,
      history: nextHistory,
      updatedByEmail: sanitizeText(actorEmail, 200),
      updatedAt: serverTimestamp(),
    });
    if (rtdb) {
      await rtdbUpdate(rtdbRef(rtdb, `iot_zones/${zone.id}`), {
        soilMoisturePct: nextMoisture,
        valveOpen: autoValve,
        pumpActive: autoValve,
        flowRateLpm: nextFlow,
        history: nextHistory,
        updatedByEmail: sanitizeText(actorEmail, 200),
        updatedAt: new Date().toISOString(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `field_telemetry/${zone.id}`);
  }
}

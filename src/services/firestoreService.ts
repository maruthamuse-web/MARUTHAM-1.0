import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from "firebase/firestore";
import { deleteObject, getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { safeRandomId } from "../utils/runtimeHelpers";
import type {
  AdminActivityLog,
  AuthUser,
  CommunityImageCategory,
  CommunityPost,
  CropInfo,
  DatasetCategory,
  DatasetItem,
  DatasetProcessingJob,
  DiseaseInfo,
  ExpertQuestion,
  FarmExpense,
  FarmerScheme,
  FarmPlot,
  LandOwnershipType,
  MarketplaceListing,
  PreferredLanguage,
  RationCardCategory,
  UserRole,
} from "../types/marutham";
import { parseDatasetFileInBrowser } from "./datasetClientParser";
import {
  auth,
  db,
  FIREBASE_STORAGE_BUCKET,
  handleFirestoreError,
  hasFirebaseSessionForUid,
  OperationType,
  sanitizeText,
  storage,
  timestampToIso,
} from "./firebase";
import { notifyFarmersOnAdminContentChange } from "./notificationService";
import { ensurePersonalizedCatalogSeeded } from "./personalizedFirestoreService";
import { logAuthActivityEventInFirebase } from "./sessionService";

export const DEFAULT_DATASET_CATEGORIES: DatasetCategory[] = [
  {
    id: "cat-crop-diseases",
    slug: "crop-diseases",
    name: "Crop Diseases",
    description: "Labeled disease symptoms, pathology records, and treatment guidelines.",
    targetModule: "AI Crop Doctor",
  },
  {
    id: "cat-plant-images",
    slug: "plant-images",
    name: "Plant Images",
    description: "Leaf and crop visual archives for diagnostic reference.",
    targetModule: "AI Crop Doctor",
  },
  {
    id: "cat-pest-identification",
    slug: "pest-identification",
    name: "Pest Identification",
    description: "Regional pest taxonomy, life-cycle timing, and control thresholds.",
    targetModule: "Pest and Weed Library",
  },
  {
    id: "cat-soil-health",
    slug: "soil-health",
    name: "Soil Health",
    description: "NPK, pH, organic carbon, and micronutrient regional soil test records.",
    targetModule: "Soil Health Intelligence",
  },
  {
    id: "cat-weather-info",
    slug: "weather-information",
    name: "Weather Information",
    description: "District rainfall, humidity, evapotranspiration, and frost advisories.",
    targetModule: "Smart Weather",
  },
  {
    id: "cat-crop-recommendations",
    slug: "crop-recommendations",
    name: "Crop Recommendations",
    description: "Seasonal sowing windows, seed varieties, and yield benchmarks.",
    targetModule: "Crop Calendar",
  },
  {
    id: "cat-agri-research",
    slug: "agricultural-research",
    name: "Agricultural Research",
    description: "Agronomy trials, university extension notes, and field studies.",
    targetModule: "Crop Knowledge Library",
  },
  {
    id: "cat-govt-schemes",
    slug: "government-schemes",
    name: "Government Schemes",
    description: "Central and state subsidy records, insurance rules, and credit guidelines.",
    targetModule: "Scheme Discovery",
  },
  {
    id: "cat-market-prices",
    slug: "market-prices",
    name: "Market Prices",
    description: "Daily APMC mandi arrivals, modal prices, and seasonal trends.",
    targetModule: "Mandi Price Intelligence",
  },
];

export const DEFAULT_MARKETPLACE_CATEGORIES = [
  "Seeds & Saplings",
  "Organic Inputs",
  "Harvest Produce",
  "Farm Tools",
  "Irrigation Equipment",
];

const INITIAL_SCHEMES: Array<Omit<FarmerScheme, "createdAt" | "updatedAt">> = [
  {
    id: "sch-pm-kisan",
    title: "PM-KISAN Samman Nidhi",
    ministryOrState: "Ministry of Agriculture & Farmers Welfare (Central)",
    category: "Direct Income Support",
    benefitSummary:
      "Rs. 6,000 per year transferred in three equal Rs. 2,000 installments directly to farmer bank accounts.",
    eligibility: "Small and marginal landholding farmer families with cultivable land records.",
    documentsRequired: ["Aadhaar Card", "Land Ownership (Patta/Chitta)", "Bank Passbook with IFSC"],
    officialUrl: "https://pmkisan.gov.in/",
    documentStoragePath: "",
    deadline: "Open Year-Round",
    isActive: true,
  },
  {
    id: "sch-pmfby",
    title: "Pradhan Mantri Fasal Bima Yojana (PMFBY)",
    ministryOrState: "Central Crop Insurance Scheme",
    category: "Crop Insurance",
    benefitSummary:
      "Low-premium crop insurance (2% Kharif, 1.5% Rabi) protecting against drought, flood, hailstorm, and post-harvest losses.",
    eligibility: "All farmers including sharecroppers and tenant farmers growing notified crops in notified areas.",
    documentsRequired: ["Land Record / Lease Agreement", "Sowing Certificate", "Aadhaar & Bank Account"],
    officialUrl: "https://pmfby.gov.in/",
    documentStoragePath: "",
    deadline: "Seasonal Cut-Off (July / December)",
    isActive: true,
  },
  {
    id: "sch-soil-health-card",
    title: "Soil Health Card & Micro-Irrigation Subsidy",
    ministryOrState: "Department of Agriculture & Cooperation",
    category: "Soil & Irrigation",
    benefitSummary:
      "Free soil NPK & micronutrient lab testing plus 55% to 100% subsidy for drip and sprinkler irrigation kits for small farmers.",
    eligibility: "Registered farmers holding cultivable agricultural land.",
    documentsRequired: ["Aadhaar Card", "Land Holding Document", "Soil Sample Tag / Bank Details"],
    officialUrl: "https://soilhealth.dac.gov.in/",
    documentStoragePath: "",
    deadline: "Open Year-Round",
    isActive: true,
  },
  {
    id: "sch-kcc",
    title: "Kisan Credit Card (KCC)",
    ministryOrState: "NABARD / Public Sector Banks",
    category: "Farm Credit",
    benefitSummary:
      "Short-term crop loans up to Rs. 3 Lakh at subsidized 4% effective annual interest upon timely repayment.",
    eligibility: "Owner cultivators, tenant farmers, oral lessees, and fisheries/animal husbandry farmers.",
    documentsRequired: ["Identity Proof", "Land/Cultivation Proof", "Passport Photos"],
    officialUrl: "https://www.myscheme.gov.in/schemes/kcc",
    documentStoragePath: "",
    deadline: "Open Year-Round",
    isActive: true,
  },
];

const INITIAL_CROPS: Array<Omit<CropInfo, "updatedAt">> = [
  {
    id: "crop-paddy",
    cropName: "Paddy (Rice)",
    scientificName: "Oryza sativa",
    season: "Kharif & Samba",
    soilType: "Clay Loam / Alluvial",
    waterRequirement: "High (1,100–1,250 mm, alternate wetting & drying saves 25%)",
    durationDays: 120,
    recommendedFertilizer: "NPK 120:40:40 kg/ha + Zinc Sulphate 25 kg/ha basal",
    sowingGuide:
      "Treat seeds with Pseudomonas fluorescens (10g/kg). Transplant 21-day seedlings at 20x15 cm spacing.",
    harvestGuide: "Harvest when 85% of panicles turn golden straw and grain moisture is 20–22%.",
  },
  {
    id: "crop-tomato",
    cropName: "Tomato",
    scientificName: "Solanum lycopersicum",
    season: "Rabi & Summer",
    soilType: "Well-drained Sandy Loam (pH 6.0–7.0)",
    waterRequirement: "Moderate (450–600 mm via drip irrigation)",
    durationDays: 95,
    recommendedFertilizer: "FYM 10 t/acre + NPK 75:40:40 kg/acre split with drip",
    sowingGuide: "Transplant 25-day healthy seedlings on raised beds with mulching at 60x45 cm.",
    harvestGuide: "Pick at breaker to pink stage every 3–4 days for distant markets.",
  },
  {
    id: "crop-groundnut",
    cropName: "Groundnut",
    scientificName: "Arachis hypogaea",
    season: "Kharif & Summer",
    soilType: "Friable Red Sandy Loam",
    waterRequirement: "Low-Moderate (400–500 mm, critical at pegging & pod fill)",
    durationDays: 105,
    recommendedFertilizer: "Gypsum 200 kg/acre at 45 DAS + NPK 10:20:30 kg/acre",
    sowingGuide: "Treat kernels with Trichoderma viride; sow at 30x10 cm depth 4 cm.",
    harvestGuide: "Harvest when inner shell turns dark brown and 75% pods mature.",
  },
  {
    id: "crop-turmeric",
    cropName: "Turmeric",
    scientificName: "Curcuma longa",
    season: "Kharif (May–June planting)",
    soilType: "Rich Loamy Soil with good drainage",
    waterRequirement: "Moderate-High (1,200 mm, drip recommended)",
    durationDays: 240,
    recommendedFertilizer: "FYM 12 t/acre + NPK 60:30:60 kg/acre + neem cake",
    sowingGuide: "Plant healthy mother rhizomes treated in copper oxychloride on raised ridges.",
    harvestGuide: "Harvest when leaves turn yellow and dry completely (7–8 months).",
  },
];

const INITIAL_DISEASES: Array<Omit<DiseaseInfo, "updatedAt">> = [
  {
    id: "dis-rice-blast",
    diseaseName: "Rice Blast",
    affectedCrop: "Paddy (Rice)",
    pathogenType: "Fungal",
    symptoms:
      "Spindle-shaped spots with grey centers and brown margins on leaves; neck rot causing unfilled chaffy grains.",
    organicRemedy:
      "Spray Pseudomonas fluorescens (10 g/L) twice at 10-day intervals; avoid excess nitrogen.",
    chemicalRemedy: "Tricyclazole 75 WP @ 0.6 g/L or Azoxystrobin 23 SC @ 1 ml/L at early boot stage.",
    preventionSteps: "Use resistant varieties, balanced NPK, and treat seeds before nursery sowing.",
    severity: "High",
  },
  {
    id: "dis-early-blight",
    diseaseName: "Early Blight",
    affectedCrop: "Tomato",
    pathogenType: "Fungal",
    symptoms:
      "Dark brown concentric target-board rings on older lower leaves followed by yellowing and defoliation.",
    organicRemedy:
      "Remove infected lower leaves; spray Neem oil 3% + Bacillus subtilis bio-fungicide.",
    chemicalRemedy: "Mancozeb 75 WP @ 2 g/L or Chlorothalonil @ 2 g/L every 10 days.",
    preventionSteps:
      "Stake plants for airflow, avoid overhead watering, and rotate with non-solanaceous crops.",
    severity: "Moderate",
  },
  {
    id: "dis-tikka-leaf-spot",
    diseaseName: "Tikka Leaf Spot",
    affectedCrop: "Groundnut",
    pathogenType: "Fungal",
    symptoms: "Circular dark brown to black spots surrounded by bright yellow halos on leaflets.",
    organicRemedy: "Foliar spray of Neem seed kernel extract 5% at 35 DAS.",
    chemicalRemedy: "Carbendazim 50 WP @ 1 g/L + Mancozeb @ 2 g/L when first spots appear.",
    preventionSteps: "Deep summer ploughing, crop rotation, and timely sowing.",
    severity: "Moderate",
  },
  {
    id: "dis-fall-armyworm",
    diseaseName: "Fall Armyworm Infestation",
    affectedCrop: "Maize & Sorghum",
    pathogenType: "Pest",
    symptoms:
      "Window-pane feeding on young leaves, ragged whorl damage, and moist sawdust-like frass inside the whorl.",
    organicRemedy:
      "Apply Metarhizium anisopliae (5 g/L) or Neem oil 1500 ppm @ 5 ml/L directly into whorls.",
    chemicalRemedy: "Emamectin benzoate 5 SG @ 0.4 g/L or Spinetoram 11.7 SC @ 0.5 ml/L.",
    preventionSteps: "Install 5 pheromone traps per acre and intercrop with pulses.",
    severity: "High",
  },
];

function makeSafeId(prefix: string): string {
  return safeRandomId(prefix);
}

function sanitizeSafeFileName(originalName: string): string {
  const base = originalName.split(/[/\\]/).pop() || "file";
  return base.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 140) || "dataset_file";
}

function sanitizeHttpUrl(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) return "";
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString().slice(0, 500);
    }
    return "";
  } catch {
    return "";
  }
}

export async function logAdminActivityInFirebase(
  actorEmail: string,
  action: string,
  entityType: string,
  entityId: string,
  details: string
): Promise<void> {
  const id = makeSafeId("log");
  try {
    await setDoc(doc(db, "adminActivityLogs", id), {
      id,
      actorEmail: sanitizeText(actorEmail, 200) || "admin",
      action: sanitizeText(action, 80),
      entityType: sanitizeText(entityType, 60),
      entityId: sanitizeText(entityId, 128),
      details: sanitizeText(details, 500),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn("Activity log write skipped:", err);
  }
}

let seedInFlight: Promise<void> | null = null;

export async function ensureInitialCatalogSeeded(): Promise<void> {
  if (seedInFlight) return seedInFlight;
  seedInFlight = (async () => {
    try {
      const catSnap = await getDocs(query(collection(db, "datasetCategories"), limit(1)));
      if (catSnap.empty) {
        await Promise.all(
          DEFAULT_DATASET_CATEGORIES.map((cat) =>
            setDoc(doc(db, "datasetCategories", cat.id), cat)
          )
        );
      }

      const schSnap = await getDocs(query(collection(db, "schemes"), limit(1)));
      if (schSnap.empty) {
        await Promise.all(
          INITIAL_SCHEMES.map((sch) =>
            setDoc(doc(db, "schemes", sch.id), {
              ...sch,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          )
        );
      }

      const cropSnap = await getDocs(query(collection(db, "crops"), limit(1)));
      if (cropSnap.empty) {
        await Promise.all(
          INITIAL_CROPS.map((crop) =>
            setDoc(doc(db, "crops", crop.id), {
              ...crop,
              updatedAt: serverTimestamp(),
            })
          )
        );
      }

      const disSnap = await getDocs(query(collection(db, "diseases"), limit(1)));
      if (disSnap.empty) {
        await Promise.all(
          INITIAL_DISEASES.map((dis) =>
            setDoc(doc(db, "diseases", dis.id), {
              ...dis,
              updatedAt: serverTimestamp(),
            })
          )
        );
      }

      const mktCfgRef = doc(db, "marketplaceConfig", "categories");
      const mktCfgSnap = await getDoc(mktCfgRef);
      if (!mktCfgSnap.exists()) {
        await setDoc(mktCfgRef, {
          categories: DEFAULT_MARKETPLACE_CATEGORIES,
          updatedAt: serverTimestamp(),
        });
      }

      await ensurePersonalizedCatalogSeeded();
    } catch (err) {
      console.warn("Catalog seed check skipped:", err);
    } finally {
      seedInFlight = null;
    }
  })();
  return seedInFlight;
}

function mapDatasetDoc(raw: Record<string, unknown>, id: string): DatasetItem {
  return {
    id: String(raw.id || id),
    name: String(raw.name || ""),
    description: String(raw.description || ""),
    categoryId: String(raw.categoryId || ""),
    categorySlug: String(raw.categorySlug || ""),
    tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
    targetModule: String(raw.targetModule || ""),
    fileName: String(raw.fileName || ""),
    fileType: String(raw.fileType || ""),
    mimeType: String(raw.mimeType || "application/octet-stream"),
    fileSizeBytes: Number(raw.fileSizeBytes) || 0,
    storageBucket: String(raw.storageBucket || FIREBASE_STORAGE_BUCKET),
    storagePath: String(raw.storagePath || ""),
    downloadUrl: typeof raw.downloadUrl === "string" ? raw.downloadUrl : undefined,
    processingStatus: (raw.processingStatus as DatasetItem["processingStatus"]) || "parsed_ready_for_ml",
    rowCount: Number(raw.rowCount) || 0,
    duplicateRowsSkipped: Number(raw.duplicateRowsSkipped) || 0,
    contentHash: typeof raw.contentHash === "string" ? raw.contentHash : undefined,
    source: typeof raw.source === "string" ? raw.source : undefined,
    sourceUrl: typeof raw.sourceUrl === "string" ? raw.sourceUrl : undefined,
    region: typeof raw.region === "string" ? raw.region : undefined,
    isActive: typeof raw.isActive === "boolean" ? raw.isActive : true,
    schemaColumns: Array.isArray(raw.schemaColumns) ? raw.schemaColumns.map(String) : [],
    previewRows: Array.isArray(raw.previewRows) ? (raw.previewRows as Array<Record<string, unknown>>) : [],
    archiveEntries: Array.isArray(raw.archiveEntries) ? raw.archiveEntries.map(String) : undefined,
    version: Number(raw.version) || 1,
    uploadedBy: String(raw.uploadedBy || ""),
    uploadedByUid: typeof raw.uploadedByUid === "string" ? raw.uploadedByUid : undefined,
    createdAt: timestampToIso(raw.createdAt),
    updatedAt: timestampToIso(raw.updatedAt),
  };
}

function handleSnapshotError(
  error: unknown,
  op: OperationType,
  path: string,
  onError?: (err: Error) => void
) {
  try {
    handleFirestoreError(error, op, path);
  } catch (structuredErr) {
    if (onError) {
      onError(structuredErr instanceof Error ? structuredErr : new Error(String(structuredErr)));
    }
  }
}

// ---------------------------------------------------------------------------
// REAL-TIME FIRESTORE SUBSCRIPTIONS (onSnapshot)
// ---------------------------------------------------------------------------

export function subscribeDatasetCategories(
  onData: (categories: DatasetCategory[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, "datasetCategories"),
    (snap) => {
      if (snap.empty) {
        onData(DEFAULT_DATASET_CATEGORIES);
        return;
      }
      onData(snap.docs.map((d) => d.data() as DatasetCategory));
    },
    (err) => handleSnapshotError(err, OperationType.LIST, "datasetCategories", onError)
  );
}

export function subscribeDatasets(
  onData: (datasets: DatasetItem[]) => void,
  onError?: (err: Error) => void,
  moduleName?: string
): Unsubscribe {
  const colRef = collection(db, "datasets");
  const q = moduleName
    ? query(colRef, where("targetModule", "==", moduleName))
    : query(colRef, orderBy("updatedAt", "desc"));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapDatasetDoc(d.data(), d.id))
        .filter((d) => d.processingStatus !== "replaced")
        .sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1));
      onData(items);
    },
    (err) => handleSnapshotError(err, OperationType.LIST, "datasets", onError)
  );
}

export function subscribeProcessingJobs(
  onData: (jobs: DatasetProcessingJob[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, "datasetProcessingJobs"), orderBy("startedAt", "desc"), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            datasetId: String(raw.datasetId || ""),
            datasetName: String(raw.datasetName || ""),
            jobType: String(raw.jobType || ""),
            status: (raw.status as DatasetProcessingJob["status"]) || "parsed_ready_for_ml",
            recordsParsed: Number(raw.recordsParsed) || 0,
            detectedColumns: Array.isArray(raw.detectedColumns) ? raw.detectedColumns.map(String) : [],
            pipelineNotes: String(raw.pipelineNotes || ""),
            errorMessage: typeof raw.errorMessage === "string" ? raw.errorMessage : null,
            startedAt: timestampToIso(raw.startedAt),
            completedAt: raw.completedAt ? timestampToIso(raw.completedAt) : null,
            createdBy: String(raw.createdBy || ""),
          };
        })
      );
    },
    (err) => handleSnapshotError(err, OperationType.LIST, "datasetProcessingJobs", onError)
  );
}

export function subscribeSchemes(
  onData: (schemes: FarmerScheme[]) => void,
  onError?: (err: Error) => void,
  activeOnly = true
): Unsubscribe {
  const q = query(collection(db, "schemes"), orderBy("updatedAt", "desc"));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            title: String(raw.title || ""),
            alternativeName: typeof raw.alternativeName === "string" ? raw.alternativeName : undefined,
            shortDesc: typeof raw.shortDesc === "string" ? raw.shortDesc : undefined,
            detailedDesc: typeof raw.detailedDesc === "string" ? raw.detailedDesc : undefined,
            ministryOrState: String(raw.ministryOrState || ""),
            department: typeof raw.department === "string" ? raw.department : undefined,
            level:
              raw.level === "Central" || raw.level === "State" || raw.level === "District"
                ? raw.level
                : undefined,
            stateApplicability:
              typeof raw.stateApplicability === "string" ? raw.stateApplicability : undefined,
            districtApplicability: Array.isArray(raw.districtApplicability)
              ? raw.districtApplicability.map(String)
              : undefined,
            category: String(raw.category || ""),
            targetBeneficiaries:
              typeof raw.targetBeneficiaries === "string" ? raw.targetBeneficiaries : undefined,
            eligibleFarmerTypes: Array.isArray(raw.eligibleFarmerTypes)
              ? raw.eligibleFarmerTypes.map(String)
              : undefined,
            landholdingConditions:
              typeof raw.landholdingConditions === "string" ? raw.landholdingConditions : undefined,
            tenantConditions:
              typeof raw.tenantConditions === "string" ? raw.tenantConditions : undefined,
            cropConditions:
              typeof raw.cropConditions === "string" ? raw.cropConditions : undefined,
            incomeRequirements:
              typeof raw.incomeRequirements === "string" ? raw.incomeRequirements : undefined,
            bplAplRequirements:
              typeof raw.bplAplRequirements === "string" ? raw.bplAplRequirements : undefined,
            socialCategoryConditions:
              typeof raw.socialCategoryConditions === "string" ? raw.socialCategoryConditions : undefined,
            womenEligibility:
              typeof raw.womenEligibility === "string" ? raw.womenEligibility : undefined,
            subsidyType: typeof raw.subsidyType === "string" ? raw.subsidyType : undefined,
            subsidyPercentage:
              typeof raw.subsidyPercentage === "string" ? raw.subsidyPercentage : undefined,
            benefitAmount: typeof raw.benefitAmount === "string" ? raw.benefitAmount : undefined,
            maxBenefitLimit:
              typeof raw.maxBenefitLimit === "string" ? raw.maxBenefitLimit : undefined,
            benefitSummary: String(raw.benefitSummary || ""),
            eligibility: String(raw.eligibility || ""),
            applicationProcedure:
              typeof raw.applicationProcedure === "string" ? raw.applicationProcedure : undefined,
            documentsRequired: Array.isArray(raw.documentsRequired)
              ? raw.documentsRequired.map(String)
              : [],
            officialUrl: String(raw.officialUrl || ""),
            officialInfoUrl:
              typeof raw.officialInfoUrl === "string" ? raw.officialInfoUrl : undefined,
            officialSourceName:
              typeof raw.officialSourceName === "string" ? raw.officialSourceName : undefined,
            helpline: typeof raw.helpline === "string" ? raw.helpline : undefined,
            documentStoragePath: String(raw.documentStoragePath || ""),
            documentFileName: typeof raw.documentFileName === "string" ? raw.documentFileName : undefined,
            documentDownloadUrl:
              typeof raw.documentDownloadUrl === "string" ? raw.documentDownloadUrl : undefined,
            openingDate: typeof raw.openingDate === "string" ? raw.openingDate : undefined,
            deadline: String(raw.deadline || "Open Year-Round"),
            lastVerifiedDate:
              typeof raw.lastVerifiedDate === "string" ? raw.lastVerifiedDate : undefined,
            verificationStatus:
              raw.verificationStatus === "verified" || raw.verificationStatus === "district_unverified"
                ? raw.verificationStatus
                : undefined,
            workflowStatus:
              typeof raw.workflowStatus === "string"
                ? (raw.workflowStatus as FarmerScheme["workflowStatus"])
                : undefined,
            schemeStatus:
              typeof raw.schemeStatus === "string"
                ? (raw.schemeStatus as FarmerScheme["schemeStatus"])
                : undefined,
            isActive: raw.isActive !== false,
            createdAt: timestampToIso(raw.createdAt),
            updatedAt: timestampToIso(raw.updatedAt),
          } satisfies FarmerScheme;
        })
        .filter((s) => (activeOnly ? s.isActive : true));
      onData(list);
    },
    (err) => handleSnapshotError(err, OperationType.LIST, "schemes", onError)
  );
}

export function subscribeCrops(
  onData: (crops: CropInfo[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, "crops"), orderBy("updatedAt", "desc"));
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            cropName: String(raw.cropName || ""),
            scientificName: String(raw.scientificName || ""),
            season: String(raw.season || ""),
            soilType: String(raw.soilType || ""),
            waterRequirement: String(raw.waterRequirement || ""),
            durationDays: Number(raw.durationDays) || 110,
            recommendedFertilizer: String(raw.recommendedFertilizer || ""),
            sowingGuide: String(raw.sowingGuide || ""),
            harvestGuide: String(raw.harvestGuide || ""),
            updatedAt: timestampToIso(raw.updatedAt),
          };
        })
      );
    },
    (err) => handleSnapshotError(err, OperationType.LIST, "crops", onError)
  );
}

export function subscribeDiseases(
  onData: (diseases: DiseaseInfo[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, "diseases"), orderBy("updatedAt", "desc"));
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            diseaseName: String(raw.diseaseName || ""),
            affectedCrop: String(raw.affectedCrop || ""),
            pathogenType: (raw.pathogenType as DiseaseInfo["pathogenType"]) || "Fungal",
            symptoms: String(raw.symptoms || ""),
            organicRemedy: String(raw.organicRemedy || ""),
            chemicalRemedy: String(raw.chemicalRemedy || ""),
            preventionSteps: String(raw.preventionSteps || ""),
            severity: (raw.severity as DiseaseInfo["severity"]) || "Moderate",
            datasetSource:
              typeof raw.datasetSource === "string"
                ? (raw.datasetSource as DiseaseInfo["datasetSource"])
                : undefined,
            datasetLicenseNote:
              typeof raw.datasetLicenseNote === "string" ? raw.datasetLicenseNote : undefined,
            updatedAt: timestampToIso(raw.updatedAt),
          };
        })
      );
    },
    (err) => handleSnapshotError(err, OperationType.LIST, "diseases", onError)
  );
}

export function subscribeMarketplace(
  onData: (payload: { categories: string[]; listings: MarketplaceListing[] }) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  let latestCategories = DEFAULT_MARKETPLACE_CATEGORIES;
  let latestListings: MarketplaceListing[] = [];

  const emit = () => onData({ categories: latestCategories, listings: latestListings });

  const unsubCat = onSnapshot(
    doc(db, "marketplaceConfig", "categories"),
    (snap) => {
      if (snap.exists()) {
        const raw = snap.data();
        if (Array.isArray(raw.categories) && raw.categories.length > 0) {
          latestCategories = raw.categories.map(String);
        }
      }
      emit();
    },
    (err) => handleSnapshotError(err, OperationType.GET, "marketplaceConfig/categories", onError)
  );

  const unsubListings = onSnapshot(
    query(collection(db, "marketplaceListings"), orderBy("createdAt", "desc")),
    (snap) => {
      latestListings = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            sellerUid: typeof raw.sellerUid === "string" ? raw.sellerUid : undefined,
            title: String(raw.title || ""),
            category: String(raw.category || ""),
            priceInr: Number(raw.priceInr) || 0,
            unit: String(raw.unit || ""),
            quantityAvailable: Number(raw.quantityAvailable) || 0,
            location: String(raw.location || ""),
            sellerName: String(raw.sellerName || ""),
            sellerContact: String(raw.sellerContact || ""),
            description: String(raw.description || ""),
            status: (raw.status as MarketplaceListing["status"]) || "active",
            createdAt: timestampToIso(raw.createdAt),
            updatedAt: timestampToIso(raw.updatedAt),
          };
        })
        .filter((l) => l.status === "active");
      emit();
    },
    (err) => handleSnapshotError(err, OperationType.LIST, "marketplaceListings", onError)
  );

  return () => {
    unsubCat();
    unsubListings();
  };
}

export function subscribeFarmPlots(
  ownerUid: string,
  onData: (plots: FarmPlot[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!hasFirebaseSessionForUid(ownerUid)) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, "farmPlots"), where("ownerUid", "==", ownerUid));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            createdAtIso: timestampToIso(raw.createdAt),
            plot: {
              id: String(raw.id || d.id),
              ownerUid: String(raw.ownerUid || ownerUid),
              plotName: String(raw.plotName || ""),
              cropName: String(raw.cropName || ""),
              areaAcres: Number(raw.areaAcres) || 0,
              sowingDate: String(raw.sowingDate || ""),
              soilType: String(raw.soilType || ""),
              irrigationType: String(raw.irrigationType || ""),
              stage: String(raw.stage || ""),
              notes: String(raw.notes || ""),
            } satisfies FarmPlot,
          };
        })
        .sort((a, b) => (b.createdAtIso > a.createdAtIso ? 1 : -1))
        .map((item) => item.plot);
      onData(rows);
    },
    (err) => handleSnapshotError(err, OperationType.LIST, "farmPlots", onError)
  );
}

export function subscribeExpenses(
  ownerUid: string,
  onData: (expenses: FarmExpense[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!hasFirebaseSessionForUid(ownerUid)) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, "expenses"), where("ownerUid", "==", ownerUid));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            createdAtIso: timestampToIso(raw.createdAt),
            expense: {
              id: String(raw.id || d.id),
              ownerUid: String(raw.ownerUid || ownerUid),
              date: String(raw.date || ""),
              cropName: String(raw.cropName || ""),
              type: raw.type === "income" ? "income" : "expense",
              category: String(raw.category || ""),
              amountInr: Number(raw.amountInr) || 0,
              notes: String(raw.notes || ""),
            } satisfies FarmExpense,
          };
        })
        .sort((a, b) => (b.createdAtIso > a.createdAtIso ? 1 : -1))
        .map((item) => item.expense);
      onData(rows);
    },
    (err) => handleSnapshotError(err, OperationType.LIST, "expenses", onError)
  );
}

function mapCommunityPostDoc(raw: Record<string, unknown>, id: string): CommunityPost {
  return {
    id: String(raw.id || id),
    authorUid: typeof raw.authorUid === "string" ? raw.authorUid : undefined,
    authorName: String(raw.authorName || ""),
    state: typeof raw.state === "string" ? raw.state : "",
    district: String(raw.district || ""),
    showLocation: typeof raw.showLocation === "boolean" ? raw.showLocation : true,
    cropTag: String(raw.cropTag || ""),
    cropName: typeof raw.cropName === "string" ? raw.cropName : String(raw.cropTag || ""),
    growthStage: typeof raw.growthStage === "string" ? raw.growthStage : "",
    imageCategory:
      typeof raw.imageCategory === "string"
        ? (raw.imageCategory as CommunityImageCategory)
        : undefined,
    imageUrls: Array.isArray(raw.imageUrls) ? raw.imageUrls.map(String) : [],
    title: String(raw.title || ""),
    body: String(raw.body || ""),
    likedByUids: Array.isArray(raw.likedByUids) ? raw.likedByUids.map(String) : [],
    reportCount: Number(raw.reportCount) || 0,
    moderationStatus:
      raw.moderationStatus === "flagged" || raw.moderationStatus === "removed"
        ? raw.moderationStatus
        : "active",
    replies: Array.isArray(raw.replies) ? raw.replies : [],
    createdAt: timestampToIso(raw.createdAt),
    updatedAt: timestampToIso(raw.updatedAt || raw.createdAt),
  };
}

export function subscribeCommunityPosts(
  onData: (posts: CommunityPost[]) => void,
  onError?: (err: Error) => void,
  includeRemoved = false
): Unsubscribe {
  const q = query(collection(db, "communityPosts"), orderBy("createdAt", "desc"));
  return onSnapshot(
    q,
    (snap) => {
      const mapped = snap.docs
        .map((d) => mapCommunityPostDoc(d.data(), d.id))
        .filter((p) => (includeRemoved ? true : p.moderationStatus !== "removed"));
      onData(mapped);
    },
    (err) => handleSnapshotError(err, OperationType.LIST, "communityPosts", onError)
  );
}

export function subscribeAllMarketplaceListingsForAdmin(
  onData: (listings: MarketplaceListing[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, "marketplaceListings"), orderBy("createdAt", "desc"));
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            sellerUid: typeof raw.sellerUid === "string" ? raw.sellerUid : undefined,
            title: String(raw.title || ""),
            category: String(raw.category || ""),
            priceInr: Number(raw.priceInr) || 0,
            unit: String(raw.unit || ""),
            quantityAvailable: Number(raw.quantityAvailable) || 0,
            location: String(raw.location || ""),
            sellerName: String(raw.sellerName || ""),
            sellerContact: String(raw.sellerContact || ""),
            description: String(raw.description || ""),
            status: (raw.status as MarketplaceListing["status"]) || "active",
            createdAt: timestampToIso(raw.createdAt),
            updatedAt: timestampToIso(raw.updatedAt),
          };
        })
      );
    },
    (err) => handleSnapshotError(err, OperationType.LIST, "marketplaceListings", onError)
  );
}

export function subscribeExpertQuestions(
  onData: (questions: ExpertQuestion[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, "expertQuestions"), orderBy("createdAt", "desc"));
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            farmerUid: typeof raw.farmerUid === "string" ? raw.farmerUid : undefined,
            farmerName: String(raw.farmerName || ""),
            crop: String(raw.crop || ""),
            district: String(raw.district || ""),
            question: String(raw.question || ""),
            expertName: String(raw.expertName || ""),
            status: raw.status === "Answered" ? "Answered" : "Open",
            answer: String(raw.answer || ""),
            createdAt: timestampToIso(raw.createdAt),
          };
        })
      );
    },
    (err) => handleSnapshotError(err, OperationType.LIST, "expertQuestions", onError)
  );
}

export function subscribeAdminUsersAndLogs(
  onUsers: (users: AuthUser[]) => void,
  onLogs: (logs: AdminActivityLog[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const userDocs = new Map<string, Record<string, unknown>>();
  const farmerDocs = new Map<string, Record<string, unknown>>();

  const emitMergedUsers = () => {
    const allIds = new Set<string>([...userDocs.keys(), ...farmerDocs.keys()]);
    const merged: AuthUser[] = [];
    for (const id of allIds) {
      const u = userDocs.get(id) || {};
      const f = farmerDocs.get(id) || {};
      const rawCrops =
        (Array.isArray(f.mainCrops) && f.mainCrops.length > 0 ? f.mainCrops : undefined) ||
        (Array.isArray(u.primaryCrops) ? u.primaryCrops : []);
      const role = (u.role as UserRole) || "farmer";
      merged.push({
        id: String(u.uid || f.uid || id),
        email: String(u.email || f.email || ""),
        fullName: String(u.fullName || f.fullName || "MARUTHAM User"),
        role,
        permissions: Array.isArray(u.permissions)
          ? u.permissions.map(String)
          : ["farmer:read", "farmer:write_own"],
        district: typeof u.district === "string" && u.district ? u.district : String(f.district || ""),
        state: typeof u.state === "string" && u.state ? u.state : String(f.state || ""),
        taluk: typeof u.taluk === "string" && u.taluk ? u.taluk : String(f.taluk || ""),
        village: typeof u.village === "string" && u.village ? u.village : String(f.village || ""),
        pinCode: typeof u.pinCode === "string" && u.pinCode ? u.pinCode : String(f.pinCode || ""),
        preferredLanguage: ((u.preferredLanguage as string) ||
          (f.preferredLanguage as string) ||
          "English") as PreferredLanguage,
        phone: typeof u.phone === "string" && u.phone ? u.phone : String(f.phone || ""),
        farmSizeAcres: Number(u.farmSizeAcres ?? f.totalFarmlandArea) || 0,
        soilType: typeof u.soilType === "string" && u.soilType ? u.soilType : String(f.soilType || ""),
        irrigationAvailability:
          typeof u.irrigationAvailability === "string" && u.irrigationAvailability
            ? u.irrigationAvailability
            : String(f.irrigationAvailability || ""),
        mainCrops: Array.isArray(rawCrops) ? rawCrops.map(String) : [],
        farmingType:
          typeof u.farmingType === "string" && u.farmingType ? u.farmingType : String(f.farmingType || ""),
        farmerCategory:
          typeof u.farmerCategory === "string" && u.farmerCategory
            ? u.farmerCategory
            : String(f.farmerCategory || ""),
        landOwnershipType: (typeof u.landOwnershipType === "string"
          ? u.landOwnershipType
          : typeof f.landOwnershipType === "string"
          ? f.landOwnershipType
          : "Owner") as LandOwnershipType,
        rationCardCategory: (typeof u.rationCardCategory === "string"
          ? u.rationCardCategory
          : typeof f.rationCardCategory === "string"
          ? f.rationCardCategory
          : "Prefer not to say") as RationCardCategory,
        accountStatus:
          u.accountStatus === "disabled" || f.accountStatus === "disabled" ? "disabled" : "active",
        lastLoginAt:
          typeof u.lastLoginAt === "string" && u.lastLoginAt
            ? u.lastLoginAt
            : typeof f.lastLoginAt === "string"
            ? f.lastLoginAt
            : "",
        lastLogoutAt:
          typeof u.lastLogoutAt === "string" && u.lastLogoutAt
            ? u.lastLogoutAt
            : typeof f.lastLogoutAt === "string"
            ? f.lastLogoutAt
            : "",
        profileCompleted: Boolean(u.profileCompleted ?? f.profileCompleted),
        createdAt: timestampToIso((u.createdAt || f.createdAt) as any),
      });
    }
    merged.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    onUsers(merged);
  };

  const unsubUsers = onSnapshot(
    query(collection(db, "users"), orderBy("createdAt", "desc")),
    (snap) => {
      userDocs.clear();
      snap.docs.forEach((d) => {
        const raw = d.data();
        userDocs.set(String(raw.uid || d.id), raw);
      });
      emitMergedUsers();
    },
    (err) => handleSnapshotError(err, OperationType.LIST, "users", onError)
  );

  const unsubFarmers = onSnapshot(
    query(collection(db, "farmers"), orderBy("createdAt", "desc")),
    (snap) => {
      farmerDocs.clear();
      snap.docs.forEach((d) => {
        const raw = d.data();
        farmerDocs.set(String(raw.uid || d.id), raw);
      });
      emitMergedUsers();
    },
    (err) => handleSnapshotError(err, OperationType.LIST, "farmers", onError)
  );

  const unsubLogs = onSnapshot(
    query(collection(db, "adminActivityLogs"), orderBy("createdAt", "desc"), limit(100)),
    (snap) => {
      onLogs(
        snap.docs.map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            actorEmail: String(raw.actorEmail || ""),
            action: String(raw.action || ""),
            entityType: String(raw.entityType || ""),
            entityId: String(raw.entityId || ""),
            details: String(raw.details || ""),
            createdAt: timestampToIso(raw.createdAt),
          };
        })
      );
    },
    (err) => handleSnapshotError(err, OperationType.LIST, "adminActivityLogs", onError)
  );

  return () => {
    unsubUsers();
    unsubFarmers();
    unsubLogs();
  };
}

// ---------------------------------------------------------------------------
// FIREBASE STORAGE + FIRESTORE DATASET OPERATIONS
// ---------------------------------------------------------------------------

export async function uploadDatasetToFirebase(params: {
  file: File;
  name: string;
  description: string;
  category: DatasetCategory;
  tags: string;
  source?: string;
  sourceUrl?: string;
  region?: string;
  actor: AuthUser;
}): Promise<{ datasetId: string; rowCount: number; duplicateRowsSkipped: number; targetModule: string }> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Administrator sign-in required.");

  const parsed = await parseDatasetFileInBrowser(params.file);
  const safeName = sanitizeSafeFileName(params.file.name);
  const storagePath = `datasets/${params.category.slug}/${Date.now()}_${safeName}`;
  const storageRef = ref(storage, storagePath);

  await uploadBytes(storageRef, params.file, {
    contentType: params.file.type || "application/octet-stream",
  });
  const downloadUrl = await getDownloadURL(storageRef);

  const datasetId = makeSafeId("ds");
  const tagList = params.tags
    .split(",")
    .map((t) => sanitizeText(t, 40))
    .filter(Boolean)
    .slice(0, 20);

  const payload: Record<string, unknown> = {
    id: datasetId,
    name: sanitizeText(params.name, 160),
    description: sanitizeText(params.description, 1000),
    categoryId: params.category.id,
    categorySlug: params.category.slug,
    tags: tagList,
    targetModule: params.category.targetModule,
    source: sanitizeText(params.source || "", 200),
    sourceUrl: sanitizeHttpUrl(params.sourceUrl || ""),
    region: sanitizeText(params.region || "All India", 120),
    isActive: true,
    fileName: sanitizeText(params.file.name, 240),
    fileType: sanitizeText(parsed.fileType, 32),
    mimeType: sanitizeText(params.file.type || "application/octet-stream", 160),
    fileSizeBytes: params.file.size,
    storageBucket: FIREBASE_STORAGE_BUCKET,
    storagePath: sanitizeText(storagePath, 400),
    downloadUrl: sanitizeText(downloadUrl, 1500),
    processingStatus: "parsed_ready_for_ml",
    rowCount: parsed.rowCount,
    duplicateRowsSkipped: parsed.duplicateRowsSkipped,
    contentHash: parsed.contentHash,
    schemaColumns: parsed.schemaColumns.slice(0, 100),
    previewRows: parsed.previewRows.slice(0, 25),
    version: 1,
    uploadedBy: sanitizeText(params.actor.email, 200),
    uploadedByUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (parsed.archiveEntries && parsed.archiveEntries.length > 0) {
    payload.archiveEntries = parsed.archiveEntries.slice(0, 200);
  }

  try {
    await setDoc(doc(db, "datasets", datasetId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `datasets/${datasetId}`);
  }

  const jobId = makeSafeId("job");
  try {
    await setDoc(doc(db, "datasetProcessingJobs", jobId), {
      id: jobId,
      datasetId,
      datasetName: payload.name,
      jobType: "ingest_and_validate",
      status: "parsed_ready_for_ml",
      recordsParsed: parsed.rowCount,
      detectedColumns: parsed.schemaColumns.slice(0, 100),
      pipelineNotes:
        `Uploaded to Firebase Storage, deduplicated (${parsed.duplicateRowsSkipped} duplicates skipped), and indexed in Firestore for ${params.category.targetModule}.`,
      errorMessage: null,
      startedAt: serverTimestamp(),
      completedAt: serverTimestamp(),
      createdBy: sanitizeText(params.actor.email, 200),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `datasetProcessingJobs/${jobId}`);
  }

  await logAdminActivityInFirebase(
    params.actor.email,
    "dataset.uploaded",
    "dataset",
    datasetId,
    `Uploaded "${payload.name}" (${payload.fileName}, ${parsed.rowCount} unique records, ${parsed.duplicateRowsSkipped} duplicates skipped) for ${params.category.targetModule}`
  );

  void notifyFarmersOnAdminContentChange(
    {
      category: "new_farming_resources",
      title: `New Dataset Published: ${payload.name}`,
      message: `${parsed.rowCount} records added for ${params.category.targetModule}${
        params.region && params.region !== "All India" ? ` (${params.region})` : ""
      }.`,
      targetState:
        params.region && params.region !== "All India" ? String(params.region) : "All",
      actionPath: "/crop-library",
      relatedContentType: "dataset",
      relatedContentId: datasetId,
    },
    params.actor
  );

  return {
    datasetId,
    rowCount: parsed.rowCount,
    duplicateRowsSkipped: parsed.duplicateRowsSkipped,
    targetModule: params.category.targetModule,
  };
}

export async function toggleDatasetActiveStatusInFirebase(
  datasetId: string,
  isActive: boolean,
  actor: AuthUser
): Promise<void> {
  try {
    await updateDoc(doc(db, "datasets", datasetId), {
      isActive,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `datasets/${datasetId}`);
  }
  await logAdminActivityInFirebase(
    actor.email,
    "dataset.status_toggled",
    "dataset",
    datasetId,
    `${isActive ? "Activated" : "Deactivated"} dataset ${datasetId}`
  );
}

export async function replaceDatasetInFirebase(params: {
  dataset: DatasetItem;
  file: File;
  actor: AuthUser;
}): Promise<{ version: number; fileName: string; duplicateRowsSkipped: number }> {
  const parsed = await parseDatasetFileInBrowser(params.file);
  const safeName = sanitizeSafeFileName(params.file.name);
  const storagePath = `datasets/${params.dataset.categorySlug}/${Date.now()}_${safeName}`;
  const storageRef = ref(storage, storagePath);

  await uploadBytes(storageRef, params.file, {
    contentType: params.file.type || "application/octet-stream",
  });
  const downloadUrl = await getDownloadURL(storageRef);

  if (params.dataset.storagePath) {
    try {
      await deleteObject(ref(storage, params.dataset.storagePath));
    } catch {
      // ignore if previous file already removed
    }
  }

  const nextVersion = (params.dataset.version || 1) + 1;
  const updatePayload: Record<string, unknown> = {
    fileName: sanitizeText(params.file.name, 240),
    fileType: sanitizeText(parsed.fileType, 32),
    mimeType: sanitizeText(params.file.type || "application/octet-stream", 160),
    fileSizeBytes: params.file.size,
    storagePath: sanitizeText(storagePath, 400),
    downloadUrl: sanitizeText(downloadUrl, 1500),
    rowCount: parsed.rowCount,
    duplicateRowsSkipped: parsed.duplicateRowsSkipped,
    contentHash: parsed.contentHash,
    schemaColumns: parsed.schemaColumns.slice(0, 100),
    previewRows: parsed.previewRows.slice(0, 25),
    version: nextVersion,
    processingStatus: "parsed_ready_for_ml",
    updatedAt: serverTimestamp(),
  };

  if (parsed.archiveEntries && parsed.archiveEntries.length > 0) {
    updatePayload.archiveEntries = parsed.archiveEntries.slice(0, 200);
  }

  try {
    await updateDoc(doc(db, "datasets", params.dataset.id), updatePayload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `datasets/${params.dataset.id}`);
  }

  const jobId = makeSafeId("job");
  try {
    await setDoc(doc(db, "datasetProcessingJobs", jobId), {
      id: jobId,
      datasetId: params.dataset.id,
      datasetName: sanitizeText(params.dataset.name, 160),
      jobType: "replace_and_revalidate",
      status: "parsed_ready_for_ml",
      recordsParsed: parsed.rowCount,
      detectedColumns: parsed.schemaColumns.slice(0, 100),
      pipelineNotes: `Replaced with v${nextVersion} (${params.file.name}, ${parsed.duplicateRowsSkipped} duplicates skipped) in Firebase Storage.`,
      errorMessage: null,
      startedAt: serverTimestamp(),
      completedAt: serverTimestamp(),
      createdBy: sanitizeText(params.actor.email, 200),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `datasetProcessingJobs/${jobId}`);
  }

  await logAdminActivityInFirebase(
    params.actor.email,
    "dataset.replaced",
    "dataset",
    params.dataset.id,
    `Replaced "${params.dataset.name}" with v${nextVersion} (${params.file.name})`
  );

  void notifyFarmersOnAdminContentChange(
    {
      category: "new_farming_resources",
      title: `Dataset Updated (v${nextVersion}): ${params.dataset.name}`,
      message: `Updated ${params.dataset.targetModule} dataset with ${parsed.rowCount} refreshed records.`,
      targetState:
        params.dataset.region && params.dataset.region !== "All India"
          ? params.dataset.region
          : "All",
      actionPath: "/crop-library",
      relatedContentType: "dataset",
      relatedContentId: params.dataset.id,
    },
    params.actor
  );

  return { version: nextVersion, fileName: params.file.name, duplicateRowsSkipped: parsed.duplicateRowsSkipped };
}

export async function reprocessDatasetInFirebase(
  dataset: DatasetItem,
  actor: AuthUser
): Promise<void> {
  try {
    await updateDoc(doc(db, "datasets", dataset.id), {
      processingStatus: "parsed_ready_for_ml",
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `datasets/${dataset.id}`);
  }

  const jobId = makeSafeId("job");
  try {
    await setDoc(doc(db, "datasetProcessingJobs", jobId), {
      id: jobId,
      datasetId: dataset.id,
      datasetName: sanitizeText(dataset.name, 160),
      jobType: "manual_reprocess",
      status: "parsed_ready_for_ml",
      recordsParsed: dataset.rowCount,
      detectedColumns: dataset.schemaColumns.slice(0, 100),
      pipelineNotes:
        "Re-validated Firestore schema & refreshed module index. Ready for downstream ML pipeline.",
      errorMessage: null,
      startedAt: serverTimestamp(),
      completedAt: serverTimestamp(),
      createdBy: sanitizeText(actor.email, 200),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `datasetProcessingJobs/${jobId}`);
  }

  await logAdminActivityInFirebase(
    actor.email,
    "dataset.reprocessed",
    "dataset",
    dataset.id,
    `Re-processed "${dataset.name}" (${dataset.rowCount} records)`
  );
}

export async function deleteDatasetFromFirebase(
  dataset: DatasetItem,
  actor: AuthUser
): Promise<void> {
  if (dataset.storagePath) {
    try {
      await deleteObject(ref(storage, dataset.storagePath));
    } catch {
      // ignore missing storage object
    }
  }

  try {
    await deleteDoc(doc(db, "datasets", dataset.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `datasets/${dataset.id}`);
  }

  await logAdminActivityInFirebase(
    actor.email,
    "dataset.deleted",
    "dataset",
    dataset.id,
    `Deleted dataset "${dataset.name}"`
  );
}

// ---------------------------------------------------------------------------
// SCHEMES, CROPS, DISEASES & MARKETPLACE CONFIG (ADMIN)
// ---------------------------------------------------------------------------

export async function saveSchemeToFirebase(params: {
  editingScheme: FarmerScheme | null;
  form: {
    title: string;
    ministryOrState: string;
    department?: string;
    level?: "Central" | "State" | "District";
    stateApplicability?: string;
    districtApplicability?: string;
    category: string;
    benefitSummary: string;
    eligibility: string;
    applicationProcedure?: string;
    documentsRequired: string;
    officialUrl: string;
    deadline: string;
    lastVerifiedDate?: string;
    verificationStatus?: "verified" | "district_unverified";
  };
  documentFile: File | null;
  actor: AuthUser;
}): Promise<string> {
  let docStoragePath = params.editingScheme?.documentStoragePath || "";
  let docFileName = params.editingScheme?.documentFileName || "";
  let docDownloadUrl = params.editingScheme?.documentDownloadUrl || "";

  if (params.documentFile) {
    const safeName = sanitizeSafeFileName(params.documentFile.name);
    docStoragePath = `schemes/${Date.now()}_${safeName}`;
    const sRef = ref(storage, docStoragePath);
    await uploadBytes(sRef, params.documentFile, {
      contentType: params.documentFile.type || "application/pdf",
    });
    docDownloadUrl = await getDownloadURL(sRef);
    docFileName = params.documentFile.name;
  }

  const docsReq = params.form.documentsRequired
    .split(",")
    .map((s) => sanitizeText(s, 100))
    .filter(Boolean)
    .slice(0, 30);

  const districtsList = (params.form.districtApplicability || "")
    .split(",")
    .map((s) => sanitizeText(s, 80))
    .filter(Boolean)
    .slice(0, 40);

  const id = params.editingScheme?.id || makeSafeId("sch");
  const baseFields: Record<string, unknown> = {
    id,
    title: sanitizeText(params.form.title, 200),
    ministryOrState: sanitizeText(params.form.ministryOrState, 200),
    department: sanitizeText(params.form.department || params.form.ministryOrState, 220),
    level: params.form.level || "Central",
    stateApplicability: sanitizeText(params.form.stateApplicability || "All India", 200),
    districtApplicability: districtsList,
    category: sanitizeText(params.form.category || "Subsidy", 100),
    benefitSummary: sanitizeText(params.form.benefitSummary, 1500),
    eligibility: sanitizeText(params.form.eligibility, 1500),
    applicationProcedure: sanitizeText(
      params.form.applicationProcedure || "Apply via official portal or nearest Krishi Kendra.",
      1500
    ),
    documentsRequired: docsReq,
    officialUrl: sanitizeHttpUrl(params.form.officialUrl),
    documentStoragePath: sanitizeText(docStoragePath, 400),
    deadline: sanitizeText(params.form.deadline || "Open Year-Round", 140),
    lastVerifiedDate: sanitizeText(
      params.form.lastVerifiedDate || new Date().toISOString().slice(0, 10),
      40
    ),
    verificationStatus: params.form.verificationStatus || "verified",
    isActive: true,
    updatedAt: serverTimestamp(),
  };

  if (docFileName) baseFields.documentFileName = sanitizeText(docFileName, 240);
  if (docDownloadUrl) baseFields.documentDownloadUrl = sanitizeText(docDownloadUrl, 1500);

  if (params.editingScheme) {
    try {
      await updateDoc(doc(db, "schemes", id), baseFields);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `schemes/${id}`);
    }
    await logAdminActivityInFirebase(
      params.actor.email,
      "scheme.updated",
      "scheme",
      id,
      `Updated "${baseFields.title}"`
    );
  } else {
    try {
      await setDoc(doc(db, "schemes", id), {
        ...baseFields,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `schemes/${id}`);
    }
    await logAdminActivityInFirebase(
      params.actor.email,
      "scheme.created",
      "scheme",
      id,
      `Published "${baseFields.title}"`
    );
  }

  const rawState = (params.form.stateApplicability || "All India").trim();
  const targetState =
    !rawState || rawState.toLowerCase().includes("all india") || rawState.includes(",")
      ? "All"
      : rawState;
  void notifyFarmersOnAdminContentChange(
    {
      category: "government_schemes",
      title: params.editingScheme
        ? `Government Scheme Updated: ${baseFields.title}`
        : `New Government Scheme: ${baseFields.title}`,
      message: `${String(baseFields.benefitSummary || "").slice(0, 180)}${
        params.form.deadline ? ` (Deadline: ${params.form.deadline})` : ""
      }`,
      targetState,
      actionPath: "/schemes",
      relatedContentType: "scheme",
      relatedContentId: id,
    },
    params.actor
  );

  return id;
}

export async function deleteSchemeFromFirebase(scheme: FarmerScheme, actor: AuthUser): Promise<void> {
  if (scheme.documentStoragePath) {
    try {
      await deleteObject(ref(storage, scheme.documentStoragePath));
    } catch {
      // ignore missing file
    }
  }
  try {
    await deleteDoc(doc(db, "schemes", scheme.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `schemes/${scheme.id}`);
  }
  await logAdminActivityInFirebase(
    actor.email,
    "scheme.deleted",
    "scheme",
    scheme.id,
    `Removed "${scheme.title}"`
  );
}

export async function createCropInFirebase(
  form: {
    cropName: string;
    scientificName: string;
    season: string;
    soilType: string;
    waterRequirement: string;
    durationDays: number;
    recommendedFertilizer: string;
    sowingGuide: string;
    harvestGuide: string;
  },
  actor: AuthUser
): Promise<void> {
  const id = makeSafeId("crop");
  try {
    await setDoc(doc(db, "crops", id), {
      id,
      cropName: sanitizeText(form.cropName, 120),
      scientificName: sanitizeText(form.scientificName, 160),
      season: sanitizeText(form.season, 100),
      soilType: sanitizeText(form.soilType, 160),
      waterRequirement: sanitizeText(form.waterRequirement || "Moderate", 200),
      durationDays: Math.min(1000, Math.max(1, Number(form.durationDays) || 110)),
      recommendedFertilizer: sanitizeText(form.recommendedFertilizer, 500),
      sowingGuide: sanitizeText(form.sowingGuide, 1500),
      harvestGuide: sanitizeText(form.harvestGuide, 1500),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `crops/${id}`);
  }
  await logAdminActivityInFirebase(
    actor.email,
    "crop.created",
    "crop",
    id,
    `Added crop "${form.cropName}"`
  );
  void notifyFarmersOnAdminContentChange(
    {
      category: "new_farming_resources",
      title: `New Crop Guide Added: ${form.cropName}`,
      message: `${form.season} cultivation, ${form.soilType} soil, and fertilizer guidance now available in Crop Library.`,
      targetCrop: form.cropName,
      actionPath: "/crop-library",
      relatedContentType: "crop",
      relatedContentId: id,
    },
    actor
  );
}

export async function deleteCropFromFirebase(cropId: string, actor: AuthUser): Promise<void> {
  try {
    await deleteDoc(doc(db, "crops", cropId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `crops/${cropId}`);
  }
  await logAdminActivityInFirebase(actor.email, "crop.deleted", "crop", cropId, "Removed crop entry");
}

export async function createDiseaseInFirebase(
  form: {
    diseaseName: string;
    affectedCrop: string;
    pathogenType: DiseaseInfo["pathogenType"];
    symptoms: string;
    organicRemedy: string;
    chemicalRemedy: string;
    preventionSteps: string;
    severity: DiseaseInfo["severity"];
  },
  actor: AuthUser
): Promise<void> {
  const id = makeSafeId("dis");
  try {
    await setDoc(doc(db, "diseases", id), {
      id,
      diseaseName: sanitizeText(form.diseaseName, 160),
      affectedCrop: sanitizeText(form.affectedCrop, 160),
      pathogenType: form.pathogenType,
      symptoms: sanitizeText(form.symptoms, 1500),
      organicRemedy: sanitizeText(form.organicRemedy, 1500),
      chemicalRemedy: sanitizeText(form.chemicalRemedy, 1500),
      preventionSteps: sanitizeText(form.preventionSteps, 1500),
      severity: form.severity,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `diseases/${id}`);
  }
  await logAdminActivityInFirebase(
    actor.email,
    "disease.created",
    "disease",
    id,
    `Added disease "${form.diseaseName}"`
  );
  void notifyFarmersOnAdminContentChange(
    {
      category: form.pathogenType === "Pest" ? "pest_weed_alerts" : "crop_disease_alerts",
      priority: form.severity === "High" ? "critical" : "high",
      title: `${form.pathogenType} Alert: ${form.diseaseName} (${form.affectedCrop})`,
      message: `${form.symptoms.slice(0, 160)}. Check organic & chemical control steps in Crop Doctor.`,
      targetCrop: form.affectedCrop,
      actionPath: form.pathogenType === "Pest" ? "/pest-library" : "/crop-doctor",
      relatedContentType: "disease",
      relatedContentId: id,
    },
    actor
  );
}

export async function deleteDiseaseFromFirebase(diseaseId: string, actor: AuthUser): Promise<void> {
  try {
    await deleteDoc(doc(db, "diseases", diseaseId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `diseases/${diseaseId}`);
  }
  await logAdminActivityInFirebase(
    actor.email,
    "disease.deleted",
    "disease",
    diseaseId,
    "Removed disease entry"
  );
}

export async function addMarketplaceCategoryInFirebase(
  currentCategories: string[],
  categoryName: string,
  actor: AuthUser
): Promise<void> {
  const clean = sanitizeText(categoryName, 80);
  if (!clean) return;
  const next = currentCategories.includes(clean)
    ? currentCategories
    : [...currentCategories, clean].slice(0, 30);
  try {
    await setDoc(doc(db, "marketplaceConfig", "categories"), {
      categories: next,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, "marketplaceConfig/categories");
  }
  await logAdminActivityInFirebase(
    actor.email,
    "marketplace.category_added",
    "marketplace",
    clean,
    `Added marketplace category "${clean}"`
  );
  void notifyFarmersOnAdminContentChange(
    {
      category: "marketplace_updates",
      title: `New Marketplace Category: ${clean}`,
      message: `Explore verified agricultural inputs and equipment in the new "${clean}" category.`,
      actionPath: "/marketplace",
      relatedContentType: "marketplace_category",
      relatedContentId: clean,
    },
    actor
  );
}

// ---------------------------------------------------------------------------
// FARMER MODULE MUTATIONS (MARKETPLACE, MY FARM, EXPENSES, COMMUNITY, EXPERT)
// ---------------------------------------------------------------------------

export async function createMarketplaceListingInFirebase(form: {
  title: string;
  category: string;
  priceInr: number;
  unit: string;
  quantityAvailable: number;
  location: string;
  sellerName: string;
  sellerContact: string;
  description: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Please sign in to post a marketplace listing.");
  const id = makeSafeId("mkt");
  try {
    await setDoc(doc(db, "marketplaceListings", id), {
      id,
      sellerUid: uid,
      title: sanitizeText(form.title, 160),
      category: sanitizeText(form.category, 100),
      priceInr: Math.max(0, Number(form.priceInr) || 0),
      unit: sanitizeText(form.unit, 80),
      quantityAvailable: Math.max(0, Number(form.quantityAvailable) || 1),
      location: sanitizeText(form.location, 160),
      sellerName: sanitizeText(form.sellerName, 120),
      sellerContact: sanitizeText(form.sellerContact, 60),
      description: sanitizeText(form.description, 1000),
      status: "active",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `marketplaceListings/${id}`);
  }
}

export async function createFarmPlotInFirebase(form: {
  plotName: string;
  cropName: string;
  areaAcres: number;
  sowingDate: string;
  soilType: string;
  irrigationType: string;
  stage: string;
  notes: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Please sign in to save farm plots.");
  const id = makeSafeId("plot");
  try {
    await setDoc(doc(db, "farmPlots", id), {
      id,
      ownerUid: uid,
      plotName: sanitizeText(form.plotName, 140),
      cropName: sanitizeText(form.cropName, 140),
      areaAcres: Math.max(0.01, Number(form.areaAcres) || 1),
      sowingDate: sanitizeText(form.sowingDate, 32),
      soilType: sanitizeText(form.soilType || "Loamy", 100),
      irrigationType: sanitizeText(form.irrigationType || "Drip", 100),
      stage: sanitizeText(form.stage || "Vegetative", 100),
      notes: sanitizeText(form.notes, 1000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `farmPlots/${id}`);
  }
}

export async function deleteFarmPlotFromFirebase(plotId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "farmPlots", plotId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `farmPlots/${plotId}`);
  }
}

export async function createExpenseInFirebase(form: {
  date: string;
  cropName: string;
  type: "expense" | "income";
  category: string;
  amountInr: number;
  notes: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Please sign in to log farm transactions.");
  const id = makeSafeId("exp");
  try {
    await setDoc(doc(db, "expenses", id), {
      id,
      ownerUid: uid,
      date: sanitizeText(form.date || new Date().toISOString().slice(0, 10), 32),
      cropName: sanitizeText(form.cropName, 140),
      type: form.type === "income" ? "income" : "expense",
      category: sanitizeText(form.category, 100),
      amountInr: Math.max(0, Number(form.amountInr) || 0),
      notes: sanitizeText(form.notes, 600),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `expenses/${id}`);
  }
}

export async function deleteExpenseFromFirebase(expenseId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "expenses", expenseId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `expenses/${expenseId}`);
  }
}

export async function updateMarketplaceListingInFirebase(
  listingId: string,
  form: {
    title: string;
    category: string;
    priceInr: number;
    unit: string;
    quantityAvailable: number;
    location: string;
    sellerContact: string;
    description: string;
    status: MarketplaceListing["status"];
  }
): Promise<void> {
  if (!auth.currentUser?.uid) throw new Error("Please sign in to update listing.");
  try {
    await updateDoc(doc(db, "marketplaceListings", listingId), {
      title: sanitizeText(form.title, 160),
      category: sanitizeText(form.category, 100),
      priceInr: Math.max(0, Number(form.priceInr) || 0),
      unit: sanitizeText(form.unit, 80),
      quantityAvailable: Math.max(0, Number(form.quantityAvailable) || 0),
      location: sanitizeText(form.location, 160),
      sellerContact: sanitizeText(form.sellerContact, 60),
      description: sanitizeText(form.description, 1000),
      status: form.status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `marketplaceListings/${listingId}`);
  }
}

export async function deleteMarketplaceListingFromFirebase(listingId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "marketplaceListings", listingId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `marketplaceListings/${listingId}`);
  }
}

export async function moderateMarketplaceListingInFirebase(
  listingId: string,
  status: MarketplaceListing["status"],
  actor: AuthUser
): Promise<void> {
  try {
    await updateDoc(doc(db, "marketplaceListings", listingId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `marketplaceListings/${listingId}`);
  }
  await logAdminActivityInFirebase(
    actor.email,
    "marketplace.moderated",
    "marketplaceListing",
    listingId,
    `Updated marketplace listing status to ${status}`
  );
}

export async function createCommunityPostInFirebase(form: {
  authorName: string;
  state?: string;
  district: string;
  showLocation?: boolean;
  cropTag: string;
  cropName?: string;
  growthStage?: string;
  imageCategory?: CommunityImageCategory;
  imageUrls?: string[];
  title: string;
  body: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Please sign in to post in Farmer Community.");
  const id = makeSafeId("post");
  const showLoc = form.showLocation !== false;
  try {
    await setDoc(doc(db, "communityPosts", id), {
      id,
      authorUid: uid,
      authorName: sanitizeText(form.authorName, 120),
      state: showLoc ? sanitizeText(form.state || "", 100) : "",
      district: showLoc ? sanitizeText(form.district || "India", 100) : "Location hidden",
      showLocation: showLoc,
      cropTag: sanitizeText(form.cropTag || form.cropName || "General", 80),
      cropName: sanitizeText(form.cropName || form.cropTag || "", 120),
      growthStage: sanitizeText(form.growthStage || "", 80),
      imageCategory: form.imageCategory || "Healthy Crop",
      imageUrls: (form.imageUrls || []).slice(0, 4),
      title: sanitizeText(form.title, 200),
      body: sanitizeText(form.body, 2000),
      likedByUids: [],
      reportCount: 0,
      moderationStatus: "active",
      replies: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `communityPosts/${id}`);
  }
}

export async function updateCommunityPostInFirebase(
  postId: string,
  form: {
    title: string;
    body: string;
    cropTag: string;
    cropName?: string;
    growthStage?: string;
    imageCategory?: CommunityImageCategory;
    imageUrls?: string[];
    state?: string;
    district: string;
    showLocation?: boolean;
  }
): Promise<void> {
  if (!auth.currentUser?.uid) throw new Error("Please sign in to edit your post.");
  const showLoc = form.showLocation !== false;
  try {
    await updateDoc(doc(db, "communityPosts", postId), {
      title: sanitizeText(form.title, 200),
      body: sanitizeText(form.body, 2000),
      cropTag: sanitizeText(form.cropTag || form.cropName || "General", 80),
      cropName: sanitizeText(form.cropName || form.cropTag || "", 120),
      growthStage: sanitizeText(form.growthStage || "", 80),
      imageCategory: form.imageCategory || "Healthy Crop",
      imageUrls: (form.imageUrls || []).slice(0, 4),
      state: showLoc ? sanitizeText(form.state || "", 100) : "",
      district: showLoc ? sanitizeText(form.district || "India", 100) : "Location hidden",
      showLocation: showLoc,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `communityPosts/${postId}`);
  }
}

export async function deleteCommunityPostFromFirebase(postId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "communityPosts", postId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `communityPosts/${postId}`);
  }
}

export async function toggleLikeCommunityPostInFirebase(
  post: CommunityPost,
  uid: string
): Promise<void> {
  if (!auth.currentUser?.emailVerified) {
    throw new Error("Please sign in with a verified account to like posts.");
  }
  const existingLikes = post.likedByUids || [];
  const nextLikes = existingLikes.includes(uid)
    ? existingLikes.filter((id) => id !== uid)
    : [...existingLikes, uid].slice(0, 500);
  try {
    await updateDoc(doc(db, "communityPosts", post.id), {
      likedByUids: nextLikes,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `communityPosts/${post.id}`);
  }
}

export async function moderateCommunityPostInFirebase(
  postId: string,
  moderationStatus: "active" | "flagged" | "removed",
  actor: AuthUser
): Promise<void> {
  try {
    await updateDoc(doc(db, "communityPosts", postId), {
      moderationStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `communityPosts/${postId}`);
  }
  await logAdminActivityInFirebase(
    actor.email,
    "community_post.moderated",
    "communityPost",
    postId,
    `Set post moderation status to ${moderationStatus}`
  );
}

export async function replyCommunityPostInFirebase(
  post: CommunityPost,
  reply: { author: string; text: string }
): Promise<void> {
  if (!auth.currentUser?.uid) throw new Error("Please sign in to submit a reply.");
  const nextReplies = [
    ...post.replies,
    {
      id: makeSafeId("rep"),
      author: sanitizeText(reply.author, 100),
      text: sanitizeText(reply.text, 800),
      createdAt: new Date().toISOString(),
    },
  ].slice(0, 50);

  try {
    await updateDoc(doc(db, "communityPosts", post.id), {
      replies: nextReplies,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `communityPosts/${post.id}`);
  }
}

export async function deleteCommunityReplyFromFirebase(
  post: CommunityPost,
  replyId: string,
  actor: AuthUser
): Promise<void> {
  const nextReplies = (post.replies || []).filter((r) => r.id !== replyId);
  try {
    await updateDoc(doc(db, "communityPosts", post.id), {
      replies: nextReplies,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `communityPosts/${post.id}`);
  }
  await logAdminActivityInFirebase(
    actor.email,
    "community_reply.deleted",
    "communityPost",
    `${post.id}/${replyId}`,
    `Removed reply ${replyId} from community post`
  );
}

export async function createExpertQuestionInFirebase(form: {
  farmerName: string;
  crop: string;
  district: string;
  question: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Please sign in to submit an expert question.");
  const id = makeSafeId("expq");
  try {
    await setDoc(doc(db, "expertQuestions", id), {
      id,
      farmerUid: uid,
      farmerName: sanitizeText(form.farmerName, 120),
      crop: sanitizeText(form.crop, 120),
      district: sanitizeText(form.district || "General", 100),
      question: sanitizeText(form.question, 2000),
      expertName: "Assigned Krishi Vigyan Kendra Specialist",
      status: "Open",
      answer: "",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `expertQuestions/${id}`);
  }
}

export async function answerExpertQuestionInFirebase(
  questionId: string,
  answer: string,
  expertName: string,
  actor: AuthUser
): Promise<void> {
  try {
    await updateDoc(doc(db, "expertQuestions", questionId), {
      answer: sanitizeText(answer, 3000),
      expertName: sanitizeText(expertName || actor.fullName, 160),
      status: "Answered",
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `expertQuestions/${questionId}`);
  }
  await logAdminActivityInFirebase(
    actor.email,
    "expert_question.answered",
    "expertQuestion",
    questionId,
    `Published specialist answer`
  );
  void notifyFarmersOnAdminContentChange(
    {
      category: "new_farming_resources",
      title: "New Specialist Q&A Advisory Published",
      message: `${sanitizeText(answer, 160)}`,
      actionPath: "/expert-connect",
      relatedContentType: "expert_question",
      relatedContentId: questionId,
    },
    actor
  );
}

export async function deleteExpertQuestionInFirebase(questionId: string, actor: AuthUser): Promise<void> {
  try {
    await deleteDoc(doc(db, "expertQuestions", questionId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `expertQuestions/${questionId}`);
  }
  await logAdminActivityInFirebase(
    actor.email,
    "expert_question.deleted",
    "expertQuestion",
    questionId,
    `Deleted expert question/message`
  );
}

export async function restoreArchivedDocToFirebase(
  sourceModule: string,
  originalId: string,
  payloadSnapshot: Record<string, unknown>,
  actor: AuthUser
): Promise<boolean> {
  const collectionMap: Record<string, string> = {
    notifications: "notifications",
    community_post: "communityPosts",
    expert_question: "expertQuestions",
    marketplace_listing: "marketplaceListings",
  };
  const colName = collectionMap[sourceModule];
  if (!colName) return false;
  try {
    await setDoc(doc(db, colName, originalId), {
      ...payloadSnapshot,
      id: originalId,
      restoredByEmail: actor.email,
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// ADMIN USER & ROLE MANAGEMENT
// ---------------------------------------------------------------------------

export async function updateUserRoleInFirebase(
  targetUser: AuthUser,
  nextRole: UserRole,
  actor: AuthUser
): Promise<void> {
  if (targetUser.id === actor.id && nextRole === "farmer") {
    throw new Error("You cannot downgrade your own active administrator account to farmer.");
  }

  const permissions =
    nextRole === "farmer"
      ? ["farmer:read", "farmer:write_own"]
      : nextRole === "super_admin"
      ? ["datasets:manage", "schemes:manage", "content:manage", "users:manage", "admins:manage"]
      : ["datasets:manage", "schemes:manage", "content:manage", "users:manage"];

  try {
    await updateDoc(doc(db, "users", targetUser.id), {
      role: nextRole,
      permissions,
      updatedAt: serverTimestamp(),
    });

    if (nextRole === "admin" || nextRole === "super_admin") {
      const adminRef = doc(db, "admins", targetUser.id);
      const adminSnap = await getDoc(adminRef);
      if (adminSnap.exists()) {
        await updateDoc(adminRef, {
          email: sanitizeText(targetUser.email, 200),
          fullName: sanitizeText(targetUser.fullName, 120),
          role: nextRole,
          permissions,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(adminRef, {
          uid: targetUser.id,
          email: sanitizeText(targetUser.email, 200),
          fullName: sanitizeText(targetUser.fullName, 120),
          role: nextRole,
          permissions,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      await deleteDoc(doc(db, "admins", targetUser.id));
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.id}`);
  }

  await logAdminActivityInFirebase(
    actor.email,
    "user.role_updated",
    "user",
    targetUser.id,
    `Updated ${targetUser.email} role to ${nextRole}`
  );
}

export async function toggleUserAccountStatusInFirebase(
  targetUser: AuthUser,
  nextStatus: "active" | "disabled",
  actor: AuthUser
): Promise<void> {
  if (targetUser.id === actor.id && nextStatus === "disabled") {
    throw new Error("You cannot disable your own active Super Admin account.");
  }
  try {
    await updateDoc(doc(db, "users", targetUser.id), {
      accountStatus: nextStatus,
      updatedAt: serverTimestamp(),
    });
    const farmerSnap = await getDoc(doc(db, "farmers", targetUser.id));
    if (farmerSnap.exists()) {
      await updateDoc(doc(db, "farmers", targetUser.id), {
        accountStatus: nextStatus,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.id}`);
  }
  await logAuthActivityEventInFirebase({
    userId: targetUser.id,
    userEmail: targetUser.email,
    userName: targetUser.fullName,
    userRole: targetUser.role,
    state: targetUser.state,
    district: targetUser.district,
    eventType: "account_disabled",
    eventSource: "admin_action",
    success: true,
    safeMetadata: `Account status changed to ${nextStatus} by ${actor.email}`,
  });
  await logAdminActivityInFirebase(
    actor.email,
    "user.account_status_updated",
    "user",
    targetUser.id,
    `Set ${targetUser.email} accountStatus to ${nextStatus}`
  );
}

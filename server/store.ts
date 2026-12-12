import crypto from "crypto";
import fs from "fs";
import path from "path";
import {
  VERIFIED_MARKETPLACE_CATEGORIES,
  VERIFIED_MARKETPLACE_PRODUCTS,
  VERIFIED_MARKETPLACE_SELLERS,
} from "../src/data/verifiedMarketplaceCatalog.ts";
import type {
  MarketplaceCartItem,
  MarketplaceCategoryMeta,
  MarketplaceProduct,
  MarketplaceReview,
  MarketplaceSeller,
} from "../src/types/marutham.ts";

export const DATA_DIR = path.resolve(process.cwd(), ".marutham_data");
export const UPLOADS_DIR = path.resolve(DATA_DIR, "uploads");
export const SCHEME_DOCS_DIR = path.resolve(DATA_DIR, "scheme_docs");
const DB_FILE = path.resolve(DATA_DIR, "db.json");

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  fullName: string;
  phone: string;
  district: string;
  state: string;
  primaryCrops: string[];
  farmSizeAcres: number;
  role: "farmer" | "admin" | "super_admin";
  accountStatus?: "active" | "disabled";
  permissions: string[];
  createdAt: string;
}

export interface DatasetCategoryRecord {
  id: string;
  slug: string;
  name: string;
  description: string;
  targetModule: string;
}

export interface DatasetRecord {
  id: string;
  name: string;
  description: string;
  categoryId: string;
  categorySlug: string;
  tags: string[];
  targetModule: string;
  fileName: string;
  fileType: string;
  mimeType: string;
  fileSizeBytes: number;
  storageBucket: string;
  storagePath: string;
  processingStatus: "uploaded" | "queued" | "processing" | "parsed_ready_for_ml" | "failed" | "replaced";
  rowCount: number;
  schemaColumns: string[];
  previewRows: Array<Record<string, unknown>>;
  archiveEntries?: string[];
  version: number;
  uploadedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface DatasetProcessingJobRecord {
  id: string;
  datasetId: string;
  datasetName: string;
  jobType: string;
  status: "queued" | "running" | "parsed_ready_for_ml" | "failed";
  recordsParsed: number;
  detectedColumns: string[];
  pipelineNotes: string;
  errorMessage: string | null;
  startedAt: string;
  completedAt: string | null;
  createdBy: string;
}

export interface SchemeRecord {
  id: string;
  title: string;
  ministryOrState: string;
  category: string;
  benefitSummary: string;
  eligibility: string;
  documentsRequired: string[];
  officialUrl: string;
  documentStoragePath: string;
  documentFileName?: string;
  deadline: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CropInfoRecord {
  id: string;
  cropName: string;
  scientificName: string;
  season: string;
  soilType: string;
  waterRequirement: string;
  durationDays: number;
  recommendedFertilizer: string;
  sowingGuide: string;
  harvestGuide: string;
  updatedAt: string;
}

export interface DiseaseInfoRecord {
  id: string;
  diseaseName: string;
  affectedCrop: string;
  pathogenType: "Fungal" | "Bacterial" | "Viral" | "Nutrient" | "Pest";
  symptoms: string;
  organicRemedy: string;
  chemicalRemedy: string;
  preventionSteps: string;
  severity: "Low" | "Moderate" | "High";
  updatedAt: string;
}

export interface MarketplaceListingRecord {
  id: string;
  ownerUid?: string;
  title: string;
  category: string;
  priceInr: number;
  unit: string;
  quantityAvailable: number;
  location: string;
  sellerName: string;
  sellerContact: string;
  description: string;
  imageUrl?: string;
  status: "active" | "sold" | "archived";
  createdAt: string;
}

export interface AdminActivityLogRecord {
  id: string;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt: string;
}

export interface FarmPlotRecord {
  id: string;
  ownerUid?: string;
  plotName: string;
  cropName: string;
  areaAcres: number;
  sowingDate: string;
  soilType: string;
  irrigationType: string;
  stage: string;
  notes: string;
}

export interface ExpenseRecord {
  id: string;
  ownerUid?: string;
  date: string;
  cropName: string;
  type: "expense" | "income";
  category: string;
  amountInr: number;
  notes: string;
}

export interface CommunityPostRecord {
  id: string;
  authorUid?: string;
  authorName: string;
  district: string;
  cropTag: string;
  title: string;
  body: string;
  replies: Array<{ id: string; author: string; text: string; createdAt: string }>;
  createdAt: string;
}

export interface ExpertQuestionRecord {
  id: string;
  farmerUid?: string;
  farmerName: string;
  crop: string;
  district: string;
  question: string;
  expertName: string;
  status: "Open" | "Answered";
  answer: string;
  createdAt: string;
}

export interface PasswordResetRecord {
  email: string;
  token: string;
  expiresAt: number;
}

export interface AiRuntimeConfigRecord {
  id: "runtime";
  enabled: boolean;
  primaryProvider: "gemini" | "openai_compatible";
  primaryModel: string;
  fallbackProvider: "none" | "gemini" | "openai_compatible";
  fallbackModel: string;
  rateLimitPerMinute: number;
  systemGuidanceNote: string;
  updatedByEmail: string;
  updatedAt: string;
}

export interface IrrigationObservationRecord {
  id: string;
  ownerUid: string;
  observedAt: string;
  state: string;
  district: string;
  cropName: string;
  growthStage: string;
  soilType: string;
  observedRainfallMm: number;
  forecastRainfall24hMm: number;
  soilMoisturePct: number;
  waterloggingObserved: boolean;
  scheduledDateReached: boolean;
  irrigationAppliedLitres: number;
  recommendationStatus: string;
  notes: string;
  createdAt: string;
}

export interface DeletedMessageRecord {
  id: string;
  sourceModule: "notifications" | "community_post" | "community_reply" | "expert_question" | "marketplace_listing";
  originalId: string;
  parentPostId?: string;
  titleOrPreview: string;
  authorName?: string;
  payloadSnapshot: Record<string, unknown>;
  deletedByAdminId: string;
  deletedByAdminEmail: string;
  deletionReason: string;
  deletedAt: string;
  restoredAt?: string;
  restoredByEmail?: string;
  permanentlyPurgedAt?: string;
}

export interface SmartFarmerDataProfileRecord {
  uid: string;
  email: string;
  consentGiven: boolean;
  consentTimestamp: string | null;
  language?: string;
  answers: Record<string, unknown>;
  skippedFields: string[];
  updatedAt: string;
}

export interface DatabaseState {
  users: UserRecord[];
  datasetCategories: DatasetCategoryRecord[];
  datasets: DatasetRecord[];
  datasetProcessingJobs: DatasetProcessingJobRecord[];
  schemes: SchemeRecord[];
  crops: CropInfoRecord[];
  diseases: DiseaseInfoRecord[];
  marketplaceCategories: string[];
  marketplaceListings: MarketplaceListingRecord[];
  activityLogs: AdminActivityLogRecord[];
  farmPlots: FarmPlotRecord[];
  expenses: ExpenseRecord[];
  communityPosts: CommunityPostRecord[];
  expertQuestions: ExpertQuestionRecord[];
  passwordResets: PasswordResetRecord[];
  aiConfig?: AiRuntimeConfigRecord;
  irrigationObservations?: IrrigationObservationRecord[];
  deletedMessages?: DeletedMessageRecord[];
  smartDataProfiles?: Record<string, SmartFarmerDataProfileRecord>;
  i18nConfig?: I18nConfigRecord;
  marketplaceCatalogCategories: MarketplaceCategoryMeta[];
  marketplaceSellers: MarketplaceSeller[];
  marketplaceCatalogProducts: MarketplaceProduct[];
  marketplaceProductReviews: MarketplaceReview[];
  marketplaceUserPrefs: Record<
    string,
    {
      wishlistProductIds: string[];
      cartItems: MarketplaceCartItem[];
    }
  >;
}

export interface I18nConfigRecord {
  enabledLanguages: string[];
  overrides: Record<string, Record<string, string>>;
  customKeys: Array<{
    key: string;
    description?: string;
    en: string;
    createdAt: string;
    updatedBy?: string;
  }>;
  updatedAt: string;
  updatedBy?: string;
}

export const DEFAULT_ENABLED_LANGUAGES = [
  "English",
  "Tamil",
  "Hindi",
  "Telugu",
  "Kannada",
  "Malayalam",
  "Marathi",
  "Bengali",
  "Punjabi",
  "Gujarati",
  "Assamese",
  "Odia",
];

export function getDefaultI18nConfig(): I18nConfigRecord {
  return {
    enabledLanguages: [...DEFAULT_ENABLED_LANGUAGES],
    overrides: {},
    customKeys: [],
    updatedAt: new Date().toISOString(),
    updatedBy: "system",
  };
}

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  if (!fs.existsSync(SCHEME_DOCS_DIR)) fs.mkdirSync(SCHEME_DOCS_DIR, { recursive: true });
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

const DEFAULT_CATEGORIES: DatasetCategoryRecord[] = [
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

function createInitialState(): DatabaseState {
  const now = new Date().toISOString();
  return {
    // Users start empty so First-Run Admin Setup works securely without hardcoded passwords
    users: [],
    datasetCategories: DEFAULT_CATEGORIES,
    // Datasets strictly start empty: NO fake datasets! Only real admin uploads appear here.
    datasets: [],
    datasetProcessingJobs: [],
    schemes: [
      {
        id: "sch-pm-kisan",
        title: "PM-KISAN Samman Nidhi",
        ministryOrState: "Ministry of Agriculture & Farmers Welfare (Central)",
        category: "Direct Income Support",
        benefitSummary: "Rs. 6,000 per year transferred in three equal Rs. 2,000 installments directly to farmer bank accounts.",
        eligibility: "Small and marginal landholding farmer families with cultivable land records.",
        documentsRequired: ["Aadhaar Card", "Land Ownership (Patta/Chitta)", "Bank Passbook with IFSC"],
        officialUrl: "https://pmkisan.gov.in/",
        documentStoragePath: "",
        deadline: "Open Year-Round",
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "sch-pmfby",
        title: "Pradhan Mantri Fasal Bima Yojana (PMFBY)",
        ministryOrState: "Central Crop Insurance Scheme",
        category: "Crop Insurance",
        benefitSummary: "Low-premium crop insurance (2% Kharif, 1.5% Rabi) protecting against drought, flood, hailstorm, and post-harvest losses.",
        eligibility: "All farmers including sharecroppers and tenant farmers growing notified crops in notified areas.",
        documentsRequired: ["Land Record / Lease Agreement", "Sowing Certificate", "Aadhaar & Bank Account"],
        officialUrl: "https://pmfby.gov.in/",
        documentStoragePath: "",
        deadline: "Seasonal Cut-Off (July / December)",
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "sch-soil-health-card",
        title: "Soil Health Card & Micro-Irrigation Subsidy",
        ministryOrState: "Department of Agriculture & Cooperation",
        category: "Soil & Irrigation",
        benefitSummary: "Free soil NPK & micronutrient lab testing plus 55% to 100% subsidy for drip and sprinkler irrigation kits for small farmers.",
        eligibility: "Registered farmers holding cultivable agricultural land.",
        documentsRequired: ["Aadhaar Card", "Land Holding Document", "Soil Sample Tag / Bank Details"],
        officialUrl: "https://soilhealth.dac.gov.in/",
        documentStoragePath: "",
        deadline: "Open Year-Round",
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "sch-kcc",
        title: "Kisan Credit Card (KCC)",
        ministryOrState: "NABARD / Public Sector Banks",
        category: "Farm Credit",
        benefitSummary: "Short-term crop loans up to Rs. 3 Lakh at subsidized 4% effective annual interest upon timely repayment.",
        eligibility: "Owner cultivators, tenant farmers, oral lessees, and fisheries/animal husbandry farmers.",
        documentsRequired: ["Identity Proof", "Land/Cultivation Proof", "Passport Photos"],
        officialUrl: "https://www.myscheme.gov.in/schemes/kcc",
        documentStoragePath: "",
        deadline: "Open Year-Round",
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
    crops: [
      {
        id: "crop-paddy",
        cropName: "Paddy (Rice)",
        scientificName: "Oryza sativa",
        season: "Kharif & Samba",
        soilType: "Clay Loam / Alluvial",
        waterRequirement: "High (1,100–1,250 mm, alternate wetting & drying saves 25%)",
        durationDays: 120,
        recommendedFertilizer: "NPK 120:40:40 kg/ha + Zinc Sulphate 25 kg/ha basal",
        sowingGuide: "Treat seeds with Pseudomonas fluorescens (10g/kg). Transplant 21-day seedlings at 20x15 cm spacing.",
        harvestGuide: "Harvest when 85% of panicles turn golden straw and grain moisture is 20–22%.",
        updatedAt: now,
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
        updatedAt: now,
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
        updatedAt: now,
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
        updatedAt: now,
      },
    ],
    diseases: [
      {
        id: "dis-rice-blast",
        diseaseName: "Rice Blast",
        affectedCrop: "Paddy (Rice)",
        pathogenType: "Fungal",
        symptoms: "Spindle-shaped spots with grey centers and brown margins on leaves; neck rot causing unfilled chaffy grains.",
        organicRemedy: "Spray Pseudomonas fluorescens (10 g/L) twice at 10-day intervals; avoid excess nitrogen.",
        chemicalRemedy: "Tricyclazole 75 WP @ 0.6 g/L or Azoxystrobin 23 SC @ 1 ml/L at early boot stage.",
        preventionSteps: "Use resistant varieties, balanced NPK, and treat seeds before nursery sowing.",
        severity: "High",
        updatedAt: now,
      },
      {
        id: "dis-early-blight",
        diseaseName: "Early Blight",
        affectedCrop: "Tomato",
        pathogenType: "Fungal",
        symptoms: "Dark brown concentric target-board rings on older lower leaves followed by yellowing and defoliation.",
        organicRemedy: "Remove infected lower leaves; spray Neem oil 3% + Bacillus subtilis bio-fungicide.",
        chemicalRemedy: "Mancozeb 75 WP @ 2 g/L or Chlorothalonil @ 2 g/L every 10 days.",
        preventionSteps: "Stake plants for airflow, avoid overhead watering, and rotate with non-solanaceous crops.",
        severity: "Moderate",
        updatedAt: now,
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
        updatedAt: now,
      },
      {
        id: "dis-fall-armyworm",
        diseaseName: "Fall Armyworm Infestation",
        affectedCrop: "Maize & Sorghum",
        pathogenType: "Pest",
        symptoms: "Window-pane feeding on young leaves, ragged whorl damage, and moist sawdust-like frass inside the whorl.",
        organicRemedy: "Apply Metarhizium anisopliae (5 g/L) or Neem oil 1500 ppm @ 5 ml/L directly into whorls.",
        chemicalRemedy: "Emamectin benzoate 5 SG @ 0.4 g/L or Spinetoram 11.7 SC @ 0.5 ml/L.",
        preventionSteps: "Install 5 pheromone traps per acre and intercrop with pulses.",
        severity: "High",
        updatedAt: now,
      },
    ],
    marketplaceCategories: ["Seeds & Saplings", "Organic Inputs", "Harvest Produce", "Farm Tools", "Irrigation Equipment"],
    marketplaceListings: [
      {
        id: "mkt-1",
        title: "Certified Ponni Paddy Seed (Foundation Grade)",
        category: "Seeds & Saplings",
        priceInr: 1450,
        unit: "30 kg bag",
        quantityAvailable: 45,
        location: "Thanjavur, Tamil Nadu",
        sellerName: "Kaveri Delta FPO",
        sellerContact: "+91 98420 11234",
        description: "92% germination verified seed lot cleaned and graded for Samba season transplanting.",
        status: "active",
        createdAt: now,
      },
      {
        id: "mkt-2",
        title: "Enriched Vermicompost & Panchagavya Pack",
        category: "Organic Inputs",
        priceInr: 420,
        unit: "50 kg bag",
        quantityAvailable: 120,
        location: "Erode, Tamil Nadu",
        sellerName: "Pasumai Bio Collective",
        sellerContact: "+91 94431 88410",
        description: "Sieved earthworm compost enriched with beneficial Trichoderma microbes.",
        status: "active",
        createdAt: now,
      },
      {
        id: "mkt-3",
        title: "Fresh Erode Curcumin Turmeric Fingers (Dried)",
        category: "Harvest Produce",
        priceInr: 14800,
        unit: "Quintal (100 kg)",
        quantityAvailable: 18,
        location: "Kodumudi, Erode",
        sellerName: "Selvam Farmers Producer Co.",
        sellerContact: "+91 97890 45122",
        description: "Sun-dried polished turmeric fingers with 4.2% curcumin content ready for wholesale.",
        status: "active",
        createdAt: now,
      },
    ],
    activityLogs: [],
    farmPlots: [
      {
        id: "plot-1",
        plotName: "East Canal Block",
        cropName: "Paddy (ADT-43)",
        areaAcres: 2.5,
        sowingDate: "2026-10-12",
        soilType: "Clay Loam",
        irrigationType: "Alternate Wetting & Drying",
        stage: "Panicle Initiation",
        notes: "Top-dressed 25 kg Urea + 15 kg Potash per acre last week.",
      },
      {
        id: "plot-2",
        plotName: "Well-Side Ridge Field",
        cropName: "Tomato (Arka Rakshak)",
        areaAcres: 1.0,
        sowingDate: "2026-11-01",
        soilType: "Red Sandy Loam",
        irrigationType: "Drip Irrigation",
        stage: "Flowering & Fruit Set",
        notes: "Mulched beds; sticky traps installed for whitefly monitoring.",
      },
    ],
    expenses: [
      {
        id: "exp-1",
        date: "2026-10-12",
        cropName: "Paddy (ADT-43)",
        type: "expense",
        category: "Seeds & Nursery",
        amountInr: 4200,
        notes: "Seed bags and Pseudomonas seed treatment",
      },
      {
        id: "exp-2",
        date: "2026-10-28",
        cropName: "Paddy (ADT-43)",
        type: "expense",
        category: "Fertilizer & Manure",
        amountInr: 6850,
        notes: "Basal DAP, potash, and zinc sulphate",
      },
      {
        id: "exp-3",
        date: "2026-11-18",
        cropName: "Tomato (Arka Rakshak)",
        type: "income",
        category: "Mandi Sale",
        amountInr: 19500,
        notes: "First picking 650 kg sold at Rs. 30/kg",
      },
    ],
    communityPosts: [
      {
        id: "post-1",
        authorName: "Muruganandam S.",
        district: "Thanjavur",
        cropTag: "Paddy",
        title: "Leaf folder noticed after steady drizzle — neem oil helped",
        body: "Noticed folded paddy leaves along the bunds after three days of drizzle. Sprayed 3% neem oil with sticker early morning and avoided excess urea. Pest spread stopped within 4 days.",
        replies: [
          {
            id: "rep-1",
            author: "Karthikeyan R.",
            text: "Same in Tiruvarur block. Pulling a thorny twig gently across flooded rows also helps dislodge larvae.",
            createdAt: now,
          },
        ],
        createdAt: now,
      },
    ],
    expertQuestions: [
      {
        id: "expq-1",
        farmerName: "Lakshmi N.",
        crop: "Tomato",
        district: "Coimbatore",
        question: "Lower leaves are curling upward with slight yellowing near veins. Should I spray micronutrient or fungicide?",
        expertName: "Dr. V. Sundaram (Horticulture Specialist)",
        status: "Answered",
        answer: "Check the underside of curled leaves for whiteflies or thrips. If insects are present, spray neem soap (5 ml/L) and install yellow sticky traps. Also check soil moisture consistency to rule out physiological leaf roll.",
        createdAt: now,
      },
    ],
    passwordResets: [],
    aiConfig: {
      id: "runtime",
      enabled: true,
      primaryProvider: "gemini",
      primaryModel: "gemini-4-hydrogen",
      fallbackProvider: "none",
      fallbackModel: "gemini-3.1-flash-lite",
      rateLimitPerMinute: 30,
      systemGuidanceNote: "",
      updatedByEmail: "system",
      updatedAt: now,
    },
    marketplaceCatalogCategories: VERIFIED_MARKETPLACE_CATEGORIES.map((c) => ({ ...c })),
    marketplaceSellers: VERIFIED_MARKETPLACE_SELLERS.map((s) => ({ ...s })),
    marketplaceCatalogProducts: VERIFIED_MARKETPLACE_PRODUCTS.map((p) => ({
      ...p,
      images: [...p.images],
      specifications: { ...p.specifications },
      targetCrops: [...p.targetCrops],
      targetStates: [...p.targetStates],
      soilTypes: [...p.soilTypes],
      farmingRequirements: [...p.farmingRequirements],
      seasonality: [...p.seasonality],
      retailerOffers: p.retailerOffers.map((o) => ({ ...o })),
    })),
    marketplaceProductReviews: [],
    marketplaceUserPrefs: {},
    irrigationObservations: [],
    deletedMessages: [],
    smartDataProfiles: {},
    i18nConfig: getDefaultI18nConfig(),
  };
}

let memoryState: DatabaseState | null = null;

const ROLE_PRIORITY: Record<UserRecord["role"], number> = {
  farmer: 1,
  admin: 2,
  super_admin: 3,
};

function deduplicateUsers(state: DatabaseState): boolean {
  const byEmail = new Map<string, UserRecord>();
  let changed = false;

  for (const user of state.users) {
    const normEmail = user.email.trim().toLowerCase();
    if (user.email !== normEmail) {
      user.email = normEmail;
      changed = true;
    }
    const existing = byEmail.get(normEmail);
    if (!existing) {
      byEmail.set(normEmail, user);
      continue;
    }
    changed = true;
    const existingScore = ROLE_PRIORITY[existing.role] || 0;
    const candidateScore = ROLE_PRIORITY[user.role] || 0;
    const takeCandidate =
      candidateScore > existingScore ||
      (candidateScore === existingScore && user.createdAt > existing.createdAt);

    const primary = takeCandidate ? { ...user } : { ...existing };
    const secondary = takeCandidate ? existing : user;

    if (!primary.phone && secondary.phone) primary.phone = secondary.phone;
    if (!primary.district && secondary.district) primary.district = secondary.district;
    if (!primary.state && secondary.state) primary.state = secondary.state;
    if (!primary.farmSizeAcres && secondary.farmSizeAcres) primary.farmSizeAcres = secondary.farmSizeAcres;
    byEmail.set(normEmail, primary);
  }

  if (changed) {
    state.users = Array.from(byEmail.values());
  }
  return changed;
}

export function getDefaultAiConfig(): AiRuntimeConfigRecord {
  return {
    id: "runtime",
    enabled: true,
    primaryProvider: "gemini",
    primaryModel: "gemini-4-hydrogen",
    fallbackProvider: "gemini",
    fallbackModel: "gemini-3.1-flash-lite",
    rateLimitPerMinute: 30,
    systemGuidanceNote: "",
    updatedByEmail: "system",
    updatedAt: new Date().toISOString(),
  };
}

export function backfillMarketplaceState(state: DatabaseState): boolean {
  let dirty = false;
  if (!Array.isArray(state.marketplaceCatalogCategories) || state.marketplaceCatalogCategories.length === 0) {
    state.marketplaceCatalogCategories = VERIFIED_MARKETPLACE_CATEGORIES.map((c) => ({ ...c }));
    dirty = true;
  }
  if (!Array.isArray(state.marketplaceSellers) || state.marketplaceSellers.length === 0) {
    state.marketplaceSellers = VERIFIED_MARKETPLACE_SELLERS.map((s) => ({ ...s }));
    dirty = true;
  }
  if (!Array.isArray(state.marketplaceCatalogProducts) || state.marketplaceCatalogProducts.length === 0) {
    state.marketplaceCatalogProducts = VERIFIED_MARKETPLACE_PRODUCTS.map((p) => ({
      ...p,
      images: [...p.images],
      specifications: { ...p.specifications },
      targetCrops: [...p.targetCrops],
      targetStates: [...p.targetStates],
      soilTypes: [...p.soilTypes],
      farmingRequirements: [...p.farmingRequirements],
      seasonality: [...p.seasonality],
      retailerOffers: p.retailerOffers.map((o) => ({ ...o })),
    }));
    dirty = true;
  }
  if (!Array.isArray(state.marketplaceProductReviews)) {
    state.marketplaceProductReviews = [];
    dirty = true;
  }
  if (!state.marketplaceUserPrefs || typeof state.marketplaceUserPrefs !== "object") {
    state.marketplaceUserPrefs = {};
    dirty = true;
  }
  return dirty;
}

export function readDb(): DatabaseState {
  ensureDirs();
  if (memoryState) {
    let dirty = false;
    if (!memoryState.aiConfig) {
      memoryState.aiConfig = getDefaultAiConfig();
      dirty = true;
    } else if (memoryState.aiConfig.fallbackProvider === "none") {
      memoryState.aiConfig.fallbackProvider = "gemini";
      memoryState.aiConfig.fallbackModel = "gemini-3.1-flash-lite";
      dirty = true;
    }
    if (backfillMarketplaceState(memoryState)) {
      dirty = true;
    }
    if (!Array.isArray(memoryState.irrigationObservations)) {
      memoryState.irrigationObservations = [];
      dirty = true;
    }
    if (!Array.isArray(memoryState.deletedMessages)) {
      memoryState.deletedMessages = [];
      dirty = true;
    }
    if (!memoryState.smartDataProfiles || typeof memoryState.smartDataProfiles !== "object") {
      memoryState.smartDataProfiles = {};
      dirty = true;
    }
    if (!memoryState.i18nConfig || !Array.isArray(memoryState.i18nConfig.enabledLanguages)) {
      memoryState.i18nConfig = getDefaultI18nConfig();
      dirty = true;
    }
    if (dirty) {
      writeDb(memoryState);
    }
    return memoryState;
  }
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, "utf-8");
      memoryState = JSON.parse(raw) as DatabaseState;
      let dirty = deduplicateUsers(memoryState);
      if (!memoryState.aiConfig) {
        memoryState.aiConfig = getDefaultAiConfig();
        dirty = true;
      } else if (memoryState.aiConfig.fallbackProvider === "none") {
        memoryState.aiConfig.fallbackProvider = "gemini";
        memoryState.aiConfig.fallbackModel = "gemini-3.1-flash-lite";
        dirty = true;
      }
      if (backfillMarketplaceState(memoryState)) {
        dirty = true;
      }
      if (!Array.isArray(memoryState.irrigationObservations)) {
        memoryState.irrigationObservations = [];
        dirty = true;
      }
      if (!Array.isArray(memoryState.deletedMessages)) {
        memoryState.deletedMessages = [];
        dirty = true;
      }
      if (!memoryState.smartDataProfiles || typeof memoryState.smartDataProfiles !== "object") {
        memoryState.smartDataProfiles = {};
        dirty = true;
      }
      if (!memoryState.i18nConfig || !Array.isArray(memoryState.i18nConfig.enabledLanguages)) {
        memoryState.i18nConfig = getDefaultI18nConfig();
        dirty = true;
      }
      if (dirty) {
        writeDb(memoryState);
      }
      return memoryState;
    } catch {
      // Fallback to fresh state if corrupted
    }
  }
  memoryState = createInitialState();
  writeDb(memoryState);
  return memoryState;
}

export function writeDb(state: DatabaseState): void {
  ensureDirs();
  memoryState = state;
  const tmpPath = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), "utf-8");
  fs.renameSync(tmpPath, DB_FILE);
}

export type UserRole = "farmer" | "admin" | "super_admin";

export type PreferredLanguage =
  | "English"
  | "Tamil"
  | "Kannada"
  | "Hindi"
  | "Assamese"
  | "Telugu"
  | "Malayalam"
  | "Marathi"
  | "Gujarati"
  | "Bengali"
  | "Punjabi"
  | "Odia";

export type CropGrowthStage =
  | "Land Preparation"
  | "Sowing / Planting"
  | "Germination"
  | "Vegetative"
  | "Flowering"
  | "Fruiting / Grain Fill"
  | "Maturity"
  | "Harvested";

export type LandOwnershipType = "Owner" | "Tenant" | "Sharecropper" | "Joint";

export type RationCardCategory =
  | "None"
  | "APL"
  | "BPL"
  | "Antyodaya"
  | "Prefer not to say";

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  permissions: string[];
  emailVerified?: boolean;
  district?: string;
  state?: string;
  taluk?: string;
  village?: string;
  pinCode?: string;
  preferredLanguage?: PreferredLanguage;
  phone?: string;
  farmSizeAcres?: number;
  soilType?: string;
  irrigationAvailability?: string;
  mainCrops?: string[];
  farmingType?: string;
  farmerCategory?: string;
  incomeBracket?: string;
  agroClimaticZone?: string;
  landOwnershipType?: LandOwnershipType;
  rationCardCategory?: RationCardCategory;
  accountStatus?: "active" | "disabled";
  lastLoginAt?: string;
  lastLogoutAt?: string;
  profileCompleted?: boolean;
  authSource?: "supabase" | "firebase";
  createdAt?: string;
}

export interface FarmerProfileRecord {
  uid: string;
  email: string;
  fullName: string;
  phone: string;
  state: string;
  district: string;
  taluk?: string;
  village: string;
  pinCode: string;
  preferredLanguage: PreferredLanguage;
  totalFarmlandArea: number;
  soilType: string;
  irrigationAvailability: string;
  mainCrops: string[];
  farmingType: string;
  farmerCategory: string;
  incomeBracket: string;
  agroClimaticZone: string;
  landOwnershipType?: LandOwnershipType;
  rationCardCategory?: RationCardCategory;
  accountStatus?: "active" | "disabled";
  lastLoginAt?: string;
  lastLogoutAt?: string;
  profileCompleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FarmRecord {
  id: string;
  ownerUid: string;
  farmName: string;
  state: string;
  district: string;
  village: string;
  pinCode: string;
  totalAreaAcres: number;
  soilType: string;
  irrigationAvailability: string;
  farmingType: string;
  agroClimaticZone: string;
  createdAt: string;
  updatedAt: string;
}

export interface FarmerCropRecord {
  id: string;
  ownerUid: string;
  farmId: string;
  cropName: string;
  variety: string;
  areaAcres: number;
  plantingDate: string;
  growthStage: CropGrowthStage;
  expectedHarvestDate: string;
  status: "active" | "harvested";
  soilType: string;
  irrigationType: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface CropImageRecord {
  id: string;
  ownerUid: string;
  farmerCropId: string;
  cropName: string;
  storagePath: string;
  downloadUrl: string;
  fileName: string;
  caption: string;
  visibility: "private" | "public";
  createdAt: string;
}

export type CropCatalogStatus = "draft" | "approved" | "published" | "archived";

export type CalendarActivityCategory =
  | "land_preparation"
  | "sowing"
  | "irrigation"
  | "fertilization"
  | "weed_management"
  | "pest_monitoring"
  | "crop_growth"
  | "harvesting"
  | "post_harvest";

export type ActivityPriority = "Critical" | "High" | "Medium" | "Low";

export interface CropCatalogItem {
  id: string;
  cropName: string;
  localNames?: Record<string, string>;
  scientificName: string;
  category: string;
  imageUrl: string;
  suitableSeasons: string[];
  soilRequirements: string;
  waterRequirements: string;
  rainfallRange?: string;
  temperatureRange?: string;
  sowingMonths?: string;
  harvestMonths?: string;
  growingDurationDays: number;
  cultivationGuidance: string;
  fertilizerGuidance: string;
  officialResourceName: string;
  officialResourceUrl: string;
  officialSource?: string;
  lastVerifiedDate?: string;
  status?: CropCatalogStatus;
  climateNotes: string;
  updatedAt: string;
}

export interface CropRecommendationRule {
  id: string;
  cropId: string;
  cropName: string;
  state: string;
  districts: string[];
  agroClimaticZones: string[];
  seasons: string[];
  soilTypes: string[];
  waterAvailability: string[];
  minRainfallMm: number;
  maxRainfallMm: number;
  suitabilitySummary: string;
  districtSpecificNote: string;
  priorityWeight: number;
  updatedAt: string;
}

export interface StateCropMapping {
  id: string;
  state: string;
  crops: string[];
  seasonsSummary: string;
  agroClimaticSummary: string;
  officialSource: string;
  lastVerifiedDate: string;
  updatedAt: string;
}

export interface DistrictCropMapping {
  id: string;
  state: string;
  district: string;
  agroClimaticZone: string;
  suitableCrops: string[];
  excludedOrLimitedCrops: string[];
  preferredSeasons: string[];
  sowingWindowNotes: string;
  soilAndIrrigationNotes: string;
  officialSource: string;
  lastVerifiedDate: string;
  updatedAt: string;
}

export interface CalendarActivityTemplateItem {
  stepId: string;
  activityName: string;
  category: CalendarActivityCategory;
  dayOffsetStart: number;
  dayOffsetEnd: number;
  growthStage: CropGrowthStage;
  explanation: string;
  instructions: string;
  priority: ActivityPriority;
  weatherSensitive?: boolean;
  weatherRiskType?: "rain" | "wind" | "dry" | "none";
}

export interface CropCalendarTemplate {
  id: string;
  cropId: string;
  cropName: string;
  applicableStates: string[];
  applicableDistricts: string[];
  season: string;
  durationDays: number;
  steps: CalendarActivityTemplateItem[];
  officialSource: string;
  lastVerifiedDate: string;
  status: CropCatalogStatus;
  updatedAt: string;
}

export interface CropActivityRecord {
  id: string;
  ownerUid: string;
  farmerCropId: string;
  cropName: string;
  state: string;
  district: string;
  activityName: string;
  category: CalendarActivityCategory;
  growthStage: CropGrowthStage;
  scheduledDate: string;
  scheduledEndDate: string;
  explanation: string;
  instructions: string;
  priority: ActivityPriority;
  status: "pending" | "completed" | "skipped";
  reminderEnabled: boolean;
  weatherSensitive: boolean;
  weatherRiskType: "rain" | "wind" | "dry" | "none";
  completedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface FarmerReminderRecord {
  id: string;
  ownerUid: string;
  farmerCropId: string;
  activityId: string;
  cropName: string;
  reminderType:
    | "irrigation"
    | "fertilizer"
    | "crop_inspection"
    | "pest_monitoring"
    | "weed_management"
    | "harvesting"
    | "scheme_deadline"
    | "weather_alert";
  title: string;
  message: string;
  dueDate: string;
  priority: ActivityPriority;
  status: "pending" | "completed" | "snoozed" | "dismissed";
  snoozedUntil: string;
  createdAt: string;
  updatedAt: string;
}

export interface WeatherRecord {
  id: string;
  ownerUid: string;
  state: string;
  district: string;
  latitude: number;
  longitude: number;
  temperatureC: number;
  humidityPct: number;
  windKmh: number;
  rainTodayMm: number;
  rainProbTodayPct: number;
  rain7DayMm: number;
  advisoryAlertType: "heavy_rain" | "dry_spell" | "high_wind" | "normal";
  advisoryMessage: string;
  sourceName: string;
  fetchedAt: string;
}

export interface CropHistoryRecord {
  id: string;
  ownerUid: string;
  farmerCropId: string;
  cropName: string;
  variety: string;
  state: string;
  district: string;
  areaAcres: number;
  plantingDate: string;
  harvestedDate: string;
  totalActivitiesCount: number;
  completedActivitiesCount: number;
  notes: string;
  createdAt: string;
}

export interface DatasetCategory {
  id: string;
  slug: string;
  name: string;
  description: string;
  targetModule: string;
}

export interface DatasetItem {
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
  downloadUrl?: string;
  processingStatus:
    | "uploaded"
    | "queued"
    | "processing"
    | "parsed_ready_for_ml"
    | "verified"
    | "failed"
    | "replaced";
  rowCount: number;
  duplicateRowsSkipped?: number;
  contentHash?: string;
  source?: string;
  sourceUrl?: string;
  region?: string;
  isActive?: boolean;
  schemaColumns: string[];
  previewRows: Array<Record<string, unknown>>;
  archiveEntries?: string[];
  version: number;
  uploadedBy: string;
  uploadedByUid?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DatasetProcessingJob {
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

export type SchemeOperationalStatus =
  | "active"
  | "closed"
  | "upcoming"
  | "suspended"
  | "unverified";

export type SchemeWorkflowStatus =
  | "imported"
  | "needs_verification"
  | "verified"
  | "published"
  | "update_required"
  | "closed";

export interface FarmerScheme {
  id: string;
  title: string;
  alternativeName?: string;
  shortDesc?: string;
  detailedDesc?: string;
  ministryOrState: string;
  department?: string;
  level?: "Central" | "State" | "District";
  stateApplicability?: string;
  districtApplicability?: string[];
  category: string;
  targetBeneficiaries?: string;
  eligibleFarmerTypes?: string[];
  landholdingConditions?: string;
  tenantConditions?: string;
  cropConditions?: string;
  incomeRequirements?: string;
  bplAplRequirements?: string;
  socialCategoryConditions?: string;
  womenEligibility?: string;
  subsidyType?: string;
  subsidyPercentage?: string;
  benefitAmount?: string;
  maxBenefitLimit?: string;
  benefitSummary: string;
  eligibility: string;
  applicationProcedure?: string;
  documentsRequired: string[];
  officialUrl: string;
  officialInfoUrl?: string;
  officialSourceName?: string;
  helpline?: string;
  documentStoragePath: string;
  documentFileName?: string;
  documentDownloadUrl?: string;
  openingDate?: string;
  deadline: string;
  lastVerifiedDate?: string;
  verificationStatus?: "verified" | "district_unverified";
  workflowStatus?: SchemeWorkflowStatus;
  schemeStatus?: SchemeOperationalStatus;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SchemeEligibilityRule {
  id: string;
  schemeId: string;
  schemeTitle: string;
  applicableStates: string[];
  applicableDistricts: string[];
  minLandAcres: number;
  maxLandAcres: number;
  eligibleCrops: string[];
  farmerCategories: string[];
  maxAnnualIncomeInr: number;
  requiresIrrigation: "any" | "yes" | "no";
  ownershipTypes?: LandOwnershipType[];
  rationCardCategories?: RationCardCategory[];
  requiresLivestock?: boolean;
  womenOnly?: boolean;
  socialCategories?: string[];
  notes: string;
  updatedAt: string;
}

export type SchemeEligibilityStatus =
  | "eligible"
  | "likely_eligible"
  | "more_info_required"
  | "not_eligible"
  | "verification_required";

export interface FarmerSchemeMatch {
  id: string;
  ownerUid: string;
  schemeId: string;
  schemeTitle: string;
  status: SchemeEligibilityStatus;
  reasons: string[];
  evaluatedAt: string;
}

export interface SchemeImportBatchRecord {
  id: string;
  fileName: string;
  totalRows: number;
  importedCount: number;
  duplicateCount: number;
  rejectedCount: number;
  importedByEmail: string;
  notes: string;
  createdAt: string;
}

export type NotificationCategory =
  | "general_announcement"
  | "government_schemes"
  | "weather_alerts"
  | "crop_disease_alerts"
  | "pest_weed_alerts"
  | "marketplace_updates"
  | "new_farming_resources"
  | "crop_calendar_updates"
  | "irrigation_alerts"
  | "important_admin_messages"
  | "community_updates"
  // Legacy aliases retained for backwards compatibility
  | "weather"
  | "scheme"
  | "crop_advisory"
  | "market"
  | "system";

export type NotificationPriority = "normal" | "high" | "critical";

export interface NotificationItem {
  id: string;
  targetUid: string;
  targetState: string;
  targetDistrict: string;
  targetCrop?: string;
  targetFarmerCategory?: string;
  title: string;
  message: string;
  category: NotificationCategory;
  priority?: NotificationPriority;
  actionPath: string;
  relatedContentType?: string;
  relatedContentId?: string;
  createdByEmail?: string;
  readByUids: string[];
  createdAt: string;
  isRead?: boolean;
  isDeleted?: boolean;
  readAt?: string | null;
}

export interface UserNotificationState {
  id: string;
  ownerUid: string;
  notificationId: string;
  isRead: boolean;
  readAt: string | null;
  isDeleted: boolean;
  deletedAt: string | null;
  updatedAt: string;
}

export interface NotificationPreference {
  ownerUid: string;
  nonEssentialEnabled: boolean;
  marketplaceUpdatesEnabled: boolean;
  disabledCategories: NotificationCategory[];
  updatedAt: string;
}

export interface PushSubscriptionRecord {
  id: string;
  ownerUid: string;
  endpoint: string;
  permissionStatus: "default" | "granted" | "denied";
  enabled: boolean;
  deviceLabel?: string;
  updatedAt: string;
}

export interface CropInfo {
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

export interface DiseaseInfo {
  id: string;
  diseaseName: string;
  affectedCrop: string;
  pathogenType: "Fungal" | "Bacterial" | "Viral" | "Nutrient" | "Pest";
  symptoms: string;
  organicRemedy: string;
  chemicalRemedy: string;
  preventionSteps: string;
  severity: "Low" | "Moderate" | "High";
  datasetSource?: "PlantVillage" | "IP102" | "ICAR / KVK Verified";
  datasetLicenseNote?: string;
  updatedAt: string;
}

export interface MarketplaceListing {
  id: string;
  sellerUid?: string;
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
  status: "active" | "sold" | "archived" | "flagged";
  createdAt: string;
  updatedAt?: string;
}

export type SellerVerificationStatus =
  | "verified_authorized"
  | "retailer_listed"
  | "unverified";

export type PriceStatus = "verified_price" | "check_retailer" | "unavailable";

export type AvailabilityStatus =
  | "in_stock"
  | "low_stock"
  | "out_of_stock"
  | "check_retailer";

export interface MarketplaceCategoryMeta {
  id: string;
  slug: string;
  name: string;
  description: string;
  imageUrl: string;
  displayOrder: number;
  isActive: boolean;
}

export interface MarketplaceSeller {
  id: string;
  sellerName: string;
  businessName: string;
  officialWebsite: string;
  verificationStatus: SellerVerificationStatus;
  verificationEvidence: string;
  contactEmail?: string;
  contactPhone?: string;
  catalogSummary: string;
  isActive: boolean;
  lastVerifiedAt: string;
}

export interface ProductRetailerOffer {
  retailerName: string;
  sellerId: string;
  currentPriceInr: number | null;
  originalPriceInr: number | null;
  discountPct: number | null;
  priceStatus: PriceStatus;
  availabilityStatus: AvailabilityStatus;
  deliveryInfo: string;
  purchaseUrl: string;
  sourceNote: string;
  lastCheckedAt: string;
}

export interface MarketplaceProduct {
  id: string;
  slug: string;
  name: string;
  brand: string;
  categorySlug: string;
  categoryName: string;
  shortDescription: string;
  description: string;
  images: string[];
  specifications: Record<string, string>;
  sellerId: string;
  sellerName: string;
  sellerVerificationStatus: SellerVerificationStatus;
  sellerVerificationEvidence?: string;
  purchaseUrl: string;
  currentPriceInr: number | null;
  originalPriceInr: number | null;
  discountPct: number | null;
  priceStatus: PriceStatus;
  availabilityStatus: AvailabilityStatus;
  deliveryInfo: string;
  rating: number | null;
  reviewCount: number | null;
  ratingSource: string | null;
  targetCrops: string[];
  targetStates: string[];
  soilTypes: string[];
  farmingRequirements: string[];
  seasonality: string[];
  isBestSeller: boolean;
  isTrending: boolean;
  isTodayDeal: boolean;
  safetyWarning?: string;
  legalRestrictionNote?: string;
  retailerOffers: ProductRetailerOffer[];
  dataSourceLabel: string;
  lastCheckedAt: string;
  lastLinkStatus?: number | null;
  status: "active" | "unavailable" | "archived";
  createdAt: string;
  updatedAt: string;
}

export interface MarketplaceReview {
  id: string;
  productId: string;
  authorUid: string;
  authorName: string;
  rating: number;
  title: string;
  body: string;
  verifiedNote: string;
  createdAt: string;
}

export interface MarketplaceCartItem {
  productId: string;
  quantity: number;
  selectedRetailer: string;
  purchaseUrl: string;
  addedAt: string;
}

export interface AdminActivityLog {
  id: string;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt: string;
}

export interface FarmPlot {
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

export interface FarmExpense {
  id: string;
  ownerUid?: string;
  date: string;
  cropName: string;
  type: "expense" | "income";
  category: string;
  amountInr: number;
  notes: string;
}

export type CommunityImageCategory =
  | "Healthy Crop"
  | "Disease Symptom"
  | "Pest Sighting"
  | "Soil/Water"
  | "Harvest & Yield";

export interface CommunityPost {
  id: string;
  authorUid?: string;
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
  likedByUids?: string[];
  reportCount?: number;
  moderationStatus?: "active" | "flagged" | "removed";
  replies: Array<{ id: string; author: string; text: string; createdAt: string }>;
  createdAt: string;
  updatedAt?: string;
}

export interface ExpertQuestion {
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

export interface MandiPriceEntry {
  id: string;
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
  updatedByEmail: string;
  createdAt: string;
  updatedAt: string;
}

export interface CropDiagnosisReview {
  id: string;
  farmerUid: string;
  farmerName: string;
  farmerLocation: string;
  state?: string;
  district?: string;
  cropName: string;
  growthStage?: string;
  symptoms: string;
  imageDataUrl: string;
  imageUrls?: string[];
  identifiedCrop: string;
  diagnosisTitle: string;
  pathogenCategory: string;
  severityLevel: string;
  confidenceScore: number | null;
  uncertaintyExplanation?: string;
  imageQualityAdequate?: boolean;
  retakePhotoGuidance?: string;
  alternativeExplanations?: Array<{
    title: string;
    category: string;
    reason: string;
  }>;
  modelVersion?: string;
  isPublicShared?: boolean;
  followUpStatus?: "monitoring" | "treated" | "resolved" | "escalated_to_expert";
  organicTreatment: string[];
  chemicalTreatment: string[];
  preventionChecklist: string[];
  whenToCallExpert: string;
  reviewStatus: "pending_review" | "approved" | "overridden";
  agronomistOverrideTitle: string;
  agronomistNotes: string;
  reviewedByEmail: string;
  createdAt: string;
  updatedAt: string;
}

export interface AiAssistantSuggestedLink {
  label: string;
  path: string;
  reason?: string;
}

export interface AiAttachmentMeta {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: "image" | "document";
  previewDataUrl?: string;
}

export interface AiAssistantMessageRecord {
  id: string;
  conversationId: string;
  ownerUid: string;
  role: "user" | "assistant";
  content: string;
  language?: PreferredLanguage;
  modelVersion?: string;
  provider?: string;
  toolsUsed?: string[];
  citations?: string[];
  suggestedLinks?: AiAssistantSuggestedLink[];
  attachments?: AiAttachmentMeta[];
  latencyMs?: number;
  tokenCount?: number;
  editedAt?: string;
  feedback?: "helpful" | "needs_improvement" | null;
  createdAt: string;
}

export interface AiConversationRecord {
  id: string;
  ownerUid: string;
  title: string;
  language: PreferredLanguage;
  lastMessagePreview: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AiFeedbackRecord {
  id: string;
  ownerUid: string;
  conversationId: string;
  messageId: string;
  rating: "helpful" | "needs_improvement";
  module: "ai_assistant" | "crop_doctor";
  language: PreferredLanguage;
  toolsUsed: string[];
  createdAt: string;
}

export interface AiRuntimeConfig {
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

export interface TelemetryHistoryPoint {
  timeLabel: string;
  soilMoisturePct: number;
  nitrogenMgKg: number;
  phosphorusMgKg: number;
  potassiumMgKg: number;
}

export interface FieldTelemetryZone {
  id: string;
  zoneName: string;
  cropName: string;
  locationLabel: string;
  soilMoisturePct: number;
  nitrogenMgKg: number;
  phosphorusMgKg: number;
  potassiumMgKg: number;
  soilPh: number;
  temperatureC: number;
  valveOpen: boolean;
  pumpActive: boolean;
  flowRateLpm: number;
  automationMode: "auto" | "manual";
  moistureThresholdPct: number;
  history: TelemetryHistoryPoint[];
  updatedByEmail: string;
  updatedAt: string;
}

export interface UserSessionRecord {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  userRole: UserRole;
  state: string;
  district: string;
  portal: "farmer" | "admin";
  sessionReference: string;
  deviceSummary: string;
  loginAt: string;
  logoutAt: string;
  lastActivityAt: string;
  sessionDurationSeconds: number | null;
  sessionStatus: "active" | "confirmed_logout" | "expired" | "revoked" | "unconfirmed";
  logoutReason: string;
  createdAt: string;
}

export type AuthActivityEventType =
  | "login_success"
  | "logout_confirmed"
  | "login_failed"
  | "session_expired"
  | "session_revoked"
  | "password_reset"
  | "registration_created"
  | "profile_updated"
  | "account_disabled";

export interface AuthActivityLogRecord {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  userRole: UserRole;
  state: string;
  district: string;
  eventType: AuthActivityEventType;
  eventTimestamp: string;
  eventSource: "firebase_auth" | "session_guard" | "admin_action";
  success: boolean;
  safeMetadata: string;
  createdAt: string;
}

export interface SavedSchemeRecord {
  id: string;
  ownerUid: string;
  schemeId: string;
  schemeTitle: string;
  ministryOrState: string;
  officialUrl: string;
  createdAt: string;
}

export type SchemeApplicationStatus =
  | "draft"
  | "preparing"
  | "submitted_externally"
  | "approved"
  | "rejected";

export interface SchemeApplicationRecord {
  id: string;
  ownerUid: string;
  schemeId: string;
  schemeTitle: string;
  officialUrl: string;
  referenceNumber: string;
  submissionDate: string;
  reminderDate: string;
  status: SchemeApplicationStatus;
  checklistCompleted: string[];
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface CommunityReportRecord {
  id: string;
  postId: string;
  postTitle: string;
  postAuthorUid: string;
  reporterUid: string;
  reporterName: string;
  reason: string;
  details: string;
  status: "open" | "reviewed" | "dismissed" | "action_taken";
  reviewedByEmail: string;
  createdAt: string;
  updatedAt: string;
}

export interface MachineryListing {
  id: string;
  ownerUid: string;
  ownerName: string;
  equipmentName: string;
  category: "Tractor" | "Harvester" | "Drone Sprayer" | "Power Tiller" | "Seed Drill" | "Pump Set";
  state: string;
  district: string;
  ratePerHourInr: number;
  ratePerDayInr: number;
  contactPhone: string;
  availabilityStatus: "available" | "booked" | "maintenance";
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface MachineryBooking {
  id: string;
  farmerUid: string;
  farmerName: string;
  listingId: string;
  equipmentName: string;
  bookingDate: string;
  durationDays: number;
  totalEstimatedInr: number;
  district: string;
  notes: string;
  status: "requested" | "confirmed" | "completed" | "cancelled";
  createdAt: string;
  updatedAt: string;
}

export interface LivestockRecord {
  id: string;
  ownerUid: string;
  tagNumber: string;
  animalName: string;
  species: "Cow" | "Buffalo" | "Goat" | "Sheep" | "Poultry Flock";
  breed: string;
  ageMonths: number;
  dailyMilkLitres: number;
  feedPerDayKg: number;
  healthStatus: "Healthy" | "Under Observation" | "Vaccination Due";
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface LivestockHealthRecord {
  id: string;
  ownerUid: string;
  livestockId: string;
  animalLabel: string;
  recordType: "Vaccination" | "Deworming" | "Vet Checkup" | "Milk Yield Log";
  date: string;
  nextDueDate: string;
  milkLitresLogged: number;
  expenseInr: number;
  notes: string;
  createdAt: string;
}

export interface InsuranceRecord {
  id: string;
  ownerUid: string;
  schemeName: string;
  cropName: string;
  season: "Kharif" | "Rabi" | "Annual / Horticultural";
  state: string;
  district: string;
  areaAcres: number;
  sumInsuredInr: number;
  estimatedFarmerPremiumInr: number;
  policyNumber: string;
  claimStatus: "not_applied" | "preparing_docs" | "policy_active" | "claim_submitted" | "settled";
  checklistCompleted: string[];
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface PostHarvestRecord {
  id: string;
  ownerUid: string;
  cropName: string;
  quantityQuintals: number;
  moisturePct: number;
  storageMethod: "Hermetic Bags" | "Cold Storage" | "Warehouse / Godown" | "Ventilated Silo" | "Direct Mandi Sale";
  gradeQuality: "Grade A" | "Grade B" | "FAQ";
  packagingType: string;
  spoilageRiskPct: number;
  storageLocation: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface OfflineSyncQueueItem {
  id: string;
  idempotencyKey: string;
  module: string;
  actionType: string;
  payload: Record<string, unknown>;
  status: "pending" | "synced" | "failed";
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
}


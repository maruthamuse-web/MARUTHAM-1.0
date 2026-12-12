import type {
  CropActivityRecord,
  CropHistoryRecord,
  ExpertQuestion,
  FarmerCropRecord,
  FarmerReminderRecord,
  FarmExpense,
  FarmPlot,
  LivestockHealthRecord,
  LivestockRecord,
  NotificationItem,
  PostHarvestRecord,
} from "../types/marutham";

export const DEMO_FARMER_PROFILE = {
  fullName: "Cauvery Valley Demo Farm",
  state: "Karnataka",
  district: "Mandya",
  taluk: "Maddur",
  village: "Sample Demonstration Plot",
  agroClimaticZone: "Southern Dry Zone (Zone-6)",
  farmSizeAcres: 4.5,
  soilType: "Clay Loam",
  irrigationAvailability: "Canal + Drip Irrigation",
  farmingType: "Integrated Crop & Dairy",
  farmerCategory: "Small & Marginal Farmer",
  landOwnershipType: "Owner" as const,
  mainCrops: ["Paddy (Rice)", "Ragi (Finger Millet)", "Sugarcane"],
};

const TODAY_ISO = new Date().toISOString().slice(0, 10);

function offsetIso(days: number): string {
  const dt = new Date(`${TODAY_ISO}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export const DEMO_FARMER_CROPS: FarmerCropRecord[] = [
  {
    id: "demo-crop-paddy-1",
    ownerUid: "public-demo",
    farmId: "demo-farm-1",
    cropName: "Paddy (Rice)",
    variety: "MTU-1010",
    areaAcres: 2.5,
    plantingDate: offsetIso(-48),
    growthStage: "Vegetative",
    expectedHarvestDate: offsetIso(72),
    status: "active",
    soilType: "Clay Loam",
    irrigationType: "Canal + Alternate Wetting",
    notes: "Sample demonstration plot tracking active tillering stage and top-dressing schedule.",
    createdAt: `${offsetIso(-48)}T06:00:00.000Z`,
    updatedAt: `${TODAY_ISO}T06:00:00.000Z`,
  },
  {
    id: "demo-crop-ragi-2",
    ownerUid: "public-demo",
    farmId: "demo-farm-1",
    cropName: "Ragi (Finger Millet)",
    variety: "GPU-28",
    areaAcres: 2.0,
    plantingDate: offsetIso(-65),
    growthStage: "Flowering",
    expectedHarvestDate: offsetIso(45),
    status: "active",
    soilType: "Red Sandy Loam",
    irrigationType: "Drip Irrigation",
    notes: "Rainfed-supplemented demonstration block with high blast resistance.",
    createdAt: `${offsetIso(-65)}T06:00:00.000Z`,
    updatedAt: `${TODAY_ISO}T06:00:00.000Z`,
  },
];

export const DEMO_CROP_HISTORY: CropHistoryRecord[] = [
  {
    id: "demo-hist-1",
    ownerUid: "public-demo",
    farmerCropId: "demo-crop-old-1",
    cropName: "Paddy (Rice)",
    variety: "Jaya",
    state: "Karnataka",
    district: "Mandya",
    areaAcres: 2.5,
    plantingDate: offsetIso(-210),
    harvestedDate: offsetIso(-85),
    totalActivitiesCount: 14,
    completedActivitiesCount: 13,
    notes: "Sample archived Kharif cycle · 26.5 quintals/acre clean dry yield recorded.",
    createdAt: `${offsetIso(-85)}T10:00:00.000Z`,
  },
];

export const DEMO_FARM_PLOTS: FarmPlot[] = [
  {
    id: "demo-plot-1",
    ownerUid: "public-demo",
    plotName: "East Canal Block (Sample)",
    cropName: "Paddy (MTU-1010)",
    areaAcres: 2.5,
    sowingDate: offsetIso(-48),
    soilType: "Clay Loam",
    irrigationType: "Canal + AWD",
    stage: "Vegetative",
    notes: "Demonstrating field-level plot tracking.",
  },
  {
    id: "demo-plot-2",
    ownerUid: "public-demo",
    plotName: "Upland Drip Block (Sample)",
    cropName: "Ragi (GPU-28)",
    areaAcres: 2.0,
    sowingDate: offsetIso(-65),
    soilType: "Red Sandy Loam",
    irrigationType: "Drip Irrigation",
    stage: "Flowering",
    notes: "Demonstrating upland millet scheduling.",
  },
];

export const DEMO_CROP_ACTIVITIES: CropActivityRecord[] = [
  {
    id: "demo-act-1",
    ownerUid: "public-demo",
    farmerCropId: "demo-crop-paddy-1",
    cropName: "Paddy (Rice)",
    state: "Karnataka",
    district: "Mandya",
    activityName: "2nd Nitrogen Top-Dressing & Leaf Color Check",
    category: "fertilization",
    growthStage: "Vegetative",
    scheduledDate: TODAY_ISO,
    scheduledEndDate: offsetIso(1),
    explanation: "Active tillering stage benefits from split urea application only when LCC reading is below 4.",
    instructions: "Drain standing water to 2 cm depth before applying 22 kg Urea/acre.",
    priority: "High",
    status: "pending",
    reminderEnabled: true,
    weatherSensitive: true,
    weatherRiskType: "rain",
    completedAt: "",
    createdAt: `${offsetIso(-48)}T06:00:00.000Z`,
    updatedAt: `${TODAY_ISO}T06:00:00.000Z`,
  },
  {
    id: "demo-act-2",
    ownerUid: "public-demo",
    farmerCropId: "demo-crop-ragi-2",
    cropName: "Ragi (Finger Millet)",
    state: "Karnataka",
    district: "Mandya",
    activityName: "Earhead Bug & Blast Field Scouting",
    category: "pest_monitoring",
    growthStage: "Flowering",
    scheduledDate: offsetIso(2),
    scheduledEndDate: offsetIso(3),
    explanation: "Inspect panicles early morning for neck blast lesions or earhead caterpillar feeding.",
    instructions: "Walk diagonally across 10 spots; if >5% incidence, consult Crop Doctor or KVK.",
    priority: "Medium",
    status: "pending",
    reminderEnabled: true,
    weatherSensitive: true,
    weatherRiskType: "wind",
    completedAt: "",
    createdAt: `${offsetIso(-65)}T06:00:00.000Z`,
    updatedAt: `${TODAY_ISO}T06:00:00.000Z`,
  },
];

export const DEMO_FARMER_REMINDERS: FarmerReminderRecord[] = [
  {
    id: "demo-rem-1",
    ownerUid: "public-demo",
    farmerCropId: "demo-crop-paddy-1",
    activityId: "demo-act-1",
    cropName: "Paddy (Rice)",
    reminderType: "fertilizer",
    title: "Paddy Top-Dressing Window Open",
    message: "Apply split nitrogen dose after checking 7-day Open-Meteo rain probability.",
    dueDate: TODAY_ISO,
    priority: "High",
    status: "pending",
    snoozedUntil: "",
    createdAt: `${offsetIso(-2)}T06:00:00.000Z`,
    updatedAt: `${TODAY_ISO}T06:00:00.000Z`,
  },
  {
    id: "demo-rem-2",
    ownerUid: "public-demo",
    farmerCropId: "demo-crop-ragi-2",
    activityId: "demo-act-2",
    cropName: "Ragi (Finger Millet)",
    reminderType: "pest_monitoring",
    title: "Ragi Flowering Field Inspection",
    message: "Check 10 random earheads in Upland Drip Block for moisture stress or fungal spots.",
    dueDate: offsetIso(2),
    priority: "Medium",
    status: "pending",
    snoozedUntil: "",
    createdAt: `${offsetIso(-1)}T06:00:00.000Z`,
    updatedAt: `${TODAY_ISO}T06:00:00.000Z`,
  },
];

export const DEMO_EXPENSES: FarmExpense[] = [
  {
    id: "demo-exp-1",
    ownerUid: "public-demo",
    date: offsetIso(-48),
    cropName: "Paddy (MTU-1010)",
    type: "expense",
    category: "Certified Seeds & Nursery",
    amountInr: 4200,
    notes: "Sample demonstration entry · 50 kg certified paddy seed + nursery preparation.",
  },
  {
    id: "demo-exp-2",
    ownerUid: "public-demo",
    date: offsetIso(-30),
    cropName: "Paddy (MTU-1010)",
    type: "expense",
    category: "Fertilizer & Bio-Inputs",
    amountInr: 6850,
    notes: "Sample demonstration entry · Basal DAP, MOP & vermicompost application.",
  },
  {
    id: "demo-exp-3",
    ownerUid: "public-demo",
    date: offsetIso(-18),
    cropName: "Ragi (GPU-28)",
    type: "expense",
    category: "Intercultivation & Drip Maintenance",
    amountInr: 3100,
    notes: "Sample demonstration entry · Line weeding & drip lateral flush.",
  },
  {
    id: "demo-exp-4",
    ownerUid: "public-demo",
    date: offsetIso(-7),
    cropName: "Dairy Herd (Sample Lot)",
    type: "income",
    category: "Milk Cooperative Payout",
    amountInr: 18400,
    notes: "Sample demonstration entry · Fortnightly dairy society settlement.",
  },
  {
    id: "demo-exp-5",
    ownerUid: "public-demo",
    date: offsetIso(-4),
    cropName: "Paddy (Previous Cycle Lot)",
    type: "income",
    category: "APMC Mandi Harvest Sale",
    amountInr: 48600,
    notes: "Sample demonstration entry · 20 quintals Grade-A paddy sold at Mandya APMC.",
  },
];

export const DEMO_LIVESTOCK: LivestockRecord[] = [
  {
    id: "demo-anim-1",
    ownerUid: "public-demo",
    tagNumber: "DEMO-KA-101",
    animalName: "Gauri (Hallikar Cross)",
    species: "Cow",
    breed: "Hallikar / HF Cross",
    ageMonths: 46,
    dailyMilkLitres: 12.5,
    feedPerDayKg: 24,
    healthStatus: "Healthy",
    notes: "Sample demonstration dairy record · FMD & HS vaccination up to date.",
    createdAt: `${offsetIso(-90)}T07:00:00.000Z`,
    updatedAt: `${TODAY_ISO}T07:00:00.000Z`,
  },
  {
    id: "demo-anim-2",
    ownerUid: "public-demo",
    tagNumber: "DEMO-KA-102",
    animalName: "Kaveri (Murrah)",
    species: "Buffalo",
    breed: "Murrah",
    ageMonths: 52,
    dailyMilkLitres: 9.0,
    feedPerDayKg: 22,
    healthStatus: "Vaccination Due",
    notes: "Sample demonstration buffalo record · Booster scheduled next week.",
    createdAt: `${offsetIso(-80)}T07:00:00.000Z`,
    updatedAt: `${TODAY_ISO}T07:00:00.000Z`,
  },
];

export const DEMO_LIVESTOCK_LOGS: LivestockHealthRecord[] = [
  {
    id: "demo-lvlog-1",
    ownerUid: "public-demo",
    livestockId: "demo-anim-1",
    animalLabel: "Gauri (DEMO-KA-101)",
    recordType: "Vaccination",
    date: offsetIso(-25),
    nextDueDate: offsetIso(155),
    milkLitresLogged: 0,
    expenseInr: 250,
    notes: "Sample FMD booster & mineral mixture ration check.",
    createdAt: `${offsetIso(-25)}T08:00:00.000Z`,
  },
  {
    id: "demo-lvlog-2",
    ownerUid: "public-demo",
    livestockId: "demo-anim-2",
    animalLabel: "Kaveri (DEMO-KA-102)",
    recordType: "Milk Yield Log",
    date: offsetIso(-2),
    nextDueDate: "",
    milkLitresLogged: 9.0,
    expenseInr: 0,
    notes: "Sample morning + evening milk yield recording (6.8% SNF/fat).",
    createdAt: `${offsetIso(-2)}T08:00:00.000Z`,
  },
];

export const DEMO_POST_HARVEST_RECORDS: PostHarvestRecord[] = [
  {
    id: "demo-ph-1",
    ownerUid: "public-demo",
    cropName: "Paddy (MTU-1010)",
    quantityQuintals: 32,
    moisturePct: 13.0,
    storageMethod: "Hermetic Bags",
    gradeQuality: "Grade A",
    packagingType: "50 kg Triple-Layer PICS Bags",
    spoilageRiskPct: 6,
    storageLocation: "Sample On-Farm Ventilated Store, Mandya",
    notes: "Sample stored lot kept below 14% safe moisture threshold.",
    createdAt: `${offsetIso(-10)}T09:00:00.000Z`,
    updatedAt: `${TODAY_ISO}T09:00:00.000Z`,
  },
  {
    id: "demo-ph-2",
    ownerUid: "public-demo",
    cropName: "Tur / Red Gram",
    quantityQuintals: 12,
    moisturePct: 11.5,
    storageMethod: "Warehouse / Godown",
    gradeQuality: "FAQ",
    packagingType: "50 kg Jute Gunny Bags",
    spoilageRiskPct: 10,
    storageLocation: "Mandya FPO Accredited Warehouse (Sample)",
    notes: "Sample lot ready for APMC auction or e-NWR receipt.",
    createdAt: `${offsetIso(-5)}T09:00:00.000Z`,
    updatedAt: `${TODAY_ISO}T09:00:00.000Z`,
  },
];

export const DEMO_NOTIFICATIONS: NotificationItem[] = [
  {
    id: "demo-notif-1",
    targetUid: "all",
    targetState: "Karnataka",
    targetDistrict: "Mandya",
    targetCrop: "Paddy (Rice)",
    title: "Sample Weather & Spraying Advisory — Southern Dry Zone",
    message:
      "Demonstrates targeted regional alerts: light evening showers forecast in 48h. Schedule foliar sprays for dry morning windows.",
    category: "weather_alerts",
    priority: "high",
    actionPath: "/weather",
    readByUids: [],
    createdAt: `${TODAY_ISO}T05:30:00.000Z`,
  },
  {
    id: "demo-notif-2",
    targetUid: "all",
    targetState: "All",
    targetDistrict: "All",
    title: "Sample Scheme Eligibility Update — PM-KISAN & Micro-Irrigation Subsidy",
    message:
      "Demonstrates verified scheme matching alerts routed directly to eligible smallholder profiles.",
    category: "government_schemes",
    priority: "normal",
    actionPath: "/schemes",
    readByUids: [],
    createdAt: `${offsetIso(-1)}T10:15:00.000Z`,
  },
  {
    id: "demo-notif-3",
    targetUid: "all",
    targetState: "Karnataka",
    targetDistrict: "All",
    targetCrop: "Ragi",
    title: "Sample Crop Calendar Milestone — Ragi Flowering Inspection",
    message:
      "Demonstrates automated crop-stage reminders linked to your Smart Crop Calendar.",
    category: "crop_calendar_updates",
    priority: "normal",
    actionPath: "/crop-calendar",
    readByUids: [],
    createdAt: `${offsetIso(-2)}T07:00:00.000Z`,
  },
];

export const DEMO_SKY_WATCH_FIELD = {
  id: "demo-public-field-1",
  fieldName: "Cauvery Canal Sample Plot (Demo Boundary)",
  cropName: "Paddy (MTU-1010)",
  sowingDate: offsetIso(-48),
  soilType: "Clay Loam",
  areaAcres: 2.5,
  centroidLat: 12.5218,
  centroidLon: 76.8951,
  coordinates: [
    [12.5230, 76.8939],
    [12.5230, 76.8963],
    [12.5206, 76.8963],
    [12.5206, 76.8939],
  ] as Array<[number, number]>,
  createdAt: `${offsetIso(-48)}T08:00:00.000Z`,
  isDemo: true,
};

export const DEMO_EXPERT_QUESTIONS_FALLBACK: ExpertQuestion[] = [
  {
    id: "demo-expq-1",
    farmerName: "Demonstration Farmer (Mandya)",
    crop: "Paddy (MTU-1010)",
    district: "Mandya",
    question: "Lower leaves show yellowing tips 45 days after transplanting. Should we add extra Urea?",
    expertName: "KVK Agronomy Desk (Sample Q&A)",
    status: "Answered",
    answer:
      "Use a Leaf Color Chart (LCC) before adding Urea. If soil moisture is adequate and LCC < 4, apply 20 kg Urea/acre split dose along with Zinc Sulphate foliar spray if interveinal chlorosis is seen.",
    createdAt: `${offsetIso(-3)}T09:00:00.000Z`,
  },
];

export const DEMO_SOIL_ADVISORY_SAMPLE = {
  crop: "Paddy (Rice)",
  soilType: "Clay Loam",
  nitrogen: "198",
  phosphorus: "14",
  potassium: "210",
  ph: "6.6",
  organicCarbon: "0.48",
  ecDsM: "0.42",
  zincPpm: "0.55",
  testDate: offsetIso(-14),
  labName: "District Soil Testing Lab (Sample Card)",
  advisory: {
    overallStatus: "Sample Soil Health Analysis — Moderately Deficient in Available N, P & Organic Carbon",
    phAdvice:
      "Soil pH 6.6 sits within the ideal neutral range (6.0 – 7.5) for nutrient uptake in Paddy. No lime or gypsum reclamation is needed.",
    nutrientGaps: [
      "Available Nitrogen (198 kg/ha) is below the 280 kg/ha medium benchmark.",
      "Available Phosphorus (14 kg/ha) and Organic Carbon (0.48%) require basal replenishment and compost addition.",
      "Zinc (0.55 ppm) is borderline; monitor young paddy leaves for Khaira bronzing.",
    ],
    organicAmendments: [
      "Incorporate 4–5 tonnes/acre well-decomposed FYM or vermicompost before puddling.",
      "Raise Sesbania (Dhaincha) green manure or Azolla biofertilizer to boost organic carbon above 0.60%.",
    ],
    fertilizerPlanPerAcre: [
      "Basal: DAP 35 kg + MOP 20 kg + Zinc Sulphate 10 kg per acre at transplanting.",
      "Active Tillering (Day 21): Urea 22 kg per acre after draining excess standing water.",
      "Panicle Initiation (Day 45): Urea 20 kg + MOP 10 kg per acre.",
    ],
  },
};

export const DEMO_CROP_DOCTOR_SAMPLE = {
  identifiedCrop: "Paddy (Rice) — MTU-1010",
  diagnosisTitle: "Sample Preview: Paddy Leaf Blast (Magnaporthe oryzae)",
  pathogenCategory: "Fungal",
  severityLevel: "Moderate",
  confidenceScore: 88,
  expertVerificationRequired: false,
  uncertaintyExplanation:
    "Sample diagnostic demonstration based on classic spindle-shaped grey-centered lesions with brown margins under high morning dew humidity in Mandya.",
  imageQualityAdequate: true,
  retakePhotoGuidance: "",
  weatherInteractionNote:
    "High relative humidity (84% RH) and mild night dew favor fungal spore germination; avoid late-evening nitrogen top-dressing and prioritize morning spray windows.",
  possibleCauses: [
    "High night humidity (>80% RH) paired with heavy morning dew on dense paddy foliage",
    "Excessive or late-split nitrogen top-dressing increasing succulent leaf tissue susceptibility",
  ],
  alternativeExplanations: [
    {
      title: "Brown Spot (Bipolaris oryzae)",
      category: "Fungal",
      reason: "Produces circular to oval dark brown spots without prominent grey-white spindle centers.",
    },
  ],
  symptomsObserved: [
    "Spindle-shaped necrotic lesions with ash-grey centers and dark reddish-brown margins",
    "Lesions coalescing on lower and middle tillering leaves",
  ],
  organicTreatment: [
    "Foliar spray of Pseudomonas fluorescens @ 10 g/litre water during clear morning hours.",
    "Maintain 2–3 cm shallow water level and temporarily pause high-dose Urea until new leaves emerge clean.",
  ],
  chemicalTreatment: [
    "Tricyclazole 75% WP @ 0.6 g/litre (or Azoxystrobin + Difenoconazole as per state label dose) only if lesions spread above 5% leaf area.",
    "Observe 14–21 day Pre-Harvest Interval (PHI) and wear full protective gear while spraying.",
  ],
  preventionChecklist: [
    "Keep bunds weed-free to improve canopy airflow and reduce prolonged leaf wetness.",
    "Use Leaf Color Chart (LCC) before nitrogen top-dressing to prevent excess vegetative lushness.",
    "Treat seeds with Trichoderma viride or carbendazim prior to next nursery sowing.",
  ],
  whenToCallExpert:
    "Contact your local KVK agronomist immediately if neck/panicle node blackening appears during booting or heading.",
  referenceSources: [
    "ICAR-NRRI Rice Blast Management Guidelines (Sample)",
    "Karnataka SAU / KVK Mandya Advisory",
  ],
};

export const DEMO_CROP_DOCTOR_WEATHER = {
  temperatureC: 27.4,
  humidityPct: 84,
  windKmh: 7.5,
  forecast7DayRainMm: 14,
  spraySuitability: "Moderate — Early morning window suitable before evening showers",
};


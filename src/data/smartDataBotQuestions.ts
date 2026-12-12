export type SmartBotInputType = "text" | "number" | "single_choice" | "multi_choice";

export interface SmartBotQuestion {
  id: string;
  categoryKey: string;
  categoryLabel: string;
  stepOrder: number;
  question: string;
  helperText: string;
  inputType: SmartBotInputType;
  placeholder?: string;
  unit?: string;
  options?: string[];
  minNumber?: number;
  maxNumber?: number;
  profileField?:
    | "fullName"
    | "state"
    | "district"
    | "farmSizeAcres"
    | "soilType"
    | "irrigationAvailability"
    | "mainCrops"
    | "preferredLanguage"
    | "landOwnershipType";
}

export const FORBIDDEN_SENSITIVE_TERMS = [
  "password",
  "passwd",
  "otp",
  "pin",
  "cvv",
  "secret",
  "api_key",
  "apikey",
  "token",
  "passkey",
  "totp",
  "aadhaar_pin",
  "atm_pin",
];

export function containsSensitiveKeyOrValue(key: string, value: unknown): boolean {
  const lowerKey = key.toLowerCase();
  if (FORBIDDEN_SENSITIVE_TERMS.some((term) => lowerKey.includes(term))) {
    return true;
  }
  const strVal = typeof value === "string" ? value.toLowerCase() : "";
  if (/(sk-[a-z0-9]{16,}|aiza[0-9a-z_-]{20,}|eyj[a-z0-9_-]{15,})/i.test(strVal)) {
    return true;
  }
  return false;
}

export const SMART_DATA_BOT_CATEGORIES: Array<{ key: string; label: string; description: string }> = [
  { key: "basic_farmer_details", label: "1. Basic Farmer Details", description: "State, district, village, and farming experience" },
  { key: "farm_size_ownership", label: "2. Farm Size & Ownership", description: "Total acres and owned/leased status" },
  { key: "land_soil_type", label: "3. Land & Soil Type", description: "Dominant soil texture and drainage" },
  { key: "irrigation_sources", label: "4. Irrigation Sources", description: "Borewell, canal, rainfed, or drip availability" },
  { key: "current_crops", label: "5. Current Crops", description: "Crops actively standing in the field" },
  { key: "planned_crops", label: "6. Planned Next-Season Crops", description: "Crops planned for Kharif/Rabi/Zaid" },
  { key: "fertilizer_manure_usage", label: "7. Fertilizer & Manure Usage", description: "Organic compost, NPK, or bio-fertilizers" },
  { key: "pest_disease_issues", label: "8. Pest & Disease History", description: "Recurring pests, blights, or crop stress" },
  { key: "livestock_dairy", label: "9. Livestock & Dairy", description: "Cows, buffaloes, goats, or poultry" },
  { key: "machinery_equipment", label: "10. Machinery & Equipment", description: "Owned or rented tractors, sprayers, implements" },
  { key: "harvest_storage", label: "11. Harvest & Storage", description: "On-farm storage or warehouse access" },
  { key: "mandi_selling_preferences", label: "12. Mandi & Selling Channels", description: "APMC mandi, FPO, or direct buyers" },
  { key: "weather_alerts_preference", label: "13. Weather Alerts Preference", description: "Rain, spray-window, and heat warnings" },
  { key: "govt_schemes_interests", label: "14. Government Schemes Interest", description: "Subsidies, KCC credit, crop insurance, PM-KISAN" },
  { key: "preferred_language", label: "15. Preferred Language", description: "Language for MARUTHAM AI & voice advice" },
  { key: "farm_budget_needs", label: "16. Farm Input Budget Range", description: "Non-sensitive seasonal budget planning bracket" },
  { key: "agronomy_goals", label: "17. Farming Goals & Notes", description: "Yield targets, organic transition, or extra notes" },
];

export const SMART_DATA_BOT_QUESTIONS: SmartBotQuestion[] = [
  {
    id: "farming_location_village",
    categoryKey: "basic_farmer_details",
    categoryLabel: "Basic Farmer Details",
    stepOrder: 1,
    question: "Which district and state is your farm located in?",
    helperText: "This helps MARUTHAM match district weather forecasts, soil norms, and state subsidies.",
    inputType: "text",
    placeholder: "e.g., Mandya, Karnataka",
    profileField: "district",
  },
  {
    id: "farm_size_acres",
    categoryKey: "farm_size_ownership",
    categoryLabel: "Farm Size & Ownership",
    stepOrder: 2,
    question: "How many acres of farmland do you cultivate, and is the land owned or leased?",
    helperText: "Select an acreage bracket or type exact acres (used for fertilizer bags and small-farmer subsidy eligibility).",
    inputType: "single_choice",
    options: [
      "Under 2.5 acres (Marginal - Owned)",
      "2.5 to 5 acres (Small - Owned)",
      "5 to 10 acres (Medium - Owned)",
      "Above 10 acres (Large - Owned)",
      "Leased / Tenant Farmland",
    ],
    profileField: "landOwnershipType",
  },
  {
    id: "soil_type",
    categoryKey: "land_soil_type",
    categoryLabel: "Land & Soil Type",
    stepOrder: 3,
    question: "What is the main soil type on your farmland?",
    helperText: "Used to recommend suitable crops, root-zone irrigation intervals, and pH amendments.",
    inputType: "single_choice",
    options: [
      "Red Loamy Soil",
      "Black Cotton (Vertisol) Soil",
      "Alluvial / Clay Loam Soil",
      "Sandy / Light Soil",
      "Laterite / Hilly Soil",
      "Saline / Alkaline Soil",
    ],
    profileField: "soilType",
  },
  {
    id: "irrigation_sources",
    categoryKey: "irrigation_sources",
    categoryLabel: "Irrigation Sources",
    stepOrder: 4,
    question: "Which water and irrigation sources do you use on your farm?",
    helperText: "Select all that apply so MARUTHAM can tailor PMKSY drip subsidy & watering schedules.",
    inputType: "multi_choice",
    options: [
      "Borewell / Tubewell",
      "Canal / River Lift",
      "Drip Irrigation",
      "Sprinkler System",
      "Rainfed Only",
      "Farm Pond / Tank",
    ],
    profileField: "irrigationAvailability",
  },
  {
    id: "current_crops",
    categoryKey: "current_crops",
    categoryLabel: "Current Crops",
    stepOrder: 5,
    question: "Which crops are you currently growing in this season?",
    helperText: "Select multiple crops or type your own crop names.",
    inputType: "multi_choice",
    options: [
      "Paddy (Rice)",
      "Wheat",
      "Sugarcane",
      "Cotton",
      "Maize",
      "Ragi / Millets",
      "Tur / Pulses",
      "Groundnut",
      "Tomato / Vegetables",
      "Coconut / Areca",
    ],
    profileField: "mainCrops",
  },
  {
    id: "planned_crops",
    categoryKey: "planned_crops",
    categoryLabel: "Planned Next-Season Crops",
    stepOrder: 6,
    question: "What crops are you planning to sow in the upcoming season?",
    helperText: "Helps MARUTHAM prepare seed rate, crop rotation, and pre-sowing soil tips.",
    inputType: "multi_choice",
    options: [
      "Paddy",
      "Pulses (Moong / Urad / Tur)",
      "Groundnut / Oilseeds",
      "Maize",
      "Vegetables / Horticulture",
      "Green Manure (Sunhemp / Dhaincha)",
      "Still Deciding — Recommend for Me",
    ],
  },
  {
    id: "fertilizer_manure_usage",
    categoryKey: "fertilizer_manure_usage",
    categoryLabel: "Fertilizer & Manure Usage",
    stepOrder: 7,
    question: "How do you currently manage crop nutrition and fertilizers?",
    helperText: "Used to balance chemical NPK costs with farmyard manure or bio-fertilizers.",
    inputType: "single_choice",
    options: [
      "Balanced NPK + FYM / Compost",
      "100% Natural / Organic (Jeevamrutham, Panchagavya)",
      "Mostly Chemical Fertilizers (Urea, DAP, MOP)",
      "Soil Test Card Guided Fertigation",
    ],
  },
  {
    id: "pest_disease_issues",
    categoryKey: "pest_disease_issues",
    categoryLabel: "Pest & Disease History",
    stepOrder: 8,
    question: "Which pest or crop disease problems trouble your fields most often?",
    helperText: "Select any recurring challenges so AI Crop Doctor & Pest alerts watch for them.",
    inputType: "multi_choice",
    options: [
      "Leaf Spot / Blight / Blast",
      "Sucking Pests (Whitefly, Aphids, Thrips)",
      "Stem Borer / Fruit Borer",
      "Root Rot / Wilt",
      "Yellowing / Nutrient Deficiency",
      "No Major Issues Recently",
    ],
  },
  {
    id: "livestock_dairy",
    categoryKey: "livestock_dairy",
    categoryLabel: "Livestock & Dairy",
    stepOrder: 9,
    question: "Do you raise livestock or dairy animals on your farm?",
    helperText: "Helps surface dairy fodder advice, animal husbandry subsidies, and compost integration.",
    inputType: "single_choice",
    options: [
      "Cows / Buffaloes (Dairy)",
      "Goats / Sheep",
      "Poultry",
      "Mixed Livestock + Farming",
      "No Livestock Currently",
    ],
  },
  {
    id: "machinery_equipment",
    categoryKey: "machinery_equipment",
    categoryLabel: "Machinery & Equipment",
    stepOrder: 10,
    question: "Which farm machinery do you own or frequently hire?",
    helperText: "Used for SMAM farm mechanization subsidy discovery and Custom Hiring guidance.",
    inputType: "multi_choice",
    options: [
      "Tractor & Tiller",
      "Power Sprayer / Knapsack",
      "Rotavator / Cultivator",
      "Drip / Fertigation Pump",
      "Rely on Custom Hiring / Rental",
    ],
  },
  {
    id: "harvest_storage",
    categoryKey: "harvest_storage",
    categoryLabel: "Harvest & Storage",
    stepOrder: 11,
    question: "How do you store your harvested produce after threshing or picking?",
    helperText: "Helps reduce post-harvest moisture loss and find warehouse receipt schemes.",
    inputType: "single_choice",
    options: [
      "Sell Immediately at Harvest",
      "Store at Home / On-Farm Room",
      "FPO / Cooperative Godown",
      "Cold Storage / WDRA Warehouse",
    ],
  },
  {
    id: "mandi_selling_preferences",
    categoryKey: "mandi_selling_preferences",
    categoryLabel: "Mandi & Selling Channels",
    stepOrder: 12,
    question: "Where do you prefer selling your crops?",
    helperText: "MARUTHAM will highlight price benchmarks for your preferred selling channel.",
    inputType: "single_choice",
    options: [
      "Nearest APMC Regulated Mandi",
      "FPO / Farmer Collective",
      "eNAM Online Trading",
      "Local Trader / Direct Farm-Gate",
      "MSP Government Procurement Centre",
    ],
  },
  {
    id: "weather_alerts_preference",
    categoryKey: "weather_alerts_preference",
    categoryLabel: "Weather Alerts Preference",
    stepOrder: 13,
    question: "Which weather alerts matter most for your daily field operations?",
    helperText: "Choose what MARUTHAM Smart Weather should prioritize for you.",
    inputType: "multi_choice",
    options: [
      "Heavy Rain & Storm Warnings",
      "Safe Spraying Windows (Low Wind)",
      "Heatwave & Soil Moisture Alerts",
      "Harvest Dry-Spell Windows",
    ],
  },
  {
    id: "govt_schemes_interests",
    categoryKey: "govt_schemes_interests",
    categoryLabel: "Government Schemes Interest",
    stepOrder: 14,
    question: "Which government support programs are you most interested in?",
    helperText: "No Aadhaar numbers, bank PINs, or passwords are needed — only your general priorities.",
    inputType: "multi_choice",
    options: [
      "PM-KISAN & Direct Income Support",
      "PMKSY Drip / Micro-Irrigation Subsidy",
      "PMFBY Crop Insurance",
      "KCC Low-Interest Crop Loan",
      "Solar Pump (PM-KUSUM) Subsidy",
      "Organic / FPO Grants",
    ],
  },
  {
    id: "preferred_language",
    categoryKey: "preferred_language",
    categoryLabel: "Preferred Language",
    stepOrder: 15,
    question: "Which language would you like Marutham AI and recommendations to speak?",
    helperText: "Supports all Indian regional languages available across MARUTHAM.",
    inputType: "single_choice",
    options: [
      "English",
      "Tamil",
      "Kannada",
      "Hindi",
      "Telugu",
      "Malayalam",
      "Marathi",
      "Gujarati",
      "Bengali",
      "Punjabi",
      "Odia",
      "Assamese",
    ],
    profileField: "preferredLanguage",
  },
  {
    id: "farm_budget_needs",
    categoryKey: "farm_budget_needs",
    categoryLabel: "Farm Input Budget Range",
    stepOrder: 16,
    question: "What is your approximate input budget per season for seeds, fertilizer, and labor?",
    helperText: "Only a broad planning range is asked so advice matches practical low-cost vs intensive practices.",
    inputType: "single_choice",
    options: [
      "Under Rs. 15,000 / season (Low-Input / Natural)",
      "Rs. 15,000 - Rs. 40,000 / season",
      "Rs. 40,000 - Rs. 1,00,000 / season",
      "Above Rs. 1,00,000 / season (Commercial / Polyhouse)",
    ],
  },
  {
    id: "agronomy_goals",
    categoryKey: "agronomy_goals",
    categoryLabel: "Farming Goals & Notes",
    stepOrder: 17,
    question: "Any specific goal for your farm this year (e.g., boost yield, cut water use, go organic)?",
    helperText: "Share any extra crop goal in your own words. Never enter passwords, OTPs, or PINs.",
    inputType: "text",
    placeholder: "e.g., Reduce urea cost by 20% and shift 1 acre to drip tomato",
  },
];

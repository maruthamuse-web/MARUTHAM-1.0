export interface ServiceDefinition {
  id: string;
  title: string;
  shortDesc: string;
  path: string;
  group: "protection" | "planning" | "markets" | "community";
  iconName:
    | "stethoscope"
    | "cloud-sun"
    | "landmark"
    | "shopping-basket"
    | "calendar-days"
    | "layers"
    | "calculator"
    | "trending-up"
    | "droplets"
    | "tractor"
    | "bot"
    | "users"
    | "book-open"
    | "bug"
    | "user-check"
    | "wallet"
    | "wrench"
    | "heart-pulse"
    | "shield-check"
    | "warehouse"
    | "compass";
}

export const SERVICE_GROUPS: Array<{
  id: ServiceDefinition["group"];
  heading: string;
  subtitle: string;
}> = [
  {
    id: "protection",
    heading: "01. Crop Protection & Field AI",
    subtitle: "Instant leaf diagnosis, soil testing guidance, pest lookup, and voice/text AI advice.",
  },
  {
    id: "planning",
    heading: "02. Weather, Water & Crop Planning",
    subtitle: "Local weather forecasts, sowing calendars, irrigation timing, and fertilizer dosing.",
  },
  {
    id: "markets",
    heading: "03. Schemes, Mandi Prices & Marketplace",
    subtitle: "Government subsidies, live mandi rate comparison, direct produce trading, and profit logs.",
  },
  {
    id: "community",
    heading: "04. Farm Records, Knowledge & Experts",
    subtitle: "Manage your plots, browse crop guides, ask agricultural experts, and connect with peers.",
  },
];

export const SERVICES_CATALOG: ServiceDefinition[] = [
  {
    id: "ai-crop-doctor",
    title: "AI Crop Doctor",
    shortDesc: "Upload a leaf photo for instant disease diagnosis and organic or chemical remedies.",
    path: "/crop-doctor",
    group: "protection",
    iconName: "stethoscope",
  },
  {
    id: "marutham-ai-assistant",
    title: "Marutham AI Assistant",
    shortDesc: "Ask any farming question in simple words and get practical step-by-step guidance.",
    path: "/ai-assistant",
    group: "protection",
    iconName: "bot",
  },
  {
    id: "soil-health",
    title: "Soil Health Intelligence",
    shortDesc: "Analyze NPK, pH, and organic carbon values for tailored soil conditioning advice.",
    path: "/soil-health",
    group: "protection",
    iconName: "layers",
  },
  {
    id: "pest-weed-library",
    title: "Pest and Weed Library",
    shortDesc: "Identify common crop pests, weeds, and diseases with field control checklists.",
    path: "/pest-library",
    group: "protection",
    iconName: "bug",
  },
  {
    id: "smart-weather",
    title: "Smart Weather",
    shortDesc: "7-day farm weather forecast, spray-window suitability, and rain alerts.",
    path: "/weather",
    group: "planning",
    iconName: "cloud-sun",
  },
  {
    id: "crop-calendar",
    title: "Crop Calendar",
    shortDesc: "Track sowing-to-harvest milestones for Kharif, Rabi, and Summer crops.",
    path: "/crop-calendar",
    group: "planning",
    iconName: "calendar-days",
  },
  {
    id: "fertilizer-calculator",
    title: "Smart Fertilizer Calculator",
    shortDesc: "Calculate exact Urea, DAP, and Potash bag quantities for your plot acreage.",
    path: "/fertilizer-calculator",
    group: "planning",
    iconName: "calculator",
  },
  {
    id: "smart-irrigation",
    title: "Smart Irrigation",
    shortDesc: "Estimate daily crop water depth and drip schedules by soil type and growth stage.",
    path: "/smart-irrigation",
    group: "planning",
    iconName: "droplets",
  },
  {
    id: "scheme-discovery",
    title: "Scheme Discovery",
    shortDesc: "Find central and state subsidies, equipment grants, and farm credit schemes.",
    path: "/schemes",
    group: "markets",
    iconName: "landmark",
  },
  {
    id: "mandi-prices",
    title: "Mandi Price Intelligence",
    shortDesc: "Compare regional APMC mandi modal prices and check harvest selling trends.",
    path: "/mandi-prices",
    group: "markets",
    iconName: "trending-up",
  },
  {
    id: "agri-marketplace",
    title: "Agri Marketplace",
    shortDesc: "Browse or list seeds, organic inputs, tools, and fresh farm produce directly.",
    path: "/marketplace",
    group: "markets",
    iconName: "shopping-basket",
  },
  {
    id: "expense-profit",
    title: "Farm Expense and Profit Tracker",
    shortDesc: "Log input costs and harvest sales to see net profit per crop.",
    path: "/expense-tracker",
    group: "markets",
    iconName: "wallet",
  },
  {
    id: "my-farm",
    title: "My Farm Management",
    shortDesc: "Organize your farm plots, crop varieties, irrigation methods, and field notes.",
    path: "/my-farm",
    group: "community",
    iconName: "tractor",
  },
  {
    id: "satellite-farm-map",
    title: "Satellite Farm Map & NDVI",
    shortDesc: "Draw plot boundaries, calculate field acreage, and inspect Sentinel-2 vegetation status.",
    path: "/farm-map",
    group: "protection",
    iconName: "compass",
  },
  {
    id: "crop-library",
    title: "Crop Knowledge Library",
    shortDesc: "Read verified sowing, spacing, water, and harvest guides for major crops.",
    path: "/crop-library",
    group: "community",
    iconName: "book-open",
  },
  {
    id: "farmer-community",
    title: "Farmer Community",
    shortDesc: "Share field observations, local pest alerts, and practical tips with fellow farmers.",
    path: "/community",
    group: "community",
    iconName: "users",
  },
  {
    id: "expert-connect",
    title: "Agricultural Expert Connect",
    shortDesc: "Submit field questions to agronomy specialists and view verified answers.",
    path: "/expert-connect",
    group: "community",
    iconName: "user-check",
  },
  {
    id: "machinery-rental",
    title: "Machinery Rental Hub",
    shortDesc: "Find or list tractors, harvesters, and sprayer drones with instant booking requests.",
    path: "/machinery",
    group: "markets",
    iconName: "wrench",
  },
  {
    id: "post-harvest",
    title: "Post-Harvest Storage",
    shortDesc: "Log harvest moisture levels, assess spoilage risk, and plan safe warehouse storage.",
    path: "/post-harvest",
    group: "planning",
    iconName: "warehouse",
  },
  {
    id: "dairy-livestock",
    title: "Dairy & Livestock Care",
    shortDesc: "Manage herd inventory, daily milk yields, and veterinary vaccination schedules.",
    path: "/livestock",
    group: "community",
    iconName: "heart-pulse",
  },
];

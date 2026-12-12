import { ALL_STATE_CROP_MAPPINGS, DISTRICT_CROP_MAPPINGS } from "./cropCalendarCatalog.ts";
import { findDistrictGeo } from "./indiaLocations.ts";

export interface StateCropCalendarEntry {
  id: string;
  state: string;
  district: string | null;
  cropName: string;
  season: "Kharif" | "Rabi" | "Zaid" | "Perennial";
  bestSowingPeriod: string;
  landPreparation: string;
  seedSelection: string;
  sowingTransplanting: string;
  fertilizerStages: string;
  irrigationSchedule: string;
  weedManagement: string;
  pestDiseaseMonitoring: string;
  harvestingPeriod: string;
  postHarvestGuidance: string;
  monthlyActivities: Array<{ month: string; activities: string }>;
  growthStageReminders: string[];
  weatherAdjustments: string;
  officialSource: string;
  verifiedDate: string;
}

export interface StateCalendarDatasetResponse {
  state: string;
  district: string;
  agroClimaticZone: string;
  typicalAnnualRainfallMm: number;
  seasonsSummary: string;
  agroClimaticSummary: string;
  officialSource: string;
  availableSeasons: Array<"Kharif" | "Rabi" | "Zaid" | "Perennial">;
  entries: StateCropCalendarEntry[];
}

interface CropAgronomyProfile {
  seasons: Array<"Kharif" | "Rabi" | "Zaid" | "Perennial">;
  bestSowingPeriod: string;
  landPreparation: string;
  seedSelection: string;
  sowingTransplanting: string;
  fertilizerStages: string;
  irrigationSchedule: string;
  weedManagement: string;
  pestDiseaseMonitoring: string;
  harvestingPeriod: string;
  postHarvestGuidance: string;
  monthlyActivities: Array<{ month: string; activities: string }>;
  growthStageReminders: string[];
  weatherAdjustments: string;
}

const CROP_BASE_PROFILES: Record<string, CropAgronomyProfile> = {
  "Paddy (Rice)": {
    seasons: ["Kharif", "Rabi"],
    bestSowingPeriod: "June–July (Kharif / Sali / Kuruvai); Nov–Jan (Rabi / Boro / Navarai)",
    landPreparation:
      "Summer ploughing followed by 2–3 puddlings and laser/manual leveling; incorporate 4 t/acre well-rotted FYM or green manure dhaincha.",
    seedSelection:
      "Select region-specific certified seed (12–15 kg/acre); treat with Carbendazim or Pseudomonas fluorescens (10 g/kg) and brine-float test.",
    sowingTransplanting:
      "Transplant 21–25 day vigorous seedlings at 20 x 15 cm spacing (2 seedlings/hill) or adopt Direct Seeded Rice (DSR) in suitable loams.",
    fertilizerStages:
      "Apply 100% P & K + 25% N basal; split remaining Urea at active tillering (25 DAT) and panicle initiation (45 DAT) using Leaf Colour Chart.",
    irrigationSchedule:
      "Maintain 2–3 cm thin water film during establishment; practice Alternate Wetting & Drying (AWD) in vegetative phase; avoid drought at flowering; drain 10 days before harvest.",
    weedManagement:
      "Use cono-weeder at 15 & 30 DAT or apply pre-emergence Pretilachlor within 3 DAT followed by one hand weeding at 35 DAT.",
    pestDiseaseMonitoring:
      "Scout weekly for Rice Blast, Bacterial Leaf Blight, Stem Borer (install 5 pheromone traps/acre), and Brown Planthopper (avoid excess Urea & synthetic pyrethroids).",
    harvestingPeriod:
      "October–November (Kharif) or March–May (Rabi/Summer) when 80–85% spikelets turn golden yellow and grain moisture reaches 20–22%.",
    postHarvestGuidance:
      "Thresh promptly, sun-dry grains down to 12–13% moisture on clean tarpaulins, and store in hermetic/super bags away from damp walls.",
    monthlyActivities: [
      { month: "Month 1", activities: "Nursery raising, main-field puddling, basal nutrition & transplanting" },
      { month: "Month 2", activities: "Gap filling, cono-weeding, active tillering urea top-dress & AWD irrigation" },
      { month: "Month 3", activities: "Panicle initiation top-dress, blast/BPH surveillance & booting irrigation" },
      { month: "Month 4", activities: "Field drainage 10 days pre-harvest, sickle/combine harvest & 13% moisture drying" },
    ],
    growthStageReminders: [
      "Day 21: Transplant seedlings before over-aging to preserve tillering potential.",
      "Day 45: Panicle initiation Nitrogen split & Blast inspection.",
      "Day 95: Drain standing water for uniform ripening.",
    ],
    weatherAdjustments:
      "Hold Urea top-dressing and foliar sprays if 24-hour forecast exceeds 15 mm rain; open bund drains during cyclonic/heavy monsoon bursts.",
  },
  Wheat: {
    seasons: ["Rabi"],
    bestSowingPeriod: "1st to 3rd week of November (timely sowing prevents terminal heat loss)",
    landPreparation:
      "Zero-till or Happy Seeder sowing directly into paddy residue, OR 2 harrowings + planking for fine firm seedbed.",
    seedSelection:
      "Use rust-resistant certified varieties (40 kg/acre) such as HD-2967, HD-3086, PBW-824, or Lokwan; treat with Vitavax/Tebuconazole.",
    sowingTransplanting:
      "Drill at 20–22.5 cm row spacing and 4–5 cm depth using seed-cum-fertilizer drill.",
    fertilizerStages:
      "50% N + 100% P & K at sowing; remaining 50% N split at Crown Root Initiation (21 DAS) and first node/booting.",
    irrigationSchedule:
      "Critical irrigations at CRI (21 DAS — mandatory), Late Tillering (40 DAS), Booting (65 DAS), Flowering (85 DAS), and Milk stage (105 DAS). Skip if winter rain >20 mm occurs.",
    weedManagement:
      "Pre-emergence Pendimethalin or targeted post-emergence herbicide at 30–35 DAS for Phalaris minor & broad-leaf weeds.",
    pestDiseaseMonitoring:
      "Monitor leaf undersides for Yellow/Brown Rust during cool foggy mornings and Aphids at ear emergence.",
    harvestingPeriod:
      "Late March to April when straw turns golden brittle and grain moisture drops to 12–14%.",
    postHarvestGuidance:
      "Avoid burning straw; bale or mulch residue. Dry clean grain below 11% moisture and store in pest-proof bins/silos.",
    monthlyActivities: [
      { month: "Nov", activities: "Timely drill sowing, basal DAP/MOP & pre-emergence weed check" },
      { month: "Dec", activities: "CRI irrigation (21 DAS) + 1st Urea split + Phalaris minor weeding" },
      { month: "Jan–Feb", activities: "Yellow rust monitoring, booting & flowering irrigations" },
      { month: "Mar–Apr", activities: "Grain milk/dough check, dry-down, combine harvest & clean bagging" },
    ],
    growthStageReminders: [
      "Day 21: Crown Root Initiation (CRI) irrigation & Urea top-dressing.",
      "Day 65: Inspect leaves for Yellow Rust stripes.",
      "Day 115: Stop irrigation ahead of physiological maturity.",
    ],
    weatherAdjustments:
      "Delay CRI or booting irrigation if western disturbance brings >15 mm winter rainfall; mist-irrigate lightly if sudden March heatwave hits milky grain stage.",
  },
  "Ragi (Finger Millet)": {
    seasons: ["Kharif", "Rabi"],
    bestSowingPeriod: "June–August (Kharif rainfed); Jan–Feb (Irrigated Summer)",
    landPreparation:
      "Deep summer ploughing across slopes; break clods and mix 4 t/acre FYM or compost 15 days before sowing.",
    seedSelection:
      "Select blast-tolerant varieties (GPU-28, GPU-48, MR-6, ML-365) at 3–4 kg/acre; treat with Azospirillum + PSB.",
    sowingTransplanting:
      "Line-sow at 22.5 x 10 cm (or adopt Guli Ragi 30 x 30 cm transplanting with 20-day seedlings); maintain 8:2 Redgram intercrop in dry zones.",
    fertilizerStages:
      "50% N + 100% P & K basal; remaining 50% N at 30 days after sowing when soil has moisture.",
    irrigationSchedule:
      "Primarily rainfed; give 1–2 protective irrigations at tillering (25 DAS) and ear-head emergence (55 DAS) if dry spell >14 days.",
    weedManagement:
      "Cycle hoeing at 20 DAS and 35 DAS to conserve moisture and keep rows weed-free.",
    pestDiseaseMonitoring:
      "Watch for Neck & Finger Blast during continuous cloudy drizzle; control hairy caterpillar early.",
    harvestingPeriod:
      "October–December (Kharif) when ear-heads turn brownish and grains feel hard on pressing.",
    postHarvestGuidance:
      "Cut ear-heads first, cure in shade/sun for 2–3 days, thresh, dry to 10–11% moisture—ragi stores safely for 2+ years in dry bins.",
    monthlyActivities: [
      { month: "Month 1", activities: "FYM incorporation, bio-treated line sowing & thinning at 15 DAS" },
      { month: "Month 2", activities: "Inter-cultivation hoeing, 30-DAS Urea split & blast check" },
      { month: "Month 3", activities: "Flowering moisture check & ear-head pest patrol" },
      { month: "Month 4", activities: "Staggered ear-head harvest, sun curing & clean threshing" },
    ],
    growthStageReminders: [
      "Day 20: First inter-row hoeing & thinning.",
      "Day 55: Flowering protective irrigation if dry spell persists.",
    ],
    weatherAdjustments:
      "During prolonged cloudy/humid rains at heading, inspect ear necks for Blast and withhold nitrogen.",
  },
  Cotton: {
    seasons: ["Kharif"],
    bestSowingPeriod: "May (Irrigated North) – June/July (Monsoon Central & South India)",
    landPreparation:
      "Deep chisel ploughing once every 2–3 years; prepare ridges & furrows or Broad-Bed Furrows on black cotton soil.",
    seedSelection:
      "Certified BG-II or compact HDPS varieties suited to district soil; maintain 10–20% non-Bt refugia rows.",
    sowingTransplanting:
      "Dibbling at 90 x 60 cm (rainfed/deep Vertisol) or 60 x 15 cm (HDPS); gap-fill within 10 DAS.",
    fertilizerStages:
      "Basal FYM + P & K; split Nitrogen + Magnesium/Boron at 30, 60, and 90 DAS (square & boll development).",
    irrigationSchedule:
      "Avoid waterlogging at germination; critical irrigations at square formation, flowering, and boll development; stop at 1st boll burst.",
    weedManagement:
      "Inter-row bullock/mini-tiller hoeing at 20, 40, and 60 DAS + 1 hand weeding.",
    pestDiseaseMonitoring:
      "Install Pink Bollworm pheromone traps (5/acre) at 45 DAS; place yellow sticky traps for whiteflies & jassids; follow ETL before spraying.",
    harvestingPeriod:
      "October–January in 3–4 clean dry-weather pickings once bolls burst fully.",
    postHarvestGuidance:
      "Pick dry kapas after morning dew evaporates; keep clean first-picking separate from stained late-picking; store on dry pallets.",
    monthlyActivities: [
      { month: "Jun–Jul", activities: "Ridges & furrows, sowing with refugia & early gap filling" },
      { month: "Aug–Sep", activities: "Inter-cultivation, square-stage fertilizer & sticky/pheromone traps" },
      { month: "Oct–Nov", activities: "Boll development nutrition, pink bollworm monitoring & 1st picking" },
      { month: "Dec–Jan", activities: "Subsequent clean pickings & stalk uprooting/shredding to break pest cycle" },
    ],
    growthStageReminders: [
      "Day 45: Erect Pink Bollworm pheromone traps.",
      "Day 90: Foliar Magnesium/DAP spray if red-leaf stress appears.",
    ],
    weatherAdjustments:
      "Clear furrow drains immediately during intense monsoon cloudbursts—standing water causes severe boll drop and wilt.",
  },
  Sugarcane: {
    seasons: ["Kharif", "Rabi", "Perennial"],
    bestSowingPeriod: "Jan–Mar (Eksali/Suru), Jul–Aug (Adsali), Oct–Nov (Pre-seasonal)",
    landPreparation:
      "Deep ploughing (30 cm), 2 harrowings, form ridges & furrows at 90–120 cm (or paired-row 150 cm for drip).",
    seedSelection:
      "Disease-free 8–10 month seed cane (Co-86032, Co-0238, CoM-0265) or single-bud SSI seedlings treated in hot water / Carbendazim.",
    sowingTransplanting:
      "Plant 2-budded setts end-to-end in furrows or transplant 25-day SSI chip-bud seedlings at 5 x 2 ft.",
    fertilizerStages:
      "Basal P, K & 10% N; top-dress remaining N & Potash in 3 splits at 45, 90, and 120 DAP along with partial/final earthing-up.",
    irrigationSchedule:
      "Light irrigation immediately after planting; drip fertigation saves 40–50% water during summer formative phase; withhold 25 days before harvest.",
    weedManagement:
      "Trash mulching between rows suppresses weeds and conserves moisture; manual weeding at 30 & 60 DAP.",
    pestDiseaseMonitoring:
      "Inspect for Early Shoot Borer, Top Borer, Red Rot, and Whitefly; release Trichogramma chilonis bio-cards.",
    harvestingPeriod:
      "11–13 months after planting when Brix reading reaches 18–20°.",
    postHarvestGuidance:
      "Harvest at ground level for healthy ratoon sprouting; deliver cut cane to sugar mill within 24 hours to prevent sucrose inversion.",
    monthlyActivities: [
      { month: "Months 1–3", activities: "Sett/SSI planting, gap filling, trash mulching & shoot borer check" },
      { month: "Months 4–6", activities: "90/120-day splits, final earthing-up & summer drip scheduling" },
      { month: "Months 7–10", activities: "Detrashing lower dry leaves & propping tall canes before monsoon winds" },
      { month: "Months 11–12", activities: "Irrigation cut-off 25 days pre-harvest, Brix test & clean mill supply" },
    ],
    growthStageReminders: [
      "Day 45: Partial earthing-up & trash mulching.",
      "Month 8: Cane propping/tying against wind lodging.",
    ],
    weatherAdjustments:
      "Tie canes in pairs before cyclone/high-wind warnings; open sub-surface drains in heavy clay soils during peak monsoon.",
  },
  Soybean: {
    seasons: ["Kharif"],
    bestSowingPeriod: "Mid-June to 2nd week of July (immediately after 75–100 mm cumulative onset rain)",
    landPreparation:
      "Prepare Broad-Bed Furrows (BBF) or ridges-and-furrows to buffer both dry spells and intense monsoon downpours.",
    seedSelection:
      "Certified bold-free seed (25–30 kg/acre, e.g., JS-9560, JS-20-34, MAUS-612) treated with Thiram + Bradyrhizobium japonicum + PSB.",
    sowingTransplanting:
      "Sow at 45 x 5 cm spacing and shallow 3–4 cm depth (deep sowing ruins emergence).",
    fertilizerStages:
      "Apply 100% starter N, P, K & Sulphur (20 kg S/acre) at sowing; avoid excess Urea which inhibits root nodules.",
    irrigationSchedule:
      "Mainly monsoon-fed; give 1–2 lifesaving irrigations if dry spell hits during flowering or pod-filling (R3–R5).",
    weedManagement:
      "Pre-emergence Diclosulam or Imazethapyr at 15–20 DAS + 1 inter-row hoeing before canopy closure.",
    pestDiseaseMonitoring:
      "Scout for Girdle Beetle, Semilooper, Whitefly (Yellow Mosaic Virus), and Soybean Rust; set bird perches (10/acre).",
    harvestingPeriod:
      "Late September to October when 90% pods turn brown/straw-colored and seeds rattle inside.",
    postHarvestGuidance:
      "Harvest gently at morning moisture to prevent pod shattering; thresh at low drum RPM; store below 10–11% seed moisture.",
    monthlyActivities: [
      { month: "Jun–Jul", activities: "BBF bed making, Rhizobium seed inoculation & shallow sowing" },
      { month: "Aug", activities: "Weed control, bird perches & semilooper/girdle beetle surveillance" },
      { month: "Sep", activities: "Pod-filling drought check & rust monitoring" },
      { month: "Oct", activities: "Timely non-shatter harvesting, gentle threshing & safe bagging" },
    ],
    growthStageReminders: [
      "Day 20: Early weed management & yellow mosaic roguing.",
      "Day 55: Pod-fill protective moisture check.",
    ],
    weatherAdjustments:
      "BBF furrows drain excess rain safely; avoid harvesting right before heavy unseasonal showers—cover cut bundles cleanly.",
  },
  Groundnut: {
    seasons: ["Kharif", "Rabi", "Zaid"],
    bestSowingPeriod: "June–July (Kharif); Nov–Jan (Rabi/Summer)",
    landPreparation:
      "Plough to fine friable tilth on red/sandy loams; mix well-rotted FYM + Trichoderma enriched compost.",
    seedSelection:
      "Use fresh bold kernels (45–50 kg/acre, e.g., TMV-7, K-6, GJG-22) treated with Tebuconazole + Rhizobium.",
    sowingTransplanting:
      "Sow at 30 x 10 cm at 4–5 cm depth.",
    fertilizerStages:
      "Basal NPK at sowing + mandatory Gypsum (200 kg/acre) incorporated along root zone at flowering/pegging (35–40 DAS) for full pods.",
    irrigationSchedule:
      "Critical at flowering, pegging, and pod-filling; do NOT disturb pegs with deep hoeing after 40 DAS; dry-down 10 days before pulling.",
    weedManagement:
      "Hoeing at 20 & 35 DAS strictly before peg initiation.",
    pestDiseaseMonitoring:
      "Monitor Leaf Miner, Spodoptera (install pheromone traps), White Grub, and Tikka Leaf Spot.",
    harvestingPeriod:
      "Oct–Nov (Kharif) or Apr–May (Summer) when inner shell shows dark veins and 75% pods mature.",
    postHarvestGuidance:
      "Dry pods slowly in shade/sun down to <8–9% moisture to completely prevent Aspergillus (aflatoxin) contamination.",
    monthlyActivities: [
      { month: "Month 1", activities: "Fine seedbed, kernel treatment, sowing & early weeding" },
      { month: "Month 2", activities: "Gypsum application at 35 DAS pegging & Tikka leaf spot patrol" },
      { month: "Month 3", activities: "Pod development irrigation check & Spodoptera pheromone trapping" },
      { month: "Month 4", activities: "Pulling mature plants, pod stripping & <9% safe drying" },
    ],
    growthStageReminders: [
      "Day 35: Apply Gypsum 200 kg/ac for well-filled pods.",
      "Day 45: Stop deep inter-cultivation so pegs penetrate undisturbed.",
    ],
    weatherAdjustments:
      "Avoid harvesting during wet drizzle—wet drying pods quickly develop aflatoxin mold.",
  },
  "Maize (Corn)": {
    seasons: ["Kharif", "Rabi", "Zaid"],
    bestSowingPeriod: "June–July (Kharif); Oct–Nov (Rabi); Feb–Mar (Spring)",
    landPreparation:
      "Plough well and form ridges & furrows (60 cm spacing) to prevent waterlogging during early seedling stage.",
    seedSelection:
      "Single-cross hybrids suited to district duration (7–8 kg/acre); treat with Cyantraniliprole/Imidacloprid against Fall Armyworm.",
    sowingTransplanting:
      "Sow on ridge sides at 60 x 20 cm, 4–5 cm depth.",
    fertilizerStages:
      "100% P, K, Zinc + 33% N basal; split remaining Urea at Knee-High (25 DAS) and Tasseling (45 DAS).",
    irrigationSchedule:
      "Extremely sensitive to BOTH waterlogging and drought at Tasseling/Silking (45–65 DAS); open furrow drains during heavy rain.",
    weedManagement:
      "Pre-emergence Atrazine within 48 hrs of sowing + one earthing-up at 30 DAS.",
    pestDiseaseMonitoring:
      "Scout whorl leaves weekly from 10 DAS for Fall Armyworm window-pane scraping & wet frass; install 5 traps/acre.",
    harvestingPeriod:
      "95–115 days when cob husks dry straw-white and black layer forms at kernel base.",
    postHarvestGuidance:
      "De-husk cobs, dry on clean sheet to 12% moisture before shelling, and store in dry breathable or hermetic bags.",
    monthlyActivities: [
      { month: "Month 1", activities: "Ridge sowing, pre-emergence weed check & early Fall Armyworm whorl check" },
      { month: "Month 2", activities: "Knee-high Urea split, earthing-up & tasseling irrigation" },
      { month: "Month 3", activities: "Silking & grain-fill moisture protection + stem borer patrol" },
      { month: "Month 4", activities: "Black-layer maturity check, cob harvest & <12% moisture shelling" },
    ],
    growthStageReminders: [
      "Day 15: Inspect young whorls for Fall Armyworm.",
      "Day 45: Critical tasseling moisture check.",
    ],
    weatherAdjustments:
      "Drain standing water within 12 hours during heavy Kharif rains; maize seedlings die rapidly in flooded furrows.",
  },
  "Pulses (Tur / Black Gram / Green Gram)": {
    seasons: ["Kharif", "Rabi"],
    bestSowingPeriod: "June–July (Kharif Tur/Moong/Urad); Sep–Nov (Rabi/Rice-fallow pulses)",
    landPreparation:
      "1–2 ploughings (or zero-till relay sowing directly into standing rice paddy 2–3 days before rice harvest).",
    seedSelection:
      "Wilt-resistant Tur (BSMR-736, TS-3R) or YMV-resistant Urad/Moong; inoculate with Rhizobium + PSB + Trichoderma.",
    sowingTransplanting:
      "Tur at 90 x 20 cm (or intercrop); Short-duration Moong/Urad at 30 x 10 cm.",
    fertilizerStages:
      "Basal DAP (50 kg/ac) + Sulphur at sowing; spray 2% DAP or 19:19:19 at flowering & pod initiation.",
    irrigationSchedule:
      "Primarily rainfed; 1–2 protective irrigations at branching and pod-filling boost yields 30%.",
    weedManagement:
      "Pre-emergence Pendimethalin + 1 hand weeding at 25–30 DAS.",
    pestDiseaseMonitoring:
      "Monitor Pod Borer (Helicoverpa), Maruca webber, and Sterility Mosaic / Yellow Mosaic.",
    harvestingPeriod:
      "65–75 days (Moong/Urad) or 150–170 days (Tur) when 80% pods mature.",
    postHarvestGuidance:
      "Sun-dry pods, thresh cleanly, dry seed to 9–10%, and mix food-grade neem leaf/oil or use PICS bags against pulse bruchid beetle.",
    monthlyActivities: [
      { month: "Month 1", activities: "Rhizobium seed inoculation, line sowing & early weeding" },
      { month: "Month 2", activities: "2% DAP foliar spray at flowering & mosaic roguing" },
      { month: "Month 3", activities: "Pod borer pheromone traps & protective pod irrigation" },
      { month: "Harvest", activities: "Pod picking/harvest, drying <10% moisture & bruchid-safe storage" },
    ],
    growthStageReminders: [
      "Day 35: Flowering 2% foliar spray & pod-borer trap setup.",
    ],
    weatherAdjustments:
      "Avoid high humidity stagnation in Tur by maintaining wide rows; harvest Moong promptly before monsoon showers sprout pods.",
  },
  "Mustard / Rapeseed (Toria)": {
    seasons: ["Rabi"],
    bestSowingPeriod: "Mid-September to October (Toria) / Oct–Nov (Indian Mustard)",
    landPreparation:
      "Conserve post-monsoon moisture with light harrowing and planking; ensure fine firm tilth.",
    seedSelection:
      "Short-duration TS-36/38/M-27 (Assam/East) or Pusa Bold/RH-749 (North/West) at 2 kg/acre.",
    sowingTransplanting:
      "Sow shallow (2–3 cm) at 30 x 10 cm spacing; thin dense clumps at 15–20 DAS.",
    fertilizerStages:
      "Basal NPK + Sulphur (crucial for oil content) + Boron in deficient soils; top-dress remaining N at 30 DAS with 1st irrigation.",
    irrigationSchedule:
      "Mostly grown on residual moisture in Assam; in irrigated plains give 1–2 irrigations at rosette (30 DAS) and siliqua formation (60 DAS).",
    weedManagement:
      "One hand weeding + thinning at 20 DAS keeps canopy clean.",
    pestDiseaseMonitoring:
      "Watch cloudy winter days for Mustard Aphids (Lipaphis erysimi), Sawfly, and Alternaria Blight.",
    harvestingPeriod:
      "January–March when 75–80% siliquae (pods) turn yellow.",
    postHarvestGuidance:
      "Cut in morning to minimize pod shattering, stack 3–4 days to cure, thresh, and dry oilseed below 8% moisture.",
    monthlyActivities: [
      { month: "Oct–Nov", activities: "Fine moisture-saving sowing & 20-day thinning" },
      { month: "Dec", activities: "Rosette nutrition/irrigation & sawfly patrol" },
      { month: "Jan", activities: "Cloudy-weather aphid scouting & siliqua fill check" },
      { month: "Feb–Mar", activities: "Morning non-shatter harvest, threshing & <8% storage drying" },
    ],
    growthStageReminders: [
      "Day 20: Thinning plants to 10 cm apart boosts branching.",
      "Day 60: Check tops for aphid colonies during cloudy spells.",
    ],
    weatherAdjustments:
      "Cold cloudy spells favor aphids and white rust—inspect flower shoots twice weekly.",
  },
  Potato: {
    seasons: ["Rabi", "Kharif"],
    bestSowingPeriod: "October–November (Plains Rabi); March–April (Hills)",
    landPreparation:
      "Deep friable sandy-loam/alluvial tilth; mix 6–8 t/acre well-rotted compost + Neem cake.",
    seedSelection:
      "Certified virus-free seed tubers (Kufri Jyoti, Kufri Pukhraj, Kufri Bahar) with 2–3 healthy sprouts.",
    sowingTransplanting:
      "Plant tubers on ridges at 60 x 20 cm, 5–7 cm depth.",
    fertilizerStages:
      "50% N + 100% P & K basal; remaining N at earthing-up (25–30 DAP).",
    irrigationSchedule:
      "Light frequent furrow/drip irrigations keeping ridges moist—never flood over ridge tops; stop 10 days before haulm cutting.",
    weedManagement:
      "Pre-emergence Metribuzin + final earthing-up at 28 DAP.",
    pestDiseaseMonitoring:
      "Watch cool wet foggy weather strictly for Late Blight; control aphids/whiteflies to keep tubers virus-free.",
    harvestingPeriod:
      "January–March (90–105 days) 10–14 days after haulm (vine) cutting so skin sets firmly.",
    postHarvestGuidance:
      "Cure harvested tubers in shaded cool heap for 7–10 days, grade bruised tubers out, and store in cold storage or ventilated racks.",
    monthlyActivities: [
      { month: "Oct–Nov", activities: "Sprouted tuber planting on ridges & basal NPK" },
      { month: "Dec", activities: "28-day earthing-up, Urea top-dress & Late Blight watch" },
      { month: "Jan", activities: "Tuber bulking light irrigations & blight protection" },
      { month: "Feb–Mar", activities: "Haulm cutting, skin setting, digging & shade curing" },
    ],
    growthStageReminders: [
      "Day 28: Earthing-up tubers thoroughly prevents greening.",
      "Day 85: Cut vines 10 days before harvest for strong skin.",
    ],
    weatherAdjustments:
      "If fog + high humidity (>85%) + cool 12–18°C persists, spray preventive fungicide before Late Blight spreads.",
  },
  Onion: {
    seasons: ["Kharif", "Rabi"],
    bestSowingPeriod: "June–July (Kharif); Oct–Nov (Rabi — best storage quality)",
    landPreparation:
      "Prepare raised broad beds (1.2 m wide) with drainage channels for Kharif; flat beds/drip beds for Rabi.",
    seedSelection:
      "Bhima Super/Red (Kharif) or Bhima Shakti/N-53/Agrifound Light Red (Rabi); treat seed with Thiram.",
    sowingTransplanting:
      "Raise 45-day seedlings in solarized nursery; transplant at 15 x 10 cm shallow depth.",
    fertilizerStages:
      "Basal FYM + P, K, Sulphur + 33% N; split remaining N at 30 & 45 DAT; stop Nitrogen after 50 DAT.",
    irrigationSchedule:
      "Light drip/sprinkler every 4–6 days; stop irrigation 12–15 days prior to neck-fall harvest.",
    weedManagement:
      "Oxyfluorfen + 1 hand weeding at 30 DAT.",
    pestDiseaseMonitoring:
      "Inspect for Thrips (silvery leaf streaks) and Purple Blotch / Stemphylium blight.",
    harvestingPeriod:
      "95–120 DAT when 50–70% tops fall naturally (neck fall).",
    postHarvestGuidance:
      "Windrow cure bulbs in field with leaves covering bulbs for 3 days, trim tops leaving 2.5 cm neck, and cure in shaded airy chawl.",
    monthlyActivities: [
      { month: "Nursery", activities: "Raised solarized nursery sowing & damping-off care" },
      { month: "Month 1", activities: "45-day seedling transplanting & basal sulphur/NPK" },
      { month: "Month 2", activities: "Thrips sticky traps, 30/45-day splits & blight check" },
      { month: "Month 3–4", activities: "Stop water 12 days pre-harvest, neck-fall lifting & curing" },
    ],
    growthStageReminders: [
      "Day 45 (Field): Final Urea split—stop Nitrogen afterward to preserve bulb storage.",
    ],
    weatherAdjustments:
      "Unseasonal rain near maturity causes bulb splitting and neck rot—open drains and move cured bulbs under shed immediately.",
  },
};

function buildFallbackProfile(cropName: string): CropAgronomyProfile {
  return {
    seasons: ["Kharif", "Rabi"],
    bestSowingPeriod: "Onset of local monsoon (June–July) or post-monsoon Rabi (Oct–Nov)",
    landPreparation: "Deep summer ploughing, harrow to fine tilth, and mix 4 t/acre compost/FYM.",
    seedSelection: "Choose KVK/SAU certified high-yielding variety; treat seed with bio-fungicide/Rhizobium.",
    sowingTransplanting: "Adopt recommended line spacing for easy weeding, airflow, and inter-cultivation.",
    fertilizerStages: "Soil-test based basal P & K with 2–3 split Nitrogen doses matched to active growth.",
    irrigationSchedule: "Irrigate at moisture-critical branching, flowering, and fruit/grain fill; never waterlog.",
    weedManagement: "Keep plot weed-free during the critical first 30–40 days via hoeing/mulching.",
    pestDiseaseMonitoring: "Scout weekly using pheromone/sticky traps and neem-based IPM first.",
    harvestingPeriod: "Harvest at physiological maturity when 80% crop shows uniform ripening.",
    postHarvestGuidance: "Sun/shade dry to safe storage moisture (<10–12%), grade cleanly, and store dry.",
    monthlyActivities: [
      { month: "Month 1", activities: "Soil preparation, certified seed treatment & timely line sowing" },
      { month: "Month 2", activities: "Weeding, split top-dressing & pheromone/sticky trap setup" },
      { month: "Month 3", activities: "Flowering moisture check & pest/disease surveillance" },
      { month: "Harvest", activities: "Timely maturity harvest, safe drying & clean grading" },
    ],
    growthStageReminders: [
      "Day 25: First weeding & split nutrient check.",
      "Flowering: Critical moisture & pest inspection.",
    ],
    weatherAdjustments:
      "Postpone spraying and fertilizers ahead of heavy forecast rainfall (>15 mm); clear bund drains immediately during downpours.",
  };
}

function getProfileForCrop(cropName: string): CropAgronomyProfile {
  if (CROP_BASE_PROFILES[cropName]) return CROP_BASE_PROFILES[cropName];
  const lower = cropName.toLowerCase();
  const fuzzyKey = Object.keys(CROP_BASE_PROFILES).find(
    (k) =>
      lower.includes(k.toLowerCase().split(" ")[0]) ||
      k.toLowerCase().includes(lower.split(" ")[0])
  );
  if (fuzzyKey) return CROP_BASE_PROFILES[fuzzyKey];

  // Specific quick enrichment for Tea / Coffee / Arecanut / Turmeric / Banana / Jowar / Jute / Tomato
  if (lower.includes("tea")) {
    return {
      ...buildFallbackProfile(cropName),
      seasons: ["Perennial"],
      bestSowingPeriod: "Apr–Jun or Sep–Oct planting; Dec–Jan light/medium skiffing & pruning",
      landPreparation: "Establish well-drained acidic upland (pH 4.5–5.5) with contour drains & shade trees (Albizzia).",
      seedSelection: "Assam/Cambod clonal sleeves (TV1, TV23, S.3A/3) from TRA-approved nurseries.",
      sowingTransplanting: "Plant in 45 cm pits at staggered double-hedge 105 x 75 x 60 cm spacing.",
      fertilizerStages: "Split NPK + MOP + Zinc/Boron in 2–4 doses during active spring & autumn flush.",
      irrigationSchedule: "Protect young bushes and spring first-flush with sprinkler irrigation during Feb–Apr dry spells.",
      weedManagement: "Mulch inter-rows with Guatemala grass/prunings; manual sickling.",
      pestDiseaseMonitoring: "Monitor Tea Mosquito Bug (Helopeltis), Red Spider Mite, and Looper caterpillar weekly.",
      harvestingPeriod: "Continuous 7–9 day fine plucking cycle (two leaves and a bud) Mar–Nov.",
      postHarvestGuidance: "Transport plucked green leaf in airy baskets without crushing within 2–3 hrs to bought-leaf factory.",
      weatherAdjustments: "Drainage is non-negotiable in Upper Assam—clear main and lateral drains before peak monsoon.",
    };
  }
  if (lower.includes("coffee")) {
    return {
      ...buildFallbackProfile(cropName),
      seasons: ["Perennial"],
      bestSowingPeriod: "Jun–Sep field planting under two-tier silver oak/dadap forest shade",
      landPreparation: "Acidic hill forest loam (pH 5.5–6.5) with contour trenches.",
      seedSelection: "Selection-795, Chandragiri (Arabica) or CxR / S.274 (Robusta) rust-tolerant seedlings.",
      fertilizerStages: "Lime correction as per pH + pre-blossom (Mar), post-blossom (May), and post-monsoon (Sep) NPK.",
      irrigationSchedule: "Blossom shower sprinkler irrigation (25–35 mm) in Feb–Mar if natural showers delay, followed by backing shower 20 days later.",
      pestDiseaseMonitoring: "White Stem Borer scrubbing/swabbing in Arabica; Berry Borer traps; Leaf Rust Bordeaux spray pre/post-monsoon.",
      harvestingPeriod: "Nov–Feb selective ripe red cherry picking.",
      postHarvestGuidance: "Wash/pulp cleanly for parchment or dry whole cherry uniformly on raised tables to 10.5% moisture.",
    };
  }
  if (lower.includes("turmeric")) {
    return {
      ...buildFallbackProfile(cropName),
      seasons: ["Kharif"],
      bestSowingPeriod: "May–June",
      landPreparation: "Deep tilth raised beds (15 cm high, 1 m wide) with 10 t/acre FYM + Neem cake.",
      seedSelection: "Healthy mother/finger rhizomes (Erode Local, BSR-2, Prathibha) treated with Trichoderma.",
      irrigationSchedule: "Drip fertigation every 2–3 days; stop water 20 days before digging.",
      harvestingPeriod: "Jan–Mar (7–9 months) when leaves yellow and dry completely.",
      postHarvestGuidance: "Boil/steam-cook fresh rhizomes within 3 days, dry on clean yard for 10–12 days to 8–9% moisture, and polish cleanly.",
    };
  }
  if (lower.includes("banana")) {
    return {
      ...buildFallbackProfile(cropName),
      seasons: ["Perennial", "Kharif", "Rabi"],
      bestSowingPeriod: "Feb–Apr or Aug–Oct (Tissue Culture Grand Naine / Poovan / Ney Poovan)",
      sowingTransplanting: "Plant in 45 cm pits at 1.8 x 1.8 m spacing; desucker regularly leaving 1 follower at flowering.",
      irrigationSchedule: "High water requirement via daily/alternate-day drip fertigation; never allow standing water around pseudostem.",
      pestDiseaseMonitoring: "Watch Panama Wilt, Sigatoka leaf spot, Pseudostem Weevil, and Bunchy Top virus.",
      harvestingPeriod: "11–13 months from planting at 75–80% maturity (disappearance of fruit angles).",
      postHarvestGuidance: "Prop bunches before maturity, wrap against sunburn/thrips, de-hand cleanly into padded crates.",
    };
  }
  if (lower.includes("tomato")) {
    return {
      ...buildFallbackProfile(cropName),
      seasons: ["Kharif", "Rabi", "Zaid"],
      bestSowingPeriod: "Jun–Jul (Kharif), Oct–Nov (Rabi), Jan–Feb (Summer)",
      sowingTransplanting: "Raise 25-day seedlings under 40-mesh net; transplant onto mulched drip beds at 90 x 45 cm.",
      irrigationSchedule: "Light frequent drip irrigation; avoid irregular heavy watering which cracks ripening fruits.",
      pestDiseaseMonitoring: "Yellow sticky traps for whiteflies (TYLCV), pheromone traps for Fruit Borer & Tuta absoluta; monitor Early/Late Blight.",
      harvestingPeriod: "65–75 DAT at breaker/pink stage for distant mandis or red-ripe for local sale.",
    };
  }
  if (lower.includes("arecanut")) {
    return {
      ...buildFallbackProfile(cropName),
      seasons: ["Perennial"],
      bestSowingPeriod: "Jun–Sep (Monsoon planting in coastal & Malnad tracts)",
      seedSelection: "Mangala, Sumangala, or South Kanara local 12–18 month seedlings.",
      sowingTransplanting: "2.7 x 2.7 m pits with banana shade for initial 2–3 years.",
      irrigationSchedule: "Summer drip irrigation every 2 days (15–20 L/palm/day) Dec–May; ensure deep monsoon drainage.",
      pestDiseaseMonitoring: "Prophylactic 1% Bordeaux spray on bunches before monsoon against Koleroga (Mahali fruit rot).",
      harvestingPeriod: "Oct–Mar (mature red/orange nuts or tender Chali harvest).",
    };
  }
  if (lower.includes("jute")) {
    return {
      ...buildFallbackProfile(cropName),
      seasons: ["Zaid", "Kharif"],
      bestSowingPeriod: "March–May (Pre-monsoon riverine plains)",
      seedSelection: "JRO-524 (Navin) or JRO-204 (Tossa) at 2 kg/acre.",
      harvestingPeriod: "110–120 DAS at small-pod stage; bundle and ret in clean slow-moving water for 12–16 days.",
    };
  }
  if (lower.includes("jowar") || lower.includes("sorghum")) {
    return {
      ...buildFallbackProfile(cropName),
      seasons: ["Kharif", "Rabi"],
      bestSowingPeriod: "June–July (Kharif); Sep–Oct (Rabi Deccan Vertisols)",
      seedSelection: "CSH-16, CSV-20 (Kharif) or M35-1 Maldandi / Phule Vasudha (Rabi).",
      pestDiseaseMonitoring: "Treat seed with Imidacloprid against Shoot Fly; watch Stem Borer and Fall Armyworm.",
    };
  }

  return buildFallbackProfile(cropName);
}

// State-specific authentic overrides for top farming belts
const STATE_OVERRIDES: Record<
  string,
  Record<string, Partial<StateCropCalendarEntry>>
> = {
  Karnataka: {
    "Ragi (Finger Millet)": {
      bestSowingPeriod: "July–August (Mungaru Kharif in Southern Dry & Eastern Dry Zones); Feb (Summer irrigated)",
      seedSelection: "GPU-28, GPU-48, ML-365, MR-6 certified from Raita Samparka Kendra (RSK)",
      officialSource: "UAS Bengaluru GKVK & Raitamitra",
    },
    "Paddy (Rice)": {
      bestSowingPeriod: "July–August (Kharif post KRS/Tungabhadra canal release); Jan–Feb (Summer)",
      seedSelection: "BPT-5204 (Sona Masoori), Jaya, MO-4 (Coastal red rice), BR-2655",
      officialSource: "UAS Bengaluru / Mandya V.C. Farm & Raitamitra",
    },
  },
  "Tamil Nadu": {
    "Paddy (Rice)": {
      bestSowingPeriod: "Kuruvai (Jun–Jul), Samba (Aug–Sep), Thaladi (Sep–Oct), Navarai (Dec–Jan)",
      seedSelection: "ADT-43, CO-51 (Kuruvai); BPT-5204, CR-1009 Sub-1 (Samba) via Uzhavan / Depot",
      irrigationSchedule: "Cauvery canal turn + tank/borewell AWD irrigation; protect Samba panicles during NE Monsoon rains (Oct–Dec).",
      officialSource: "TNAU Coimbatore & TRRI Aduthurai",
    },
    Turmeric: {
      bestSowingPeriod: "May–June (Vaikasi–Ani pattam in Erode, Salem, Coimbatore)",
      seedSelection: "Erode Local, BSR-2, PTS-10 treated mother/finger rhizomes",
      officialSource: "TNAU Western Zone & Erode Turmeric Growers Advisory",
    },
  },
  Maharashtra: {
    Soybean: {
      bestSowingPeriod: "June 15 – July 10 across Vidarbha, Marathwada & Western Maharashtra (after 75–100 mm rain)",
      seedSelection: "MAUS-71, MAUS-158, JS-335, Phule Kimaya; BBF furrow sowing mandatory in heavy Vertisols",
      officialSource: "MPKV Rahuri, VNMKV Parbhani & MahaAgri",
    },
    Cotton: {
      bestSowingPeriod: "June 10 – July 5 (Monsoon Cotton + Tur 6:1 or 8:2 intercrop in Vidarbha/Marathwada)",
      officialSource: "ICAR-CICR Nagpur & PDKV Akola",
    },
    Onion: {
      bestSowingPeriod: "Kharif (Jun–Jul), Late Kharif / Rangda (Sep–Oct), Rabi (Nov–Dec — Nashik / Ahmednagar)",
      seedSelection: "Bhima Super, Bhima Kiran, Bhima Shakti, N-2-4-1",
      officialSource: "ICAR-DOGR Pune & KVK Nashik",
    },
  },
  Punjab: {
    Wheat: {
      bestSowingPeriod: "November 1–25 across Central & Sub-Montane Punjab (Happy Seeder / Super Seeder)",
      seedSelection: "PBW-826, PBW-824, HD-3086, WH-1270 per PAU Ludhiana",
      officialSource: "PAU Ludhiana Package of Practices",
    },
    "Paddy (Rice)": {
      bestSowingPeriod: "Nursery May 15–25; Transplanting mid-June per Punjab Preservation of Subsoil Water Act",
      seedSelection: "PR-126, PR-121, PR-131 (short-duration water saving) or Pusa Basmati 1121 / 1509",
      officialSource: "PAU Ludhiana & Punjab Dept. of Agriculture",
    },
  },
  Assam: {
    "Paddy (Rice)": {
      bestSowingPeriod: "Sali Kharif (Jun–Aug), Ahu (Mar–Apr), Boro Winter/Spring (Dec–Jan)",
      seedSelection: "Ranjit, Ranjit Sub-1, Bahadur, Swarna Sub-1 (flood-prone), Joha aromatic lines",
      officialSource: "AAU Jorhat & Assam Dept. of Agriculture",
    },
    "Mustard / Rapeseed (Toria)": {
      bestSowingPeriod: "Mid-October to mid-November immediately after Sali paddy harvest on residual moisture",
      seedSelection: "TS-36, TS-38, TS-46, M-27",
      officialSource: "AAU Jorhat (RARS Shillongani)",
    },
  },
};

export function getStateCalendarDataset(params: {
  state: string;
  district?: string;
  seasonFilter?: string;
}): StateCalendarDatasetResponse {
  const cleanState = params.state.trim();
  const stateMap =
    ALL_STATE_CROP_MAPPINGS.find(
      (m) => m.state.toLowerCase() === cleanState.toLowerCase()
    ) || ALL_STATE_CROP_MAPPINGS[0];

  const geo = findDistrictGeo(stateMap.state, params.district);
  const districtMapping = DISTRICT_CROP_MAPPINGS.find(
    (d) =>
      d.state.toLowerCase() === stateMap.state.toLowerCase() &&
      d.district.toLowerCase() === geo.name.toLowerCase()
  );

  // Merge state crops + district suitable crops, removing district exclusions cleanly
  const cropNamesSet = new Set<string>(stateMap.crops);
  if (districtMapping) {
    districtMapping.suitableCrops.forEach((c) => cropNamesSet.add(c));
  }

  const candidateCrops = Array.from(cropNamesSet).filter((cropName) => {
    if (!districtMapping) return true;
    return !districtMapping.excludedOrLimitedCrops.some(
      (ex) => ex.toLowerCase() === cropName.toLowerCase()
    );
  });

  const entries: StateCropCalendarEntry[] = [];
  const stateOverrideMap = STATE_OVERRIDES[stateMap.state] || {};

  for (const cropName of candidateCrops) {
    const base = getProfileForCrop(cropName);
    const override = stateOverrideMap[cropName] || {};
    const seasons = base.seasons;

    for (const season of seasons) {
      if (
        params.seasonFilter &&
        params.seasonFilter !== "All" &&
        season.toLowerCase() !== params.seasonFilter.toLowerCase()
      ) {
        continue;
      }

      entries.push({
        id: `${stateMap.state.toLowerCase().replace(/[^a-z0-9]+/g, "-")}_${cropName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")}_${season.toLowerCase()}`,
        state: stateMap.state,
        district: districtMapping ? districtMapping.district : geo.name,
        cropName,
        season,
        bestSowingPeriod: override.bestSowingPeriod || base.bestSowingPeriod,
        landPreparation: override.landPreparation || base.landPreparation,
        seedSelection: override.seedSelection || base.seedSelection,
        sowingTransplanting: override.sowingTransplanting || base.sowingTransplanting,
        fertilizerStages: override.fertilizerStages || base.fertilizerStages,
        irrigationSchedule:
          override.irrigationSchedule ||
          (districtMapping?.soilAndIrrigationNotes
            ? `${base.irrigationSchedule} District note (${geo.name}): ${districtMapping.soilAndIrrigationNotes}`
            : base.irrigationSchedule),
        weedManagement: override.weedManagement || base.weedManagement,
        pestDiseaseMonitoring: override.pestDiseaseMonitoring || base.pestDiseaseMonitoring,
        harvestingPeriod: override.harvestingPeriod || base.harvestingPeriod,
        postHarvestGuidance: override.postHarvestGuidance || base.postHarvestGuidance,
        monthlyActivities: base.monthlyActivities,
        growthStageReminders: base.growthStageReminders,
        weatherAdjustments:
          districtMapping?.sowingWindowNotes
            ? `${base.weatherAdjustments} District window (${geo.name}): ${districtMapping.sowingWindowNotes}`
            : base.weatherAdjustments,
        officialSource: override.officialSource || stateMap.officialSource,
        verifiedDate: stateMap.lastVerifiedDate,
      });
    }
  }

  const availableSeasons = Array.from(
    new Set(entries.map((e) => e.season))
  ) as Array<"Kharif" | "Rabi" | "Zaid" | "Perennial">;

  return {
    state: stateMap.state,
    district: geo.name,
    agroClimaticZone: geo.agroClimaticZone,
    typicalAnnualRainfallMm: geo.typicalAnnualRainfallMm,
    seasonsSummary: stateMap.seasonsSummary,
    agroClimaticSummary: stateMap.agroClimaticSummary,
    officialSource: stateMap.officialSource,
    availableSeasons,
    entries,
  };
}

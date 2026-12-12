import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  BarChart3,
  CheckCircle2,
  Clock,
  ExternalLink,
  Info,
  Loader2,
  MapPin,
  Mic,
  MicOff,
  RefreshCw,
  Scale,
  Store,
  TrendingUp,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { LanguageSelector } from "../../components/LanguageSelector";
import { PageHeader } from "../../components/PageHeader";
import { useAuth } from "../../context/AuthContext";
import { useDemoSimulator } from "../../context/DemoSimulatorContext";
import { useLanguage } from "../../context/LanguageContext";
import { REGIONAL_MANDI_RATES } from "../../data/curatedAgriCatalog";
import {
  getDistrictsForState,
  INDIAN_STATES,
} from "../../data/indiaLocations";
import { useOnlineStatus } from "../../hooks/useOnlineStatus";
import { subscribeMandiPrices } from "../../services/adminRealtimeService";
import { apiFetch } from "../../services/apiClient";
import {
  evaluateMandiOptions,
  parseVoiceMandiQuery,
  type NormalizedMandiRecord,
  type QuantityUnit,
} from "../../services/mandiPricingEngine";
import { cacheOfflineRecords, readOfflineCachedRecords } from "../../services/offlineDb";
import type { MandiPriceEntry } from "../../types/marutham";

type MandiUiLang = "en" | "kn" | "hi" | "ta";

interface LangPack {
  label: string;
  speechCode: string;
  pageTitle: string;
  pageSubtitle: string;
  step1Badge: string;
  step2Badge: string;
  step1Heading: string;
  step1Hint: string;
  cropLabel: string;
  varietyLabel: string;
  allVarieties: string;
  quantityLabel: string;
  unitKg: string;
  unitQuintal: string;
  unitTonne: string;
  stateLabel: string;
  districtLabel: string;
  voiceIdle: string;
  voiceListening: string;
  voiceUnsupported: string;
  checkPricesBtn: string;
  editDetailsBtn: string;
  refreshBtn: string;
  compareBtnShow: string;
  compareBtnHide: string;
  summaryTitle: string;
  grossValueTitle: string;
  grossRangeNote: string;
  minPriceLabel: string;
  avgPriceLabel: string;
  maxPriceLabel: string;
  bestMandiTitle: string;
  lastUpdatedLabel: string;
  distanceUnavailable: string;
  awayKm: string;
  sellingOptionsTitle: string;
  sellingOptions: string[];
  nearbyMarketsTitle: string;
  compareTitle: string;
  sortByPrice: string;
  sortByDistance: string;
  noDataTitle: string;
  noDataDesc: string;
  enamPortalLabel: string;
}

const LANG_PACKS: Record<MandiUiLang, LangPack> = {
  en: {
    label: "English",
    speechCode: "en-IN",
    pageTitle: "Mandi Price & Selling Guide",
    pageSubtitle:
      "Enter your crop, quantity, and location in 2 easy steps to check nearby mandi rates and expected selling value.",
    step1Badge: "Step 1 of 2 · Crop & Quantity",
    step2Badge: "Step 2 of 2 · Mandi Rates & Value",
    step1Heading: "What are you planning to sell?",
    step1Hint: "Fill or tap Speak Details to say crop, quantity, and district aloud.",
    cropLabel: "Select Crop",
    varietyLabel: "Variety (Optional)",
    allVarieties: "Any / All Varieties",
    quantityLabel: "How much produce?",
    unitKg: "kg",
    unitQuintal: "quintal (100 kg)",
    unitTonne: "tonne (1000 kg)",
    stateLabel: "State",
    districtLabel: "District",
    voiceIdle: "Speak Details",
    voiceListening: "Listening... Tap to Stop",
    voiceUnsupported: "Voice input not supported in this browser",
    checkPricesBtn: "Check Market Prices",
    editDetailsBtn: "Edit Crop / Quantity",
    refreshBtn: "Refresh Prices",
    compareBtnShow: "Compare Mandis",
    compareBtnHide: "Hide Comparison",
    summaryTitle: "Your Selling Summary",
    grossValueTitle: "Estimated Gross Selling Value",
    grossRangeNote: "Before transport, hamali, and mandi charges",
    minPriceLabel: "Minimum Rate",
    avgPriceLabel: "Average Modal Rate",
    maxPriceLabel: "Maximum Rate",
    bestMandiTitle: "Best Nearby Mandi Option",
    lastUpdatedLabel: "Last Updated",
    distanceUnavailable: "Distance unavailable",
    awayKm: "km away",
    sellingOptionsTitle: "Suggested Selling Options",
    sellingOptions: [
      "Clean, dry, and grade produce into uniform bags before arrival to fetch modal-to-max mandi bids.",
      "Compare nearby APMC auction bids with local FPO collection or e-NAM assaying lots before loading.",
      "Check transport cost per quintal carefully if a higher-paying mandi is more than 60 km away.",
    ],
    nearbyMarketsTitle: "Nearby & Regional Market Options",
    compareTitle: "Compare Mandis Side-by-Side",
    sortByPrice: "Highest Price First",
    sortByDistance: "Nearest First",
    noDataTitle: "No market rate found for this crop",
    noDataDesc:
      "We do not currently have verified APMC rates for this crop or variety. Please check e-NAM or confirm with your nearest Krishi Mandi before dispatch.",
    enamPortalLabel: "Open Official e-NAM Portal",
  },
  kn: {
    label: "ಕನ್ನಡ",
    speechCode: "kn-IN",
    pageTitle: "ಮಂಡಿ ಬೆಲೆ ಮತ್ತು ಮಾರಾಟ ಮಾರ್ಗದರ್ಶಿ",
    pageSubtitle:
      "ಹತ್ತಿರದ ಮಂಡಿ ದರ ಮತ್ತು ಅಂದಾಜು ಮಾರಾಟ ಮೌಲ್ಯ ತಿಳಿಯಲು 2 ಸರಳ ಹಂತಗಳಲ್ಲಿ ಬೆಳೆ ಮತ್ತು ಪ್ರಮಾಣ ನಮೂದಿಸಿ.",
    step1Badge: "ಹಂತ 1 / 2 · ಬೆಳೆ ಮತ್ತು ಪ್ರಮಾಣ",
    step2Badge: "ಹಂತ 2 / 2 · ಮಂಡಿ ದರ ಮತ್ತು ಮೌಲ್ಯ",
    step1Heading: "ನೀವು ಯಾವ ಬೆಳೆಯನ್ನು ಮಾರಾಟ ಮಾಡಲು ಬಯಸುತ್ತೀರಿ?",
    step1Hint: "ವಿವರಗಳನ್ನು ಟೈಪ್ ಮಾಡಿ ಅಥವಾ ಮಾತನಾಡಿ ಆಯ್ಕೆ ಮಾಡಿ.",
    cropLabel: "ಬೆಳೆ ಆಯ್ಕೆಮಾಡಿ",
    varietyLabel: "ತಳಿ (ಐಚ್ಛಿಕ)",
    allVarieties: "ಎಲ್ಲಾ ತಳಿಗಳು",
    quantityLabel: "ಎಷ್ಟು ಪ್ರಮಾಣ?",
    unitKg: "ಕೆ.ಜಿ (kg)",
    unitQuintal: "ಕ್ವಿಂಟಾಲ್ (100 kg)",
    unitTonne: "ಟನ್ (1000 kg)",
    stateLabel: "ರಾಜ್ಯ",
    districtLabel: "ಜಿಲ್ಲೆ",
    voiceIdle: "ಮಾತನಾಡಿ ನಮೂದಿಸಿ",
    voiceListening: "ಆಲಿಸಲಾಗುತ್ತಿದೆ... ನಿಲ್ಲಿಸಲು ಒತ್ತಿ",
    voiceUnsupported: "ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಧ್ವನಿ ಇನ್‌ಪುಟ್ ಲಭ್ಯವಿಲ್ಲ",
    checkPricesBtn: "ಮಂಡಿ ಬೆಲೆ ನೋಡಿ",
    editDetailsBtn: "ಬೆಳೆ / ಪ್ರಮಾಣ ಬದಲಿಸಿ",
    refreshBtn: "ದರ ನವೀಕರಿಸಿ",
    compareBtnShow: "ಮಂಡಿಗಳನ್ನು ಹೋಲಿಸಿ",
    compareBtnHide: "ಹೋಲಿಕೆ ಮುಚ್ಚಿ",
    summaryTitle: "ನಿಮ್ಮ ಮಾರಾಟ ಸಾರಾಂಶ",
    grossValueTitle: "ಅಂದಾಜು ಒಟ್ಟು ಮಾರಾಟ ಮೌಲ್ಯ",
    grossRangeNote: "ಸಾಗಣೆ ಮತ್ತು ಮಂಡಿ ವೆಚ್ಚಕ್ಕಿಂತ ಮೊದಲು",
    minPriceLabel: "ಕನಿಷ್ಠ ದರ",
    avgPriceLabel: "ಸರಾಸರಿ ದರ",
    maxPriceLabel: "ಗರಿಷ್ಠ ದರ",
    bestMandiTitle: "ಹತ್ತಿರದ ಉತ್ತಮ ಮಂಡಿ",
    lastUpdatedLabel: "ಕೊನೆಯ ನವೀಕರಣ",
    distanceUnavailable: "ದೂರ ಲಭ್ಯವಿಲ್ಲ",
    awayKm: "ಕಿ.ಮೀ ದೂರ",
    sellingOptionsTitle: "ಸೂಚಿಸಲಾದ ಮಾರಾಟ ಆಯ್ಕೆಗಳು",
    sellingOptions: [
      "ಮಂಡಿಗೆ ತರುವ ಮೊದಲು ಧಾನ್ಯ/ತರಕಾರಿಯನ್ನು ಶುದ್ಧಗೊಳಿಸಿ ಒಣಗಿಸಿ ಗ್ರೇಡ್ ಮಾಡುವುದರಿಂದ ಉತ್ತಮ ದರ ಸಿಗುತ್ತದೆ.",
      "ಲೋಡ್ ಮಾಡುವ ಮೊದಲು ಹತ್ತಿರದ APMC ದರವನ್ನು ಸ್ಥಳೀಯ FPO ಅಥವಾ e-NAM ದರದೊಂದಿಗೆ ಹೋಲಿಸಿ.",
      "ದೂರದ ಮಂಡಿಗೆ ಕೊಂಡೊಯ್ಯುವಾಗ ಪ್ರತಿ ಕ್ವಿಂಟಾಲ್ ಸಾಗಣೆ ವೆಚ್ಚವನ್ನು ಲೆಕ್ಕ ಹಾಕಿ.",
    ],
    nearbyMarketsTitle: "ಹತ್ತಿರದ ಮತ್ತು ಪ್ರಾದೇಶಿಕ ಮಾರುಕಟ್ಟೆಗಳು",
    compareTitle: "ಮಂಡಿ ದರ ಹೋಲಿಕೆ",
    sortByPrice: "ಹೆಚ್ಚಿನ ದರ ಮೊದಲು",
    sortByDistance: "ಹತ್ತಿರದ ಮಂಡಿ ಮೊದಲು",
    noDataTitle: "ಈ ಬೆಳೆಗೆ ಮಂಡಿ ದರ ಲಭ್ಯವಿಲ್ಲ",
    noDataDesc:
      "ಆಯ್ಕೆಮಾಡಿದ ಬೆಳೆ ಅಥವಾ ತಳಿಗೆ ಪ್ರಸ್ತುತ ಪರಿಶೀಲಿತ ಮಂಡಿ ದರ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಸ್ಥಳೀಯ APMC ಅಥವಾ e-NAM ಪರಿಶೀಲಿಸಿ.",
    enamPortalLabel: "ಅಧಿಕೃತ e-NAM ಪೋರ್ಟಲ್ ತೆರೆಯಿರಿ",
  },
  hi: {
    label: "हिन्दी",
    speechCode: "hi-IN",
    pageTitle: "मंडी भाव और बिक्री गाइड",
    pageSubtitle:
      "नजदीकी मंडी रेट और अनुमानित बिक्री मूल्य जानने के लिए 2 आसान चरणों में फसल, मात्रा और स्थान चुनें।",
    step1Badge: "चरण 1 / 2 · फसल और मात्रा",
    step2Badge: "चरण 2 / 2 · मंडी भाव और मूल्य",
    step1Heading: "आप क्या बेचना चाहते हैं?",
    step1Hint: "विवरण भरें या बोलकर फसल, मात्रा और जिले का नाम बताएं।",
    cropLabel: "फसल चुनें",
    varietyLabel: "किस्म (वैकल्पिक)",
    allVarieties: "सभी किस्में",
    quantityLabel: "कितनी मात्रा बेचनी है?",
    unitKg: "किग्रा (kg)",
    unitQuintal: "क्विंटल (100 kg)",
    unitTonne: "टन (1000 kg)",
    stateLabel: "राज्य",
    districtLabel: "जिला",
    voiceIdle: "बोलकर दर्ज करें",
    voiceListening: "सुन रहे हैं... रोकने के लिए दबाएं",
    voiceUnsupported: "इस ब्राउज़र में वॉइस इनपुट उपलब्ध नहीं है",
    checkPricesBtn: "मंडी भाव देखें",
    editDetailsBtn: "फसल / मात्रा बदलें",
    refreshBtn: "भाव ताज़ा करें",
    compareBtnShow: "मंडियों की तुलना करें",
    compareBtnHide: "तुलना बंद करें",
    summaryTitle: "आपकी बिक्री का सारांश",
    grossValueTitle: "अनुमानित कुल बिक्री मूल्य",
    grossRangeNote: "परिवहन, हमाली और मंडी शुल्क से पहले",
    minPriceLabel: "न्यूनतम भाव",
    avgPriceLabel: "औसत मॉडल भाव",
    maxPriceLabel: "अधिकतम भाव",
    bestMandiTitle: "सबसे बेहतर नजदीकी मंडी",
    lastUpdatedLabel: "अंतिम अपडेट",
    distanceUnavailable: "दूरी उपलब्ध नहीं",
    awayKm: "किमी दूर",
    sellingOptionsTitle: "सुझाए गए बिक्री विकल्प",
    sellingOptions: [
      "मंडी ले जाने से पहले उपज को साफ, सुखाकर और ग्रेड करके पैक करने से बेहतर बोली मिलती है।",
      "गाड़ी लोड करने से पहले नजदीकी APMC भाव की तुलना FPO या e-NAM लॉट रेट से करें।",
      "यदि दूसरी मंडी 60 किमी से अधिक दूर है तो प्रति क्विंटल किराया जरूर जोड़ें।",
    ],
    nearbyMarketsTitle: "नजदीकी और क्षेत्रीय मंडियां",
    compareTitle: "मंडियों की सीधी तुलना",
    sortByPrice: "सबसे ज्यादा भाव पहले",
    sortByDistance: "सबसे नजदीक पहले",
    noDataTitle: "इस फसल का मंडी भाव उपलब्ध नहीं है",
    noDataDesc:
      "चुनी गई फसल या किस्म के लिए सत्यापित मंडी डेटा अभी उपलब्ध नहीं है। कृपया भेजने से पहले स्थानीय मंडी या e-NAM पर जांच करें।",
    enamPortalLabel: "आधिकारिक e-NAM पोर्टल खोलें",
  },
  ta: {
    label: "தமிழ்",
    speechCode: "ta-IN",
    pageTitle: "சந்தை விலை & விற்பனை வழிகாட்டி",
    pageSubtitle:
      "அருகிலுள்ள மண்டி விலை மற்றும் மதிப்பிடப்பட்ட விற்பனை தொகையை அறிய 2 எளிய படிகளில் பயிர் மற்றும் அளவை உள்ளிடவும்.",
    step1Badge: "படி 1 / 2 · பயிர் & அளவு",
    step2Badge: "படி 2 / 2 · மண்டி விலை & மதிப்பு",
    step1Heading: "எந்த பயிரை விற்க திட்டமிடுகிறீர்கள்?",
    step1Hint: "விவரங்களை உள்ளிடவும் அல்லது பேசி தேர்வு செய்யவும்.",
    cropLabel: "பயிரை தேர்ந்தெடுக்கவும்",
    varietyLabel: "ரகம் (விருப்பம்)",
    allVarieties: "அனைத்து ரகங்களும்",
    quantityLabel: "எவ்வளவு அளவு?",
    unitKg: "கிலோ (kg)",
    unitQuintal: "குவிண்டால் (100 kg)",
    unitTonne: "டன் (1000 kg)",
    stateLabel: "மாநிலம்",
    districtLabel: "மாவட்டம்",
    voiceIdle: "பேசி உள்ளிடவும்",
    voiceListening: "கேட்கிறது... நிறுத்த அழுத்தவும்",
    voiceUnsupported: "இந்த உலாவியில் குரல் உள்ளீடு இல்லை",
    checkPricesBtn: "சந்தை விலையைப் பார்க்கவும்",
    editDetailsBtn: "பயிர் / அளவை மாற்று",
    refreshBtn: "விலையை புதுப்பி",
    compareBtnShow: "சந்தைகளை ஒப்பிடு",
    compareBtnHide: "ஒப்பீட்டை மூடு",
    summaryTitle: "உங்கள் விற்பனை சுருக்கம்",
    grossValueTitle: "மதிப்பிடப்பட்ட மொத்த விற்பனை மதிப்பு",
    grossRangeNote: "போக்குவரத்து மற்றும் மண்டி கட்டணத்திற்கு முன்",
    minPriceLabel: "குறைந்தபட்ச விலை",
    avgPriceLabel: "சராசரி விலை",
    maxPriceLabel: "அதிகபட்ச விலை",
    bestMandiTitle: "சிறந்த அருகிலுள்ள சந்தை",
    lastUpdatedLabel: "கடைசி புதுப்பிப்பு",
    distanceUnavailable: "தூரம் கிடைக்கவில்லை",
    awayKm: "கி.மீ தூரம்",
    sellingOptionsTitle: "பரிந்துரைக்கப்பட்ட விற்பனை வழிகள்",
    sellingOptions: [
      "சந்தைக்கு கொண்டு செல்வதற்கு முன் விளைபொருளை சுத்தம் செய்து தரம் பிரித்தால் அதிக ஏல விலை கிடைக்கும்.",
      "ஏற்றுவதற்கு முன் அருகிலுள்ள APMC விலையை FPO அல்லது e-NAM விலையுடன் ஒப்பிடுங்கள்.",
      "தொலைதூர சந்தைக்கு செல்லும்போது குவிண்டால் போக்குவரத்து செலவை கணக்கிடுங்கள்.",
    ],
    nearbyMarketsTitle: "அருகிலுள்ள மற்றும் மண்டல சந்தைகள்",
    compareTitle: "சந்தை ஒப்பீடு",
    sortByPrice: "அதிக விலை முதலில்",
    sortByDistance: "அருகிலுள்ள சந்தை முதலில்",
    noDataTitle: "இந்த பயிருக்கு சந்தை விலை இல்லை",
    noDataDesc:
      "தேர்ந்தெடுத்த பயிருக்கு சரிபார்க்கப்பட்ட சந்தை விலை தற்போது இல்லை. அருகிலுள்ள APMC அல்லது e-NAM இல் உறுதிப்படுத்தவும்.",
    enamPortalLabel: "அதிகாரப்பூர்வ e-NAM தளம்",
  },
};

const REFERENCE_FALLBACK_UPDATED_AT = "2026-03-15T09:00:00.000Z";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export function MandiPricePage() {
  const { user } = useAuth();
  const { demo, isDemoActive } = useDemoSimulator();
  const { language, speechLocale, t: tr } = useLanguage();
  const isOnline = useOnlineStatus();

  const uiLang: MandiUiLang =
    language === "Kannada"
      ? "kn"
      : language === "Hindi"
      ? "hi"
      : language === "Tamil"
      ? "ta"
      : "en";

  const t = useMemo<LangPack>(() => {
    const base = LANG_PACKS[uiLang];
    if (language === "Kannada" || language === "Hindi" || language === "Tamil" || language === "English") {
      return {
        ...base,
        speechCode: speechLocale,
      };
    }
    return {
      ...base,
      label: language,
      speechCode: speechLocale,
      pageTitle: tr("mandi.title"),
      pageSubtitle: tr("mandi.subtitle"),
      cropLabel: tr("common.crop"),
      stateLabel: tr("common.state"),
      districtLabel: tr("common.district"),
      voiceIdle: tr("mandi.voiceSearch"),
      checkPricesBtn: tr("mandi.fetchRates"),
      refreshBtn: tr("common.refresh"),
    };
  }, [uiLang, language, speechLocale, tr]);

  const [step, setStep] = useState<1 | 2>(1);
  const [apiRecords, setApiRecords] = useState<NormalizedMandiRecord[]>([]);
  const [liveFirestoreRates, setLiveFirestoreRates] = useState<MandiPriceEntry[]>([]);
  const [cachedRates, setCachedRates] = useState<MandiPriceEntry[]>([]);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [lastRefreshedLabel, setLastRefreshedLabel] = useState<string>("");

  // Step 1 Farmer Form State
  const [selectedState, setSelectedState] = useState<string>(() =>
    user?.state && INDIAN_STATES.includes(user.state) ? user.state : "Karnataka"
  );
  const [selectedDistrict, setSelectedDistrict] = useState<string>(() => {
    const st = user?.state && INDIAN_STATES.includes(user.state) ? user.state : "Karnataka";
    const list = getDistrictsForState(st);
    if (user?.district && list.some((d) => d.name === user.district)) return user.district;
    return list[0]?.name || "Mandya";
  });
  const [selectedCrop, setSelectedCrop] = useState<string>(() => {
    const firstUserCrop = user?.mainCrops?.[0] || "";
    const found = REGIONAL_MANDI_RATES.find((r) =>
      firstUserCrop &&
      (r.commodity.toLowerCase().includes(firstUserCrop.toLowerCase()) ||
        firstUserCrop.toLowerCase().includes(r.commodity.split("(")[0].trim().toLowerCase()))
    );
    return found?.commodity || "Tomato";
  });
  const [selectedVariety, setSelectedVariety] = useState<string>("All");
  const [quantity, setQuantity] = useState<string>("10");
  const [quantityUnit, setQuantityUnit] = useState<QuantityUnit>("quintal");

  // Step 2 Controls
  const [showComparePanel, setShowComparePanel] = useState<boolean>(false);
  const [compareSort, setCompareSort] = useState<"price" | "distance">("price");

  // Voice Input State
  const [listening, setListening] = useState<boolean>(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const loadPrices = async () => {
    setRefreshing(true);
    try {
      const res = await apiFetch<{
        prices: NormalizedMandiRecord[];
        fetchedAt?: string;
      }>("/api/mandi/prices");
      if (Array.isArray(res.prices) && res.prices.length > 0) {
        setApiRecords(res.prices);
      }
      setLastRefreshedLabel(
        new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
      );
    } catch {
      // Fall back cleanly to Firestore/Offline/Curated dataset
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadPrices();
    void readOfflineCachedRecords<MandiPriceEntry>("mandiRates").then(setCachedRates);
    const unsub = subscribeMandiPrices(
      (rows) => {
        setLiveFirestoreRates(rows);
        if (rows.length > 0) {
          void cacheOfflineRecords("mandiRates", rows);
        }
      },
      () => {
        // non-blocking
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (isDemoActive && demo.scenario === "mandi_calculator") {
      setSelectedCrop("Tomato");
      setQuantity("10");
      setQuantityUnit("quintal");
    }
  }, [isDemoActive, demo.scenario]);

  const normalizedRecords: NormalizedMandiRecord[] = useMemo(() => {
    if (liveFirestoreRates.length > 0) {
      return liveFirestoreRates.map((r) => ({
        id: r.id,
        commodity: r.commodity,
        variety: r.variety,
        market: r.market,
        district: r.district,
        state: r.state,
        minPrice: r.minPrice,
        modalPrice: r.modalPrice,
        maxPrice: r.maxPrice,
        unit: r.unit,
        trend: r.trend === "Up" || r.trend === "Soft" ? r.trend : "Steady",
        updatedAt: r.updatedAt || REFERENCE_FALLBACK_UPDATED_AT,
        dataSource: "MARUTHAM Live Mandi Feed",
        isReferenceFallback: !r.updatedAt,
      }));
    }
    if (apiRecords.length > 0) {
      return apiRecords;
    }
    if (!isOnline && cachedRates.length > 0) {
      return cachedRates.map((r) => ({
        id: r.id,
        commodity: r.commodity,
        variety: r.variety,
        market: r.market,
        district: r.district,
        state: r.state,
        minPrice: r.minPrice,
        modalPrice: r.modalPrice,
        maxPrice: r.maxPrice,
        unit: r.unit,
        trend: r.trend === "Up" || r.trend === "Soft" ? r.trend : "Steady",
        updatedAt: r.updatedAt || REFERENCE_FALLBACK_UPDATED_AT,
        dataSource: "Offline Cached Mandi Rates",
        isReferenceFallback: !r.updatedAt,
      }));
    }
    return REGIONAL_MANDI_RATES.map((r, idx) => ({
      id: `ref_${idx}`,
      commodity: r.commodity,
      variety: r.variety,
      market: r.market,
      district: r.district,
      state: r.state,
      minPrice: r.minPrice,
      modalPrice: r.modalPrice,
      maxPrice: r.maxPrice,
      unit: r.unit,
      trend: r.trend,
      updatedAt: REFERENCE_FALLBACK_UPDATED_AT,
      dataSource: "MARUTHAM Curated APMC Reference Benchmark",
      isReferenceFallback: true,
    }));
  }, [liveFirestoreRates, apiRecords, isOnline, cachedRates]);

  const cropOptions = useMemo(() => {
    const fromData = normalizedRecords.map((r) => r.commodity).filter(Boolean);
    const commonExtras = ["Tomato", "Paddy (Common)", "Wheat", "Maize", "Onion (Red)", "Turmeric", "Groundnut", "Cotton"];
    return Array.from(new Set([...fromData, ...commonExtras])).sort();
  }, [normalizedRecords]);

  const varietyOptions = useMemo(() => {
    const clean = selectedCrop.trim().toLowerCase();
    const vars = normalizedRecords
      .filter((r) => r.commodity.toLowerCase() === clean && r.variety)
      .map((r) => r.variety);
    return Array.from(new Set(vars)).sort();
  }, [normalizedRecords, selectedCrop]);

  const districtOptions = useMemo(
    () => getDistrictsForState(selectedState),
    [selectedState]
  );

  const evaluation = useMemo(() => {
    return evaluateMandiOptions({
      records: normalizedRecords,
      commodity: selectedCrop,
      variety: selectedVariety,
      quantity: Math.max(0.01, Number(quantity) || 1),
      quantityUnit,
      farmerState: selectedState,
      farmerDistrict: selectedDistrict,
    });
  }, [
    normalizedRecords,
    selectedCrop,
    selectedVariety,
    quantity,
    quantityUnit,
    selectedState,
    selectedDistrict,
  ]);

  const comparedMandis = useMemo(() => {
    const list = [...evaluation.matchedOptions];
    if (compareSort === "distance") {
      return list.sort((a, b) => {
        if (a.distanceKm === null && b.distanceKm === null) return b.modalPerQuintal - a.modalPerQuintal;
        if (a.distanceKm === null) return 1;
        if (b.distanceKm === null) return -1;
        return a.distanceKm - b.distanceKm;
      });
    }
    return list.sort((a, b) => b.modalPerQuintal - a.modalPerQuintal);
  }, [evaluation.matchedOptions, compareSort]);

  const handleVoiceInput = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setVoiceNote(t.voiceUnsupported);
      return;
    }

    const rec = new SpeechRec();
    rec.lang = t.speechCode;
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      if (!transcript) return;
      const parsed = parseVoiceMandiQuery(transcript, cropOptions, INDIAN_STATES);
      if (parsed.commodity) {
        setSelectedCrop(parsed.commodity);
        setSelectedVariety("All");
      }
      if (parsed.quantity) setQuantity(String(parsed.quantity));
      if (parsed.unit) setQuantityUnit(parsed.unit);
      if (parsed.state) {
        setSelectedState(parsed.state);
        const list = getDistrictsForState(parsed.state);
        setSelectedDistrict(parsed.district || list[0]?.name || "");
      } else if (parsed.district) {
        setSelectedDistrict(parsed.district);
      }
      setVoiceNote(`"${transcript}"`);
    };
    rec.onerror = () => {
      setListening(false);
    };
    rec.onend = () => {
      setListening(false);
    };

    recognitionRef.current = rec;
    setVoiceNote(null);
    setListening(true);
    rec.start();
  };

  const primaryBest = evaluation.bestMandi;
  const primaryFreshness = primaryBest?.freshness || null;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 pb-24 md:pb-12 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <PageHeader title={t.pageTitle} subtitle={t.pageSubtitle} />
        <div className="self-start shrink-0">
          <LanguageSelector variant="compact" />
        </div>
      </div>

      {/* Clear 2-step indicator */}
      <div className="flex items-center gap-3 text-xs font-semibold text-[#4B5E50]">
        <button
          type="button"
          onClick={() => setStep(1)}
          className={`px-3.5 py-2 rounded-xl border min-h-[44px] transition ${
            step === 1
              ? "border-[#14532D] bg-[#14532D] text-white"
              : "border-[#DCE8DC] bg-white text-[#14532D]"
          }`}
        >
          {t.step1Badge}
        </button>
        <span className="text-[#94A397]">·</span>
        <button
          type="button"
          onClick={() => setStep(2)}
          className={`px-3.5 py-2 rounded-xl border min-h-[44px] transition ${
            step === 2
              ? "border-[#14532D] bg-[#14532D] text-white"
              : "border-[#DCE8DC] bg-white text-[#14532D]"
          }`}
        >
          {t.step2Badge}
        </button>
      </div>

      {/* =================================================================== */}
      {/* STEP 1: SIMPLE FARMER INPUT FORM                                    */}
      {/* =================================================================== */}
      {step === 1 && (
        <section className="rounded-2xl border border-[#DCE8DC] bg-white p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-[#14532D]">{t.step1Heading}</h2>
              <p className="text-sm text-[#4B5E50] mt-1">{t.step1Hint}</p>
            </div>
            <button
              type="button"
              onClick={handleVoiceInput}
              className={`inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-sm font-semibold min-h-[48px] border transition ${
                listening
                  ? "border-[#DC2626] bg-[#FEF2F2] text-[#991B1B]"
                  : "border-[#16A34A] bg-[#F4F9F4] text-[#14532D] hover:bg-[#EAF4EA]"
              }`}
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              {listening ? t.voiceListening : t.voiceIdle}
            </button>
          </div>

          {voiceNote && (
            <div className="rounded-xl border border-[#DCE8DC] bg-[#F5F9F6] px-4 py-3 text-xs text-[#14532D] flex items-center gap-2">
              <Info className="w-4 h-4 text-[#16A34A] shrink-0" />
              <span>Voice heard: {voiceNote}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Crop */}
            <div>
              <label htmlFor="mandi-crop" className="block text-sm font-semibold text-[#1E3323] mb-2">
                {t.cropLabel}
              </label>
              <select
                id="mandi-crop"
                value={selectedCrop}
                onChange={(e) => {
                  setSelectedCrop(e.target.value);
                  setSelectedVariety("All");
                }}
                className="w-full rounded-xl border border-[#CBE0CC] bg-[#FAFCFA] px-4 py-3 text-base font-medium text-[#14532D] min-h-[50px]"
              >
                {cropOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            {/* Optional Variety */}
            <div>
              <label htmlFor="mandi-variety" className="block text-sm font-semibold text-[#1E3323] mb-2">
                {t.varietyLabel}
              </label>
              <select
                id="mandi-variety"
                value={selectedVariety}
                onChange={(e) => setSelectedVariety(e.target.value)}
                className="w-full rounded-xl border border-[#CBE0CC] bg-[#FAFCFA] px-4 py-3 text-base font-medium text-[#14532D] min-h-[50px]"
              >
                <option value="All">{t.allVarieties}</option>
                {varietyOptions.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>

            {/* Quantity + Unit */}
            <div className="md:col-span-2">
              <label htmlFor="mandi-qty" className="block text-sm font-semibold text-[#1E3323] mb-2">
                {t.quantityLabel}
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-stretch">
                <input
                  id="mandi-qty"
                  type="number"
                  min={0.1}
                  step="any"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="sm:col-span-4 rounded-xl border border-[#CBE0CC] bg-[#FAFCFA] px-4 py-3 text-lg font-bold text-[#14532D] tabular-nums min-h-[52px]"
                />
                <div className="sm:col-span-8 grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: "kg", label: t.unitKg },
                      { id: "quintal", label: t.unitQuintal },
                      { id: "tonne", label: t.unitTonne },
                    ] as const
                  ).map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => setQuantityUnit(u.id)}
                      className={`rounded-xl border px-3 py-3 text-xs sm:text-sm font-semibold min-h-[52px] transition ${
                        quantityUnit === u.id
                          ? "border-[#14532D] bg-[#14532D] text-white"
                          : "border-[#DCE8DC] bg-[#F5F9F6] text-[#1E3323] hover:bg-[#EAF4EA]"
                      }`}
                    >
                      {u.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* State */}
            <div>
              <label htmlFor="mandi-state" className="block text-sm font-semibold text-[#1E3323] mb-2">
                {t.stateLabel}
              </label>
              <select
                id="mandi-state"
                value={selectedState}
                onChange={(e) => {
                  const st = e.target.value;
                  setSelectedState(st);
                  setSelectedDistrict(getDistrictsForState(st)[0]?.name || "");
                }}
                className="w-full rounded-xl border border-[#CBE0CC] bg-[#FAFCFA] px-4 py-3 text-base font-medium text-[#14532D] min-h-[50px]"
              >
                {INDIAN_STATES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            {/* District */}
            <div>
              <label htmlFor="mandi-district" className="block text-sm font-semibold text-[#1E3323] mb-2">
                {t.districtLabel}
              </label>
              <select
                id="mandi-district"
                value={selectedDistrict}
                onChange={(e) => setSelectedDistrict(e.target.value)}
                className="w-full rounded-xl border border-[#CBE0CC] bg-[#FAFCFA] px-4 py-3 text-base font-medium text-[#14532D] min-h-[50px]"
              >
                {districtOptions.map((d) => (
                  <option key={d.name} value={d.name}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="pt-2">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-[#14532D] hover:bg-[#0F3F22] text-white font-bold px-8 py-4 text-base min-h-[54px] transition"
            >
              <TrendingUp className="w-5 h-5" />
              {t.checkPricesBtn}
            </button>
          </div>
        </section>
      )}

      {/* =================================================================== */}
      {/* STEP 2: CLEAR RESULTS, VALUATION & MANDI COMPARISON                 */}
      {/* =================================================================== */}
      {step === 2 && (
        <div className="space-y-5">
          {/* Action bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-2 rounded-xl border border-[#DCE8DC] bg-white px-4 py-2.5 text-sm font-semibold text-[#14532D] hover:bg-[#F4F9F4] min-h-[44px]"
            >
              <ArrowLeft className="w-4 h-4" />
              {t.editDetailsBtn}
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void loadPrices()}
                disabled={refreshing}
                className="inline-flex items-center gap-2 rounded-xl border border-[#DCE8DC] bg-white px-4 py-2.5 text-sm font-semibold text-[#14532D] hover:bg-[#F4F9F4] min-h-[44px] disabled:opacity-60"
              >
                {refreshing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RefreshCw className="w-4 h-4" />
                )}
                {t.refreshBtn}
                {lastRefreshedLabel ? ` (${lastRefreshedLabel})` : ""}
              </button>

              {evaluation.matchedOptions.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowComparePanel((prev) => !prev)}
                  className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold min-h-[44px] transition ${
                    showComparePanel
                      ? "border-[#14532D] bg-[#14532D] text-white"
                      : "border-[#14532D] bg-white text-[#14532D] hover:bg-[#F4F9F4]"
                  }`}
                >
                  <BarChart3 className="w-4 h-4" />
                  {showComparePanel ? t.compareBtnHide : t.compareBtnShow}
                </button>
              )}
            </div>
          </div>

          {/* Crop & Location Summary */}
          <section className="rounded-2xl border border-[#DCE8DC] bg-white p-5">
            <div className="text-xs font-semibold uppercase tracking-wide text-[#4B5E50]">
              {t.summaryTitle}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-base sm:text-lg font-bold text-[#14532D]">
              <span>{selectedCrop}</span>
              {selectedVariety !== "All" && (
                <>
                  <span className="text-[#94A397]">·</span>
                  <span className="text-sm font-medium text-[#354B3B]">{selectedVariety}</span>
                </>
              )}
              <span className="text-[#94A397]">·</span>
              <span className="tabular-nums">
                {quantity} {quantityUnit}
              </span>
              <span className="text-[#94A397]">·</span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-4 h-4 text-[#16A34A]" />
                {selectedDistrict}, {selectedState}
              </span>
            </div>
          </section>

          {/* Honest Missing Data State */}
          {evaluation.matchedOptions.length === 0 ? (
            <section className="rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] p-6 space-y-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-6 h-6 text-[#D97706] shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-base font-bold text-[#92400E]">{t.noDataTitle}</h3>
                  <p className="text-sm text-[#78350F] mt-1">{t.noDataDesc}</p>
                </div>
              </div>
              <div className="pt-1">
                <a
                  href="https://enam.gov.in/web/dashboard/trade-data"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl border border-[#D97706] bg-white px-4 py-2.5 text-sm font-semibold text-[#92400E] hover:bg-[#FEF3C7] min-h-[44px]"
                >
                  <ExternalLink className="w-4 h-4" />
                  {t.enamPortalLabel}
                </a>
              </div>
            </section>
          ) : (
            <>
              {/* Honest Freshness / Reference Warning */}
              {primaryFreshness?.warningText ? (
                <div className="rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] p-4 flex items-start gap-3 text-sm text-[#92400E]">
                  <AlertTriangle className="w-5 h-5 text-[#D97706] shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">{primaryFreshness.warningText}</p>
                    <p className="text-xs text-[#78350F] mt-1">
                      {t.lastUpdatedLabel}: {primaryFreshness.formattedTimestamp} ·{" "}
                      {primaryBest?.dataSource}
                    </p>
                  </div>
                </div>
              ) : (
                primaryFreshness && (
                  <div className="rounded-2xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 flex items-center gap-3 text-sm text-[#166534]">
                    <CheckCircle2 className="w-5 h-5 text-[#16A34A] shrink-0" />
                    <span>
                      {t.lastUpdatedLabel}: <strong>{primaryFreshness.formattedTimestamp}</strong> ·{" "}
                      {primaryBest?.dataSource}
                    </span>
                  </div>
                )
              )}

              {/* Estimated Gross Selling Value + Price Range Cards */}
              {primaryBest && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  <section className="lg:col-span-5 rounded-2xl bg-[#14532D] text-white p-6 flex flex-col justify-between space-y-4">
                    <div>
                      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#BBF7D0]">
                        <Scale className="w-4 h-4" />
                        {t.grossValueTitle}
                      </div>
                      <div className="mt-2 text-3xl sm:text-4xl font-extrabold tabular-nums">
                        ₹{primaryBest.estimatedGrossInr.toLocaleString("en-IN")}
                      </div>
                      <div className="mt-1 text-xs font-mono text-[#DCFCE7] tabular-nums">
                        {primaryBest.formulaLabel}
                      </div>
                    </div>
                    <div className="border-t border-white/20 pt-3 text-xs text-[#DCFCE7] space-y-1">
                      <div className="tabular-nums">
                        Range: ₹{primaryBest.estimatedMinInr.toLocaleString("en-IN")} – ₹
                        {primaryBest.estimatedMaxInr.toLocaleString("en-IN")}
                      </div>
                      <div className="text-[#BBF7D0]">{t.grossRangeNote}</div>
                    </div>
                  </section>

                  <section className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5">
                      <div className="text-xs font-semibold text-[#4B5E50]">{t.minPriceLabel}</div>
                      <div className="mt-2 text-2xl font-bold text-[#1E3323] tabular-nums">
                        ₹{evaluation.minPricePerQuintal?.toLocaleString("en-IN") ?? "—"}
                      </div>
                      <div className="text-xs text-[#647469] mt-1">per quintal (100 kg)</div>
                    </div>

                    <div className="rounded-2xl border border-[#86EFAC] bg-[#F4F9F4] p-5">
                      <div className="text-xs font-semibold text-[#14532D]">{t.avgPriceLabel}</div>
                      <div className="mt-2 text-2xl font-bold text-[#14532D] tabular-nums">
                        ₹{evaluation.avgPricePerQuintal?.toLocaleString("en-IN") ?? "—"}
                      </div>
                      <div className="text-xs text-[#354B3B] mt-1">per quintal (100 kg)</div>
                    </div>

                    <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5">
                      <div className="text-xs font-semibold text-[#4B5E50]">{t.maxPriceLabel}</div>
                      <div className="mt-2 text-2xl font-bold text-[#16A34A] tabular-nums">
                        ₹{evaluation.maxPricePerQuintal?.toLocaleString("en-IN") ?? "—"}
                      </div>
                      <div className="text-xs text-[#647469] mt-1">per quintal (100 kg)</div>
                    </div>

                    {/* Best Nearby Mandi Card */}
                    <div className="sm:col-span-3 rounded-2xl border border-[#DCE8DC] bg-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="text-xs font-semibold uppercase tracking-wide text-[#16A34A] flex items-center gap-1.5">
                          <Store className="w-4 h-4" />
                          {t.bestMandiTitle}
                        </div>
                        <div className="text-lg font-bold text-[#14532D]">
                          {primaryBest.market}
                        </div>
                        <div className="text-xs text-[#4B5E50] flex flex-wrap items-center gap-2">
                          <span>
                            {primaryBest.district}, {primaryBest.state}
                          </span>
                          <span>·</span>
                          <span className="font-semibold text-[#14532D] tabular-nums">
                            {primaryBest.distanceKm !== null
                              ? `${primaryBest.distanceKm} ${t.awayKm}`
                              : t.distanceUnavailable}
                          </span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            {primaryBest.freshness.formattedTimestamp}
                          </span>
                        </div>
                      </div>
                      <div className="text-left sm:text-right shrink-0">
                        <div className="text-xl font-extrabold text-[#14532D] tabular-nums">
                          ₹{primaryBest.modalPrice.toLocaleString("en-IN")} / {primaryBest.unit}
                        </div>
                        <div className="text-xs text-[#4B5E50]">
                          Trend: <strong>{primaryBest.trend}</strong>
                        </div>
                      </div>
                    </div>
                  </section>
                </div>
              )}

              {/* Cross-state fallback honesty note if no matching mandi inside farmer's chosen state */}
              {evaluation.sameStateCount === 0 && (
                <div className="rounded-xl border border-[#DCE8DC] bg-[#F5F9F6] px-4 py-3 text-xs sm:text-sm text-[#354B3B]">
                  No APMC entry was listed inside <strong>{selectedState}</strong> for{" "}
                  <strong>{selectedCrop}</strong>. Showing verified rates from other Indian states
                  below for reference.
                </div>
              )}

              {/* Compare Mandis Panel */}
              {showComparePanel && (
                <section className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 className="text-base font-bold text-[#14532D] flex items-center gap-2">
                      <BarChart3 className="w-5 h-5 text-[#16A34A]" />
                      {t.compareTitle} ({comparedMandis.length})
                    </h3>
                    <div className="inline-flex rounded-xl border border-[#DCE8DC] p-1 bg-[#F5F9F6]">
                      <button
                        type="button"
                        onClick={() => setCompareSort("price")}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold min-h-[38px] inline-flex items-center gap-1.5 ${
                          compareSort === "price"
                            ? "bg-[#14532D] text-white"
                            : "text-[#354B3B]"
                        }`}
                      >
                        <ArrowUpDown className="w-3.5 h-3.5" />
                        {t.sortByPrice}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCompareSort("distance")}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold min-h-[38px] inline-flex items-center gap-1.5 ${
                          compareSort === "distance"
                            ? "bg-[#14532D] text-white"
                            : "text-[#354B3B]"
                        }`}
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        {t.sortByDistance}
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-[#DCE8DC] text-xs text-[#4B5E50]">
                          <th className="py-2.5 pr-4 font-semibold">Mandi / APMC</th>
                          <th className="py-2.5 pr-4 font-semibold">Distance</th>
                          <th className="py-2.5 pr-4 font-semibold">Rate Range</th>
                          <th className="py-2.5 pr-4 font-semibold">Modal Rate</th>
                          <th className="py-2.5 font-semibold text-right">Est. Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EEF5EE]">
                        {comparedMandis.map((m) => (
                          <tr key={m.id} className="hover:bg-[#F9FCF9]">
                            <td className="py-3 pr-4">
                              <div className="font-semibold text-[#14532D]">{m.market}</div>
                              <div className="text-xs text-[#4B5E50]">
                                {m.district}, {m.state} · {m.variety}
                              </div>
                            </td>
                            <td className="py-3 pr-4 tabular-nums text-[#354B3B]">
                              {m.distanceKm !== null
                                ? `${m.distanceKm} km`
                                : t.distanceUnavailable}
                            </td>
                            <td className="py-3 pr-4 tabular-nums text-xs text-[#4B5E50]">
                              ₹{m.minPrice.toLocaleString("en-IN")} – ₹
                              {m.maxPrice.toLocaleString("en-IN")}
                            </td>
                            <td className="py-3 pr-4 tabular-nums font-bold text-[#14532D]">
                              ₹{m.modalPrice.toLocaleString("en-IN")} / {m.unit}
                            </td>
                            <td className="py-3 text-right tabular-nums font-bold text-[#16A34A]">
                              ₹{m.estimatedGrossInr.toLocaleString("en-IN")}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {/* Nearby Market Options + Suggested Selling Options */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <section className="lg:col-span-7 rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-3">
                  <h3 className="text-base font-bold text-[#14532D]">{t.nearbyMarketsTitle}</h3>
                  <div className="space-y-3">
                    {evaluation.matchedOptions.map((m) => (
                      <div
                        key={m.id}
                        className="rounded-xl border border-[#E5EFE5] bg-[#FAFCFA] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div>
                          <div className="font-bold text-[#14532D]">{m.market}</div>
                          <div className="text-xs text-[#4B5E50] mt-0.5 flex flex-wrap items-center gap-2">
                            <span>
                              {m.district}, {m.state}
                            </span>
                            <span>·</span>
                            <span className="tabular-nums">
                              {m.distanceKm !== null
                                ? `${m.distanceKm} ${t.awayKm}`
                                : t.distanceUnavailable}
                            </span>
                            <span>·</span>
                            <span>{m.freshness.formattedTimestamp}</span>
                          </div>
                        </div>
                        <div className="sm:text-right shrink-0">
                          <div className="text-base font-extrabold text-[#14532D] tabular-nums">
                            ₹{m.modalPrice.toLocaleString("en-IN")} / {m.unit}
                          </div>
                          <div className="text-xs text-[#16A34A] font-semibold tabular-nums">
                            Est. ₹{m.estimatedGrossInr.toLocaleString("en-IN")}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="lg:col-span-5 rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-4">
                  <h3 className="text-base font-bold text-[#14532D]">{t.sellingOptionsTitle}</h3>
                  <ul className="space-y-3 text-sm text-[#354B3B]">
                    {t.sellingOptions.map((tip, idx) => (
                      <li key={idx} className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-1" />
                        <span>{tip}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="pt-2 border-t border-[#E5EFE5]">
                    <a
                      href="https://enam.gov.in/web/dashboard/trade-data"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center justify-center gap-2 w-full rounded-xl border border-[#DCE8DC] bg-[#F5F9F6] px-4 py-3 text-sm font-semibold text-[#14532D] hover:bg-[#EAF4EA] min-h-[46px]"
                    >
                      <ExternalLink className="w-4 h-4" />
                      {t.enamPortalLabel}
                    </a>
                  </div>
                </section>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

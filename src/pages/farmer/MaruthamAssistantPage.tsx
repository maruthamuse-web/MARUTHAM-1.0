import {
  AlertCircle,
  ArrowRight,
  BellPlus,
  Calculator,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CloudSun,
  Copy,
  FileText,
  FlaskConical,
  Image as ImageIcon,
  Landmark,
  Languages,
  LogOut,
  Menu,
  MessageSquarePlus,
  Mic,
  MicOff,
  Moon,
  Paperclip,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Sprout,
  Square,
  Stethoscope,
  Sun,
  ThumbsDown,
  ThumbsUp,
  Tractor,
  Trash2,
  TrendingUp,
  Upload,
  User,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Link } from "react-router-dom";
import { SmartImage } from "../../components/SmartImage";
import { MarkdownRenderer } from "../../components/assistant/MarkdownRenderer";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import { subscribeMandiPrices } from "../../services/adminRealtimeService";
import { ChatbotRetryManager } from "../../services/ChatbotRetryManager";
import {
  appendAiMessageInFirebase,
  createAiConversationInFirebase,
  DEFAULT_AI_RUNTIME_CONFIG,
  deleteAiConversationInFirebase,
  editUserMessageAndTruncateAfterInFirebase,
  renameAiConversationInFirebase,
  submitAiFeedbackInFirebase,
  subscribeAiConversations,
  subscribeAiMessages,
  subscribeAiRuntimeConfig,
  truncateConversationMessagesAfterInFirebase,
} from "../../services/assistantFirestoreService";
import {
  enqueueOfflinePrompt,
  loadOfflinePromptQueue,
  prepareAssistantAttachment,
  removeOfflinePrompt,
  streamMaruthamAssistantClient,
  toAttachmentMeta,
  type OfflineQueuedPrompt,
  type PendingReminderAction,
  type StreamAttachmentPayload,
} from "../../services/assistantStreamClient";
import { createCustomFarmerReminderInFirebase } from "../../services/cropCalendarService";
import { hasFirebaseSessionForUid } from "../../services/firebase";
import {
  subscribeCrops,
  subscribeDatasets,
  subscribeExpenses,
  subscribeSchemes,
} from "../../services/firestoreService";
import { subscribeLivestockRecords } from "../../services/modulesFirestoreService";
import { subscribeFarmerCrops } from "../../services/personalizedFirestoreService";
import { buildSmartBotGroundingSummary } from "../../services/smartDataBotService";
import type {
  AiAssistantMessageRecord,
  AiAssistantSuggestedLink,
  AiAttachmentMeta,
  AiConversationRecord,
  AiRuntimeConfig,
  CropInfo,
  DatasetItem,
  FarmExpense,
  FarmerCropRecord,
  FarmerScheme,
  LivestockRecord,
  MandiPriceEntry,
  PreferredLanguage,
} from "../../types/marutham";

interface LocalChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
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
  pendingReminder?: PendingReminderAction | null;
  createdAt?: string;
}

const PROMPT_CARDS = [
  {
    id: "diagnose",
    titleKey: "assistant.promptDiagnoseTitle",
    subtitleKey: "assistant.promptDiagnoseSub",
    prompt:
      "Diagnose my crop problem: My crop leaves are showing yellowing, spots, and pest damage. Help me identify possible causes, ask clarifying questions if needed, and suggest organic and safe control options.",
    icon: Stethoscope,
  },
  {
    id: "schemes",
    titleKey: "assistant.promptSchemesTitle",
    subtitleKey: "assistant.promptSchemesSub",
    prompt:
      "Find government schemes for my state and farm profile right now. Explain eligibility criteria, benefits, required documents, and how to apply.",
    icon: Landmark,
  },
  {
    id: "recommend",
    titleKey: "assistant.promptRecommendTitle",
    subtitleKey: "assistant.promptRecommendSub",
    prompt:
      "Recommend suitable crops for my farm based on my district, soil type, irrigation availability, and live 7-day weather forecast.",
    icon: Sprout,
  },
  {
    id: "soil",
    titleKey: "assistant.promptSoilTitle",
    subtitleKey: "assistant.promptSoilSub",
    prompt:
      "Analyze my soil report values (pH, Nitrogen, Phosphorus, Potassium, Organic Carbon) and give me a structured soil health improvement plan in a clear table.",
    icon: FlaskConical,
  },
  {
    id: "fertilizer",
    titleKey: "assistant.promptFertilizerTitle",
    subtitleKey: "assistant.promptFertilizerSub",
    prompt:
      "Calculate fertilizer requirements (Urea, DAP, MOP, and compost/FYM split doses) for my crop and farmland acreage.",
    icon: Calculator,
  },
  {
    id: "mandi",
    titleKey: "assistant.promptMandiTitle",
    subtitleKey: "assistant.promptMandiSub",
    prompt:
      "Find today's mandi prices and market trends for my main crops and nearby districts.",
    icon: TrendingUp,
  },
];

const MODEL_CHOICES = [
  {
    id: "gemini-4-hydrogen",
    label: "Marutham Fast",
    description: "Balanced speed & live agronomy tools",
  },
  {
    id: "gemini-3.1-flash-lite",
    label: "Marutham Lite",
    description: "Ultra-fast everyday farming queries",
  },
];

const TOOL_LABELS: Record<string, string> = {
  get_farm_profile: "Reading farm profile",
  search_verified_schemes: "Checking Central & State schemes",
  check_scheme_eligibility: "Evaluating scheme eligibility",
  get_weather: "Checking live Open-Meteo weather",
  get_mandi_prices: "Fetching mandi market rates",
  search_crop_knowledge: "Consulting crop catalog",
  search_knowledge_library: "Checking PlantVillage & IP102 guide",
  get_crop_calendar: "Building crop calendar stages",
  get_soil_information: "Analyzing soil nutrient norms",
  calculate_fertiliser: "Calculating NPK & bag doses",
  calculate_farm_profit: "Calculating farm revenue & ROI",
  get_irrigation_advice: "Computing weather-smart irrigation",
  get_farm_expenses: "Reviewing farm expenses & revenue",
  get_farm_income: "Summarizing harvest earnings",
  search_agricultural_experts: "Checking KVK expert Q&A",
  analyse_crop_image: "Preparing Crop Doctor analysis link",
  create_farm_reminder: "Preparing farm reminder card",
  navigate_to_module: "Preparing Marutham module link",
};

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

const THEME_STORAGE_KEY = "marutham_ai_theme";

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getDynamicGreeting(fullName?: string): string {
  const hour = new Date().getHours();
  const timeSalutation =
    hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const firstName = fullName?.trim().split(/\s+/)[0];
  return firstName ? `${timeSalutation}, ${firstName}` : `${timeSalutation}, Farmer`;
}

function getFriendlyModelLabel(modelId?: string, provider?: string): string {
  if (provider === "openai_compatible") return "Marutham Backup";
  if (modelId === "gemini-3.1-flash-lite") return "Marutham Lite";
  if (modelId === "gemini-4-hydrogen") return "Marutham Fast";
  return "Marutham AI";
}

export function MaruthamAssistantPage() {
  const { user, logout } = useAuth();
  const { language, setLanguage, availableLanguages, speechLocale, t } = useLanguage();
  const canPersistChats = Boolean(user?.id && hasFirebaseSessionForUid(user.id));

  // Theme & layout state
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === "dark";
    } catch {
      return false;
    }
  });
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  // Conversations & messages state
  const [conversations, setConversations] = useState<AiConversationRecord[]>([]);
  const [convSearch, setConvSearch] = useState("");
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [persistedMessages, setPersistedMessages] = useState<AiAssistantMessageRecord[]>([]);
  const [localMessages, setLocalMessages] = useState<LocalChatMessage[]>([]);

  // Rename conversation inline state
  const [renamingConvId, setRenamingConvId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");

  // Edit user message inline state
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editMsgDraft, setEditMsgDraft] = useState("");

  // Runtime AI config & network status
  const [aiConfig, setAiConfig] = useState<AiRuntimeConfig>(DEFAULT_AI_RUNTIME_CONFIG);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [offlineQueue, setOfflineQueue] = useState<OfflineQueuedPrompt[]>(() =>
    loadOfflinePromptQueue()
  );

  // Composer & streaming state
  const [input, setInput] = useState("");
  const [selectedModel, setSelectedModel] = useState<string>("gemini-4-hydrogen");
  const [attachments, setAttachments] = useState<StreamAttachmentPayload[]>([]);
  const [attachmentPreviewsByMsgId, setAttachmentPreviewsByMsgId] = useState<
    Record<string, AiAttachmentMeta[]>
  >({});
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  const [streaming, setStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [streamingStatus, setStreamingStatus] = useState<string>(t("assistant.thinking"));
  const [activeToolName, setActiveToolName] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [lastFailedQuestion, setLastFailedQuestion] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);

  const [pendingRemindersByMsgId, setPendingRemindersByMsgId] = useState<
    Record<string, PendingReminderAction & { saved?: boolean }>
  >({});

  // Farm grounding data subscriptions
  const [schemes, setSchemes] = useState<FarmerScheme[]>([]);
  const [crops, setCrops] = useState<CropInfo[]>([]);
  const [datasets, setDatasets] = useState<DatasetItem[]>([]);
  const [farmerCrops, setFarmerCrops] = useState<FarmerCropRecord[]>([]);
  const [expenses, setExpenses] = useState<FarmExpense[]>([]);
  const [livestock, setLivestock] = useState<LivestockRecord[]>([]);
  const [mandiRates, setMandiRates] = useState<MandiPriceEntry[]>([]);

  // Voice input & output
  const [voiceOutputEnabled, setVoiceOutputEnabled] = useState(false);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const sttSupported = useMemo(() => {
    if (typeof window === "undefined") return false;
    const w = window as unknown as Record<string, unknown>;
    return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
  }, []);

  const ttsSupported = useMemo(() => {
    if (typeof window === "undefined") return false;
    return "speechSynthesis" in window;
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, darkMode ? "dark" : "light");
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  // Network online/offline listeners + Runtime Config
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    const unsubConfig = subscribeAiRuntimeConfig((cfg) => {
      setAiConfig(cfg);
      if (cfg.primaryModel) {
        setSelectedModel((prev) => prev || cfg.primaryModel);
      }
    });

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      unsubConfig();
    };
  }, []);

  // Grounded agriculture subscriptions
  useEffect(() => {
    const unsubs = [
      subscribeSchemes(setSchemes, () => {}, true),
      subscribeCrops(setCrops, () => {}),
      subscribeDatasets(setDatasets, () => {}),
      subscribeMandiPrices(setMandiRates, () => {}),
    ];
    if (canPersistChats && user?.id) {
      unsubs.push(
        subscribeFarmerCrops(user.id, setFarmerCrops),
        subscribeExpenses(user.id, setExpenses, () => {}),
        subscribeLivestockRecords(user.id, setLivestock, () => {}),
        subscribeAiConversations(
          user.id,
          (convs) => {
            setConversations(convs);
            setActiveConvId((prev) => {
              if (prev && convs.some((c) => c.id === prev)) return prev;
              return convs[0]?.id || null;
            });
          },
          () => {}
        )
      );
    }
    return () => unsubs.forEach((u) => u());
  }, [canPersistChats, user?.id]);

  useEffect(() => {
    if (!canPersistChats || !user?.id || !activeConvId) {
      setPersistedMessages([]);
      return;
    }
    const unsub = subscribeAiMessages(user.id, activeConvId, setPersistedMessages, () => {});
    return () => unsub();
  }, [canPersistChats, user?.id, activeConvId]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Auto-resize textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [input]);

  const filteredConversations = useMemo(() => {
    const term = convSearch.trim().toLowerCase();
    if (!term) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(term) ||
        c.lastMessagePreview.toLowerCase().includes(term) ||
        c.language.toLowerCase().includes(term)
    );
  }, [conversations, convSearch]);

  const displayedMessages: LocalChatMessage[] = useMemo(() => {
    let rawList: LocalChatMessage[] = [];
    if (canPersistChats && activeConvId) {
      rawList = persistedMessages.map((m) => ({
        id: m.id,
        role: m.role,
        text: m.content,
        modelVersion: m.modelVersion,
        provider: m.provider,
        toolsUsed: m.toolsUsed,
        citations: m.citations,
        suggestedLinks: m.suggestedLinks,
        attachments: attachmentPreviewsByMsgId[m.id] || m.attachments,
        latencyMs: m.latencyMs,
        tokenCount: m.tokenCount,
        editedAt: m.editedAt,
        feedback: m.feedback,
        pendingReminder: pendingRemindersByMsgId[m.id] || null,
        createdAt: m.createdAt,
      }));
    } else {
      rawList = localMessages;
    }
    const seenIds = new Set<string>();
    const unique: LocalChatMessage[] = [];
    for (const msg of rawList) {
      if (!seenIds.has(msg.id)) {
        seenIds.add(msg.id);
        unique.push(msg);
      }
    }
    return unique.sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || ""));
  }, [
    canPersistChats,
    activeConvId,
    persistedMessages,
    localMessages,
    pendingRemindersByMsgId,
    attachmentPreviewsByMsgId,
  ]);

  // Welcome state is active when no user prompt has been sent yet in the selected chat
  const hasUserMessages = useMemo(
    () => displayedMessages.some((m) => m.role === "user") || streaming,
    [displayedMessages, streaming]
  );

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [displayedMessages.length, streamingText, streaming]);

  const dynamicGreeting = useMemo(() => getDynamicGreeting(user?.fullName), [user?.fullName]);

  const speakText = useCallback(
    (msgId: string, text: string) => {
      if (!ttsSupported) return;
      try {
        if (speakingMsgId === msgId) {
          window.speechSynthesis.cancel();
          setSpeakingMsgId(null);
          return;
        }
        window.speechSynthesis.cancel();
        const plain = text
          .replace(/```[\s\S]*?```/g, " Code block omitted. ")
          .replace(/[#*_`~>|]/g, " ")
          .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
          .replace(/\s+/g, " ")
          .trim();
        const utter = new SpeechSynthesisUtterance(plain);
        const locale = speechLocale || "en-IN";
        utter.lang = locale;
        const langPrefix = locale.split("-")[0].toLowerCase();
        const voices = window.speechSynthesis.getVoices?.() || [];
        const matchedVoice =
          voices.find((v) => v.lang.toLowerCase() === locale.toLowerCase()) ||
          voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix));
        if (matchedVoice) {
          utter.voice = matchedVoice;
        }
        utter.rate = 0.98;
        utter.onend = () => setSpeakingMsgId(null);
        utter.onerror = () => setSpeakingMsgId(null);
        setSpeakingMsgId(msgId);
        window.speechSynthesis.speak(utter);
      } catch {
        setSpeakingMsgId(null);
      }
    },
    [speechLocale, speakingMsgId, ttsSupported]
  );

  const toggleVoiceInput = () => {
    if (!sttSupported) {
      setError("Voice input is not supported in this browser. Type your message below.");
      return;
    }
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    setError(null);
    const w = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognition;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
    };
    const RecCtor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!RecCtor) return;

    const rec = new RecCtor();
    rec.lang = speechLocale || "en-IN";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      if (transcript.trim()) {
        setInput((prev) => (prev ? `${prev} ${transcript.trim()}` : transcript.trim()));
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const handleFilesAdded = async (files: FileList | File[]) => {
    setError(null);
    const incomingList = Array.from(files);
    if (incomingList.length === 0) return;

    const availableSlots = 4 - attachments.length;
    if (availableSlots <= 0) {
      setError("You can attach up to 4 files per message.");
      return;
    }

    const toProcess = incomingList.slice(0, availableSlots);
    try {
      const prepared = await Promise.all(
        toProcess.map((file) =>
          ChatbotRetryManager.executeWithRetry(
            () => prepareAssistantAttachment(file),
            "Marutham File Upload",
            { maxRetries: 2 }
          )
        )
      );
      setAttachments((prev) => [...prev, ...prepared]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not attach selected file.");
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingFiles(false);
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      void handleFilesAdded(e.dataTransfer.files);
    }
  };

  const handleNewConversation = async () => {
    setError(null);
    setLastFailedQuestion(null);
    setEditingMsgId(null);
    if (streaming) {
      abortControllerRef.current?.abort();
    }
    if (!canPersistChats) {
      setActiveConvId(null);
      setLocalMessages([]);
      setMobileDrawerOpen(false);
      return;
    }
    try {
      const convId = await createAiConversationInFirebase({
        title: t("assistant.newChat"),
        language,
        greetingText: t("assistant.welcome"),
      });
      setActiveConvId(convId);
      setMobileDrawerOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("common.errorGeneric"));
    }
  };

  const handleCommitRename = async (convId: string) => {
    const nextTitle = renameDraft.trim();
    setRenamingConvId(null);
    if (!nextTitle) return;
    try {
      await renameAiConversationInFirebase(convId, nextTitle);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not rename conversation.");
    }
  };

  const handleDeleteConversation = async (convId: string) => {
    if (!canPersistChats || !user?.id) return;
    try {
      await deleteAiConversationInFirebase(user.id, convId);
      if (activeConvId === convId) {
        setActiveConvId(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete conversation.");
    }
  };

  const handleCopy = async (msgId: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(msgId);
      setTimeout(() => setCopiedId((prev) => (prev === msgId ? null : prev)), 2000);
    } catch {
      // clipboard permission restricted
    }
  };

  const handleFeedback = async (
    msg: LocalChatMessage,
    rating: "helpful" | "needs_improvement"
  ) => {
    if (!canPersistChats || !activeConvId) return;
    try {
      await submitAiFeedbackInFirebase({
        conversationId: activeConvId,
        messageId: msg.id,
        rating,
        module: "ai_assistant",
        language,
        toolsUsed: msg.toolsUsed,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit feedback.");
    }
  };

  const handleConfirmReminder = async (msgId: string, action: PendingReminderAction) => {
    if (!canPersistChats) {
      setError("Please sign in to save farm reminders.");
      return;
    }
    try {
      await createCustomFarmerReminderInFirebase({
        cropName: action.cropName,
        reminderType: action.reminderType,
        title: action.title,
        message: action.message,
        dueDate: action.dueDate,
        priority: action.priority,
      });
      setPendingRemindersByMsgId((prev) => ({
        ...prev,
        [msgId]: { ...action, saved: true },
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save farm reminder.");
    }
  };

  const buildGroundingPayloads = useCallback(() => {
    const datasetSummary = datasets
      .slice(0, 4)
      .map((d) => `- ${d.name} [${d.targetModule}]: ${d.rowCount} rows (${d.description})`)
      .join("\n");

    const farmerProfileSummary = user
      ? [
          `Farmer Location: ${[user.village, user.taluk, user.district, user.state].filter(Boolean).join(", ") || "India"}`,
          `Agro-Climatic Zone: ${user.agroClimaticZone || "Regional"}`,
          `Farmland Area: ${user.farmSizeAcres || 0} acres (${user.landOwnershipType || "Owner"})`,
          `Soil Type: ${user.soilType || "Not specified"}`,
          `Irrigation: ${user.irrigationAvailability || "Not specified"}`,
          farmerCrops.length > 0
            ? `Active Farmer Plots: ${farmerCrops
                .filter((c) => c.status === "active")
                .map((c) => `${c.cropName} (${c.growthStage}, ${c.areaAcres} ac)`)
                .join("; ")}`
            : user.mainCrops && user.mainCrops.length > 0
            ? `Main Crops: ${user.mainCrops.join(", ")}`
            : "",
        ]
          .filter(Boolean)
          .join("\n")
      : "";

    const smartBotSummary = buildSmartBotGroundingSummary(user?.id);
    const contextSummary = [
      farmerProfileSummary ? `Farmer Profile Context:\n${farmerProfileSummary}` : "",
      smartBotSummary,
      schemes.length > 0
        ? `Live Published Schemes Sample: ${schemes.slice(0, 12).map((s) => s.title).join(", ")}`
        : "",
      crops.length > 0 ? `Crop Library: ${crops.map((c) => c.cropName).join(", ")}` : "",
      datasetSummary ? `Admin Uploaded Datasets:\n${datasetSummary}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    const farmerContext: Record<string, unknown> = {
      uid: user?.id,
      fullName: user?.fullName,
      state: user?.state,
      district: user?.district,
      taluk: user?.taluk,
      village: user?.village,
      agroClimaticZone: user?.agroClimaticZone,
      farmSizeAcres: user?.farmSizeAcres,
      soilType: user?.soilType,
      irrigationAvailability: user?.irrigationAvailability,
      farmerCategory: user?.farmerCategory,
      incomeBracket: user?.incomeBracket,
      landOwnershipType: user?.landOwnershipType,
      rationCardCategory: user?.rationCardCategory,
      mainCrops: user?.mainCrops,
      hasLivestock: livestock.length > 0,
      activePlots: farmerCrops
        .filter((c) => c.status === "active")
        .slice(0, 10)
        .map((c) => ({
          cropName: c.cropName,
          growthStage: c.growthStage,
          areaAcres: c.areaAcres,
          plantingDate: c.plantingDate,
          soilType: c.soilType,
          irrigationType: c.irrigationType,
        })),
      expenses: expenses.slice(0, 25).map((ex) => ({
        date: ex.date,
        cropName: ex.cropName,
        type: ex.type,
        category: ex.category,
        amountInr: ex.amountInr,
        notes: ex.notes,
      })),
      liveSchemes: schemes.slice(0, 40).map((s) => ({
        id: s.id,
        title: s.title,
        ministryOrState: s.ministryOrState,
        level: s.level,
        stateApplicability: s.stateApplicability,
        category: s.category,
        benefitSummary: s.benefitSummary,
        eligibility: s.eligibility,
        officialUrl: s.officialUrl,
        deadline: s.deadline,
        helpline: s.helpline,
        isActive: s.isActive,
      })),
      liveMandiRates: mandiRates.slice(0, 25),
    };

    return { contextSummary, farmerContext };
  }, [user, farmerCrops, schemes, crops, datasets, livestock, expenses, mandiRates]);

  const executeAssistantStream = async (opts: {
    questionText: string;
    targetConvId: string | null;
    historyOverride?: Array<{ role: "user" | "assistant"; text: string }>;
    messageCountAfterUser?: number;
    requestAttachments?: StreamAttachmentPayload[];
  }) => {
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setStreaming(true);
    setStreamingText("");
    setStreamingStatus(t("assistant.thinking"));
    setActiveToolName(null);

    const { contextSummary, farmerContext } = buildGroundingPayloads();
    const historyToSend =
      opts.historyOverride ??
      displayedMessages.slice(-10).map((m) => ({ role: m.role, text: m.text }));

    let accumulatedText = "";

    try {
      const doneResult = await ChatbotRetryManager.executeWithRetry(
        () => {
          accumulatedText = "";
          setStreamingText("");
          return streamMaruthamAssistantClient(
            {
              question: opts.questionText,
              language,
              history: historyToSend,
              contextSummary: contextSummary || undefined,
              farmerContext,
              attachments: opts.requestAttachments || [],
              model: selectedModel,
            },
            {
              onStatus: (msg) => setStreamingStatus(msg),
              onToolStart: (tool) => {
                setActiveToolName(TOOL_LABELS[tool] || `Using ${tool.replace(/_/g, " ")}`);
              },
              onToolDone: () => setActiveToolName(null),
              onDelta: (delta) => {
                accumulatedText += delta;
                setStreamingText(accumulatedText);
              },
            },
            controller.signal
          );
        },
        "Marutham AI Assistant",
        { maxRetries: 2 }
      );

      let savedMsgId = `local-a-${Date.now()}`;
      if (canPersistChats && opts.targetConvId) {
        savedMsgId = await appendAiMessageInFirebase({
          conversationId: opts.targetConvId,
          role: "assistant",
          content: doneResult.reply,
          language,
          modelVersion: doneResult.modelVersion || selectedModel,
          provider: doneResult.provider || aiConfig.primaryProvider,
          toolsUsed: doneResult.toolsUsed,
          citations: doneResult.citations,
          suggestedLinks: doneResult.suggestedLinks,
          latencyMs: doneResult.latencyMs,
          tokenCount: doneResult.tokenCount,
          nextMessageCount: (opts.messageCountAfterUser ?? persistedMessages.length) + 1,
        });
      } else {
        setLocalMessages((prev) => [
          ...prev,
          {
            id: savedMsgId,
            role: "assistant",
            text: doneResult.reply,
            modelVersion: doneResult.modelVersion || selectedModel,
            provider: doneResult.provider || aiConfig.primaryProvider,
            toolsUsed: doneResult.toolsUsed,
            citations: doneResult.citations,
            suggestedLinks: doneResult.suggestedLinks,
            latencyMs: doneResult.latencyMs,
            tokenCount: doneResult.tokenCount,
            pendingReminder: doneResult.pendingReminderAction || null,
            createdAt: new Date().toISOString(),
          },
        ]);
      }

      if (doneResult.pendingReminderAction) {
        setPendingRemindersByMsgId((prev) => ({
          ...prev,
          [savedMsgId]: doneResult.pendingReminderAction!,
        }));
      }

      if (voiceOutputEnabled) {
        speakText(savedMsgId, doneResult.reply);
      }
    } catch (err) {
      const isAbort =
        (err instanceof Error && err.name === "AbortError") ||
        (err instanceof Error && err.message.toLowerCase().includes("stopped by user"));

      if (isAbort) {
        // Keep partial response if meaningful text arrived before user pressed Stop
        const partial = accumulatedText.trim();
        if (partial.length > 0) {
          const stoppedContent = `${partial}\n\n*(Response stopped by user)*`;
          if (canPersistChats && opts.targetConvId) {
            await appendAiMessageInFirebase({
              conversationId: opts.targetConvId,
              role: "assistant",
              content: stoppedContent,
              language,
              modelVersion: selectedModel,
              nextMessageCount: (opts.messageCountAfterUser ?? persistedMessages.length) + 1,
            }).catch(() => {});
          } else {
            setLocalMessages((prev) => [
              ...prev,
              {
                id: `local-a-${Date.now()}`,
                role: "assistant",
                text: stoppedContent,
                modelVersion: selectedModel,
                createdAt: new Date().toISOString(),
              },
            ]);
          }
        }
      } else {
        setLastFailedQuestion(opts.questionText);
        const rawMsg = err instanceof Error ? err.message : "Failed to reach Marutham AI.";
        if (!user && (/404|failed to fetch|network/i.test(rawMsg))) {
          setError(
            "Public Demo live AI backend is unavailable on this static host. All farm tools, Weather, Soil Health sample, and Crop Calendar remain available."
          );
        } else {
          setError(rawMsg);
        }
      }
    } finally {
      abortControllerRef.current = null;
      setStreaming(false);
      setStreamingText("");
      setActiveToolName(null);
    }
  };

  const [submitting, setSubmitting] = useState(false);

  const sendQuestion = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || streaming || submitting) return;

    setSubmitting(true);
    try {
      if (!aiConfig.enabled) {
        setError("Marutham AI is temporarily paused by the administrator for maintenance.");
        return;
      }

      if (!isOnline) {
        const updatedQueue = enqueueOfflinePrompt(trimmed, language);
        setOfflineQueue(updatedQueue);
        setInput("");
        setError("You appear to be offline. Your question has been queued and can be sent as soon as connection returns.");
        return;
      }

      setError(null);
      setLastFailedQuestion(null);
      const outgoingAttachments = [...attachments];
      const outgoingMeta = toAttachmentMeta(outgoingAttachments);

      setInput("");
      setAttachments([]);

      let targetConvId = activeConvId;
      let countAfterUser = persistedMessages.length + 1;

      try {
        if (canPersistChats) {
          if (!targetConvId) {
            targetConvId = await createAiConversationInFirebase({
              title: trimmed.slice(0, 64),
              language,
              greetingText: t("assistant.welcome"),
            });
            setActiveConvId(targetConvId);
            countAfterUser = 2; // greeting + user msg
          } else {
            countAfterUser = persistedMessages.length + 1;
          }
          const isFirstUserPrompt = persistedMessages.filter((m) => m.role === "user").length === 0;
          const userMsgId = await appendAiMessageInFirebase({
            conversationId: targetConvId,
            role: "user",
            content: trimmed,
            language,
            attachments: outgoingMeta,
            nextTitleIfFirstUserMsg: isFirstUserPrompt ? trimmed.slice(0, 64) : undefined,
            nextMessageCount: countAfterUser,
          });
          if (outgoingMeta.some((a) => Boolean(a.previewDataUrl))) {
            setAttachmentPreviewsByMsgId((prev) => ({ ...prev, [userMsgId]: outgoingMeta }));
          }
        } else {
          const localUserId = `local-u-${Date.now()}`;
          setLocalMessages((prev) => [
            ...prev,
            {
              id: localUserId,
              role: "user",
              text: trimmed,
              attachments: outgoingMeta,
              createdAt: new Date().toISOString(),
            },
          ]);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not save message.");
        return;
      }

      await executeAssistantStream({
        questionText: trimmed,
        targetConvId,
        messageCountAfterUser: countAfterUser,
        requestAttachments: outgoingAttachments,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEditedAndResend = async (msg: LocalChatMessage) => {
    const clean = editMsgDraft.trim();
    if (!clean || streaming) return;
    setEditingMsgId(null);
    setError(null);

    const msgIdx = displayedMessages.findIndex((m) => m.id === msg.id);
    const precedingHistory = (msgIdx > 0 ? displayedMessages.slice(0, msgIdx) : [])
      .slice(-10)
      .map((m) => ({ role: m.role, text: m.text }));

    if (canPersistChats && activeConvId && user?.id) {
      try {
        const remainingCount = await editUserMessageAndTruncateAfterInFirebase(
          user.id,
          activeConvId,
          msg.id,
          clean,
          language
        );
        await executeAssistantStream({
          questionText: clean,
          targetConvId: activeConvId,
          historyOverride: precedingHistory,
          messageCountAfterUser: remainingCount,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not resend edited message.");
      }
    } else {
      setLocalMessages((prev) => {
        const idx = prev.findIndex((m) => m.id === msg.id);
        const kept = idx >= 0 ? prev.slice(0, idx) : prev;
        return [
          ...kept,
          { ...msg, text: clean, editedAt: new Date().toISOString() },
        ];
      });
      await executeAssistantStream({
        questionText: clean,
        targetConvId: null,
        historyOverride: precedingHistory,
      });
    }
  };

  const handleRegenerateAssistant = async (assistantMsg: LocalChatMessage) => {
    if (streaming) return;
    const msgIdx = displayedMessages.findIndex((m) => m.id === assistantMsg.id);
    if (msgIdx < 0) return;

    // Find preceding user message
    let userMsgIdx = msgIdx - 1;
    while (userMsgIdx >= 0 && displayedMessages[userMsgIdx].role !== "user") {
      userMsgIdx -= 1;
    }
    if (userMsgIdx < 0) return;

    const userMsg = displayedMessages[userMsgIdx];
    const precedingHistory = displayedMessages
      .slice(0, userMsgIdx)
      .slice(-10)
      .map((m) => ({ role: m.role, text: m.text }));

    setError(null);

    if (canPersistChats && activeConvId && user?.id) {
      try {
        const remainingCount = await truncateConversationMessagesAfterInFirebase(
          user.id,
          activeConvId,
          assistantMsg.id,
          true
        );
        await executeAssistantStream({
          questionText: userMsg.text,
          targetConvId: activeConvId,
          historyOverride: precedingHistory,
          messageCountAfterUser: remainingCount,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not regenerate response.");
      }
    } else {
      setLocalMessages((prev) => {
        const idx = prev.findIndex((m) => m.id === assistantMsg.id);
        return idx >= 0 ? prev.slice(0, idx) : prev;
      });
      await executeAssistantStream({
        questionText: userMsg.text,
        targetConvId: null,
        historyOverride: precedingHistory,
      });
    }
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!streaming && input.trim()) {
        void sendQuestion(input);
      }
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendQuestion(input);
  };

  const handleSendQueuedPrompt = async (item: OfflineQueuedPrompt) => {
    if (!isOnline || streaming) return;
    setOfflineQueue(removeOfflinePrompt(item.id));
    setLanguage(item.language);
    await sendQuestion(item.question);
  };

  const userInitials = useMemo(() => {
    if (!user?.fullName) return "FA";
    return user.fullName
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || "")
      .join("");
  }, [user?.fullName]);

  const modelOptions = useMemo(() => {
    const base = [...MODEL_CHOICES];
    if (aiConfig.primaryProvider === "openai_compatible") {
      base.push({
        id: aiConfig.primaryModel || "gpt-4o-mini",
        label: "Marutham Backup Engine",
        description: "Admin-configured external model",
      });
    }
    return base;
  }, [aiConfig.primaryProvider, aiConfig.primaryModel]);

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#F3F7F3] dark:bg-[#0D1410] border-r border-[#DCE8DC] dark:border-slate-800">
      {/* Sidebar Header */}
      <div className="p-3.5 flex items-center justify-between gap-2 border-b border-[#DCE8DC]/80 dark:border-slate-800/80">
        <button
          type="button"
          onClick={() => void handleNewConversation()}
          className="flex-1 inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-semibold transition-colors shadow-xs"
        >
          <MessageSquarePlus className="w-4 h-4" />
          <span>{t("assistant.newChat")}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setSidebarOpen(false);
            setMobileDrawerOpen(false);
          }}
          aria-label="Collapse sidebar"
          className="p-2 rounded-xl text-[#4B5E50] dark:text-slate-400 hover:bg-[#E4EFE5] dark:hover:bg-slate-800"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
      </div>

      {/* Search Conversations */}
      <div className="px-3.5 pt-3 pb-2">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#5E7263] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={convSearch}
            onChange={(e) => setConvSearch(e.target.value)}
            placeholder={t("assistant.searchPlaceholder")}
            className="w-full pl-8 pr-7 py-2 rounded-xl border border-[#DCE8DC] dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-[#0F1F14] dark:text-slate-100 placeholder:text-[#7B8E80] focus:outline-none focus:border-[#16A34A]"
          />
          {convSearch && (
            <button
              type="button"
              onClick={() => setConvSearch("")}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F1F14] dark:hover:text-white"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Conversation History List */}
      <div className="flex-1 overflow-y-auto px-3 py-1 space-y-1">
        {!canPersistChats ? (
          <div className="m-1 rounded-xl border border-[#DCE8DC] dark:border-slate-800 bg-white/80 dark:bg-slate-900/60 p-3 text-xs text-[#4B5E50] dark:text-slate-300 space-y-2">
            <p className="leading-relaxed">
              {t("auth.guardSignInDesc")}
            </p>
            <Link
              to="/sign-in"
              className="inline-flex items-center gap-1 font-semibold text-[#0f4c29] dark:text-emerald-400 hover:underline"
            >
              <span>{t("nav.signIn")}</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
        ) : filteredConversations.length === 0 ? (
          <p className="px-2 py-4 text-xs text-[#5E7263] dark:text-slate-400 text-center">
            {convSearch.trim()
              ? t("common.noData")
              : t("assistant.noChats")}
          </p>
        ) : (
          filteredConversations.map((conv) => {
            const isActive = conv.id === activeConvId;
            const isRenaming = renamingConvId === conv.id;
            return (
              <div
                key={conv.id}
                className={`group flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs transition-colors ${
                  isActive
                    ? "bg-[#E2F2E5] dark:bg-emerald-950/60 text-[#0F1F14] dark:text-emerald-100 border border-[#B8D9BE] dark:border-emerald-800/70"
                    : "text-[#334438] dark:text-slate-300 hover:bg-[#EAF2EA] dark:hover:bg-slate-800/70 border border-transparent"
                }`}
              >
                {isRenaming ? (
                  <div className="flex-1 flex items-center gap-1">
                    <input
                      type="text"
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void handleCommitRename(conv.id);
                        if (e.key === "Escape") setRenamingConvId(null);
                      }}
                      autoFocus
                      className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-[#16A34A] bg-white dark:bg-slate-900 text-xs text-[#0F1F14] dark:text-slate-100 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCommitRename(conv.id)}
                      aria-label="Save conversation name"
                      className="p-1 text-[#15803D] dark:text-emerald-400"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenamingConvId(null)}
                      aria-label="Cancel rename"
                      className="p-1 text-[#64748B]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveConvId(conv.id);
                        setMobileDrawerOpen(false);
                      }}
                      className="flex-1 text-left min-w-0"
                    >
                      <p className="font-medium truncate">{conv.title}</p>
                      <p className="text-[11px] text-[#5E7263] dark:text-slate-400 truncate mt-0.5">
                        {conv.language} · {conv.messageCount} msgs
                      </p>
                    </button>
                    <div className="flex items-center gap-0.5 opacity-80 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingConvId(conv.id);
                          setRenameDraft(conv.title);
                        }}
                        aria-label={`Rename ${conv.title}`}
                        className="p-1 rounded-md text-[#5E7263] dark:text-slate-400 hover:text-[#0f4c29] dark:hover:text-emerald-300 hover:bg-white/70 dark:hover:bg-slate-700"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteConversation(conv.id)}
                        aria-label={`Delete ${conv.title}`}
                        className="p-1 rounded-md text-[#5E7263] dark:text-slate-400 hover:text-[#991B1B] dark:hover:text-red-400 hover:bg-white/70 dark:hover:bg-slate-700"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* User Profile Menu */}
      <div className="relative p-3 border-t border-[#DCE8DC]/80 dark:border-slate-800/80">
        {profileMenuOpen && (
          <div className="absolute bottom-full left-3 right-3 mb-2 rounded-2xl border border-[#DCE8DC] dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-1.5 text-xs z-30">
            <Link
              to="/my-farm"
              onClick={() => setProfileMenuOpen(false)}
              className="flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-[#F3F7F3] dark:hover:bg-slate-800 text-[#0F1F14] dark:text-slate-100"
            >
              <Tractor className="w-3.5 h-3.5 text-[#16A34A]" />
              <span>{t("nav.myFarm")}</span>
            </Link>
            <Link
              to="/crop-doctor"
              onClick={() => setProfileMenuOpen(false)}
              className="flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-[#F3F7F3] dark:hover:bg-slate-800 text-[#0F1F14] dark:text-slate-100"
            >
              <Stethoscope className="w-3.5 h-3.5 text-[#16A34A]" />
              <span>{t("cropDoctor.title")}</span>
            </Link>
            <Link
              to="/schemes"
              onClick={() => setProfileMenuOpen(false)}
              className="flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-[#F3F7F3] dark:hover:bg-slate-800 text-[#0F1F14] dark:text-slate-100"
            >
              <Landmark className="w-3.5 h-3.5 text-[#16A34A]" />
              <span>{t("schemes.title")}</span>
            </Link>
            <div className="my-1 border-t border-[#EEF4EE] dark:border-slate-800" />
            {user ? (
              <button
                type="button"
                onClick={() => {
                  setProfileMenuOpen(false);
                  void logout();
                }}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-[#FEF2F2] dark:hover:bg-red-950/40 text-[#991B1B] dark:text-red-300 font-medium"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{t("nav.signOut")}</span>
              </button>
            ) : (
              <Link
                to="/sign-in"
                onClick={() => setProfileMenuOpen(false)}
                className="flex items-center gap-2 px-3 py-2 rounded-xl hover:bg-[#EAF5EC] dark:hover:bg-emerald-950/50 text-[#0f4c29] dark:text-emerald-300 font-semibold"
              >
                <User className="w-3.5 h-3.5" />
                <span>{t("nav.signIn")}</span>
              </Link>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => setProfileMenuOpen((v) => !v)}
          className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-[#E4EFE5] dark:hover:bg-slate-800/80 transition-colors text-left"
        >
          <div className="w-8 h-8 rounded-full bg-[#0f4c29] dark:bg-emerald-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
            {userInitials}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-[#0F1F14] dark:text-slate-100 truncate">
              {user?.fullName || "Guest Farmer"}
            </p>
            <p className="text-[11px] text-[#5E7263] dark:text-slate-400 truncate">
              {user?.district
                ? `${user.district}${user.state ? `, ${user.state}` : ""}`
                : "Tap for farm shortcuts"}
            </p>
          </div>
          <ChevronDown className="w-3.5 h-3.5 text-[#5E7263] dark:text-slate-400 shrink-0" />
        </button>
      </div>
    </div>
  );

  return (
    <div className={darkMode ? "dark" : ""}>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingFiles(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node)) return;
          setIsDraggingFiles(false);
        }}
        onDrop={handleDrop}
        className="relative flex h-[calc(100vh-4.25rem)] min-h-[600px] w-full overflow-hidden bg-[#F9FBF9] dark:bg-[#090F0B] text-[#0F1F14] dark:text-slate-100 transition-colors"
      >
        {/* Drag-and-Drop Overlay */}
        {isDraggingFiles && (
          <div className="absolute inset-0 z-50 bg-[#0f4c29]/15 dark:bg-emerald-950/60 backdrop-blur-[2px] border-2 border-dashed border-[#16A34A] flex flex-col items-center justify-center gap-2 pointer-events-none">
            <div className="w-12 h-12 rounded-2xl bg-white dark:bg-slate-900 shadow-md flex items-center justify-center text-[#16A34A]">
              <Upload className="w-6 h-6" />
            </div>
            <p className="text-sm font-semibold text-[#0F1F14] dark:text-white">
              Drop crop photos or soil/farm documents here
            </p>
            <p className="text-xs text-[#4B5E50] dark:text-slate-300">
              Supports JPG, PNG, WEBP, PDF, TXT, CSV, JSON (up to 6 MB each)
            </p>
          </div>
        )}

        {/* Desktop Sidebar */}
        {sidebarOpen && <aside className="hidden lg:block w-72 shrink-0 h-full">{sidebarContent}</aside>}

        {/* Mobile Drawer Sidebar */}
        {mobileDrawerOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
              onClick={() => setMobileDrawerOpen(false)}
            />
            <aside className="relative w-72 max-w-[85vw] h-full z-10 shadow-2xl">
              {sidebarContent}
            </aside>
          </div>
        )}

        {/* Main Conversational Workspace */}
        <section className="flex-1 flex flex-col min-w-0 h-full">
          {/* Workspace Top Header */}
          <header className="px-4 sm:px-6 py-2.5 border-b border-[#E2ECE2] dark:border-slate-800 bg-white/85 dark:bg-[#0D1410]/90 backdrop-blur-md flex flex-wrap items-center justify-between gap-2 z-20">
            <div className="flex items-center gap-2">
              {!sidebarOpen && (
                <button
                  type="button"
                  onClick={() => setSidebarOpen(true)}
                  aria-label="Open sidebar"
                  className="hidden lg:inline-flex p-2 rounded-xl text-[#4B5E50] dark:text-slate-300 hover:bg-[#EAF5EC] dark:hover:bg-slate-800"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(true)}
                aria-label="Open conversations menu"
                className="lg:hidden p-2 rounded-xl text-[#4B5E50] dark:text-slate-300 hover:bg-[#EAF5EC] dark:hover:bg-slate-800"
              >
                <Menu className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-[#0f4c29] dark:bg-emerald-600 text-white flex items-center justify-center shadow-xs">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="font-display text-sm sm:text-base font-bold text-[#14532D] dark:text-emerald-300 leading-tight">
                      {t("assistant.title")}
                    </h1>
                    <select
                      aria-label="Select AI Model"
                      value={selectedModel}
                      onChange={(e) => setSelectedModel(e.target.value)}
                      className="text-xs font-medium px-2 py-1 rounded-lg border border-[#DCE8DC] dark:border-slate-700 bg-[#F4F9F4] dark:bg-slate-800 text-[#14532D] dark:text-emerald-200 focus:outline-none"
                    >
                      {modelOptions.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 px-2 py-1 rounded-lg border border-[#DCE8DC] dark:border-slate-700 bg-white dark:bg-slate-800">
                <Languages className="w-3.5 h-3.5 text-[#16A34A] dark:text-emerald-400" />
                <select
                  aria-label={t("common.selectLanguage")}
                  value={language}
                  onChange={(e) => void setLanguage(e.target.value as PreferredLanguage)}
                  className="bg-transparent text-xs font-medium text-[#0F1F14] dark:text-slate-100 focus:outline-none"
                >
                  {availableLanguages.map((l) => (
                    <option key={l.value} value={l.value} className="dark:bg-slate-900">
                      {l.nativeLabel}
                    </option>
                  ))}
                </select>
              </div>

              {ttsSupported && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !voiceOutputEnabled;
                    setVoiceOutputEnabled(next);
                    if (!next) {
                      window.speechSynthesis.cancel();
                      setSpeakingMsgId(null);
                    }
                  }}
                  title={voiceOutputEnabled ? t("assistant.voiceAutoOn") : t("assistant.voiceAutoOff")}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                    voiceOutputEnabled
                      ? "border-[#16A34A] bg-[#EAF5EC] dark:bg-emerald-950/60 text-[#0f4c29] dark:text-emerald-300"
                      : "border-[#DCE8DC] dark:border-slate-700 bg-white dark:bg-slate-800 text-[#4B5E50] dark:text-slate-300"
                  }`}
                >
                  {voiceOutputEnabled ? (
                    <Volume2 className="w-3.5 h-3.5" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">
                    {voiceOutputEnabled ? t("assistant.voiceAutoOn") : t("assistant.listenBtn")}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setDarkMode((prev) => !prev)}
                aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
                title={darkMode ? "Switch to light mode" : "Switch to dark mode"}
                className="p-2 rounded-lg border border-[#DCE8DC] dark:border-slate-700 bg-white dark:bg-slate-800 text-[#4B5E50] dark:text-slate-200 hover:bg-[#EAF5EC] dark:hover:bg-slate-700 transition-colors"
              >
                {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </header>

          {/* Banners: Offline / Admin Maintenance (never shows AI diagnostic alerts) */}
          {(!isOnline || !aiConfig.enabled) && (
            <div className="px-4 sm:px-6 pt-2 space-y-2 max-w-4xl w-full mx-auto">
              {!aiConfig.enabled && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 px-3.5 py-2 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>
                    Marutham AI is temporarily unavailable. Quick modules like Weather, Schemes, and My Farm remain available.
                  </span>
                </div>
              )}

              {!isOnline && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 font-medium">
                      <WifiOff className="w-4 h-4 shrink-0" />
                      <span>
                        Offline Farming Mode: {offlineQueue.length} {offlineQueue.length === 1 ? "question" : "questions"} queued. Prompts submitted now will sync when reconnected.
                      </span>
                    </span>
                    <div className="flex items-center gap-2">
                      <Link to="/crop-library" className="underline font-semibold">
                        Crop Library
                      </Link>
                      <span>·</span>
                      <Link to="/schemes" className="underline font-semibold">
                        Schemes
                      </Link>
                    </div>
                  </div>
                  {offlineQueue.length > 0 && (
                    <div className="space-y-1 pt-1 border-t border-amber-200/70 dark:border-amber-800/70">
                      {offlineQueue.slice(0, 3).map((item) => (
                        <div key={item.id} className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="truncate">Queued: &ldquo;{item.question}&rdquo;</span>
                          <button
                            type="button"
                            onClick={() => setOfflineQueue(removeOfflinePrompt(item.id))}
                            className="shrink-0 underline text-amber-800 dark:text-amber-300"
                          >
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {isOnline && offlineQueue.length > 0 && (
            <div className="px-4 sm:px-6 pt-2 max-w-4xl w-full mx-auto">
              <div className="rounded-xl border border-[#B8D9BE] bg-[#EAF5EC] dark:bg-emerald-950/40 dark:border-emerald-800 px-3.5 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-[#14532D] dark:text-emerald-200">
                  {offlineQueue.length} queued offline {offlineQueue.length === 1 ? "question" : "questions"} ready to send.
                </span>
                <button
                  type="button"
                  onClick={() => void handleSendQueuedPrompt(offlineQueue[0])}
                  disabled={streaming}
                  className="px-3 py-1 rounded-lg bg-[#0f4c29] dark:bg-emerald-600 text-white font-semibold hover:bg-[#14532D]"
                >
                  Send Next Queued
                </button>
              </div>
            </div>
          )}

          {/* Main Scrollable Chat Viewport */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
            <div className="max-w-4xl mx-auto">
              {!hasUserMessages ? (
                /* Gemini-inspired Clean AI Homepage / Welcome Canvas */
                <div className="py-4 sm:py-8 space-y-8">
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-xs font-semibold uppercase tracking-wider text-[#16A34A] dark:text-emerald-400">
                        {user?.district ? `${user.district}, ${user.state || "India"}` : "Marutham Agronomy Intelligence"}
                      </p>
                      {!user && (
                        <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-[#EAF5EC] dark:bg-emerald-950/60 border border-[#B8D9BE] dark:border-emerald-800 text-[#14532D] dark:text-emerald-300">
                          Public Demo Mode · Live AI limited to 4 queries / 15 min per visitor
                        </span>
                      )}
                    </div>
                    <h2 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-[#0F1F14] dark:text-white">
                      {dynamicGreeting}
                    </h2>
                    <p className="text-sm sm:text-base text-[#3E5243] dark:text-slate-300 max-w-2xl leading-relaxed">
                      {t("assistant.welcome")}
                    </p>
                  </div>

                  {/* 6 Suggested Prompt Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {PROMPT_CARDS.map((card) => {
                      const Icon = card.icon;
                      return (
                        <button
                          key={card.id}
                          type="button"
                          onClick={() => void sendQuestion(card.prompt)}
                          className="group text-left rounded-2xl border border-[#DCE8DC] dark:border-slate-800 bg-white dark:bg-[#111914] hover:border-[#16A34A] dark:hover:border-emerald-600 hover:shadow-sm p-4 transition-all flex flex-col justify-between gap-3"
                        >
                          <div className="space-y-1.5">
                            <div className="w-8 h-8 rounded-xl bg-[#EAF5EC] dark:bg-emerald-950/60 text-[#15803D] dark:text-emerald-400 flex items-center justify-center">
                              <Icon className="w-4 h-4" />
                            </div>
                            <h3 className="text-sm font-semibold text-[#0F1F14] dark:text-slate-100 group-hover:text-[#0f4c29] dark:group-hover:text-emerald-300">
                              {t(card.titleKey)}
                            </h3>
                            <p className="text-xs text-[#5E7263] dark:text-slate-400 leading-relaxed">
                              {t(card.subtitleKey)}
                            </p>
                          </div>
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#15803D] dark:text-emerald-400 opacity-80 group-hover:opacity-100">
                            <span>{t("home.askMaruthamAi")}</span>
                            <ArrowRight className="w-3 h-3" />
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Quick Workspace Shortcuts */}
                  <div className="pt-2 flex flex-wrap items-center gap-2 text-xs text-[#4B5E50] dark:text-slate-400">
                    <span className="font-medium">{t("common.allServices")}:</span>
                    <Link
                      to="/crop-doctor"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DCE8DC] dark:border-slate-800 bg-white dark:bg-[#111914] hover:bg-[#EAF5EC] dark:hover:bg-slate-800 font-medium"
                    >
                      <Camera className="w-3.5 h-3.5 text-[#16A34A]" />
                      <span>{t("nav.cropDoctor")}</span>
                    </Link>
                    <Link
                      to="/weather"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DCE8DC] dark:border-slate-800 bg-white dark:bg-[#111914] hover:bg-[#EAF5EC] dark:hover:bg-slate-800 font-medium"
                    >
                      <CloudSun className="w-3.5 h-3.5 text-[#16A34A]" />
                      <span>{t("nav.weather")}</span>
                    </Link>
                    <Link
                      to="/schemes"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DCE8DC] dark:border-slate-800 bg-white dark:bg-[#111914] hover:bg-[#EAF5EC] dark:hover:bg-slate-800 font-medium"
                    >
                      <Landmark className="w-3.5 h-3.5 text-[#16A34A]" />
                      <span>{t("nav.schemes")}</span>
                    </Link>
                    <Link
                      to="/my-farm"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DCE8DC] dark:border-slate-800 bg-white dark:bg-[#111914] hover:bg-[#EAF5EC] dark:hover:bg-slate-800 font-medium"
                    >
                      <Tractor className="w-3.5 h-3.5 text-[#16A34A]" />
                      <span>{t("nav.myFarm")}</span>
                    </Link>
                  </div>
                </div>
              ) : (
                /* Active Conversational Thread */
                <div className="space-y-6 pb-4">
                  {displayedMessages.map((msg) => {
                    const isUser = msg.role === "user";
                    const isEditing = editingMsgId === msg.id;

                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
                      >
                        {isUser ? (
                          <div className="max-w-[85%] sm:max-w-[75%] space-y-2">
                            {isEditing ? (
                              <div className="rounded-2xl border border-[#16A34A] bg-white dark:bg-slate-900 p-3 shadow-sm space-y-2 w-full max-w-full sm:min-w-[360px]">
                                <textarea
                                  value={editMsgDraft}
                                  onChange={(e) => setEditMsgDraft(e.target.value)}
                                  rows={3}
                                  className="w-full rounded-xl border border-[#DCE8DC] dark:border-slate-700 bg-[#F9FBF9] dark:bg-slate-800 p-2.5 text-sm text-[#0F1F14] dark:text-slate-100 focus:outline-none focus:border-[#16A34A]"
                                />
                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setEditingMsgId(null)}
                                    className="px-3 py-1.5 rounded-lg text-xs font-medium text-[#4B5E50] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleSaveEditedAndResend(msg)}
                                    disabled={!editMsgDraft.trim() || streaming}
                                    className="px-3 py-1.5 rounded-lg bg-[#0f4c29] dark:bg-emerald-600 text-white text-xs font-semibold hover:bg-[#14532D] disabled:opacity-50"
                                  >
                                    Save &amp; Resend
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="group flex flex-col items-end">
                                <div className="rounded-2xl rounded-tr-sm bg-[#0f4c29] dark:bg-emerald-700 text-white px-4 py-3 text-[14.5px] leading-relaxed shadow-xs space-y-2">
                                  {msg.attachments && msg.attachments.length > 0 && (
                                    <div className="flex flex-wrap gap-2 pb-1">
                                      {msg.attachments.map((att) => (
                                        <div
                                          key={att.id}
                                          className="flex items-center gap-2 rounded-xl bg-black/20 px-2.5 py-1.5 text-xs"
                                        >
                                          {att.previewDataUrl ? (
                                            <SmartImage
                                              src={att.previewDataUrl}
                                              alt={att.name}
                                              fallbackTitle={att.name}
                                              containerClassName="w-8 h-8 rounded overflow-hidden shrink-0"
                                              className="w-8 h-8 rounded object-cover"
                                            />
                                          ) : att.kind === "image" ? (
                                            <ImageIcon className="w-3.5 h-3.5" />
                                          ) : (
                                            <FileText className="w-3.5 h-3.5" />
                                          )}
                                          <span className="truncate max-w-[140px]">{att.name}</span>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                  <p className="whitespace-pre-wrap">{msg.text}</p>
                                </div>

                                <div className="flex items-center gap-2 mt-1 px-1 text-[11px] text-[#5E7263] dark:text-slate-400 opacity-90 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity">
                                  {msg.editedAt && <span>Edited</span>}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingMsgId(msg.id);
                                      setEditMsgDraft(msg.text);
                                    }}
                                    disabled={streaming}
                                    className="inline-flex items-center gap-1 hover:text-[#0f4c29] dark:hover:text-emerald-300"
                                  >
                                    <Pencil className="w-3 h-3" />
                                    <span>Edit</span>
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        ) : (
                          /* Assistant Message Bubble */
                          <div className="w-full flex items-start gap-3">
                            <div className="w-8 h-8 rounded-xl bg-[#EAF5EC] dark:bg-emerald-950/70 border border-[#CFE4D0] dark:border-emerald-800 text-[#0f4c29] dark:text-emerald-300 flex items-center justify-center shrink-0 mt-0.5">
                              <Sparkles className="w-4 h-4" />
                            </div>

                            <div className="flex-1 min-w-0 space-y-2.5">
                              <div className="rounded-2xl border border-[#DCE8DC] dark:border-slate-800 bg-white dark:bg-[#111914] px-4 sm:px-5 py-4 shadow-xs text-[#0F1F14] dark:text-slate-100">
                                <MarkdownRenderer content={msg.text} dark={darkMode} />

                                {/* Clickable Module Links */}
                                {msg.suggestedLinks && msg.suggestedLinks.length > 0 && (
                                  <div className="mt-3 pt-3 border-t border-[#EEF4EE] dark:border-slate-800 flex flex-wrap gap-2">
                                    {msg.suggestedLinks.map((lnk) => (
                                      <Link
                                        key={lnk.path}
                                        to={lnk.path}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F4F9F4] dark:bg-slate-800 border border-[#CFE4D0] dark:border-slate-700 text-xs font-semibold text-[#14532D] dark:text-emerald-300 hover:bg-[#EAF5EC] dark:hover:bg-slate-700"
                                      >
                                        <span>{lnk.label}</span>
                                        <ArrowRight className="w-3 h-3" />
                                      </Link>
                                    ))}
                                  </div>
                                )}

                                {/* Proposed Farm Reminder Card */}
                                {msg.pendingReminder && (
                                  <div className="mt-3 rounded-xl border border-[#CFE4D0] dark:border-emerald-900 bg-[#F4F9F4] dark:bg-emerald-950/30 p-3.5 text-xs space-y-2">
                                    <p className="font-bold text-[#14532D] dark:text-emerald-300 flex items-center gap-1.5">
                                      <BellPlus className="w-4 h-4" />
                                      <span>
                                        Proposed Farm Reminder ({msg.pendingReminder.dueDate})
                                      </span>
                                    </p>
                                    <p className="text-[#0F1F14] dark:text-slate-100">
                                      <strong>{msg.pendingReminder.title}</strong>
                                      {msg.pendingReminder.cropName
                                        ? ` · ${msg.pendingReminder.cropName}`
                                        : ""}
                                    </p>
                                    <p className="text-[#4B5E50] dark:text-slate-300">
                                      {msg.pendingReminder.message}
                                    </p>
                                    {(pendingRemindersByMsgId[msg.id]?.saved ?? false) ? (
                                      <p className="text-[#166534] dark:text-emerald-400 font-semibold inline-flex items-center gap-1">
                                        <Check className="w-3.5 h-3.5" />
                                        <span>Saved to Crop Calendar Reminders</span>
                                      </p>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleConfirmReminder(msg.id, msg.pendingReminder!)
                                        }
                                        className="px-3 py-1.5 rounded-lg bg-[#0f4c29] dark:bg-emerald-600 hover:bg-[#14532D] text-white font-semibold"
                                      >
                                        Confirm &amp; Save Reminder
                                      </button>
                                    )}
                                  </div>
                                )}

                                {/* Compact Metadata Footer */}
                                {msg.id !== "welcome" &&
                                  (msg.citations?.length ||
                                    msg.toolsUsed?.length ||
                                    msg.latencyMs) && (
                                    <p className="mt-3 pt-2.5 border-t border-[#EEF4EE] dark:border-slate-800 text-[11px] text-[#5E7263] dark:text-slate-400 leading-relaxed">
                                      <span>
                                        {getFriendlyModelLabel(msg.modelVersion, msg.provider)}
                                      </span>
                                      {msg.latencyMs ? (
                                        <span> · {(msg.latencyMs / 1000).toFixed(1)}s</span>
                                      ) : null}
                                      {msg.citations && msg.citations.length > 0 ? (
                                        <span> · Sources: {msg.citations.join(" · ")}</span>
                                      ) : null}
                                    </p>
                                  )}
                              </div>

                              {/* Assistant Message Action Bar */}
                              {msg.id !== "welcome" && (
                                <div className="flex flex-wrap items-center gap-3 px-1 text-xs text-[#5E7263] dark:text-slate-400">
                                    <button
                                      type="button"
                                      onClick={() => void handleCopy(msg.id, msg.text)}
                                      className="inline-flex items-center gap-1 hover:text-[#14532D] dark:hover:text-emerald-300"
                                    >
                                      {copiedId === msg.id ? (
                                        <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                                      ) : (
                                        <Copy className="w-3.5 h-3.5" />
                                      )}
                                      <span>{copiedId === msg.id ? t("assistant.copied") : t("assistant.copy")}</span>
                                    </button>

                                    {ttsSupported && (
                                      <button
                                        type="button"
                                        onClick={() => speakText(msg.id, msg.text)}
                                        className={`inline-flex items-center gap-1 hover:text-[#14532D] dark:hover:text-emerald-300 ${
                                          speakingMsgId === msg.id
                                            ? "text-[#15803D] dark:text-emerald-400 font-semibold"
                                            : ""
                                        }`}
                                      >
                                        {speakingMsgId === msg.id ? (
                                          <VolumeX className="w-3.5 h-3.5" />
                                        ) : (
                                          <Volume2 className="w-3.5 h-3.5" />
                                        )}
                                        <span>
                                          {speakingMsgId === msg.id
                                            ? t("assistant.stopSpeakingBtn")
                                            : t("assistant.listenBtn")}
                                        </span>
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      onClick={() => void handleRegenerateAssistant(msg)}
                                      disabled={streaming}
                                      className="inline-flex items-center gap-1 hover:text-[#14532D] dark:hover:text-emerald-300 disabled:opacity-40"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5" />
                                      <span>{t("common.retry")}</span>
                                    </button>

                                    {canPersistChats && activeConvId && (
                                      <>
                                        <span>·</span>
                                        <button
                                          type="button"
                                          onClick={() => void handleFeedback(msg, "helpful")}
                                          aria-label={t("assistant.helpful")}
                                          className={`inline-flex items-center gap-1 ${
                                            msg.feedback === "helpful"
                                              ? "text-[#15803D] dark:text-emerald-400 font-semibold"
                                              : "hover:text-[#14532D] dark:hover:text-emerald-300"
                                          }`}
                                        >
                                          <ThumbsUp className="w-3.5 h-3.5" />
                                          <span>{t("assistant.helpful")}</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            void handleFeedback(msg, "needs_improvement")
                                          }
                                          aria-label={t("assistant.needsImprovement")}
                                          className={`inline-flex items-center gap-1 ${
                                            msg.feedback === "needs_improvement"
                                              ? "text-[#991B1B] dark:text-red-400 font-semibold"
                                              : "hover:text-[#991B1B] dark:hover:text-red-400"
                                          }`}
                                        >
                                          <ThumbsDown className="w-3.5 h-3.5" />
                                          <span>{t("assistant.needsImprovement")}</span>
                                        </button>
                                      </>
                                    )}
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* Active Streaming Assistant Bubble */}
                  {streaming && (
                    <div className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-xl bg-[#EAF5EC] dark:bg-emerald-950/70 border border-[#CFE4D0] dark:border-emerald-800 text-[#0f4c29] dark:text-emerald-300 flex items-center justify-center shrink-0 mt-0.5">
                        <Sparkles className="w-4 h-4 animate-pulse" />
                      </div>
                      <div className="flex-1 min-w-0 rounded-2xl border border-[#CFE4D0] dark:border-emerald-900/70 bg-white dark:bg-[#111914] px-4 sm:px-5 py-4 shadow-xs">
                        {(activeToolName || !streamingText) && (
                          <p className="text-xs font-medium text-[#15803D] dark:text-emerald-400 mb-2 flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full bg-[#16A34A] dark:bg-emerald-400 animate-ping" />
                            <span>{activeToolName || streamingStatus}</span>
                          </p>
                        )}
                        {streamingText && (
                          <MarkdownRenderer content={streamingText} streaming dark={darkMode} />
                        )}
                      </div>
                    </div>
                  )}

                  <div ref={messagesEndRef} />
                </div>
              )}
            </div>
          </div>

          {/* Error Banner */}
          {error && (
            <div className="px-4 sm:px-6 pb-2">
              <div className="max-w-4xl mx-auto rounded-xl border border-[#FECACA] dark:border-red-900/70 bg-[#FEF2F2] dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-[#991B1B] dark:text-red-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
                {lastFailedQuestion && (
                  <button
                    type="button"
                    onClick={() => void sendQuestion(lastFailedQuestion)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-[#FECACA] dark:border-red-800 font-semibold"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Retry</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Composer Dock */}
          <div className="px-4 sm:px-6 pb-4 pt-2 bg-gradient-to-t from-[#F9FBF9] via-[#F9FBF9] to-transparent dark:from-[#090F0B] dark:via-[#090F0B]">
            <form
              onSubmit={handleSubmit}
              className="max-w-4xl mx-auto rounded-2xl border border-[#CBD8CB] dark:border-slate-700 bg-white dark:bg-[#111914] shadow-sm focus-within:border-[#16A34A] dark:focus-within:border-emerald-500 transition-colors p-2.5 sm:p-3 space-y-2"
            >
              {/* Pending Attachment Chips */}
              {attachments.length > 0 && (
                <div className="flex flex-wrap gap-2 px-1 pb-1">
                  {attachments.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center gap-2 rounded-xl border border-[#DCE8DC] dark:border-slate-700 bg-[#F4F9F4] dark:bg-slate-800 px-2.5 py-1.5 text-xs"
                    >
                      {att.previewDataUrl ? (
                        <SmartImage
                          src={att.previewDataUrl}
                          alt={att.name}
                          fallbackTitle={att.name}
                          containerClassName="w-7 h-7 rounded overflow-hidden shrink-0"
                          className="w-7 h-7 rounded object-cover"
                        />
                      ) : (
                        <FileText className="w-4 h-4 text-[#16A34A] dark:text-emerald-400" />
                      )}
                      <div className="min-w-0">
                        <p className="font-medium truncate max-w-[140px] text-[#0F1F14] dark:text-slate-100">
                          {att.name}
                        </p>
                        <p className="text-[10px] text-[#5E7263] dark:text-slate-400">
                          {formatFileSize(att.sizeBytes)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                        }
                        aria-label={`Remove ${att.name}`}
                        className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 text-[#5E7263] dark:text-slate-400"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleComposerKeyDown}
                disabled={!aiConfig.enabled}
                placeholder={
                  !aiConfig.enabled
                    ? "Marutham AI is temporarily paused by administrator"
                    : listening
                    ? t("assistant.voiceStop")
                    : t("assistant.composerPlaceholder")
                }
                className="w-full resize-none bg-transparent px-2 py-1.5 text-sm sm:text-[15px] text-[#0F1F14] dark:text-slate-100 placeholder:text-[#6B7F70] dark:placeholder:text-slate-500 focus:outline-none max-h-[180px]"
              />

              <div className="flex items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1.5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept=".jpg,.jpeg,.png,.webp,.pdf,.txt,.csv,.json"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files) {
                        void handleFilesAdded(e.target.files);
                        e.target.value = "";
                      }
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={!aiConfig.enabled || streaming || attachments.length >= 4}
                    title={t("assistant.attach")}
                    className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium text-[#4B5E50] dark:text-slate-300 hover:bg-[#EAF5EC] dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
                  >
                    <Paperclip className="w-4 h-4" />
                    <span className="hidden sm:inline">{t("assistant.attach")}</span>
                  </button>

                  <button
                    type="button"
                    onClick={toggleVoiceInput}
                    disabled={!aiConfig.enabled}
                    aria-label={
                      !sttSupported
                        ? "Voice input unavailable in this browser"
                        : listening
                        ? t("assistant.voiceStop")
                        : t("assistant.voiceStart")
                    }
                    title={
                      !sttSupported
                        ? `Voice dictation unavailable in this browser for ${language}. Type your message directly.`
                        : listening
                        ? t("assistant.voiceStop")
                        : `${t("assistant.voiceStart")} (${speechLocale || "en-IN"})`
                    }
                    className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors min-h-[38px] ${
                      !sttSupported
                        ? "text-[#94A3B8] dark:text-slate-500 hover:bg-[#F4F9F4] dark:hover:bg-slate-800"
                        : listening
                        ? "bg-[#FEF2F2] dark:bg-red-950/60 text-[#991B1B] dark:text-red-300"
                        : "text-[#4B5E50] dark:text-slate-300 hover:bg-[#EAF5EC] dark:hover:bg-slate-800"
                    }`}
                  >
                    {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    <span className="hidden sm:inline">
                      {!sttSupported
                        ? "Voice N/A"
                        : listening
                        ? t("assistant.voiceStop")
                        : `${t("assistant.voiceStart")} (${(speechLocale || "en-IN").split("-")[0].toUpperCase()})`}
                    </span>
                  </button>

                  <Link
                    to="/crop-doctor"
                    title={t("nav.cropDoctor")}
                    className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium text-[#4B5E50] dark:text-slate-300 hover:bg-[#EAF5EC] dark:hover:bg-slate-800 transition-colors"
                  >
                    <Camera className="w-4 h-4" />
                    <span className="hidden md:inline">{t("nav.cropDoctor")}</span>
                  </Link>
                </div>

                <div className="flex items-center gap-2">
                  {streaming ? (
                    <button
                      type="button"
                      onClick={() => abortControllerRef.current?.abort()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#991B1B] hover:bg-[#7F1D1D] text-white text-xs font-semibold transition-colors"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                      <span>{t("assistant.stop")}</span>
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={!aiConfig.enabled || !input.trim()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] dark:bg-emerald-600 dark:hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold transition-colors"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{t("assistant.send")}</span>
                    </button>
                  )}
                </div>
              </div>
            </form>

            <p className="max-w-4xl mx-auto mt-2 text-center text-[11px] text-[#5E7263] dark:text-slate-500">
              Grounded with live Open-Meteo weather, verified schemes, mandi data, and uploaded files. Verify chemical sprays via{" "}
              <Link
                to="/expert-connect"
                className="font-semibold text-[#14532D] dark:text-emerald-400 underline"
              >
                Expert Connect
              </Link>
              .
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}

import {
  AlertCircle,
  ArrowRight,
  BellPlus,
  Bot,
  CalendarDays,
  Camera,
  Check,
  CloudSun,
  Copy,
  Landmark,
  Loader2,
  MessageSquarePlus,
  Mic,
  MicOff,
  RefreshCw,
  Send,
  Stethoscope,
  ThumbsDown,
  ThumbsUp,
  Tractor,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { PageHeader } from "../../components/PageHeader";
import { useAuth } from "../../context/AuthContext";
import { SUPPORTED_LANGUAGES } from "../../data/indiaLocations";
import { subscribeMandiPrices } from "../../services/adminRealtimeService";
import { apiFetch } from "../../services/apiClient";
import {
  appendAiMessageInFirebase,
  createAiConversationInFirebase,
  deleteAiConversationInFirebase,
  submitAiFeedbackInFirebase,
  subscribeAiConversations,
  subscribeAiMessages,
} from "../../services/assistantFirestoreService";
import { createCustomFarmerReminderInFirebase } from "../../services/cropCalendarService";
import {
  subscribeCrops,
  subscribeDatasets,
  subscribeExpenses,
  subscribeSchemes,
} from "../../services/firestoreService";
import { subscribeLivestockRecords } from "../../services/modulesFirestoreService";
import { subscribeFarmerCrops } from "../../services/personalizedFirestoreService";
import type {
  AiAssistantMessageRecord,
  AiAssistantSuggestedLink,
  AiConversationRecord,
  CropInfo,
  DatasetItem,
  FarmExpense,
  FarmerCropRecord,
  FarmerReminderRecord,
  FarmerScheme,
  LivestockRecord,
  MandiPriceEntry,
  PreferredLanguage,
} from "../../types/marutham";

interface PendingReminderAction {
  title: string;
  cropName: string;
  reminderType: FarmerReminderRecord["reminderType"];
  dueDate: string;
  priority: FarmerReminderRecord["priority"];
  message: string;
}

interface AssistantApiPayload {
  reply: string;
  modelVersion?: string;
  toolsUsed?: string[];
  citations?: string[];
  suggestedLinks?: AiAssistantSuggestedLink[];
  pendingReminderAction?: PendingReminderAction | null;
}

interface LocalChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  modelVersion?: string;
  toolsUsed?: string[];
  citations?: string[];
  suggestedLinks?: AiAssistantSuggestedLink[];
  feedback?: "helpful" | "needs_improvement" | null;
  pendingReminder?: PendingReminderAction | null;
}

const EXACT_GREETING =
  "Welcome to MARUTHAM! 🌱 I'm your intelligent farming assistant. I can help you identify crop problems, discover government schemes, understand weather conditions, plan your crop calendar and manage your farm.\n\nFirst, tell me where your farm is located, or describe a farming problem you want to solve. How can I help you today?";

const STARTER_QUESTIONS = [
  "Which Central or State subsidies apply to my farm right now?",
  "Check live weather in my district and advise on irrigation/spraying",
  "Calculate Urea, DAP and MOP dose for 2 acres of paddy",
  "What organic IPM controls work for tomato early blight or whitefly?",
];

const SPEECH_LANG_MAP: Record<PreferredLanguage, string> = {
  English: "en-IN",
  Tamil: "ta-IN",
  Kannada: "kn-IN",
  Hindi: "hi-IN",
  Assamese: "as-IN",
  Telugu: "te-IN",
  Malayalam: "ml-IN",
  Marathi: "mr-IN",
  Gujarati: "gu-IN",
  Bengali: "bn-IN",
  Punjabi: "pa-IN",
  Odia: "or-IN",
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

export function MaruthamAssistantPage() {
  const { user } = useAuth();
  const isAuthenticatedFarmer = Boolean(user?.id && user.emailVerified);

  const [conversations, setConversations] = useState<AiConversationRecord[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [persistedMessages, setPersistedMessages] = useState<AiAssistantMessageRecord[]>([]);
  const [localMessages, setLocalMessages] = useState<LocalChatMessage[]>([
    { id: "welcome", role: "assistant", text: EXACT_GREETING },
  ]);

  const [pendingRemindersByMsgId, setPendingRemindersByMsgId] = useState<
    Record<string, PendingReminderAction & { saved?: boolean }>
  >({});
  const [lastFailedQuestion, setLastFailedQuestion] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [input, setInput] = useState("");
  const [language, setLanguage] = useState<PreferredLanguage>(
    user?.preferredLanguage || "English"
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [schemes, setSchemes] = useState<FarmerScheme[]>([]);
  const [crops, setCrops] = useState<CropInfo[]>([]);
  const [datasets, setDatasets] = useState<DatasetItem[]>([]);
  const [farmerCrops, setFarmerCrops] = useState<FarmerCropRecord[]>([]);
  const [expenses, setExpenses] = useState<FarmExpense[]>([]);
  const [livestock, setLivestock] = useState<LivestockRecord[]>([]);
  const [mandiRates, setMandiRates] = useState<MandiPriceEntry[]>([]);

  const [voiceOutputEnabled, setVoiceOutputEnabled] = useState(false);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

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
    if (user?.preferredLanguage) {
      setLanguage(user.preferredLanguage);
    }
  }, [user?.preferredLanguage]);

  useEffect(() => {
    const unsubs = [
      subscribeSchemes(setSchemes, () => {}, true),
      subscribeCrops(setCrops, () => {}),
      subscribeDatasets(setDatasets, () => {}),
      subscribeMandiPrices(setMandiRates, () => {}),
    ];
    if (isAuthenticatedFarmer && user?.id) {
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
  }, [isAuthenticatedFarmer, user?.id]);

  useEffect(() => {
    if (!isAuthenticatedFarmer || !user?.id || !activeConvId) {
      setPersistedMessages([]);
      return;
    }
    const unsub = subscribeAiMessages(user.id, activeConvId, setPersistedMessages, () => {});
    return () => unsub();
  }, [isAuthenticatedFarmer, user?.id, activeConvId]);

  useEffect(() => {
    return () => {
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

  const displayedMessages: LocalChatMessage[] = useMemo(() => {
    if (isAuthenticatedFarmer && activeConvId) {
      if (persistedMessages.length === 0) {
        return [{ id: "welcome", role: "assistant", text: EXACT_GREETING }];
      }
      return persistedMessages.map((m) => ({
        id: m.id,
        role: m.role,
        text: m.content,
        modelVersion: m.modelVersion,
        toolsUsed: m.toolsUsed,
        citations: m.citations,
        suggestedLinks: m.suggestedLinks,
        feedback: m.feedback,
        pendingReminder: pendingRemindersByMsgId[m.id] || null,
      }));
    }
    return localMessages;
  }, [isAuthenticatedFarmer, activeConvId, persistedMessages, localMessages, pendingRemindersByMsgId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [displayedMessages.length, loading]);

  const speakReply = (text: string) => {
    if (!voiceOutputEnabled || !ttsSupported) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = SPEECH_LANG_MAP[language] || "en-IN";
      utter.rate = 0.96;
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore synthesis failure on restricted devices
    }
  };

  const toggleVoiceInput = () => {
    if (!sttSupported) {
      setError("Voice input is not available in this browser. Type your question below.");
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
    rec.lang = SPEECH_LANG_MAP[language] || "en-IN";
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

  const handleNewConversation = async () => {
    setError(null);
    setLastFailedQuestion(null);
    if (!isAuthenticatedFarmer) {
      setLocalMessages([{ id: "welcome", role: "assistant", text: EXACT_GREETING }]);
      return;
    }
    try {
      const convId = await createAiConversationInFirebase({
        title: "New Farming Session",
        language,
        greetingText: EXACT_GREETING,
      });
      setActiveConvId(convId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start new conversation.");
    }
  };

  const handleDeleteConversation = async (convId: string) => {
    if (!isAuthenticatedFarmer || !user?.id) return;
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
    if (!isAuthenticatedFarmer || !activeConvId) return;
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
    if (!isAuthenticatedFarmer) {
      setError("Please sign in with your verified farmer account to save reminders.");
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

  const sendQuestion = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || loading) return;

    setError(null);
    setLastFailedQuestion(null);
    setInput("");
    setLoading(true);

    let targetConvId = activeConvId;

    try {
      if (isAuthenticatedFarmer) {
        if (!targetConvId) {
          targetConvId = await createAiConversationInFirebase({
            title: trimmed.slice(0, 60),
            language,
            greetingText: EXACT_GREETING,
          });
          setActiveConvId(targetConvId);
        }
        const isFirstUserPrompt = persistedMessages.filter((m) => m.role === "user").length === 0;
        await appendAiMessageInFirebase({
          conversationId: targetConvId,
          role: "user",
          content: trimmed,
          language,
          nextTitleIfFirstUserMsg: isFirstUserPrompt ? trimmed.slice(0, 64) : undefined,
          nextMessageCount: persistedMessages.length + 1,
        });
      } else {
        setLocalMessages((prev) => [...prev, { id: `local-u-${Date.now()}`, role: "user", text: trimmed }]);
      }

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

      const contextSummary = [
        farmerProfileSummary ? `Farmer Profile Context:\n${farmerProfileSummary}` : "",
        schemes.length > 0
          ? `Live Published Schemes Sample: ${schemes.slice(0, 12).map((s) => s.title).join(", ")}`
          : "",
        crops.length > 0 ? `Crop Library: ${crops.map((c) => c.cropName).join(", ")}` : "",
        datasetSummary ? `Admin Uploaded Datasets:\n${datasetSummary}` : "",
      ]
        .filter(Boolean)
        .join("\n\n");

      const res = await apiFetch<AssistantApiPayload>("/api/ai/assistant", {
        method: "POST",
        body: JSON.stringify({
          question: trimmed,
          language,
          history: displayedMessages.slice(-8).map((m) => ({ role: m.role, text: m.text })),
          contextSummary: contextSummary || undefined,
          farmerContext: {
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
          },
        }),
      });

      let savedMsgId = `local-a-${Date.now()}`;
      if (isAuthenticatedFarmer && targetConvId) {
        savedMsgId = await appendAiMessageInFirebase({
          conversationId: targetConvId,
          role: "assistant",
          content: res.reply,
          language,
          modelVersion: res.modelVersion || "gemini-4-hydrogen",
          toolsUsed: res.toolsUsed,
          citations: res.citations,
          suggestedLinks: res.suggestedLinks,
          nextMessageCount: persistedMessages.length + 2,
        });
      } else {
        setLocalMessages((prev) => [
          ...prev,
          {
            id: savedMsgId,
            role: "assistant",
            text: res.reply,
            modelVersion: res.modelVersion || "gemini-4-hydrogen",
            toolsUsed: res.toolsUsed,
            citations: res.citations,
            suggestedLinks: res.suggestedLinks,
            pendingReminder: res.pendingReminderAction || null,
          },
        ]);
      }

      if (res.pendingReminderAction) {
        setPendingRemindersByMsgId((prev) => ({
          ...prev,
          [savedMsgId]: res.pendingReminderAction!,
        }));
      }

      speakReply(res.reply);
    } catch (err) {
      setLastFailedQuestion(trimmed);
      setError(err instanceof Error ? err.message : "Failed to reach MARUTHAM AI Assistant.");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendQuestion(input);
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
      <PageHeader
        title="Marutham AI Assistant"
        subtitle="Intelligent farming assistant in 12 Indian languages with live weather, scheme eligibility, crop calendars, fertilizer calculations, and persistent private chats."
      />

      {/* Quick Module Shortcuts */}
      <div className="flex flex-wrap gap-2 mb-5">
        <Link
          to="/crop-doctor"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#DCE8DC] bg-white hover:bg-[#EAF5EC] text-xs font-semibold text-[#14532D]"
        >
          <Stethoscope className="w-3.5 h-3.5 text-[#16A34A]" />
          <span>AI Crop Doctor (Photos)</span>
        </Link>
        <Link
          to="/schemes"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#DCE8DC] bg-white hover:bg-[#EAF5EC] text-xs font-semibold text-[#14532D]"
        >
          <Landmark className="w-3.5 h-3.5 text-[#16A34A]" />
          <span>Government Schemes</span>
        </Link>
        <Link
          to="/weather"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#DCE8DC] bg-white hover:bg-[#EAF5EC] text-xs font-semibold text-[#14532D]"
        >
          <CloudSun className="w-3.5 h-3.5 text-[#16A34A]" />
          <span>Smart Weather</span>
        </Link>
        <Link
          to="/crop-calendar"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#DCE8DC] bg-white hover:bg-[#EAF5EC] text-xs font-semibold text-[#14532D]"
        >
          <CalendarDays className="w-3.5 h-3.5 text-[#16A34A]" />
          <span>Crop Calendar</span>
        </Link>
        <Link
          to="/my-farm"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#DCE8DC] bg-white hover:bg-[#EAF5EC] text-xs font-semibold text-[#14532D]"
        >
          <Tractor className="w-3.5 h-3.5 text-[#16A34A]" />
          <span>My Farm</span>
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Conversation History Sidebar */}
        <aside className="lg:col-span-3 rounded-2xl border border-[#DCE8DC] bg-white p-4 flex flex-col gap-3 h-fit">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-[#14532D]">Conversations</h2>
            <button
              type="button"
              onClick={() => void handleNewConversation()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0f4c29] hover:bg-[#14532D] text-white text-xs font-semibold"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span>New</span>
            </button>
          </div>

          {!isAuthenticatedFarmer ? (
            <p className="text-xs text-[#5E7263] leading-relaxed">
              Sign in with your verified farmer account to save and resume your private conversations across sessions.
            </p>
          ) : conversations.length === 0 ? (
            <p className="text-xs text-[#5E7263] leading-relaxed">
              No saved chats yet. Ask your first question to start a persistent conversation.
            </p>
          ) : (
            <div className="space-y-1.5 max-h-[360px] overflow-y-auto">
              {conversations.map((conv) => {
                const isActive = conv.id === activeConvId;
                return (
                  <div
                    key={conv.id}
                    className={`group flex items-start justify-between gap-2 rounded-xl p-2.5 border text-xs transition-colors ${
                      isActive
                        ? "border-[#16A34A] bg-[#F4F9F4]"
                        : "border-[#EEF4EE] bg-white hover:bg-[#FAFDF9]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveConvId(conv.id)}
                      className="flex-1 text-left min-w-0"
                    >
                      <p className="font-semibold text-[#0F1F14] truncate">{conv.title}</p>
                      <p className="text-[11px] text-[#5E7263] truncate mt-0.5">
                        {conv.language} · {conv.messageCount} msgs
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteConversation(conv.id)}
                      aria-label={`Delete ${conv.title}`}
                      className="p-1 rounded text-[#64748B] hover:text-[#991B1B] hover:bg-[#FEF2F2]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </aside>

        {/* Main Chat Panel */}
        <div className="lg:col-span-9 rounded-2xl border border-[#DCE8DC] bg-white overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#EEF4EE] bg-[#F7FAF7] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#14532D]">
              <Bot className="w-5 h-5 text-[#16A34A]" />
              <span>MARUTHAM Live Agronomist</span>
              {user?.district && (
                <span className="text-xs font-normal text-[#4B5E50]">
                  · {user.district}, {user.state}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {ttsSupported && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !voiceOutputEnabled;
                    setVoiceOutputEnabled(next);
                    if (!next) window.speechSynthesis.cancel();
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                    voiceOutputEnabled
                      ? "border-[#0f4c29] bg-[#EAF5EC] text-[#0f4c29]"
                      : "border-[#CBD8CB] bg-white text-[#4B5E50]"
                  }`}
                >
                  {voiceOutputEnabled ? (
                    <Volume2 className="w-3.5 h-3.5" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5" />
                  )}
                  <span>{voiceOutputEnabled ? "Audio On" : "Audio Off"}</span>
                </button>
              )}

              <div className="flex items-center gap-1.5">
                <label htmlFor="assistant-lang" className="text-xs font-medium text-[#4B5E50]">
                  Language:
                </label>
                <select
                  id="assistant-lang"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as PreferredLanguage)}
                  className="px-3 py-1.5 rounded-lg border border-[#CBD8CB] bg-white text-xs font-medium text-[#0F1F14]"
                >
                  {SUPPORTED_LANGUAGES.map((l) => (
                    <option key={l.value} value={l.value}>
                      {l.nativeLabel}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Starter questions */}
          <div className="px-5 py-3 border-b border-[#EEF4EE] flex flex-wrap gap-2">
            {STARTER_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => void sendQuestion(q)}
                className="text-xs font-medium px-3 py-1.5 rounded-lg border border-[#DCE8DC] bg-[#F7FAF7] hover:bg-[#EAF5EC] text-[#14532D] transition-colors text-left"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Messages */}
          <div className="p-5 space-y-4 max-h-[500px] overflow-y-auto">
            {displayedMessages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === "user" ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                    msg.role === "user"
                      ? "bg-[#0f4c29] text-white"
                      : "bg-[#F4F9F4] text-[#0F1F14] border border-[#DCE8DC]"
                  }`}
                >
                  {msg.text}

                  {/* Clickable module links generated by tools */}
                  {msg.suggestedLinks && msg.suggestedLinks.length > 0 && (
                    <div className="mt-3 pt-2.5 border-t border-[#DCE8DC] flex flex-wrap gap-2">
                      {msg.suggestedLinks.map((lnk) => (
                        <Link
                          key={lnk.path}
                          to={lnk.path}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-[#B7D1B7] text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC]"
                        >
                          <span>{lnk.label}</span>
                          <ArrowRight className="w-3 h-3" />
                        </Link>
                      ))}
                    </div>
                  )}

                  {/* Pending Farm Reminder Confirmation Card */}
                  {msg.pendingReminder && (
                    <div className="mt-3 rounded-xl border border-[#CBD8CB] bg-white p-3 text-xs space-y-2">
                      <p className="font-bold text-[#14532D] flex items-center gap-1.5">
                        <BellPlus className="w-4 h-4" />
                        <span>Proposed Farm Reminder ({msg.pendingReminder.dueDate})</span>
                      </p>
                      <p className="text-[#0F1F14]">
                        <strong>{msg.pendingReminder.title}</strong>
                        {msg.pendingReminder.cropName ? ` · ${msg.pendingReminder.cropName}` : ""}
                      </p>
                      <p className="text-[#4B5E50]">{msg.pendingReminder.message}</p>
                      {(pendingRemindersByMsgId[msg.id]?.saved ?? false) ? (
                        <p className="text-[#166534] font-semibold inline-flex items-center gap-1">
                          <Check className="w-3.5 h-3.5" />
                          <span>Saved to Crop Calendar Reminders</span>
                        </p>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleConfirmReminder(msg.id, msg.pendingReminder!)}
                          className="px-3 py-1.5 rounded-lg bg-[#0f4c29] hover:bg-[#14532D] text-white font-semibold"
                        >
                          Confirm &amp; Save Reminder
                        </button>
                      )}
                    </div>
                  )}

                  {/* Citations */}
                  {msg.citations && msg.citations.length > 0 && (
                    <p className="mt-2 pt-2 border-t border-[#E2ECE2] text-[11px] text-[#5E7263]">
                      Sources consulted: {msg.citations.join(" · ")}
                    </p>
                  )}
                </div>

                {msg.role === "assistant" && msg.id !== "welcome" && (
                  <div className="flex flex-wrap items-center gap-2 mt-1.5 px-1 text-[11px] text-[#5E7263]">
                    <button
                      type="button"
                      onClick={() => void handleCopy(msg.id, msg.text)}
                      className="inline-flex items-center gap-1 hover:text-[#14532D]"
                    >
                      {copiedId === msg.id ? (
                        <Check className="w-3 h-3 text-[#16A34A]" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{copiedId === msg.id ? "Copied" : "Copy"}</span>
                    </button>

                    {isAuthenticatedFarmer && activeConvId && (
                      <>
                        <span>·</span>
                        <button
                          type="button"
                          onClick={() => void handleFeedback(msg, "helpful")}
                          aria-label="Helpful answer"
                          className={`inline-flex items-center gap-1 ${
                            msg.feedback === "helpful"
                              ? "text-[#166534] font-semibold"
                              : "hover:text-[#14532D]"
                          }`}
                        >
                          <ThumbsUp className="w-3 h-3" />
                          <span>Helpful</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleFeedback(msg, "needs_improvement")}
                          aria-label="Needs improvement"
                          className={`inline-flex items-center gap-1 ${
                            msg.feedback === "needs_improvement"
                              ? "text-[#991B1B] font-semibold"
                              : "hover:text-[#991B1B]"
                          }`}
                        >
                          <ThumbsDown className="w-3 h-3" />
                          <span>Needs Improvement</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            ))}

            {loading && (
              <div className="flex items-center gap-2 text-sm text-[#4B5E50]">
                <Loader2 className="w-4 h-4 animate-spin text-[#16A34A]" />
                <span>Consulting MARUTHAM knowledge &amp; weather tools...</span>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {error && (
            <div className="mx-5 mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-sm text-[#991B1B]">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
              {lastFailedQuestion && (
                <button
                  type="button"
                  onClick={() => void sendQuestion(lastFailedQuestion)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-[#FECACA] text-xs font-semibold text-[#991B1B]"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Retry</span>
                </button>
              )}
            </div>
          )}

          <form onSubmit={handleSubmit} className="p-4 border-t border-[#EEF4EE] flex gap-2">
            <Link
              to="/crop-doctor"
              title="Diagnose a crop leaf photo in AI Crop Doctor"
              className="px-3.5 py-3 rounded-xl border border-[#CBD8CB] bg-[#F7FAF7] hover:bg-[#EAF5EC] text-[#14532D] flex items-center justify-center min-h-[48px]"
            >
              <Camera className="w-4 h-4" />
            </Link>

            {sttSupported && (
              <button
                type="button"
                onClick={toggleVoiceInput}
                aria-label={listening ? "Stop voice input" : "Start voice input"}
                className={`px-3.5 py-3 rounded-xl border flex items-center justify-center min-h-[48px] transition-colors ${
                  listening
                    ? "bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]"
                    : "bg-[#F7FAF7] border-[#CBD8CB] text-[#14532D] hover:bg-[#EAF5EC]"
                }`}
              >
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
            )}

            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                listening
                  ? "Listening... speak clearly in your selected language"
                  : "Ask about schemes, live weather, pests, fertilizer dose, mandi rates..."
              }
              className="flex-1 px-4 py-3 rounded-xl border border-[#CBD8CB] text-sm focus:outline-none focus:border-[#16A34A] min-h-[48px]"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="px-5 py-3 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] disabled:opacity-50 text-white font-semibold text-sm flex items-center gap-2 min-h-[48px] whitespace-nowrap"
            >
              <Send className="w-4 h-4" />
              <span>Ask</span>
            </button>
          </form>
        </div>
      </div>

      <p className="mt-4 text-xs text-[#5E7263]">
        Agronomy Disclaimer: Responses use live weather, verified schemes, and MARUTHAM knowledge catalogs. Confirm regulated chemical sprays and local guidelines with your Krishi Vigyan Kendra (KVK) via{" "}
        <Link to="/expert-connect" className="font-semibold text-[#14532D] underline">
          Expert Connect
        </Link>
        .
      </p>
    </div>
  );
}

import {
  AlertCircle,
  ArrowRight,
  Bot,
  CheckCircle2,
  ChevronRight,
  Edit3,
  HeartPulse,
  Mic,
  MicOff,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { PageHeader } from "../../components/PageHeader";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import {
  SMART_DATA_BOT_CATEGORIES,
  SMART_DATA_BOT_QUESTIONS,
  containsSensitiveKeyOrValue,
  type SmartBotQuestion,
} from "../../data/smartDataBotQuestions";
import { resolveApiUrl } from "../../services/apiClient";
import {
  calculateSmartProfileProgress,
  createEmptySmartProfile,
  deleteSmartFarmerProfile,
  isQuestionAnswered,
  loadSmartFarmerProfile,
  saveSmartFarmerProfile,
  selectNextSmartQuestion,
  type SmartFarmerDataProfile,
} from "../../services/smartDataBotService";

interface PublicSelfHealingBanner {
  status: "healthy" | "recovering" | "attention";
  headline: string;
  activeIncidentCount: number;
  recentFixes: Array<{ id: string; summary: string; verifiedAt: string }>;
}

const SPEECH_LANG_CODES: Record<string, string> = {
  English: "en-IN",
  Tamil: "ta-IN",
  Kannada: "kn-IN",
  Hindi: "hi-IN",
  Telugu: "te-IN",
  Malayalam: "ml-IN",
  Marathi: "mr-IN",
  Gujarati: "gu-IN",
  Bengali: "bn-IN",
  Punjabi: "pa-IN",
  Odia: "or-IN",
  Assamese: "as-IN",
};

export function SmartDataBotPage() {
  const { user, updateFarmerProfile } = useAuth();
  const { language, setLanguage, speechLocale, t } = useLanguage();
  const effectiveUid = user?.id || "guest_local_farmer";

  const [profile, setProfile] = useState<SmartFarmerDataProfile>(() =>
    createEmptySmartProfile(effectiveUid)
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [textDraft, setTextDraft] = useState("");
  const [multiDraft, setMultiDraft] = useState<string[]>([]);
  const [singleDraft, setSingleDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  // Voice input support
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  // Read-only Self-Healing farmer status summary
  const [healingBanner, setHealingBanner] = useState<PublicSelfHealingBanner | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    loadSmartFarmerProfile(effectiveUid)
      .then((loaded) => {
        if (cancelled) return;
        // Pre-seed known non-sensitive fields from Farmer Profile without overwriting explicit bot answers
        const seededAnswers = { ...loaded.answers };
        if (user) {
          if (!seededAnswers.farming_location_village && (user.district || user.state)) {
            seededAnswers.farming_location_village = [user.district, user.state].filter(Boolean).join(", ");
          }
          if (!seededAnswers.soil_type && user.soilType) {
            seededAnswers.soil_type = user.soilType;
          }
          if (!seededAnswers.preferred_language && user.preferredLanguage) {
            seededAnswers.preferred_language = user.preferredLanguage;
          }
          if (!seededAnswers.current_crops && user.mainCrops && user.mainCrops.length > 0) {
            seededAnswers.current_crops = user.mainCrops;
          }
        }
        setProfile({ ...loaded, answers: seededAnswers });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveUid, user]);

  useEffect(() => {
    fetch(resolveApiUrl("/api/self-healing/farmer-status"))
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data === "object") {
          setHealingBanner(data as PublicSelfHealingBanner);
        }
      })
      .catch(() => {});
  }, []);

  const progress = useMemo(() => calculateSmartProfileProgress(profile), [profile]);
  const activeQuestion: SmartBotQuestion | null = useMemo(
    () => selectNextSmartQuestion(profile, editingQuestionId || undefined),
    [profile, editingQuestionId]
  );

  // Sync form drafts whenever activeQuestion changes
  useEffect(() => {
    setError(null);
    if (!activeQuestion) return;
    const existing = profile.answers[activeQuestion.id];
    if (activeQuestion.inputType === "multi_choice") {
      setMultiDraft(Array.isArray(existing) ? existing.map(String) : []);
      setTextDraft("");
      setSingleDraft("");
    } else if (activeQuestion.inputType === "single_choice") {
      setSingleDraft(typeof existing === "string" ? existing : "");
      setTextDraft("");
      setMultiDraft([]);
    } else {
      setTextDraft(typeof existing === "string" || typeof existing === "number" ? String(existing) : "");
      setMultiDraft([]);
      setSingleDraft("");
    }
  }, [activeQuestion, profile.answers]);

  const handleGrantConsent = async () => {
    setSaving(true);
    setError(null);
    try {
      const updated = await saveSmartFarmerProfile({
        ...profile,
        consentGiven: true,
        consentTimestamp: new Date().toISOString(),
      });
      setProfile(updated);
      setNotice("Smart Farm Profile enabled. Answer one simple question at a time — skip any field anytime.");
    } finally {
      setSaving(false);
    }
  };

  const syncRelevantProfileFields = useCallback(
    async (question: SmartBotQuestion, value: string | string[]) => {
      if (!user || !question.profileField) return;
      try {
        const baseProfile = {
          fullName: user.fullName || "Farmer",
          phone: user.phone,
          state: user.state || "Tamil Nadu",
          district: user.district || "Coimbatore",
          taluk: user.taluk,
          village: user.village,
          pinCode: user.pinCode,
          preferredLanguage: user.preferredLanguage || "English",
          totalFarmlandArea: user.farmSizeAcres ?? 0,
          soilType: user.soilType,
          irrigationAvailability: user.irrigationAvailability,
          mainCrops: user.mainCrops || [],
          farmingType: user.farmingType || "Mixed Farming",
          farmerCategory: user.farmerCategory,
          incomeBracket: user.incomeBracket,
          landOwnershipType: user.landOwnershipType,
          rationCardCategory: user.rationCardCategory,
        };
        if (question.profileField === "soilType" && typeof value === "string") {
          await updateFarmerProfile({ ...baseProfile, soilType: value });
        } else if (question.profileField === "mainCrops" && Array.isArray(value)) {
          await updateFarmerProfile({ ...baseProfile, mainCrops: value });
        } else if (question.profileField === "irrigationAvailability" && Array.isArray(value)) {
          await updateFarmerProfile({ ...baseProfile, irrigationAvailability: value.join(", ") });
        } else if (question.profileField === "preferredLanguage" && typeof value === "string") {
          await setLanguage(value);
        }
      } catch {
        // non-blocking sync
      }
    },
    [updateFarmerProfile, user]
  );

  const handleSaveAnswer = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!activeQuestion) return;
    setError(null);
    setNotice(null);

    let valueToSave: string | string[] = "";
    if (activeQuestion.inputType === "multi_choice") {
      const extraText = textDraft
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const combined = Array.from(new Set([...multiDraft, ...extraText]));
      if (combined.length === 0) {
        setError("Please select at least one option or enter your answer, or click Skip.");
        return;
      }
      if (combined.some((v) => containsSensitiveKeyOrValue(activeQuestion.id, v))) {
        setError("Sensitive credentials (passwords, OTPs, PINs, API keys) cannot be stored here.");
        return;
      }
      valueToSave = combined;
    } else if (activeQuestion.inputType === "single_choice") {
      const chosen = singleDraft.trim();
      if (!chosen) {
        setError("Please select an option or click Skip Question.");
        return;
      }
      valueToSave = chosen;
    } else {
      const trimmed = textDraft.trim();
      if (!trimmed || trimmed.length < 2) {
        setError("Please provide at least a short farming answer, or click Skip Question.");
        return;
      }
      if (containsSensitiveKeyOrValue(activeQuestion.id, trimmed)) {
        setError("For your security, do not enter passwords, OTPs, PINs, or private keys.");
        return;
      }
      valueToSave = trimmed;
    }

    setSaving(true);
    try {
      const nextProfile: SmartFarmerDataProfile = {
        ...profile,
        consentGiven: true,
        answers: {
          ...profile.answers,
          [activeQuestion.id]: valueToSave,
        },
        skippedFields: profile.skippedFields.filter((id) => id !== activeQuestion.id),
      };
      const saved = await saveSmartFarmerProfile(nextProfile);
      setProfile(saved);
      setEditingQuestionId(null);
      await syncRelevantProfileFields(activeQuestion, valueToSave);
      setNotice(`Saved "${activeQuestion.categoryLabel}".`);
    } finally {
      setSaving(false);
    }
  };

  const handleSkipQuestion = async () => {
    if (!activeQuestion) return;
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      const saved = await saveSmartFarmerProfile({
        ...profile,
        skippedFields: Array.from(new Set([...profile.skippedFields, activeQuestion.id])),
      });
      setProfile(saved);
      setEditingQuestionId(null);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteField = async (questionId: string) => {
    setSaving(true);
    setError(null);
    try {
      const nextAnswers = { ...profile.answers };
      delete nextAnswers[questionId];
      const saved = await saveSmartFarmerProfile({
        ...profile,
        answers: nextAnswers,
        skippedFields: profile.skippedFields.filter((id) => id !== questionId),
      });
      setProfile(saved);
      setNotice("Entry removed from your Smart Farm Profile.");
    } finally {
      setSaving(false);
    }
  };

  const handleClearAllData = async () => {
    setSaving(true);
    setError(null);
    try {
      const fresh = await deleteSmartFarmerProfile(effectiveUid);
      setProfile(fresh);
      setEditingQuestionId(null);
      setConfirmClearOpen(false);
      setNotice("All Smart Farmer Data Bot responses and consent records have been erased.");
    } finally {
      setSaving(false);
    }
  };

  const handleVoiceInput = () => {
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        start: () => void;
        stop: () => void;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        start: () => void;
        stop: () => void;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
      };
    };

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Rec) {
      setError("Voice input is not supported in this browser. Please type or select an option.");
      return;
    }

    const rec = new Rec();
    rec.lang = speechLocale || SPEECH_LANG_CODES[language] || "en-IN";
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
      if (transcript) {
        setTextDraft((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-12 text-center text-sm text-[#4B5E50]">
        {t("common.loading")}
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <PageHeader
        title={t("smartDataBot.title")}
        subtitle={t("smartDataBot.subtitle")}
      />

      {/* Privacy Guarantee & Self-Healing Read-Only Card */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-2xl border border-[#DCE8DC] bg-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-bold text-[#14532D] uppercase tracking-wider">
              <ShieldCheck className="w-4 h-4 text-[#16A34A]" />
              <span>Farmer Privacy & Profile Progress</span>
            </div>
            <p className="text-sm font-semibold text-[#0F1F14]">
              {progress.answeredCount} of {progress.totalQuestions} farming categories completed ({progress.percentComplete}%)
            </p>
            <p className="text-xs text-[#4B5E50]">
              Never stores passwords, OTPs, PINs, or private keys. View, edit, skip, or delete anytime.
            </p>
          </div>
          <div className="w-full sm:w-44 space-y-1.5">
            <div className="h-2.5 rounded-full bg-[#EAF2EA] overflow-hidden">
              <div
                className="h-full bg-[#16A34A] transition-all duration-300"
                style={{ width: `${progress.percentComplete}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-[#5E7263]">
              <span>{progress.percentComplete}% Complete</span>
              {progress.skippedCount > 0 && <span>{progress.skippedCount} Skipped</span>}
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-[#DCE8DC] bg-[#FAFDFA] p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold text-[#14532D]">
            <HeartPulse className="w-4 h-4 text-[#16A34A]" />
            <span>Platform Health Status</span>
          </div>
          <p className="text-xs text-[#334438]">
            {healingBanner
              ? healingBanner.headline
              : "MARUTHAM monitors system reliability automatically and protects your saved farm data."}
          </p>
          {healingBanner?.recentFixes && healingBanner.recentFixes.length > 0 && (
            <p className="text-[11px] text-[#166534]">
              Latest fix: {healingBanner.recentFixes[0].summary}
            </p>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-sm text-[#991B1B] flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 text-sm text-[#166534] flex items-start gap-2.5"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {/* Explicit Consent Gate */}
      {!profile.consentGiven ? (
        <div className="rounded-2xl border border-[#CBE0CB] bg-white p-6 sm:p-8 max-w-3xl mx-auto space-y-5 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#EAF5EC] text-[#14532D] flex items-center justify-center shrink-0">
              <Bot className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h2 className="font-display text-lg font-bold text-[#0F1F14]">
                Consent to Personalize Your Farm Advisory
              </h2>
              <p className="text-xs sm:text-sm text-[#4B5E50] leading-relaxed">
                MARUTHAM Smart Data Bot collects only practical farming information across 17 optional categories (soil, irrigation, crops, livestock, storage, selling channels, and language) so MARUTHAM AI, Schemes, and Crop Doctor give accurate local guidance.
              </p>
            </div>
          </div>

          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-[#334438]">
            <li className="rounded-xl bg-[#F7FAF7] border border-[#DCE8DC] p-3">
              • One simple question at a time — never overwhelming forms
            </li>
            <li className="rounded-xl bg-[#F7FAF7] border border-[#DCE8DC] p-3">
              • Skip, edit, or delete individual farm details anytime
            </li>
            <li className="rounded-xl bg-[#F7FAF7] border border-[#DCE8DC] p-3">
              • Stored privately under your farmer account (never shared publicly)
            </li>
            <li className="rounded-xl bg-[#F7FAF7] border border-[#DCE8DC] p-3">
              • Strictly zero passwords, OTPs, bank PINs, or private secrets asked
            </li>
          </ul>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleGrantConsent()}
              className="px-5 py-3 rounded-xl bg-[#14532D] hover:bg-[#166534] disabled:opacity-60 text-white text-sm font-semibold min-h-[46px] inline-flex items-center gap-2 transition-colors"
            >
              <Sparkles className="w-4 h-4" />
              <span>{saving ? "Starting..." : "I Agree & Start Smart Profile"}</span>
            </button>
            <Link
              to="/ai-assistant"
              className="px-4 py-3 rounded-xl border border-[#CBD8CB] text-sm font-semibold text-[#14532D] hover:bg-[#F4F9F4] min-h-[46px] inline-flex items-center"
            >
              Open AI Assistant Directly
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Active Question Conversational Card */}
          <div className="lg:col-span-7 rounded-2xl border border-[#DCE8DC] bg-white p-5 sm:p-7 space-y-5 shadow-sm">
            {activeQuestion ? (
              <form onSubmit={handleSaveAnswer} className="space-y-5">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#16A34A]">
                  <span>
                    Step {activeQuestion.stepOrder} of {SMART_DATA_BOT_QUESTIONS.length} ·{" "}
                    {activeQuestion.categoryLabel}
                  </span>
                  {editingQuestionId && (
                    <button
                      type="button"
                      onClick={() => setEditingQuestionId(null)}
                      className="text-[#4B5E50] hover:text-[#14532D] underline"
                    >
                      Resume Next Unanswered
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  <h2 className="font-display text-xl font-bold text-[#0F1F14] leading-snug">
                    {activeQuestion.question}
                  </h2>
                  <p className="text-xs sm:text-sm text-[#4B5E50]">{activeQuestion.helperText}</p>
                </div>

                {activeQuestion.inputType === "single_choice" && activeQuestion.options && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {activeQuestion.options.map((opt) => {
                      const active = singleDraft === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setSingleDraft(opt)}
                          className={`text-left px-3.5 py-3 rounded-xl border text-xs sm:text-sm font-medium transition-colors min-h-[44px] ${
                            active
                              ? "border-[#14532D] bg-[#EAF5EC] text-[#14532D] font-semibold"
                              : "border-[#DCE8DC] bg-[#FAFDFA] text-[#334438] hover:border-[#16A34A]"
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                )}

                {activeQuestion.inputType === "multi_choice" && activeQuestion.options && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-2">
                      {activeQuestion.options.map((opt) => {
                        const selected = multiDraft.includes(opt);
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() =>
                              setMultiDraft((prev) =>
                                prev.includes(opt) ? prev.filter((x) => x !== opt) : [...prev, opt]
                              )
                            }
                            className={`px-3 py-2 rounded-xl border text-xs font-medium transition-colors min-h-[40px] ${
                              selected
                                ? "border-[#14532D] bg-[#14532D] text-white"
                                : "border-[#DCE8DC] bg-[#FAFDFA] text-[#334438] hover:border-[#16A34A]"
                            }`}
                          >
                            {selected ? `✓ ${opt}` : `+ ${opt}`}
                          </button>
                        );
                      })}
                    </div>
                    <input
                      type="text"
                      value={textDraft}
                      onChange={(e) => setTextDraft(e.target.value)}
                      placeholder="Optional: type additional options separated by commas"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
                    />
                  </div>
                )}

                {(activeQuestion.inputType === "text" || activeQuestion.inputType === "number") && (
                  <div className="flex items-stretch gap-2">
                    <input
                      type={activeQuestion.inputType === "number" ? "number" : "text"}
                      value={textDraft}
                      onChange={(e) => setTextDraft(e.target.value)}
                      placeholder={activeQuestion.placeholder || "Type your answer here..."}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[46px]"
                    />
                    <button
                      type="button"
                      onClick={handleVoiceInput}
                      title="Speak answer"
                      aria-label={listening ? "Stop listening" : "Speak answer"}
                      className={`px-3.5 rounded-xl border min-h-[46px] flex items-center justify-center shrink-0 transition-colors ${
                        listening
                          ? "bg-[#FEF2F2] border-[#FECACA] text-[#DC2626]"
                          : "bg-[#FAFDFA] border-[#CBD8CB] text-[#14532D] hover:bg-[#EAF5EC]"
                      }`}
                    >
                      {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSkipQuestion()}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#CBD8CB] text-xs sm:text-sm font-semibold text-[#4B5E50] hover:bg-[#F4F9F4] min-h-[44px]"
                  >
                    <SkipForward className="w-4 h-4" />
                    <span>Skip Question</span>
                  </button>

                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#14532D] hover:bg-[#166534] disabled:opacity-60 text-white text-sm font-semibold min-h-[44px] transition-colors"
                  >
                    <span>{saving ? t("common.saving") : `${t("common.save")} & ${t("common.next")}`}</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </form>
            ) : (
              <div className="py-6 text-center space-y-4">
                <CheckCircle2 className="w-11 h-11 text-[#16A34A] mx-auto" />
                <div className="space-y-1">
                  <h2 className="font-display text-xl font-bold text-[#0F1F14]">
                    All Smart Farm Profile Questions Reviewed
                  </h2>
                  <p className="text-xs sm:text-sm text-[#4B5E50] max-w-md mx-auto">
                    MARUTHAM AI Assistant, Crop Doctor, Weather, and Scheme Discovery are now personalized to your saved farm details. Click any category on the right to update an answer anytime.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <Link
                    to="/ai-assistant"
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-sm font-semibold"
                  >
                    <span>Ask Marutham AI Now</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => setEditingQuestionId(SMART_DATA_BOT_QUESTIONS[0].id)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-semibold text-[#14532D] hover:bg-[#F4F9F4]"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Review From Start</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 17-Category Data Manager & Controls */}
          <div className="lg:col-span-5 rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-4 shadow-sm">
            <div className="flex items-center justify-between gap-2 border-b border-[#EEF4EE] pb-3">
              <div>
                <h3 className="font-display font-bold text-sm text-[#0F1F14]">
                  Your Collected Farm Data (17 Categories)
                </h3>
                <p className="text-[11px] text-[#5E7263]">
                  Tap any row to edit or remove stored data
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmClearOpen(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#FECACA] text-[#991B1B] hover:bg-[#FEF2F2] text-xs font-semibold"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Erase All</span>
              </button>
            </div>

            {confirmClearOpen && (
              <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 space-y-2.5 text-xs">
                <p className="font-semibold text-[#991B1B]">
                  Erase all saved Smart Data Bot answers and withdraw collection consent?
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleClearAllData()}
                    className="px-3 py-1.5 rounded-lg bg-[#DC2626] text-white font-semibold"
                  >
                    Confirm Erase
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearOpen(false)}
                    className="px-3 py-1.5 rounded-lg border border-[#CBD8CB] bg-white text-[#334438] font-semibold"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {SMART_DATA_BOT_CATEGORIES.map((cat) => {
                const question = SMART_DATA_BOT_QUESTIONS.find((q) => q.categoryKey === cat.key);
                if (!question) return null;
                const answered = isQuestionAnswered(profile, question.id);
                const skipped = profile.skippedFields.includes(question.id);
                const val = profile.answers[question.id];
                const formatted = Array.isArray(val) ? val.join(", ") : val ? String(val) : "";
                const isActive = activeQuestion?.id === question.id;

                return (
                  <div
                    key={cat.key}
                    className={`rounded-xl border p-3 transition-colors ${
                      isActive
                        ? "border-[#14532D] bg-[#F0FDF4]"
                        : "border-[#E2ECE2] bg-[#FAFDFA]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingQuestionId(question.id)}
                        className="text-left flex-1 min-w-0"
                      >
                        <p className="text-xs font-semibold text-[#0F1F14] truncate">{cat.label}</p>
                        {answered ? (
                          <p className="text-xs text-[#166534] font-medium mt-0.5 line-clamp-2">
                            {formatted}
                          </p>
                        ) : (
                          <p className="text-[11px] text-[#64748B] mt-0.5">
                            {skipped ? "Skipped (tap to answer)" : "Not answered yet"}
                          </p>
                        )}
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setEditingQuestionId(question.id)}
                          aria-label={`Edit ${cat.label}`}
                          className="p-1.5 rounded-lg text-[#14532D] hover:bg-white"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {answered && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteField(question.id)}
                            aria-label={`Delete ${cat.label}`}
                            className="p-1.5 rounded-lg text-[#991B1B] hover:bg-white"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

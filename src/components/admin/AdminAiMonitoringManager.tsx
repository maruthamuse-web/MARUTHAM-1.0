import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  KeyRound,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Stethoscope,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { CURATED_VERIFIED_SCHEMES } from "../../data/curatedAgriCatalog";
import { useAuth } from "../../context/AuthContext";
import { apiFetch } from "../../services/apiClient";
import {
  DEFAULT_AI_RUNTIME_CONFIG,
  saveAiRuntimeConfigInFirebase,
  subscribeAiRuntimeConfig,
  subscribeAllAiFeedbackForAdmin,
} from "../../services/assistantFirestoreService";
import {
  computeHonestSchemeCounts,
  mergeAndDeduplicateSchemes,
} from "../../services/schemeCatalogService";
import type {
  AiFeedbackRecord,
  AiRuntimeConfig,
  FarmerScheme,
} from "../../types/marutham";

interface AiErrorLogEntry {
  id: string;
  timestamp: string;
  endpoint: string;
  statusCode: number;
  message: string;
}

interface AiMetricsPayload {
  geminiConfigured: boolean;
  openaiConfigured?: boolean;
  modelVersion: string;
  config?: AiRuntimeConfig;
  startedAt: string;
  cropDoctorCalls: number;
  cropDoctorErrors: number;
  assistantCalls: number;
  assistantErrors: number;
  completedRequests?: number;
  avgLatencyMs?: number;
  totalTokensUsed?: number;
  fallbackActivations?: number;
  rateLimitedCount?: number;
  recentErrorLogs?: AiErrorLogEntry[];
  lastCropDoctorCallAt: string | null;
  lastAssistantCallAt: string | null;
  recentToolUsage: Record<string, number>;
}

interface CropDoctorStatusPayload {
  available: boolean;
  status: string;
  model: string;
  maxImages: number;
  maxFileSizeMb: number;
  checkedAt: string;
}

interface AdminAiMonitoringManagerProps {
  firestoreSchemes: FarmerScheme[];
}

export function AdminAiMonitoringManager({
  firestoreSchemes,
}: AdminAiMonitoringManagerProps) {
  const { user } = useAuth();
  const [metrics, setMetrics] = useState<AiMetricsPayload | null>(null);
  const [doctorStatus, setDoctorStatus] = useState<CropDoctorStatusPayload | null>(null);
  const [feedbackRows, setFeedbackRows] = useState<AiFeedbackRecord[]>([]);
  const [loadingMetrics, setLoadingMetrics] = useState(true);
  const [metricsError, setMetricsError] = useState<string | null>(null);

  // Runtime Configuration Form State
  const [enabled, setEnabled] = useState(true);
  const [primaryProvider, setPrimaryProvider] =
    useState<AiRuntimeConfig["primaryProvider"]>("gemini");
  const [primaryModel, setPrimaryModel] = useState("gemini-4-hydrogen");
  const [fallbackProvider, setFallbackProvider] =
    useState<AiRuntimeConfig["fallbackProvider"]>("none");
  const [fallbackModel, setFallbackModel] = useState("gpt-4o-mini");
  const [rateLimitPerMinute, setRateLimitPerMinute] = useState(30);
  const [systemGuidanceNote, setSystemGuidanceNote] = useState("");
  const [savingConfig, setSavingConfig] = useState(false);
  const [configSavedNotice, setConfigSavedNotice] = useState<string | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);

  const applyConfigToForm = (cfg: AiRuntimeConfig) => {
    setEnabled(cfg.enabled);
    setPrimaryProvider(cfg.primaryProvider);
    setPrimaryModel(cfg.primaryModel);
    setFallbackProvider(cfg.fallbackProvider);
    setFallbackModel(cfg.fallbackModel || "");
    setRateLimitPerMinute(cfg.rateLimitPerMinute || 30);
    setSystemGuidanceNote(cfg.systemGuidanceNote || "");
  };

  const loadRuntimeMetrics = async () => {
    setLoadingMetrics(true);
    setMetricsError(null);
    try {
      const [m, d] = await Promise.all([
        apiFetch<AiMetricsPayload>("/api/ai/metrics"),
        apiFetch<CropDoctorStatusPayload>("/api/crop-doctor/status"),
      ]);
      setMetrics(m);
      setDoctorStatus(d);
      if (m.config) {
        applyConfigToForm(m.config);
      }
    } catch (err) {
      setMetricsError(
        err instanceof Error ? err.message : "Could not load server AI metrics."
      );
    } finally {
      setLoadingMetrics(false);
    }
  };

  useEffect(() => {
    void loadRuntimeMetrics();
    const unsubFeedback = subscribeAllAiFeedbackForAdmin(setFeedbackRows, () => {});
    const unsubConfig = subscribeAiRuntimeConfig((cfg) => {
      if (cfg.updatedAt) {
        applyConfigToForm(cfg);
      }
    });
    return () => {
      unsubFeedback();
      unsubConfig();
    };
  }, []);

  const handleSaveConfig = async (e: FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    setConfigError(null);
    setConfigSavedNotice(null);

    const payload = {
      enabled,
      primaryProvider,
      primaryModel: primaryModel.trim() || "gemini-4-hydrogen",
      fallbackProvider,
      fallbackModel: fallbackModel.trim(),
      rateLimitPerMinute: Math.max(1, Math.min(600, Number(rateLimitPerMinute) || 30)),
      systemGuidanceNote: systemGuidanceNote.trim(),
      updatedByEmail: user?.email || "admin",
    };

    try {
      // Save both to Firestore (admin-protected) and Express server runtime
      const results = await Promise.allSettled([
        saveAiRuntimeConfigInFirebase(payload, user?.email || "admin"),
        apiFetch<{ config: AiRuntimeConfig }>("/api/ai/config", {
          method: "POST",
          body: JSON.stringify(payload),
        }),
      ]);

      const anySuccess = results.some((r) => r.status === "fulfilled");
      const firstError = results.find((r) => r.status === "rejected") as
        | PromiseRejectedResult
        | undefined;

      if (!anySuccess && firstError) {
        throw new Error(
          firstError.reason instanceof Error
            ? firstError.reason.message
            : "Failed to save AI configuration."
        );
      }

      setConfigSavedNotice(
        firstError
          ? "Saved configuration to Firestore (server runtime sync warning)."
          : "AI configuration saved and applied live."
      );
      await loadRuntimeMetrics();
    } catch (err) {
      setConfigError(
        err instanceof Error ? err.message : "Could not save AI configuration."
      );
    } finally {
      setSavingConfig(false);
    }
  };

  const feedbackSummary = useMemo(() => {
    const helpful = feedbackRows.filter((f) => f.rating === "helpful").length;
    const needsImprovement = feedbackRows.filter(
      (f) => f.rating === "needs_improvement"
    ).length;
    const byLang: Record<string, number> = {};
    for (const f of feedbackRows) {
      const lang = f.language || "English";
      byLang[lang] = (byLang[lang] || 0) + 1;
    }
    return { total: feedbackRows.length, helpful, needsImprovement, byLang };
  }, [feedbackRows]);

  const schemeHealth = useMemo(() => {
    const now = new Date().toISOString();
    const curatedWrapped: FarmerScheme[] = CURATED_VERIFIED_SCHEMES.map((s) => ({
      ...s,
      createdAt: now,
      updatedAt: now,
    }));
    const merged = mergeAndDeduplicateSchemes(firestoreSchemes, curatedWrapped);
    return computeHonestSchemeCounts(merged);
  }, [firestoreSchemes]);

  const toolUsageEntries = useMemo(
    () =>
      Object.entries(metrics?.recentToolUsage || {}).sort((a, b) => b[1] - a[1]),
    [metrics?.recentToolUsage]
  );

  const recentErrors = metrics?.recentErrorLogs || [];

  return (
    <div className="space-y-6">
      {/* Header Control */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold text-[#14532D] flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#16A34A]" />
            <span>Marutham AI Control Center &amp; Runtime Telemetry</span>
          </h2>
          <p className="text-xs text-[#5E7263]">
            Configure live AI models, fallback routing, rate limits, and seasonal guidance notes, and monitor latency, token usage, and anonymized farmer feedback. Private chats remain owner-only.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadRuntimeMetrics()}
          disabled={loadingMetrics}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#CBD8CB] bg-[#F7FAF7] hover:bg-[#EAF5EC] text-xs font-semibold text-[#14532D]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingMetrics ? "animate-spin" : ""}`} />
          <span>Refresh Telemetry</span>
        </button>
      </div>

      {metricsError && (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
          {metricsError}
        </div>
      )}

      {/* Server Environment Secrets Presence (No Keys Exposed) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-4 h-4 text-[#16A34A]" />
            <div>
              <p className="text-xs font-bold text-[#0F1F14]">Primary AI Engine Key</p>
              <p className="text-[11px] text-[#5E7263]">Server environment credential</p>
            </div>
          </div>
          <span
            className={`text-xs font-semibold ${
              metrics?.geminiConfigured ? "text-[#166534]" : "text-[#991B1B]"
            }`}
          >
            {metrics?.geminiConfigured ? "Configured" : "Missing"}
          </span>
        </div>

        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-4 h-4 text-[#5E7263]" />
            <div>
              <p className="text-xs font-bold text-[#0F1F14]">Backup Provider Key</p>
              <p className="text-[11px] text-[#5E7263]">Optional `OPENAI_API_KEY`</p>
            </div>
          </div>
          <span
            className={`text-xs font-semibold ${
              metrics?.openaiConfigured ? "text-[#166534]" : "text-[#64748B]"
            }`}
          >
            {metrics?.openaiConfigured ? "Configured" : "Not Set"}
          </span>
        </div>

        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 text-[#16A34A]" />
            <div>
              <p className="text-xs font-bold text-[#0F1F14]">Assistant Service State</p>
              <p className="text-[11px] text-[#5E7263]">Live farmer access</p>
            </div>
          </div>
          <span
            className={`text-xs font-semibold ${
              enabled ? "text-[#166534]" : "text-[#B45309]"
            }`}
          >
            {enabled ? "Active" : "Paused"}
          </span>
        </div>
      </div>

      {/* Live Admin AI Configuration Form */}
      <form
        onSubmit={handleSaveConfig}
        className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF4EE] pb-3">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-[#16A34A]" />
            <h3 className="font-display text-sm font-bold text-[#14532D]">
              AI Engine, Model Routing &amp; Rate Controls
            </h3>
          </div>

          <button
            type="button"
            onClick={() => setEnabled((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors ${
              enabled
                ? "border-[#16A34A] bg-[#EAF5EC] text-[#14532D]"
                : "border-amber-300 bg-amber-50 text-amber-900"
            }`}
          >
            {enabled ? (
              <>
                <PlayCircle className="w-3.5 h-3.5" />
                <span>Assistant Active</span>
              </>
            ) : (
              <>
                <PauseCircle className="w-3.5 h-3.5" />
                <span>Assistant Paused</span>
              </>
            )}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
          <label className="space-y-1.5 block">
            <span className="font-semibold text-[#334438]">Primary Provider</span>
            <select
              value={primaryProvider}
              onChange={(e) => {
                const next =
                  e.target.value === "openai_compatible" ? "openai_compatible" : "gemini";
                setPrimaryProvider(next);
                if (next === "gemini" && primaryModel === "gpt-4o-mini") {
                  setPrimaryModel("gemini-4-hydrogen");
                } else if (next === "openai_compatible" && primaryModel.startsWith("gemini")) {
                  setPrimaryModel("gpt-4o-mini");
                }
              }}
              className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white text-[#0F1F14]"
            >
              <option value="gemini">Primary Multimodal Engine</option>
              <option value="openai_compatible">OpenAI-Compatible Endpoint</option>
            </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="font-semibold text-[#334438]">Primary Model</span>
            {primaryProvider === "gemini" ? (
              <select
                value={primaryModel}
                onChange={(e) => setPrimaryModel(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white text-[#0F1F14]"
              >
                <option value="gemini-4-hydrogen">Marutham Fast (gemini-4-hydrogen)</option>
                <option value="gemini-3.1-flash-lite">Marutham Lite (gemini-3.1-flash-lite)</option>
              </select>
            ) : (
              <input
                type="text"
                value={primaryModel}
                onChange={(e) => setPrimaryModel(e.target.value)}
                placeholder="gpt-4o-mini"
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white text-[#0F1F14]"
              />
            )}
          </label>

          <label className="space-y-1.5 block">
            <span className="font-semibold text-[#334438]">Automatic Fallback</span>
            <select
              value={fallbackProvider}
              onChange={(e) =>
                setFallbackProvider(
                  e.target.value as AiRuntimeConfig["fallbackProvider"]
                )
              }
              className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white text-[#0F1F14]"
            >
              <option value="none">Disabled</option>
              <option value="openai_compatible">OpenAI-Compatible Backup</option>
              <option value="gemini">Primary Multimodal Backup</option>
            </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="font-semibold text-[#334438]">Rate Limit (Requests / Min)</span>
            <input
              type="number"
              min={1}
              max={600}
              value={rateLimitPerMinute}
              onChange={(e) => setRateLimitPerMinute(Number(e.target.value) || 30)}
              className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white text-[#0F1F14]"
            />
          </label>
        </div>

        {fallbackProvider !== "none" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <label className="space-y-1.5 block">
              <span className="font-semibold text-[#334438]">Fallback Model ID</span>
              <input
                type="text"
                value={fallbackModel}
                onChange={(e) => setFallbackModel(e.target.value)}
                placeholder={
                  fallbackProvider === "openai_compatible"
                    ? "gpt-4o-mini"
                    : "gemini-3.1-flash-lite"
                }
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white text-[#0F1F14]"
              />
            </label>
          </div>
        )}

        <label className="space-y-1.5 block text-xs">
          <span className="font-semibold text-[#334438]">
            Seasonal / State Admin Guidance Note (Injected into Assistant Context)
          </span>
          <textarea
            rows={2}
            value={systemGuidanceNote}
            onChange={(e) => setSystemGuidanceNote(e.target.value)}
            placeholder="Example: Highlight PM-KISAN e-KYC verification deadlines and Northeast Monsoon drainage advisory for Tamil Nadu coastal districts."
            className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white text-[#0F1F14]"
          />
        </label>

        {configError && (
          <p className="text-xs text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-xl p-2.5">
            {configError}
          </p>
        )}
        {configSavedNotice && (
          <p className="text-xs text-[#166534] bg-[#EAF5EC] border border-[#CFE4D0] rounded-xl p-2.5">
            {configSavedNotice}
          </p>
        )}

        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => applyConfigToForm(DEFAULT_AI_RUNTIME_CONFIG)}
            className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs font-medium text-[#4B5E50] hover:bg-[#F7FAF7]"
          >
            Reset to Defaults
          </button>

          <button
            type="submit"
            disabled={savingConfig}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] disabled:opacity-50 text-white text-xs font-semibold"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingConfig ? "Saving..." : "Save AI Configuration"}</span>
          </button>
        </div>
      </form>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 space-y-1">
          <p className="text-xs font-semibold text-[#5E7263] flex items-center gap-1.5">
            <Stethoscope className="w-3.5 h-3.5 text-[#16A34A]" />
            <span>Crop Doctor</span>
          </p>
          <p className="text-base font-bold text-[#0F1F14]">
            {doctorStatus?.available ? "Connected" : "Key Missing"}
          </p>
          <p className="text-[11px] text-[#5E7263] font-mono tabular-nums">
            {metrics?.cropDoctorCalls ?? 0} calls · {metrics?.cropDoctorErrors ?? 0} errors
          </p>
        </div>

        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 space-y-1">
          <p className="text-xs font-semibold text-[#5E7263] flex items-center gap-1.5">
            <Bot className="w-3.5 h-3.5 text-[#16A34A]" />
            <span>Assistant Turns</span>
          </p>
          <p className="text-base font-bold text-[#0F1F14] font-mono tabular-nums">
            {metrics?.assistantCalls ?? 0}
          </p>
          <p className="text-[11px] text-[#5E7263] font-mono tabular-nums">
            {metrics?.assistantErrors ?? 0} errors · {metrics?.rateLimitedCount ?? 0} throttled
          </p>
        </div>

        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 space-y-1">
          <p className="text-xs font-semibold text-[#5E7263] flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[#16A34A]" />
            <span>Avg Latency</span>
          </p>
          <p className="text-base font-bold text-[#0F1F14] font-mono tabular-nums">
            {metrics?.avgLatencyMs ? `${metrics.avgLatencyMs} ms` : "—"}
          </p>
          <p className="text-[11px] text-[#5E7263] font-mono tabular-nums">
            {metrics?.fallbackActivations ?? 0} fallback runs
          </p>
        </div>

        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 space-y-1">
          <p className="text-xs font-semibold text-[#5E7263]">Token Usage</p>
          <p className="text-base font-bold text-[#0F1F14] font-mono tabular-nums">
            {(metrics?.totalTokensUsed ?? 0).toLocaleString("en-IN")}
          </p>
          <p className="text-[11px] text-[#5E7263] font-mono truncate">
            {metrics?.modelVersion || primaryModel}
          </p>
        </div>

        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 space-y-1">
          <p className="text-xs font-semibold text-[#5E7263]">Farmer Feedback</p>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1 text-base font-bold text-[#166534] font-mono tabular-nums">
              <ThumbsUp className="w-3.5 h-3.5" />
              {feedbackSummary.helpful}
            </span>
            <span className="inline-flex items-center gap-1 text-base font-bold text-[#991B1B] font-mono tabular-nums">
              <ThumbsDown className="w-3.5 h-3.5" />
              {feedbackSummary.needsImprovement}
            </span>
          </div>
          <p className="text-[11px] text-[#5E7263] tabular-nums">
            {feedbackSummary.total} ratings recorded
          </p>
        </div>

        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 space-y-1">
          <p className="text-xs font-semibold text-[#5E7263]">Scheme Alerts</p>
          <p className="text-base font-bold text-[#0F1F14] font-mono tabular-nums">
            {schemeHealth.needsVerification + schemeHealth.updateRequired}
          </p>
          <p className="text-[11px] text-[#5E7263] tabular-nums">
            {schemeHealth.needsVerification} unverified · {schemeHealth.updateRequired} update due
          </p>
        </div>
      </div>

      {/* Tool Call Distribution & Guardrails */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-3">
          <h3 className="font-display text-sm font-bold text-[#14532D]">
            Assistant Function Tool Invocations (Since Server Boot)
          </h3>
          {toolUsageEntries.length === 0 ? (
            <p className="text-xs text-[#5E7263]">
              No tool calls recorded since server startup. Usage increments cleanly as farmers query schemes, weather, fertilizer norms, or farm tools.
            </p>
          ) : (
            <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
              {toolUsageEntries.map(([toolName, count]) => (
                <div
                  key={toolName}
                  className="flex items-center justify-between text-xs border-b border-[#F4F9F4] pb-1.5"
                >
                  <span className="font-mono text-[#0F1F14]">{toolName}</span>
                  <span className="font-mono tabular-nums font-bold text-[#166534]">{count}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-3">
          <h3 className="font-display text-sm font-bold text-[#14532D]">
            Privacy, Rate Limiting &amp; Grounding Guardrails
          </h3>
          <ul className="space-y-2 text-xs text-[#334438]">
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
              <span>
                Farmer AI conversations and messages are strictly owner-scoped via Firestore Security Rules (`ownerUid == request.auth.uid`).
              </span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
              <span>
                Uploaded documents and photos are strictly MIME/size validated (6 MB cap) and passed safely to the AI model without server execution.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
              <span>
                Reminder writes triggered through AI Assistant always require explicit farmer button confirmation before saving to `farmer_reminders`.
              </span>
            </li>
          </ul>
        </div>
      </div>

      {/* Recent Server AI Error Logs */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-3">
        <h3 className="font-display text-sm font-bold text-[#14532D]">
          Recent Sanitized AI Endpoint Logs
        </h3>
        {recentErrors.length === 0 ? (
          <p className="text-xs text-[#5E7263]">
            No AI endpoint errors or rate-limit events recorded since server start.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#DCE8DC] text-[#5E7263]">
                  <th className="py-2 pr-3 font-semibold">Timestamp</th>
                  <th className="py-2 pr-3 font-semibold">Endpoint</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 font-semibold">Message</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF4EE]">
                {recentErrors.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 pr-3 font-mono text-[11px] text-[#5E7263] whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleString()}
                    </td>
                    <td className="py-2 pr-3 font-mono text-[#0F1F14]">{log.endpoint}</td>
                    <td className="py-2 pr-3 font-mono font-semibold text-[#991B1B]">
                      {log.statusCode}
                    </td>
                    <td className="py-2 text-[#334438]">{log.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  RefreshCw,
  Stethoscope,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { CURATED_VERIFIED_SCHEMES } from "../../data/curatedAgriCatalog";
import { apiFetch } from "../../services/apiClient";
import { subscribeAllAiFeedbackForAdmin } from "../../services/assistantFirestoreService";
import {
  computeHonestSchemeCounts,
  mergeAndDeduplicateSchemes,
} from "../../services/schemeCatalogService";
import type { AiFeedbackRecord, FarmerScheme } from "../../types/marutham";

interface AiMetricsPayload {
  geminiConfigured: boolean;
  modelVersion: string;
  startedAt: string;
  cropDoctorCalls: number;
  cropDoctorErrors: number;
  assistantCalls: number;
  assistantErrors: number;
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
  const [metrics, setMetrics] = useState<AiMetricsPayload | null>(null);
  const [doctorStatus, setDoctorStatus] = useState<CropDoctorStatusPayload | null>(null);
  const [feedbackRows, setFeedbackRows] = useState<AiFeedbackRecord[]>([]);
  const [loadingMetrics, setLoadingMetrics] = useState(true);
  const [metricsError, setMetricsError] = useState<string | null>(null);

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
    const unsub = subscribeAllAiFeedbackForAdmin(setFeedbackRows, () => {});
    return () => unsub();
  }, []);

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

  return (
    <div className="space-y-6">
      {/* Header Control */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold text-[#14532D] flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#16A34A]" />
            <span>AI Runtime Telemetry &amp; Quality Aggregates</span>
          </h2>
          <p className="text-xs text-[#5E7263]">
            Monitors server-side Gemini 4 connectivity, Crop Doctor health, tool invocation counts, and anonymized farmer feedback ratings. Private farmer chat messages are never exposed here.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadRuntimeMetrics()}
          disabled={loadingMetrics}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#CBD8CB] bg-[#F7FAF7] hover:bg-[#EAF5EC] text-xs font-semibold text-[#14532D]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingMetrics ? "animate-spin" : ""}`} />
          <span>Refresh Metrics</span>
        </button>
      </div>

      {metricsError && (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
          {metricsError}
        </div>
      )}

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-1.5">
          <p className="text-xs font-semibold text-[#5E7263] flex items-center gap-1.5">
            <Stethoscope className="w-3.5 h-3.5 text-[#16A34A]" />
            <span>Crop Doctor Engine</span>
          </p>
          <p className="text-lg font-bold text-[#0F1F14]">
            {doctorStatus?.available ? "Connected" : "Key Missing"}
          </p>
          <p className="text-xs text-[#5E7263] font-mono tabular-nums">
            {metrics?.cropDoctorCalls ?? 0} calls · {metrics?.cropDoctorErrors ?? 0} errors
          </p>
        </div>

        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-1.5">
          <p className="text-xs font-semibold text-[#5E7263] flex items-center gap-1.5">
            <Bot className="w-3.5 h-3.5 text-[#16A34A]" />
            <span>MARUTHAM AI Assistant</span>
          </p>
          <p className="text-lg font-bold text-[#0F1F14] font-mono">
            {metrics?.modelVersion || "gemini-4-hydrogen"}
          </p>
          <p className="text-xs text-[#5E7263] font-mono tabular-nums">
            {metrics?.assistantCalls ?? 0} turns · {metrics?.assistantErrors ?? 0} errors
          </p>
        </div>

        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-1.5">
          <p className="text-xs font-semibold text-[#5E7263]">Farmer Feedback Aggregates</p>
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1 text-base font-bold text-[#166534] font-mono tabular-nums">
              <ThumbsUp className="w-4 h-4" />
              {feedbackSummary.helpful}
            </span>
            <span className="inline-flex items-center gap-1 text-base font-bold text-[#991B1B] font-mono tabular-nums">
              <ThumbsDown className="w-4 h-4" />
              {feedbackSummary.needsImprovement}
            </span>
          </div>
          <p className="text-xs text-[#5E7263] tabular-nums">
            {feedbackSummary.total} total feedback ratings
          </p>
        </div>

        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-1.5">
          <p className="text-xs font-semibold text-[#5E7263]">Scheme Verification Alerts</p>
          <p className="text-lg font-bold text-[#0F1F14] font-mono tabular-nums">
            {schemeHealth.needsVerification + schemeHealth.updateRequired}
          </p>
          <p className="text-xs text-[#5E7263] tabular-nums">
            {schemeHealth.needsVerification} unverified · {schemeHealth.updateRequired} expired/update needed
          </p>
        </div>
      </div>

      {/* Tool Call Distribution */}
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
            <div className="space-y-2">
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
            Privacy &amp; Grounding Guardrails Active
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
                Crop Doctor diagnoses never invent synthetic confidence scores (stores `null` when image clarity is insufficient and triggers retake prompt).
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
    </div>
  );
}

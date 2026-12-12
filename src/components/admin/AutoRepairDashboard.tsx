import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Cpu,
  History,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Terminal,
  Wrench,
} from "lucide-react";
import { MaruthamAutoRepairService } from "../../services/MaruthamAutoRepairService";
import { apiFetch } from "../../services/apiClient";
import type { ChatbotHealthState, RepairIncident } from "../../types/autoRepair";

type SelfHealingStage =
  | "detected"
  | "diagnosed"
  | "proposal_created"
  | "security_validated"
  | "tested"
  | "pending_admin_approval"
  | "deployed"
  | "verified"
  | "rolled_back";

interface ServerSelfHealingIncident {
  id: string;
  detectedAt: string;
  category: string;
  severity: "low" | "medium" | "high" | "critical";
  sourceRoute: string;
  errorMessage: string;
  stage: SelfHealingStage;
  stageHistory: Array<{ stage: SelfHealingStage; timestamp: string; note: string }>;
  diagnosis: string;
  proposedAction: string;
  targetScope: string;
  safeRuntimeRecovered: boolean;
  securityValidation: {
    passed: boolean;
    checkedRules: string[];
    blockedReason?: string;
  };
  testResult: {
    passed: boolean;
    summary: string;
    checkedAt: string;
  };
  checkpointBackupId?: string;
  approvedByEmail?: string;
  approvedAt?: string;
  verifiedAt?: string;
  rolledBackAt?: string;
}

const PIPELINE_STEPS: Array<{ key: SelfHealingStage; label: string }> = [
  { key: "detected", label: "Detect" },
  { key: "diagnosed", label: "Diagnose" },
  { key: "proposal_created", label: "Propose" },
  { key: "security_validated", label: "Security Check" },
  { key: "tested", label: "Sandbox Test" },
  { key: "pending_admin_approval", label: "Admin Approval" },
  { key: "deployed", label: "Deploy" },
  { key: "verified", label: "Verified" },
];

export const AutoRepairDashboard: React.FC = () => {
  const [health, setHealth] = useState<ChatbotHealthState>(MaruthamAutoRepairService.getHealthState());
  const [clientIncidents, setClientIncidents] = useState<RepairIncident[]>(MaruthamAutoRepairService.getIncidents());
  const [serverIncidents, setServerIncidents] = useState<ServerSelfHealingIncident[]>([]);
  const [loadingServer, setLoadingServer] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [diagnosticMsg, setDiagnosticMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadServerIncidents = useCallback(async () => {
    setLoadingServer(true);
    try {
      const res = await apiFetch<{ incidents: ServerSelfHealingIncident[] }>("/api/console/self-healing/incidents");
      setServerIncidents(Array.isArray(res.incidents) ? res.incidents : []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load Self-Healing pipeline queue.");
    } finally {
      setLoadingServer(false);
    }
  }, []);

  useEffect(() => {
    const unsubHealth = MaruthamAutoRepairService.subscribe(setHealth);
    const unsubIncidents = MaruthamAutoRepairService.subscribeIncidents(setClientIncidents);
    void loadServerIncidents();
    return () => {
      unsubHealth();
      unsubIncidents();
    };
  }, [loadServerIncidents]);

  const handleDiagnostic = () => {
    const res = MaruthamAutoRepairService.runManualDiagnostic();
    setDiagnosticMsg(res.message);
    void loadServerIncidents();
    setTimeout(() => setDiagnosticMsg(null), 5000);
  };

  const handleApproveAndDeploy = async (incidentId: string) => {
    setBusyId(incidentId);
    setErrorMsg(null);
    setDiagnosticMsg(null);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>("/api/console/self-healing/approve", {
        method: "POST",
        body: JSON.stringify({ incidentId }),
      });
      setDiagnosticMsg(res.message);
      await loadServerIncidents();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to deploy self-healing fix.");
    } finally {
      setBusyId(null);
    }
  };

  const handleRollback = async (incidentId: string) => {
    setBusyId(incidentId);
    setErrorMsg(null);
    setDiagnosticMsg(null);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>("/api/console/self-healing/rollback", {
        method: "POST",
        body: JSON.stringify({ incidentId }),
      });
      setDiagnosticMsg(res.message);
      await loadServerIncidents();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to execute rollback.");
    } finally {
      setBusyId(null);
    }
  };

  const pendingApprovals = serverIncidents.filter((i) => i.stage === "pending_admin_approval").length;
  const verifiedCount = serverIncidents.filter((i) => i.stage === "verified").length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-2xl shadow-sm border border-[#DCE8DC]">
        <div>
          <div className="flex items-center gap-2 text-[#0f4c29] font-semibold text-sm mb-1">
            <Activity className="w-4 h-4" />
            <span>Controlled 8-Stage Self-Healing Engine</span>
          </div>
          <h2 className="font-display text-xl font-bold text-[#0f172a]">MARUTHAM AI Self-Healing Control Panel</h2>
          <p className="text-sm text-[#4B5E50] mt-0.5">
            Detects errors, diagnoses root cause, runs security &amp; sandbox checks, creates recovery checkpoints, and awaits Admin approval before applying fixes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleDiagnostic}
            className="flex items-center gap-2 px-4 py-2.5 bg-[#0f4c29] hover:bg-[#166534] text-white rounded-xl font-semibold text-xs sm:text-sm transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${loadingServer ? "animate-spin" : ""}`} />
            <span>Run Full Diagnostic</span>
          </button>
          <button
            type="button"
            onClick={() => MaruthamAutoRepairService.toggleAutoRepair(!health.autoRepairEnabled)}
            className={`px-4 py-2.5 rounded-xl font-semibold text-xs sm:text-sm transition-colors border ${
              health.autoRepairEnabled
                ? "bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]"
                : "bg-[#F0FDF4] text-[#166534] border-[#BBF7D0]"
            }`}
          >
            {health.autoRepairEnabled ? "Pause Client Monitor" : "Resume Client Monitor"}
          </button>
        </div>
      </div>

      {/* Security Boundary Banner */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-[#F7FAF7] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs text-[#334155]">
          <Lock className="w-4 h-4 text-[#0f4c29] shrink-0 mt-0.5" />
          <div>
            <p className="font-bold text-[#0F1F14]">Strict Autonomous Safety Guardrails Active</p>
            <p>
              AI diagnosis is permanently blocked from modifying authentication, OTP flows, RBAC, MFA gates, Firestore/Supabase security rules, secrets, or backups. Every fix creates a pre-repair checkpoint with instant rollback.
            </p>
          </div>
        </div>
        <span className="px-3 py-1 rounded-full bg-white border border-[#DCE8DC] text-[11px] font-semibold text-[#0f4c29] shrink-0">
          Human Admin Approval Required
        </span>
      </div>

      {diagnosticMsg && (
        <div className="p-4 bg-[#F0FDF4] border border-[#BBF7D0] text-[#166534] rounded-xl text-sm flex items-center gap-3">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <span>{diagnosticMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-4 bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B] rounded-xl text-sm">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-2xl border border-[#DCE8DC]">
          <div className="text-[#64748B] text-xs font-semibold uppercase tracking-wider">Runtime Health</div>
          <div className="flex items-center gap-2 mt-2">
            <span className={`inline-block w-3 h-3 rounded-full ${health.status === "healthy" ? "bg-[#16A34A]" : "bg-[#D97706]"}`} />
            <span className="text-lg font-bold text-[#0F1F14] capitalize">{health.status}</span>
          </div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-[#DCE8DC]">
          <div className="text-[#64748B] text-xs font-semibold uppercase tracking-wider">Pending Admin Approval</div>
          <div className="text-2xl font-bold text-[#0F1F14] mt-2 font-mono tabular-nums">{pendingApprovals}</div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-[#DCE8DC]">
          <div className="text-[#64748B] text-xs font-semibold uppercase tracking-wider">Verified Repairs</div>
          <div className="text-2xl font-bold text-[#166534] mt-2 font-mono tabular-nums">{verifiedCount}</div>
        </div>

        <div className="bg-white p-5 rounded-2xl border border-[#DCE8DC]">
          <div className="text-[#64748B] text-xs font-semibold uppercase tracking-wider">Last Heartbeat Ping</div>
          <div className="text-sm font-mono font-semibold text-[#0F1F14] mt-2">
            {new Date(health.lastSuccessfulPing).toLocaleTimeString()}
          </div>
        </div>
      </div>

      {/* Controlled 8-Stage Repair Queue */}
      <div className="bg-white rounded-2xl border border-[#DCE8DC] overflow-hidden">
        <div className="p-5 border-b border-[#EEF4EE] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Wrench className="w-5 h-5 text-[#0f4c29]" />
            <h3 className="font-bold text-[#0F1F14]">Controlled Repair Workflow Queue ({serverIncidents.length})</h3>
          </div>
          <span className="text-xs text-[#64748B] bg-[#F7FAF7] px-3 py-1 rounded-full font-medium">
            AAL2 Authenticated Actions
          </span>
        </div>

        {serverIncidents.length === 0 ? (
          <div className="p-10 text-center text-[#64748B]">
            <CheckCircle2 className="w-10 h-10 mx-auto text-[#16A34A] mb-2 opacity-80" />
            <p className="font-semibold text-[#0F1F14]">No open self-healing incidents</p>
            <p className="text-xs mt-1">
              Runtime exceptions, AI stream failures, slow endpoints, and database sync alerts automatically appear here when detected.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#EEF4EE]">
            {serverIncidents.map((inc) => {
              const stageIdx = PIPELINE_STEPS.findIndex((s) => s.key === inc.stage);
              return (
                <div key={inc.id} className="p-5 space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`px-2 py-0.5 rounded-md font-bold uppercase ${
                            inc.severity === "critical" || inc.severity === "high"
                              ? "bg-[#FEE2E2] text-[#991B1B]"
                              : inc.severity === "medium"
                              ? "bg-[#FEF3C7] text-[#92400E]"
                              : "bg-[#F1F5F9] text-[#334155]"
                          }`}
                        >
                          {inc.severity}
                        </span>
                        <span className="font-semibold text-[#0f4c29]">{inc.category}</span>
                        <span className="text-[#64748B] font-mono">· {inc.sourceRoute}</span>
                        <span className="text-[#64748B] font-mono">
                          · {new Date(inc.detectedAt).toLocaleString()}
                        </span>
                      </div>

                      <p className="text-sm font-bold text-[#0F1F14] font-mono break-words">
                        {inc.errorMessage}
                      </p>
                      <p className="text-xs text-[#4B5E50]">
                        <strong>Diagnosis:</strong> {inc.diagnosis}
                      </p>
                      <p className="text-xs text-[#0f4c29] bg-[#F7FAF7] px-3 py-2 rounded-xl border border-[#DCE8DC]">
                        <strong>Proposed Safe Fix ({inc.targetScope}):</strong> {inc.proposedAction}
                      </p>

                      <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold ${
                            inc.securityValidation.passed
                              ? "bg-[#DCFCE7] text-[#166534]"
                              : "bg-[#FEE2E2] text-[#991B1B]"
                          }`}
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>
                            {inc.securityValidation.passed ? "Security Policy Passed" : "Security Policy Blocked"}
                          </span>
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold ${
                            inc.testResult.passed
                              ? "bg-[#EAF5EC] text-[#0f4c29]"
                              : "bg-[#FEF3C7] text-[#92400E]"
                          }`}
                        >
                          <Cpu className="w-3.5 h-3.5" />
                          <span>{inc.testResult.passed ? "Sandbox Check Passed" : "Sandbox Warning"}</span>
                        </span>
                        {inc.checkpointBackupId && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F8FAFC] border border-[#CBD8CB] font-mono text-[#334155]">
                            <History className="w-3 h-3" />
                            <span>Checkpoint: {inc.checkpointBackupId}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <span
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold uppercase ${
                          inc.stage === "verified"
                            ? "bg-[#DCFCE7] text-[#166534]"
                            : inc.stage === "rolled_back"
                            ? "bg-[#FEE2E2] text-[#991B1B]"
                            : "bg-[#FEF3C7] text-[#92400E]"
                        }`}
                      >
                        {inc.stage.replace(/_/g, " ")}
                      </span>

                      {inc.stage === "pending_admin_approval" && inc.securityValidation.passed && (
                        <button
                          type="button"
                          disabled={busyId === inc.id}
                          onClick={() => void handleApproveAndDeploy(inc.id)}
                          className="px-3.5 py-2 rounded-xl bg-[#0f4c29] hover:bg-[#166534] text-white text-xs font-semibold transition-colors disabled:opacity-60"
                        >
                          {busyId === inc.id ? "Verifying..." : "Approve, Checkpoint & Deploy"}
                        </button>
                      )}

                      {inc.stage === "verified" && inc.checkpointBackupId && (
                        <button
                          type="button"
                          disabled={busyId === inc.id}
                          onClick={() => void handleRollback(inc.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#FECACA] text-[#991B1B] hover:bg-[#FEF2F2] text-xs font-semibold"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Rollback</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 8-Stage Pipeline Strip */}
                  <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5 pt-1">
                    {PIPELINE_STEPS.map((st, idx) => {
                      const reached =
                        inc.stage === "rolled_back"
                          ? idx <= 6
                          : stageIdx >= idx;
                      return (
                        <div
                          key={st.key}
                          className={`px-2 py-1.5 rounded-lg text-[10px] font-semibold text-center border ${
                            reached
                              ? inc.stage === "rolled_back" && idx === 6
                                ? "bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]"
                                : "bg-[#EAF5EC] border-[#BBF7D0] text-[#166534]"
                              : "bg-[#F8FAFC] border-[#E2E8F0] text-[#94A3B8]"
                          }`}
                        >
                          {st.label}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Browser Retry Circuit Telemetry */}
      <div className="bg-white rounded-2xl border border-[#DCE8DC] overflow-hidden">
        <div className="p-5 border-b border-[#EEF4EE] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Terminal className="w-5 h-5 text-[#334155]" />
            <h3 className="font-bold text-[#0F1F14]">Browser Session Circuit Log</h3>
          </div>
          <span className="text-xs text-[#64748B] bg-[#F1F5F9] px-2.5 py-1 rounded-full font-medium">
            {clientIncidents.length} events
          </span>
        </div>

        {clientIncidents.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#64748B]">
            Zero browser-side circuit retries recorded in the current session.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F7FAF7] text-[#4B5E50] font-semibold border-b border-[#DCE8DC]">
                  <th className="p-3.5">Timestamp</th>
                  <th className="p-3.5">Category</th>
                  <th className="p-3.5">Component</th>
                  <th className="p-3.5">Error Message</th>
                  <th className="p-3.5">Mitigation</th>
                  <th className="p-3.5">Retries</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF4EE] text-[#334155]">
                {clientIncidents.slice(0, 25).map((inc) => (
                  <tr key={inc.id} className="hover:bg-[#F7FAF7]">
                    <td className="p-3.5 font-mono text-[#64748B]">{new Date(inc.timestamp).toLocaleTimeString()}</td>
                    <td className="p-3.5 font-semibold text-[#991B1B]">{inc.category}</td>
                    <td className="p-3.5 font-medium">{inc.component}</td>
                    <td className="p-3.5 font-mono max-w-xs truncate">{inc.errorMessage}</td>
                    <td className="p-3.5 text-[#166534]">{inc.actionTaken}</td>
                    <td className="p-3.5 font-mono text-center">{inc.retryCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Lock,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useAuth } from "../../context/AuthContext";
import { apiFetch } from "../../services/apiClient";
import { isSupabaseConfigured, supabase } from "../../services/supabaseClient";
import type { AuthUser, FarmerScheme } from "../../types/marutham";
import { useAdminSecurity } from "./AdminMfaGate";

export interface AuditLogRecord {
  id: string;
  admin_id: string;
  admin_email?: string;
  actor_email?: string;
  action: string;
  target_table: string;
  target_id: string;
  payload_diff: {
    before?: unknown;
    after?: unknown;
    reason?: string;
  } | null;
  ip_address: string | null;
  auth_assurance?: string;
  created_at: string;
}

interface AdminSecurityAuditPanelProps {
  schemes: FarmerScheme[];
  users: AuthUser[];
  formattedRemaining: string;
  onForceLock: () => Promise<void>;
}

type PrivilegedActionType = "verify_scheme" | "broadcast_pest_alert" | "suspend_account";

export function AdminSecurityAuditPanel({
  schemes,
  users,
  formattedRemaining,
  onForceLock,
}: AdminSecurityAuditPanelProps) {
  const { user } = useAuth();
  const { aalLevel, mfaProvider, aal2ExpiresAt } = useAdminSecurity();

  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [supabaseLogs, setSupabaseLogs] = useState<AuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [actionFilter, setActionFilter] = useState("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Privileged Action Console state (routes via Supabase Edge Function or Express AAL2 proxy)
  const [actionType, setActionType] = useState<PrivilegedActionType>("verify_scheme");
  const [submitting, setSubmitting] = useState(false);
  const [actionResult, setActionResult] = useState<{ ok: boolean; message: string } | null>(null);

  // Verify scheme fields
  const [selectedSchemeId, setSelectedSchemeId] = useState("");
  const [verificationStatus, setVerificationStatus] = useState<
    "verified" | "district_unverified" | "archived"
  >("verified");
  const [schemeReason, setSchemeReason] = useState("");

  // Broadcast pest alert fields
  const [cropName, setCropName] = useState("Paddy");
  const [pestName, setPestName] = useState("");
  const [severity, setSeverity] = useState<"Low" | "Moderate" | "High" | "Critical">("High");
  const [alertState, setAlertState] = useState("Tamil Nadu");
  const [alertDistrict, setAlertDistrict] = useState("Thanjavur");
  const [advisoryNote, setAdvisoryNote] = useState("");

  // Account suspension fields
  const [targetUserId, setTargetUserId] = useState("");
  const [targetAccountStatus, setTargetAccountStatus] = useState<"active" | "disabled">("disabled");
  const [suspendReason, setSuspendReason] = useState("");

  useEffect(() => {
    if (!selectedSchemeId && schemes.length > 0) {
      setSelectedSchemeId(schemes[0].id);
    }
  }, [schemes, selectedSchemeId]);

  useEffect(() => {
    if (!targetUserId && users.length > 0) {
      const nonSelf = users.find((u) => u.id !== user?.id);
      if (nonSelf) setTargetUserId(nonSelf.id);
    }
  }, [users, targetUserId, user?.id]);

  const fetchAuditLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        logs: AuditLogRecord[];
        supabaseLogs?: AuditLogRecord[];
        immutableEnforced?: boolean;
      }>("/api/console/security/audit-logs");
      setLogs(Array.isArray(res.logs) ? res.logs : []);
      setSupabaseLogs(Array.isArray(res.supabaseLogs) ? res.supabaseLogs : []);

      // Also attempt direct RLS-verified read when Supabase AAL2 session is active
      if (user?.authSource === "supabase" && isSupabaseConfigured && supabase) {
        const { data } = await supabase
          .from("admin_audit_logs")
          .select("id, admin_id, actor_email, action, target_table, target_id, payload_diff, ip_address, created_at")
          .order("created_at", { ascending: false })
          .limit(100);
        if (Array.isArray(data) && data.length > 0) {
          setSupabaseLogs(data as AuditLogRecord[]);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load immutable audit logs.");
    } finally {
      setLoading(false);
    }
  }, [user?.authSource]);

  useEffect(() => {
    void fetchAuditLogs();
  }, [fetchAuditLogs]);

  const combinedLogs = useMemo(() => {
    const map = new Map<string, AuditLogRecord>();
    for (const item of [...supabaseLogs, ...logs]) {
      if (!item?.id) continue;
      if (!map.has(item.id)) {
        map.set(item.id, item);
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  }, [logs, supabaseLogs]);

  const uniqueActions = useMemo(() => {
    const set = new Set<string>();
    combinedLogs.forEach((l) => set.add(l.action));
    return Array.from(set).sort();
  }, [combinedLogs]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return combinedLogs.filter((entry) => {
      if (actionFilter !== "all" && entry.action !== actionFilter) return false;
      if (!q) return true;
      const email = (entry.admin_email || entry.actor_email || "").toLowerCase();
      return (
        entry.action.toLowerCase().includes(q) ||
        entry.target_table.toLowerCase().includes(q) ||
        entry.target_id.toLowerCase().includes(q) ||
        email.includes(q) ||
        (entry.ip_address || "").toLowerCase().includes(q)
      );
    });
  }, [combinedLogs, searchQuery, actionFilter]);

  const anomalyMetrics = useMemo(() => {
    const now = Date.now();
    const last24h = combinedLogs.filter(
      (l) => now - new Date(l.created_at).getTime() <= 24 * 60 * 60 * 1000
    );
    const suspensions = last24h.filter((l) => l.action === "suspend_account").length;
    const failedMfaOrLocks = last24h.filter(
      (l) => l.action.includes("downgrade") || l.action.includes("lock")
    ).length;
    const distinctIps = new Set(last24h.map((l) => l.ip_address).filter(Boolean)).size;
    return {
      total24h: last24h.length,
      suspensions,
      failedMfaOrLocks,
      distinctIps,
    };
  }, [combinedLogs]);

  const handleRunPrivilegedAction = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setActionResult(null);

    try {
      let bodyPayload: Record<string, unknown>;
      if (actionType === "verify_scheme") {
        if (!selectedSchemeId.trim() || schemeReason.trim().length < 3) {
          throw new Error("Select a scheme and enter an audit reason (min 3 chars).");
        }
        bodyPayload = {
          action: "verify_scheme",
          schemeId: selectedSchemeId.trim(),
          verificationStatus,
          reason: schemeReason.trim(),
        };
      } else if (actionType === "broadcast_pest_alert") {
        if (pestName.trim().length < 2 || advisoryNote.trim().length < 5) {
          throw new Error("Enter pest/disease name and an advisory note (min 5 chars).");
        }
        bodyPayload = {
          action: "broadcast_pest_alert",
          cropName: cropName.trim(),
          diseaseOrPestName: pestName.trim(),
          severity,
          state: alertState.trim(),
          district: alertDistrict.trim(),
          moderationStatus: "verified",
          advisoryNote: advisoryNote.trim(),
        };
      } else {
        if (!targetUserId.trim() || suspendReason.trim().length < 5) {
          throw new Error("Select a target account and enter a reason (min 5 chars).");
        }
        bodyPayload = {
          action: "suspend_account",
          targetUserId: targetUserId.trim(),
          accountStatus: targetAccountStatus,
          reason: suspendReason.trim(),
        };
      }

      // If authenticated via Supabase AAL2 session, invoke the Supabase Edge Function proxy directly
      if (user?.authSource === "supabase" && isSupabaseConfigured && supabase) {
        const { data: sess } = await supabase.auth.getSession();
        const accessToken = sess?.session?.access_token;
        if (!accessToken) {
          throw new Error("Supabase access token missing. Please re-authenticate.");
        }
        const { data: fnData, error: fnErr } = await supabase.functions.invoke("admin-action", {
          body: bodyPayload,
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (fnErr) {
          throw new Error(fnErr.message || "Edge Function proxy rejected privileged mutation.");
        }
        setActionResult({
          ok: true,
          message: `Executed via Zero-Trust Edge Function (${String(fnData?.auditLogId || "audited")}).`,
        });
      } else {
        const res = await apiFetch<{ ok: boolean; auditEntry?: { id: string } }>(
          "/api/console/security/admin-action",
          {
            method: "POST",
            body: JSON.stringify(bodyPayload),
          }
        );
        setActionResult({
          ok: true,
          message: `Executed via AAL2 server proxy and recorded to immutable audit trail (${res.auditEntry?.id || "ok"}).`,
        });
      }

      setSchemeReason("");
      setAdvisoryNote("");
      setSuspendReason("");
      await fetchAuditLogs();
    } catch (err) {
      setActionResult({
        ok: false,
        message: err instanceof Error ? err.message : "Privileged action failed.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Zero-Trust Security Posture Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0f4c29] text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#166534]">
              Passkey Status
            </p>
            <p className="text-lg font-display font-bold text-[#0F1F14]">
              {aalLevel === "aal2" ? "Passkey Verified" : "Locked"}
            </p>
            <p className="text-[11px] text-[#4B5E50] truncate">
              {mfaProvider === "supabase_totp" ? "Supabase MFA TOTP" : "Email QR / Passkey / TOTP"}
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#FEF3C7] text-[#92400E] flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
              Session Timer
            </p>
            <p className="text-lg font-mono font-bold tabular-nums text-[#0F1F14]">
              {formattedRemaining}
            </p>
            <div className="flex items-center justify-between gap-2 mt-0.5">
              <span className="text-[11px] text-[#64748B] truncate">
                {aal2ExpiresAt
                  ? `Expires ${new Date(aal2ExpiresAt).toLocaleTimeString()}`
                  : "60m idle lock"}
              </span>
              <button
                type="button"
                onClick={() => void onForceLock()}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#DC2626] hover:underline shrink-0"
              >
                <Lock className="w-3 h-3" />
                Lock Now
              </button>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#EEF4EE] text-[#0f4c29] flex items-center justify-center shrink-0">
            <Activity className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
              24h Audited Events
            </p>
            <p className="text-lg font-mono font-bold tabular-nums text-[#0F1F14]">
              {anomalyMetrics.total24h}
            </p>
            <p className="text-[11px] text-[#64748B]">
              {anomalyMetrics.distinctIps} unique IP source{anomalyMetrics.distinctIps === 1 ? "" : "s"}
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              anomalyMetrics.suspensions > 0 || anomalyMetrics.failedMfaOrLocks > 0
                ? "bg-[#FEF2F2] text-[#DC2626]"
                : "bg-[#F0FDF4] text-[#16A34A]"
            }`}
          >
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
              Privilege &amp; Lock Alerts
            </p>
            <p className="text-lg font-mono font-bold tabular-nums text-[#0F1F14]">
              {anomalyMetrics.suspensions + anomalyMetrics.failedMfaOrLocks}
            </p>
            <p className="text-[11px] text-[#64748B]">
              {anomalyMetrics.suspensions} account actions · {anomalyMetrics.failedMfaOrLocks} locks
            </p>
          </div>
        </div>
      </div>

      {/* Zero-Trust Privileged Mutation Console */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-base text-[#0F1F14] flex items-center gap-2">
              <Terminal className="w-4 h-4 text-[#0f4c29]" />
              Zero-Trust Privileged Action Console
            </h2>
            <p className="text-xs text-[#4B5E50] mt-0.5">
              Routes through strict Zod validation and writes before/after JSON snapshots to the append-only audit log.
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-[11px] font-semibold text-[#166534]">
            Append-Only Audit Enforced
          </span>
        </div>

        {actionResult && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-center gap-2 ${
              actionResult.ok
                ? "border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]"
                : "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]"
            }`}
          >
            {actionResult.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{actionResult.message}</span>
          </div>
        )}

        <form onSubmit={handleRunPrivilegedAction} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                Privileged Action
              </label>
              <select
                value={actionType}
                onChange={(e) => {
                  setActionType(e.target.value as PrivilegedActionType);
                  setActionResult(null);
                }}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white text-xs font-medium min-h-[40px]"
              >
                <option value="verify_scheme">Verify / Archive Scheme</option>
                <option value="broadcast_pest_alert">Broadcast Verified Pest Alert</option>
                <option value="suspend_account">Suspend / Reactivate Account</option>
              </select>
            </div>

            {actionType === "verify_scheme" && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Target Scheme
                  </label>
                  <select
                    value={selectedSchemeId}
                    onChange={(e) => setSelectedSchemeId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white text-xs min-h-[40px]"
                  >
                    {schemes.length === 0 && <option value="pm-kisan">PM-KISAN</option>}
                    {schemes.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    New Verification Status
                  </label>
                  <select
                    value={verificationStatus}
                    onChange={(e) =>
                      setVerificationStatus(
                        e.target.value as "verified" | "district_unverified" | "archived"
                      )
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white text-xs min-h-[40px]"
                  >
                    <option value="verified">Verified</option>
                    <option value="district_unverified">District Unverified</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
              </>
            )}

            {actionType === "broadcast_pest_alert" && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Crop Name
                  </label>
                  <input
                    type="text"
                    value={cropName}
                    onChange={(e) => setCropName(e.target.value)}
                    placeholder="e.g. Paddy"
                    className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs min-h-[40px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Pest / Disease Name
                  </label>
                  <input
                    type="text"
                    value={pestName}
                    onChange={(e) => setPestName(e.target.value)}
                    placeholder="e.g. Brown Planthopper"
                    className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs min-h-[40px]"
                  />
                </div>
              </>
            )}

            {actionType === "suspend_account" && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Target Account
                  </label>
                  <select
                    value={targetUserId}
                    onChange={(e) => setTargetUserId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white text-xs min-h-[40px]"
                  >
                    {users
                      .filter((u) => u.id !== user?.id)
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.fullName} ({u.email})
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Account Status
                  </label>
                  <select
                    value={targetAccountStatus}
                    onChange={(e) =>
                      setTargetAccountStatus(e.target.value as "active" | "disabled")
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white text-xs min-h-[40px]"
                  >
                    <option value="disabled">Disable / Suspend</option>
                    <option value="active">Reactivate</option>
                  </select>
                </div>
              </>
            )}
          </div>

          {actionType === "broadcast_pest_alert" && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                  Severity
                </label>
                <select
                  value={severity}
                  onChange={(e) =>
                    setSeverity(e.target.value as "Low" | "Moderate" | "High" | "Critical")
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white text-xs min-h-[40px]"
                >
                  <option value="Low">Low</option>
                  <option value="Moderate">Moderate</option>
                  <option value="High">High</option>
                  <option value="Critical">Critical</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                  State
                </label>
                <input
                  type="text"
                  value={alertState}
                  onChange={(e) => setAlertState(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs min-h-[40px]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                  District
                </label>
                <input
                  type="text"
                  value={alertDistrict}
                  onChange={(e) => setAlertDistrict(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs min-h-[40px]"
                />
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
            <div className="flex-1">
              <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                {actionType === "broadcast_pest_alert"
                  ? "Official Advisory Note (Recorded in Audit Diff)"
                  : "Mandatory Justification / Audit Note"}
              </label>
              <input
                type="text"
                value={
                  actionType === "verify_scheme"
                    ? schemeReason
                    : actionType === "broadcast_pest_alert"
                      ? advisoryNote
                      : suspendReason
                }
                onChange={(e) => {
                  const v = e.target.value;
                  if (actionType === "verify_scheme") setSchemeReason(v);
                  else if (actionType === "broadcast_pest_alert") setAdvisoryNote(v);
                  else setSuspendReason(v);
                }}
                placeholder="Document why this privileged change is authorized..."
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs min-h-[40px]"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-xl bg-[#0f4c29] hover:bg-[#0b3a1f] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 min-h-[40px] disabled:opacity-60 shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{submitting ? "Executing..." : "Execute Audited Action"}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Immutable Security & Audit Log Table */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EEF4EE] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-base text-[#0F1F14]">
              Immutable Security &amp; Audit Logs
            </h2>
            <p className="text-xs text-[#4B5E50]">
              Append-only trail (`UPDATE`/`DELETE` blocked at database trigger level). Click any row to inspect before/after diffs.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search actor, table, IP..."
                className="pl-8 pr-3 py-1.5 rounded-xl border border-[#CBD8CB] text-xs min-h-[36px] w-48"
              />
            </div>

            <select
              aria-label="Filter audit logs by action"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[36px]"
            >
              <option value="all">All Actions</option>
              {uniqueActions.map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void fetchAuditLogs()}
              disabled={loading}
              className="px-3 py-1.5 rounded-xl border border-[#CBD8CB] hover:bg-[#f5f9f6] text-xs font-semibold text-[#0f4c29] inline-flex items-center gap-1.5 min-h-[36px]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="mx-5 my-4 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B]">
            {error}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F7FAF7] text-[#14532D] border-b border-[#EEF4EE]">
              <tr>
                <th className="px-4 py-3 font-semibold w-8"></th>
                <th className="px-4 py-3 font-semibold">Timestamp</th>
                <th className="px-4 py-3 font-semibold">Actor</th>
                <th className="px-4 py-3 font-semibold">Action</th>
                <th className="px-4 py-3 font-semibold">Target</th>
                <th className="px-4 py-3 font-semibold">IP / Assurance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF4EE]">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-[#64748B]">
                    {loading
                      ? "Loading immutable audit entries..."
                      : "No security audit entries match the current filter."}
                  </td>
                </tr>
              ) : (
                filteredLogs.map((entry) => {
                  const isExpanded = expandedId === entry.id;
                  const actor = entry.admin_email || entry.actor_email || entry.admin_id;
                  const isAlertAction =
                    entry.action.includes("suspend") ||
                    entry.action.includes("downgrade") ||
                    entry.action.includes("lock");
                  return (
                    <tr
                      key={entry.id}
                      className="hover:bg-[#F9FCF9] transition-colors cursor-pointer align-top"
                      onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                    >
                      <td className="px-4 py-3 text-[#64748B]">
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4" />
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-[#334155] whitespace-nowrap">
                        {new Date(entry.created_at).toLocaleString()}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#0F1F14]">{actor}</p>
                        <p className="text-[11px] font-mono text-[#64748B] truncate max-w-[160px]">
                          {entry.admin_id}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-md font-mono font-semibold text-[11px] ${
                            isAlertAction
                              ? "bg-[#FEF2F2] text-[#991B1B]"
                              : "bg-[#DCFCE7] text-[#166534]"
                          }`}
                        >
                          {entry.action}
                        </span>
                        {isExpanded && entry.payload_diff && (
                          <div
                            className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-2.5 max-w-2xl"
                            onClick={(ev) => ev.stopPropagation()}
                          >
                            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-2.5">
                              <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] mb-1">
                                Before Snapshot
                              </p>
                              <pre className="text-[11px] font-mono text-[#334155] overflow-x-auto whitespace-pre-wrap break-all">
                                {JSON.stringify(entry.payload_diff.before ?? null, null, 2)}
                              </pre>
                            </div>
                            <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-2.5">
                              <p className="text-[10px] font-bold uppercase tracking-wider text-[#166534] mb-1">
                                After Snapshot
                              </p>
                              <pre className="text-[11px] font-mono text-[#0F1F14] overflow-x-auto whitespace-pre-wrap break-all">
                                {JSON.stringify(entry.payload_diff.after ?? null, null, 2)}
                              </pre>
                            </div>
                            {entry.payload_diff.reason && (
                              <div className="md:col-span-2 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] px-2.5 py-1.5 text-[11px] text-[#92400E]">
                                <strong>Reason:</strong> {entry.payload_diff.reason}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#334155]">
                        <span>{entry.target_table}</span>
                        <span className="block text-[11px] text-[#64748B] truncate max-w-[150px]">
                          {entry.target_id}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-[#4B5E50] whitespace-nowrap">
                        <div>{entry.ip_address || "127.0.0.1"}</div>
                        <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-[#EEF4EE] text-[10px] font-bold text-[#0f4c29]">
                          {(entry.auth_assurance || "aal2").toUpperCase()}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

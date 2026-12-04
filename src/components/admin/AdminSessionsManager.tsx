import { Ban, Clock, KeyRound, Search, ShieldAlert, UserCheck } from "lucide-react";
import { useMemo, useState } from "react";
import { revokeUserSessionInFirebase } from "../../services/sessionService";
import type {
  AuthActivityLogRecord,
  AuthUser,
  UserRole,
  UserSessionRecord,
} from "../../types/marutham";

interface AdminSessionsManagerProps {
  sessions: UserSessionRecord[];
  authLogs: AuthActivityLogRecord[];
  actor: AuthUser;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}

function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return "—";
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m ${seconds % 60}s`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

function formatIso(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

export function AdminSessionsManager({
  sessions,
  authLogs,
  actor,
  onNotice,
  onError,
}: AdminSessionsManagerProps) {
  const [subView, setSubView] = useState<"sessions" | "logs">("sessions");
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | UserRole>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | UserSessionRecord["sessionStatus"]>("all");
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const isSuperAdmin = actor.role === "super_admin";

  const stats = useMemo(() => {
    const activeCount = sessions.filter((s) => s.sessionStatus === "active").length;
    const confirmedCount = sessions.filter((s) => s.sessionStatus === "confirmed_logout").length;
    const expiredOrRevoked = sessions.filter(
      (s) => s.sessionStatus === "expired" || s.sessionStatus === "revoked"
    ).length;
    return {
      activeCount,
      confirmedCount,
      expiredOrRevoked,
      totalEvents: authLogs.length,
    };
  }, [sessions, authLogs]);

  const filteredSessions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sessions.filter((s) => {
      const roleOk = roleFilter === "all" || s.userRole === roleFilter;
      const statusOk = statusFilter === "all" || s.sessionStatus === statusFilter;
      const qOk =
        !q ||
        s.userName.toLowerCase().includes(q) ||
        s.userEmail.toLowerCase().includes(q) ||
        s.sessionReference.toLowerCase().includes(q) ||
        s.district.toLowerCase().includes(q) ||
        s.state.toLowerCase().includes(q);
      return roleOk && statusOk && qOk;
    });
  }, [sessions, search, roleFilter, statusFilter]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return authLogs.filter((log) => {
      const roleOk = roleFilter === "all" || log.userRole === roleFilter;
      const qOk =
        !q ||
        log.userName.toLowerCase().includes(q) ||
        log.userEmail.toLowerCase().includes(q) ||
        log.eventType.toLowerCase().includes(q) ||
        log.safeMetadata.toLowerCase().includes(q);
      return roleOk && qOk;
    });
  }, [authLogs, search, roleFilter]);

  const handleRevoke = async (session: UserSessionRecord) => {
    if (!isSuperAdmin) return;
    setRevokingId(session.id);
    try {
      await revokeUserSessionInFirebase(session, actor);
      onNotice(`Revoked session ${session.sessionReference} for ${session.userEmail}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to revoke session.");
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#64748B]">
            <span>Active Sessions</span>
            <UserCheck className="w-4 h-4 text-[#16A34A]" />
          </div>
          <p className="text-3xl font-display font-bold text-[#0f4c29] mt-2 font-mono tabular-nums">
            {stats.activeCount}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1">Currently open verified sessions</p>
        </div>

        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#64748B]">
            <span>Confirmed Logouts</span>
            <Clock className="w-4 h-4 text-[#0f4c29]" />
          </div>
          <p className="text-3xl font-display font-bold text-[#0f172a] mt-2 font-mono tabular-nums">
            {stats.confirmedCount}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1">Explicitly signed out via portal</p>
        </div>

        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#64748B]">
            <span>Expired / Revoked</span>
            <ShieldAlert className="w-4 h-4 text-[#f59e0b]" />
          </div>
          <p className="text-3xl font-display font-bold text-[#f59e0b] mt-2 font-mono tabular-nums">
            {stats.expiredOrRevoked}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1">Stale (&gt;12h) or admin-revoked</p>
        </div>

        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#64748B]">
            <span>Auth Audit Events</span>
            <KeyRound className="w-4 h-4 text-[#0f4c29]" />
          </div>
          <p className="text-3xl font-display font-bold text-[#0f172a] mt-2 font-mono tabular-nums">
            {stats.totalEvents}
          </p>
          <p className="text-[11px] text-[#64748B] mt-1">Append-only security event trail</p>
        </div>
      </div>

      {/* Scope Banner */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSubView("sessions")}
            className={`px-4 py-2 rounded-xl text-xs font-semibold min-h-[38px] ${
              subView === "sessions"
                ? "bg-[#0f4c29] text-white"
                : "bg-[#f5f9f6] text-[#334155] hover:bg-[#EAF5EC]"
            }`}
          >
            User Sessions ({filteredSessions.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView("logs")}
            className={`px-4 py-2 rounded-xl text-xs font-semibold min-h-[38px] ${
              subView === "logs"
                ? "bg-[#0f4c29] text-white"
                : "bg-[#f5f9f6] text-[#334155] hover:bg-[#EAF5EC]"
            }`}
          >
            Auth Security Logs ({filteredLogs.length})
          </button>
        </div>

        <p className="text-[11px] text-[#64748B]">
          {isSuperAdmin
            ? "Super Admin view: showing farmer and administrator session telemetry (no tokens stored)."
            : "Admin view: scoped to registered farmer sessions & auth events."}
        </p>
      </div>

      {/* Filters */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by user name, email, district, session ref, or event..."
            className="w-full pl-10 pr-4 py-2 rounded-xl border border-[#CBD8CB] text-xs min-h-[40px]"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Filter by role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as "all" | UserRole)}
            className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[40px]"
          >
            <option value="all">All Roles</option>
            <option value="farmer">Farmers</option>
            {isSuperAdmin && <option value="admin">Admins</option>}
            {isSuperAdmin && <option value="super_admin">Super Admins</option>}
          </select>

          {subView === "sessions" && (
            <select
              aria-label="Filter by session status"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as "all" | UserSessionRecord["sessionStatus"])
              }
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[40px]"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="confirmed_logout">Confirmed Logout</option>
              <option value="expired">Expired (&gt;12h)</option>
              <option value="revoked">Revoked</option>
            </select>
          )}
        </div>
      </div>

      {/* Table */}
      {subView === "sessions" ? (
        <div className="rounded-2xl border border-[#DCE8DC] bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#f5f9f6] text-[#0f4c29]">
                <tr>
                  <th className="px-4 py-3 font-semibold">User &amp; Role</th>
                  <th className="px-4 py-3 font-semibold">Session Ref &amp; Portal</th>
                  <th className="px-4 py-3 font-semibold">Login At</th>
                  <th className="px-4 py-3 font-semibold">Logout At / Activity</th>
                  <th className="px-4 py-3 font-semibold">Duration</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  {isSuperAdmin && <th className="px-4 py-3 font-semibold text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF4EE]">
                {filteredSessions.length === 0 ? (
                  <tr>
                    <td colSpan={isSuperAdmin ? 7 : 6} className="px-4 py-8 text-center text-[#64748B]">
                      No sessions match the current filters.
                    </td>
                  </tr>
                ) : (
                  filteredSessions.slice(0, 100).map((s) => (
                    <tr key={s.id} className="hover:bg-[#FAFDFA]">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#0f172a]">{s.userName}</p>
                        <p className="text-[#64748B]">
                          {s.userEmail} · <span className="capitalize">{s.userRole.replace("_", " ")}</span>
                        </p>
                        {(s.district || s.state) && (
                          <p className="text-[11px] text-[#64748B]">
                            {[s.district, s.state].filter(Boolean).join(", ")}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono font-semibold text-[#0f4c29]">{s.sessionReference}</p>
                        <p className="text-[11px] text-[#64748B] capitalize">
                          {s.portal} portal · {s.deviceSummary || "Web"}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-[#334155]">
                        {formatIso(s.loginAt)}
                      </td>
                      <td className="px-4 py-3 text-[#334155]">
                        {s.logoutAt ? (
                          <span className="font-mono tabular-nums">{formatIso(s.logoutAt)}</span>
                        ) : s.sessionStatus === "active" ? (
                          <span className="text-[#166534] font-medium">
                            Active · Last ping {formatIso(s.lastActivityAt)}
                          </span>
                        ) : (
                          <span className="text-[#92400E]">
                            Unclosed · Last ping {formatIso(s.lastActivityAt)}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-[#0f172a]">
                        {formatDuration(s.sessionDurationSeconds)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                            s.sessionStatus === "active"
                              ? "bg-[#DCFCE7] text-[#166534]"
                              : s.sessionStatus === "confirmed_logout"
                              ? "bg-[#F1F5F9] text-[#334155]"
                              : s.sessionStatus === "revoked"
                              ? "bg-[#FEE2E2] text-[#991B1B]"
                              : "bg-[#FEF3C7] text-[#92400E]"
                          }`}
                        >
                          {s.sessionStatus.replace("_", " ")}
                        </span>
                      </td>
                      {isSuperAdmin && (
                        <td className="px-4 py-3 text-right">
                          {s.sessionStatus === "active" && s.userId !== actor.id ? (
                            <button
                              type="button"
                              disabled={revokingId === s.id}
                              onClick={() => void handleRevoke(s)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#FECACA] text-[11px] font-semibold text-[#991B1B] hover:bg-[#FEF2F2] disabled:opacity-50"
                            >
                              <Ban className="w-3 h-3" />
                              <span>{revokingId === s.id ? "Revoking..." : "Revoke"}</span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-[#94A3B8]">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-[#DCE8DC] bg-white overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#f5f9f6] text-[#0f4c29]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Timestamp</th>
                  <th className="px-4 py-3 font-semibold">Event</th>
                  <th className="px-4 py-3 font-semibold">User &amp; Role</th>
                  <th className="px-4 py-3 font-semibold">Source</th>
                  <th className="px-4 py-3 font-semibold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF4EE]">
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-[#64748B]">
                      No authentication events match the current filters.
                    </td>
                  </tr>
                ) : (
                  filteredLogs.slice(0, 120).map((log) => (
                    <tr key={log.id} className="hover:bg-[#FAFDFA]">
                      <td className="px-4 py-3 font-mono tabular-nums text-[#334155] whitespace-nowrap">
                        {formatIso(log.eventTimestamp)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                            log.eventType === "login_failed" ||
                            log.eventType === "session_revoked" ||
                            log.eventType === "account_disabled"
                              ? "bg-[#FEE2E2] text-[#991B1B]"
                              : log.eventType === "login_success" ||
                                log.eventType === "registration_created"
                              ? "bg-[#DCFCE7] text-[#166534]"
                              : "bg-[#F1F5F9] text-[#334155]"
                          }`}
                        >
                          {log.eventType}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#0f172a]">{log.userName}</p>
                        <p className="text-[#64748B]">
                          {log.userEmail} · <span className="capitalize">{log.userRole.replace("_", " ")}</span>
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-[#475569]">
                        {log.eventSource}
                      </td>
                      <td className="px-4 py-3 text-[#334155]">
                        {log.safeMetadata || [log.district, log.state].filter(Boolean).join(", ") || "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

import { Activity, RefreshCw, Search, Server } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { TelemetrySyncTransport } from "../../services/adminRealtimeService";
import { apiFetch } from "../../services/apiClient";
import type { ConnectionStatusResult } from "../../services/firebase";
import type { AdminActivityLog } from "../../types/marutham";

interface SystemLogsManagerProps {
  logs: AdminActivityLog[];
  connectionStatus: ConnectionStatusResult;
  telemetryTransport: TelemetrySyncTransport;
  onRefreshConnection: () => Promise<void>;
}

interface SystemApiHealth {
  geminiConfigured: boolean;
  supabaseConfigured: boolean;
}

export function SystemLogsManager({
  logs,
  connectionStatus,
  telemetryTransport,
  onRefreshConnection,
}: SystemLogsManagerProps) {
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [apiHealth, setApiHealth] = useState<SystemApiHealth | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);

  const checkHealth = async () => {
    setCheckingHealth(true);
    try {
      await onRefreshConnection();
      const data = await apiFetch<SystemApiHealth>("/api/system/status");
      setApiHealth(data);
    } catch {
      // ignore offline check failure
    } finally {
      setCheckingHealth(false);
    }
  };

  useEffect(() => {
    void checkHealth();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((log) => {
      const actionLower = log.action.toLowerCase();
      const catOk =
        categoryFilter === "all" ||
        (categoryFilter === "auth" &&
          (actionLower.includes("login") || actionLower.includes("signup") || actionLower.includes("logout") || actionLower.includes("session"))) ||
        (categoryFilter === "mandi" && actionLower.includes("mandi")) ||
        (categoryFilter === "diagnostics" && actionLower.includes("diagnosis")) ||
        (categoryFilter === "iot" &&
          (actionLower.includes("valve") || actionLower.includes("telemetry") || actionLower.includes("zone"))) ||
        (categoryFilter === "datasets" &&
          (actionLower.includes("dataset") || actionLower.includes("scheme") || actionLower.includes("crop"))) ||
        (categoryFilter === "users" && (actionLower.includes("user") || actionLower.includes("farmer")));

      const searchOk =
        !q ||
        log.actorEmail.toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q) ||
        log.details.toLowerCase().includes(q) ||
        log.entityId.toLowerCase().includes(q);
      return catOk && searchOk;
    });
  }, [logs, search, categoryFilter]);

  return (
    <div className="space-y-6">
      {/* Live API & Firebase Health Grid */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-[#ffffff] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Server className="w-5 h-5 text-[#0f4c29]" />
            <h2 className="font-display text-base font-bold text-[#0f172a]">
              Firebase &amp; Backend API Health
            </h2>
          </div>
          <button
            type="button"
            disabled={checkingHealth}
            onClick={() => void checkHealth()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#0f4c29] hover:bg-[#f5f9f6] disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingHealth ? "animate-spin" : ""}`} />
            <span>{checkingHealth ? "Checking..." : "Run Health Probe"}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="rounded-xl border border-[#EEF4EE] bg-[#f5f9f6] p-3.5">
            <p className="text-[#64748B] font-medium">Cloud Firestore</p>
            <p className="font-semibold text-[#0f172a] mt-1">
              {connectionStatus.connected ? "Connected (Real-Time)" : "Disconnected"}
            </p>
            <p className="font-mono text-[11px] text-[#475569] mt-0.5 truncate">
              {connectionStatus.projectId}
            </p>
          </div>

          <div className="rounded-xl border border-[#EEF4EE] bg-[#f5f9f6] p-3.5">
            <p className="text-[#64748B] font-medium">Telemetry Transport</p>
            <p className="font-semibold text-[#0f172a] mt-1">
              {telemetryTransport === "rtdb_and_firestore" ? "RTDB + Firestore" : "Firestore Live Mirror"}
            </p>
            <p className="font-mono text-[11px] text-[#475569] mt-0.5">Zone A, B, C active</p>
          </div>

          <div className="rounded-xl border border-[#EEF4EE] bg-[#f5f9f6] p-3.5">
            <p className="text-[#64748B] font-medium">Gemini AI Diagnostics API</p>
            <p className="font-semibold text-[#0f172a] mt-1">
              {apiHealth === null
                ? "Checking..."
                : apiHealth.geminiConfigured
                ? "Configured (gemini-4-hydrogen)"
                : "API Key Missing"}
            </p>
            <p className="text-[11px] text-[#475569] mt-0.5">Server-side proxy /api/ai/*</p>
          </div>

          <div className="rounded-xl border border-[#EEF4EE] bg-[#f5f9f6] p-3.5">
            <p className="text-[#64748B] font-medium">Firebase Storage Bucket</p>
            <p className="font-semibold text-[#0f172a] mt-1">Active</p>
            <p className="font-mono text-[11px] text-[#475569] mt-0.5 truncate">
              {connectionStatus.storageBucket}
            </p>
          </div>
        </div>
      </div>

      {/* Audit Log Stream */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-[#ffffff] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EEF4EE] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Activity className="w-5 h-5 text-[#0f4c29]" />
            <h2 className="font-display text-base font-bold text-[#0f172a]">
              Live System Audit Log (<span className="font-mono tabular-nums">{filteredLogs.length}</span>)
            </h2>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <select
              aria-label="Filter system logs by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[38px]"
            >
              <option value="all">All Events</option>
              <option value="auth">Farmer &amp; Admin Logins</option>
              <option value="mandi">Mandi Prices</option>
              <option value="diagnostics">Crop Diagnostics AI</option>
              <option value="iot">Field Telemetry &amp; Valves</option>
              <option value="datasets">Datasets, Schemes &amp; Crops</option>
              <option value="users">User &amp; Role Changes</option>
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search actor, action, details..."
                className="pl-8 pr-3 py-2 rounded-xl border border-[#CBD8CB] text-xs min-h-[38px] w-full sm:w-56"
              />
            </div>
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#64748B]">
            No audit events match the active filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#f5f9f6] text-[#0f4c29]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Timestamp</th>
                  <th className="px-4 py-3 font-semibold">Action</th>
                  <th className="px-4 py-3 font-semibold">Actor</th>
                  <th className="px-4 py-3 font-semibold">Entity</th>
                  <th className="px-4 py-3 font-semibold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF4EE]">
                {filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#f5f9f6]/60">
                    <td className="px-4 py-2.5 font-mono tabular-nums text-[#64748B] whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 font-mono font-semibold text-[#0f4c29] whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="px-4 py-2.5 text-[#0f172a] whitespace-nowrap">
                      {log.actorEmail}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[#475569] whitespace-nowrap">
                      {log.entityType}
                    </td>
                    <td className="px-4 py-2.5 text-[#334155]">{log.details}</td>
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

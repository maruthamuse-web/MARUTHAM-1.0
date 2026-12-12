import { CheckCircle2, MapPin, RefreshCw, ShieldCheck, XCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import { apiFetch } from "../../services/apiClient";
import { notifyFarmersOnAdminContentChange } from "../../services/notificationService";

interface IntegrationProviderStatus {
  id: string;
  name: string;
  category: string;
  status: string;
  configured: boolean;
  envVars: string[];
  details: string;
  checkedAt: string;
}

interface OutbreakAdminRecord {
  id: string;
  cropName: string;
  pestOrDisease: string;
  severity: "low" | "moderate" | "high" | "critical";
  gridLat: number;
  gridLon: number;
  state: string;
  district: string;
  advisoryNote: string;
  moderationStatus: "active" | "verified" | "dismissed";
  reportedAt: string;
}

export function AdminIntegrationsPanel({ showOutbreaksOnly = false }: { showOutbreaksOnly?: boolean }) {
  const { user } = useAuth();
  const [providers, setProviders] = useState<IntegrationProviderStatus[]>([]);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [outbreaks, setOutbreaks] = useState<OutbreakAdminRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [advisoryDrafts, setAdvisoryDrafts] = useState<Record<string, string>>({});
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [intRes, outRes] = await Promise.all([
        showOutbreaksOnly
          ? Promise.resolve({ providers: [], checkedAt: null })
          : apiFetch<{ providers: IntegrationProviderStatus[]; checkedAt: string }>(
              "/api/console/integrations/status"
            ),
        apiFetch<{ outbreaks: OutbreakAdminRecord[] }>("/api/console/outbreaks"),
      ]);
      if (!showOutbreaksOnly) {
        setProviders(intRes.providers || []);
        setCheckedAt(intRes.checkedAt || null);
      }
      setOutbreaks(outRes.outbreaks || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load integration telemetry.");
    } finally {
      setLoading(false);
    }
  }, [showOutbreaksOnly]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleModerateOutbreak = async (
    id: string,
    moderationStatus: "active" | "verified" | "dismissed"
  ) => {
    setUpdatingId(id);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ outbreak: OutbreakAdminRecord }>(
        `/api/console/outbreaks/${encodeURIComponent(id)}`,
        {
          method: "PUT",
          body: JSON.stringify({
            moderationStatus,
            advisoryNote: advisoryDrafts[id] || undefined,
          }),
        }
      );
      setOutbreaks((prev) => prev.map((o) => (o.id === id ? res.outbreak : o)));
      setNotice(`Outbreak cluster ${id} marked as ${moderationStatus}.`);
      if (moderationStatus === "verified") {
        const lowerName = res.outbreak.pestOrDisease.toLowerCase();
        const isDisease = /blight|wilt|rot|rust|virus|mosaic|mildew|fung|spot|smut/.test(
          lowerName
        );
        void notifyFarmersOnAdminContentChange(
          {
            category: isDisease ? "crop_disease_alerts" : "pest_weed_alerts",
            priority:
              res.outbreak.severity === "critical" || res.outbreak.severity === "high"
                ? "critical"
                : "high",
            title: `Verified Outbreak Alert: ${res.outbreak.pestOrDisease} on ${res.outbreak.cropName}`,
            message: `${
              advisoryDrafts[id] || res.outbreak.advisoryNote || "Inspect nearby fields immediately and inspect symptoms with AI Crop Doctor."
            } (${res.outbreak.district}, ${res.outbreak.state})`,
            targetState: res.outbreak.state || "All",
            targetDistrict: res.outbreak.district || "All",
            targetCrop: res.outbreak.cropName || "All",
            actionPath: "/crop-doctor",
            relatedContentType: "outbreak_alert",
            relatedContentId: id,
          },
          user
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update outbreak status.");
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-xs sm:text-sm text-[#991B1B]">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 text-xs sm:text-sm text-[#166534]">
          {notice}
        </div>
      )}

      {!showOutbreaksOnly && (
        <section className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF4EE] pb-3.5">
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold text-[#0F1F14]">
                External API &amp; Cloud Integration Health Matrix
              </h2>
              <p className="text-xs text-[#4B5E50]">
                Live server-side probe across Gemini, Supabase PostGIS, Open-Meteo, Sentinel-2, ONDC, e-NAM, Bhashini, and Firebase.
                {checkedAt ? ` Last checked: ${new Date(checkedAt).toLocaleTimeString()}` : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadAll()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#CBD8CB] bg-white hover:bg-[#F4F9F4] text-xs font-semibold text-[#14532D] min-h-[38px]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Re-Probe Integrations</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {providers.map((p) => {
              const isConnected = p.status === "Connected";
              const isDegraded = p.status === "Degraded";
              return (
                <div
                  key={p.id}
                  className="rounded-xl border border-[#E2ECE2] bg-[#FAFDFA] p-4 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-medium text-[#5E7263]">{p.category}</p>
                      <h3 className="font-display text-sm font-bold text-[#0F1F14]">{p.name}</h3>
                    </div>
                    <span
                      className={`text-xs font-semibold ${
                        isConnected
                          ? "text-[#16A34A]"
                          : isDegraded
                          ? "text-[#B45309]"
                          : "text-[#475569]"
                      }`}
                    >
                      {p.status}
                    </span>
                  </div>
                  <p className="text-xs text-[#334438] leading-relaxed">{p.details}</p>
                  {p.envVars.length > 0 && (
                    <p className="text-[11px] font-mono text-[#64748B]">
                      Env: {p.envVars.join(", ")}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Outbreak Radar Moderation Queue */}
      <section className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF4EE] pb-3.5">
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-[#0F1F14]">
              10 km Pest Outbreak Radar Moderation ({outbreaks.length})
            </h2>
            <p className="text-xs text-[#4B5E50]">
              Review anonymized ~1.5 km grid-snapped farmer outbreak reports. Farmers never see reporter identities.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#CBD8CB] text-xs font-semibold text-[#14532D]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh Queue</span>
          </button>
        </div>

        {outbreaks.length === 0 ? (
          <p className="text-sm text-[#4B5E50]">
            No outbreak reports recorded yet. Opt-in field scans and community outbreak alerts appear here.
          </p>
        ) : (
          <div className="divide-y divide-[#EEF4EE]">
            {outbreaks.map((ob) => (
              <div
                key={ob.id}
                className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-display text-sm font-bold text-[#0F1F14]">
                      {ob.cropName} — {ob.pestOrDisease}
                    </span>
                    <span className="text-[#5E7263]">·</span>
                    <span className="font-semibold uppercase text-[#B45309]">{ob.severity}</span>
                    <span className="text-[#5E7263]">·</span>
                    <span
                      className={`font-semibold ${
                        ob.moderationStatus === "verified"
                          ? "text-[#16A34A]"
                          : ob.moderationStatus === "dismissed"
                          ? "text-[#991B1B]"
                          : "text-[#0F1F14]"
                      }`}
                    >
                      {ob.moderationStatus.toUpperCase()}
                    </span>
                  </div>
                  <p className="text-xs text-[#4B5E50] flex flex-wrap items-center gap-2 font-mono tabular-nums">
                    <MapPin className="w-3.5 h-3.5 text-[#16A34A]" />
                    <span>
                      {ob.district}, {ob.state} ({ob.gridLat.toFixed(3)}, {ob.gridLon.toFixed(3)})
                    </span>
                    <span>·</span>
                    <span>{new Date(ob.reportedAt).toLocaleString()}</span>
                  </p>
                  {ob.advisoryNote && (
                    <p className="text-xs text-[#334438]">Advisory: {ob.advisoryNote}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <input
                    type="text"
                    value={advisoryDrafts[ob.id] ?? ob.advisoryNote ?? ""}
                    onChange={(e) =>
                      setAdvisoryDrafts((prev) => ({ ...prev, [ob.id]: e.target.value }))
                    }
                    placeholder="Optional agronomy advisory note..."
                    className="px-3 py-1.5 rounded-lg border border-[#CBD8CB] text-xs min-w-[210px]"
                  />
                  <button
                    type="button"
                    disabled={updatingId === ob.id}
                    onClick={() => void handleModerateOutbreak(ob.id, "verified")}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#14532D] text-white text-xs font-semibold min-h-[34px]"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Verify</span>
                  </button>
                  <button
                    type="button"
                    disabled={updatingId === ob.id}
                    onClick={() => void handleModerateOutbreak(ob.id, "active")}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#CBD8CB] text-xs font-semibold text-[#14532D] min-h-[34px]"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Active</span>
                  </button>
                  <button
                    type="button"
                    disabled={updatingId === ob.id}
                    onClick={() => void handleModerateOutbreak(ob.id, "dismissed")}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#FECACA] text-xs font-semibold text-[#991B1B] min-h-[34px]"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Dismiss</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

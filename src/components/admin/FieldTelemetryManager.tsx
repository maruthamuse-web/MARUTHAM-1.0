import { Activity, Droplets, Gauge, Power, RefreshCw, Thermometer } from "lucide-react";
import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  seedInitialFieldTelemetryZones,
  syncTelemetrySampleInFirebase,
  toggleZoneAutomationModeInFirebase,
  toggleZoneValveInFirebase,
  type TelemetrySyncTransport,
} from "../../services/adminRealtimeService";
import type { AuthUser, FieldTelemetryZone } from "../../types/marutham";

interface FieldTelemetryManagerProps {
  zones: FieldTelemetryZone[];
  transport: TelemetrySyncTransport;
  actor: AuthUser;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function FieldTelemetryManager({
  zones,
  transport,
  actor,
  onNotice,
  onError,
}: FieldTelemetryManagerProps) {
  const [busyZoneId, setBusyZoneId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [sampling, setSampling] = useState(false);

  const moistureTimelineData = useMemo(() => {
    if (zones.length === 0) return [];
    const maxPoints = Math.max(...zones.map((z) => z.history.length), 0);
    const rows: Array<Record<string, string | number>> = [];
    for (let i = 0; i < maxPoints; i += 1) {
      const pointLabel = zones[0]?.history[i]?.timeLabel || `T+${i + 1}`;
      const row: Record<string, string | number> = { time: pointLabel };
      zones.forEach((z) => {
        const histPoint = z.history[i];
        row[z.zoneName] = histPoint ? histPoint.soilMoisturePct : z.soilMoisturePct;
      });
      rows.push(row);
    }
    return rows;
  }, [zones]);

  const npkComparisonData = useMemo(
    () =>
      zones.map((z) => ({
        zone: z.zoneName,
        Nitrogen: z.nitrogenMgKg,
        Phosphorus: z.phosphorusMgKg,
        Potassium: z.potassiumMgKg,
      })),
    [zones]
  );

  const handleInitZones = async () => {
    setSeeding(true);
    try {
      const count = await seedInitialFieldTelemetryZones(actor.email);
      if (count > 0) {
        onNotice(`Initialized ${count} live IoT irrigation zones (Zone A, Zone B, Zone C).`);
      } else {
        onNotice("Field telemetry zones are already initialized.");
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to initialize telemetry zones.");
    } finally {
      setSeeding(false);
    }
  };

  const handleToggleValve = async (zone: FieldTelemetryZone) => {
    setBusyZoneId(zone.id);
    try {
      const opened = await toggleZoneValveInFirebase(zone, actor);
      onNotice(`${zone.zoneName} drip irrigation valve ${opened ? "OPENED" : "CLOSED"} across synced clients.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to toggle irrigation valve.");
    } finally {
      setBusyZoneId(null);
    }
  };

  const handleToggleMode = async (zone: FieldTelemetryZone) => {
    setBusyZoneId(zone.id);
    try {
      const next = await toggleZoneAutomationModeInFirebase(zone, actor);
      onNotice(`${zone.zoneName} switched to ${next.toUpperCase()} threshold control.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to update zone mode.");
    } finally {
      setBusyZoneId(null);
    }
  };

  const handleRecordPulse = async () => {
    if (zones.length === 0) return;
    setSampling(true);
    try {
      await Promise.all(zones.map((z) => syncTelemetrySampleInFirebase(z, actor.email)));
      onNotice("Captured fresh soil moisture & drip telemetry pulse into Firebase.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to sample live telemetry.");
    } finally {
      setSampling(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#EEF4EE] pb-4">
        <div>
          <h2 className="font-display text-lg font-bold text-[#0F1F14]">
            IoT Field Telemetry &amp; Automated Drip Irrigation
          </h2>
          <p className="text-xs sm:text-sm text-[#4B5E50]">
            Monitor root-zone soil moisture, NPK fertility, and remotely control automated irrigation valves across farm zones.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] text-xs font-semibold text-[#0f4c29]">
            <Activity className="w-3.5 h-3.5 text-[#16A34A]" />
            <span>Sync Transport: {transport}</span>
          </span>

          {zones.length === 0 ? (
            <button
              type="button"
              disabled={seeding}
              onClick={() => void handleInitZones()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] disabled:opacity-50 text-white text-xs font-semibold min-h-[40px]"
            >
              <Droplets className="w-4 h-4" />
              <span>{seeding ? "Connecting Zones..." : "Initialize Zone A / B / C Sensors"}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={sampling}
              onClick={() => void handleRecordPulse()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#CBD8CB] hover:bg-[#f5f9f6] text-[#0f4c29] text-xs font-semibold min-h-[40px]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${sampling ? "animate-spin" : ""}`} />
              <span>{sampling ? "Syncing..." : "Sample Live Sensor Pulse"}</span>
            </button>
          )}
        </div>
      </div>

      {zones.length === 0 ? (
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#EAF5EC] text-[#0f4c29] flex items-center justify-center mx-auto">
            <Gauge className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="font-display text-base font-bold text-[#0F1F14]">No IoT Zones Provisioned</h3>
            <p className="text-xs text-[#4B5E50]">
              Initialize the default telemetry sensors for Zone A (Paddy Delta), Zone B (Kongu Drip Tomato), and Zone C (Mysuru Millet).
            </p>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={() => void handleInitZones()}
            className="px-5 py-2.5 rounded-xl bg-[#0f4c29] disabled:opacity-50 text-white text-xs font-semibold min-h-[42px]"
          >
            {seeding ? "Initializing..." : "Provision Zone A, B & C"}
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {zones.map((zone) => {
              const isBusy = busyZoneId === zone.id;
              const lowMoisture = zone.soilMoisturePct < zone.moistureThresholdPct;

              return (
                <div
                  key={zone.id}
                  className={`rounded-2xl border p-5 space-y-4 shadow-sm flex flex-col justify-between ${
                    lowMoisture ? "border-[#F59E0B] bg-[#FFFBEB]/40" : "border-[#DCE8DC] bg-white"
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-mono text-[#5E7263]">{zone.locationLabel}</span>
                        <h3 className="font-display text-base font-bold text-[#0F1F14]">{zone.zoneName} · {zone.cropName}</h3>
                      </div>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleMode(zone)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold uppercase tracking-wide ${
                          zone.automationMode === "auto"
                            ? "border-[#BBF7D0] bg-[#F0FDF4] text-[#0f4c29]"
                            : "border-[#CBD8CB] bg-[#f5f9f6] text-[#475569]"
                        }`}
                        title="Toggle Auto / Manual threshold control"
                      >
                        {zone.automationMode}
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-3 pt-2">
                      <div className="rounded-xl border border-[#DCE8DC] bg-[#F7FAF7] p-3 text-center">
                        <p className="text-[10px] font-semibold uppercase text-[#5E7263]">Soil Moisture</p>
                        <p className="text-xl font-bold text-[#0F1F14]">{zone.soilMoisturePct}%</p>
                        <p className="text-[10px] text-[#5E7263]">Target &gt; {zone.moistureThresholdPct}%</p>
                      </div>

                      <div className="rounded-xl border border-[#DCE8DC] bg-[#F7FAF7] p-3 text-center">
                        <p className="text-[10px] font-semibold uppercase text-[#5E7263]">Soil Temperature</p>
                        <p className="text-xl font-bold text-[#0F1F14]">{zone.temperatureC}°C</p>
                        <p className="text-[10px] text-[#5E7263]">pH {zone.soilPh}</p>
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#E2ECE2] p-3 text-xs space-y-1">
                      <p className="font-semibold text-[#0F4C29]">NPK Macronutrients (mg/kg):</p>
                      <div className="flex justify-between font-mono text-[#334438]">
                        <span>N: {zone.nitrogenMgKg}</span>
                        <span>P: {zone.phosphorusMgKg}</span>
                        <span>K: {zone.potassiumMgKg}</span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#EEF4EE] flex items-center justify-between gap-3">
                    <div className="flex items-center gap-1.5 text-xs">
                      <span className={`w-2.5 h-2.5 rounded-full ${zone.valveOpen ? "bg-[#16A34A] animate-pulse" : "bg-[#CBD8CB]"}`} />
                      <span className="font-semibold text-[#334438]">
                        Valve: {zone.valveOpen ? `OPEN (${zone.flowRateLpm} Lpm)` : "CLOSED"}
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleValve(zone)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors min-h-[40px] whitespace-nowrap ${
                        zone.valveOpen
                          ? "bg-[#0f4c29] hover:bg-[#14532D] text-white"
                          : "border border-[#0f4c29] text-[#0f4c29] hover:bg-[#f5f9f6]"
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>{isBusy ? "Updating..." : zone.valveOpen ? "Close Valve" : "Open Valve"}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-4">
            <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-[#0F1F14]">Root-Zone Soil Moisture Trend</h3>
                <span className="text-xs text-[#5E7263]">Percentage (%)</span>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={moistureTimelineData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EEF4EE" />
                    <XAxis dataKey="time" stroke="#5E7263" fontSize={11} />
                    <YAxis stroke="#5E7263" fontSize={11} domain={[0, 100]} />
                    <Tooltip />
                    <Legend />
                    <Area type="monotone" dataKey="Zone A" stroke="#0f4c29" fill="#EAF5EC" strokeWidth={2} />
                    <Area type="monotone" dataKey="Zone B" stroke="#D97706" fill="#FEF3C7" strokeWidth={2} />
                    <Area type="monotone" dataKey="Zone C" stroke="#2563EB" fill="#EFF6FF" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-[#0F1F14]">Macronutrient NPK Balance</h3>
                <span className="text-xs text-[#5E7263]">mg/kg</span>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={npkComparisonData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EEF4EE" />
                    <XAxis dataKey="zone" stroke="#5E7263" fontSize={11} />
                    <YAxis stroke="#5E7263" fontSize={11} />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="Nitrogen" fill="#16A34A" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Phosphorus" fill="#D97706" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Potassium" fill="#2563EB" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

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
      {/* Header Control Bar */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-[#ffffff] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-[#0f172a] flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#0f4c29]" />
            <span>Field Telemetry & Automated Drip Irrigation Zones</span>
          </p>
          <p className="text-xs text-[#64748B] mt-0.5">
            Transport:{" "}
            <span className="font-mono text-[#0f4c29] font-medium">
              {transport === "rtdb_and_firestore"
                ? "Firebase Realtime Database (/iot_zones) + Firestore Mirror"
                : "Firestore Telemetry Sync (/field_telemetry · RTDB SDK Ready)"}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {zones.length === 0 ? (
            <button
              type="button"
              disabled={seeding}
              onClick={() => void handleInitZones()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] text-white text-xs font-semibold min-h-[40px]"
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
        <div className="rounded-2xl border border-[#DCE8DC] bg-[#ffffff] p-12 text-center space-y-3">
          <Droplets className="w-9 h-9 text-[#0f4c29] mx-auto opacity-80" />
          <h3 className="font-display text-base font-bold text-[#0f172a]">
            No IoT Zone Telemetry Provisioned Yet
          </h3>
          <p className="text-xs text-[#64748B] max-w-md mx-auto">
            Initialize Zone A (Paddy Basin), Zone B (Drip Tomato), and Zone C (Ragi Ridge) to stream live soil moisture %, NPK readings, and remote valve controls.
          </p>
          <button
            type="button"
            disabled={seeding}
            onClick={() => void handleInitZones()}
            className="px-5 py-2.5 rounded-xl bg-[#0f4c29] text-white text-xs font-semibold min-h-[42px]"
          >
            {seeding ? "Initializing..." : "Provision Zone A, B & C"}
          </button>
        </div>
      ) : (
        <>
          {/* Zone A, B, C Interactive Control Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {zones.map((zone) => {
              const isBusy = busyZoneId === zone.id;
              const lowMoisture = zone.soilMoisturePct < zone.moistureThresholdPct;
              return (
                <div
                  key={zone.id}
                  className="rounded-2xl border border-[#DCE8DC] bg-[#ffffff] p-5 flex flex-col justify-between space-y-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-xs font-semibold text-[#0f4c29] uppercase tracking-wider">
                          {zone.zoneName}
                        </span>
                        <h3 className="font-display text-lg font-bold text-[#0f172a]">
                          {zone.cropName}
                        </h3>
                        <p className="text-xs text-[#64748B]">{zone.locationLabel}</p>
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

                    {/* Primary Readings */}
                    <div className="grid grid-cols-2 gap-3 mt-4 pt-3 border-t border-[#EEF4EE]">
                      <div>
                        <p className="text-[11px] text-[#64748B] flex items-center gap-1">
                          <Droplets className="w-3 h-3 text-[#0f4c29]" />
                          <span>Soil Moisture</span>
                        </p>
                        <p
                          className={`font-mono tabular-nums text-2xl font-bold mt-0.5 ${
                            lowMoisture ? "text-[#f59e0b]" : "text-[#0f4c29]"
                          }`}
                        >
                          {zone.soilMoisturePct}%
                        </p>
                        <p className="text-[11px] text-[#64748B] font-mono tabular-nums">
                          Target ≥ {zone.moistureThresholdPct}%
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-[#64748B] flex items-center gap-1">
                          <Thermometer className="w-3 h-3 text-[#f59e0b]" />
                          <span>Soil Temp & pH</span>
                        </p>
                        <p className="font-mono tabular-nums text-lg font-bold text-[#0f172a] mt-0.5">
                          {zone.temperatureC.toFixed(1)}°C
                        </p>
                        <p className="text-[11px] text-[#64748B] font-mono tabular-nums">
                          pH {zone.soilPh.toFixed(1)} · {zone.flowRateLpm} L/min
                        </p>
                      </div>
                    </div>

                    {/* NPK Strip */}
                    <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-[#EEF4EE] text-center">
                      <div className="py-1.5 rounded-lg bg-[#f5f9f6]">
                        <p className="text-[10px] font-semibold text-[#64748B]">N (mg/kg)</p>
                        <p className="font-mono tabular-nums text-sm font-bold text-[#0f172a]">
                          {zone.nitrogenMgKg}
                        </p>
                      </div>
                      <div className="py-1.5 rounded-lg bg-[#f5f9f6]">
                        <p className="text-[10px] font-semibold text-[#64748B]">P (mg/kg)</p>
                        <p className="font-mono tabular-nums text-sm font-bold text-[#0f172a]">
                          {zone.phosphorusMgKg}
                        </p>
                      </div>
                      <div className="py-1.5 rounded-lg bg-[#f5f9f6]">
                        <p className="text-[10px] font-semibold text-[#64748B]">K (mg/kg)</p>
                        <p className="font-mono tabular-nums text-sm font-bold text-[#0f172a]">
                          {zone.potassiumMgKg}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Remote Valve Control */}
                  <div className="pt-3 border-t border-[#EEF4EE] flex items-center justify-between gap-3">
                    <div className="text-xs">
                      <p className="font-semibold text-[#0f172a] flex items-center gap-1.5">
                        <Gauge className="w-3.5 h-3.5 text-[#0f4c29]" />
                        <span>Drip Valve Status</span>
                      </p>
                      <p
                        className={`font-mono text-[11px] font-semibold ${
                          zone.valveOpen ? "text-[#16A34A]" : "text-[#64748B]"
                        }`}
                      >
                        {zone.valveOpen ? "OPEN · PUMP RUNNING" : "CLOSED · STANDBY"}
                      </p>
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
                      <span>
                        {isBusy ? "Syncing..." : zone.valveOpen ? "Close Valve" : "Open Valve"}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Recharts Live Telemetry Graphs */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <div className="rounded-2xl border border-[#DCE8DC] bg-[#ffffff] p-5">
              <div className="mb-4">
                <h3 className="font-display text-base font-bold text-[#0f172a]">
                  Soil Moisture Trend (%) — Zones A, B & C
                </h3>
                <p className="text-xs text-[#64748B]">
                  Real-time rootzone moisture curve synced from live sensor samples
                </p>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={moistureTimelineData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EEF4EE" />
                    <XAxis dataKey="time" tick={{ fontSize: 11, fill: "#64748B" }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: "#64748B" }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    <Area
                      type="monotone"
                      dataKey="Zone A"
                      stroke="#0f4c29"
                      fill="#0f4c29"
                      fillOpacity={0.14}
                      strokeWidth={2}
                    />
                    <Area
                      type="monotone"
                      dataKey="Zone B"
                      stroke="#16A34A"
                      fill="#16A34A"
                      fillOpacity={0.12}
                      strokeWidth={2}
                    />
                    <Area
                      type="monotone"
                      dataKey="Zone C"
                      stroke="#f59e0b"
                      fill="#f59e0b"
                      fillOpacity={0.15}
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-2xl border border-[#DCE8DC] bg-[#ffffff] p-5">
              <div className="mb-4">
                <h3 className="font-display text-base font-bold text-[#0f172a]">
                  Live NPK Sensor Concentration (mg/kg)
                </h3>
                <p className="text-xs text-[#64748B]">
                  Available soil Nitrogen (N), Phosphorus (P), and Potassium (K) per irrigation block
                </p>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={npkComparisonData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EEF4EE" />
                    <XAxis dataKey="zone" tick={{ fontSize: 11, fill: "#64748B" }} />
                    <YAxis tick={{ fontSize: 11, fill: "#64748B" }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    <Bar dataKey="Nitrogen" fill="#0f4c29" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Phosphorus" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Potassium" fill="#16A34A" radius={[4, 4, 0, 0]} />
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

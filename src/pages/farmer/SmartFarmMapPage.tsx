import {
  AlertCircle,
  CheckCircle2,
  Layers,
  MapPin,
  Satellite,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "leaflet-draw";
import "leaflet-draw/dist/leaflet.draw.css";
import { PageHeader } from "../../components/PageHeader";
import { useAuth } from "../../context/AuthContext";
import { useDemoSimulator } from "../../context/DemoSimulatorContext";
import { useLanguage } from "../../context/LanguageContext";
import { findDistrictGeo } from "../../data/indiaLocations";
import { DEMO_SKY_WATCH_FIELD } from "../../data/publicDemoData";
import { apiFetch } from "../../services/apiClient";

interface SavedFarmField {
  id: string;
  fieldName: string;
  cropName: string;
  sowingDate: string;
  soilType: string;
  areaAcres: number;
  centroidLat: number;
  centroidLon: number;
  coordinates: Array<[number, number]>;
  createdAt: string;
  isDemo?: boolean;
}

interface NdviStatusPayload {
  fieldId: string | null;
  configured: boolean;
  provider: string;
  status: string;
  requiredEnvVars: string[];
  resolutionMeters: number;
  cloudCoverPct: number | null;
  acquisitionDate: string | null;
  meanNdvi: number | null;
  stressBands: Array<{ label: string; range: string; color: string }>;
  message: string;
  disclaimer: string;
}

export function SmartFarmMapPage() {
  const { user } = useAuth();
  const { demo, isDemoActive } = useDemoSimulator();
  const { t } = useLanguage();
  const geo = useMemo(() => findDistrictGeo(user?.state, user?.district), [user?.state, user?.district]);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const drawnLayerRef = useRef<L.FeatureGroup | null>(null);
  const savedLayerRef = useRef<L.LayerGroup | null>(null);

  const [fields, setFields] = useState<SavedFarmField[]>([]);
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [ndviStatus, setNdviStatus] = useState<NdviStatusPayload | null>(null);
  const [drawnCoords, setDrawnCoords] = useState<Array<[number, number]>>([]);
  const [fieldName, setFieldName] = useState("");
  const [cropName, setCropName] = useState(user?.mainCrops?.[0] || "Paddy");
  const [sowingDate, setSowingDate] = useState(new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (user?.id) {
      void apiFetch<{ fields: SavedFarmField[] }>("/api/farm-fields")
        .then((res) => {
          setFields(res.fields || []);
          if (res.fields?.[0]) setSelectedFieldId(res.fields[0].id);
        })
        .catch(() => {});
    }
    void apiFetch<NdviStatusPayload>("/api/satellite/ndvi")
      .then(setNdviStatus)
      .catch(() => {});
  }, [user?.id]);

  const displayedFields = useMemo(() => {
    if (isDemoActive && demo.scenario === "ndvi_farm_map") {
      const dLat = geo.lat;
      const dLon = geo.lon;
      const demoField: SavedFarmField = {
        id: "demo-ndvi-plot-1",
        fieldName: "Plot A — Canal Block [DEMO]",
        cropName: "Paddy (Samba)",
        sowingDate: "2026-09-12",
        soilType: "Clay Loam",
        areaAcres: 2.4,
        centroidLat: dLat,
        centroidLon: dLon,
        coordinates: [
          [dLat + 0.0012, dLon - 0.0012],
          [dLat + 0.0012, dLon + 0.0012],
          [dLat - 0.0012, dLon + 0.0012],
          [dLat - 0.0012, dLon - 0.0012],
        ],
        createdAt: new Date().toISOString(),
        isDemo: true,
      };
      return [demoField, ...fields];
    }
    if (!user) {
      return [DEMO_SKY_WATCH_FIELD, ...fields];
    }
    return fields;
  }, [isDemoActive, demo.scenario, geo.lat, geo.lon, fields, user]);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [geo.lat, geo.lon],
      zoom: 15,
    });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);

    const drawnItems = new L.FeatureGroup();
    map.addLayer(drawnItems);
    drawnLayerRef.current = drawnItems;

    const savedGroup = new L.LayerGroup().addTo(map);
    savedLayerRef.current = savedGroup;

    const DrawControlCtor = (L.Control as unknown as { Draw: new (opts: Record<string, unknown>) => L.Control }).Draw;
    if (DrawControlCtor) {
      const drawControl = new DrawControlCtor({
        position: "topright",
        draw: {
          polyline: false,
          circle: false,
          circlemarker: false,
          marker: false,
          rectangle: true,
          polygon: {
            allowIntersection: false,
            shapeOptions: { color: "#15803d", fillOpacity: 0.2 },
          },
        },
        edit: {
          featureGroup: drawnItems,
          remove: true,
        },
      });
      map.addControl(drawControl);
    }

    const DrawEvents = (L as unknown as { Draw: { Event: { CREATED: string; DELETED: string } } }).Draw?.Event;
    if (DrawEvents) {
      map.on(DrawEvents.CREATED, (event: unknown) => {
        const layer = (event as { layer: L.Polygon }).layer;
        drawnItems.clearLayers();
        drawnItems.addLayer(layer);
        const latLngs = layer.getLatLngs();
        const ring = Array.isArray(latLngs[0]) ? (latLngs[0] as L.LatLng[]) : (latLngs as unknown as L.LatLng[]);
        const coords: Array<[number, number]> = ring.map((pt) => [
          Number(pt.lat.toFixed(6)),
          Number(pt.lng.toFixed(6)),
        ]);
        setDrawnCoords(coords);
        setNotice(`Polygon boundary captured (${coords.length} vertices). Enter field name and save.`);
      });
      map.on(DrawEvents.DELETED, () => {
        setDrawnCoords([]);
      });
    }

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      drawnLayerRef.current = null;
      savedLayerRef.current = null;
    };
  }, [geo.lat, geo.lon]);

  useEffect(() => {
    const map = mapRef.current;
    const savedGroup = savedLayerRef.current;
    if (!map || !savedGroup) return;

    savedGroup.clearLayers();
    for (const f of displayedFields) {
      const isSelected = f.id === selectedFieldId || f.isDemo;
      const poly = L.polygon(f.coordinates, {
        color: f.isDemo ? "#d97706" : isSelected ? "#15803d" : "#2563eb",
        weight: isSelected ? 3 : 2,
        fillOpacity: 0.22,
      })
        .bindPopup(
          `<div style="font-size:12px"><strong>${f.fieldName}</strong><br/>Crop: ${f.cropName}<br/>Area: ${f.areaAcres} acres</div>`
        )
        .addTo(savedGroup);

      poly.on("click", () => setSelectedFieldId(f.id));
    }
  }, [displayedFields, selectedFieldId]);

  const handleSavePolygon = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (drawnCoords.length < 3) {
      setError("Draw a field polygon on the map first using the top-right polygon or rectangle tool.");
      return;
    }
    if (!user?.id) {
      const lats = drawnCoords.map((c) => c[0]);
      const lons = drawnCoords.map((c) => c[1]);
      const centroidLat = lats.reduce((a, b) => a + b, 0) / lats.length;
      const centroidLon = lons.reduce((a, b) => a + b, 0) / lons.length;
      const simField: SavedFarmField = {
        id: `demo-field-${Date.now()}`,
        fieldName: `${fieldName.trim()} [Demo]`,
        cropName: cropName.trim() || "Paddy",
        sowingDate,
        soilType: "Clay Loam",
        areaAcres: 1.8,
        centroidLat,
        centroidLon,
        coordinates: drawnCoords,
        createdAt: new Date().toISOString(),
        isDemo: false,
      };
      setFields((prev) => [simField, ...prev]);
      setSelectedFieldId(simField.id);
      setFieldName("");
      setDrawnCoords([]);
      drawnLayerRef.current?.clearLayers();
      setNotice(`Simulated saving "${simField.fieldName}" locally in Demo Mode (live database unchanged).`);
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{ field: SavedFarmField }>("/api/farm-fields", {
        method: "POST",
        body: JSON.stringify({
          fieldName: fieldName.trim(),
          cropName: cropName.trim(),
          sowingDate,
          soilType: user.soilType || "",
          coordinates: drawnCoords,
        }),
      });
      setFields((prev) => [res.field, ...prev]);
      setSelectedFieldId(res.field.id);
      setFieldName("");
      setDrawnCoords([]);
      drawnLayerRef.current?.clearLayers();
      setNotice(`Saved "${res.field.fieldName}" (${res.field.areaAcres} acres).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save field boundary.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteField = async (id: string) => {
    if (!user?.id) {
      setFields((prev) => prev.filter((f) => f.id !== id));
      if (selectedFieldId === id) setSelectedFieldId(null);
      return;
    }
    try {
      await apiFetch(`/api/farm-fields/${id}`, { method: "DELETE" });
      setFields((prev) => prev.filter((f) => f.id !== id));
      if (selectedFieldId === id) setSelectedFieldId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete field.");
    }
  };

  const selectedField = displayedFields.find((f) => f.id === selectedFieldId) || displayedFields[0] || null;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 pb-24 md:pb-10">
      <PageHeader
        title={t("skyWatch.title")}
        subtitle={t("skyWatch.subtitle")}
      />

      <div className="mb-5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-xs text-[#92400E] flex items-center gap-2">
        <AlertCircle className="w-4 h-4 text-[#D97706] shrink-0" />
        <span>
          <strong>Agronomic Indicator Notice:</strong>{" "}
          {ndviStatus?.disclaimer ||
            "NDVI is an indicator of vegetation vigor/stress, not a confirmed disease diagnosis."}
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-4">
          <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-xs text-[#4B5E50]">
              <span className="font-semibold text-[#14532D] flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-[#16A34A]" />
                <span>Use the polygon or rectangle draw button (top-right on map) to outline your field</span>
              </span>
              <span>
                Centered: {user?.district || geo.name}, {user?.state || geo.state}
              </span>
            </div>
            <div
              ref={mapContainerRef}
              className="w-full h-[400px] rounded-xl border border-[#DCE8DC] overflow-hidden z-0"
            />
          </div>

          {/* Satellite NDVI Telemetry Status Panel */}
          <section className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-[#14532D] flex items-center gap-2">
                <Satellite className="w-5 h-5 text-[#16A34A]" />
                <span>Sentinel-2 / NDVI Field Observation</span>
              </h2>
              <span
                className={`px-2.5 py-1 rounded-md text-xs font-semibold ${
                  ndviStatus?.configured
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-slate-100 text-slate-700"
                }`}
              >
                {ndviStatus?.configured ? "Provider Connected" : "Awaiting Satellite Credentials"}
              </span>
            </div>

            {selectedField?.isDemo ? (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 space-y-1">
                <p className="font-bold">
                  [DEMO SCENARIO] Synthetic NDVI Snapshot for {selectedField.fieldName}
                </p>
                <p>
                  Mean NDVI: <strong className="font-mono">0.68 (Healthy Canopy)</strong> · Cloud Cover:{" "}
                  <strong className="font-mono">8%</strong> · Resolution:{" "}
                  <strong className="font-mono">10 m</strong> · Sampled for Admin Demo preview only.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-xs text-[#334155] space-y-1.5">
                <p className="font-semibold text-[#0F1F14]">
                  {ndviStatus?.provider || "Sentinel-2 / AgroMonitoring"}
                </p>
                <p>
                  {ndviStatus?.message ||
                    "Configure Sentinel Hub or AgroMonitoring credentials on the server to query live optical NDVI acquisitions."}
                </p>
                <p className="font-mono text-[11px] text-[#64748B]">
                  Resolution: 10 m optical · Acquisition Date: {ndviStatus?.acquisitionDate || "Not queried"} · Cloud Cover: {ndviStatus?.cloudCoverPct ?? "—"}
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              {(ndviStatus?.stressBands || [
                { label: "Healthy Vegetation", range: "NDVI 0.60 – 0.90", color: "#16A34A" },
                { label: "Moderate Stress", range: "NDVI 0.30 – 0.59", color: "#D97706" },
                { label: "Severe Stress / Bare Soil", range: "NDVI < 0.30", color: "#DC2626" },
              ]).map((band) => (
                <div
                  key={band.label}
                  className="rounded-xl border border-[#DCE8DC] bg-[#FAFDFA] p-3 flex items-center gap-2.5"
                >
                  <span
                    className="w-3 h-3 rounded-full shrink-0"
                    style={{ backgroundColor: band.color }}
                  />
                  <div>
                    <p className="font-semibold text-[#0F1F14]">{band.label}</p>
                    <p className="font-mono text-[11px] text-[#5E7263]">{band.range}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        <div className="lg:col-span-4 space-y-5">
          <form
            onSubmit={handleSavePolygon}
            className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-3.5"
          >
            <h2 className="font-display text-base font-bold text-[#14532D] flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#16A34A]" />
              <span>Save Drawn Field Boundary</span>
            </h2>
            <p className="text-xs text-[#4B5E50]">
              Captured vertices: <strong className="font-mono">{drawnCoords.length}</strong>
            </p>
            <input
              type="text"
              required
              placeholder="Field / Plot Name (e.g., East Borewell Plot) *"
              value={fieldName}
              onChange={(e) => setFieldName(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
            <input
              type="text"
              placeholder="Planted Crop (e.g., Paddy, Cotton)"
              value={cropName}
              onChange={(e) => setCropName(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
            <input
              type="date"
              value={sowingDate}
              onChange={(e) => setSowingDate(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[42px]"
            />

            {error && (
              <p className="text-xs text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-lg p-2.5">
                {error}
              </p>
            )}
            {notice && (
              <p className="text-xs text-[#166534] bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg p-2.5 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{notice}</span>
              </p>
            )}

            <button
              type="submit"
              disabled={saving}
              className="w-full py-2.5 px-4 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] text-white text-sm font-semibold min-h-[44px]"
            >
              {saving ? t("common.saving") : t("common.save")}
            </button>
          </form>

          <section className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-[#0F1F14]">
              My Mapped Fields ({displayedFields.length})
            </h3>
            {displayedFields.length === 0 ? (
              <p className="text-xs text-[#4B5E50]">
                No saved polygons yet. Draw a boundary on the map to automatically calculate acreage.
              </p>
            ) : (
              <div className="space-y-2.5">
                {displayedFields.map((f) => (
                  <div
                    key={f.id}
                    onClick={() => {
                      setSelectedFieldId(f.id);
                      mapRef.current?.setView([f.centroidLat, f.centroidLon], 16);
                    }}
                    className={`p-3 rounded-xl border cursor-pointer transition-colors text-xs ${
                      selectedField?.id === f.id
                        ? "border-[#16A34A] bg-[#F4F9F4]"
                        : "border-[#DCE8DC] hover:bg-[#FAFDFA]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-bold text-[#0F1F14]">{f.fieldName}</p>
                        <p className="text-[#4B5E50]">
                          {f.cropName} · <strong className="font-mono">{f.areaAcres} acres</strong>
                        </p>
                      </div>
                      {!f.isDemo && (
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            void handleDeleteField(f.id);
                          }}
                          aria-label={`Delete ${f.fieldName}`}
                          className="p-1.5 rounded-lg text-[#991B1B] hover:bg-[#FEF2F2]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

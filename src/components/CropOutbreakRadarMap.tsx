import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export interface OutbreakRadarCluster {
  clusterKey: string;
  cropName: string;
  diseaseOrPestName: string;
  maxSeverity: "Low" | "Moderate" | "High" | "Critical";
  reportCount: number;
  approxLat: number;
  approxLon: number;
  distanceKm: number;
  state: string;
  district: string;
  latestObservedAt: string;
  moderationStatus: "active" | "verified";
  isDemo?: boolean;
}

interface CropOutbreakRadarMapProps {
  centerLat: number;
  centerLon: number;
  radiusKm: number;
  clusters: OutbreakRadarCluster[];
}

export function CropOutbreakRadarMap({
  centerLat,
  centerLon,
  radiusKm,
  clusters,
}: CropOutbreakRadarMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [centerLat, centerLon],
      zoom: 11,
      scrollWheelZoom: false,
    });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 18,
    }).addTo(map);
    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerRef.current;
    if (!map || !group) return;

    group.clearLayers();
    map.setView([centerLat, centerLon], radiusKm <= 10 ? 11 : 10);

    // 10 km geo-fence radar ring
    L.circle([centerLat, centerLon], {
      radius: radiusKm * 1000,
      color: "#15803d",
      weight: 2,
      dashArray: "6 6",
      fillColor: "#22c55e",
      fillOpacity: 0.06,
    }).addTo(group);

    // Approximate query center marker
    L.circleMarker([centerLat, centerLon], {
      radius: 6,
      color: "#14532d",
      fillColor: "#16a34a",
      fillOpacity: 0.9,
      weight: 2,
    })
      .bindPopup("<strong>Your Selected Zone Center</strong><br/>10 km Radar Origin")
      .addTo(group);

    for (const c of clusters) {
      const color =
        c.maxSeverity === "Critical" || c.maxSeverity === "High"
          ? "#dc2626"
          : c.maxSeverity === "Moderate"
          ? "#d97706"
          : "#0284c7";

      // Anonymized ~1.5 km privacy bubble instead of exact pin
      L.circle([c.approxLat, c.approxLon], {
        radius: 1200,
        color,
        weight: 2,
        fillColor: color,
        fillOpacity: 0.25,
      })
        .bindPopup(
          `<div style="font-size:12px;line-height:1.4">
            <strong>${c.diseaseOrPestName}</strong> (${c.cropName})<br/>
            Reports in anonymized zone: <strong>${c.reportCount}</strong><br/>
            Severity: <strong>${c.maxSeverity}</strong> · ~${c.distanceKm} km away<br/>
            <span style="color:#64748b">~1.5 km anonymized grid cell</span>
          </div>`
        )
        .addTo(group);
    }
  }, [centerLat, centerLon, radiusKm, clusters]);

  return (
    <div
      ref={containerRef}
      className="w-full h-64 rounded-xl border border-[#DCE8DC] overflow-hidden z-0"
      aria-label="10 km anonymized pest outbreak radar map"
    />
  );
}

import { Bug, Database, Info, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { DatasetIntegrationBanner } from "../../components/DatasetIntegrationBanner";
import { PageHeader } from "../../components/PageHeader";
import { CURATED_VERIFIED_DISEASES } from "../../data/curatedAgriCatalog";
import { subscribeDiseases } from "../../services/firestoreService";
import type { DiseaseInfo } from "../../types/marutham";

const PATHOGEN_FILTERS = ["All", "Fungal", "Bacterial", "Viral", "Nutrient", "Pest"] as const;
const SOURCE_FILTERS = [
  "All Sources",
  "PlantVillage",
  "IP102",
  "ICAR / KVK Verified",
] as const;

export function PestLibraryPage() {
  const [firestoreItems, setFirestoreItems] = useState<DiseaseInfo[]>([]);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("All");
  const [sourceFilter, setSourceFilter] = useState<string>("All Sources");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = subscribeDiseases(
      (rows) => {
        setFirestoreItems(rows);
        setLoading(false);
      },
      () => {
        setLoading(false);
      }
    );
    return () => unsubscribe();
  }, []);

  const mergedItems = useMemo(() => {
    const byId = new Map<string, DiseaseInfo>();
    for (const curated of CURATED_VERIFIED_DISEASES) {
      byId.set(curated.id, {
        ...curated,
        updatedAt: "",
      });
    }
    for (const row of firestoreItems) {
      byId.set(row.id, {
        ...byId.get(row.id),
        ...row,
        datasetSource: row.datasetSource || byId.get(row.id)?.datasetSource || "ICAR / KVK Verified",
        datasetLicenseNote:
          row.datasetLicenseNote || byId.get(row.id)?.datasetLicenseNote,
      });
    }
    return Array.from(byId.values()).sort((a, b) =>
      a.diseaseName.localeCompare(b.diseaseName)
    );
  }, [firestoreItems]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mergedItems.filter((d) => {
      const typeOk = typeFilter === "All" || d.pathogenType === typeFilter;
      const sourceLabel = d.datasetSource || "ICAR / KVK Verified";
      const sourceOk = sourceFilter === "All Sources" || sourceLabel === sourceFilter;
      const searchOk =
        !q ||
        d.diseaseName.toLowerCase().includes(q) ||
        d.affectedCrop.toLowerCase().includes(q) ||
        d.symptoms.toLowerCase().includes(q) ||
        sourceLabel.toLowerCase().includes(q);
      return typeOk && sourceOk && searchOk;
    });
  }, [mergedItems, search, typeFilter, sourceFilter]);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
      <PageHeader
        title="Crop Disease & Pest Knowledge Library"
        subtitle="Verified fungal, bacterial, viral, and insect pest references grounded in PlantVillage, IP102, and ICAR / KVK advisories."
      />

      <div className="mb-5 rounded-2xl border border-[#DCE8DC] bg-[#F4F9F4] p-4 flex items-start gap-3 text-xs text-[#334438]">
        <Info className="w-4 h-4 text-[#14532D] shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-semibold text-[#14532D]">Dataset Coverage &amp; Attribution Notice</p>
          <p>
            <strong>PlantVillage</strong> provides open reference coverage for foliar plant diseases
            (fungal, bacterial, and viral leaf symptoms), whereas <strong>IP102</strong> is
            primarily an agricultural insect pest dataset and not a complete crop disease dataset.
            Treatment dosages follow ICAR / KVK package-of-practices references.
          </p>
        </div>
      </div>

      <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 mb-6 space-y-3">
        <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#5E7263] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search disease, insect pest, crop, symptom, or dataset source..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {PATHOGEN_FILTERS.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold min-h-[40px] whitespace-nowrap ${
                  typeFilter === t
                    ? "bg-[#14532D] text-white"
                    : "bg-[#F4F9F4] text-[#334438] hover:bg-[#EAF5EC]"
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EEF4EE]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-[#4B5E50] mr-1 inline-flex items-center gap-1">
              <Database className="w-3.5 h-3.5" />
              Dataset Source:
            </span>
            {SOURCE_FILTERS.map((src) => (
              <button
                key={src}
                type="button"
                onClick={() => setSourceFilter(src)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                  sourceFilter === src
                    ? "bg-[#0f4c29] text-white"
                    : "bg-[#F7FAF7] text-[#334438] border border-[#DCE8DC] hover:bg-[#EAF5EC]"
                }`}
              >
                {src}
              </button>
            ))}
          </div>
          <span className="text-xs text-[#5E7263] tabular-nums">
            Showing {filtered.length} verified records
          </span>
        </div>
      </div>

      {loading && mergedItems.length === 0 ? (
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-8 text-sm text-[#4B5E50]">
          Loading pest &amp; disease library...
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-8 text-sm text-[#4B5E50]">
          No pest or disease records match your current search or dataset filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {filtered.map((item) => (
            <article key={item.id} className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-[#166534]">
                    <span>
                      {item.affectedCrop} · {item.pathogenType} · Severity: {item.severity}
                    </span>
                    {item.datasetSource && (
                      <span className="px-2 py-0.5 rounded bg-[#EAF5EC] text-[#14532D] border border-[#CBE4CE]">
                        {item.datasetSource}
                      </span>
                    )}
                  </div>
                  <h2 className="font-display text-xl font-bold text-[#0F1F14] mt-1">
                    {item.diseaseName}
                  </h2>
                </div>
                <Bug className="w-5 h-5 text-[#16A34A] shrink-0" />
              </div>

              <div className="text-sm space-y-2 pt-2 border-t border-[#EEF4EE]">
                <p>
                  <span className="font-semibold text-[#0F1F14]">Symptoms: </span>
                  <span className="text-[#334438]">{item.symptoms}</span>
                </p>
                <p>
                  <span className="font-semibold text-[#14532D]">Organic / IPM Control: </span>
                  <span className="text-[#334438]">{item.organicRemedy}</span>
                </p>
                {item.chemicalRemedy && (
                  <p>
                    <span className="font-semibold text-[#0F1F14]">Chemical Control: </span>
                    <span className="text-[#334438]">{item.chemicalRemedy}</span>
                  </p>
                )}
                {item.preventionSteps && (
                  <p>
                    <span className="font-semibold text-[#0F1F14]">Prevention: </span>
                    <span className="text-[#4B5E50]">{item.preventionSteps}</span>
                  </p>
                )}
                {item.datasetLicenseNote && (
                  <p className="text-xs text-[#5E7263] pt-1 border-t border-[#F4F9F4]">
                    Source scope: {item.datasetLicenseNote}
                  </p>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      <DatasetIntegrationBanner moduleName="Pest and Weed Library" />
    </div>
  );
}

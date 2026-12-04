import { Database } from "lucide-react";
import { useEffect, useState } from "react";
import { subscribeDatasets } from "../services/firestoreService";
import type { DatasetItem } from "../types/marutham";

interface DatasetIntegrationBannerProps {
  moduleName: string;
}

export function DatasetIntegrationBanner({ moduleName }: DatasetIntegrationBannerProps) {
  const [datasets, setDatasets] = useState<DatasetItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    const unsubscribe = subscribeDatasets(
      (rows) => {
        setDatasets(rows);
        setLoading(false);
      },
      () => {
        setLoading(false);
      },
      moduleName
    );
    return () => unsubscribe();
  }, [moduleName]);

  if (loading) return null;

  return (
    <section
      aria-label="Integrated datasets"
      className="mt-8 rounded-2xl border border-[#DCE8DC] bg-white p-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#EEF4EE]">
        <div className="flex items-center gap-2.5">
          <Database className="w-5 h-5 text-[#16A34A]" aria-hidden="true" />
          <h2 className="font-display text-base font-semibold text-[#14532D]">
            Connected Admin Datasets ({moduleName})
          </h2>
        </div>
        <span className="text-xs text-[#4B5E50] font-mono tabular-nums">
          {datasets.length} {datasets.length === 1 ? "dataset" : "datasets"} active
        </span>
      </div>

      {datasets.length === 0 ? (
        <p className="text-sm text-[#4B5E50] pt-3">
          No administrator datasets have been uploaded for {moduleName} yet. When an administrator uploads CSV, Excel, JSON, or image datasets in the Admin Dashboard, they appear here in real time.
        </p>
      ) : (
        <div className="divide-y divide-[#EEF4EE] mt-2">
          {datasets.map((ds) => {
            const expanded = expandedId === ds.id;
            return (
              <div key={ds.id} className="py-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-[#0F1F14]">{ds.name}</p>
                    <p className="text-xs text-[#4B5E50] mt-0.5">
                      {ds.fileName} · {ds.rowCount.toLocaleString()} records · Status:{" "}
                      {ds.processingStatus.replace(/_/g, " ")} · Updated{" "}
                      {new Date(ds.updatedAt).toLocaleDateString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setExpandedId(expanded ? null : ds.id)}
                    className="self-start sm:self-auto px-3 py-1.5 rounded-lg border border-[#CBD8CB] text-xs font-medium text-[#14532D] hover:bg-[#EFF7F0] min-h-[36px]"
                  >
                    {expanded ? "Hide Records" : "Inspect Records"}
                  </button>
                </div>

                {expanded && ds.previewRows.length > 0 && (
                  <div className="mt-3 overflow-x-auto rounded-xl border border-[#E2ECE2]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F4F9F4] text-[#14532D]">
                        <tr>
                          {ds.schemaColumns.slice(0, 6).map((col) => (
                            <th key={col} className="px-3 py-2 font-semibold whitespace-nowrap">
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EEF4EE]">
                        {ds.previewRows.slice(0, 5).map((row, idx) => (
                          <tr key={idx}>
                            {ds.schemaColumns.slice(0, 6).map((col) => (
                              <td key={col} className="px-3 py-2 text-[#334438] font-mono tabular-nums">
                                {String(row[col] ?? "")}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {expanded && ds.archiveEntries && ds.archiveEntries.length > 0 && (
                  <div className="mt-3 rounded-xl border border-[#E2ECE2] bg-[#F7FAF7] p-3 text-xs text-[#334438]">
                    <p className="font-semibold text-[#14532D] mb-1">
                      Archive Entries ({ds.archiveEntries.length} shown):
                    </p>
                    <p className="font-mono break-all">{ds.archiveEntries.slice(0, 12).join(", ")}</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

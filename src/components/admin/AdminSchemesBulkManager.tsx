import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { CURATED_VERIFIED_SCHEMES } from "../../data/curatedAgriCatalog";
import {
  computeHonestSchemeCounts,
  deriveWorkflowStatus,
  mergeAndDeduplicateSchemes,
  parseSchemesBulkImport,
  type ParsedBulkSchemeCandidate,
} from "../../services/schemeCatalogService";
import {
  bulkUpsertSchemesInFirebase,
  subscribeSchemeImportLogs,
  updateSchemeWorkflowInFirebase,
} from "../../services/schemeFirestoreService";
import type {
  AuthUser,
  FarmerScheme,
  SchemeImportBatchRecord,
  SchemeWorkflowStatus,
} from "../../types/marutham";

interface AdminSchemesBulkManagerProps {
  firestoreSchemes: FarmerScheme[];
  actor: AuthUser;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

const SAMPLE_CSV_TEMPLATE =
  "title,ministryOrState,level,stateApplicability,category,benefitSummary,eligibility,documentsRequired,officialUrl,deadline,helpline\n" +
  '"Sample Official Scheme","Ministry of Agriculture","Central","All India","Financial Assistance","Rs. 6000 annual benefit","Small and marginal farmers","Aadhaar|Land Record|Bank Passbook","https://pmkisan.gov.in/","Open Year-Round","155261"';

export function AdminSchemesBulkManager({
  firestoreSchemes,
  actor,
  onNotice,
  onError,
}: AdminSchemesBulkManagerProps) {
  const [format, setFormat] = useState<"csv" | "json">("csv");
  const [rawText, setRawText] = useState("");
  const [fileName, setFileName] = useState("manual_paste.csv");
  const [candidates, setCandidates] = useState<ParsedBulkSchemeCandidate[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [busySchemeId, setBusySchemeId] = useState<string | null>(null);
  const [importLogs, setImportLogs] = useState<SchemeImportBatchRecord[]>([]);

  useEffect(() => {
    const unsub = subscribeSchemeImportLogs(setImportLogs, () => {});
    return () => unsub();
  }, []);

  const curatedWrapped: FarmerScheme[] = useMemo(() => {
    const now = new Date().toISOString();
    return CURATED_VERIFIED_SCHEMES.map((s) => ({
      ...s,
      createdAt: now,
      updatedAt: now,
    }));
  }, []);

  const combinedSchemes = useMemo(
    () => mergeAndDeduplicateSchemes(firestoreSchemes, curatedWrapped),
    [firestoreSchemes, curatedWrapped]
  );

  const counts = useMemo(
    () => computeHonestSchemeCounts(combinedSchemes),
    [combinedSchemes]
  );

  const runPreview = (text: string, fmt: "csv" | "json") => {
    setParseError(null);
    if (!text.trim()) {
      setCandidates([]);
      return;
    }
    const parsed = parseSchemesBulkImport(text, fmt, combinedSchemes);
    if (parsed.parseError) {
      setParseError(parsed.parseError);
      setCandidates([]);
    } else {
      setCandidates(parsed.candidates);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const ext = file.name.toLowerCase().endsWith(".json") ? "json" : "csv";
    setFormat(ext);
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || "");
      setRawText(content);
      runPreview(content, ext);
    };
    reader.readAsText(file);
  };

  const previewStats = useMemo(() => {
    const valid = candidates.filter(
      (c) => !c.isDuplicate && c.validationIssues.length === 0
    );
    const officialGov = valid.filter((c) => c.officialUrlChecked.isOfficialGovDomain);
    const duplicates = candidates.filter((c) => c.isDuplicate);
    const invalid = candidates.filter(
      (c) => !c.isDuplicate && c.validationIssues.length > 0
    );
    return { valid, officialGov, duplicates, invalid };
  }, [candidates]);

  const handleImport = async () => {
    if (previewStats.valid.length === 0) {
      onError("No valid non-duplicate schemes found to import.");
      return;
    }
    setImporting(true);
    try {
      const res = await bulkUpsertSchemesInFirebase(candidates, fileName, actor);
      onNotice(
        `Bulk import completed: ${res.importedCount} saved, ${res.duplicateCount} duplicates skipped, ${res.rejectedCount} invalid rows rejected.`
      );
      setRawText("");
      setCandidates([]);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Bulk import failed.");
    } finally {
      setImporting(false);
    }
  };

  const handleWorkflowUpdate = async (
    scheme: FarmerScheme,
    nextStatus: SchemeWorkflowStatus
  ) => {
    setBusySchemeId(scheme.id);
    try {
      await updateSchemeWorkflowInFirebase(scheme, nextStatus, actor);
      onNotice(`Marked "${scheme.title}" as "${nextStatus.replace("_", " ")}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update scheme status.");
    } finally {
      setBusySchemeId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Honest Verified Catalog Inventory */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="font-display text-base font-bold text-[#14532D]">
              Verified Scheme Registry &amp; Workflow Health
            </h2>
            <p className="text-xs text-[#5E7263]">
              Honest live counts across persisted Firestore records and curated Central / State / UT programmes (deduplicated).
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums font-semibold text-[#14532D]">
            Firestore Docs: {firestoreSchemes.length}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
          <div className="rounded-xl border border-[#DCE8DC] bg-[#F7FAF7] p-3">
            <p className="text-[#5E7263]">Deduplicated Total</p>
            <p className="text-lg font-bold text-[#0F1F14] font-mono tabular-nums mt-0.5">
              {counts.total}
            </p>
          </div>
          <div className="rounded-xl border border-[#DCE8DC] bg-[#F7FAF7] p-3">
            <p className="text-[#5E7263]">Central / State / UT</p>
            <p className="text-lg font-bold text-[#14532D] font-mono tabular-nums mt-0.5">
              {counts.centralCount} / {counts.stateCount + counts.districtCount}
            </p>
          </div>
          <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3">
            <p className="text-[#166534]">Published / Verified</p>
            <p className="text-lg font-bold text-[#166534] font-mono tabular-nums mt-0.5">
              {counts.published + counts.verified}
            </p>
          </div>
          <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3">
            <p className="text-[#92400E]">Needs Verification</p>
            <p className="text-lg font-bold text-[#92400E] font-mono tabular-nums mt-0.5">
              {counts.needsVerification + counts.imported}
            </p>
          </div>
          <div className="rounded-xl border border-[#FED7AA] bg-[#FFF7ED] p-3">
            <p className="text-[#9A3412]">Update Required</p>
            <p className="text-lg font-bold text-[#9A3412] font-mono tabular-nums mt-0.5">
              {counts.updateRequired}
            </p>
          </div>
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
            <p className="text-[#475569]">Closed</p>
            <p className="text-lg font-bold text-[#475569] font-mono tabular-nums mt-0.5">
              {counts.closed}
            </p>
          </div>
        </div>
      </div>

      {/* Bulk CSV / JSON Official Source Importer */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-[#14532D] flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-[#16A34A]" />
              <span>Bulk Import Official Government Schemes (CSV / JSON)</span>
            </h3>
            <p className="text-xs text-[#5E7263] mt-0.5">
              Validates mandatory fields, detects duplicates against existing records, verifies official .gov.in / .nic.in domains, and flags past deadlines automatically.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setFormat("csv");
                setFileName("sample_schemes_template.csv");
                setRawText(SAMPLE_CSV_TEMPLATE);
                runPreview(SAMPLE_CSV_TEMPLATE, "csv");
              }}
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#14532D] hover:bg-[#EAF5EC]"
            >
              Load CSV Template
            </button>
            <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] text-white text-xs font-semibold cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>Upload CSV / JSON</span>
              <input
                type="file"
                accept=".csv,.json"
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="font-semibold text-[#334438]">Input Format:</span>
          <button
            type="button"
            onClick={() => {
              setFormat("csv");
              runPreview(rawText, "csv");
            }}
            className={`px-3 py-1.5 rounded-lg font-semibold ${
              format === "csv" ? "bg-[#14532D] text-white" : "bg-[#F4F9F4] text-[#334438]"
            }`}
          >
            CSV
          </button>
          <button
            type="button"
            onClick={() => {
              setFormat("json");
              runPreview(rawText, "json");
            }}
            className={`px-3 py-1.5 rounded-lg font-semibold ${
              format === "json" ? "bg-[#14532D] text-white" : "bg-[#F4F9F4] text-[#334438]"
            }`}
          >
            JSON
          </button>
        </div>

        <textarea
          rows={5}
          value={rawText}
          onChange={(e) => {
            setRawText(e.target.value);
            runPreview(e.target.value, format);
          }}
          placeholder="Paste verified government scheme CSV rows or JSON array here..."
          className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-xs font-mono focus:outline-none focus:border-[#16A34A]"
        />

        {parseError && (
          <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
            Parse error: {parseError}
          </div>
        )}

        {candidates.length > 0 && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE8DC] bg-[#F7FAF7] px-4 py-3 text-xs">
              <div className="flex flex-wrap gap-3 font-semibold tabular-nums">
                <span className="text-[#166534]">Ready to Import: {previewStats.valid.length}</span>
                <span className="text-[#0f4c29]">
                  Verified .gov.in Domain: {previewStats.officialGov.length}
                </span>
                <span className="text-[#92400E]">Duplicates Skipped: {previewStats.duplicates.length}</span>
                <span className="text-[#991B1B]">Validation Errors: {previewStats.invalid.length}</span>
              </div>
              <button
                type="button"
                disabled={importing || previewStats.valid.length === 0}
                onClick={() => void handleImport()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] disabled:opacity-50 text-white font-semibold"
              >
                {importing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Importing...</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Import {previewStats.valid.length} Valid Schemes</span>
                  </>
                )}
              </button>
            </div>

            <div className="overflow-x-auto rounded-xl border border-[#DCE8DC]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F4F9F4] text-[#14532D]">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Scheme Title</th>
                    <th className="px-3 py-2 font-semibold">Level / State</th>
                    <th className="px-3 py-2 font-semibold">Official Source Check</th>
                    <th className="px-3 py-2 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF4EE]">
                  {candidates.slice(0, 25).map((c, idx) => (
                    <tr key={idx}>
                      <td className="px-3 py-2 font-semibold text-[#0F1F14]">
                        {c.scheme.title || "Untitled Row"}
                      </td>
                      <td className="px-3 py-2 text-[#4B5E50]">
                        {c.scheme.level} · {c.scheme.stateApplicability}
                      </td>
                      <td className="px-3 py-2">
                        {c.officialUrlChecked.valid ? (
                          <span
                            className={
                              c.officialUrlChecked.isOfficialGovDomain
                                ? "text-[#166534] font-medium"
                                : "text-[#92400E]"
                            }
                          >
                            {c.officialUrlChecked.reason}
                          </span>
                        ) : (
                          <span className="text-[#991B1B]">{c.officialUrlChecked.reason}</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {c.isDuplicate ? (
                          <span className="px-2 py-0.5 rounded bg-[#FEF3C7] text-[#92400E] font-semibold">
                            Duplicate
                          </span>
                        ) : c.validationIssues.length > 0 ? (
                          <span className="text-[#991B1B] font-medium">
                            {c.validationIssues.join(" ")}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-[#DCFCE7] text-[#166534] font-semibold">
                            {c.scheme.workflowStatus}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Persisted Firestore Scheme Workflow Controls */}
      {firestoreSchemes.length > 0 && (
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-3">
          <h3 className="font-display text-sm font-bold text-[#14532D]">
            Firestore Scheme Workflow Controls ({firestoreSchemes.length})
          </h3>
          <div className="divide-y divide-[#EEF4EE] max-h-[340px] overflow-y-auto">
            {firestoreSchemes.slice(0, 30).map((s) => {
              const wf = deriveWorkflowStatus(s);
              return (
                <div
                  key={s.id}
                  className="py-3 flex flex-col md:flex-row md:items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#0F1F14] truncate">{s.title}</p>
                    <p className="text-[#5E7263] flex flex-wrap items-center gap-2">
                      <span>{s.stateApplicability || s.ministryOrState}</span>
                      <span>· Workflow: {wf}</span>
                      {s.officialUrl && (
                        <a
                          href={s.officialUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 text-[#0f4c29] hover:underline"
                        >
                          <span>Source</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {(
                      [
                        { status: "verified", label: "Verify" },
                        { status: "published", label: "Publish" },
                        { status: "update_required", label: "Flag Update" },
                        { status: "closed", label: "Close" },
                      ] as const
                    ).map((btn) => (
                      <button
                        key={btn.status}
                        type="button"
                        disabled={busySchemeId === s.id || wf === btn.status}
                        onClick={() => void handleWorkflowUpdate(s, btn.status)}
                        className={`px-2.5 py-1 rounded-lg border font-semibold transition-colors ${
                          wf === btn.status
                            ? "bg-[#14532D] text-white border-[#14532D]"
                            : "bg-white text-[#334438] border-[#CBD8CB] hover:bg-[#EAF5EC]"
                        }`}
                      >
                        {btn.label}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Bulk Import Audit History */}
      {importLogs.length > 0 && (
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-3">
          <h3 className="font-display text-sm font-bold text-[#14532D] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
            <span>Recent Scheme Import Batches ({importLogs.length})</span>
          </h3>
          <div className="divide-y divide-[#EEF4EE]">
            {importLogs.slice(0, 8).map((log) => (
              <div key={log.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-semibold text-[#0F1F14]">{log.fileName}</p>
                  <p className="text-[#5E7263]">{log.notes}</p>
                </div>
                <div className="text-right text-[#5E7263] font-mono tabular-nums">
                  <p>By {log.importedByEmail}</p>
                  <p>{new Date(log.createdAt).toLocaleString()}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {counts.updateRequired > 0 && (
        <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs text-[#92400E] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            {counts.updateRequired} scheme(s) have expired cycle dates or require notification refresh on their official portals.
          </span>
        </div>
      )}
    </div>
  );
}

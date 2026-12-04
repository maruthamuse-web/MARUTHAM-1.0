import { CheckCircle2, Edit3, Leaf, Microscope, Search, ShieldAlert } from "lucide-react";
import { useMemo, useState } from "react";
import { reviewCropDiagnosisInFirebase } from "../../services/adminRealtimeService";
import type { AuthUser, CropDiagnosisReview } from "../../types/marutham";

interface CropDiagnosticsManagerProps {
  diagnoses: CropDiagnosisReview[];
  actor: AuthUser;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function CropDiagnosticsManager({
  diagnoses,
  actor,
  onNotice,
  onError,
}: CropDiagnosticsManagerProps) {
  const [statusFilter, setStatusFilter] = useState<"all" | "pending_review" | "approved" | "overridden">("all");
  const [search, setSearch] = useState("");
  const [overrideTargetId, setOverrideTargetId] = useState<string | null>(null);
  const [overrideTitle, setOverrideTitle] = useState("");
  const [overrideConfidence, setOverrideConfidence] = useState("92");
  const [overrideSeverity, setOverrideSeverity] = useState("Moderate");
  const [overrideNotes, setOverrideNotes] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return diagnoses.filter((d) => {
      const statusOk = statusFilter === "all" || d.reviewStatus === statusFilter;
      const searchOk =
        !q ||
        d.identifiedCrop.toLowerCase().includes(q) ||
        d.diagnosisTitle.toLowerCase().includes(q) ||
        d.farmerName.toLowerCase().includes(q) ||
        d.farmerLocation.toLowerCase().includes(q);
      return statusOk && searchOk;
    });
  }, [diagnoses, search, statusFilter]);

  const counts = useMemo(
    () => ({
      all: diagnoses.length,
      pending_review: diagnoses.filter((d) => d.reviewStatus === "pending_review").length,
      approved: diagnoses.filter((d) => d.reviewStatus === "approved").length,
      overridden: diagnoses.filter((d) => d.reviewStatus === "overridden").length,
    }),
    [diagnoses]
  );

  const openOverride = (item: CropDiagnosisReview) => {
    setOverrideTargetId(item.id);
    setOverrideTitle(item.agronomistOverrideTitle || item.diagnosisTitle);
    setOverrideConfidence(item.confidenceScore !== null ? String(item.confidenceScore) : "");
    setOverrideSeverity(item.severityLevel || "Moderate");
    setOverrideNotes(item.agronomistNotes || "");
  };

  const handleApprove = async (item: CropDiagnosisReview) => {
    setBusyId(item.id);
    try {
      await reviewCropDiagnosisInFirebase({
        diagnosis: item,
        reviewStatus: "approved",
        agronomistNotes: "Verified by MARUTHAM Agronomist Desk",
        actor,
      });
      onNotice(`Approved AI diagnosis for ${item.farmerName} (${item.identifiedCrop}).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to approve diagnosis.");
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveOverride = async (item: CropDiagnosisReview) => {
    if (!overrideTitle.trim()) {
      onError("Please provide the corrected diagnosis title before saving override.");
      return;
    }
    setBusyId(item.id);
    try {
      await reviewCropDiagnosisInFirebase({
        diagnosis: item,
        reviewStatus: "overridden",
        agronomistOverrideTitle: overrideTitle.trim(),
        agronomistNotes: overrideNotes.trim(),
        confidenceScore:
          overrideConfidence.trim() !== "" && Number.isFinite(Number(overrideConfidence))
            ? Number(overrideConfidence)
            : item.confidenceScore,
        severityLevel: overrideSeverity,
        actor,
      });
      setOverrideTargetId(null);
      onNotice(`Agronomist override saved and synced to ${item.farmerName}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to save agronomist override.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Filter Bar */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-[#ffffff] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "all", label: `All (${counts.all})` },
              { id: "pending_review", label: `Pending Review (${counts.pending_review})` },
              { id: "approved", label: `Approved (${counts.approved})` },
              { id: "overridden", label: `Overridden (${counts.overridden})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold transition-colors min-h-[38px] font-mono tabular-nums ${
                statusFilter === tab.id
                  ? "bg-[#0f4c29] text-white"
                  : "bg-[#f5f9f6] text-[#334155] hover:bg-[#EAF5EC]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search crop, disease, farmer..."
            className="w-full pl-10 pr-4 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[40px]"
          />
        </div>
      </div>

      {/* Queue Cards */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-[#DCE8DC] bg-[#ffffff] p-12 text-center space-y-2">
          <Microscope className="w-8 h-8 text-[#0f4c29] mx-auto opacity-80" />
          <p className="text-sm font-semibold text-[#0f172a]">No crop diagnosis scans in this view</p>
          <p className="text-xs text-[#64748B] max-w-md mx-auto">
            Whenever a signed-in farmer uploads a crop photo or runs Gemini AI Crop Doctor, their diagnosis and confidence score automatically stream here for agronomist review.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((item) => {
            const isOverriding = overrideTargetId === item.id;
            const scoreVal = item.confidenceScore;
            const confColor =
              scoreVal === null
                ? "bg-[#94A3B8]"
                : scoreVal >= 80
                ? "bg-[#16A34A]"
                : scoreVal >= 60
                ? "bg-[#f59e0b]"
                : "bg-[#DC2626]";

            return (
              <div
                key={item.id}
                className="rounded-2xl border border-[#DCE8DC] bg-[#ffffff] p-5 flex flex-col lg:flex-row gap-5"
              >
                {/* Photo Thumbnail */}
                <div className="w-full lg:w-44 h-36 rounded-xl border border-[#EEF4EE] bg-[#f5f9f6] overflow-hidden shrink-0 flex items-center justify-center">
                  {item.imageDataUrl ? (
                    <img
                      src={item.imageDataUrl}
                      alt={`${item.identifiedCrop} leaf upload`}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="text-center p-3">
                      <Leaf className="w-6 h-6 text-[#0f4c29] mx-auto mb-1 opacity-70" />
                      <span className="text-[11px] text-[#64748B]">Symptom Text Scan</span>
                    </div>
                  )}
                </div>

                {/* Details */}
                <div className="flex-1 min-w-0 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#475569]">
                        <span className="font-semibold text-[#0f4c29]">{item.identifiedCrop}</span>
                        <span>·</span>
                        <span>{item.pathogenCategory}</span>
                        <span>·</span>
                        <span>Severity: {item.severityLevel}</span>
                      </div>
                      <h3 className="font-display text-lg font-bold text-[#0f172a] mt-0.5">
                        {item.agronomistOverrideTitle ? (
                          <>
                            {item.agronomistOverrideTitle}{" "}
                            <span className="text-xs font-normal text-[#64748B] line-through">
                              ({item.diagnosisTitle})
                            </span>
                          </>
                        ) : (
                          item.diagnosisTitle
                        )}
                      </h3>
                      <p className="text-xs text-[#64748B] mt-0.5">
                        Submitted by <strong className="text-[#334155]">{item.farmerName}</strong>
                        {item.farmerLocation ? ` (${item.farmerLocation})` : ""} ·{" "}
                        <span className="font-mono tabular-nums">
                          {new Date(item.createdAt).toLocaleString()}
                        </span>
                      </p>
                    </div>

                    <span
                      className={`text-xs font-semibold px-2.5 py-1 rounded-lg border shrink-0 ${
                        item.reviewStatus === "pending_review"
                          ? "bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]"
                          : item.reviewStatus === "overridden"
                          ? "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]"
                          : "bg-[#DCFCE7] text-[#166534] border-[#BBF7D0]"
                      }`}
                    >
                      {item.reviewStatus === "pending_review"
                        ? "Pending Agronomist Review"
                        : item.reviewStatus === "overridden"
                        ? "Agronomist Overridden"
                        : "Verified"}
                    </span>
                  </div>

                  {/* Confidence Score Bar */}
                  <div className="max-w-sm">
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-medium text-[#475569]">Gemini AI Confidence Score</span>
                      <span className="font-mono tabular-nums font-bold text-[#0f172a]">
                        {scoreVal !== null ? `${scoreVal}%` : "Unconfirmed"}
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-[#EEF4EE] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${confColor}`}
                        style={{ width: `${scoreVal ?? 0}%` }}
                      />
                    </div>
                  </div>

                  {item.symptoms && (
                    <p className="text-xs text-[#334155] bg-[#f5f9f6] px-3 py-2 rounded-xl border border-[#EEF4EE]">
                      <strong>Reported Symptoms:</strong> {item.symptoms}
                    </p>
                  )}

                  {item.agronomistNotes && !isOverriding && (
                    <p className="text-xs text-[#0f4c29] bg-[#F0FDF4] px-3 py-2 rounded-xl border border-[#BBF7D0]">
                      <strong>Agronomist Note ({item.reviewedByEmail || "Reviewer"}):</strong>{" "}
                      {item.agronomistNotes}
                    </p>
                  )}

                  {/* Override Form */}
                  {isOverriding ? (
                    <div className="pt-2 border-t border-[#EEF4EE] space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-semibold text-[#334155] mb-1">
                            Corrected Disease / Condition Title
                          </label>
                          <input
                            type="text"
                            value={overrideTitle}
                            onChange={(e) => setOverrideTitle(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[40px]"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-xs font-semibold text-[#334155] mb-1">
                              Confidence %
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={overrideConfidence}
                              onChange={(e) => setOverrideConfidence(e.target.value)}
                              className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono tabular-nums min-h-[40px]"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-[#334155] mb-1">
                              Severity
                            </label>
                            <select
                              value={overrideSeverity}
                              onChange={(e) => setOverrideSeverity(e.target.value)}
                              className="w-full px-2.5 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[40px]"
                            >
                              <option value="Low">Low</option>
                              <option value="Moderate">Moderate</option>
                              <option value="High">High</option>
                            </select>
                          </div>
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[#334155] mb-1">
                          Agronomist Field Guidance (visible to farmer)
                        </label>
                        <textarea
                          rows={2}
                          value={overrideNotes}
                          onChange={(e) => setOverrideNotes(e.target.value)}
                          placeholder="Enter specific dosage, spray timing, or field verification notes..."
                          className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => void handleSaveOverride(item)}
                          className="px-4 py-2 rounded-xl bg-[#0f4c29] text-white text-xs font-semibold min-h-[38px]"
                        >
                          {busyId === item.id ? "Saving..." : "Commit Agronomist Override"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setOverrideTargetId(null)}
                          className="px-4 py-2 rounded-xl border border-[#CBD8CB] text-xs font-medium text-[#475569] min-h-[38px]"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busyId === item.id || item.reviewStatus === "approved"}
                        onClick={() => void handleApprove(item)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] disabled:opacity-50 text-white text-xs font-semibold min-h-[38px]"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{item.reviewStatus === "approved" ? "Approved" : "Approve AI Diagnosis"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openOverride(item)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#f59e0b]/60 bg-[#FEF3C7]/40 hover:bg-[#FEF3C7] text-[#92400E] text-xs font-semibold min-h-[38px]"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Agronomist Override</span>
                      </button>
                      {item.severityLevel.toLowerCase().includes("high") && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#DC2626] ml-auto">
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>High Severity Case</span>
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

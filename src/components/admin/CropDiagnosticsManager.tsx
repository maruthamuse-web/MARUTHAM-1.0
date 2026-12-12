import { CheckCircle2, Edit3, Leaf, Microscope, Search, ShieldAlert } from "lucide-react";
import { useMemo, useState } from "react";
import { reviewCropDiagnosisInFirebase } from "../../services/adminRealtimeService";
import type { AuthUser, CropDiagnosisReview } from "../../types/marutham";
import { SmartImage } from "../SmartImage";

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
        confidenceScore: overrideConfidence ? Number(overrideConfidence) : null,
        severityLevel: overrideSeverity,
        agronomistNotes: overrideNotes.trim(),
        actor,
      });
      onNotice(`Saved agronomist override for ${item.farmerName}.`);
      setOverrideTargetId(null);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to save agronomist override.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#EEF4EE] pb-4">
        <div>
          <h2 className="font-display text-lg font-bold text-[#0F1F14]">
            Crop Doctor AI Review &amp; Agronomist Overrides
          </h2>
          <p className="text-xs sm:text-sm text-[#4B5E50]">
            Inspect farmer crop disease scans, verify AI confidence metrics, approve diagnoses, or submit expert corrections.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {(["all", "pending_review", "approved", "overridden"] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold capitalize transition-colors ${
                statusFilter === st
                  ? "bg-[#0f4c29] text-white"
                  : "bg-white border border-[#CBD8CB] text-[#334438] hover:bg-[#f5f9f6]"
              }`}
            >
              {st.replace("_", " ")} ({counts[st]})
            </button>
          ))}
        </div>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-[#5E7263] absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          placeholder="Search by crop, disease, farmer name, or district..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full pl-10 pr-4 py-3 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filtered.map((item) => {
          const isOverridden = item.reviewStatus === "overridden";
          const isApproved = item.reviewStatus === "approved";
          const isEditing = overrideTargetId === item.id;

          return (
            <div
              key={item.id}
              className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-4 shadow-sm flex flex-col justify-between"
            >
              <div className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#EAF5EC] text-[#14532D] text-[11px] font-semibold">
                      <Microscope className="w-3 h-3" />
                      <span>{item.identifiedCrop}</span>
                    </span>
                    <h3 className="font-display text-base font-bold text-[#0F1F14]">
                      {isOverridden ? item.agronomistOverrideTitle : item.diagnosisTitle}
                    </h3>
                  </div>

                  <span
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold uppercase tracking-wider ${
                      isApproved
                        ? "bg-[#F0FDF4] text-[#166534] border border-[#BBF7D0]"
                        : isOverridden
                          ? "bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A]"
                          : "bg-[#FEF2F2] text-[#991B1B] border border-[#FECACA]"
                    }`}
                  >
                    {item.reviewStatus.replace("_", " ")}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  {item.imageDataUrl ? (
                    <SmartImage
                      src={item.imageDataUrl}
                      alt={item.identifiedCrop}
                      className="w-20 h-20 rounded-xl object-cover border border-[#DCE8DC] shrink-0"
                    />
                  ) : (
                    <div className="w-20 h-20 rounded-xl bg-[#F5F9F6] border border-[#DCE8DC] flex items-center justify-center text-[#5E7263] shrink-0">
                      <Leaf className="w-6 h-6" />
                    </div>
                  )}
                  <div className="space-y-1 text-xs text-[#4B5E50] min-w-0">
                    <p className="font-semibold text-[#0F1F14]">{item.farmerName}</p>
                    <p>{item.farmerLocation}</p>
                    <p className="font-mono text-[#5E7263]">
                      AI Confidence: {item.confidenceScore !== null ? `${item.confidenceScore}%` : "N/A"} · Severity: {item.severityLevel}
                    </p>
                    <p className="text-[11px] text-[#64748B] italic line-clamp-2">
                      &ldquo;{item.symptoms}&rdquo;
                    </p>
                  </div>
                </div>

                {item.agronomistNotes && (
                  <div className="rounded-xl bg-[#F7FAF7] border border-[#E2ECE2] p-3 text-xs space-y-1">
                    <p className="font-semibold text-[#0F4C29]">Agronomist Notes / Override:</p>
                    <p className="text-[#334438]">{item.agronomistNotes}</p>
                    {item.reviewedByEmail && (
                      <p className="text-[10px] text-[#64748B]">Reviewed by: {item.reviewedByEmail}</p>
                    )}
                  </div>
                )}

                {isEditing ? (
                  <div className="rounded-xl border border-[#CBD8CB] bg-[#F7FAF7] p-4 space-y-3">
                    <p className="text-xs font-bold text-[#0F1F14]">Agronomist Correction Form</p>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#334438] mb-1">Corrected Diagnosis Title</label>
                      <input
                        type="text"
                        value={overrideTitle}
                        onChange={(e) => setOverrideTitle(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs bg-white"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-[#334438] mb-1">Confidence %</label>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={overrideConfidence}
                          onChange={(e) => setOverrideConfidence(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#334438] mb-1">Severity Level</label>
                        <select
                          value={overrideSeverity}
                          onChange={(e) => setOverrideSeverity(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs bg-white"
                        >
                          <option value="Low">Low</option>
                          <option value="Moderate">Moderate</option>
                          <option value="High">High</option>
                          <option value="Critical">Critical</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[#334438] mb-1">Agronomist Notes / Treatment Guidance</label>
                      <textarea
                        rows={2}
                        value={overrideNotes}
                        onChange={(e) => setOverrideNotes(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs bg-white"
                      />
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => void handleSaveOverride(item)}
                        className="px-4 py-2 rounded-xl bg-[#0f4c29] text-white text-xs font-semibold min-h-[38px]"
                      >
                        {busyId === item.id ? "Saving..." : "Save Override"}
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
                        <span>High Severity</span>
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="col-span-full rounded-2xl border border-[#DCE8DC] bg-white p-12 text-center text-sm text-[#5E7263]">
            No crop diagnosis reviews found matching current filter.
          </div>
        )}
      </div>
    </div>
  );
}

import { useState, type FormEvent } from "react";
import { AlertTriangle, Trash2, X } from "lucide-react";

interface AdminDeleteConfirmModalProps {
  open: boolean;
  title: string;
  sourceLabel: string;
  previewText: string;
  defaultReason?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => Promise<void> | void;
}

export function AdminDeleteConfirmModal({
  open,
  title,
  sourceLabel,
  previewText,
  defaultReason = "Removed by administrator during moderation review",
  busy = false,
  onCancel,
  onConfirm,
}: AdminDeleteConfirmModalProps) {
  const [reason, setReason] = useState(defaultReason);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await onConfirm(reason.trim() || defaultReason);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F1F14]/55 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl border border-[#FECACA] bg-white shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 bg-[#FEF2F2] border-b border-[#FECACA] flex items-center justify-between">
          <div className="flex items-center gap-2 text-[#991B1B]">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <h3 className="font-display text-base font-bold">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="p-1 rounded-lg text-[#991B1B] hover:bg-[#FEE2E2]"
            aria-label="Close delete confirmation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="rounded-xl border border-[#DCE8DC] bg-[#F7FAF7] p-3 space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#0f4c29]">{sourceLabel}</p>
            <p className="text-xs text-[#0F1F14] font-medium line-clamp-3">{previewText}</p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#334438] mb-1.5">
              Deletion / Moderation Reason (Recorded in Audit Log)
            </label>
            <input
              type="text"
              required
              maxLength={220}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-xs focus:outline-none focus:ring-2 focus:ring-[#DC2626]"
            />
          </div>

          <p className="text-[11px] text-[#5E7263]">
            This message will be moved to the recoverable Soft-Delete Archive in <strong>MARUTHAM Safety Centre</strong> with your Admin ID and timestamp recorded in the immutable audit log.
          </p>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="px-4 py-2 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#334438] hover:bg-[#F7FAF7]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold disabled:opacity-60"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{busy ? "Archiving & Deleting..." : "Confirm Soft Delete"}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

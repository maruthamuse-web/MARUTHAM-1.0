import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Eye,
  Filter,
  Lock,
  Send,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useAuth } from "../../context/AuthContext";
import { getDistrictsForState, INDIAN_STATES } from "../../data/indiaLocations";
import {
  formatNotificationDateTime,
  getNotificationCategoryMeta,
  NOTIFICATION_CATEGORIES,
  normalizeNotificationCategory,
} from "../../services/notificationCatalog";
import {
  deleteAdminNotificationFromFirebase,
  publishNotificationFromAdmin,
  subscribeAllNotificationsForAdmin,
} from "../../services/notificationService";
import type {
  NotificationCategory,
  NotificationItem,
  NotificationPriority,
} from "../../types/marutham";
import { apiFetch } from "../../services/apiClient";
import { NotificationCategoryIcon } from "../NotificationBell";
import { AdminDeleteConfirmModal } from "./AdminDeleteConfirmModal";

const ACTION_ROUTE_PRESETS = [
  { label: "Notifications Inbox", path: "/notifications" },
  { label: "Government Schemes", path: "/schemes" },
  { label: "AI Crop Doctor", path: "/crop-doctor" },
  { label: "Smart Weather", path: "/weather" },
  { label: "Smart Crop Calendar", path: "/crop-calendar" },
  { label: "Agri Marketplace", path: "/marketplace" },
  { label: "Crop Library", path: "/crop-library" },
  { label: "Pest & Weed Library", path: "/pest-library" },
  { label: "Smart Irrigation", path: "/smart-irrigation" },
  { label: "Mandi Price Intelligence", path: "/mandi-prices" },
  { label: "Farmer Community", path: "/community" },
];

const FARMER_CATEGORIES = [
  "All",
  "Small & Marginal Farmer",
  "Medium / Semi-Medium Farmer",
  "Large / Commercial Farmer",
  "Tenant / Sharecropper",
  "Women Farmer / SHG",
  "Organic / Natural Farming",
];

export function AdminNotificationsManager() {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<NotificationItem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // History filters
  const [historyFilter, setHistoryFilter] = useState<string>("all");
  const [historySearch, setHistorySearch] = useState("");

  // Form state
  const [targetState, setTargetState] = useState("All");
  const [targetDistrict, setTargetDistrict] = useState("All");
  const [targetCrop, setTargetCrop] = useState("");
  const [targetFarmerCategory, setTargetFarmerCategory] = useState("All");
  const [category, setCategory] = useState<NotificationCategory>("general_announcement");
  const [priority, setPriority] = useState<NotificationPriority>("normal");
  const [actionPath, setActionPath] = useState("/notifications");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const unsub = subscribeAllNotificationsForAdmin(
      (items) => {
        setNotifications(items);
        setLoading(false);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  const availableDistricts = useMemo(
    () => (targetState !== "All" ? getDistrictsForState(targetState) : []),
    [targetState]
  );

  const selectedMeta = useMemo(() => getNotificationCategoryMeta(category), [category]);

  const handleCategoryChange = (nextCategory: NotificationCategory) => {
    setCategory(nextCategory);
    const meta = getNotificationCategoryMeta(nextCategory);
    setActionPath(meta.defaultActionPath);
    if (meta.safetyCritical && priority === "normal") {
      setPriority("high");
    }
  };

  const handlePublish = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) return;
    setPublishing(true);
    setError(null);
    setNotice(null);
    try {
      await publishNotificationFromAdmin(
        {
          targetState,
          targetDistrict,
          targetCrop: targetCrop.trim() || "All",
          targetFarmerCategory,
          category,
          priority,
          actionPath: actionPath.trim() || selectedMeta.defaultActionPath,
          title: title.trim(),
          message: message.trim(),
          relatedContentType: "admin_custom_broadcast",
        },
        user
      );
      setNotice(
        `Notification "${title.trim()}" published live to ${
          targetState === "All" ? "All India" : `${targetDistrict}, ${targetState}`
        }.`
      );
      setTitle("");
      setMessage("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to publish notification.");
    } finally {
      setPublishing(false);
    }
  };

  const handleConfirmDelete = async (reason: string) => {
    if (!deleteTarget) return;
    setDeletingId(deleteTarget.id);
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/console/messages/soft-delete", {
        method: "POST",
        body: JSON.stringify({
          sourceModule: "notifications",
          originalId: deleteTarget.id,
          titleOrPreview: deleteTarget.title,
          authorName: deleteTarget.createdByEmail || "Admin",
          payloadSnapshot: deleteTarget,
          deletionReason: reason,
        }),
      });
      await deleteAdminNotificationFromFirebase(deleteTarget.id);
      setDeleteTarget(null);
      setNotice("Notification archived cleanly in Safety Centre and withdrawn from farmer feeds.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to archive & delete notification.");
    } finally {
      setDeletingId(null);
    }
  };

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return notifications.filter((item) => {
      if (
        historyFilter !== "all" &&
        normalizeNotificationCategory(item.category) !== historyFilter
      ) {
        return false;
      }
      if (q) {
        const hay = `${item.title} ${item.message} ${item.targetState} ${item.targetDistrict} ${item.targetCrop || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [notifications, historyFilter, historySearch]);

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-xs sm:text-sm text-[#991B1B] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 text-xs sm:text-sm text-[#166534] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Composer + Live Preview Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <form
          onSubmit={handlePublish}
          className="xl:col-span-7 rounded-2xl border border-[#DCE8DC] bg-white p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center gap-2 border-b border-[#EEF4EE] pb-3.5">
            <Bell className="w-5 h-5 text-[#16A34A]" />
            <div>
              <h2 className="font-display text-base sm:text-lg font-bold text-[#0F1F14]">
                Send Real-Time Farmer Notification
              </h2>
              <p className="text-xs text-[#4B5E50]">
                Publish instant broadcasts to all farmers or target specific states, districts, crops, or farmer categories.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#334438] mb-1">
                Notification Category
              </label>
              <select
                value={normalizeNotificationCategory(category)}
                onChange={(e) => handleCategoryChange(e.target.value as NotificationCategory)}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs sm:text-sm bg-white min-h-[42px]"
              >
                {NOTIFICATION_CATEGORIES.map((cat) => (
                  <option key={cat.key} value={cat.key}>
                    {cat.label}
                    {cat.safetyCritical ? " (Safety Critical)" : ""}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#334438] mb-1">
                Priority Level
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as NotificationPriority)}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs sm:text-sm bg-white min-h-[42px]"
              >
                <option value="normal">Normal Advisory</option>
                <option value="high">High Priority Alert</option>
                <option value="critical">Critical / Emergency Warning</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#334438] mb-1">
                Target State / UT
              </label>
              <select
                value={targetState}
                onChange={(e) => {
                  setTargetState(e.target.value);
                  setTargetDistrict("All");
                }}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[40px]"
              >
                <option value="All">All India</option>
                {INDIAN_STATES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#334438] mb-1">
                Target District
              </label>
              <select
                value={targetDistrict}
                onChange={(e) => setTargetDistrict(e.target.value)}
                disabled={targetState === "All"}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[40px] disabled:opacity-60"
              >
                <option value="All">All Districts</option>
                {availableDistricts.map((d) => (
                  <option key={d.name} value={d.name}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#334438] mb-1">
                Target Crop (Optional)
              </label>
              <input
                type="text"
                value={targetCrop}
                onChange={(e) => setTargetCrop(e.target.value)}
                placeholder="All or e.g. Paddy"
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs min-h-[40px]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#334438] mb-1">
                Farmer Segment
              </label>
              <select
                value={targetFarmerCategory}
                onChange={(e) => setTargetFarmerCategory(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[40px]"
              >
                {FARMER_CATEGORIES.map((seg) => (
                  <option key={seg} value={seg}>
                    {seg === "All" ? "All Farmers" : seg}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-[#334438] mb-1">
                Related Module Quick Pick
              </label>
              <select
                value={
                  ACTION_ROUTE_PRESETS.some((p) => p.path === actionPath) ? actionPath : ""
                }
                onChange={(e) => {
                  if (e.target.value) setActionPath(e.target.value);
                }}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[40px]"
              >
                <option value="">Custom route below...</option>
                {ACTION_ROUTE_PRESETS.map((p) => (
                  <option key={p.path} value={p.path}>
                    {p.label} ({p.path})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#334438] mb-1">
                Destination Route
              </label>
              <input
                type="text"
                value={actionPath}
                onChange={(e) => setActionPath(e.target.value)}
                placeholder="/schemes or /crop-doctor"
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs font-mono min-h-[40px]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[#334438] mb-1">
              Notification Headline *
            </label>
            <input
              type="text"
              required
              maxLength={180}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Heavy Rain Warning: Protect Harvested Paddy in Cauvery Delta"
              className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-[#334438] mb-1">
              Message Body *
            </label>
            <textarea
              required
              rows={3}
              maxLength={1200}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write clear, actionable instructions for farmers..."
              className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-[11px] text-[#5E7263] flex items-center gap-1.5">
              {selectedMeta.safetyCritical && <Lock className="w-3.5 h-3.5 text-[#DC2626]" />}
              <span>
                {selectedMeta.safetyCritical
                  ? "Safety-critical category: bypasses non-essential mute preferences."
                  : "Delivered immediately to subscribed farmers matching target filters."}
              </span>
            </span>
            <button
              type="submit"
              disabled={publishing}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-xs sm:text-sm font-semibold min-h-[42px] disabled:opacity-60"
            >
              <Send className="w-4 h-4" />
              <span>{publishing ? "Publishing..." : "Publish Notification"}</span>
            </button>
          </div>
        </form>

        {/* Live Preview Panel */}
        <div className="xl:col-span-5 space-y-4">
          <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#EEF4EE] pb-3">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-[#16A34A]" />
                <h3 className="font-display text-sm sm:text-base font-bold text-[#0F1F14]">
                  Live Farmer Preview
                </h3>
              </div>
              <span className="text-[11px] text-[#5E7263]">Real-time render</span>
            </div>

            <div className="rounded-2xl border border-[#86EFAC] bg-[#F0FDF4] p-4 space-y-2.5 shadow-sm">
              <div className="flex items-start gap-3">
                <div
                  className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${selectedMeta.badgeClass}`}
                >
                  <NotificationCategoryIcon category={category} className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold border ${selectedMeta.badgeClass}`}
                    >
                      {selectedMeta.label}
                    </span>
                    {priority !== "normal" && (
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                          priority === "critical"
                            ? "bg-[#DC2626] text-white"
                            : "bg-[#F59E0B] text-[#0F172A]"
                        }`}
                      >
                        {priority}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#FEE2E2] text-[#B91C1C] text-[10px] font-bold">
                      Unread
                    </span>
                  </div>

                  <p className="font-display text-sm font-bold text-[#0F1F14] break-words">
                    {title.trim() || "Notification headline appears here"}
                  </p>
                  <p className="text-xs text-[#334438] leading-relaxed break-words">
                    {message.trim() ||
                      "Actionable guidance for farmers will display in the Notification Bell dropdown and Farmer Notification Centre."}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-[10px] text-[#5E7263]">
                    <span>
                      Target: {targetState === "All" ? "All India" : targetState}
                      {targetDistrict !== "All" ? ` • ${targetDistrict}` : ""}
                    </span>
                    {targetCrop.trim() && <span>• Crop: {targetCrop.trim()}</span>}
                    {targetFarmerCategory !== "All" && <span>• {targetFarmerCategory}</span>}
                    <span>• Route: {actionPath || "/notifications"}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[#E2ECE2] bg-[#FAFDFA] p-3.5 text-xs text-[#4B5E50] space-y-1">
              <p className="font-semibold text-[#0F1F14]">Automatic Content Triggers Active</p>
              <p className="text-[11px] leading-relaxed">
                Marutham automatically notifies farmers whenever admins add or verify schemes, crop advisories, datasets, crop calendars, marketplace products, pest/disease outbreaks, or specialist Q&amp;A responses.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Published Notifications History & Delivery Stats */}
      <section className="rounded-2xl border border-[#DCE8DC] bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-[#EEF4EE] pb-3.5">
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-[#0F1F14]">
              Broadcast History &amp; Read Analytics ({notifications.length})
            </h2>
            <p className="text-xs text-[#4B5E50]">
              Track live farmer read counts across custom and automated notifications, or withdraw outdated notices.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={historySearch}
              onChange={(e) => setHistorySearch(e.target.value)}
              placeholder="Search broadcasts..."
              className="px-3 py-1.5 rounded-xl border border-[#CBD8CB] text-xs min-w-[180px]"
            />
            <div className="flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-[#5E7263]" />
              <select
                value={historyFilter}
                onChange={(e) => setHistoryFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl border border-[#CBD8CB] text-xs bg-white"
              >
                <option value="all">All Categories</option>
                {NOTIFICATION_CATEGORIES.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {loading ? (
          <p className="text-xs text-[#5E7263] py-6">Loading notifications history...</p>
        ) : filteredHistory.length === 0 ? (
          <p className="text-xs text-[#5E7263] py-6">
            No notifications match the current filters.
          </p>
        ) : (
          <div className="divide-y divide-[#EEF4EE]">
            {filteredHistory.map((item) => {
              const meta = getNotificationCategoryMeta(item.category);
              const { dateLabel, timeLabel, relativeLabel } = formatNotificationDateTime(
                item.createdAt
              );
              return (
                <div
                  key={item.id}
                  className="py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border ${meta.badgeClass}`}
                      >
                        {meta.shortLabel}
                      </span>
                      <span className="text-[11px] font-semibold text-[#14532D]">
                        {item.targetState === "All" ? "All India" : item.targetState}
                        {item.targetDistrict && item.targetDistrict !== "All"
                          ? ` • ${item.targetDistrict}`
                          : ""}
                      </span>
                      {item.targetCrop && item.targetCrop !== "All" && (
                        <span className="text-[11px] text-[#5E7263]">
                          Crop: {item.targetCrop}
                        </span>
                      )}
                      <span className="text-[10px] font-mono text-[#64748B] tabular-nums">
                        {item.readByUids.length} read{item.readByUids.length === 1 ? "" : "s"}
                      </span>
                    </div>

                    <p className="text-xs sm:text-sm font-bold text-[#0F1F14]">{item.title}</p>
                    <p className="text-xs text-[#4B5E50] line-clamp-2">{item.message}</p>
                    <p className="text-[10px] text-[#64748B] tabular-nums">
                      {dateLabel}
                      {timeLabel ? ` • ${timeLabel}` : ""} ({relativeLabel})
                      {item.createdByEmail ? ` • By ${item.createdByEmail}` : ""}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={deletingId === item.id}
                      onClick={() => setDeleteTarget(item)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#FECACA] text-[#991B1B] hover:bg-[#FEF2F2] text-xs font-semibold disabled:opacity-60"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{deletingId === item.id ? "Deleting..." : "Delete"}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <AdminDeleteConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Farmer Broadcast Message"
        sourceLabel="Farmer Notification"
        previewText={deleteTarget ? `${deleteTarget.title} — ${deleteTarget.message}` : ""}
        busy={Boolean(deletingId)}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}

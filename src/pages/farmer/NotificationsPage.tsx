import {
  Bell,
  BellOff,
  BellRing,
  CheckCheck,
  CheckCircle2,
  ExternalLink,
  Filter,
  Lock,
  Search,
  Settings2,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import { DEMO_NOTIFICATIONS } from "../../data/publicDemoData";
import {
  formatNotificationDateTime,
  getNotificationCategoryMeta,
  NOTIFICATION_CATEGORIES,
  normalizeNotificationCategory,
  type CanonicalNotificationCategory,
} from "../../services/notificationCatalog";
import {
  deleteUserNotification,
  disableBrowserPushNotifications,
  enableBrowserPushNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  saveNotificationPreferences,
  subscribeFarmerNotifications,
  subscribeNotificationPreferences,
  subscribePushSubscriptionStatus,
} from "../../services/notificationService";
import type {
  NotificationItem,
  NotificationPreference,
  PushSubscriptionRecord,
} from "../../types/marutham";
import type { CommunityNotificationPreferences } from "../../types/community";
import {
  fetchMyCommunityNotifications,
  updateCommunityNotificationPreferences,
} from "../../services/communityService";
import { NotificationCategoryIcon } from "../../components/NotificationBell";
import { PWAInstallButton } from "../../components/PWAInstallButton";

type ActiveTab = "inbox" | "preferences";
type ReadFilter = "all" | "unread" | "read";

export function NotificationsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { t } = useLanguage();
  const isPublicDemo = !user;

  const [activeTab, setActiveTab] = useState<ActiveTab>("inbox");
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [demoReadIds, setDemoReadIds] = useState<string[]>([]);
  const [prefs, setPrefs] = useState<NotificationPreference>({
    ownerUid: user?.id || "",
    nonEssentialEnabled: true,
    marketplaceUpdatesEnabled: true,
    disabledCategories: [],
    updatedAt: new Date().toISOString(),
  });
  const [pushRecord, setPushRecord] = useState<PushSubscriptionRecord | null>(null);
  const [communityPrefs, setCommunityPrefs] = useState<CommunityNotificationPreferences | null>(null);
  const [savingCommunityPref, setSavingCommunityPref] = useState(false);

  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [readFilter, setReadFilter] = useState<ReadFilter>("all");
  const [searchText, setSearchText] = useState("");
  const [busyAll, setBusyAll] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsubNotifs = subscribeFarmerNotifications(
      {
        uid: user?.id || null,
        state: user?.state || "",
        district: user?.district || "",
        mainCrops: user?.mainCrops || [],
        farmerCategory: user?.farmerCategory || "",
      },
      (items) => {
        if (!user?.id && items.length === 0) {
          setNotifications(DEMO_NOTIFICATIONS);
        } else if (!user?.id) {
          setNotifications([...items, ...DEMO_NOTIFICATIONS]);
        } else {
          setNotifications(items);
        }
      }
    );
    const unsubPrefs = subscribeNotificationPreferences(user?.id, setPrefs);
    const unsubPush = subscribePushSubscriptionStatus(user?.id, setPushRecord);
    let active = true;
    if (user?.id) {
      void fetchMyCommunityNotifications()
        .then((res) => {
          if (active && res?.preferences) {
            setCommunityPrefs(res.preferences);
          }
        })
        .catch(() => {});
    }
    return () => {
      active = false;
      unsubNotifs();
      unsubPrefs();
      unsubPush();
    };
  }, [user]);

  const effectiveNotifications = useMemo(
    () =>
      notifications.map((n) =>
        demoReadIds.includes(n.id) ? { ...n, isRead: true } : n
      ),
    [notifications, demoReadIds]
  );

  const unreadCount = useMemo(
    () =>
      effectiveNotifications.filter(
        (n) => !n.isRead && !(user?.id ? n.readByUids.includes(user.id) : false)
      ).length,
    [effectiveNotifications, user?.id]
  );

  const filteredNotifications = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return effectiveNotifications.filter((item) => {
      const canonical = normalizeNotificationCategory(item.category);
      if (categoryFilter !== "all" && canonical !== categoryFilter) {
        return false;
      }
      const isRead = Boolean(
        item.isRead || (user?.id ? item.readByUids.includes(user.id) : false)
      );
      if (readFilter === "unread" && isRead) return false;
      if (readFilter === "read" && !isRead) return false;

      if (q) {
        const haystack =
          `${item.title} ${item.message} ${item.targetState} ${item.targetDistrict} ${item.targetCrop || ""}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [effectiveNotifications, categoryFilter, readFilter, searchText, user?.id]);

  const handleOpenNotification = async (item: NotificationItem) => {
    if (user?.id && !item.isRead && !item.readByUids.includes(user.id)) {
      await markNotificationRead(item, user.id);
    } else if (isPublicDemo) {
      setDemoReadIds((prev) => Array.from(new Set([...prev, item.id])));
    }
    if (item.actionPath && item.actionPath !== "/notifications") {
      navigate(item.actionPath);
    }
  };

  const handleMarkAllRead = async () => {
    if (isPublicDemo) {
      setDemoReadIds(effectiveNotifications.map((n) => n.id));
      setNotice("Simulated marking all demo alerts read in your browser.");
      return;
    }
    if (!user?.id) return;
    setBusyAll(true);
    setNotice(null);
    try {
      await markAllNotificationsRead(notifications, user.id);
      setNotice("All visible notifications marked as read.");
    } finally {
      setBusyAll(false);
    }
  };

  const handleSavePrefs = async (next: Omit<NotificationPreference, "ownerUid" | "updatedAt">) => {
    if (isPublicDemo) {
      setPrefs((prev) => ({ ...prev, ...next, updatedAt: new Date().toISOString() }));
      setNotice("Previewed notification preference toggle locally (Sign in to persist preferences).");
      return;
    }
    if (!user?.id) return;
    setSavingPrefs(true);
    setError(null);
    setNotice(null);
    try {
      await saveNotificationPreferences(user.id, next);
      setNotice("Notification preferences saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save preferences.");
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleToggleOptionalCategory = (catKey: CanonicalNotificationCategory) => {
    const disabledSet = new Set(
      prefs.disabledCategories.map((c) => normalizeNotificationCategory(c))
    );
    if (disabledSet.has(catKey)) {
      disabledSet.delete(catKey);
    } else {
      disabledSet.add(catKey);
    }
    void handleSavePrefs({
      nonEssentialEnabled: prefs.nonEssentialEnabled,
      marketplaceUpdatesEnabled:
        catKey === "marketplace_updates"
          ? !disabledSet.has("marketplace_updates")
          : prefs.marketplaceUpdatesEnabled,
      disabledCategories: Array.from(disabledSet),
    });
  };

  const handleEnableBrowserPush = async () => {
    if (!user?.id) return;
    setPushBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await enableBrowserPushNotifications(user.id);
      setNotice(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not enable push alerts.");
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisableBrowserPush = async () => {
    if (!user?.id) return;
    setPushBusy(true);
    setError(null);
    setNotice(null);
    try {
      await disableBrowserPushNotifications(user.id);
      setNotice("Browser push notifications paused.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to pause push alerts.");
    } finally {
      setPushBusy(false);
    }
  };

  const handleToggleCommunityPref = async (
    key: keyof Pick<
      CommunityNotificationPreferences,
      | "postLikes"
      | "postComments"
      | "commentReplies"
      | "directMessages"
      | "mentions"
      | "groupActivity"
      | "followedDiscussions"
      | "adminNotices"
      | "browserPushEnabled"
    >,
    nextValue: boolean
  ) => {
    if (!communityPrefs) return;
    setSavingCommunityPref(true);
    setError(null);
    setNotice(null);
    try {
      const res = await updateCommunityNotificationPreferences({ [key]: nextValue });
      setCommunityPrefs(res.preferences);
      setNotice("Community alert preference updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update community preference.");
    } finally {
      setSavingCommunityPref(false);
    }
  };

  const browserPermission =
    typeof window !== "undefined" && "Notification" in window
      ? window.Notification.permission
      : "unsupported";

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Header Banner */}
      <section className="rounded-2xl border border-[#DCE8DC] bg-white p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] flex items-center justify-center text-[#14532D]">
              <Bell className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-bold text-[#0F1F14]">
                {t("notifications.pageTitle")}
              </h1>
              <p className="text-xs sm:text-sm text-[#4B5E50]">
                {t("notifications.pageSubtitle")}
                {user?.district ? ` (${user.district}, ${user.state})` : ""}
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("inbox")}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition-colors min-h-[40px] ${
              activeTab === "inbox"
                ? "bg-[#14532D] text-white"
                : "border border-[#CBD8CB] bg-white text-[#14532D] hover:bg-[#F4F9F4]"
            }`}
          >
            <BellRing className="w-4 h-4" />
            <span>Inbox</span>
            {unreadCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-[#DC2626] text-white text-[10px] font-bold tabular-nums">
                {unreadCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("preferences")}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition-colors min-h-[40px] ${
              activeTab === "preferences"
                ? "bg-[#14532D] text-white"
                : "border border-[#CBD8CB] bg-white text-[#14532D] hover:bg-[#F4F9F4]"
            }`}
          >
            <Settings2 className="w-4 h-4" />
            <span>Preferences &amp; Push Alerts</span>
          </button>
        </div>
      </section>

      {error && (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-xs sm:text-sm text-[#991B1B]">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 text-xs sm:text-sm text-[#166534]">
          {notice}
        </div>
      )}

      {activeTab === "inbox" ? (
        <section className="space-y-4">
          {/* Controls bar */}
          <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search className="w-4 h-4 text-[#5E7263] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Search alerts, schemes, crops..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#CBD8CB] text-xs sm:text-sm bg-[#FAFDFA]"
                />
              </div>

              <div className="flex items-center gap-1.5">
                <Filter className="w-4 h-4 text-[#5E7263]" />
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  aria-label="Filter by notification category"
                  className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs font-medium bg-white"
                >
                  <option value="all">{t("notifications.allCategories")} ({notifications.length})</option>
                  {NOTIFICATION_CATEGORIES.map((cat) => (
                    <option key={cat.key} value={cat.key}>
                      {cat.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="inline-flex rounded-xl border border-[#CBD8CB] overflow-hidden text-xs font-semibold">
                {(["all", "unread", "read"] as ReadFilter[]).map((rf) => (
                  <button
                    key={rf}
                    type="button"
                    onClick={() => setReadFilter(rf)}
                    className={`px-3 py-2 capitalize transition-colors ${
                      readFilter === rf
                        ? "bg-[#14532D] text-white"
                        : "bg-white text-[#334438] hover:bg-[#F4F9F4]"
                    }`}
                  >
                    {rf === "all" ? t("common.all") : rf}
                  </button>
                ))}
              </div>
            </div>

            {(user?.id || isPublicDemo) && unreadCount > 0 && (
              <button
                type="button"
                disabled={busyAll}
                onClick={() => void handleMarkAllRead()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold min-h-[38px]"
              >
                <CheckCheck className="w-4 h-4" />
                <span>{t("notifications.markAllRead")} ({unreadCount})</span>
              </button>
            )}
          </div>

          {/* Feed list */}
          {filteredNotifications.length === 0 ? (
            <div className="rounded-2xl border border-[#DCE8DC] bg-white p-10 text-center space-y-2">
              <BellOff className="w-8 h-8 mx-auto text-[#5E7263]" />
              <h2 className="font-display text-base font-bold text-[#0F1F14]">
                {t("notifications.empty")}
              </h2>
              <p className="text-xs sm:text-sm text-[#4B5E50] max-w-md mx-auto">
                Try clearing your category or search filters. When administrators publish new advisories, schemes, or alerts, they appear here automatically.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredNotifications.map((item) => {
                const isRead = Boolean(
                  item.isRead || (user?.id ? item.readByUids.includes(user.id) : false)
                );
                const meta = getNotificationCategoryMeta(item.category);
                const { dateLabel, timeLabel, relativeLabel } = formatNotificationDateTime(
                  item.createdAt
                );

                return (
                  <article
                    key={item.id}
                    className={`rounded-2xl border p-4 sm:p-5 transition-colors ${
                      isRead
                        ? "border-[#E2ECE2] bg-white"
                        : "border-[#86EFAC] bg-[#F0FDF4] shadow-sm"
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                      <div className="flex items-start gap-3">
                        <div
                          className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${meta.badgeClass}`}
                        >
                          <NotificationCategoryIcon category={item.category} className="w-5 h-5" />
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border ${meta.badgeClass}`}
                            >
                              {meta.label}
                            </span>
                            {item.priority === "critical" && (
                              <span className="px-2 py-0.5 rounded-md bg-[#DC2626] text-white text-[10px] font-bold uppercase">
                                Critical Alert
                              </span>
                            )}
                            {!isRead && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FEE2E2] text-[#B91C1C] text-[10px] font-bold">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#DC2626]" />
                                Unread
                              </span>
                            )}
                            <span className="text-[11px] text-[#5E7263]">
                              {item.targetState === "All" ? "All India" : item.targetState}
                              {item.targetDistrict && item.targetDistrict !== "All"
                                ? ` • ${item.targetDistrict}`
                                : ""}
                              {item.targetCrop && item.targetCrop !== "All"
                                ? ` • Crop: ${item.targetCrop}`
                                : ""}
                            </span>
                          </div>

                          <h2 className="font-display text-sm sm:text-base font-bold text-[#0F1F14]">
                            {item.title}
                          </h2>
                          <p className="text-xs sm:text-sm text-[#334438] leading-relaxed">
                            {item.message}
                          </p>
                          <p className="text-[11px] text-[#64748B] tabular-nums">
                            {dateLabel}
                            {timeLabel ? ` at ${timeLabel}` : ""} ({relativeLabel})
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap sm:flex-col items-center sm:items-end gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleOpenNotification(item)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-xs font-semibold min-h-[36px]"
                        >
                          <span>Open Module</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>

                        <div className="flex items-center gap-1.5">
                          {user?.id && !isRead && (
                            <button
                              type="button"
                              onClick={() => void markNotificationRead(item, user.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#CBD8CB] bg-white hover:bg-[#EAF5EC] text-[#14532D] text-xs font-semibold"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Mark Read</span>
                            </button>
                          )}
                          {user?.id && (
                            <button
                              type="button"
                              onClick={() => void deleteUserNotification(item, user.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#FECACA] bg-white hover:bg-[#FEF2F2] text-[#991B1B] text-xs font-semibold"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>{t("common.delete")}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        /* PREFERENCES & BROWSER PUSH SECTION */
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 rounded-2xl border border-[#DCE8DC] bg-white p-5 sm:p-6 space-y-5">
            <div className="border-b border-[#EEF4EE] pb-3.5">
              <h2 className="font-display text-lg font-bold text-[#0F1F14]">
                Category Preferences
              </h2>
              <p className="text-xs text-[#4B5E50]">
                Control promotional and optional announcements. Life-safety, severe weather, disease, pest, and irrigation alerts remain permanently enabled for farm protection.
              </p>
            </div>

            {/* Global optional switches */}
            <div className="space-y-3">
              <label className="flex items-center justify-between gap-4 p-3.5 rounded-xl border border-[#DCE8DC] bg-[#FAFDFA] cursor-pointer">
                <div>
                  <p className="text-sm font-bold text-[#0F1F14]">
                    Non-Essential Platform Announcements
                  </p>
                  <p className="text-xs text-[#4B5E50]">
                    Receive general news, new guides, crop calendar tips, and scheme updates.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.nonEssentialEnabled}
                  disabled={savingPrefs}
                  onChange={(e) =>
                    void handleSavePrefs({
                      nonEssentialEnabled: e.target.checked,
                      marketplaceUpdatesEnabled: prefs.marketplaceUpdatesEnabled,
                      disabledCategories: prefs.disabledCategories,
                    })
                  }
                  className="w-5 h-5 accent-[#14532D]"
                />
              </label>

              <label className="flex items-center justify-between gap-4 p-3.5 rounded-xl border border-[#DCE8DC] bg-[#FAFDFA] cursor-pointer">
                <div>
                  <p className="text-sm font-bold text-[#0F1F14]">
                    Marketplace Offers &amp; New Product Alerts
                  </p>
                  <p className="text-xs text-[#4B5E50]">
                    Receive notifications about new verified Agri Marketplace listings and seasonal deals.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.marketplaceUpdatesEnabled}
                  disabled={savingPrefs}
                  onChange={(e) =>
                    void handleSavePrefs({
                      nonEssentialEnabled: prefs.nonEssentialEnabled,
                      marketplaceUpdatesEnabled: e.target.checked,
                      disabledCategories: prefs.disabledCategories,
                    })
                  }
                  className="w-5 h-5 accent-[#14532D]"
                />
              </label>
            </div>

            {/* Individual category breakdown */}
            <div className="space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#5E7263]">
                All {NOTIFICATION_CATEGORIES.length} Notification Categories
              </h3>
              <div className="space-y-2">
                {NOTIFICATION_CATEGORIES.map((cat) => {
                  const disabledSet = new Set(
                    prefs.disabledCategories.map((c) => normalizeNotificationCategory(c))
                  );
                  const isEnabled = cat.safetyCritical
                    ? true
                    : cat.key === "marketplace_updates"
                    ? prefs.marketplaceUpdatesEnabled && !disabledSet.has(cat.key)
                    : prefs.nonEssentialEnabled && !disabledSet.has(cat.key);

                  return (
                    <div
                      key={cat.key}
                      className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                        cat.safetyCritical
                          ? "border-[#FECACA]/70 bg-[#FEF2F2]/40"
                          : "border-[#E2ECE2] bg-white"
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <div
                          className={`mt-0.5 w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${cat.badgeClass}`}
                        >
                          <NotificationCategoryIcon category={cat.key} className="w-4 h-4" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="text-xs sm:text-sm font-bold text-[#0F1F14]">
                              {cat.label}
                            </p>
                            {cat.safetyCritical && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#FEE2E2] text-[#991B1B] text-[10px] font-bold">
                                <Lock className="w-2.5 h-2.5" />
                                Always On (Safety Critical)
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#4B5E50]">{cat.description}</p>
                        </div>
                      </div>

                      {cat.safetyCritical ? (
                        <ShieldAlert className="w-5 h-5 text-[#DC2626] shrink-0" />
                      ) : (
                        <input
                          type="checkbox"
                          checked={isEnabled}
                          disabled={savingPrefs || !prefs.nonEssentialEnabled}
                          onChange={() => handleToggleOptionalCategory(cat.key)}
                          aria-label={`Toggle ${cat.label}`}
                          className="w-4 h-4 accent-[#14532D] shrink-0"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Browser Push & App Install Readiness Panel */}
          <div className="lg:col-span-5 space-y-4">
            <PWAInstallButton variant="card" />
            <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2.5 border-b border-[#EEF4EE] pb-3.5">
                <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] flex items-center justify-center text-[#1D4ED8]">
                  <BellRing className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-[#0F1F14]">
                    Browser &amp; PWA Push Opt-In
                  </h2>
                  <p className="text-xs text-[#4B5E50]">
                    Explicit browser alert permission for urgent farm warnings.
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-[#E2ECE2] bg-[#FAFDFA] p-3.5 space-y-1.5 text-xs">
                <p>
                  <span className="font-semibold text-[#0F1F14]">Browser Permission:</span>{" "}
                  <span className="font-mono uppercase text-[#14532D]">{browserPermission}</span>
                </p>
                <p>
                  <span className="font-semibold text-[#0F1F14]">Account Push Preference:</span>{" "}
                  <span className="font-semibold text-[#166534]">
                    {pushRecord?.enabled ? "Opted In" : "Not Enabled"}
                  </span>
                </p>
                <p className="text-[11px] text-[#5E7263] leading-relaxed pt-1">
                  Real-time in-app notifications work immediately whenever Marutham is open. Background Web Push notifications deliver even when the tab is closed once server VAPID push keys are configured.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={pushBusy || browserPermission === "unsupported"}
                  onClick={() => void handleEnableBrowserPush()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-xs font-semibold min-h-[40px] disabled:opacity-60"
                >
                  <BellRing className="w-4 h-4" />
                  <span>{pushRecord?.enabled ? "Refresh Push Permission" : "Enable Browser Alerts"}</span>
                </button>
                {pushRecord?.enabled && (
                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={() => void handleDisableBrowserPush()}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#FECACA] text-[#991B1B] hover:bg-[#FEF2F2] text-xs font-semibold min-h-[40px]"
                  >
                    <BellOff className="w-4 h-4" />
                    <span>Pause</span>
                  </button>
                )}
              </div>
            </div>

            {communityPrefs && (
              <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 sm:p-6 space-y-4">
                <div className="border-b border-[#EEF4EE] pb-3">
                  <h2 className="font-display text-base font-bold text-[#0F1F14]">
                    Community &amp; Messaging Alerts
                  </h2>
                  <p className="text-xs text-[#4B5E50]">
                    Fine-tune real-time notifications for farmer posts, replies, direct messages, and groups.
                  </p>
                </div>

                <div className="space-y-2">
                  {(
                    [
                      ["postLikes", "Post Likes & Reactions", "Notify when farmers react to your posts"],
                      ["postComments", "Comments on Posts", "Notify when someone comments on your post"],
                      ["commentReplies", "Nested Comment Replies", "Notify when someone replies to your comment"],
                      ["directMessages", "Direct Farmer Messages", "Real-time alerts for private 1-on-1 messages"],
                      ["mentions", "@Mentions", "Notify when a farmer mentions your name"],
                      ["groupActivity", "Group Invites & Announcements", "Alerts from joined farming communities"],
                      ["followedDiscussions", "Followed Discussions", "Updates from discussions you participate in"],
                      ["adminNotices", "Admin Community Notices", "Official safety or community moderation notices"],
                      ["browserPushEnabled", "Desktop/Mobile Popups for Community", "Trigger browser alerts when permission is granted"],
                    ] as const
                  ).map(([key, title, desc]) => (
                    <label
                      key={key}
                      className="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-[#E2ECE2] bg-[#FAFDFA] cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#0F1F14]">{title}</p>
                        <p className="text-[11px] text-[#5E7263]">{desc}</p>
                      </div>
                      <input
                        type="checkbox"
                        checked={Boolean(communityPrefs[key])}
                        disabled={savingCommunityPref}
                        onChange={(e) => void handleToggleCommunityPref(key, e.target.checked)}
                        className="w-4 h-4 accent-[#14532D] shrink-0"
                      />
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

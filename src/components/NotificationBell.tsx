import {
  Bell,
  Bug,
  CalendarDays,
  CheckCheck,
  CheckCircle2,
  CloudLightning,
  Droplets,
  ExternalLink,
  Landmark,
  Megaphone,
  ShieldAlert,
  ShoppingBasket,
  Sprout,
  Stethoscope,
  Trash2,
  Users,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../context/LanguageContext";
import {
  formatNotificationDateTime,
  getNotificationCategoryMeta,
  normalizeNotificationCategory,
  type CanonicalNotificationCategory,
} from "../services/notificationCatalog";
import {
  deleteUserNotification,
  markAllNotificationsRead,
  markNotificationRead,
  subscribeFarmerNotifications,
} from "../services/notificationService";
import type { NotificationItem } from "../types/marutham";

export function NotificationCategoryIcon({
  category,
  className = "w-4 h-4",
}: {
  category?: string;
  className?: string;
}) {
  const canonical: CanonicalNotificationCategory = normalizeNotificationCategory(category);
  switch (canonical) {
    case "government_schemes":
      return <Landmark className={className} />;
    case "weather_alerts":
      return <CloudLightning className={className} />;
    case "crop_disease_alerts":
      return <Stethoscope className={className} />;
    case "pest_weed_alerts":
      return <Bug className={className} />;
    case "marketplace_updates":
      return <ShoppingBasket className={className} />;
    case "new_farming_resources":
      return <Sprout className={className} />;
    case "crop_calendar_updates":
      return <CalendarDays className={className} />;
    case "irrigation_alerts":
      return <Droplets className={className} />;
    case "important_admin_messages":
      return <ShieldAlert className={className} />;
    case "community_updates":
      return <Users className={className} />;
    case "general_announcement":
    default:
      return <Megaphone className={className} />;
  }
}

export function NotificationBell() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [busyAll, setBusyAll] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const unsub = subscribeFarmerNotifications(
      {
        uid: user?.id || null,
        state: user?.state || "",
        district: user?.district || "",
        mainCrops: user?.mainCrops || [],
        farmerCategory: user?.farmerCategory || "",
      },
      setNotifications
    );
    return () => unsub();
  }, [user?.id, user?.state, user?.district, user?.mainCrops, user?.farmerCategory]);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const unreadCount = useMemo(
    () =>
      notifications.filter(
        (n) => !n.isRead && !(user?.id ? n.readByUids.includes(user.id) : false)
      ).length,
    [notifications, user?.id]
  );

  const handleOpenNotification = async (item: NotificationItem) => {
    if (user?.id && !item.isRead && !item.readByUids.includes(user.id)) {
      void markNotificationRead(item, user.id);
    }
    setOpen(false);
    if (item.actionPath) {
      navigate(item.actionPath);
    } else {
      navigate("/notifications");
    }
  };

  const handleMarkAllRead = async () => {
    if (!user?.id || unreadCount === 0) return;
    setBusyAll(true);
    try {
      await markAllNotificationsRead(notifications, user.id);
    } finally {
      setBusyAll(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ""}`}
        aria-expanded={open}
        className="relative inline-flex items-center justify-center w-10 h-10 rounded-lg border border-[#DCE8DC] bg-[#FAFDFA] hover:bg-[#EAF5EC] text-[#14532D] transition-colors"
      >
        <Bell className="w-5 h-5" />
        {unreadCount > 0 && (
          <span
            data-testid="notification-unread-badge"
            className="absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1 rounded-full bg-[#DC2626] text-white text-[10px] font-bold flex items-center justify-center border-2 border-white tabular-nums"
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Farmer Notifications"
          className="fixed sm:absolute right-2 sm:right-0 left-2 sm:left-auto top-16 sm:top-12 sm:w-[400px] max-h-[82vh] flex flex-col rounded-2xl border border-[#DCE8DC] bg-white shadow-xl z-50 overflow-hidden"
        >
          {/* Header */}
          <div className="px-4 py-3 border-b border-[#EEF4EE] bg-[#F7FBF8] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#14532D]" />
              <h3 className="font-display text-sm font-bold text-[#0F1F14]">
                {t("notifications.title")}
              </h3>
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-[#FEE2E2] text-[#B91C1C] text-[11px] font-bold tabular-nums">
                  {t("notifications.unreadCount", { count: unreadCount })}
                </span>
              )}
            </div>
            {user?.id && unreadCount > 0 && (
              <button
                type="button"
                disabled={busyAll}
                onClick={() => void handleMarkAllRead()}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#166534] hover:text-[#14532D] hover:underline disabled:opacity-60"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>{t("notifications.markAllRead")}</span>
              </button>
            )}
          </div>

          {/* Notification list */}
          <div className="flex-1 overflow-y-auto divide-y divide-[#EEF4EE]">
            {notifications.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <div className="w-10 h-10 mx-auto rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] flex items-center justify-center text-[#16A34A]">
                  <Bell className="w-5 h-5" />
                </div>
                <p className="text-sm font-semibold text-[#0F1F14]">
                  {t("notifications.empty")}
                </p>
                <p className="text-xs text-[#5E7263]">
                  {t("notifications.pageSubtitle")}
                </p>
              </div>
            ) : (
              notifications.slice(0, 12).map((item) => {
                const isRead = Boolean(
                  item.isRead || (user?.id ? item.readByUids.includes(user.id) : false)
                );
                const meta = getNotificationCategoryMeta(item.category);
                const { dateLabel, timeLabel, relativeLabel } = formatNotificationDateTime(
                  item.createdAt
                );

                return (
                  <div
                    key={item.id}
                    className={`p-3.5 transition-colors ${
                      isRead
                        ? "bg-white hover:bg-[#FAFDFA]"
                        : "bg-[#F0FDF4]/80 hover:bg-[#EAF8EE]"
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <div
                        className={`mt-0.5 w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${meta.badgeClass}`}
                      >
                        <NotificationCategoryIcon category={item.category} className="w-4 h-4" />
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border ${meta.badgeClass}`}
                          >
                            {meta.shortLabel}
                          </span>
                          <span className="text-[10px] text-[#5E7263] tabular-nums whitespace-nowrap">
                            {relativeLabel}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => void handleOpenNotification(item)}
                          className="text-left w-full group"
                        >
                          <p
                            className={`text-xs leading-snug group-hover:underline flex items-center gap-1.5 ${
                              isRead
                                ? "font-medium text-[#334438]"
                                : "font-bold text-[#0F1F14]"
                            }`}
                          >
                            {!isRead && (
                              <span
                                className="w-2 h-2 rounded-full bg-[#DC2626] shrink-0"
                                aria-label="Unread"
                              />
                            )}
                            <span className="line-clamp-2">{item.title}</span>
                          </p>
                          <p className="text-[11px] text-[#4B5E50] line-clamp-2 mt-0.5 leading-relaxed">
                            {item.message}
                          </p>
                        </button>

                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="text-[10px] text-[#64748B] tabular-nums">
                            {dateLabel}
                            {timeLabel ? ` • ${timeLabel}` : ""}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleOpenNotification(item)}
                              title={t("common.open")}
                              className="inline-flex items-center gap-0.5 px-2 py-1 rounded text-[10px] font-semibold text-[#14532D] hover:bg-white border border-transparent hover:border-[#CBD8CB]"
                            >
                              <span>{t("common.open")}</span>
                              <ExternalLink className="w-2.5 h-2.5" />
                            </button>
                            {user?.id && !isRead && (
                              <button
                                type="button"
                                onClick={() => void markNotificationRead(item, user.id)}
                                title="Mark as Read"
                                className="inline-flex items-center gap-0.5 px-2 py-1 rounded text-[10px] font-semibold text-[#166534] bg-white border border-[#BBF7D0] hover:bg-[#DCFCE7]"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Read</span>
                              </button>
                            )}
                            {user?.id && (
                              <button
                                type="button"
                                onClick={() => void deleteUserNotification(item, user.id)}
                                title="Delete notification"
                                aria-label="Delete notification"
                                className="p-1 rounded text-[#64748B] hover:text-[#DC2626] hover:bg-[#FEF2F2]"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Footer */}
          <div className="px-4 py-2.5 border-t border-[#EEF4EE] bg-[#F7FBF8] flex items-center justify-between">
            <Link
              to="/notifications"
              onClick={() => setOpen(false)}
              className="text-xs font-semibold text-[#14532D] hover:underline"
            >
              {t("notifications.viewAll")} →
            </Link>
            <span className="text-[10px] text-[#5E7263] tabular-nums">
              {notifications.length}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

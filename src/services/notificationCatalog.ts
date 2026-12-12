import type { NotificationCategory } from "../types/marutham";

export type CanonicalNotificationCategory =
  | "general_announcement"
  | "government_schemes"
  | "weather_alerts"
  | "crop_disease_alerts"
  | "pest_weed_alerts"
  | "marketplace_updates"
  | "new_farming_resources"
  | "crop_calendar_updates"
  | "irrigation_alerts"
  | "important_admin_messages"
  | "community_updates";

export interface NotificationCategoryMeta {
  key: CanonicalNotificationCategory;
  label: string;
  shortLabel: string;
  description: string;
  safetyCritical: boolean;
  optionalPromo: boolean;
  defaultActionPath: string;
  badgeClass: string;
  accentDotClass: string;
}

export const NOTIFICATION_CATEGORIES: NotificationCategoryMeta[] = [
  {
    key: "general_announcement",
    label: "General Announcement",
    shortLabel: "Announcement",
    description: "Platform news, general updates, and community notices.",
    safetyCritical: false,
    optionalPromo: false,
    defaultActionPath: "/",
    badgeClass: "bg-[#F1F5F9] text-[#334155] border-[#CBD5E1]",
    accentDotClass: "bg-[#64748B]",
  },
  {
    key: "government_schemes",
    label: "Government Schemes",
    shortLabel: "Schemes",
    description: "New farmer subsidies, verified schemes, and application deadlines.",
    safetyCritical: false,
    optionalPromo: false,
    defaultActionPath: "/schemes",
    badgeClass: "bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]",
    accentDotClass: "bg-[#059669]",
  },
  {
    key: "weather_alerts",
    label: "Weather Alerts",
    shortLabel: "Weather Alert",
    description: "Heavy rain, heatwave, frost, high-wind, and storm warnings.",
    safetyCritical: true,
    optionalPromo: false,
    defaultActionPath: "/weather",
    badgeClass: "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]",
    accentDotClass: "bg-[#2563EB]",
  },
  {
    key: "crop_disease_alerts",
    label: "Crop Disease Alerts",
    shortLabel: "Disease Alert",
    description: "Verified fungal, bacterial, and viral disease advisories in your region.",
    safetyCritical: true,
    optionalPromo: false,
    defaultActionPath: "/crop-doctor",
    badgeClass: "bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]",
    accentDotClass: "bg-[#DC2626]",
  },
  {
    key: "pest_weed_alerts",
    label: "Pest and Weed Alerts",
    shortLabel: "Pest & Weed",
    description: "Regional pest sightings, trap advisories, and weed outbreak warnings.",
    safetyCritical: true,
    optionalPromo: false,
    defaultActionPath: "/pest-library",
    badgeClass: "bg-[#FFF7ED] text-[#C2410C] border-[#FED7AA]",
    accentDotClass: "bg-[#EA580C]",
  },
  {
    key: "marketplace_updates",
    label: "Marketplace Updates",
    shortLabel: "Marketplace",
    description: "New seeds, fertilizers, tools, and seasonal Agri Marketplace offers.",
    safetyCritical: false,
    optionalPromo: true,
    defaultActionPath: "/marketplace",
    badgeClass: "bg-[#FEFCE8] text-[#A16207] border-[#FEF08A]",
    accentDotClass: "bg-[#CA8A04]",
  },
  {
    key: "new_farming_resources",
    label: "New Farming Resources",
    shortLabel: "Resources",
    description: "New crop guides, verified datasets, soil tools, and expert Q&A answers.",
    safetyCritical: false,
    optionalPromo: false,
    defaultActionPath: "/crop-library",
    badgeClass: "bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]",
    accentDotClass: "bg-[#16A34A]",
  },
  {
    key: "crop_calendar_updates",
    label: "Crop Calendar Updates",
    shortLabel: "Crop Calendar",
    description: "Updated sowing windows, seasonal schedules, and regional crop plans.",
    safetyCritical: false,
    optionalPromo: false,
    defaultActionPath: "/crop-calendar",
    badgeClass: "bg-[#F0FDFA] text-[#0F766E] border-[#99F6E4]",
    accentDotClass: "bg-[#0D9488]",
  },
  {
    key: "irrigation_alerts",
    label: "Irrigation Alerts",
    shortLabel: "Irrigation",
    description: "Critical soil-moisture alerts, canal schedules, and smart irrigation advisories.",
    safetyCritical: true,
    optionalPromo: false,
    defaultActionPath: "/smart-irrigation",
    badgeClass: "bg-[#ECFEFF] text-[#0E7490] border-[#A5F3FC]",
    accentDotClass: "bg-[#0891B2]",
  },
  {
    key: "important_admin_messages",
    label: "Important Admin Messages",
    shortLabel: "Admin Notice",
    description: "High-priority directives and official notices from Marutham administrators.",
    safetyCritical: true,
    optionalPromo: false,
    defaultActionPath: "/notifications",
    badgeClass: "bg-[#FEF2F2] text-[#991B1B] border-[#FCA5A5]",
    accentDotClass: "bg-[#B91C1C]",
  },
  {
    key: "community_updates",
    label: "Community & Messages",
    shortLabel: "Community",
    description: "Farmer likes, comments, nested replies, direct messages, mentions, and group updates.",
    safetyCritical: false,
    optionalPromo: false,
    defaultActionPath: "/community",
    badgeClass: "bg-[#F0FDF4] text-[#14532D] border-[#86EFAC]",
    accentDotClass: "bg-[#15803D]",
  },
];

export const SAFETY_CRITICAL_CATEGORIES: CanonicalNotificationCategory[] =
  NOTIFICATION_CATEGORIES.filter((c) => c.safetyCritical).map((c) => c.key);

export const ALL_CANONICAL_CATEGORY_KEYS: CanonicalNotificationCategory[] =
  NOTIFICATION_CATEGORIES.map((c) => c.key);

export function normalizeNotificationCategory(
  category?: NotificationCategory | string
): CanonicalNotificationCategory {
  switch (category) {
    case "weather":
    case "weather_alerts":
      return "weather_alerts";
    case "scheme":
    case "government_schemes":
      return "government_schemes";
    case "crop_advisory":
    case "new_farming_resources":
      return "new_farming_resources";
    case "market":
    case "marketplace_updates":
      return "marketplace_updates";
    case "system":
    case "general_announcement":
      return "general_announcement";
    case "crop_disease_alerts":
      return "crop_disease_alerts";
    case "pest_weed_alerts":
      return "pest_weed_alerts";
    case "crop_calendar_updates":
      return "crop_calendar_updates";
    case "irrigation_alerts":
      return "irrigation_alerts";
    case "important_admin_messages":
      return "important_admin_messages";
    case "community_updates":
      return "community_updates";
    default:
      return "general_announcement";
  }
}

export function getNotificationCategoryMeta(
  category?: NotificationCategory | string
): NotificationCategoryMeta {
  const canonical = normalizeNotificationCategory(category);
  return (
    NOTIFICATION_CATEGORIES.find((c) => c.key === canonical) ?? NOTIFICATION_CATEGORIES[0]
  );
}

export function isSafetyCriticalCategory(category?: NotificationCategory | string): boolean {
  return getNotificationCategoryMeta(category).safetyCritical;
}

export function formatNotificationDateTime(isoString: string): {
  dateLabel: string;
  timeLabel: string;
  relativeLabel: string;
} {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return { dateLabel: "Today", timeLabel: "", relativeLabel: "Recently" };
  }

  const now = Date.now();
  const diffMs = Math.max(0, now - parsed.getTime());
  const diffMin = Math.floor(diffMs / 60_000);
  const diffHours = Math.floor(diffMs / 3_600_000);
  const diffDays = Math.floor(diffMs / 86_400_000);

  let relativeLabel = "Just now";
  if (diffMin >= 1 && diffMin < 60) {
    relativeLabel = `${diffMin}m ago`;
  } else if (diffHours >= 1 && diffHours < 24) {
    relativeLabel = `${diffHours}h ago`;
  } else if (diffDays >= 1 && diffDays < 7) {
    relativeLabel = `${diffDays}d ago`;
  } else if (diffDays >= 7) {
    relativeLabel = parsed.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
    });
  }

  const dateLabel = parsed.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const timeLabel = parsed.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  });

  return { dateLabel, timeLabel, relativeLabel };
}

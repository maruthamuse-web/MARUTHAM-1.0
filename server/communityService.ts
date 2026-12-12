import crypto from "crypto";
import fs from "fs";
import path from "path";
import type {
  CommunityAdminOverview,
  CommunityComment,
  CommunityConversation,
  CommunityGroup,
  CommunityGroupMember,
  CommunityGroupRole,
  CommunityMessage,
  CommunityModerationStatus,
  CommunityNotificationEventType,
  CommunityNotificationItem,
  CommunityNotificationPreferences,
  CommunityPostCategory,
  CommunityPostItem,
  CommunityPublicProfile,
  CommunityReactionType,
  CommunityReportItem,
  CommunitySearchResults,
} from "../src/types/community.ts";
import { DATA_DIR, readDb } from "./store.ts";
import { inspectUploadBufferMagicBytes } from "./shieldMiddleware.ts";

export const COMMUNITY_DB_FILE = path.resolve(DATA_DIR, "community.json");
export const COMMUNITY_MEDIA_DIR = path.resolve(DATA_DIR, "community_media");

export interface CommunityActor {
  id: string;
  email: string;
  fullName: string;
  role: "farmer" | "admin" | "super_admin";
  district?: string;
  state?: string;
  primaryCrops?: string[];
  preferredLanguage?: string;
}

interface StoredProfileRecord extends CommunityPublicProfile {}

interface StoredPostRecord {
  id: string;
  authorUid: string;
  authorName: string;
  authorAvatarUrl: string;
  groupId: string | null;
  category: CommunityPostCategory;
  title: string;
  body: string;
  cropName: string;
  growthStage: string;
  state: string;
  district: string;
  showLocation: boolean;
  language: string;
  imageUrls: string[];
  videoUrl: string;
  mentionedUids: string[];
  isGroupAnnouncement: boolean;
  reactionMap: Record<string, CommunityReactionType>;
  sharesCount: number;
  bookmarkedByUids: string[];
  moderationStatus: CommunityModerationStatus;
  moderationReason: string;
  createdAt: string;
  updatedAt: string;
}

interface StoredCommentRecord extends CommunityComment {}

interface StoredGroupRecord {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  regionFocus: string;
  cropFocus: string;
  coverImageUrl: string;
  isOfficial: boolean;
  isPrivate: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

interface StoredGroupMemberRecord {
  groupId: string;
  userId: string;
  role: CommunityGroupRole;
  joinedAt: string;
}

interface StoredConversationRecord {
  id: string;
  conversationType: "direct" | "group";
  groupId: string | null;
  participantUids: string[];
  lastMessagePreview: string;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
}

interface StoredMessageRecord {
  id: string;
  conversationId: string;
  senderUid: string;
  senderName: string;
  senderAvatarUrl: string;
  replyToMessageId: string | null;
  body: string;
  mediaUrl: string;
  deliveryStatus: "sent" | "delivered" | "read";
  readByUids: string[];
  createdAt: string;
  updatedAt: string;
}

interface CommunityDatabaseState {
  profiles: Record<string, StoredProfileRecord>;
  groups: StoredGroupRecord[];
  groupMembers: StoredGroupMemberRecord[];
  posts: StoredPostRecord[];
  comments: StoredCommentRecord[];
  conversations: StoredConversationRecord[];
  messages: StoredMessageRecord[];
  notifications: CommunityNotificationItem[];
  notificationPreferences: Record<string, CommunityNotificationPreferences>;
  reports: CommunityReportItem[];
}

export const ALLOWED_POST_CATEGORIES = new Set<CommunityPostCategory>([
  "Question",
  "Experience & Success Story",
  "Disease & Pest Help",
  "Harvest Update",
  "Irrigation & Fertilizer",
  "Market Information",
  "Government Scheme Info",
  "Healthy Crop",
  "Soil/Water",
]);

const OFFICIAL_COMMUNITY_GROUPS: Array<Omit<StoredGroupRecord, "createdAt" | "updatedAt">> = [
  {
    id: "grp-rice-farmers",
    slug: "rice-farmers",
    name: "Rice Farmers",
    description:
      "Official MARUTHAM community for paddy and rice growers covering SRI cultivation, nursery management, and water saving.",
    category: "Crop Focus",
    regionFocus: "All India",
    cropFocus: "Rice",
    coverImageUrl: "",
    isOfficial: true,
    isPrivate: false,
    createdBy: null,
  },
  {
    id: "grp-wheat-farmers",
    slug: "wheat-farmers",
    name: "Wheat Farmers",
    description:
      "Official Rabi wheat growers community focused on timely sowing, yellow rust monitoring, and balanced fertilization.",
    category: "Crop Focus",
    regionFocus: "North & Central India",
    cropFocus: "Wheat",
    coverImageUrl: "",
    isOfficial: true,
    isPrivate: false,
    createdBy: null,
  },
  {
    id: "grp-vegetable-farmers",
    slug: "vegetable-farmers",
    name: "Vegetable Farmers",
    description:
      "Official horticulture community for tomato, brinjal, chilli, okra, onion, and leafy vegetable producers.",
    category: "Crop Focus",
    regionFocus: "All India",
    cropFocus: "Vegetables",
    coverImageUrl: "",
    isOfficial: true,
    isPrivate: false,
    createdBy: null,
  },
  {
    id: "grp-fruit-farmers",
    slug: "fruit-farmers",
    name: "Fruit Farmers",
    description:
      "Official orchard and perennial fruit growers network covering mango, banana, citrus, pomegranate, and coconut.",
    category: "Crop Focus",
    regionFocus: "All India",
    cropFocus: "Fruits",
    coverImageUrl: "",
    isOfficial: true,
    isPrivate: false,
    createdBy: null,
  },
  {
    id: "grp-organic-farming",
    slug: "organic-farming",
    name: "Organic Farming",
    description:
      "Official natural and organic farming network sharing bio-inputs, vermicompost, Panchagavya, and residue-free certification.",
    category: "Practice & Method",
    regionFocus: "All India",
    cropFocus: "Organic",
    coverImageUrl: "",
    isOfficial: true,
    isPrivate: false,
    createdBy: null,
  },
  {
    id: "grp-dairy-farming",
    slug: "dairy-farming",
    name: "Dairy Farming",
    description:
      "Official dairy cattle, buffalo nutrition, green fodder cultivation, and clean milk hygiene community.",
    category: "Allied Farming",
    regionFocus: "All India",
    cropFocus: "Dairy & Fodder",
    coverImageUrl: "",
    isOfficial: true,
    isPrivate: false,
    createdBy: null,
  },
  {
    id: "grp-smart-irrigation",
    slug: "smart-irrigation",
    name: "Smart Irrigation",
    description:
      "Official community for drip irrigation, micro-sprinklers, fertigation calibration, and solar pump maintenance.",
    category: "Technology & Water",
    regionFocus: "All India",
    cropFocus: "Irrigation",
    coverImageUrl: "",
    isOfficial: true,
    isPrivate: false,
    createdBy: null,
  },
  {
    id: "grp-soil-health",
    slug: "soil-health",
    name: "Soil Health",
    description:
      "Official Soil Health Card interpretation, micronutrient balancing, green manuring, and soil salinity reclamation forum.",
    category: "Soil & Nutrition",
    regionFocus: "All India",
    cropFocus: "Soil Health",
    coverImageUrl: "",
    isOfficial: true,
    isPrivate: false,
    createdBy: null,
  },
  {
    id: "grp-crop-disease-help",
    slug: "crop-disease-help",
    name: "Crop Disease Help",
    description:
      "Official peer and agronomist triage desk for leaf spots, fungal blights, viral mosaics, and IPM diagnostics.",
    category: "Plant Protection",
    regionFocus: "All India",
    cropFocus: "Crop Protection",
    coverImageUrl: "",
    isOfficial: true,
    isPrivate: false,
    createdBy: null,
  },
  {
    id: "grp-karnataka-farmers",
    slug: "karnataka-farmers",
    name: "Karnataka Farmers",
    description:
      "Official regional community for Karnataka farmers discussing Ragi, Arecanut, Coffee, Maize, and Raitha Samparka Kendra updates.",
    category: "Regional Hub",
    regionFocus: "Karnataka",
    cropFocus: "Regional",
    coverImageUrl: "",
    isOfficial: true,
    isPrivate: false,
    createdBy: null,
  },
  {
    id: "grp-tamil-nadu-farmers",
    slug: "tamil-nadu-farmers",
    name: "Tamil Nadu Farmers",
    description:
      "Official state discussion forum for Tamil Nadu growers covering Kuruvai, Samba, Cauvery delta, and millet cultivation.",
    category: "Regional Hub",
    regionFocus: "Tamil Nadu",
    cropFocus: "Regional",
    coverImageUrl: "",
    isOfficial: true,
    isPrivate: false,
    createdBy: null,
  },
  {
    id: "grp-maharashtra-farmers",
    slug: "maharashtra-farmers",
    name: "Maharashtra Farmers",
    description:
      "Official regional hub for Maharashtra farmers sharing cotton, soybean, sugarcane, onion, and grape market updates.",
    category: "Regional Hub",
    regionFocus: "Maharashtra",
    cropFocus: "Regional",
    coverImageUrl: "",
    isOfficial: true,
    isPrivate: false,
    createdBy: null,
  },
];

// Live runtime presence tracker populated by WebSocket connections
const activePresenceUserIds = new Set<string>();

export function setCommunityUserOnline(userId: string, isOnline: boolean): CommunityPublicProfile | null {
  if (!userId) return null;
  if (isOnline) {
    activePresenceUserIds.add(userId);
  } else {
    activePresenceUserIds.delete(userId);
  }
  const db = readCommunityDb();
  const profile = db.profiles[userId];
  if (!profile) return null;
  profile.lastActiveAt = new Date().toISOString();
  writeCommunityDb(db);
  return projectPublicProfile(profile, userId, false);
}

export function getCommunityOnlineUserIds(): string[] {
  const db = readCommunityDb();
  return Array.from(activePresenceUserIds).filter((uid) => {
    const p = db.profiles[uid];
    return !p || p.showOnlineStatus !== false;
  });
}

// Per-user sliding window rate limiter
const userActionBuckets = new Map<string, number[]>();

export class CommunityHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function enforceUserRateLimit(userId: string, actionKey: string, maxRequests: number, windowMs: number) {
  const key = `${userId}:${actionKey}`;
  const now = Date.now();
  const recent = (userActionBuckets.get(key) || []).filter((t) => now - t < windowMs);
  if (recent.length >= maxRequests) {
    throw new CommunityHttpError(
      429,
      `Rate limit reached for ${actionKey}. Please wait a moment before trying again.`
    );
  }
  recent.push(now);
  userActionBuckets.set(key, recent);
}

export function sanitizePlainText(input: unknown, maxLen: number): string {
  if (typeof input !== "string") return "";
  return input
    .replace(/\u0000/g, "")
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/javascript:/gi, "")
    .replace(/\bon(?:error|load|click|mouseover)\s*=/gi, "")
    .trim()
    .slice(0, maxLen);
}

function ensureCommunityDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(COMMUNITY_MEDIA_DIR)) fs.mkdirSync(COMMUNITY_MEDIA_DIR, { recursive: true });
}

function buildInitialCommunityState(): CommunityDatabaseState {
  const now = new Date().toISOString();
  return {
    profiles: {},
    groups: OFFICIAL_COMMUNITY_GROUPS.map((g) => ({
      ...g,
      createdAt: now,
      updatedAt: now,
    })),
    groupMembers: [],
    posts: [],
    comments: [],
    conversations: [],
    messages: [],
    notifications: [],
    notificationPreferences: {},
    reports: [],
  };
}

export function readCommunityDb(): CommunityDatabaseState {
  ensureCommunityDirs();
  if (!fs.existsSync(COMMUNITY_DB_FILE)) {
    const initial = buildInitialCommunityState();
    writeCommunityDb(initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(COMMUNITY_DB_FILE, "utf-8");
    const parsed = JSON.parse(raw) as Partial<CommunityDatabaseState>;
    const base = buildInitialCommunityState();
    const existingGroups = Array.isArray(parsed.groups) ? parsed.groups : [];
    const existingSlugs = new Set(existingGroups.map((g) => g.slug));
    const missingOfficial = base.groups.filter((g) => !existingSlugs.has(g.slug));

    return {
      profiles: parsed.profiles && typeof parsed.profiles === "object" ? parsed.profiles : {},
      groups: [...existingGroups, ...missingOfficial],
      groupMembers: Array.isArray(parsed.groupMembers) ? parsed.groupMembers : [],
      posts: Array.isArray(parsed.posts) ? parsed.posts : [],
      comments: Array.isArray(parsed.comments) ? parsed.comments : [],
      conversations: Array.isArray(parsed.conversations) ? parsed.conversations : [],
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
      notificationPreferences:
        parsed.notificationPreferences && typeof parsed.notificationPreferences === "object"
          ? parsed.notificationPreferences
          : {},
      reports: Array.isArray(parsed.reports) ? parsed.reports : [],
    };
  } catch {
    const initial = buildInitialCommunityState();
    writeCommunityDb(initial);
    return initial;
  }
}

export function writeCommunityDb(state: CommunityDatabaseState): void {
  ensureCommunityDirs();
  const tmpFile = `${COMMUNITY_DB_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), "utf-8");
  fs.renameSync(tmpFile, COMMUNITY_DB_FILE);
}

function isPlatformAdmin(actor: CommunityActor): boolean {
  return actor.role === "admin" || actor.role === "super_admin";
}

function ensureProfileInDb(db: CommunityDatabaseState, actor: CommunityActor): StoredProfileRecord {
  const existing = db.profiles[actor.id];
  const now = new Date().toISOString();
  if (existing) {
    return existing;
  }

  // Pull optional non-PII hints from platform user record if present
  const mainDb = readDb();
  const userRec = mainDb.users.find((u) => u.id === actor.id);
  const smartProfile = mainDb.smartDataProfiles?.[actor.id];

  const created: StoredProfileRecord = {
    userId: actor.id,
    displayName: sanitizePlainText(actor.fullName || userRec?.fullName || "Farmer", 80) || "Farmer",
    avatarUrl: "",
    state: sanitizePlainText(actor.state || userRec?.state || "", 80),
    district: sanitizePlainText(actor.district || userRec?.district || "", 80),
    showLocation: true,
    preferredLanguage: sanitizePlainText(
      actor.preferredLanguage || smartProfile?.language || "English",
      40
    ),
    farmingExperienceYears: 0,
    bio: "",
    cropsCultivated: Array.isArray(actor.primaryCrops)
      ? actor.primaryCrops.map((c) => sanitizePlainText(c, 50)).filter(Boolean)
      : Array.isArray(userRec?.primaryCrops)
      ? userRec.primaryCrops.map((c) => sanitizePlainText(c, 50)).filter(Boolean)
      : [],
    farmingInterests: [],
    isAgriculturalExpert: isPlatformAdmin(actor),
    showOnlineStatus: true,
    isOnline: activePresenceUserIds.has(actor.id),
    lastActiveAt: now,
    followerUids: [],
    followingUids: [],
    followersCount: 0,
    followingCount: 0,
    postsCount: 0,
    joinedGroupsCount: 0,
    suspendedUntil: null,
    suspensionReason: "",
    createdAt: now,
    updatedAt: now,
  };
  db.profiles[actor.id] = created;
  return created;
}

function assertNotSuspended(db: CommunityDatabaseState, userId: string) {
  const p = db.profiles[userId];
  if (p?.suspendedUntil && new Date(p.suspendedUntil).getTime() > Date.now()) {
    throw new CommunityHttpError(
      403,
      `Your community posting privileges are temporarily suspended until ${new Date(
        p.suspendedUntil
      ).toLocaleString()}. Reason: ${p.suspensionReason || "Policy moderation review."}`
    );
  }
}

export function projectPublicProfile(
  profile: StoredProfileRecord,
  viewerUid: string | null,
  includeSuspensionMeta = false,
  dbSnapshot?: CommunityDatabaseState
): CommunityPublicProfile {
  const db = dbSnapshot || readCommunityDb();
  const isOwnerOrSelf = viewerUid === profile.userId;
  const showLoc = profile.showLocation !== false || isOwnerOrSelf || includeSuspensionMeta;
  const visibleOnline =
    (profile.showOnlineStatus !== false || isOwnerOrSelf) &&
    activePresenceUserIds.has(profile.userId);
  const postsCount = db.posts.filter(
    (p) => p.authorUid === profile.userId && p.moderationStatus !== "removed"
  ).length;
  const joinedGroupsCount = db.groupMembers.filter((m) => m.userId === profile.userId).length;

  return {
    userId: profile.userId,
    displayName: profile.displayName,
    avatarUrl: profile.avatarUrl || "",
    state: showLoc ? profile.state || "" : "",
    district: showLoc ? profile.district || "" : "",
    showLocation: profile.showLocation !== false,
    preferredLanguage: profile.preferredLanguage || "English",
    farmingExperienceYears: Number(profile.farmingExperienceYears) || 0,
    bio: profile.bio || "",
    cropsCultivated: Array.isArray(profile.cropsCultivated) ? profile.cropsCultivated : [],
    farmingInterests: Array.isArray(profile.farmingInterests) ? profile.farmingInterests : [],
    isAgriculturalExpert: Boolean(profile.isAgriculturalExpert),
    showOnlineStatus: profile.showOnlineStatus !== false,
    isOnline: visibleOnline,
    lastActiveAt:
      profile.showOnlineStatus !== false || isOwnerOrSelf ? profile.lastActiveAt : "",
    followerUids: Array.isArray(profile.followerUids) ? profile.followerUids : [],
    followingUids: Array.isArray(profile.followingUids) ? profile.followingUids : [],
    followersCount: Array.isArray(profile.followerUids) ? profile.followerUids.length : 0,
    followingCount: Array.isArray(profile.followingUids) ? profile.followingUids.length : 0,
    postsCount,
    joinedGroupsCount,
    suspendedUntil: isOwnerOrSelf || includeSuspensionMeta ? profile.suspendedUntil || null : null,
    suspensionReason:
      isOwnerOrSelf || includeSuspensionMeta ? profile.suspensionReason || "" : "",
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  };
}

function hydratePost(
  post: StoredPostRecord,
  db: CommunityDatabaseState
): CommunityPostItem {
  const authorProfile = db.profiles[post.authorUid];
  const group = post.groupId ? db.groups.find((g) => g.id === post.groupId) : null;
  const comments = db.comments
    .filter((c) => c.postId === post.id && c.moderationStatus !== "removed")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const reactionMap = post.reactionMap || {};
  const likedByUids = Object.keys(reactionMap);
  const reactionCounts: Record<CommunityReactionType, number> = {
    like: 0,
    helpful: 0,
    celebrate: 0,
  };
  for (const r of Object.values(reactionMap)) {
    if (r === "like" || r === "helpful" || r === "celebrate") {
      reactionCounts[r] += 1;
    }
  }

  return {
    id: post.id,
    authorUid: post.authorUid,
    authorName: authorProfile?.displayName || post.authorName,
    authorAvatarUrl: authorProfile?.avatarUrl || post.authorAvatarUrl || "",
    authorIsExpert: Boolean(authorProfile?.isAgriculturalExpert),
    groupId: post.groupId,
    groupName: group?.name || "",
    category: post.category,
    title: post.title,
    body: post.body,
    cropName: post.cropName,
    growthStage: post.growthStage,
    state: post.showLocation !== false ? post.state : "",
    district: post.showLocation !== false ? post.district : "",
    showLocation: post.showLocation !== false,
    language: post.language || "English",
    imageUrls: Array.isArray(post.imageUrls) ? post.imageUrls : [],
    videoUrl: post.videoUrl || "",
    mentionedUids: Array.isArray(post.mentionedUids) ? post.mentionedUids : [],
    isGroupAnnouncement: Boolean(post.isGroupAnnouncement),
    likesCount: likedByUids.length,
    likedByUids,
    reactionMap,
    reactionCounts,
    commentsCount: comments.length,
    sharesCount: Number(post.sharesCount) || 0,
    bookmarkedByUids: Array.isArray(post.bookmarkedByUids) ? post.bookmarkedByUids : [],
    moderationStatus: post.moderationStatus || "active",
    moderationReason: post.moderationReason || "",
    comments,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
  };
}

function hydrateGroup(
  group: StoredGroupRecord,
  db: CommunityDatabaseState,
  viewerUid: string | null,
  includeMembers = false
): CommunityGroup {
  const membersRaw = db.groupMembers.filter((m) => m.groupId === group.id);
  const myMembership = viewerUid ? membersRaw.find((m) => m.userId === viewerUid) : undefined;
  const members: CommunityGroupMember[] | undefined = includeMembers
    ? membersRaw.map((m) => {
        const p = db.profiles[m.userId];
        return {
          groupId: m.groupId,
          userId: m.userId,
          displayName: p?.displayName || "Farmer",
          avatarUrl: p?.avatarUrl || "",
          role: m.role,
          joinedAt: m.joinedAt,
          isOnline:
            (p?.showOnlineStatus !== false) && activePresenceUserIds.has(m.userId),
        };
      })
    : undefined;

  return {
    ...group,
    memberCount: membersRaw.length,
    isJoined: Boolean(myMembership),
    currentUserRole: myMembership?.role || null,
    members,
  };
}

function defaultNotifPreferences(userId: string): CommunityNotificationPreferences {
  return {
    userId,
    postLikes: true,
    postComments: true,
    commentReplies: true,
    directMessages: true,
    mentions: true,
    groupActivity: true,
    followedDiscussions: true,
    adminNotices: true,
    browserPushEnabled: false,
    updatedAt: new Date().toISOString(),
  };
}

function isNotificationAllowedByPreferences(
  prefs: CommunityNotificationPreferences,
  eventType: CommunityNotificationEventType
): boolean {
  switch (eventType) {
    case "post_like":
      return prefs.postLikes;
    case "post_comment":
      return prefs.postComments;
    case "comment_reply":
      return prefs.commentReplies;
    case "direct_message":
      return prefs.directMessages;
    case "mention":
      return prefs.mentions;
    case "group_invite":
    case "group_announcement":
      return prefs.groupActivity;
    case "followed_discussion":
      return prefs.followedDiscussions;
    case "admin_community_notice":
      return prefs.adminNotices;
    default:
      return true;
  }
}

export type CommunityNotificationSink = (notification: CommunityNotificationItem) => void;

function createAndQueueNotification(
  db: CommunityDatabaseState,
  params: {
    recipientUid: string;
    actorUid: string | null;
    actorName: string;
    eventType: CommunityNotificationEventType;
    title: string;
    message: string;
    actionPath: string;
    relatedPostId?: string | null;
    relatedGroupId?: string | null;
    relatedConversationId?: string | null;
    dedupWindowMs?: number;
  },
  emitSink?: CommunityNotificationSink
): CommunityNotificationItem | null {
  if (!params.recipientUid) return null;
  if (params.actorUid && params.actorUid === params.recipientUid && params.eventType !== "admin_community_notice") {
    return null;
  }

  const prefs =
    db.notificationPreferences[params.recipientUid] ||
    defaultNotifPreferences(params.recipientUid);
  if (!isNotificationAllowedByPreferences(prefs, params.eventType)) {
    return null;
  }

  // Prevent duplicate spam notifications (e.g. rapid like/unlike or repeat alerts)
  const dedupMs = params.dedupWindowMs ?? 60_000;
  const nowMs = Date.now();
  const duplicate = db.notifications.find(
    (n) =>
      n.recipientUid === params.recipientUid &&
      n.actorUid === params.actorUid &&
      n.eventType === params.eventType &&
      n.relatedPostId === (params.relatedPostId || null) &&
      n.relatedConversationId === (params.relatedConversationId || null) &&
      nowMs - new Date(n.createdAt).getTime() < dedupMs
  );
  if (duplicate) {
    return null;
  }

  const item: CommunityNotificationItem = {
    id: `cnotif-${crypto.randomUUID()}`,
    recipientUid: params.recipientUid,
    actorUid: params.actorUid,
    actorName: sanitizePlainText(params.actorName, 80),
    eventType: params.eventType,
    title: sanitizePlainText(params.title, 180),
    message: sanitizePlainText(params.message, 800),
    actionPath: params.actionPath,
    relatedPostId: params.relatedPostId || null,
    relatedGroupId: params.relatedGroupId || null,
    relatedConversationId: params.relatedConversationId || null,
    isRead: false,
    readAt: null,
    createdAt: new Date().toISOString(),
  };

  db.notifications.unshift(item);
  db.notifications = db.notifications.slice(0, 3000);
  if (emitSink) emitSink(item);
  return item;
}

function resolveMentionsFromText(
  text: string,
  db: CommunityDatabaseState,
  excludeUid?: string
): string[] {
  const matches = text.match(/@([a-zA-Z0-9_.\-]{2,40})/g) || [];
  if (matches.length === 0) return [];
  const tokens = matches.map((m) => m.slice(1).toLowerCase());
  const uids = new Set<string>();
  for (const profile of Object.values(db.profiles)) {
    if (excludeUid && profile.userId === excludeUid) continue;
    const compact = profile.displayName.toLowerCase().replace(/\s+/g, "");
    const firstWord = profile.displayName.toLowerCase().split(/\s+/)[0] || "";
    if (tokens.some((tok) => compact.startsWith(tok) || firstWord === tok)) {
      uids.add(profile.userId);
    }
  }
  return Array.from(uids).slice(0, 10);
}

// =============================================================================
// Media Upload Handling (Strict MIME, Size & Magic-Byte Validation)
// =============================================================================
const ALLOWED_IMAGE_MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const ALLOWED_VIDEO_MIME_TO_EXT: Record<string, string> = {
  "video/mp4": "mp4",
  "video/webm": "webm",
};

function validateCommunityMediaMagicBytes(buffer: Buffer, ext: string): { valid: boolean; reason?: string } {
  if (ext === "jpg" || ext === "png") {
    return inspectUploadBufferMagicBytes(buffer, ext);
  }
  if (ext === "webp") {
    const isWebp =
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP";
    return isWebp ? { valid: true } : { valid: false, reason: "WEBP image failed RIFF/WEBP header check." };
  }
  if (ext === "mp4") {
    const isMp4 = buffer.length >= 12 && buffer.subarray(4, 8).toString("ascii") === "ftyp";
    return isMp4 ? { valid: true } : { valid: false, reason: "MP4 video failed ftyp header verification." };
  }
  if (ext === "webm") {
    const isWebm =
      buffer.length >= 4 &&
      buffer[0] === 0x1a &&
      buffer[1] === 0x45 &&
      buffer[2] === 0xdf &&
      buffer[3] === 0xa3;
    return isWebm ? { valid: true } : { valid: false, reason: "WebM video failed EBML header verification." };
  }
  return { valid: false, reason: "Unsupported media format." };
}

export function saveUploadedCommunityMedia(
  actor: CommunityActor,
  file: Express.Multer.File
): { url: string; mediaType: "image" | "video"; fileName: string; sizeBytes: number } {
  enforceUserRateLimit(actor.id, "media_upload", 20, 10 * 60_000);
  const db = readCommunityDb();
  ensureProfileInDb(db, actor);
  assertNotSuspended(db, actor.id);

  const mime = (file.mimetype || "").toLowerCase();
  const imgExt = ALLOWED_IMAGE_MIME_TO_EXT[mime];
  const vidExt = ALLOWED_VIDEO_MIME_TO_EXT[mime];
  if (!imgExt && !vidExt) {
    throw new CommunityHttpError(
      400,
      "Unsupported media file type. Allowed images: JPG, PNG, WEBP. Allowed videos: MP4, WEBM."
    );
  }
  const maxBytes = imgExt ? 8 * 1024 * 1024 : 20 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new CommunityHttpError(
      400,
      imgExt
        ? "Image exceeds the 8 MB upload limit."
        : "Video exceeds the 20 MB upload limit."
    );
  }

  const ext = imgExt || vidExt!;
  const magic = validateCommunityMediaMagicBytes(file.buffer, ext);
  if (!magic.valid) {
    throw new CommunityHttpError(400, magic.reason || "Uploaded media failed signature verification.");
  }

  ensureCommunityDirs();
  const safeName = `${Date.now()}_${crypto.randomUUID().slice(0, 12)}.${ext}`;
  const targetPath = path.resolve(COMMUNITY_MEDIA_DIR, safeName);
  if (!targetPath.startsWith(COMMUNITY_MEDIA_DIR + path.sep)) {
    throw new CommunityHttpError(400, "Invalid upload path.");
  }
  fs.writeFileSync(targetPath, file.buffer);

  return {
    url: `/api/community/media/${safeName}`,
    mediaType: imgExt ? "image" : "video",
    fileName: safeName,
    sizeBytes: file.size,
  };
}

export function resolveCommunityMediaFile(rawFileName: string): { fullPath: string; mimeType: string } {
  const safe = path.basename(rawFileName).replace(/[^a-zA-Z0-9._-]/g, "");
  if (!safe) {
    throw new CommunityHttpError(404, "Media file not found.");
  }
  const fullPath = path.resolve(COMMUNITY_MEDIA_DIR, safe);
  if (!fullPath.startsWith(COMMUNITY_MEDIA_DIR + path.sep) || !fs.existsSync(fullPath)) {
    throw new CommunityHttpError(404, "Media file not found.");
  }
  const ext = path.extname(safe).toLowerCase();
  const mimeMap: Record<string, string> = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
  };
  return { fullPath, mimeType: mimeMap[ext] || "application/octet-stream" };
}

// =============================================================================
// Feed, Posts, Comments, Reactions, Bookmarks & Reports
// =============================================================================
export function listCommunityBootstrap(viewer: CommunityActor | null) {
  const db = readCommunityDb();
  let myProfile: CommunityPublicProfile | null = null;
  if (viewer) {
    const ensured = ensureProfileInDb(db, viewer);
    writeCommunityDb(db);
    myProfile = projectPublicProfile(ensured, viewer.id, false, db);
  }

  const posts = db.posts
    .filter((p) => p.moderationStatus !== "removed" || p.authorUid === viewer?.id || (viewer && isPlatformAdmin(viewer)))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 30)
    .map((p) => hydratePost(p, db));

  const groups = db.groups
    .filter((g) => !g.isPrivate || (viewer && (isPlatformAdmin(viewer) || db.groupMembers.some((m) => m.groupId === g.id && m.userId === viewer.id))))
    .map((g) => hydrateGroup(g, db, viewer?.id || null, false));

  const profiles = Object.values(db.profiles).map((p) =>
    projectPublicProfile(p, viewer?.id || null, false, db)
  );

  return {
    myProfile,
    posts,
    totalPostsCount: db.posts.filter((p) => p.moderationStatus !== "removed").length,
    groups,
    profiles,
    onlineUserIds: getCommunityOnlineUserIds(),
  };
}

export function queryCommunityPosts(params: {
  viewer: CommunityActor | null;
  groupId?: string;
  category?: string;
  crop?: string;
  language?: string;
  search?: string;
  bookmarkedOnly?: boolean;
  authorUid?: string;
  sort?: "recent" | "popular";
  limit?: number;
  offset?: number;
}) {
  const db = readCommunityDb();
  const viewerId = params.viewer?.id || null;
  const adminView = params.viewer ? isPlatformAdmin(params.viewer) : false;

  let filtered = db.posts.filter(
    (p) => p.moderationStatus !== "removed" || p.authorUid === viewerId || adminView
  );

  if (params.groupId) {
    filtered = filtered.filter((p) => p.groupId === params.groupId);
  }
  if (params.category && params.category !== "All") {
    filtered = filtered.filter((p) => p.category === params.category);
  }
  if (params.crop && params.crop !== "All") {
    const c = params.crop.trim().toLowerCase();
    filtered = filtered.filter((p) => p.cropName.toLowerCase().includes(c));
  }
  if (params.language && params.language !== "All") {
    const l = params.language.trim().toLowerCase();
    filtered = filtered.filter((p) => (p.language || "English").toLowerCase() === l);
  }
  if (params.authorUid) {
    filtered = filtered.filter((p) => p.authorUid === params.authorUid);
  }
  if (params.bookmarkedOnly && viewerId) {
    filtered = filtered.filter((p) => (p.bookmarkedByUids || []).includes(viewerId));
  }
  if (params.search && params.search.trim()) {
    const q = params.search.trim().toLowerCase();
    filtered = filtered.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.body.toLowerCase().includes(q) ||
        p.cropName.toLowerCase().includes(q) ||
        p.authorName.toLowerCase().includes(q) ||
        (p.showLocation !== false &&
          (p.district.toLowerCase().includes(q) || p.state.toLowerCase().includes(q)))
    );
  }

  let hydrated = filtered.map((p) => hydratePost(p, db));
  if (params.sort === "popular") {
    hydrated.sort((a, b) => {
      const scoreB = b.likesCount * 2 + b.commentsCount * 3 + b.sharesCount;
      const scoreA = a.likesCount * 2 + a.commentsCount * 3 + a.sharesCount;
      return scoreB - scoreA || b.createdAt.localeCompare(a.createdAt);
    });
  } else {
    hydrated.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  const total = hydrated.length;
  const offset = Math.max(0, Number(params.offset) || 0);
  const limit = Math.min(50, Math.max(1, Number(params.limit) || 20));
  return {
    posts: hydrated.slice(offset, offset + limit),
    total,
    hasMore: offset + limit < total,
  };
}

export function getCommunityPostById(postId: string, viewer: CommunityActor | null): CommunityPostItem {
  const db = readCommunityDb();
  const post = db.posts.find((p) => p.id === postId);
  if (!post) throw new CommunityHttpError(404, "Community post not found.");
  if (
    post.moderationStatus === "removed" &&
    post.authorUid !== viewer?.id &&
    !(viewer && isPlatformAdmin(viewer))
  ) {
    throw new CommunityHttpError(404, "Community post not found.");
  }
  return hydratePost(post, db);
}

export function createCommunityPost(
  actor: CommunityActor,
  input: {
    groupId?: string | null;
    category?: string;
    title: string;
    body: string;
    cropName?: string;
    growthStage?: string;
    state?: string;
    district?: string;
    showLocation?: boolean;
    language?: string;
    imageUrls?: string[];
    videoUrl?: string;
    isGroupAnnouncement?: boolean;
  },
  emitNotification?: CommunityNotificationSink
): { post: CommunityPostItem; generatedNotifications: CommunityNotificationItem[] } {
  enforceUserRateLimit(actor.id, "create_post", 12, 10 * 60_000);
  const db = readCommunityDb();
  const profile = ensureProfileInDb(db, actor);
  assertNotSuspended(db, actor.id);

  const title = sanitizePlainText(input.title, 180);
  const body = sanitizePlainText(input.body, 5000);
  if (title.length < 2 || body.length < 2) {
    throw new CommunityHttpError(400, "Post headline and message body are required.");
  }

  const category = ALLOWED_POST_CATEGORIES.has(input.category as CommunityPostCategory)
    ? (input.category as CommunityPostCategory)
    : "Question";

  let groupId: string | null = input.groupId ? String(input.groupId).trim() : null;
  if (groupId) {
    const group = db.groups.find((g) => g.id === groupId);
    if (!group) throw new CommunityHttpError(404, "Selected farming group does not exist.");
    const member = db.groupMembers.find((m) => m.groupId === groupId && m.userId === actor.id);
    if (!member && !isPlatformAdmin(actor)) {
      // Automatically join public group or enforce membership for private groups
      if (group.isPrivate) {
        throw new CommunityHttpError(403, "You must be a member of this private group to post.");
      }
      db.groupMembers.push({
        groupId,
        userId: actor.id,
        role: "member",
        joinedAt: new Date().toISOString(),
      });
    }
    if (
      input.isGroupAnnouncement &&
      !isPlatformAdmin(actor) &&
      member?.role !== "admin" &&
      member?.role !== "moderator"
    ) {
      throw new CommunityHttpError(403, "Only group admins or moderators can publish group announcements.");
    }
  }

  const safeImages = Array.isArray(input.imageUrls)
    ? input.imageUrls
        .map((u) => String(u).trim())
        .filter((u) => u.startsWith("/api/community/media/") || u.startsWith("https://"))
        .slice(0, 4)
    : [];
  const safeVideo =
    typeof input.videoUrl === "string" &&
    (input.videoUrl.startsWith("/api/community/media/") || input.videoUrl.startsWith("https://"))
      ? input.videoUrl.trim()
      : "";

  const mentionedUids = resolveMentionsFromText(`${title} ${body}`, db, actor.id);
  const now = new Date().toISOString();

  const record: StoredPostRecord = {
    id: `post-${crypto.randomUUID()}`,
    authorUid: actor.id,
    authorName: profile.displayName,
    authorAvatarUrl: profile.avatarUrl,
    groupId,
    category,
    title,
    body,
    cropName: sanitizePlainText(input.cropName || "General", 80) || "General",
    growthStage: sanitizePlainText(input.growthStage || "", 60),
    state: sanitizePlainText(input.state ?? profile.state, 80),
    district: sanitizePlainText(input.district ?? profile.district, 80),
    showLocation: input.showLocation !== false,
    language: sanitizePlainText(input.language || profile.preferredLanguage || "English", 40),
    imageUrls: safeImages,
    videoUrl: safeVideo,
    mentionedUids,
    isGroupAnnouncement: Boolean(input.isGroupAnnouncement && groupId),
    reactionMap: {},
    sharesCount: 0,
    bookmarkedByUids: [],
    moderationStatus: "active",
    moderationReason: "",
    createdAt: now,
    updatedAt: now,
  };

  db.posts.unshift(record);
  profile.lastActiveAt = now;

  const generatedNotifications: CommunityNotificationItem[] = [];
  for (const mUid of mentionedUids) {
    const n = createAndQueueNotification(
      db,
      {
        recipientUid: mUid,
        actorUid: actor.id,
        actorName: profile.displayName,
        eventType: "mention",
        title: `${profile.displayName} mentioned you in a post`,
        message: `"${title}"`,
        actionPath: `/community?tab=feed&post=${record.id}`,
        relatedPostId: record.id,
        relatedGroupId: groupId,
      },
      emitNotification
    );
    if (n) generatedNotifications.push(n);
  }

  if (record.isGroupAnnouncement && groupId) {
    const group = db.groups.find((g) => g.id === groupId);
    const members = db.groupMembers.filter((m) => m.groupId === groupId && m.userId !== actor.id);
    for (const m of members) {
      const n = createAndQueueNotification(
        db,
        {
          recipientUid: m.userId,
          actorUid: actor.id,
          actorName: profile.displayName,
          eventType: "group_announcement",
          title: `${group?.name || "Group"} Announcement: ${title}`,
          message: body.slice(0, 200),
          actionPath: `/community?tab=groups&group=${groupId}&post=${record.id}`,
          relatedPostId: record.id,
          relatedGroupId: groupId,
          dedupWindowMs: 5000,
        },
        emitNotification
      );
      if (n) generatedNotifications.push(n);
    }
  }

  writeCommunityDb(db);
  return { post: hydratePost(record, db), generatedNotifications };
}

export function updateCommunityPost(
  actor: CommunityActor,
  postId: string,
  input: {
    title?: string;
    body?: string;
    category?: string;
    cropName?: string;
    growthStage?: string;
    showLocation?: boolean;
    state?: string;
    district?: string;
    imageUrls?: string[];
    videoUrl?: string;
  }
): CommunityPostItem {
  const db = readCommunityDb();
  const post = db.posts.find((p) => p.id === postId);
  if (!post) throw new CommunityHttpError(404, "Post not found.");
  if (post.authorUid !== actor.id && !isPlatformAdmin(actor)) {
    throw new CommunityHttpError(403, "Only the author or an administrator can edit this post.");
  }

  if (typeof input.title === "string") {
    const t = sanitizePlainText(input.title, 180);
    if (t.length < 2) throw new CommunityHttpError(400, "Headline is too short.");
    post.title = t;
  }
  if (typeof input.body === "string") {
    const b = sanitizePlainText(input.body, 5000);
    if (b.length < 2) throw new CommunityHttpError(400, "Post body is too short.");
    post.body = b;
  }
  if (input.category && ALLOWED_POST_CATEGORIES.has(input.category as CommunityPostCategory)) {
    post.category = input.category as CommunityPostCategory;
  }
  if (typeof input.cropName === "string") {
    post.cropName = sanitizePlainText(input.cropName, 80) || "General";
  }
  if (typeof input.growthStage === "string") {
    post.growthStage = sanitizePlainText(input.growthStage, 60);
  }
  if (typeof input.showLocation === "boolean") {
    post.showLocation = input.showLocation;
  }
  if (typeof input.state === "string") post.state = sanitizePlainText(input.state, 80);
  if (typeof input.district === "string") post.district = sanitizePlainText(input.district, 80);
  if (Array.isArray(input.imageUrls)) {
    post.imageUrls = input.imageUrls
      .map((u) => String(u).trim())
      .filter((u) => u.startsWith("/api/community/media/") || u.startsWith("https://"))
      .slice(0, 4);
  }
  if (typeof input.videoUrl === "string") {
    post.videoUrl =
      input.videoUrl.startsWith("/api/community/media/") || input.videoUrl.startsWith("https://")
        ? input.videoUrl.trim()
        : "";
  }
  post.updatedAt = new Date().toISOString();
  writeCommunityDb(db);
  return hydratePost(post, db);
}

export function deleteCommunityPost(actor: CommunityActor, postId: string): { deletedPostId: string } {
  const db = readCommunityDb();
  const idx = db.posts.findIndex((p) => p.id === postId);
  if (idx < 0) throw new CommunityHttpError(404, "Post not found.");
  const target = db.posts[idx];
  if (target.authorUid !== actor.id && !isPlatformAdmin(actor)) {
    throw new CommunityHttpError(403, "Only the post author or an administrator can delete this post.");
  }
  db.posts.splice(idx, 1);
  db.comments = db.comments.filter((c) => c.postId !== postId);
  db.reports = db.reports.filter((r) => r.postId !== postId);
  writeCommunityDb(db);
  return { deletedPostId: postId };
}

export function shareCommunityPost(postId: string): CommunityPostItem {
  const db = readCommunityDb();
  const post = db.posts.find((p) => p.id === postId);
  if (!post) throw new CommunityHttpError(404, "Post not found.");
  post.sharesCount = (post.sharesCount || 0) + 1;
  post.updatedAt = new Date().toISOString();
  writeCommunityDb(db);
  return hydratePost(post, db);
}

export function toggleReactionOnPost(
  actor: CommunityActor,
  postId: string,
  reactionType: CommunityReactionType = "like",
  emitNotification?: CommunityNotificationSink
): {
  post: CommunityPostItem;
  active: boolean;
} {
  enforceUserRateLimit(actor.id, "react_post", 60, 60_000);
  const db = readCommunityDb();
  const profile = ensureProfileInDb(db, actor);
  const post = db.posts.find((p) => p.id === postId);
  if (!post || post.moderationStatus === "removed") {
    throw new CommunityHttpError(404, "Post not found.");
  }

  if (!post.reactionMap) post.reactionMap = {};
  const existing = post.reactionMap[actor.id];
  let active = true;
  if (existing && existing === reactionType) {
    delete post.reactionMap[actor.id];
    active = false;
  } else {
    post.reactionMap[actor.id] = reactionType;
    active = true;
    createAndQueueNotification(
      db,
      {
        recipientUid: post.authorUid,
        actorUid: actor.id,
        actorName: profile.displayName,
        eventType: "post_like",
        title: `${profile.displayName} reacted to your post`,
        message: `Your post "${post.title}" received a ${reactionType} reaction.`,
        actionPath: `/community?tab=feed&post=${post.id}`,
        relatedPostId: post.id,
        relatedGroupId: post.groupId,
        dedupWindowMs: 120_000,
      },
      emitNotification
    );
  }

  writeCommunityDb(db);
  return { post: hydratePost(post, db), active };
}

export function toggleBookmarkPost(actor: CommunityActor, postId: string): { post: CommunityPostItem; bookmarked: boolean } {
  const db = readCommunityDb();
  const post = db.posts.find((p) => p.id === postId);
  if (!post || post.moderationStatus === "removed") {
    throw new CommunityHttpError(404, "Post not found.");
  }
  const list = new Set(post.bookmarkedByUids || []);
  let bookmarked = false;
  if (list.has(actor.id)) {
    list.delete(actor.id);
    bookmarked = false;
  } else {
    list.add(actor.id);
    bookmarked = true;
  }
  post.bookmarkedByUids = Array.from(list);
  writeCommunityDb(db);
  return { post: hydratePost(post, db), bookmarked };
}

export function addCommentToPost(
  actor: CommunityActor,
  postId: string,
  input: { body: string; parentCommentId?: string | null },
  emitNotification?: CommunityNotificationSink
): { comment: CommunityComment; post: CommunityPostItem } {
  enforceUserRateLimit(actor.id, "add_comment", 30, 5 * 60_000);
  const db = readCommunityDb();
  const profile = ensureProfileInDb(db, actor);
  assertNotSuspended(db, actor.id);

  const post = db.posts.find((p) => p.id === postId);
  if (!post || post.moderationStatus === "removed") {
    throw new CommunityHttpError(404, "Post not found.");
  }

  const body = sanitizePlainText(input.body, 2000);
  if (!body) throw new CommunityHttpError(400, "Comment cannot be empty.");

  let parentComment: StoredCommentRecord | undefined;
  if (input.parentCommentId) {
    parentComment = db.comments.find((c) => c.id === input.parentCommentId && c.postId === postId);
    if (!parentComment) {
      throw new CommunityHttpError(404, "Parent comment not found.");
    }
  }

  const mentionedUids = resolveMentionsFromText(body, db, actor.id);
  const now = new Date().toISOString();
  const comment: StoredCommentRecord = {
    id: `cmt-${crypto.randomUUID()}`,
    postId,
    parentCommentId: parentComment?.id || null,
    authorUid: actor.id,
    authorName: profile.displayName,
    authorAvatarUrl: profile.avatarUrl,
    body,
    mentionedUids,
    moderationStatus: "active",
    createdAt: now,
    updatedAt: now,
  };

  db.comments.push(comment);
  profile.lastActiveAt = now;

  // Notify post author
  createAndQueueNotification(
    db,
    {
      recipientUid: post.authorUid,
      actorUid: actor.id,
      actorName: profile.displayName,
      eventType: "post_comment",
      title: `${profile.displayName} commented on your post`,
      message: body.slice(0, 180),
      actionPath: `/community?tab=feed&post=${post.id}`,
      relatedPostId: post.id,
      relatedGroupId: post.groupId,
      dedupWindowMs: 10_000,
    },
    emitNotification
  );

  // Notify parent comment author on nested reply
  if (parentComment && parentComment.authorUid !== post.authorUid) {
    createAndQueueNotification(
      db,
      {
        recipientUid: parentComment.authorUid,
        actorUid: actor.id,
        actorName: profile.displayName,
        eventType: "comment_reply",
        title: `${profile.displayName} replied to your comment`,
        message: body.slice(0, 180),
        actionPath: `/community?tab=feed&post=${post.id}`,
        relatedPostId: post.id,
        relatedGroupId: post.groupId,
        dedupWindowMs: 10_000,
      },
      emitNotification
    );
  }

  // Notify other participants who replied earlier in the same discussion
  const priorParticipantUids = new Set(
    db.comments
      .filter((c) => c.postId === postId && c.id !== comment.id)
      .map((c) => c.authorUid)
  );
  for (const pUid of priorParticipantUids) {
    if (pUid === actor.id || pUid === post.authorUid || pUid === parentComment?.authorUid) continue;
    createAndQueueNotification(
      db,
      {
        recipientUid: pUid,
        actorUid: actor.id,
        actorName: profile.displayName,
        eventType: "followed_discussion",
        title: `New update on "${post.title}"`,
        message: `${profile.displayName}: ${body.slice(0, 140)}`,
        actionPath: `/community?tab=feed&post=${post.id}`,
        relatedPostId: post.id,
        relatedGroupId: post.groupId,
        dedupWindowMs: 45_000,
      },
      emitNotification
    );
  }

  for (const mUid of mentionedUids) {
    createAndQueueNotification(
      db,
      {
        recipientUid: mUid,
        actorUid: actor.id,
        actorName: profile.displayName,
        eventType: "mention",
        title: `${profile.displayName} mentioned you in a comment`,
        message: body.slice(0, 180),
        actionPath: `/community?tab=feed&post=${post.id}`,
        relatedPostId: post.id,
        relatedGroupId: post.groupId,
        dedupWindowMs: 10_000,
      },
      emitNotification
    );
  }

  writeCommunityDb(db);
  return { comment, post: hydratePost(post, db) };
}

export function updateComment(actor: CommunityActor, commentId: string, bodyRaw: string): CommunityComment {
  const db = readCommunityDb();
  const comment = db.comments.find((c) => c.id === commentId);
  if (!comment) throw new CommunityHttpError(404, "Comment not found.");
  if (comment.authorUid !== actor.id && !isPlatformAdmin(actor)) {
    throw new CommunityHttpError(403, "Only the comment author or an administrator can edit this comment.");
  }
  const body = sanitizePlainText(bodyRaw, 2000);
  if (!body) throw new CommunityHttpError(400, "Comment cannot be empty.");
  comment.body = body;
  comment.updatedAt = new Date().toISOString();
  writeCommunityDb(db);
  return comment;
}

export function deleteComment(actor: CommunityActor, commentId: string): { postId: string; commentId: string; commentsCount: number } {
  const db = readCommunityDb();
  const comment = db.comments.find((c) => c.id === commentId);
  if (!comment) throw new CommunityHttpError(404, "Comment not found.");
  if (comment.authorUid !== actor.id && !isPlatformAdmin(actor)) {
    throw new CommunityHttpError(403, "Only the comment author or an administrator can delete this comment.");
  }
  const postId = comment.postId;
  db.comments = db.comments.filter((c) => c.id !== commentId && c.parentCommentId !== commentId);
  writeCommunityDb(db);
  const remaining = db.comments.filter((c) => c.postId === postId && c.moderationStatus !== "removed").length;
  return { postId, commentId, commentsCount: remaining };
}

export function reportCommunityContent(
  actor: CommunityActor,
  postId: string,
  input: { reason: string; details?: string; commentId?: string | null }
): CommunityReportItem {
  const db = readCommunityDb();
  const profile = ensureProfileInDb(db, actor);
  const post = db.posts.find((p) => p.id === postId);
  if (!post) throw new CommunityHttpError(404, "Post not found.");

  const reason = sanitizePlainText(input.reason, 200);
  if (reason.length < 3) throw new CommunityHttpError(400, "Please choose or describe a report reason.");

  const now = new Date().toISOString();
  const report: CommunityReportItem = {
    id: `rep-${crypto.randomUUID()}`,
    postId,
    postTitle: post.title,
    commentId: input.commentId || null,
    reporterUid: actor.id,
    reporterName: profile.displayName,
    reason,
    details: sanitizePlainText(input.details || "", 1000),
    status: "open",
    reviewedByEmail: null,
    reviewedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  db.reports.unshift(report);
  writeCommunityDb(db);
  return report;
}

// =============================================================================
// Farmer Profiles & Follow Network
// =============================================================================
export function listPublicProfiles(viewer: CommunityActor | null): CommunityPublicProfile[] {
  const db = readCommunityDb();
  return Object.values(db.profiles).map((p) =>
    projectPublicProfile(p, viewer?.id || null, false, db)
  );
}

export function getPublicProfileByUid(uid: string, viewer: CommunityActor | null): CommunityPublicProfile {
  const db = readCommunityDb();
  const p = db.profiles[uid];
  if (!p) throw new CommunityHttpError(404, "Farmer profile not found.");
  return projectPublicProfile(p, viewer?.id || null, viewer ? isPlatformAdmin(viewer) : false, db);
}

export function updateMyProfile(
  actor: CommunityActor,
  input: {
    displayName?: string;
    avatarUrl?: string;
    state?: string;
    district?: string;
    showLocation?: boolean;
    preferredLanguage?: string;
    farmingExperienceYears?: number;
    bio?: string;
    cropsCultivated?: string[];
    farmingInterests?: string[];
    showOnlineStatus?: boolean;
  }
): CommunityPublicProfile {
  const db = readCommunityDb();
  const profile = ensureProfileInDb(db, actor);

  if (typeof input.displayName === "string") {
    const clean = sanitizePlainText(input.displayName, 80);
    if (clean.length < 2) throw new CommunityHttpError(400, "Display name must be at least 2 characters.");
    profile.displayName = clean;
  }
  if (typeof input.avatarUrl === "string") {
    const cleanUrl = input.avatarUrl.trim();
    if (!cleanUrl || cleanUrl.startsWith("/api/community/media/") || cleanUrl.startsWith("https://")) {
      profile.avatarUrl = cleanUrl;
    }
  }
  if (typeof input.state === "string") profile.state = sanitizePlainText(input.state, 80);
  if (typeof input.district === "string") profile.district = sanitizePlainText(input.district, 80);
  if (typeof input.showLocation === "boolean") profile.showLocation = input.showLocation;
  if (typeof input.preferredLanguage === "string" && input.preferredLanguage.trim()) {
    profile.preferredLanguage = sanitizePlainText(input.preferredLanguage, 40);
  }
  if (typeof input.farmingExperienceYears === "number" && Number.isFinite(input.farmingExperienceYears)) {
    profile.farmingExperienceYears = Math.max(0, Math.min(90, Math.round(input.farmingExperienceYears)));
  }
  if (typeof input.bio === "string") profile.bio = sanitizePlainText(input.bio, 600);
  if (Array.isArray(input.cropsCultivated)) {
    profile.cropsCultivated = input.cropsCultivated
      .map((c) => sanitizePlainText(c, 50))
      .filter(Boolean)
      .slice(0, 20);
  }
  if (Array.isArray(input.farmingInterests)) {
    profile.farmingInterests = input.farmingInterests
      .map((c) => sanitizePlainText(c, 60))
      .filter(Boolean)
      .slice(0, 20);
  }
  if (typeof input.showOnlineStatus === "boolean") {
    profile.showOnlineStatus = input.showOnlineStatus;
  }
  profile.updatedAt = new Date().toISOString();
  profile.lastActiveAt = profile.updatedAt;
  writeCommunityDb(db);
  return projectPublicProfile(profile, actor.id, false, db);
}

export function toggleFollowFarmer(
  actor: CommunityActor,
  targetUid: string
): { myProfile: CommunityPublicProfile; targetProfile: CommunityPublicProfile; following: boolean } {
  if (actor.id === targetUid) {
    throw new CommunityHttpError(400, "You cannot follow yourself.");
  }
  const db = readCommunityDb();
  const me = ensureProfileInDb(db, actor);
  const target = db.profiles[targetUid];
  if (!target) throw new CommunityHttpError(404, "Target farmer profile not found.");

  const myFollowing = new Set(me.followingUids || []);
  const targetFollowers = new Set(target.followerUids || []);
  let following = false;

  if (myFollowing.has(targetUid)) {
    myFollowing.delete(targetUid);
    targetFollowers.delete(actor.id);
    following = false;
  } else {
    myFollowing.add(targetUid);
    targetFollowers.add(actor.id);
    following = true;
  }

  me.followingUids = Array.from(myFollowing);
  target.followerUids = Array.from(targetFollowers);
  writeCommunityDb(db);

  return {
    myProfile: projectPublicProfile(me, actor.id, false, db),
    targetProfile: projectPublicProfile(target, actor.id, false, db),
    following,
  };
}

// =============================================================================
// Farming Groups, Roles & Group Chat
// =============================================================================
export function listCommunityGroups(viewer: CommunityActor | null): CommunityGroup[] {
  const db = readCommunityDb();
  return db.groups
    .filter(
      (g) =>
        !g.isPrivate ||
        (viewer && (isPlatformAdmin(viewer) || db.groupMembers.some((m) => m.groupId === g.id && m.userId === viewer.id)))
    )
    .map((g) => hydrateGroup(g, db, viewer?.id || null, false));
}

export function getCommunityGroupDetail(groupId: string, viewer: CommunityActor | null): CommunityGroup {
  const db = readCommunityDb();
  const g = db.groups.find((item) => item.id === groupId || item.slug === groupId);
  if (!g) throw new CommunityHttpError(404, "Farming community group not found.");
  if (
    g.isPrivate &&
    (!viewer || (!isPlatformAdmin(viewer) && !db.groupMembers.some((m) => m.groupId === g.id && m.userId === viewer.id)))
  ) {
    throw new CommunityHttpError(403, "This private group is restricted to invited members.");
  }
  return hydrateGroup(g, db, viewer?.id || null, true);
}

export function createCommunityGroup(
  actor: CommunityActor,
  input: {
    name: string;
    description?: string;
    category?: string;
    regionFocus?: string;
    cropFocus?: string;
    isPrivate?: boolean;
  }
): CommunityGroup {
  enforceUserRateLimit(actor.id, "create_group", 5, 30 * 60_000);
  const db = readCommunityDb();
  ensureProfileInDb(db, actor);
  assertNotSuspended(db, actor.id);

  const name = sanitizePlainText(input.name, 100);
  if (name.length < 3) throw new CommunityHttpError(400, "Group name must be at least 3 characters.");

  const baseSlug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "farming-group";
  const slug = `${baseSlug}-${crypto.randomUUID().slice(0, 6)}`;
  const now = new Date().toISOString();

  const group: StoredGroupRecord = {
    id: `grp-${crypto.randomUUID()}`,
    slug,
    name,
    description: sanitizePlainText(input.description || "", 1000),
    category: sanitizePlainText(input.category || "Farmer Circle", 60) || "Farmer Circle",
    regionFocus: sanitizePlainText(input.regionFocus || "All India", 80) || "All India",
    cropFocus: sanitizePlainText(input.cropFocus || "Mixed Crops", 80) || "Mixed Crops",
    coverImageUrl: "",
    isOfficial: false,
    isPrivate: Boolean(input.isPrivate),
    createdBy: actor.id,
    createdAt: now,
    updatedAt: now,
  };

  db.groups.push(group);
  db.groupMembers.push({
    groupId: group.id,
    userId: actor.id,
    role: "admin",
    joinedAt: now,
  });

  // Automatically provision the group's chat conversation
  db.conversations.push({
    id: `conv-grp-${group.id}`,
    conversationType: "group",
    groupId: group.id,
    participantUids: [actor.id],
    lastMessagePreview: "Group discussion opened",
    lastMessageAt: now,
    createdAt: now,
    updatedAt: now,
  });

  writeCommunityDb(db);
  return hydrateGroup(group, db, actor.id, true);
}

export function joinCommunityGroup(actor: CommunityActor, groupId: string): CommunityGroup {
  const db = readCommunityDb();
  ensureProfileInDb(db, actor);
  const group = db.groups.find((g) => g.id === groupId);
  if (!group) throw new CommunityHttpError(404, "Group not found.");
  if (group.isPrivate && !isPlatformAdmin(actor)) {
    throw new CommunityHttpError(403, "Private groups require an invitation from a group admin.");
  }

  const already = db.groupMembers.find((m) => m.groupId === groupId && m.userId === actor.id);
  const now = new Date().toISOString();
  if (!already) {
    db.groupMembers.push({
      groupId,
      userId: actor.id,
      role: "member",
      joinedAt: now,
    });
  }

  let conv = db.conversations.find((c) => c.conversationType === "group" && c.groupId === groupId);
  if (!conv) {
    conv = {
      id: `conv-grp-${group.id}`,
      conversationType: "group",
      groupId,
      participantUids: [actor.id],
      lastMessagePreview: `${group.name} chat`,
      lastMessageAt: now,
      createdAt: now,
      updatedAt: now,
    };
    db.conversations.push(conv);
  } else if (!conv.participantUids.includes(actor.id)) {
    conv.participantUids.push(actor.id);
  }

  writeCommunityDb(db);
  return hydrateGroup(group, db, actor.id, true);
}

export function leaveCommunityGroup(actor: CommunityActor, groupId: string): CommunityGroup {
  const db = readCommunityDb();
  const group = db.groups.find((g) => g.id === groupId);
  if (!group) throw new CommunityHttpError(404, "Group not found.");

  db.groupMembers = db.groupMembers.filter((m) => !(m.groupId === groupId && m.userId === actor.id));
  const conv = db.conversations.find((c) => c.conversationType === "group" && c.groupId === groupId);
  if (conv) {
    conv.participantUids = conv.participantUids.filter((u) => u !== actor.id);
  }
  writeCommunityDb(db);
  return hydrateGroup(group, db, actor.id, true);
}

export function updateGroupMemberRole(
  actor: CommunityActor,
  groupId: string,
  targetUserId: string,
  nextRole: CommunityGroupRole
): CommunityGroup {
  const db = readCommunityDb();
  const group = db.groups.find((g) => g.id === groupId);
  if (!group) throw new CommunityHttpError(404, "Group not found.");

  const actorMembership = db.groupMembers.find((m) => m.groupId === groupId && m.userId === actor.id);
  if (!isPlatformAdmin(actor) && actorMembership?.role !== "admin") {
    throw new CommunityHttpError(403, "Only group administrators can assign roles.");
  }

  const targetMembership = db.groupMembers.find(
    (m) => m.groupId === groupId && m.userId === targetUserId
  );
  if (!targetMembership) {
    throw new CommunityHttpError(404, "Target farmer is not a member of this group.");
  }
  targetMembership.role = nextRole;
  writeCommunityDb(db);
  return hydrateGroup(group, db, actor.id, true);
}

export function inviteFarmerToGroup(
  actor: CommunityActor,
  groupId: string,
  targetUserId: string,
  emitNotification?: CommunityNotificationSink
): CommunityGroup {
  const db = readCommunityDb();
  const actorProfile = ensureProfileInDb(db, actor);
  const group = db.groups.find((g) => g.id === groupId);
  if (!group) throw new CommunityHttpError(404, "Group not found.");
  const targetProfile = db.profiles[targetUserId];
  if (!targetProfile) throw new CommunityHttpError(404, "Target farmer profile not found.");

  const actorMem = db.groupMembers.find((m) => m.groupId === groupId && m.userId === actor.id);
  if (group.isPrivate && !isPlatformAdmin(actor) && actorMem?.role !== "admin" && actorMem?.role !== "moderator") {
    throw new CommunityHttpError(403, "Only private group admins/moderators can invite members.");
  }

  const now = new Date().toISOString();
  if (!db.groupMembers.some((m) => m.groupId === groupId && m.userId === targetUserId)) {
    db.groupMembers.push({
      groupId,
      userId: targetUserId,
      role: "member",
      joinedAt: now,
    });
  }

  let conv = db.conversations.find((c) => c.conversationType === "group" && c.groupId === groupId);
  if (!conv) {
    conv = {
      id: `conv-grp-${group.id}`,
      conversationType: "group",
      groupId,
      participantUids: [targetUserId],
      lastMessagePreview: `${group.name} chat`,
      lastMessageAt: now,
      createdAt: now,
      updatedAt: now,
    };
    db.conversations.push(conv);
  } else if (!conv.participantUids.includes(targetUserId)) {
    conv.participantUids.push(targetUserId);
  }

  createAndQueueNotification(
    db,
    {
      recipientUid: targetUserId,
      actorUid: actor.id,
      actorName: actorProfile.displayName,
      eventType: "group_invite",
      title: `Invited to ${group.name}`,
      message: `${actorProfile.displayName} invited you to join the "${group.name}" farming group.`,
      actionPath: `/community?tab=groups&group=${groupId}`,
      relatedGroupId: groupId,
      dedupWindowMs: 10_000,
    },
    emitNotification
  );

  writeCommunityDb(db);
  return hydrateGroup(group, db, actor.id, true);
}

// =============================================================================
// Direct Messages & Group Chat (Strict Participant-Only Access)
// =============================================================================
function hydrateConversation(
  conv: StoredConversationRecord,
  db: CommunityDatabaseState,
  viewerUid: string
): CommunityConversation {
  const group = conv.groupId ? db.groups.find((g) => g.id === conv.groupId) : null;
  const participants = conv.participantUids.map((uid) => {
    const p = db.profiles[uid];
    const visibleOnline = (p?.showOnlineStatus !== false || uid === viewerUid) && activePresenceUserIds.has(uid);
    return {
      userId: uid,
      displayName: p?.displayName || "Farmer",
      avatarUrl: p?.avatarUrl || "",
      isOnline: visibleOnline,
      showOnlineStatus: p?.showOnlineStatus !== false,
    };
  });

  const unreadCount = db.messages.filter(
    (m) =>
      m.conversationId === conv.id &&
      m.senderUid !== viewerUid &&
      !m.readByUids.includes(viewerUid)
  ).length;

  return {
    id: conv.id,
    conversationType: conv.conversationType,
    groupId: conv.groupId,
    groupName: group?.name,
    participantUids: conv.participantUids,
    participants,
    lastMessagePreview: conv.lastMessagePreview,
    lastMessageAt: conv.lastMessageAt,
    unreadCount,
    createdAt: conv.createdAt,
    updatedAt: conv.updatedAt,
  };
}

function hydrateMessage(msg: StoredMessageRecord, db: CommunityDatabaseState): CommunityMessage {
  const sender = db.profiles[msg.senderUid];
  const quoted = msg.replyToMessageId
    ? db.messages.find((m) => m.id === msg.replyToMessageId)
    : undefined;

  return {
    id: msg.id,
    conversationId: msg.conversationId,
    senderUid: msg.senderUid,
    senderName: sender?.displayName || msg.senderName,
    senderAvatarUrl: sender?.avatarUrl || msg.senderAvatarUrl || "",
    replyToMessageId: msg.replyToMessageId,
    replyToPreview: quoted
      ? { senderName: quoted.senderName, body: quoted.body.slice(0, 120) }
      : null,
    body: msg.body,
    mediaUrl: msg.mediaUrl || "",
    deliveryStatus: msg.deliveryStatus,
    readByUids: Array.isArray(msg.readByUids) ? msg.readByUids : [],
    createdAt: msg.createdAt,
    updatedAt: msg.updatedAt,
  };
}

export function canUserAccessConversation(
  db: CommunityDatabaseState,
  conv: StoredConversationRecord,
  userId: string
): boolean {
  if (conv.conversationType === "direct") {
    return conv.participantUids.includes(userId);
  }
  if (conv.groupId) {
    return db.groupMembers.some((m) => m.groupId === conv.groupId && m.userId === userId);
  }
  return conv.participantUids.includes(userId);
}

export function listMyConversations(actor: CommunityActor): CommunityConversation[] {
  const db = readCommunityDb();
  ensureProfileInDb(db, actor);
  writeCommunityDb(db);

  return db.conversations
    .filter((c) => canUserAccessConversation(db, c, actor.id))
    .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt))
    .map((c) => hydrateConversation(c, db, actor.id));
}

export function startOrGetDirectConversation(
  actor: CommunityActor,
  targetUserId: string
): CommunityConversation {
  if (actor.id === targetUserId) {
    throw new CommunityHttpError(400, "Cannot open a direct message thread with yourself.");
  }
  const db = readCommunityDb();
  ensureProfileInDb(db, actor);
  const target = db.profiles[targetUserId];
  if (!target) {
    throw new CommunityHttpError(404, "Target farmer profile not found.");
  }

  let existing = db.conversations.find(
    (c) =>
      c.conversationType === "direct" &&
      c.participantUids.length === 2 &&
      c.participantUids.includes(actor.id) &&
      c.participantUids.includes(targetUserId)
  );
  if (!existing) {
    const now = new Date().toISOString();
    existing = {
      id: `conv-dm-${crypto.randomUUID()}`,
      conversationType: "direct",
      groupId: null,
      participantUids: [actor.id, targetUserId],
      lastMessagePreview: "Direct conversation started",
      lastMessageAt: now,
      createdAt: now,
      updatedAt: now,
    };
    db.conversations.unshift(existing);
    writeCommunityDb(db);
  }
  return hydrateConversation(existing, db, actor.id);
}

export function getOrCreateGroupConversation(actor: CommunityActor, groupId: string): CommunityConversation {
  const db = readCommunityDb();
  ensureProfileInDb(db, actor);
  const group = db.groups.find((g) => g.id === groupId);
  if (!group) throw new CommunityHttpError(404, "Group not found.");
  const isMember = db.groupMembers.some((m) => m.groupId === groupId && m.userId === actor.id);
  if (!isMember) {
    throw new CommunityHttpError(403, "Join this group first to access group chat.");
  }

  let conv = db.conversations.find((c) => c.conversationType === "group" && c.groupId === groupId);
  if (!conv) {
    const now = new Date().toISOString();
    const memberUids = db.groupMembers.filter((m) => m.groupId === groupId).map((m) => m.userId);
    conv = {
      id: `conv-grp-${groupId}`,
      conversationType: "group",
      groupId,
      participantUids: memberUids,
      lastMessagePreview: `${group.name} discussion opened`,
      lastMessageAt: now,
      createdAt: now,
      updatedAt: now,
    };
    db.conversations.push(conv);
    writeCommunityDb(db);
  }
  return hydrateConversation(conv, db, actor.id);
}

export function listConversationMessages(actor: CommunityActor, conversationId: string): CommunityMessage[] {
  const db = readCommunityDb();
  const conv = db.conversations.find((c) => c.id === conversationId);
  if (!conv) throw new CommunityHttpError(404, "Conversation not found.");
  if (!canUserAccessConversation(db, conv, actor.id)) {
    throw new CommunityHttpError(403, "You are not authorized to view messages in this conversation.");
  }
  return db.messages
    .filter((m) => m.conversationId === conversationId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(-150)
    .map((m) => hydrateMessage(m, db));
}

export function sendConversationMessage(
  actor: CommunityActor,
  conversationId: string,
  input: { body: string; replyToMessageId?: string | null; mediaUrl?: string },
  emitNotification?: CommunityNotificationSink
): {
  message: CommunityMessage;
  conversation: CommunityConversation;
  recipientUids: string[];
} {
  enforceUserRateLimit(actor.id, "send_message", 45, 60_000);
  const db = readCommunityDb();
  const profile = ensureProfileInDb(db, actor);
  assertNotSuspended(db, actor.id);

  const conv = db.conversations.find((c) => c.id === conversationId);
  if (!conv) throw new CommunityHttpError(404, "Conversation not found.");
  if (!canUserAccessConversation(db, conv, actor.id)) {
    throw new CommunityHttpError(403, "You are not a participant of this conversation.");
  }

  const body = sanitizePlainText(input.body, 3000);
  const mediaUrl =
    typeof input.mediaUrl === "string" &&
    (input.mediaUrl.startsWith("/api/community/media/") || input.mediaUrl.startsWith("https://"))
      ? input.mediaUrl.trim()
      : "";
  if (!body && !mediaUrl) {
    throw new CommunityHttpError(400, "Message text or media attachment is required.");
  }

  let replyToId: string | null = null;
  if (input.replyToMessageId) {
    const quoted = db.messages.find(
      (m) => m.id === input.replyToMessageId && m.conversationId === conversationId
    );
    if (quoted) replyToId = quoted.id;
  }

  const now = new Date().toISOString();
  const msg: StoredMessageRecord = {
    id: `msg-${crypto.randomUUID()}`,
    conversationId,
    senderUid: actor.id,
    senderName: profile.displayName,
    senderAvatarUrl: profile.avatarUrl,
    replyToMessageId: replyToId,
    body: body || "[Attachment]",
    mediaUrl,
    deliveryStatus: "delivered",
    readByUids: [actor.id],
    createdAt: now,
    updatedAt: now,
  };

  db.messages.push(msg);
  conv.lastMessagePreview = `${profile.displayName}: ${(body || "Shared media").slice(0, 90)}`;
  conv.lastMessageAt = now;
  conv.updatedAt = now;
  profile.lastActiveAt = now;

  const recipientUids =
    conv.conversationType === "direct"
      ? conv.participantUids.filter((uid) => uid !== actor.id)
      : db.groupMembers
          .filter((m) => m.groupId === conv.groupId && m.userId !== actor.id)
          .map((m) => m.userId);

  const group = conv.groupId ? db.groups.find((g) => g.id === conv.groupId) : null;
  for (const rUid of recipientUids) {
    createAndQueueNotification(
      db,
      {
        recipientUid: rUid,
        actorUid: actor.id,
        actorName: profile.displayName,
        eventType: "direct_message",
        title:
          conv.conversationType === "group"
            ? `${group?.name || "Group"} message from ${profile.displayName}`
            : `New message from ${profile.displayName}`,
        message: (body || "Shared media").slice(0, 160),
        actionPath: `/community?tab=messages&conv=${conv.id}`,
        relatedGroupId: conv.groupId,
        relatedConversationId: conv.id,
        dedupWindowMs: 15_000,
      },
      emitNotification
    );
  }

  writeCommunityDb(db);
  return {
    message: hydrateMessage(msg, db),
    conversation: hydrateConversation(conv, db, actor.id),
    recipientUids,
  };
}

export function markConversationMessagesRead(
  actor: CommunityActor,
  conversationId: string
): { messageIds: string[]; readAt: string; participantUids: string[] } {
  const db = readCommunityDb();
  const conv = db.conversations.find((c) => c.id === conversationId);
  if (!conv) throw new CommunityHttpError(404, "Conversation not found.");
  if (!canUserAccessConversation(db, conv, actor.id)) {
    throw new CommunityHttpError(403, "You are not authorized for this conversation.");
  }

  const readAt = new Date().toISOString();
  const updatedIds: string[] = [];
  for (const m of db.messages) {
    if (m.conversationId === conversationId && !m.readByUids.includes(actor.id)) {
      m.readByUids.push(actor.id);
      if (m.senderUid !== actor.id) {
        m.deliveryStatus = "read";
      }
      m.updatedAt = readAt;
      updatedIds.push(m.id);
    }
  }
  if (updatedIds.length > 0) {
    writeCommunityDb(db);
  }
  return { messageIds: updatedIds, readAt, participantUids: conv.participantUids };
}

// =============================================================================
// Community Notifications & Preferences
// =============================================================================
export function listMyCommunityNotifications(actor: CommunityActor) {
  const db = readCommunityDb();
  const list = db.notifications
    .filter((n) => n.recipientUid === actor.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 120);
  const prefs = db.notificationPreferences[actor.id] || defaultNotifPreferences(actor.id);
  return { notifications: list, preferences: prefs };
}

export function markCommunityNotificationRead(actor: CommunityActor, notificationId: string) {
  const db = readCommunityDb();
  const target = db.notifications.find(
    (n) => n.id === notificationId && n.recipientUid === actor.id
  );
  if (!target) throw new CommunityHttpError(404, "Notification not found.");
  target.isRead = true;
  target.readAt = new Date().toISOString();
  writeCommunityDb(db);
  return target;
}

export function markAllCommunityNotificationsRead(actor: CommunityActor) {
  const db = readCommunityDb();
  const now = new Date().toISOString();
  let count = 0;
  for (const n of db.notifications) {
    if (n.recipientUid === actor.id && !n.isRead) {
      n.isRead = true;
      n.readAt = now;
      count += 1;
    }
  }
  writeCommunityDb(db);
  return { ok: true, count };
}

export function deleteCommunityNotification(actor: CommunityActor, notificationId: string) {
  const db = readCommunityDb();
  const before = db.notifications.length;
  db.notifications = db.notifications.filter(
    (n) => !(n.id === notificationId && n.recipientUid === actor.id)
  );
  if (db.notifications.length === before) {
    throw new CommunityHttpError(404, "Notification not found.");
  }
  writeCommunityDb(db);
  return { ok: true };
}

export function updateCommunityNotificationPreferences(
  actor: CommunityActor,
  patch: Partial<CommunityNotificationPreferences>
): CommunityNotificationPreferences {
  const db = readCommunityDb();
  const existing = db.notificationPreferences[actor.id] || defaultNotifPreferences(actor.id);
  const updated: CommunityNotificationPreferences = {
    userId: actor.id,
    postLikes: typeof patch.postLikes === "boolean" ? patch.postLikes : existing.postLikes,
    postComments: typeof patch.postComments === "boolean" ? patch.postComments : existing.postComments,
    commentReplies: typeof patch.commentReplies === "boolean" ? patch.commentReplies : existing.commentReplies,
    directMessages: typeof patch.directMessages === "boolean" ? patch.directMessages : existing.directMessages,
    mentions: typeof patch.mentions === "boolean" ? patch.mentions : existing.mentions,
    groupActivity: typeof patch.groupActivity === "boolean" ? patch.groupActivity : existing.groupActivity,
    followedDiscussions:
      typeof patch.followedDiscussions === "boolean"
        ? patch.followedDiscussions
        : existing.followedDiscussions,
    adminNotices: typeof patch.adminNotices === "boolean" ? patch.adminNotices : existing.adminNotices,
    browserPushEnabled:
      typeof patch.browserPushEnabled === "boolean"
        ? patch.browserPushEnabled
        : existing.browserPushEnabled,
    updatedAt: new Date().toISOString(),
  };
  db.notificationPreferences[actor.id] = updated;
  writeCommunityDb(db);
  return updated;
}

// =============================================================================
// Community Unified Search & Discovery
// =============================================================================
export function searchCommunity(params: {
  viewer: CommunityActor | null;
  query?: string;
  crop?: string;
  location?: string;
  language?: string;
  category?: string;
  sort?: "recent" | "popular";
}): CommunitySearchResults {
  const db = readCommunityDb();
  const q = (params.query || "").trim().toLowerCase();
  const cropFilter = (params.crop || "").trim().toLowerCase();
  const locFilter = (params.location || "").trim().toLowerCase();
  const langFilter = (params.language || "").trim().toLowerCase();
  const catFilter = (params.category || "").trim();

  const matchesPost = (p: StoredPostRecord): boolean => {
    if (p.moderationStatus === "removed") return false;
    if (catFilter && catFilter !== "All" && p.category !== catFilter) return false;
    if (cropFilter && cropFilter !== "all" && !p.cropName.toLowerCase().includes(cropFilter)) return false;
    if (langFilter && langFilter !== "all" && (p.language || "English").toLowerCase() !== langFilter) {
      return false;
    }
    if (
      locFilter &&
      locFilter !== "all" &&
      (p.showLocation === false ||
        (!p.state.toLowerCase().includes(locFilter) && !p.district.toLowerCase().includes(locFilter)))
    ) {
      return false;
    }
    if (!q) return true;
    return (
      p.title.toLowerCase().includes(q) ||
      p.body.toLowerCase().includes(q) ||
      p.cropName.toLowerCase().includes(q) ||
      p.authorName.toLowerCase().includes(q)
    );
  };

  let matchedPosts = db.posts.filter(matchesPost).map((p) => hydratePost(p, db));
  if (params.sort === "popular") {
    matchedPosts.sort(
      (a, b) =>
        b.likesCount * 2 + b.commentsCount * 3 - (a.likesCount * 2 + a.commentsCount * 3) ||
        b.createdAt.localeCompare(a.createdAt)
    );
  } else {
    matchedPosts.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  const questions = matchedPosts.filter(
    (p) => p.category === "Question" || p.category === "Disease & Pest Help"
  );

  const allProfiles = Object.values(db.profiles).map((p) =>
    projectPublicProfile(p, params.viewer?.id || null, false, db)
  );
  const farmers = allProfiles.filter((p) => {
    if (cropFilter && cropFilter !== "all" && !p.cropsCultivated.some((c) => c.toLowerCase().includes(cropFilter))) {
      return false;
    }
    if (
      locFilter &&
      locFilter !== "all" &&
      !p.state.toLowerCase().includes(locFilter) &&
      !p.district.toLowerCase().includes(locFilter)
    ) {
      return false;
    }
    if (langFilter && langFilter !== "all" && p.preferredLanguage.toLowerCase() !== langFilter) {
      return false;
    }
    if (!q) return true;
    return (
      p.displayName.toLowerCase().includes(q) ||
      p.bio.toLowerCase().includes(q) ||
      p.cropsCultivated.some((c) => c.toLowerCase().includes(q)) ||
      p.state.toLowerCase().includes(q) ||
      p.district.toLowerCase().includes(q)
    );
  });

  const experts = farmers.filter((f) => f.isAgriculturalExpert);

  const groups = db.groups
    .filter((g) => !g.isPrivate)
    .map((g) => hydrateGroup(g, db, params.viewer?.id || null, false))
    .filter((g) => {
      if (cropFilter && cropFilter !== "all" && !g.cropFocus.toLowerCase().includes(cropFilter)) {
        return false;
      }
      if (locFilter && locFilter !== "all" && !g.regionFocus.toLowerCase().includes(locFilter) && g.regionFocus !== "All India") {
        return false;
      }
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        g.description.toLowerCase().includes(q) ||
        g.cropFocus.toLowerCase().includes(q) ||
        g.regionFocus.toLowerCase().includes(q)
      );
    });

  return {
    posts: matchedPosts.slice(0, 40),
    farmers: farmers.slice(0, 40),
    groups: groups.slice(0, 40),
    questions: questions.slice(0, 30),
    experts: experts.slice(0, 20),
  };
}

// =============================================================================
// Admin Community Management
// =============================================================================
export function getAdminCommunityOverview(admin: CommunityActor): CommunityAdminOverview {
  const db = readCommunityDb();
  const since24h = Date.now() - 24 * 3600 * 1000;
  const posts = db.posts
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((p) => hydratePost(p, db));
  const groups = db.groups.map((g) => hydrateGroup(g, db, admin.id, false));
  const profiles = Object.values(db.profiles).map((p) =>
    projectPublicProfile(p, admin.id, true, db)
  );
  const reports = db.reports.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return {
    stats: {
      totalPosts: db.posts.length,
      activePosts: db.posts.filter((p) => p.moderationStatus === "active").length,
      flaggedPosts: db.posts.filter((p) => p.moderationStatus === "flagged").length,
      removedPosts: db.posts.filter((p) => p.moderationStatus === "removed").length,
      totalComments: db.comments.length,
      totalGroups: db.groups.length,
      officialGroups: db.groups.filter((g) => g.isOfficial).length,
      customGroups: db.groups.filter((g) => !g.isOfficial).length,
      totalProfiles: profiles.length,
      suspendedProfiles: profiles.filter(
        (p) => p.suspendedUntil && new Date(p.suspendedUntil).getTime() > Date.now()
      ).length,
      openReports: reports.filter((r) => r.status === "open").length,
      totalMessages: db.messages.length,
      notificationsSent24h: db.notifications.filter(
        (n) => new Date(n.createdAt).getTime() >= since24h
      ).length,
      unreadNotificationsCount: db.notifications.filter((n) => !n.isRead).length,
    },
    posts,
    reports,
    groups,
    profiles,
    recentNotifications: db.notifications.slice(0, 50),
  };
}

export function adminModeratePost(
  postId: string,
  status: CommunityModerationStatus,
  reason: string
): CommunityPostItem {
  const db = readCommunityDb();
  const post = db.posts.find((p) => p.id === postId);
  if (!post) throw new CommunityHttpError(404, "Post not found.");
  post.moderationStatus = status;
  post.moderationReason = sanitizePlainText(reason, 300);
  post.updatedAt = new Date().toISOString();
  writeCommunityDb(db);
  return hydratePost(post, db);
}

export function adminReviewReport(
  admin: CommunityActor,
  reportId: string,
  status: CommunityReportItem["status"],
  postAction?: CommunityModerationStatus
): { report: CommunityReportItem; updatedPost: CommunityPostItem | null } {
  const db = readCommunityDb();
  const report = db.reports.find((r) => r.id === reportId);
  if (!report) throw new CommunityHttpError(404, "Report not found.");
  const now = new Date().toISOString();
  report.status = status;
  report.reviewedByEmail = admin.email;
  report.reviewedAt = now;
  report.updatedAt = now;

  let updatedPost: CommunityPostItem | null = null;
  if (postAction) {
    const post = db.posts.find((p) => p.id === report.postId);
    if (post) {
      post.moderationStatus = postAction;
      post.moderationReason = report.reason;
      post.updatedAt = now;
      updatedPost = hydratePost(post, db);
    }
  }
  writeCommunityDb(db);
  return { report, updatedPost };
}

export function adminSuspendUserCommunity(
  targetUid: string,
  hours: number,
  reason: string,
  emitNotification?: CommunityNotificationSink
): CommunityPublicProfile {
  const db = readCommunityDb();
  const profile = db.profiles[targetUid];
  if (!profile) throw new CommunityHttpError(404, "Farmer community profile not found.");

  const safeHours = Math.max(0, Math.min(8760, Math.round(hours)));
  profile.suspendedUntil =
    safeHours > 0 ? new Date(Date.now() + safeHours * 3600 * 1000).toISOString() : null;
  profile.suspensionReason = safeHours > 0 ? sanitizePlainText(reason, 300) : "";
  profile.updatedAt = new Date().toISOString();

  createAndQueueNotification(
    db,
    {
      recipientUid: targetUid,
      actorUid: null,
      actorName: "MARUTHAM Moderation",
      eventType: "admin_community_notice",
      title:
        safeHours > 0
          ? "Community Account Temporarily Suspended"
          : "Community Posting Privileges Restored",
      message:
        safeHours > 0
          ? `Your community posting access is suspended for ${safeHours} hour(s). ${profile.suspensionReason}`
          : "Your MARUTHAM community posting and messaging privileges have been restored.",
      actionPath: "/community",
      dedupWindowMs: 2000,
    },
    emitNotification
  );

  writeCommunityDb(db);
  return projectPublicProfile(profile, targetUid, true, db);
}

export function adminManageCommunityGroup(
  groupId: string,
  action: "delete" | "update" | "toggle_official",
  patch?: { name?: string; description?: string }
): { ok: true; group?: CommunityGroup; deletedGroupId?: string } {
  const db = readCommunityDb();
  const idx = db.groups.findIndex((g) => g.id === groupId);
  if (idx < 0) throw new CommunityHttpError(404, "Group not found.");

  if (action === "delete") {
    db.groups.splice(idx, 1);
    db.groupMembers = db.groupMembers.filter((m) => m.groupId !== groupId);
    db.conversations = db.conversations.filter((c) => c.groupId !== groupId);
    writeCommunityDb(db);
    return { ok: true, deletedGroupId: groupId };
  }

  const group = db.groups[idx];
  if (action === "toggle_official") {
    group.isOfficial = !group.isOfficial;
  } else if (patch) {
    if (typeof patch.name === "string" && patch.name.trim().length >= 3) {
      group.name = sanitizePlainText(patch.name, 100);
    }
    if (typeof patch.description === "string") {
      group.description = sanitizePlainText(patch.description, 1000);
    }
  }
  group.updatedAt = new Date().toISOString();
  writeCommunityDb(db);
  return { ok: true, group: hydrateGroup(group, db, null, false) };
}

export function adminPublishCommunityAnnouncement(
  admin: CommunityActor,
  input: { groupId?: string | null; title: string; body: string },
  emitNotification?: CommunityNotificationSink
): { post: CommunityPostItem; deliveredCount: number } {
  const db = readCommunityDb();
  const profile = ensureProfileInDb(db, admin);
  const title = sanitizePlainText(input.title, 180);
  const body = sanitizePlainText(input.body, 5000);
  if (title.length < 2 || body.length < 3) {
    throw new CommunityHttpError(400, "Announcement title and message are required.");
  }

  const groupId = input.groupId ? String(input.groupId) : null;
  const now = new Date().toISOString();
  const post: StoredPostRecord = {
    id: `post-${crypto.randomUUID()}`,
    authorUid: admin.id,
    authorName: profile.displayName || "MARUTHAM Official",
    authorAvatarUrl: profile.avatarUrl,
    groupId,
    category: "Government Scheme Info",
    title,
    body,
    cropName: "All Crops",
    growthStage: "",
    state: "All India",
    district: "",
    showLocation: true,
    language: "English",
    imageUrls: [],
    videoUrl: "",
    mentionedUids: [],
    isGroupAnnouncement: true,
    reactionMap: {},
    sharesCount: 0,
    bookmarkedByUids: [],
    moderationStatus: "active",
    moderationReason: "",
    createdAt: now,
    updatedAt: now,
  };
  db.posts.unshift(post);

  const targetUids = groupId
    ? db.groupMembers.filter((m) => m.groupId === groupId).map((m) => m.userId)
    : Object.keys(db.profiles);

  let deliveredCount = 0;
  for (const uid of targetUids) {
    if (uid === admin.id) continue;
    const n = createAndQueueNotification(
      db,
      {
        recipientUid: uid,
        actorUid: admin.id,
        actorName: profile.displayName || "MARUTHAM Official",
        eventType: "admin_community_notice",
        title: `Official Notice: ${title}`,
        message: body.slice(0, 220),
        actionPath: groupId
          ? `/community?tab=groups&group=${groupId}&post=${post.id}`
          : `/community?tab=feed&post=${post.id}`,
        relatedPostId: post.id,
        relatedGroupId: groupId,
        dedupWindowMs: 2000,
      },
      emitNotification
    );
    if (n) deliveredCount += 1;
  }

  writeCommunityDb(db);
  return { post: hydratePost(post, db), deliveredCount };
}

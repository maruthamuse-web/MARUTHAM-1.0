import {
  apiFetch,
  getInMemoryAuthToken,
  parseErrorResponse,
  resolveApiUrl,
  subscribeAuthTokenChange,
} from "./apiClient";
import type {
  CommunityAdminOverview,
  CommunityComment,
  CommunityConversation,
  CommunityGroup,
  CommunityGroupRole,
  CommunityMessage,
  CommunityModerationStatus,
  CommunityNotificationItem,
  CommunityNotificationPreferences,
  CommunityPostItem,
  CommunityPublicProfile,
  CommunityReactionType,
  CommunityReportItem,
  CommunitySearchResults,
  CommunityWsEvent,
} from "../types/community";

export interface CommunityBootstrapPayload {
  myProfile: CommunityPublicProfile | null;
  posts: CommunityPostItem[];
  totalPostsCount: number;
  groups: CommunityGroup[];
  profiles: CommunityPublicProfile[];
  onlineUserIds: string[];
}

// =============================================================================
// WebSocket Real-Time Client Singleton
// =============================================================================
type WsEventHandler = (event: CommunityWsEvent) => void;

const wsListeners = new Set<WsEventHandler>();
let wsInstance: WebSocket | null = null;
let wsReconnectTimer: ReturnType<typeof setTimeout> | null = null;
let wsPingTimer: ReturnType<typeof setInterval> | null = null;
let lastWsAuthToken: string | null = null;

function buildCommunityWsUrl(): string {
  if (typeof window === "undefined") return "";
  const token = getInMemoryAuthToken();
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  const base = `${proto}//${window.location.host}/ws/community`;
  return token ? `${base}?token=${encodeURIComponent(token)}` : base;
}

function connectCommunitySocket() {
  if (typeof window === "undefined") return;
  if (wsInstance && (wsInstance.readyState === WebSocket.OPEN || wsInstance.readyState === WebSocket.CONNECTING)) {
    return;
  }

  const url = buildCommunityWsUrl();
  if (!url) return;
  lastWsAuthToken = getInMemoryAuthToken();

  try {
    const socket = new WebSocket(url);
    wsInstance = socket;

    socket.onopen = () => {
      if (wsReconnectTimer) {
        clearTimeout(wsReconnectTimer);
        wsReconnectTimer = null;
      }
      if (wsPingTimer) clearInterval(wsPingTimer);
      wsPingTimer = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) {
          try {
            socket.send(JSON.stringify({ type: "ping" }));
          } catch {
            // ignore
          }
        }
      }, 25_000);
    };

    socket.onmessage = (ev) => {
      try {
        const raw = JSON.parse(String(ev.data)) as { type?: string };
        const frameType = raw?.type;
        if (!frameType || frameType === "pong" || frameType === "auth:ok") return;
        const parsed = raw as CommunityWsEvent;
        for (const handler of wsListeners) {
          try {
            handler(parsed);
          } catch {
            // keep other subscribers safe
          }
        }
      } catch {
        // ignore non-json frames
      }
    };

    socket.onclose = () => {
      if (wsPingTimer) {
        clearInterval(wsPingTimer);
        wsPingTimer = null;
      }
      wsInstance = null;
      if (wsListeners.size > 0 && !wsReconnectTimer) {
        wsReconnectTimer = setTimeout(() => {
          wsReconnectTimer = null;
          connectCommunitySocket();
        }, 2000);
      }
    };

    socket.onerror = () => {
      // onclose handles reconnect
    };
  } catch {
    // non-fatal
  }
}

export function refreshCommunitySocketAuth() {
  const token = getInMemoryAuthToken();
  if (token === lastWsAuthToken && wsInstance?.readyState === WebSocket.OPEN) return;
  lastWsAuthToken = token;
  if (wsInstance && wsInstance.readyState === WebSocket.OPEN && token) {
    try {
      wsInstance.send(JSON.stringify({ type: "auth", token }));
      return;
    } catch {
      // reconnect below
    }
  }
  if (wsInstance) {
    try {
      wsInstance.close();
    } catch {
      // ignore
    }
    wsInstance = null;
  }
  if (wsListeners.size > 0) {
    connectCommunitySocket();
  }
}

if (typeof window !== "undefined") {
  subscribeAuthTokenChange(() => {
    refreshCommunitySocketAuth();
  });
}

export function subscribeCommunityEvents(handler: WsEventHandler): () => void {
  wsListeners.add(handler);
  connectCommunitySocket();
  return () => {
    wsListeners.delete(handler);
    if (wsListeners.size === 0 && wsInstance) {
      try {
        wsInstance.close();
      } catch {
        // ignore
      }
      wsInstance = null;
    }
  };
}

export function sendCommunityTyping(conversationId: string, isTyping: boolean) {
  if (!wsInstance || wsInstance.readyState !== WebSocket.OPEN) return;
  try {
    wsInstance.send(
      JSON.stringify({
        type: isTyping ? "typing:start" : "typing:stop",
        conversationId,
      })
    );
  } catch {
    // ignore
  }
}

export function maybeShowBrowserCommunityNotification(item: CommunityNotificationItem) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  try {
    new Notification(item.title, {
      body: item.message,
      tag: item.id,
    });
  } catch {
    // ignore browser notification failures
  }
}

// =============================================================================
// REST API Methods
// =============================================================================
export function fetchCommunityBootstrap(): Promise<CommunityBootstrapPayload> {
  return apiFetch<CommunityBootstrapPayload>("/api/community/bootstrap");
}

export function fetchCommunityPosts(params: {
  groupId?: string;
  category?: string;
  crop?: string;
  language?: string;
  search?: string;
  bookmarked?: boolean;
  authorUid?: string;
  sort?: "recent" | "popular";
  limit?: number;
  offset?: number;
}): Promise<{ posts: CommunityPostItem[]; total: number; hasMore: boolean }> {
  const sp = new URLSearchParams();
  if (params.groupId) sp.set("groupId", params.groupId);
  if (params.category && params.category !== "All") sp.set("category", params.category);
  if (params.crop) sp.set("crop", params.crop);
  if (params.language && params.language !== "All") sp.set("language", params.language);
  if (params.search) sp.set("search", params.search);
  if (params.bookmarked) sp.set("bookmarked", "true");
  if (params.authorUid) sp.set("authorUid", params.authorUid);
  if (params.sort) sp.set("sort", params.sort);
  if (typeof params.limit === "number") sp.set("limit", String(params.limit));
  if (typeof params.offset === "number") sp.set("offset", String(params.offset));
  return apiFetch(`/api/community/posts?${sp.toString()}`);
}

export function fetchCommunityPostById(postId: string): Promise<{ post: CommunityPostItem }> {
  return apiFetch(`/api/community/posts/${encodeURIComponent(postId)}`);
}

export async function uploadCommunityMediaFile(file: File): Promise<{
  url: string;
  mediaType: "image" | "video";
  fileName: string;
  sizeBytes: number;
}> {
  const token = getInMemoryAuthToken();
  const form = new FormData();
  form.append("file", file);

  const res = await fetch(resolveApiUrl("/api/community/upload"), {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(await parseErrorResponse(res, text));
  }
  return JSON.parse(text);
}

export function createCommunityPost(payload: {
  groupId?: string | null;
  category: string;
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
}): Promise<{ post: CommunityPostItem }> {
  return apiFetch("/api/community/posts", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateCommunityPost(
  postId: string,
  payload: Partial<{
    title: string;
    body: string;
    category: string;
    cropName: string;
    growthStage: string;
    showLocation: boolean;
    state: string;
    district: string;
    imageUrls: string[];
    videoUrl: string;
  }>
): Promise<{ post: CommunityPostItem }> {
  return apiFetch(`/api/community/posts/${encodeURIComponent(postId)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteCommunityPost(postId: string): Promise<{ ok: boolean; deletedPostId: string }> {
  return apiFetch(`/api/community/posts/${encodeURIComponent(postId)}`, {
    method: "DELETE",
  });
}

export function shareCommunityPost(postId: string): Promise<{ post: CommunityPostItem }> {
  return apiFetch(`/api/community/posts/${encodeURIComponent(postId)}/share`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function reactToCommunityPost(
  postId: string,
  reactionType: CommunityReactionType = "like"
): Promise<{ post: CommunityPostItem; active: boolean }> {
  return apiFetch(`/api/community/posts/${encodeURIComponent(postId)}/react`, {
    method: "POST",
    body: JSON.stringify({ reactionType }),
  });
}

export function bookmarkCommunityPost(
  postId: string
): Promise<{ post: CommunityPostItem; bookmarked: boolean }> {
  return apiFetch(`/api/community/posts/${encodeURIComponent(postId)}/bookmark`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function addCommunityComment(
  postId: string,
  body: string,
  parentCommentId?: string | null
): Promise<{ comment: CommunityComment; post: CommunityPostItem }> {
  return apiFetch(`/api/community/posts/${encodeURIComponent(postId)}/comments`, {
    method: "POST",
    body: JSON.stringify({ body, parentCommentId: parentCommentId || null }),
  });
}

export function updateCommunityComment(
  commentId: string,
  body: string
): Promise<{ comment: CommunityComment }> {
  return apiFetch(`/api/community/comments/${encodeURIComponent(commentId)}`, {
    method: "PATCH",
    body: JSON.stringify({ body }),
  });
}

export function deleteCommunityComment(
  commentId: string
): Promise<{ ok: boolean; postId: string; commentId: string; commentsCount: number }> {
  return apiFetch(`/api/community/comments/${encodeURIComponent(commentId)}`, {
    method: "DELETE",
  });
}

export function reportCommunityPost(
  postId: string,
  payload: { reason: string; details?: string; commentId?: string | null }
): Promise<{ report: CommunityReportItem }> {
  return apiFetch(`/api/community/posts/${encodeURIComponent(postId)}/report`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function translateCommunityPost(payload: {
  title: string;
  body: string;
  targetLanguage: string;
}): Promise<{ title: string; body: string; targetLanguage: string }> {
  return apiFetch("/api/community/translate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// Profiles & Follow
export function fetchPublicProfiles(): Promise<{ profiles: CommunityPublicProfile[] }> {
  return apiFetch("/api/community/profiles");
}

export function fetchPublicProfileByUid(uid: string): Promise<{ profile: CommunityPublicProfile }> {
  return apiFetch(`/api/community/profiles/${encodeURIComponent(uid)}`);
}

export function updateMyCommunityProfile(
  payload: Partial<{
    displayName: string;
    avatarUrl: string;
    state: string;
    district: string;
    showLocation: boolean;
    preferredLanguage: string;
    farmingExperienceYears: number;
    bio: string;
    cropsCultivated: string[];
    farmingInterests: string[];
    showOnlineStatus: boolean;
  }>
): Promise<{ profile: CommunityPublicProfile }> {
  return apiFetch("/api/community/profile", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function toggleFollowCommunityFarmer(uid: string): Promise<{
  myProfile: CommunityPublicProfile;
  targetProfile: CommunityPublicProfile;
  following: boolean;
}> {
  return apiFetch(`/api/community/profiles/${encodeURIComponent(uid)}/follow`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

// Groups
export function fetchCommunityGroups(): Promise<{ groups: CommunityGroup[] }> {
  return apiFetch("/api/community/groups");
}

export function fetchCommunityGroupDetail(groupId: string): Promise<{ group: CommunityGroup }> {
  return apiFetch(`/api/community/groups/${encodeURIComponent(groupId)}`);
}

export function createCommunityGroup(payload: {
  name: string;
  description?: string;
  category?: string;
  regionFocus?: string;
  cropFocus?: string;
  isPrivate?: boolean;
}): Promise<{ group: CommunityGroup }> {
  return apiFetch("/api/community/groups", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function joinCommunityGroup(groupId: string): Promise<{ group: CommunityGroup }> {
  return apiFetch(`/api/community/groups/${encodeURIComponent(groupId)}/join`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function leaveCommunityGroup(groupId: string): Promise<{ group: CommunityGroup }> {
  return apiFetch(`/api/community/groups/${encodeURIComponent(groupId)}/leave`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function updateGroupMemberRole(
  groupId: string,
  memberUid: string,
  role: CommunityGroupRole
): Promise<{ group: CommunityGroup }> {
  return apiFetch(
    `/api/community/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(memberUid)}/role`,
    {
      method: "POST",
      body: JSON.stringify({ role }),
    }
  );
}

export function inviteFarmerToGroup(
  groupId: string,
  targetUserId: string
): Promise<{ group: CommunityGroup }> {
  return apiFetch(`/api/community/groups/${encodeURIComponent(groupId)}/invite`, {
    method: "POST",
    body: JSON.stringify({ targetUserId }),
  });
}

export function publishGroupAnnouncement(
  groupId: string,
  payload: { title: string; body: string }
): Promise<{ post: CommunityPostItem }> {
  return apiFetch(`/api/community/groups/${encodeURIComponent(groupId)}/announcements`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// Conversations & Messaging
export function fetchCommunityConversations(): Promise<{ conversations: CommunityConversation[] }> {
  return apiFetch("/api/community/conversations");
}

export function startDirectConversation(
  targetUserId: string
): Promise<{ conversation: CommunityConversation }> {
  return apiFetch("/api/community/conversations/direct", {
    method: "POST",
    body: JSON.stringify({ targetUserId }),
  });
}

export function fetchGroupConversation(groupId: string): Promise<{ conversation: CommunityConversation }> {
  return apiFetch(`/api/community/conversations/group/${encodeURIComponent(groupId)}`);
}

export function fetchConversationMessages(
  conversationId: string
): Promise<{ messages: CommunityMessage[] }> {
  return apiFetch(`/api/community/conversations/${encodeURIComponent(conversationId)}/messages`);
}

export function sendConversationMessage(
  conversationId: string,
  payload: { body: string; replyToMessageId?: string | null; mediaUrl?: string }
): Promise<{ message: CommunityMessage; conversation: CommunityConversation }> {
  return apiFetch(`/api/community/conversations/${encodeURIComponent(conversationId)}/messages`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function markConversationRead(
  conversationId: string
): Promise<{ ok: boolean; messageIds: string[]; readAt: string }> {
  return apiFetch(`/api/community/conversations/${encodeURIComponent(conversationId)}/read`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

// Search & Discovery
export function searchCommunityNetwork(params: {
  q?: string;
  crop?: string;
  location?: string;
  language?: string;
  category?: string;
  sort?: "recent" | "popular";
}): Promise<CommunitySearchResults> {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.crop) sp.set("crop", params.crop);
  if (params.location) sp.set("location", params.location);
  if (params.language) sp.set("language", params.language);
  if (params.category) sp.set("category", params.category);
  if (params.sort) sp.set("sort", params.sort);
  return apiFetch(`/api/community/search?${sp.toString()}`);
}

// Notifications
export function fetchMyCommunityNotifications(): Promise<{
  notifications: CommunityNotificationItem[];
  preferences: CommunityNotificationPreferences;
}> {
  return apiFetch("/api/community/notifications");
}

export function markCommunityNotificationRead(
  id: string
): Promise<{ notification: CommunityNotificationItem }> {
  return apiFetch(`/api/community/notifications/${encodeURIComponent(id)}/read`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function markAllCommunityNotificationsRead(): Promise<{ ok: boolean; count: number }> {
  return apiFetch("/api/community/notifications/read-all", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function deleteCommunityNotification(id: string): Promise<{ ok: boolean }> {
  return apiFetch(`/api/community/notifications/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function updateCommunityNotificationPreferences(
  patch: Partial<CommunityNotificationPreferences>
): Promise<{ preferences: CommunityNotificationPreferences }> {
  return apiFetch("/api/community/notifications/preferences", {
    method: "PUT",
    body: JSON.stringify(patch),
  });
}

// Admin Console Community APIs
export function fetchAdminCommunityOverview(): Promise<CommunityAdminOverview> {
  return apiFetch("/api/console/community/overview");
}

export function adminModerateCommunityPost(
  postId: string,
  status: CommunityModerationStatus,
  reason = ""
): Promise<{ post: CommunityPostItem }> {
  return apiFetch(`/api/console/community/posts/${encodeURIComponent(postId)}/moderate`, {
    method: "PATCH",
    body: JSON.stringify({ status, reason }),
  });
}

export function adminReviewCommunityReport(
  reportId: string,
  status: CommunityReportItem["status"],
  postAction?: CommunityModerationStatus
): Promise<{ report: CommunityReportItem; updatedPost: CommunityPostItem | null }> {
  return apiFetch(`/api/console/community/reports/${encodeURIComponent(reportId)}`, {
    method: "PATCH",
    body: JSON.stringify({ status, postAction }),
  });
}

export function adminSuspendCommunityUser(
  uid: string,
  hours: number,
  reason = ""
): Promise<{ profile: CommunityPublicProfile }> {
  return apiFetch(`/api/console/community/users/${encodeURIComponent(uid)}/suspend`, {
    method: "POST",
    body: JSON.stringify({ hours, reason }),
  });
}

export function adminManageCommunityGroup(
  groupId: string,
  action: "delete" | "update" | "toggle_official",
  patch?: { name?: string; description?: string }
): Promise<{ ok: boolean; group?: CommunityGroup; deletedGroupId?: string }> {
  return apiFetch(`/api/console/community/groups/${encodeURIComponent(groupId)}/manage`, {
    method: "POST",
    body: JSON.stringify({ action, ...(patch || {}) }),
  });
}

export function adminPublishCommunityAnnouncement(payload: {
  groupId?: string | null;
  title: string;
  body: string;
}): Promise<{ post: CommunityPostItem; deliveredCount: number }> {
  return apiFetch("/api/console/community/announcements", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

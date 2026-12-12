export type CommunityPostCategory =
  | "Question"
  | "Experience & Success Story"
  | "Disease & Pest Help"
  | "Harvest Update"
  | "Irrigation & Fertilizer"
  | "Market Information"
  | "Government Scheme Info"
  | "Healthy Crop"
  | "Soil/Water";

export type CommunityReactionType = "like" | "helpful" | "celebrate";

export type CommunityGroupRole = "member" | "moderator" | "admin";

export type CommunityModerationStatus = "active" | "flagged" | "removed";

export type CommunityNotificationEventType =
  | "post_like"
  | "post_comment"
  | "comment_reply"
  | "direct_message"
  | "mention"
  | "group_invite"
  | "group_announcement"
  | "followed_discussion"
  | "admin_community_notice";

/**
 * Strictly non-PII public profile projection.
 * NEVER includes email, phone, street address, or PIN code.
 */
export interface CommunityPublicProfile {
  userId: string;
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
  isAgriculturalExpert: boolean;
  showOnlineStatus: boolean;
  isOnline: boolean;
  lastActiveAt: string;
  followerUids: string[];
  followingUids: string[];
  followersCount: number;
  followingCount: number;
  postsCount: number;
  joinedGroupsCount: number;
  suspendedUntil: string | null;
  suspensionReason: string;
  createdAt: string;
  updatedAt: string;
}

export interface CommunityGroupMember {
  groupId: string;
  userId: string;
  displayName: string;
  avatarUrl: string;
  role: CommunityGroupRole;
  joinedAt: string;
  isOnline?: boolean;
}

export interface CommunityGroup {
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
  memberCount: number;
  isJoined?: boolean;
  currentUserRole?: CommunityGroupRole | null;
  members?: CommunityGroupMember[];
  createdAt: string;
  updatedAt: string;
}

export interface CommunityComment {
  id: string;
  postId: string;
  parentCommentId: string | null;
  authorUid: string;
  authorName: string;
  authorAvatarUrl: string;
  body: string;
  mentionedUids: string[];
  moderationStatus: CommunityModerationStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CommunityPostItem {
  id: string;
  authorUid: string;
  authorName: string;
  authorAvatarUrl: string;
  authorIsExpert: boolean;
  groupId: string | null;
  groupName: string;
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
  likesCount: number;
  likedByUids: string[];
  reactionMap: Record<string, CommunityReactionType>;
  reactionCounts: Record<CommunityReactionType, number>;
  commentsCount: number;
  sharesCount: number;
  bookmarkedByUids: string[];
  moderationStatus: CommunityModerationStatus;
  moderationReason: string;
  comments: CommunityComment[];
  createdAt: string;
  updatedAt: string;
}

export interface CommunityConversation {
  id: string;
  conversationType: "direct" | "group";
  groupId: string | null;
  groupName?: string;
  participantUids: string[];
  participants: Array<{
    userId: string;
    displayName: string;
    avatarUrl: string;
    isOnline: boolean;
    showOnlineStatus: boolean;
  }>;
  lastMessagePreview: string;
  lastMessageAt: string;
  unreadCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CommunityMessage {
  id: string;
  conversationId: string;
  senderUid: string;
  senderName: string;
  senderAvatarUrl: string;
  replyToMessageId: string | null;
  replyToPreview?: {
    senderName: string;
    body: string;
  } | null;
  body: string;
  mediaUrl: string;
  deliveryStatus: "sent" | "delivered" | "read";
  readByUids: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CommunityNotificationItem {
  id: string;
  recipientUid: string;
  actorUid: string | null;
  actorName: string;
  eventType: CommunityNotificationEventType;
  title: string;
  message: string;
  actionPath: string;
  relatedPostId: string | null;
  relatedGroupId: string | null;
  relatedConversationId: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface CommunityNotificationPreferences {
  userId: string;
  postLikes: boolean;
  postComments: boolean;
  commentReplies: boolean;
  directMessages: boolean;
  mentions: boolean;
  groupActivity: boolean;
  followedDiscussions: boolean;
  adminNotices: boolean;
  browserPushEnabled: boolean;
  updatedAt: string;
}

export interface CommunityReportItem {
  id: string;
  postId: string;
  postTitle: string;
  commentId: string | null;
  reporterUid: string;
  reporterName: string;
  reason: string;
  details: string;
  status: "open" | "reviewed" | "action_taken" | "dismissed";
  reviewedByEmail: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CommunitySearchResults {
  posts: CommunityPostItem[];
  farmers: CommunityPublicProfile[];
  groups: CommunityGroup[];
  questions: CommunityPostItem[];
  experts: CommunityPublicProfile[];
}

export interface CommunityAdminOverview {
  stats: {
    totalPosts: number;
    activePosts: number;
    flaggedPosts: number;
    removedPosts: number;
    totalComments: number;
    totalGroups: number;
    officialGroups: number;
    customGroups: number;
    totalProfiles: number;
    suspendedProfiles: number;
    openReports: number;
    totalMessages: number;
    notificationsSent24h: number;
    unreadNotificationsCount: number;
  };
  posts: CommunityPostItem[];
  reports: CommunityReportItem[];
  groups: CommunityGroup[];
  profiles: CommunityPublicProfile[];
  recentNotifications: CommunityNotificationItem[];
}

export type CommunityWsEvent =
  | { type: "connected"; userId: string | null; onlineUserIds: string[] }
  | { type: "post:created"; post: CommunityPostItem }
  | { type: "post:updated"; post: CommunityPostItem }
  | { type: "post:deleted"; postId: string }
  | { type: "comment:created"; postId: string; comment: CommunityComment; commentsCount: number }
  | { type: "comment:updated"; postId: string; comment: CommunityComment }
  | { type: "comment:deleted"; postId: string; commentId: string; commentsCount: number }
  | {
      type: "reaction:updated";
      postId: string;
      likesCount: number;
      likedByUids: string[];
      reactionMap: Record<string, CommunityReactionType>;
      reactionCounts: Record<CommunityReactionType, number>;
    }
  | { type: "group:updated"; group: CommunityGroup }
  | { type: "message:created"; conversationId: string; message: CommunityMessage; conversation: CommunityConversation }
  | { type: "message:read"; conversationId: string; readerUid: string; messageIds: string[]; readAt: string }
  | { type: "typing:update"; conversationId: string; userId: string; displayName: string; isTyping: boolean }
  | { type: "presence:update"; userId: string; isOnline: boolean; lastActiveAt: string }
  | { type: "notification:created"; notification: CommunityNotificationItem }
  | { type: "profile:updated"; profile: CommunityPublicProfile };

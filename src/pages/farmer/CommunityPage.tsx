import {
  AlertCircle,
  Compass,
  Layers,
  MessageCircle,
  Newspaper,
  UserCircle,
  Wifi,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { PageHeader } from "../../components/PageHeader";
import { CommunityFeedTab } from "../../components/community/CommunityFeedTab";
import { CommunityGroupsTab } from "../../components/community/CommunityGroupsTab";
import { CommunityMessagesTab } from "../../components/community/CommunityMessagesTab";
import {
  CommunityProfileModal,
  CommunityProfileTab,
} from "../../components/community/CommunityProfileTab";
import { CommunitySearchTab } from "../../components/community/CommunitySearchTab";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import {
  fetchCommunityBootstrap,
  fetchCommunityConversations,
  fetchCommunityPosts,
  fetchPublicProfileByUid,
  maybeShowBrowserCommunityNotification,
  startDirectConversation,
  subscribeCommunityEvents,
  toggleFollowCommunityFarmer,
} from "../../services/communityService";
import { subscribeCommunityPosts } from "../../services/firestoreService";
import type {
  CommunityConversation,
  CommunityGroup,
  CommunityMessage,
  CommunityPostItem,
  CommunityPublicProfile,
} from "../../types/community";
import type { CommunityPost } from "../../types/marutham";

type CommunityTabKey = "feed" | "groups" | "messages" | "search" | "profile";

function mapLegacyFirestorePost(legacy: CommunityPost): CommunityPostItem {
  const likes = Array.isArray(legacy.likedByUids) ? legacy.likedByUids : [];
  const reactionMap: CommunityPostItem["reactionMap"] = {};
  for (const uid of likes) {
    reactionMap[uid] = "like";
  }
  return {
    id: `fs-${legacy.id}`,
    authorUid: legacy.authorUid || "legacy",
    authorName: legacy.authorName,
    authorAvatarUrl: "",
    authorIsExpert: false,
    groupId: null,
    groupName: "",
    category:
      legacy.imageCategory === "Disease Symptom" || legacy.imageCategory === "Pest Sighting"
        ? "Disease & Pest Help"
        : legacy.imageCategory === "Harvest & Yield"
        ? "Harvest Update"
        : legacy.imageCategory === "Soil/Water"
        ? "Soil/Water"
        : "Healthy Crop",
    title: legacy.title,
    body: legacy.body,
    cropName: legacy.cropName || legacy.cropTag || "General",
    growthStage: legacy.growthStage || "",
    state: legacy.state || "",
    district: legacy.district || "",
    showLocation: legacy.showLocation !== false,
    language: "English",
    imageUrls: legacy.imageUrls || [],
    videoUrl: "",
    mentionedUids: [],
    isGroupAnnouncement: false,
    likesCount: likes.length,
    likedByUids: likes,
    reactionMap,
    reactionCounts: { like: likes.length, helpful: 0, celebrate: 0 },
    commentsCount: legacy.replies?.length || 0,
    sharesCount: 0,
    bookmarkedByUids: [],
    moderationStatus: legacy.moderationStatus || "active",
    moderationReason: "",
    comments: (legacy.replies || []).map((rep) => ({
      id: rep.id,
      postId: `fs-${legacy.id}`,
      parentCommentId: null,
      authorUid: "legacy",
      authorName: rep.author,
      authorAvatarUrl: "",
      body: rep.text,
      mentionedUids: [],
      moderationStatus: "active",
      createdAt: rep.createdAt,
      updatedAt: rep.createdAt,
    })),
    createdAt: legacy.createdAt,
    updatedAt: legacy.updatedAt || legacy.createdAt,
  };
}

export function CommunityPage() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();

  const paramTab = searchParams.get("tab") as CommunityTabKey | null;
  const paramPostId = searchParams.get("post");
  const paramGroupId = searchParams.get("group");
  const paramConvId = searchParams.get("conv");
  const paramFarmerUid = searchParams.get("farmer");

  const [activeTab, setActiveTab] = useState<CommunityTabKey>(
    paramTab && ["feed", "groups", "messages", "search", "profile"].includes(paramTab)
      ? paramTab
      : "feed"
  );

  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [posts, setPosts] = useState<CommunityPostItem[]>([]);
  const [legacyPosts, setLegacyPosts] = useState<CommunityPostItem[]>([]);
  const [totalPostsCount, setTotalPostsCount] = useState(0);
  const [groups, setGroups] = useState<CommunityGroup[]>([]);
  const [profiles, setProfiles] = useState<CommunityPublicProfile[]>([]);
  const [myProfile, setMyProfile] = useState<CommunityPublicProfile | null>(null);
  const [conversations, setConversations] = useState<CommunityConversation[]>([]);
  const [liveMessages, setLiveMessages] = useState<CommunityMessage[]>([]);
  const [typingByConv, setTypingByConv] = useState<
    Record<string, { userId: string; displayName: string }>
  >({});
  const [wsConnected, setWsConnected] = useState(false);

  const [inspectedProfile, setInspectedProfile] = useState<CommunityPublicProfile | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (paramTab && ["feed", "groups", "messages", "search", "profile"].includes(paramTab)) {
      setActiveTab(paramTab);
    }
  }, [paramTab]);

  const selectTab = (next: CommunityTabKey) => {
    setActiveTab(next);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("tab", next);
    setSearchParams(nextParams, { replace: true });
  };

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchCommunityBootstrap();
      setPosts(data.posts);
      setTotalPostsCount(data.totalPostsCount);
      setGroups(data.groups);
      setProfiles(data.profiles);
      setMyProfile(data.myProfile);

      if (user?.id) {
        const convRes = await fetchCommunityConversations();
        setConversations(convRes.conversations);
      } else {
        setConversations([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load farmer community.");
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    if (activeTab === "messages" && user?.id) {
      void fetchCommunityConversations()
        .then((res) => setConversations(res.conversations))
        .catch(() => {});
    }
  }, [activeTab, user?.id]);

  // Preserve & bridge legacy Firestore community posts read-only
  useEffect(() => {
    const unsub = subscribeCommunityPosts(
      (list) => {
        setLegacyPosts(list.map(mapLegacyFirestorePost));
      },
      () => {
        // non-fatal if Firestore offline
      }
    );
    return () => unsub();
  }, []);

  // Open deep-linked farmer profile modal if ?farmer=...
  useEffect(() => {
    if (!paramFarmerUid) return;
    void fetchPublicProfileByUid(paramFarmerUid)
      .then((res) => setInspectedProfile(res.profile))
      .catch(() => {});
  }, [paramFarmerUid]);

  // Real-Time WebSocket Event Stream
  useEffect(() => {
    const unsub = subscribeCommunityEvents((ev) => {
      if (ev.type === "connected") {
        setWsConnected(true);
        const onlineSet = new Set(ev.onlineUserIds);
        setProfiles((prev) =>
          prev.map((p) => ({
            ...p,
            isOnline: p.showOnlineStatus !== false && onlineSet.has(p.userId),
          }))
        );
      } else if (ev.type === "post:created") {
        setPosts((prev) => [ev.post, ...prev.filter((p) => p.id !== ev.post.id)]);
      } else if (ev.type === "post:updated") {
        setPosts((prev) => prev.map((p) => (p.id === ev.post.id ? ev.post : p)));
      } else if (ev.type === "post:deleted") {
        setPosts((prev) => prev.filter((p) => p.id !== ev.postId));
      } else if (ev.type === "reaction:updated") {
        setPosts((prev) =>
          prev.map((p) =>
            p.id === ev.postId
              ? {
                  ...p,
                  likesCount: ev.likesCount,
                  likedByUids: ev.likedByUids,
                  reactionMap: ev.reactionMap,
                  reactionCounts: ev.reactionCounts,
                }
              : p
          )
        );
      } else if (ev.type === "comment:created") {
        setPosts((prev) =>
          prev.map((p) => {
            if (p.id !== ev.postId) return p;
            const exists = p.comments.some((c) => c.id === ev.comment.id);
            return {
              ...p,
              comments: exists ? p.comments : [...p.comments, ev.comment],
              commentsCount: ev.commentsCount,
            };
          })
        );
      } else if (ev.type === "comment:updated") {
        setPosts((prev) =>
          prev.map((p) =>
            p.id === ev.postId
              ? {
                  ...p,
                  comments: p.comments.map((c) => (c.id === ev.comment.id ? ev.comment : c)),
                }
              : p
          )
        );
      } else if (ev.type === "comment:deleted") {
        setPosts((prev) =>
          prev.map((p) =>
            p.id === ev.postId
              ? {
                  ...p,
                  comments: p.comments.filter(
                    (c) => c.id !== ev.commentId && c.parentCommentId !== ev.commentId
                  ),
                  commentsCount: ev.commentsCount,
                }
              : p
          )
        );
      } else if (ev.type === "group:updated") {
        setGroups((prev) => {
          const exists = prev.some((g) => g.id === ev.group.id);
          if (!exists) return [...prev, ev.group];
          return prev.map((g) => (g.id === ev.group.id ? { ...g, ...ev.group } : g));
        });
      } else if (ev.type === "profile:updated") {
        setProfiles((prev) => {
          const exists = prev.some((p) => p.userId === ev.profile.userId);
          return exists
            ? prev.map((p) => (p.userId === ev.profile.userId ? ev.profile : p))
            : [...prev, ev.profile];
        });
        if (user?.id && ev.profile.userId === user.id) {
          setMyProfile(ev.profile);
        }
      } else if (ev.type === "presence:update") {
        setProfiles((prev) =>
          prev.map((p) =>
            p.userId === ev.userId
              ? { ...p, isOnline: ev.isOnline, lastActiveAt: ev.lastActiveAt }
              : p
          )
        );
        setConversations((prev) =>
          prev.map((c) => ({
            ...c,
            participants: c.participants.map((part) =>
              part.userId === ev.userId && part.showOnlineStatus
                ? { ...part, isOnline: ev.isOnline }
                : part
            ),
          }))
        );
      } else if (ev.type === "message:created") {
        setLiveMessages((prev) => [...prev.slice(-150), ev.message]);
        setConversations((prev) => {
          const others = prev.filter((c) => c.id !== ev.conversation.id);
          return [ev.conversation, ...others];
        });
      } else if (ev.type === "message:read") {
        setLiveMessages((prev) =>
          prev.map((m) =>
            m.conversationId === ev.conversationId && ev.messageIds.includes(m.id)
              ? {
                  ...m,
                  deliveryStatus: "read",
                  readByUids: Array.from(new Set([...m.readByUids, ev.readerUid])),
                }
              : m
          )
        );
      } else if (ev.type === "typing:update") {
        setTypingByConv((prev) => {
          const next = { ...prev };
          if (ev.isTyping) {
            next[ev.conversationId] = { userId: ev.userId, displayName: ev.displayName };
          } else {
            delete next[ev.conversationId];
          }
          return next;
        });
      } else if (ev.type === "notification:created") {
        maybeShowBrowserCommunityNotification(ev.notification);
      }
    });
    return () => unsub();
  }, [user?.id]);

  const combinedPosts = useMemo(() => {
    const ids = new Set(posts.map((p) => p.title.toLowerCase()));
    const filteredLegacy = legacyPosts.filter((lp) => !ids.has(lp.title.toLowerCase()));
    return [...posts, ...filteredLegacy];
  }, [posts, legacyPosts]);

  const unreadMessagesCount = useMemo(
    () => conversations.reduce((acc, c) => acc + (c.unreadCount || 0), 0),
    [conversations]
  );

  const handleLoadMorePosts = async () => {
    setLoadingMore(true);
    try {
      const res = await fetchCommunityPosts({ offset: posts.length, limit: 20 });
      setPosts((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...res.posts.filter((p) => !seen.has(p.id))];
      });
      setTotalPostsCount(res.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load more posts.");
    } finally {
      setLoadingMore(false);
    }
  };

  const handleOpenFarmerProfile = async (uid: string) => {
    if (!uid || uid === "legacy") return;
    const cached = profiles.find((p) => p.userId === uid);
    if (cached) {
      setInspectedProfile(cached);
    }
    try {
      const res = await fetchPublicProfileByUid(uid);
      setInspectedProfile(res.profile);
    } catch {
      // keep cached if available
    }
  };

  const handleStartDirectMessage = async (targetUid: string) => {
    if (!user?.id) {
      setError("Please sign in to send direct messages to farmers.");
      return;
    }
    try {
      const { conversation } = await startDirectConversation(targetUid);
      setConversations((prev) => [
        conversation,
        ...prev.filter((c) => c.id !== conversation.id),
      ]);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.set("tab", "messages");
      nextParams.set("conv", conversation.id);
      setSearchParams(nextParams, { replace: true });
      setActiveTab("messages");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open direct message.");
    }
  };

  const handleOpenPost = (postId: string) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("tab", "feed");
    nextParams.set("post", postId);
    setSearchParams(nextParams, { replace: true });
    setActiveTab("feed");
    setTimeout(() => {
      document.getElementById(`post-${postId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 100);
  };

  const handleOpenGroup = (groupId: string) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("tab", "groups");
    nextParams.set("group", groupId);
    setSearchParams(nextParams, { replace: true });
    setActiveTab("groups");
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <PageHeader title={t("community.title")} subtitle={t("community.subtitle")} />
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#F0FDF4] border border-[#BBF7D0] text-[11px] font-semibold text-[#166534] self-start sm:self-center">
          <Wifi className={`w-3.5 h-3.5 ${wsConnected ? "text-[#16A34A]" : "text-[#94A3B8]"}`} />
          <span>{wsConnected ? "Live Sync Active" : "Connecting..."}</span>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 mb-6 border-b border-[#DCE8DC] pb-3">
        <button
          type="button"
          onClick={() => selectTab("feed")}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold min-h-[42px] transition-colors ${
            activeTab === "feed"
              ? "bg-[#0f4c29] text-white"
              : "bg-white border border-[#DCE8DC] text-[#334438] hover:bg-[#F7FAF7]"
          }`}
        >
          <Newspaper className="w-4 h-4" />
          <span>{t("community.tabFeed")}</span>
        </button>

        <button
          type="button"
          onClick={() => selectTab("groups")}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold min-h-[42px] transition-colors ${
            activeTab === "groups"
              ? "bg-[#0f4c29] text-white"
              : "bg-white border border-[#DCE8DC] text-[#334438] hover:bg-[#F7FAF7]"
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>
            {t("community.tabGroups")} ({groups.length})
          </span>
        </button>

        <button
          type="button"
          onClick={() => selectTab("messages")}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold min-h-[42px] transition-colors ${
            activeTab === "messages"
              ? "bg-[#0f4c29] text-white"
              : "bg-white border border-[#DCE8DC] text-[#334438] hover:bg-[#F7FAF7]"
          }`}
        >
          <MessageCircle className="w-4 h-4" />
          <span>{t("community.tabMessages")}</span>
          {unreadMessagesCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-[#DC2626] text-white text-[10px] font-bold tabular-nums">
              {unreadMessagesCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => selectTab("search")}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold min-h-[42px] transition-colors ${
            activeTab === "search"
              ? "bg-[#0f4c29] text-white"
              : "bg-white border border-[#DCE8DC] text-[#334438] hover:bg-[#F7FAF7]"
          }`}
        >
          <Compass className="w-4 h-4" />
          <span>{t("community.tabSearch")}</span>
        </button>

        <button
          type="button"
          onClick={() => selectTab("profile")}
          className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold min-h-[42px] transition-colors ${
            activeTab === "profile"
              ? "bg-[#0f4c29] text-white"
              : "bg-white border border-[#DCE8DC] text-[#334438] hover:bg-[#F7FAF7]"
          }`}
        >
          <UserCircle className="w-4 h-4" />
          <span>{t("community.tabProfile")}</span>
        </button>
      </div>

      {notice && (
        <div className="mb-5 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 text-sm text-[#166534] flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-xs underline font-semibold">
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="mb-5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-sm text-[#991B1B] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)} className="text-xs underline font-semibold">
            Dismiss
          </button>
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-10 text-center text-sm text-[#5E7263]">
          {t("common.loading")}
        </div>
      ) : (
        <>
          {activeTab === "feed" && (
            <CommunityFeedTab
              user={user}
              posts={combinedPosts}
              groups={groups}
              highlightedPostId={paramPostId}
              hasMore={posts.length < totalPostsCount}
              loadingMore={loadingMore}
              onLoadMore={() => void handleLoadMorePosts()}
              onPostsMutated={(post, mode) => {
                if (mode === "delete") {
                  setPosts((prev) => prev.filter((p) => p.id !== post.id));
                } else {
                  setPosts((prev) => {
                    const exists = prev.some((p) => p.id === post.id);
                    return exists
                      ? prev.map((p) => (p.id === post.id ? post : p))
                      : [post, ...prev];
                  });
                }
              }}
              onOpenFarmerProfile={(uid) => void handleOpenFarmerProfile(uid)}
              onNotice={(m) => {
                setNotice(m);
                setError(null);
              }}
              onError={(m) => setError(m || null)}
            />
          )}

          {activeTab === "groups" && (
            <CommunityGroupsTab
              user={user}
              groups={groups}
              posts={posts}
              profiles={profiles}
              initialGroupId={paramGroupId}
              liveMessages={liveMessages}
              onGroupUpdated={(grp) =>
                setGroups((prev) => {
                  const exists = prev.some((g) => g.id === grp.id);
                  return exists
                    ? prev.map((g) => (g.id === grp.id ? grp : g))
                    : [...prev, grp];
                })
              }
              onPostCreated={(post) =>
                setPosts((prev) => [post, ...prev.filter((p) => p.id !== post.id)])
              }
              onOpenPost={handleOpenPost}
              onOpenFarmerProfile={(uid) => void handleOpenFarmerProfile(uid)}
              onNotice={(m) => {
                setNotice(m);
                setError(null);
              }}
              onError={(m) => setError(m || null)}
            />
          )}

          {activeTab === "messages" && (
            <CommunityMessagesTab
              user={user}
              conversations={conversations}
              profiles={profiles}
              initialConversationId={paramConvId}
              liveMessages={liveMessages}
              typingByConversation={typingByConv}
              onConversationsUpdated={(conv) =>
                setConversations((prev) => [conv, ...prev.filter((c) => c.id !== conv.id)])
              }
              onError={(m) => setError(m || null)}
            />
          )}

          {activeTab === "search" && (
            <CommunitySearchTab
              onOpenPost={handleOpenPost}
              onOpenGroup={handleOpenGroup}
              onOpenFarmerProfile={(uid) => void handleOpenFarmerProfile(uid)}
              onStartDirectMessage={(uid) => void handleStartDirectMessage(uid)}
              onError={(m) => setError(m || null)}
            />
          )}

          {activeTab === "profile" && (
            <CommunityProfileTab
              user={user}
              profile={myProfile}
              allProfiles={profiles}
              onProfileUpdated={(updated) => {
                setMyProfile(updated);
                setProfiles((prev) =>
                  prev.map((p) => (p.userId === updated.userId ? updated : p))
                );
              }}
              onStartDirectMessage={(uid) => void handleStartDirectMessage(uid)}
              onOpenFarmerProfile={(uid) => void handleOpenFarmerProfile(uid)}
              onNotice={(m) => {
                setNotice(m);
                setError(null);
              }}
              onError={(m) => setError(m || null)}
            />
          )}
        </>
      )}

      <CommunityProfileModal
        profile={inspectedProfile}
        currentUserId={user?.id}
        isFollowing={Boolean(
          inspectedProfile && myProfile?.followingUids.includes(inspectedProfile.userId)
        )}
        onClose={() => setInspectedProfile(null)}
        onToggleFollow={async (uid) => {
          try {
            const res = await toggleFollowCommunityFarmer(uid);
            setMyProfile(res.myProfile);
            setInspectedProfile(res.targetProfile);
            setProfiles((prev) =>
              prev.map((p) => (p.userId === res.targetProfile.userId ? res.targetProfile : p))
            );
          } catch (err) {
            setError(err instanceof Error ? err.message : "Could not update follow status.");
          }
        }}
        onStartDirectMessage={(uid) => void handleStartDirectMessage(uid)}
      />
    </div>
  );
}

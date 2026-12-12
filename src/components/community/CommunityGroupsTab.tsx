import {
  CheckCircle2,
  Crown,
  Lock,
  Megaphone,
  MessageCircle,
  Plus,
  Search,
  Send,
  Shield,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useLanguage } from "../../context/LanguageContext";
import {
  createCommunityGroup,
  createCommunityPost,
  fetchCommunityGroupDetail,
  fetchConversationMessages,
  fetchGroupConversation,
  inviteFarmerToGroup,
  joinCommunityGroup,
  leaveCommunityGroup,
  publishGroupAnnouncement,
  sendConversationMessage,
  updateGroupMemberRole,
} from "../../services/communityService";
import type {
  CommunityConversation,
  CommunityGroup,
  CommunityGroupRole,
  CommunityMessage,
  CommunityPostItem,
  CommunityPublicProfile,
} from "../../types/community";
import type { AuthUser } from "../../types/marutham";

interface CommunityGroupsTabProps {
  user: AuthUser | null;
  groups: CommunityGroup[];
  posts: CommunityPostItem[];
  profiles: CommunityPublicProfile[];
  initialGroupId?: string | null;
  liveMessages: CommunityMessage[];
  onGroupUpdated: (group: CommunityGroup) => void;
  onPostCreated: (post: CommunityPostItem) => void;
  onOpenPost: (postId: string) => void;
  onOpenFarmerProfile: (uid: string) => void;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function CommunityGroupsTab({
  user,
  groups,
  posts,
  profiles,
  initialGroupId,
  liveMessages,
  onGroupUpdated,
  onPostCreated,
  onOpenPost,
  onOpenFarmerProfile,
  onNotice,
  onError,
}: CommunityGroupsTabProps) {
  const { language, t } = useLanguage();
  const [search, setSearch] = useState("");
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(initialGroupId || null);
  const [groupDetail, setGroupDetail] = useState<CommunityGroup | null>(null);
  const [subTab, setSubTab] = useState<"posts" | "chat" | "members">("posts");

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState({
    name: "",
    description: "",
    category: "Crop Focus",
    regionFocus: user?.state || "All India",
    cropFocus: "",
    isPrivate: false,
  });

  // Group post / announcement composer
  const [postTitle, setPostTitle] = useState("");
  const [postBody, setPostBody] = useState("");
  const [isAnnouncement, setIsAnnouncement] = useState(false);

  // Embedded group chat
  const [groupConv, setGroupConv] = useState<CommunityConversation | null>(null);
  const [chatMessages, setChatMessages] = useState<CommunityMessage[]>([]);
  const [chatText, setChatText] = useState("");
  const [inviteTargetUid, setInviteTargetUid] = useState("");

  useEffect(() => {
    if (initialGroupId) setSelectedGroupId(initialGroupId);
  }, [initialGroupId]);

  useEffect(() => {
    if (!selectedGroupId) {
      setGroupDetail(null);
      setGroupConv(null);
      setChatMessages([]);
      return;
    }
    void fetchCommunityGroupDetail(selectedGroupId)
      .then((res) => setGroupDetail(res.group))
      .catch((err) => onError(err instanceof Error ? err.message : "Could not load group."));
  }, [selectedGroupId, onError]);

  useEffect(() => {
    if (!selectedGroupId || subTab !== "chat" || !user?.id || !groupDetail?.isJoined) return;
    void fetchGroupConversation(selectedGroupId)
      .then(async (res) => {
        setGroupConv(res.conversation);
        const msgs = await fetchConversationMessages(res.conversation.id);
        setChatMessages(msgs.messages);
      })
      .catch(() => {});
  }, [selectedGroupId, subTab, user?.id, groupDetail?.isJoined]);

  // Append incoming WebSocket messages belonging to active group chat
  useEffect(() => {
    if (!groupConv) return;
    const matching = liveMessages.filter((m) => m.conversationId === groupConv.id);
    if (matching.length === 0) return;
    setChatMessages((prev) => {
      const seen = new Set(prev.map((p) => p.id));
      const next = [...prev];
      for (const m of matching) {
        if (!seen.has(m.id)) {
          next.push(m);
        }
      }
      return next;
    });
  }, [liveMessages, groupConv]);

  const filteredGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.description.toLowerCase().includes(q) ||
        g.cropFocus.toLowerCase().includes(q) ||
        g.regionFocus.toLowerCase().includes(q)
    );
  }, [groups, search]);

  const groupPosts = useMemo(
    () => posts.filter((p) => p.groupId === selectedGroupId),
    [posts, selectedGroupId]
  );

  const canManageGroup = Boolean(
    user &&
      (user.role === "admin" ||
        user.role === "super_admin" ||
        groupDetail?.currentUserRole === "admin" ||
        groupDetail?.currentUserRole === "moderator")
  );
  const isGroupAdmin = Boolean(
    user &&
      (user.role === "admin" ||
        user.role === "super_admin" ||
        groupDetail?.currentUserRole === "admin")
  );

  const handleCreateGroup = async (e: FormEvent) => {
    e.preventDefault();
    if (!user?.id) {
      onError("Please sign in to create a farming group.");
      return;
    }
    try {
      const { group } = await createCommunityGroup(createForm);
      onGroupUpdated(group);
      setShowCreateModal(false);
      setCreateForm({
        name: "",
        description: "",
        category: "Crop Focus",
        regionFocus: user?.state || "All India",
        cropFocus: "",
        isPrivate: false,
      });
      setSelectedGroupId(group.id);
      setGroupDetail(group);
      onNotice(`Created community group "${group.name}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to create group.");
    }
  };

  const handleJoinOrLeave = async (group: CommunityGroup) => {
    if (!user?.id) {
      onError("Please sign in to join or leave farming groups.");
      return;
    }
    try {
      const { group: updated } = group.isJoined
        ? await leaveCommunityGroup(group.id)
        : await joinCommunityGroup(group.id);
      onGroupUpdated(updated);
      if (selectedGroupId === group.id) setGroupDetail(updated);
      onNotice(group.isJoined ? `Left ${group.name}.` : `Joined ${group.name}!`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not update membership.");
    }
  };

  const handleCreateGroupPost = async (e: FormEvent) => {
    e.preventDefault();
    if (!user?.id || !selectedGroupId) return;
    try {
      if (isAnnouncement) {
        const { post } = await publishGroupAnnouncement(selectedGroupId, {
          title: postTitle,
          body: postBody,
        });
        onPostCreated(post);
      } else {
        const { post } = await createCommunityPost({
          groupId: selectedGroupId,
          category: "Question",
          title: postTitle,
          body: postBody,
          cropName: groupDetail?.cropFocus || "General",
          language,
          showLocation: true,
        });
        onPostCreated(post);
      }
      setPostTitle("");
      setPostBody("");
      setIsAnnouncement(false);
      onNotice("Published inside group.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to post in group.");
    }
  };

  const handleSendGroupChat = async (e: FormEvent) => {
    e.preventDefault();
    if (!groupConv || !chatText.trim()) return;
    try {
      const res = await sendConversationMessage(groupConv.id, { body: chatText });
      setChatMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
      );
      setChatText("");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to send message.");
    }
  };

  const handleRoleChange = async (memberUid: string, role: CommunityGroupRole) => {
    if (!selectedGroupId) return;
    try {
      const { group } = await updateGroupMemberRole(selectedGroupId, memberUid, role);
      setGroupDetail(group);
      onGroupUpdated(group);
      onNotice(`Updated member role to ${role}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not change role.");
    }
  };

  const handleInviteFarmer = async () => {
    if (!selectedGroupId || !inviteTargetUid) return;
    try {
      const { group } = await inviteFarmerToGroup(selectedGroupId, inviteTargetUid);
      setGroupDetail(group);
      onGroupUpdated(group);
      setInviteTargetUid("");
      onNotice("Invitation sent to farmer!");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not invite farmer.");
    }
  };

  return (
    <div className="space-y-6">
      {!groupDetail && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#5E7263] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search specialized farming groups (Rice, Organic, Tamil Nadu...)"
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#CBD8CB] bg-white text-sm min-h-[42px]"
            />
          </div>
          {user?.id && (
            <button
              type="button"
              onClick={() => setShowCreateModal((v) => !v)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] text-white text-xs font-semibold min-h-[42px]"
            >
              {showCreateModal ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              <span>{showCreateModal ? t("common.cancel") : t("community.createGroup")}</span>
            </button>
          )}
        </div>
      )}

      {/* Create Custom Group Form */}
      {showCreateModal && (
        <form onSubmit={handleCreateGroup} className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-4">
          <h3 className="font-display text-base font-bold text-[#14532D]">Create Custom Farming Community Group</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              placeholder="Group Name (e.g., Cauvery Delta SRI Growers) *"
              value={createForm.name}
              onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm"
            />
            <input
              type="text"
              placeholder="Primary Crop Focus (e.g., Paddy, Millets)"
              value={createForm.cropFocus}
              onChange={(e) => setCreateForm({ ...createForm, cropFocus: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm"
            />
            <input
              type="text"
              placeholder="Region / State Focus"
              value={createForm.regionFocus}
              onChange={(e) => setCreateForm({ ...createForm, regionFocus: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm"
            />
            <label className="flex items-center gap-2 text-xs font-medium text-[#334438] px-2">
              <input
                type="checkbox"
                checked={createForm.isPrivate}
                onChange={(e) => setCreateForm({ ...createForm, isPrivate: e.target.checked })}
                className="w-4 h-4 accent-[#0f4c29]"
              />
              <span>Private Group (Invite-only)</span>
            </label>
          </div>
          <textarea
            rows={2}
            placeholder="Describe the purpose and topics of this farming group..."
            value={createForm.description}
            onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm"
          />
          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-[#0f4c29] text-white text-xs font-semibold"
          >
            Launch Group
          </button>
        </form>
      )}

      {/* Selected Group Workspace */}
      {groupDetail && (
        <div className="rounded-2xl border-2 border-[#0f4c29]/30 bg-white p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-xl font-bold text-[#0F1F14]">{groupDetail.name}</h2>
                {groupDetail.isOfficial && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#DCFCE7] text-[#166534] text-[10px] font-bold">
                    <CheckCircle2 className="w-3 h-3" />
                    Official Community
                  </span>
                )}
                {groupDetail.isPrivate && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F1F5F9] text-[#334155] text-[10px] font-bold">
                    <Lock className="w-3 h-3" />
                    Private
                  </span>
                )}
              </div>
              <p className="text-xs text-[#4B5E50]">{groupDetail.description}</p>
              <p className="text-[11px] text-[#5E7263] font-semibold pt-1">
                {groupDetail.category} · {groupDetail.regionFocus} · {groupDetail.memberCount} Member(s)
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {user?.id && (
                <button
                  type="button"
                  onClick={() => void handleJoinOrLeave(groupDetail)}
                  className={`px-4 py-2 rounded-xl text-xs font-semibold ${
                    groupDetail.isJoined
                      ? "border border-[#CBD8CB] text-[#334438] hover:bg-[#FEF2F2] hover:text-[#991B1B]"
                      : "bg-[#0f4c29] text-white hover:bg-[#14532D]"
                  }`}
                >
                  {groupDetail.isJoined ? t("community.leaveGroup") : t("community.joinGroup")}
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedGroupId(null)}
                className="px-3 py-2 rounded-xl border border-[#DCE8DC] text-xs font-semibold text-[#5E7263]"
              >
                All Groups
              </button>
            </div>
          </div>

          {/* Group Sub-Tabs */}
          <div className="flex flex-wrap gap-2 border-b border-[#EEF4EE] pb-3">
            <button
              type="button"
              onClick={() => setSubTab("posts")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold ${
                subTab === "posts" ? "bg-[#0f4c29] text-white" : "bg-[#F4F9F4] text-[#334438]"
              }`}
            >
              Group Posts ({groupPosts.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab("chat")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${
                subTab === "chat" ? "bg-[#0f4c29] text-white" : "bg-[#F4F9F4] text-[#334438]"
              }`}
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Group Live Chat</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab("members")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold ${
                subTab === "members" ? "bg-[#0f4c29] text-white" : "bg-[#F4F9F4] text-[#334438]"
              }`}
            >
              Members ({groupDetail.memberCount})
            </button>
          </div>

          {/* Group Posts Sub-tab */}
          {subTab === "posts" && (
            <div className="space-y-4">
              {user?.id && (
                <form onSubmit={handleCreateGroupPost} className="rounded-xl bg-[#F7FAF7] border border-[#DCE8DC] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#14532D]">Share inside {groupDetail.name}</span>
                    {canManageGroup && (
                      <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#92400E] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isAnnouncement}
                          onChange={(e) => setIsAnnouncement(e.target.checked)}
                          className="accent-[#0f4c29]"
                        />
                        <Megaphone className="w-3.5 h-3.5" />
                        <span>Publish as Group Announcement (notifies members)</span>
                      </label>
                    )}
                  </div>
                  <input
                    type="text"
                    required
                    placeholder="Headline..."
                    value={postTitle}
                    onChange={(e) => setPostTitle(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white text-sm"
                  />
                  <textarea
                    rows={2}
                    required
                    placeholder="Write your question, field tip, or announcement for group members..."
                    value={postBody}
                    onChange={(e) => setPostBody(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white text-sm"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-[#0f4c29] text-white text-xs font-semibold"
                  >
                    {isAnnouncement ? "Publish Announcement" : "Post to Group"}
                  </button>
                </form>
              )}

              {groupPosts.length === 0 ? (
                <p className="text-xs text-[#5E7263]">No posts in this group yet. Start the discussion!</p>
              ) : (
                <div className="space-y-3">
                  {groupPosts.map((p) => (
                    <div key={p.id} className="rounded-xl border border-[#DCE8DC] p-4 flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 text-xs text-[#166534] font-semibold">
                          <span>{p.authorName}</span>
                          {p.isGroupAnnouncement && (
                            <span className="px-1.5 py-0.5 rounded bg-[#FEF3C7] text-[#92400E] text-[10px]">
                              Announcement
                            </span>
                          )}
                          <span className="text-[#64748B] font-normal">
                            · {new Date(p.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <h4 className="font-bold text-sm text-[#0F1F14] mt-1">{p.title}</h4>
                        <p className="text-xs text-[#334438] mt-1 line-clamp-2">{p.body}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenPost(p.id)}
                        className="shrink-0 px-3 py-1.5 rounded-lg border border-[#0f4c29] text-[#0f4c29] text-xs font-semibold hover:bg-[#EAF5EC]"
                      >
                        Open Thread ({p.commentsCount})
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Group Live Chat Sub-tab */}
          {subTab === "chat" && (
            <div className="space-y-3">
              {!user?.id || !groupDetail.isJoined ? (
                <div className="rounded-xl bg-[#F7FAF7] p-6 text-center text-xs text-[#4B5E50]">
                  Join <strong>{groupDetail.name}</strong> to participate in real-time group chat with fellow members.
                </div>
              ) : (
                <>
                  <div className="h-72 overflow-y-auto rounded-xl border border-[#DCE8DC] bg-[#FAFDFA] p-4 space-y-2.5">
                    {chatMessages.length === 0 ? (
                      <p className="text-xs text-[#5E7263] text-center pt-10">
                        No group chat messages yet. Say hello to fellow farmers!
                      </p>
                    ) : (
                      chatMessages.map((msg) => {
                        const mine = msg.senderUid === user.id;
                        return (
                          <div key={msg.id} className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
                            <div
                              className={`max-w-[80%] rounded-xl px-3.5 py-2 text-xs ${
                                mine
                                  ? "bg-[#0f4c29] text-white"
                                  : "bg-white border border-[#DCE8DC] text-[#0F1F14]"
                              }`}
                            >
                              {!mine && (
                                <p className="font-bold text-[11px] text-[#166534] mb-0.5">{msg.senderName}</p>
                              )}
                              <p className="whitespace-pre-wrap">{msg.body}</p>
                              <p className={`text-[10px] mt-1 ${mine ? "text-white/75" : "text-[#64748B]"}`}>
                                {new Date(msg.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                              </p>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                  <form onSubmit={handleSendGroupChat} className="flex gap-2">
                    <input
                      type="text"
                      value={chatText}
                      onChange={(e) => setChatText(e.target.value)}
                      placeholder={`Message ${groupDetail.name}...`}
                      className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0f4c29] text-white text-xs font-semibold"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Send</span>
                    </button>
                  </form>
                </>
              )}
            </div>
          )}

          {/* Group Members Sub-tab */}
          {subTab === "members" && (
            <div className="space-y-4">
              {user?.id && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[#F7FAF7] p-3">
                  <select
                    value={inviteTargetUid}
                    onChange={(e) => setInviteTargetUid(e.target.value)}
                    className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white text-xs"
                  >
                    <option value="">Select a farmer to invite...</option>
                    {profiles
                      .filter((p) => !groupDetail.members?.some((m) => m.userId === p.userId))
                      .map((p) => (
                        <option key={p.userId} value={p.userId}>
                          {p.displayName} {p.state ? `(${p.state})` : ""}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    disabled={!inviteTargetUid}
                    onClick={() => void handleInviteFarmer()}
                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-[#0f4c29] disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Invite Farmer</span>
                  </button>
                </div>
              )}

              {!groupDetail.members || groupDetail.members.length === 0 ? (
                <p className="text-xs text-[#5E7263]">No members have joined this group yet.</p>
              ) : (
                <div className="divide-y divide-[#EEF4EE]">
                  {groupDetail.members.map((m) => (
                    <div key={m.userId} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => onOpenFarmerProfile(m.userId)}
                          className="text-xs font-bold text-[#0F1F14] hover:underline"
                        >
                          {m.displayName}
                        </button>
                        {m.isOnline && <span className="w-2 h-2 rounded-full bg-[#16A34A]" title="Online" />}
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F1F5F9] text-[10px] font-semibold text-[#334155]">
                          {m.role === "admin" && <Crown className="w-3 h-3 text-[#B45309]" />}
                          {m.role === "moderator" && <Shield className="w-3 h-3 text-[#1D4ED8]" />}
                          {m.role}
                        </span>
                      </div>

                      {isGroupAdmin && m.userId !== user?.id && (
                        <select
                          aria-label={`Change role for ${m.displayName}`}
                          value={m.role}
                          onChange={(e) => void handleRoleChange(m.userId, e.target.value as CommunityGroupRole)}
                          className="px-2.5 py-1 rounded-lg border border-[#CBD8CB] text-[11px] bg-white"
                        >
                          <option value="member">Member</option>
                          <option value="moderator">Moderator</option>
                          <option value="admin">Admin</option>
                        </select>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Groups Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredGroups.map((group) => (
          <div
            key={group.id}
            className="rounded-2xl border border-[#DCE8DC] bg-white p-5 flex flex-col justify-between gap-4 hover:border-[#0f4c29]/40 transition-colors"
          >
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="px-2 py-0.5 rounded bg-[#F0FDF4] border border-[#BBF7D0] text-[10px] font-bold text-[#166534]">
                  {group.isOfficial ? "Official Community" : group.category}
                </span>
                <span className="text-[11px] font-semibold text-[#5E7263] flex items-center gap-1 tabular-nums">
                  <Users className="w-3.5 h-3.5" />
                  {group.memberCount}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setSelectedGroupId(group.id)}
                className="text-left font-display text-base font-bold text-[#0F1F14] hover:text-[#0f4c29] hover:underline"
              >
                {group.name}
              </button>
              <p className="text-xs text-[#4B5E50] line-clamp-2">{group.description}</p>
              <p className="text-[11px] text-[#64748B]">
                {group.regionFocus} · {group.cropFocus}
              </p>
            </div>

            <div className="flex items-center gap-2 pt-2 border-t border-[#EEF4EE]">
              <button
                type="button"
                onClick={() => setSelectedGroupId(group.id)}
                className="flex-1 px-3 py-2 rounded-xl border border-[#DCE8DC] text-xs font-semibold text-[#14532D] hover:bg-[#F7FAF7]"
              >
                Open Group
              </button>
              {user?.id && (
                <button
                  type="button"
                  onClick={() => void handleJoinOrLeave(group)}
                  className={`flex-1 px-3 py-2 rounded-xl text-xs font-semibold ${
                    group.isJoined
                      ? "bg-[#EAF5EC] text-[#0f4c29] border border-[#0f4c29]/30"
                      : "bg-[#0f4c29] text-white hover:bg-[#14532D]"
                  }`}
                >
                  {group.isJoined ? "Joined" : t("community.joinGroup")}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

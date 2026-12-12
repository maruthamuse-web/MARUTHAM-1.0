import {
  Check,
  CheckCheck,
  CornerDownLeft,
  ImagePlus,
  MessageCircle,
  Send,
  Users,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useLanguage } from "../../context/LanguageContext";
import {
  fetchConversationMessages,
  markConversationRead,
  sendCommunityTyping,
  sendConversationMessage,
  startDirectConversation,
  uploadCommunityMediaFile,
} from "../../services/communityService";
import type {
  CommunityConversation,
  CommunityMessage,
  CommunityPublicProfile,
} from "../../types/community";
import type { AuthUser } from "../../types/marutham";

interface CommunityMessagesTabProps {
  user: AuthUser | null;
  conversations: CommunityConversation[];
  profiles: CommunityPublicProfile[];
  initialConversationId?: string | null;
  liveMessages: CommunityMessage[];
  typingByConversation: Record<string, { userId: string; displayName: string }>;
  onConversationsUpdated: (conv: CommunityConversation) => void;
  onError: (msg: string) => void;
}

export function CommunityMessagesTab({
  user,
  conversations,
  profiles,
  initialConversationId,
  liveMessages,
  typingByConversation,
  onConversationsUpdated,
  onError,
}: CommunityMessagesTabProps) {
  const { t } = useLanguage();
  const [selectedConvId, setSelectedConvId] = useState<string | null>(initialConversationId || null);
  const [messages, setMessages] = useState<CommunityMessage[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<CommunityMessage | null>(null);
  const [attachedMediaUrl, setAttachedMediaUrl] = useState("");
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [newChatUid, setNewChatUid] = useState("");
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialConversationId) {
      setSelectedConvId(initialConversationId);
    } else if (!selectedConvId && conversations.length > 0) {
      setSelectedConvId(conversations[0].id);
    }
  }, [initialConversationId, conversations, selectedConvId]);

  const activeConv = useMemo(
    () => conversations.find((c) => c.id === selectedConvId) || null,
    [conversations, selectedConvId]
  );

  useEffect(() => {
    if (!selectedConvId || !user?.id) {
      setMessages([]);
      return;
    }
    setLoadingMsgs(true);
    void fetchConversationMessages(selectedConvId)
      .then((res) => {
        setMessages(res.messages);
        void markConversationRead(selectedConvId);
      })
      .catch((err) => onError(err instanceof Error ? err.message : "Failed to load conversation."))
      .finally(() => setLoadingMsgs(false));
  }, [selectedConvId, user?.id, onError]);

  // Append incoming WebSocket messages
  useEffect(() => {
    if (!selectedConvId) return;
    const incoming = liveMessages.filter((m) => m.conversationId === selectedConvId);
    if (incoming.length === 0) return;
    setMessages((prev) => {
      const map = new Map(prev.map((m) => [m.id, m]));
      for (const m of incoming) {
        map.set(m.id, m);
      }
      return Array.from(map.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    });
    if (user?.id) {
      void markConversationRead(selectedConvId);
    }
  }, [liveMessages, selectedConvId, user?.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  if (!user) {
    return (
      <div className="rounded-2xl border border-[#DCE8DC] bg-white p-8 text-center space-y-3">
        <MessageCircle className="w-8 h-8 text-[#0f4c29] mx-auto" />
        <h3 className="font-display text-lg font-bold text-[#0F1F14]">
          Sign in for Private Farmer-to-Farmer Messaging
        </h3>
        <p className="text-xs text-[#4B5E50] max-w-md mx-auto">
          Direct 1-on-1 farmer messages and group chats are strictly private and encrypted to authenticated participants.
        </p>
        <Link
          to="/farmer-auth"
          className="inline-flex px-5 py-2.5 rounded-xl bg-[#0f4c29] text-white text-xs font-semibold"
        >
          {t("nav.signIn")}
        </Link>
      </div>
    );
  }

  const handleStartDirectChat = async (targetUid: string) => {
    if (!targetUid) return;
    try {
      const { conversation } = await startDirectConversation(targetUid);
      onConversationsUpdated(conversation);
      setSelectedConvId(conversation.id);
      setNewChatUid("");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not start direct conversation.");
    }
  };

  const handleDraftChange = (value: string) => {
    setDraft(value);
    if (!selectedConvId) return;
    sendCommunityTyping(selectedConvId, true);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => {
      sendCommunityTyping(selectedConvId, false);
    }, 1500);
  };

  const handleMediaAttach = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingMedia(true);
    try {
      const res = await uploadCommunityMediaFile(file);
      setAttachedMediaUrl(res.url);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to attach media.");
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedConvId || (!draft.trim() && !attachedMediaUrl)) return;
    sendCommunityTyping(selectedConvId, false);
    try {
      const res = await sendConversationMessage(selectedConvId, {
        body: draft,
        replyToMessageId: replyTo?.id || null,
        mediaUrl: attachedMediaUrl,
      });
      setMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
      );
      onConversationsUpdated(res.conversation);
      setDraft("");
      setReplyTo(null);
      setAttachedMediaUrl("");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to send message.");
    }
  };

  const getConversationTitle = (conv: CommunityConversation) => {
    if (conv.conversationType === "group") {
      return conv.groupName || "Farming Group Chat";
    }
    const other = conv.participants.find((p) => p.userId !== user.id);
    return other?.displayName || "Farmer Direct Chat";
  };

  const getOtherParticipant = (conv: CommunityConversation) =>
    conv.participants.find((p) => p.userId !== user.id);

  const otherFarmers = profiles.filter((p) => p.userId !== user.id);
  const typingActor = selectedConvId ? typingByConversation[selectedConvId] : undefined;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[540px]">
      {/* Conversations Sidebar */}
      <div className="lg:col-span-4 rounded-2xl border border-[#DCE8DC] bg-white flex flex-col overflow-hidden">
        <div className="p-4 border-b border-[#EEF4EE] space-y-2.5 bg-[#F7FBF8]">
          <h3 className="font-display text-sm font-bold text-[#0F1F14]">
            {t("community.tabMessages")}
          </h3>
          <div className="flex gap-2">
            <select
              aria-label="Start new direct message with farmer"
              value={newChatUid}
              onChange={(e) => {
                setNewChatUid(e.target.value);
                if (e.target.value) void handleStartDirectChat(e.target.value);
              }}
              className="flex-1 px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white text-xs"
            >
              <option value="">+ New direct chat with farmer...</option>
              {otherFarmers.map((f) => (
                <option key={f.userId} value={f.userId}>
                  {f.displayName} {f.isOnline && f.showOnlineStatus ? "(Online)" : ""}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#EEF4EE]">
          {conversations.length === 0 ? (
            <p className="p-6 text-xs text-[#5E7263] text-center">
              No active conversations yet. Pick a farmer above or join a group to start messaging.
            </p>
          ) : (
            conversations.map((conv) => {
              const other = getOtherParticipant(conv);
              const isSelected = conv.id === selectedConvId;
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => setSelectedConvId(conv.id)}
                  className={`w-full text-left p-3.5 transition-colors flex items-start gap-3 ${
                    isSelected ? "bg-[#EAF5EC]" : "hover:bg-[#FAFDFA]"
                  }`}
                >
                  <div className="relative w-10 h-10 rounded-full bg-[#DCE8DC] flex items-center justify-center text-xs font-bold text-[#14532D] shrink-0">
                    {conv.conversationType === "group" ? (
                      <Users className="w-4 h-4" />
                    ) : (
                      getConversationTitle(conv).slice(0, 2).toUpperCase()
                    )}
                    {other?.isOnline && other.showOnlineStatus && (
                      <span
                        className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-[#16A34A] border-2 border-white"
                        title={t("community.online")}
                      />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-[#0F1F14] truncate">
                        {getConversationTitle(conv)}
                      </p>
                      {conv.unreadCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#DC2626] text-white text-[10px] font-bold tabular-nums">
                          {conv.unreadCount}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#5E7263] truncate mt-0.5">
                      {conv.lastMessagePreview}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Chat Thread */}
      <div className="lg:col-span-8 rounded-2xl border border-[#DCE8DC] bg-white flex flex-col overflow-hidden">
        {!activeConv ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-xs text-[#5E7263]">
            <MessageCircle className="w-8 h-8 text-[#CBD8CB] mb-2" />
            Select a conversation or start a direct message with a fellow farmer.
          </div>
        ) : (
          <>
            {/* Conversation Header */}
            <div className="px-5 py-3.5 border-b border-[#EEF4EE] bg-[#F7FBF8] flex items-center justify-between">
              <div>
                <h4 className="font-display text-sm font-bold text-[#0F1F14]">
                  {getConversationTitle(activeConv)}
                </h4>
                <p className="text-[11px] text-[#5E7263]">
                  {typingActor && typingActor.userId !== user.id
                    ? `${typingActor.displayName} ${t("community.typing")}`
                    : activeConv.conversationType === "group"
                    ? `${activeConv.participants.length} participant(s)`
                    : getOtherParticipant(activeConv)?.isOnline &&
                      getOtherParticipant(activeConv)?.showOnlineStatus
                    ? t("community.online")
                    : "Direct Private Conversation"}
                </p>
              </div>
            </div>

            {/* Messages Scroll */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 bg-[#FAFDFA] max-h-[420px]">
              {loadingMsgs ? (
                <p className="text-xs text-[#5E7263] text-center pt-10">{t("common.loading")}</p>
              ) : messages.length === 0 ? (
                <p className="text-xs text-[#5E7263] text-center pt-10">
                  No messages yet. Write the first message below.
                </p>
              ) : (
                messages.map((msg) => {
                  const mine = msg.senderUid === user.id;
                  const readByOther = msg.readByUids.some((u) => u !== msg.senderUid);
                  return (
                    <div key={msg.id} className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
                      <div
                        className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-xs shadow-xs ${
                          mine
                            ? "bg-[#0f4c29] text-white"
                            : "bg-white border border-[#DCE8DC] text-[#0F1F14]"
                        }`}
                      >
                        {!mine && (
                          <p className="font-bold text-[11px] text-[#166534] mb-0.5">{msg.senderName}</p>
                        )}
                        {msg.replyToPreview && (
                          <div
                            className={`mb-1.5 rounded-lg px-2.5 py-1 text-[11px] border-l-2 ${
                              mine
                                ? "bg-white/10 border-white/60 text-white/90"
                                : "bg-[#F4F9F4] border-[#0f4c29] text-[#4B5E50]"
                            }`}
                          >
                            <span className="font-semibold">{msg.replyToPreview.senderName}: </span>
                            <span>{msg.replyToPreview.body}</span>
                          </div>
                        )}
                        <p className="whitespace-pre-wrap leading-relaxed">{msg.body}</p>
                        {msg.mediaUrl && (
                          <img
                            src={msg.mediaUrl}
                            alt="Chat attachment"
                            className="mt-2 rounded-lg max-h-52 object-cover border border-white/20"
                          />
                        )}
                        <div
                          className={`mt-1 flex items-center justify-end gap-2 text-[10px] ${
                            mine ? "text-white/80" : "text-[#64748B]"
                          }`}
                        >
                          <span>
                            {new Date(msg.createdAt).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                          {mine && (
                            <span className="inline-flex items-center gap-0.5" title={readByOther ? "Read" : "Delivered"}>
                              {readByOther ? <CheckCheck className="w-3 h-3" /> : <Check className="w-3 h-3" />}
                              <span>{readByOther ? "Read" : "Delivered"}</span>
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => setReplyTo(msg)}
                            className="hover:underline inline-flex items-center gap-0.5"
                            title="Reply to message"
                          >
                            <CornerDownLeft className="w-2.5 h-2.5" />
                            <span>Reply</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            {/* Composer */}
            <form onSubmit={handleSend} className="p-3.5 border-t border-[#EEF4EE] bg-white space-y-2">
              {replyTo && (
                <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#EAF5EC] text-[11px] text-[#14532D]">
                  <span>
                    Replying to <strong>{replyTo.senderName}</strong>: {replyTo.body.slice(0, 70)}
                  </span>
                  <button type="button" onClick={() => setReplyTo(null)}>
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              {attachedMediaUrl && (
                <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#F7FAF7] text-[11px] text-[#14532D]">
                  <span>Photo attached and ready to send</span>
                  <button type="button" onClick={() => setAttachedMediaUrl("")} className="underline text-[#991B1B]">
                    Remove
                  </button>
                </div>
              )}
              <div className="flex items-center gap-2">
                <label className="p-2.5 rounded-xl border border-[#CBD8CB] bg-[#FAFDFA] hover:bg-[#EAF5EC] text-[#14532D] cursor-pointer">
                  <ImagePlus className="w-4 h-4" />
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => void handleMediaAttach(e)}
                    className="sr-only"
                  />
                </label>
                <input
                  type="text"
                  value={draft}
                  onChange={(e) => handleDraftChange(e.target.value)}
                  placeholder="Write a message..."
                  className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
                />
                <button
                  type="submit"
                  disabled={uploadingMedia}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] text-white text-xs font-semibold min-h-[42px]"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{t("community.sendMessage")}</span>
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

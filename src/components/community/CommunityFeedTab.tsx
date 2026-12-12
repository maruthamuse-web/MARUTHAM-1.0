import {
  Bookmark,
  Camera,
  CornerDownRight,
  Flag,
  Globe,
  Heart,
  ImagePlus,
  Languages,
  Megaphone,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Send,
  Share2,
  Sparkles,
  ThumbsUp,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { CROP_GROWTH_STAGE_OPTIONS } from "../../data/indiaLocations";
import { useLanguage } from "../../context/LanguageContext";
import { normalizePreferredLanguage } from "../../i18n";
import {
  addCommunityComment,
  bookmarkCommunityPost,
  createCommunityPost,
  deleteCommunityComment,
  deleteCommunityPost,
  reactToCommunityPost,
  reportCommunityPost,
  shareCommunityPost,
  translateCommunityPost,
  updateCommunityComment,
  updateCommunityPost,
  uploadCommunityMediaFile,
} from "../../services/communityService";
import type {
  CommunityComment,
  CommunityGroup,
  CommunityPostCategory,
  CommunityPostItem,
  CommunityReactionType,
} from "../../types/community";
import type { AuthUser } from "../../types/marutham";
import { SmartImage } from "../SmartImage";

export const POST_CATEGORIES: CommunityPostCategory[] = [
  "Question",
  "Experience & Success Story",
  "Disease & Pest Help",
  "Harvest Update",
  "Irrigation & Fertilizer",
  "Market Information",
  "Government Scheme Info",
  "Healthy Crop",
  "Soil/Water",
];

const REPORT_REASONS = [
  "Misleading agricultural chemical advice",
  "Spam or unrelated promotion",
  "Harassment or abusive language",
  "Incorrect / unsafe dosage claim",
];

interface CommunityFeedTabProps {
  user: AuthUser | null;
  posts: CommunityPostItem[];
  groups: CommunityGroup[];
  highlightedPostId?: string | null;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  onPostsMutated: (post: CommunityPostItem, mode: "upsert" | "delete") => void;
  onOpenFarmerProfile: (uid: string) => void;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function CommunityFeedTab({
  user,
  posts,
  groups,
  highlightedPostId,
  hasMore,
  loadingMore,
  onLoadMore,
  onPostsMutated,
  onOpenFarmerProfile,
  onNotice,
  onError,
}: CommunityFeedTabProps) {
  const { language, t } = useLanguage();
  const [showComposer, setShowComposer] = useState(false);
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("All");
  const [sortBy, setSortBy] = useState<"recent" | "popular">("recent");
  const [savedOnly, setSavedOnly] = useState(false);

  const [form, setForm] = useState({
    groupId: "",
    category: "Question" as CommunityPostCategory,
    cropName: "",
    growthStage: "Vegetative",
    state: user?.state || "",
    district: user?.district || "",
    showLocation: true,
    language: language || "English",
    imageUrls: [] as string[],
    videoUrl: "",
    title: "",
    body: "",
  });

  // Comments & Replies drafts
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [replyingTo, setReplyingTo] = useState<{ postId: string; comment: CommunityComment } | null>(null);
  const [editingComment, setEditingComment] = useState<{ id: string; body: string } | null>(null);
  const [expandedCommentsPostIds, setExpandedCommentsPostIds] = useState<Record<string, boolean>>({});

  // Report modal state
  const [reportTarget, setReportTarget] = useState<CommunityPostItem | null>(null);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState("");

  // Per-post translation state
  const [translations, setTranslations] = useState<
    Record<string, { title: string; body: string; targetLanguage: string; active: boolean }>
  >({});
  const [translatingPostId, setTranslatingPostId] = useState<string | null>(null);

  const filteredPosts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = posts.filter((p) => {
      if (savedOnly && (!user?.id || !p.bookmarkedByUids.includes(user.id))) return false;
      if (categoryFilter !== "All" && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.body.toLowerCase().includes(q) ||
        p.cropName.toLowerCase().includes(q) ||
        p.authorName.toLowerCase().includes(q) ||
        p.district.toLowerCase().includes(q) ||
        p.state.toLowerCase().includes(q)
      );
    });
    const sorted = [...list];
    if (sortBy === "popular") {
      sorted.sort(
        (a, b) =>
          b.likesCount * 2 + b.commentsCount * 3 + b.sharesCount -
            (a.likesCount * 2 + a.commentsCount * 3 + a.sharesCount) ||
          b.createdAt.localeCompare(a.createdAt)
      );
    } else {
      sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    return sorted;
  }, [posts, savedOnly, user?.id, categoryFilter, search, sortBy]);

  const resetForm = () => {
    setEditingPostId(null);
    setForm({
      groupId: "",
      category: "Question",
      cropName: "",
      growthStage: "Vegetative",
      state: user?.state || "",
      district: user?.district || "",
      showLocation: true,
      language: language || "English",
      imageUrls: [],
      videoUrl: "",
      title: "",
      body: "",
    });
    setShowComposer(false);
  };

  const handleImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    if (!user?.id) {
      onError("Please sign in to upload crop photographs.");
      return;
    }
    const remaining = Math.max(0, 4 - form.imageUrls.length);
    if (remaining === 0) {
      onError("Maximum 4 images allowed per post.");
      return;
    }
    setUploadingMedia(true);
    onError("");
    try {
      const uploadedUrls: string[] = [];
      for (const file of files.slice(0, remaining)) {
        const res = await uploadCommunityMediaFile(file);
        if (res.mediaType === "image") {
          uploadedUrls.push(res.url);
        }
      }
      setForm((prev) => ({
        ...prev,
        imageUrls: [...prev.imageUrls, ...uploadedUrls].slice(0, 4),
      }));
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to upload selected image.");
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleVideoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!user?.id) {
      onError("Please sign in to upload farming videos.");
      return;
    }
    setUploadingMedia(true);
    onError("");
    try {
      const res = await uploadCommunityMediaFile(file);
      if (res.mediaType !== "video") {
        throw new Error("Please select an MP4 or WebM video file.");
      }
      setForm((prev) => ({ ...prev, videoUrl: res.url }));
    } catch (err) {
      onError(err instanceof Error ? err.message : "Video upload failed.");
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleSubmitPost = async (e: FormEvent) => {
    e.preventDefault();
    if (!user?.id) {
      onError("Please sign in to publish a community post.");
      return;
    }
    setSubmitting(true);
    onError("");
    try {
      if (editingPostId) {
        const { post } = await updateCommunityPost(editingPostId, {
          title: form.title,
          body: form.body,
          category: form.category,
          cropName: form.cropName || "General",
          growthStage: form.growthStage,
          showLocation: form.showLocation,
          state: form.state,
          district: form.district,
          imageUrls: form.imageUrls,
          videoUrl: form.videoUrl,
        });
        onPostsMutated(post, "upsert");
        onNotice("Post updated successfully.");
      } else {
        const { post } = await createCommunityPost({
          groupId: form.groupId || null,
          category: form.category,
          title: form.title,
          body: form.body,
          cropName: form.cropName || "General",
          growthStage: form.growthStage,
          state: form.state,
          district: form.district,
          showLocation: form.showLocation,
          language: form.language || language,
          imageUrls: form.imageUrls,
          videoUrl: form.videoUrl,
        });
        onPostsMutated(post, "upsert");
        onNotice("Published live to the farmer community!");
      }
      resetForm();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not save community post.");
    } finally {
      setSubmitting(false);
    }
  };

  const startEditPost = (post: CommunityPostItem) => {
    setEditingPostId(post.id);
    setForm({
      groupId: post.groupId || "",
      category: post.category,
      cropName: post.cropName,
      growthStage: post.growthStage || "Vegetative",
      state: post.state || user?.state || "",
      district: post.district || user?.district || "",
      showLocation: post.showLocation,
      language: normalizePreferredLanguage(post.language || language),
      imageUrls: post.imageUrls || [],
      videoUrl: post.videoUrl || "",
      title: post.title,
      body: post.body,
    });
    setShowComposer(true);
  };

  const handleDeletePost = async (postId: string) => {
    try {
      await deleteCommunityPost(postId);
      onPostsMutated({ id: postId } as CommunityPostItem, "delete");
      onNotice("Post removed.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not delete post.");
    }
  };

  const handleReact = async (postId: string, reactionType: CommunityReactionType) => {
    if (!user?.id) {
      onError("Please sign in to react to community posts.");
      return;
    }
    try {
      const { post } = await reactToCommunityPost(postId, reactionType);
      onPostsMutated(post, "upsert");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to update reaction.");
    }
  };

  const handleBookmark = async (postId: string) => {
    if (!user?.id) {
      onError("Please sign in to save posts.");
      return;
    }
    try {
      const { post, bookmarked } = await bookmarkCommunityPost(postId);
      onPostsMutated(post, "upsert");
      onNotice(bookmarked ? "Saved to your bookmarks." : "Removed from saved posts.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to update bookmark.");
    }
  };

  const handleShare = async (post: CommunityPostItem) => {
    const shareUrl = `${window.location.origin}/community?tab=feed&post=${post.id}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: post.title, text: post.body.slice(0, 120), url: shareUrl });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareUrl);
        onNotice("Post link copied to clipboard!");
      }
      if (user?.id) {
        const { post: updated } = await shareCommunityPost(post.id);
        onPostsMutated(updated, "upsert");
      }
    } catch {
      // ignore user cancel on Web Share
    }
  };

  const handleToggleTranslate = async (post: CommunityPostItem) => {
    const existing = translations[post.id];
    if (existing && existing.targetLanguage === language) {
      setTranslations((prev) => ({
        ...prev,
        [post.id]: { ...existing, active: !existing.active },
      }));
      return;
    }
    if (!user?.id) {
      onError("Please sign in to translate community posts.");
      return;
    }
    setTranslatingPostId(post.id);
    try {
      const res = await translateCommunityPost({
        title: post.title,
        body: post.body,
        targetLanguage: language,
      });
      setTranslations((prev) => ({
        ...prev,
        [post.id]: { ...res, active: true },
      }));
    } catch (err) {
      onError(err instanceof Error ? err.message : "Translation failed.");
    } finally {
      setTranslatingPostId(null);
    }
  };

  const handleSubmitComment = async (postId: string, e: FormEvent) => {
    e.preventDefault();
    if (!user?.id) {
      onError("Please sign in to write a comment.");
      return;
    }
    const text = (commentDrafts[postId] || "").trim();
    if (!text) return;
    const parentId = replyingTo?.postId === postId ? replyingTo.comment.id : null;
    try {
      const { post } = await addCommunityComment(postId, text, parentId);
      onPostsMutated(post, "upsert");
      setCommentDrafts((prev) => ({ ...prev, [postId]: "" }));
      if (replyingTo?.postId === postId) setReplyingTo(null);
      setExpandedCommentsPostIds((prev) => ({ ...prev, [postId]: true }));
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to post comment.");
    }
  };

  const handleSaveCommentEdit = async (postId: string) => {
    if (!editingComment) return;
    try {
      const { comment } = await updateCommunityComment(editingComment.id, editingComment.body);
      const targetPost = posts.find((p) => p.id === postId);
      if (targetPost) {
        onPostsMutated(
          {
            ...targetPost,
            comments: targetPost.comments.map((c) => (c.id === comment.id ? comment : c)),
          },
          "upsert"
        );
      }
      setEditingComment(null);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to edit comment.");
    }
  };

  const handleDeleteComment = async (post: CommunityPostItem, commentId: string) => {
    try {
      const res = await deleteCommunityComment(commentId);
      onPostsMutated(
        {
          ...post,
          comments: post.comments.filter((c) => c.id !== commentId && c.parentCommentId !== commentId),
          commentsCount: res.commentsCount,
        },
        "upsert"
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to delete comment.");
    }
  };

  const handleSubmitReport = async (e: FormEvent) => {
    e.preventDefault();
    if (!reportTarget || !user?.id) {
      onError("Sign in to submit a report.");
      return;
    }
    try {
      await reportCommunityPost(reportTarget.id, {
        reason: reportReason,
        details: reportDetails,
      });
      onNotice("Report submitted for administrator moderation review.");
      setReportTarget(null);
      setReportDetails("");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not submit report.");
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (showComposer) resetForm();
              else setShowComposer(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] text-white text-sm font-semibold min-h-[42px]"
          >
            {showComposer ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            <span>{showComposer ? t("common.cancel") : t("community.newPost")}</span>
          </button>

          {user?.id && (
            <button
              type="button"
              onClick={() => setSavedOnly((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border text-xs font-semibold min-h-[42px] ${
                savedOnly
                  ? "bg-[#EAF5EC] border-[#0f4c29] text-[#0f4c29]"
                  : "bg-white border-[#DCE8DC] text-[#334438] hover:bg-[#F7FAF7]"
              }`}
            >
              <Bookmark className={`w-3.5 h-3.5 ${savedOnly ? "fill-current" : ""}`} />
              <span>{t("community.tabSaved")}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Sort posts"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value === "popular" ? "popular" : "recent")}
            className="px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white text-xs font-semibold text-[#14532D] min-h-[40px]"
          >
            <option value="recent">Most Recent</option>
            <option value="popular">Most Popular</option>
          </select>
        </div>
      </div>

      {/* Sign-in Prompt for Guests */}
      {!user && (
        <div className="rounded-xl border border-[#DCE8DC] bg-[#F7FAF7] p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#334438]">
          <span>Browse live farmer discussions freely. Sign in to publish updates, reply, react, or message fellow farmers.</span>
          <Link to="/farmer-auth" className="font-bold text-[#0f4c29] underline">
            {t("nav.signIn")}
          </Link>
        </div>
      )}

      {/* Composer */}
      {showComposer && (
        <form onSubmit={handleSubmitPost} className="rounded-2xl border border-[#DCE8DC] bg-white p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-lg font-bold text-[#14532D]">
              {editingPostId ? "Edit Community Post" : "Create Farming Post"}
            </h3>
            <label className="flex items-center gap-2 text-xs font-medium text-[#334438] cursor-pointer">
              <input
                type="checkbox"
                checked={form.showLocation}
                onChange={(e) => setForm({ ...form, showLocation: e.target.checked })}
                className="w-4 h-4 accent-[#0f4c29]"
              />
              <span>Show State &amp; District publicly</span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <select
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value as CommunityPostCategory })}
              className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] bg-white text-sm min-h-[42px]"
            >
              {POST_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              value={form.groupId}
              onChange={(e) => setForm({ ...form, groupId: e.target.value })}
              className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] bg-white text-sm min-h-[42px]"
            >
              <option value="">Main Community Feed (All Farmers)</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  Group: {g.name}
                </option>
              ))}
            </select>

            <input
              type="text"
              required
              placeholder="Crop Name (e.g., Samba Paddy) *"
              value={form.cropName}
              onChange={(e) => setForm({ ...form, cropName: e.target.value })}
              className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />

            <select
              value={form.growthStage}
              onChange={(e) => setForm({ ...form, growthStage: e.target.value })}
              className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] bg-white text-sm min-h-[42px]"
            >
              {CROP_GROWTH_STAGE_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  Stage: {st}
                </option>
              ))}
            </select>

            <input
              type="text"
              placeholder="State (optional)"
              disabled={!form.showLocation}
              value={form.state}
              onChange={(e) => setForm({ ...form, state: e.target.value })}
              className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px] disabled:bg-[#F3F4F6]"
            />

            <input
              type="text"
              placeholder="District (optional)"
              disabled={!form.showLocation}
              value={form.district}
              onChange={(e) => setForm({ ...form, district: e.target.value })}
              className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px] disabled:bg-[#F3F4F6]"
            />
          </div>

          <input
            type="text"
            required
            placeholder="Headline (e.g., Drip schedule that increased tomato yield by 22%)"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
          />

          <textarea
            rows={4}
            required
            placeholder="Share crop observations, questions, irrigation/fertilizer tips, harvest results, market rates, or scheme experiences. Use @Name to mention a fellow farmer..."
            value={form.body}
            onChange={(e) => setForm({ ...form, body: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm"
          />

          {/* Photo & Video Uploads */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#CBD8CB] bg-[#F7FAF7] hover:bg-[#EAF5EC] text-xs font-semibold text-[#14532D] cursor-pointer">
                <Camera className="w-4 h-4" />
                <span>{uploadingMedia ? "Uploading..." : "Take Photo"}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  onChange={(e) => void handleImageUpload(e)}
                  className="sr-only"
                />
              </label>

              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#CBD8CB] bg-[#F7FAF7] hover:bg-[#EAF5EC] text-xs font-semibold text-[#14532D] cursor-pointer">
                <ImagePlus className="w-4 h-4" />
                <span>Photos (up to 4, 8 MB each)</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={(e) => void handleImageUpload(e)}
                  className="sr-only"
                />
              </label>

              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#CBD8CB] bg-[#F7FAF7] hover:bg-[#EAF5EC] text-xs font-semibold text-[#14532D] cursor-pointer">
                <Video className="w-4 h-4" />
                <span>Farm Video (MP4/WebM, 20 MB max)</span>
                <input
                  type="file"
                  accept="video/mp4,video/webm"
                  onChange={(e) => void handleVideoUpload(e)}
                  className="sr-only"
                />
              </label>
            </div>

            {form.imageUrls.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {form.imageUrls.map((url, idx) => (
                  <div key={`${url}-${idx}`} className="relative rounded-xl overflow-hidden border border-[#DCE8DC] aspect-[4/3]">
                    <SmartImage src={url} alt={`Uploaded crop ${idx + 1}`} fallbackTitle="Crop Photo" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          imageUrls: prev.imageUrls.filter((_, i) => i !== idx),
                        }))
                      }
                      aria-label="Remove image"
                      className="absolute top-1.5 right-1.5 p-1 rounded-full bg-white/90 text-[#991B1B] shadow"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {form.videoUrl && (
              <div className="relative rounded-xl overflow-hidden border border-[#DCE8DC] bg-black/5 max-w-md">
                <video src={form.videoUrl} controls className="w-full max-h-60 object-contain" />
                <button
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, videoUrl: "" }))}
                  className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#991B1B] px-2 py-1"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Remove Video</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting || uploadingMedia}
            className="px-5 py-2.5 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] disabled:opacity-60 text-white text-sm font-semibold min-h-[44px]"
          >
            {submitting ? t("common.saving") : editingPostId ? "Save Changes" : "Publish Post"}
          </button>
        </form>
      )}

      {/* Search & Category Chips */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-[#5E7263] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search posts by crop, symptom, district, scheme, or farmer..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {["All", ...POST_CATEGORIES].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                categoryFilter === cat
                  ? "bg-[#0f4c29] text-white"
                  : "bg-[#F4F9F4] text-[#334438] hover:bg-[#EAF5EC]"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Report Modal */}
      {reportTarget && (
        <div className="rounded-2xl border border-[#FECACA] bg-[#FEF2F2] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-[#991B1B]">
              Report Post for Review: &ldquo;{reportTarget.title}&rdquo;
            </h3>
            <button
              type="button"
              onClick={() => setReportTarget(null)}
              className="text-xs font-semibold text-[#991B1B] underline"
            >
              {t("common.cancel")}
            </button>
          </div>
          <form onSubmit={handleSubmitReport} className="space-y-3">
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#FECACA] bg-white text-sm"
            >
              {REPORT_REASONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <textarea
              rows={2}
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Optional details for the moderator..."
              className="w-full px-3 py-2 rounded-xl border border-[#FECACA] bg-white text-sm"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-[#991B1B] text-white text-xs font-semibold"
            >
              Submit Report
            </button>
          </form>
        </div>
      )}

      {/* Feed Cards */}
      {filteredPosts.length === 0 ? (
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-8 text-center text-sm text-[#4B5E50]">
          {savedOnly
            ? "You have not saved any community posts yet."
            : "No farmer community posts match your current search or filter yet. Share the first update!"}
        </div>
      ) : (
        <div className="space-y-5">
          {filteredPosts.map((post) => {
            const isOwner = Boolean(user?.id && post.authorUid === user.id);
            const myReaction = user?.id ? post.reactionMap?.[user.id] : undefined;
            const isBookmarked = Boolean(user?.id && post.bookmarkedByUids?.includes(user.id));
            const translationState = translations[post.id];
            const showTranslated = Boolean(translationState?.active);
            const displayTitle = showTranslated ? translationState.title : post.title;
            const displayBody = showTranslated ? translationState.body : post.body;

            const topLevelComments = post.comments.filter((c) => !c.parentCommentId);
            const repliesByParent = new Map<string, CommunityComment[]>();
            for (const c of post.comments) {
              if (c.parentCommentId) {
                const arr = repliesByParent.get(c.parentCommentId) || [];
                arr.push(c);
                repliesByParent.set(c.parentCommentId, arr);
              }
            }
            const showAllComments = Boolean(expandedCommentsPostIds[post.id]) || highlightedPostId === post.id;
            const visibleTopComments = showAllComments ? topLevelComments : topLevelComments.slice(-3);

            return (
              <article
                key={post.id}
                id={`post-${post.id}`}
                className={`rounded-2xl border bg-white p-5 sm:p-6 transition-shadow ${
                  highlightedPostId === post.id
                    ? "border-[#0f4c29] ring-2 ring-[#16A34A]/20"
                    : "border-[#DCE8DC]"
                }`}
              >
                {/* Header */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => onOpenFarmerProfile(post.authorUid)}
                      className="w-10 h-10 rounded-full bg-[#EAF5EC] border border-[#BBF7D0] overflow-hidden flex items-center justify-center text-sm font-bold text-[#14532D] shrink-0"
                    >
                      {post.authorAvatarUrl ? (
                        <img src={post.authorAvatarUrl} alt={post.authorName} className="w-full h-full object-cover" />
                      ) : (
                        post.authorName.slice(0, 2).toUpperCase()
                      )}
                    </button>
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenFarmerProfile(post.authorUid)}
                          className="text-sm font-bold text-[#0F1F14] hover:underline"
                        >
                          {post.authorName}
                        </button>
                        {post.authorIsExpert && (
                          <span className="px-1.5 py-0.5 rounded bg-[#DCFCE7] text-[#166534] text-[10px] font-bold">
                            Expert
                          </span>
                        )}
                        {post.isGroupAnnouncement && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#FEF3C7] text-[#92400E] text-[10px] font-bold">
                            <Megaphone className="w-3 h-3" />
                            Announcement
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#5E7263] mt-0.5">
                        {post.showLocation && (post.district || post.state)
                          ? `${[post.district, post.state].filter(Boolean).join(", ")} · `
                          : ""}
                        <span className="font-semibold text-[#166534]">{post.category}</span>
                        {post.cropName ? ` · ${post.cropName}` : ""}
                        {post.growthStage ? ` (${post.growthStage})` : ""}
                        {post.groupName ? ` · in ${post.groupName}` : ""}
                        {" · "}
                        {new Date(post.createdAt).toLocaleString()}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {post.moderationStatus === "flagged" && (
                      <span className="px-2 py-0.5 rounded bg-[#FEF3C7] text-[#92400E] text-[11px] font-semibold">
                        Under Review
                      </span>
                    )}
                    {post.language && post.language !== language && (
                      <button
                        type="button"
                        disabled={translatingPostId === post.id}
                        onClick={() => void handleToggleTranslate(post)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#CBD8CB] text-[11px] font-semibold text-[#14532D] hover:bg-[#EAF5EC]"
                      >
                        <Languages className="w-3.5 h-3.5" />
                        <span>
                          {translatingPostId === post.id
                            ? t("community.translating")
                            : showTranslated
                            ? t("community.showOriginal")
                            : t("community.translatePost")}
                        </span>
                      </button>
                    )}
                    {isOwner && (
                      <>
                        <button
                          type="button"
                          onClick={() => startEditPost(post)}
                          aria-label={`Edit post ${post.title}`}
                          className="p-1.5 rounded-lg border border-[#DCE8DC] text-[#14532D] hover:bg-[#EFF7F0]"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeletePost(post.id)}
                          aria-label={`Delete post ${post.title}`}
                          className="p-1.5 rounded-lg border border-[#FECACA] text-[#991B1B] hover:bg-[#FEF2F2]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                    {!isOwner && (
                      <button
                        type="button"
                        onClick={() => setReportTarget(post)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#E5E7EB] text-[11px] font-medium text-[#5E7263] hover:text-[#991B1B]"
                      >
                        <Flag className="w-3 h-3" />
                        <span>Report</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Title & Body */}
                <h2 className="font-display text-lg sm:text-xl font-bold text-[#0F1F14] mt-3">
                  {displayTitle}
                </h2>
                <p className="text-sm text-[#334438] mt-1.5 leading-relaxed whitespace-pre-wrap">
                  {displayBody}
                </p>
                {post.language && (
                  <p className="mt-1 inline-flex items-center gap-1 text-[10px] text-[#64748B]">
                    <Globe className="w-3 h-3" />
                    <span>{showTranslated ? `${language} (translated from ${post.language})` : post.language}</span>
                  </p>
                )}

                {/* Images */}
                {post.imageUrls && post.imageUrls.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
                    {post.imageUrls.map((url, idx) => (
                      <div
                        key={`${post.id}-img-${idx}`}
                        className="rounded-xl overflow-hidden border border-[#DCE8DC] aspect-[4/3] bg-[#F4F9F4]"
                      >
                        <SmartImage
                          src={url}
                          alt={`${post.cropName} field photo ${idx + 1}`}
                          fallbackTitle={post.cropName}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ))}
                  </div>
                )}

                {/* Video */}
                {post.videoUrl && (
                  <div className="mt-4 rounded-xl overflow-hidden border border-[#DCE8DC] bg-black/5 max-w-xl">
                    <video src={post.videoUrl} controls className="w-full max-h-80 object-contain" />
                  </div>
                )}

                {/* Action Bar */}
                <div className="mt-4 pt-3 border-t border-[#EEF4EE] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleReact(post.id, "like")}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-semibold transition-colors ${
                        myReaction === "like"
                          ? "border-[#0f4c29] bg-[#EAF5EC] text-[#0f4c29]"
                          : "border-[#DCE8DC] text-[#4B5E50] hover:bg-[#F7FAF7]"
                      }`}
                    >
                      <Heart className={`w-3.5 h-3.5 ${myReaction === "like" ? "fill-current" : ""}`} />
                      <span>
                        {t("community.like")} ({post.reactionCounts?.like ?? post.likesCount})
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleReact(post.id, "helpful")}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-semibold transition-colors ${
                        myReaction === "helpful"
                          ? "border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8]"
                          : "border-[#DCE8DC] text-[#4B5E50] hover:bg-[#F7FAF7]"
                      }`}
                    >
                      <ThumbsUp className="w-3.5 h-3.5" />
                      <span>Helpful ({post.reactionCounts?.helpful ?? 0})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleReact(post.id, "celebrate")}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border font-semibold transition-colors ${
                        myReaction === "celebrate"
                          ? "border-[#B45309] bg-[#FFFBEB] text-[#B45309]"
                          : "border-[#DCE8DC] text-[#4B5E50] hover:bg-[#F7FAF7]"
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>({post.reactionCounts?.celebrate ?? 0})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedCommentsPostIds((prev) => ({
                          ...prev,
                          [post.id]: !prev[post.id],
                        }))
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#DCE8DC] font-semibold text-[#4B5E50] hover:bg-[#F7FAF7]"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-[#16A34A]" />
                      <span className="tabular-nums">
                        {post.commentsCount} {t("community.comment")}
                      </span>
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleShare(post)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DCE8DC] text-[#4B5E50] hover:bg-[#F7FAF7] font-semibold"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>
                        {t("community.share")}
                        {post.sharesCount > 0 ? ` (${post.sharesCount})` : ""}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleBookmark(post.id)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border font-semibold ${
                        isBookmarked
                          ? "border-[#0f4c29] bg-[#EAF5EC] text-[#0f4c29]"
                          : "border-[#DCE8DC] text-[#4B5E50] hover:bg-[#F7FAF7]"
                      }`}
                    >
                      <Bookmark className={`w-3.5 h-3.5 ${isBookmarked ? "fill-current" : ""}`} />
                      <span>{isBookmarked ? t("community.saved") : t("community.save")}</span>
                    </button>
                  </div>
                </div>

                {/* Threaded Comments */}
                <div className="mt-4 space-y-2.5">
                  {topLevelComments.length > 3 && !showAllComments && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedCommentsPostIds((prev) => ({ ...prev, [post.id]: true }))
                      }
                      className="text-xs font-semibold text-[#0f4c29] hover:underline"
                    >
                      View all {topLevelComments.length} comments
                    </button>
                  )}

                  {visibleTopComments.map((cmt) => {
                    const childReplies = repliesByParent.get(cmt.id) || [];
                    const isCommentOwner = Boolean(user?.id && cmt.authorUid === user.id);

                    return (
                      <div key={cmt.id} className="space-y-1.5">
                        <div className="rounded-xl bg-[#F7FAF7] border border-[#E6EFE6] p-3 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => onOpenFarmerProfile(cmt.authorUid)}
                              className="font-bold text-[#14532D] hover:underline"
                            >
                              {cmt.authorName}
                            </button>
                            <div className="flex items-center gap-2 text-[11px] text-[#64748B]">
                              <span>{new Date(cmt.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                              {user?.id && (
                                <button
                                  type="button"
                                  onClick={() => setReplyingTo({ postId: post.id, comment: cmt })}
                                  className="font-semibold text-[#0f4c29] hover:underline"
                                >
                                  {t("community.reply")}
                                </button>
                              )}
                              {isCommentOwner && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => setEditingComment({ id: cmt.id, body: cmt.body })}
                                    className="font-semibold text-[#334155] hover:underline"
                                  >
                                    {t("common.edit")}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteComment(post, cmt.id)}
                                    className="font-semibold text-[#991B1B] hover:underline"
                                  >
                                    {t("common.delete")}
                                  </button>
                                </>
                              )}
                            </div>
                          </div>

                          {editingComment?.id === cmt.id ? (
                            <div className="mt-2 flex gap-2">
                              <input
                                type="text"
                                value={editingComment.body}
                                onChange={(e) => setEditingComment({ id: cmt.id, body: e.target.value })}
                                className="flex-1 px-2.5 py-1.5 rounded-lg border border-[#CBD8CB] text-xs"
                              />
                              <button
                                type="button"
                                onClick={() => void handleSaveCommentEdit(post.id)}
                                className="px-2.5 py-1 rounded-lg bg-[#0f4c29] text-white text-[11px] font-semibold"
                              >
                                {t("common.save")}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingComment(null)}
                                className="px-2 py-1 rounded-lg border border-[#CBD8CB] text-[11px]"
                              >
                                {t("common.cancel")}
                              </button>
                            </div>
                          ) : (
                            <p className="text-[#26382C] mt-1 whitespace-pre-wrap">{cmt.body}</p>
                          )}
                        </div>

                        {/* Nested Replies */}
                        {childReplies.length > 0 && (
                          <div className="pl-5 sm:pl-7 space-y-1.5">
                            {childReplies.map((rep) => {
                              const isRepOwner = Boolean(user?.id && rep.authorUid === user.id);
                              return (
                                <div
                                  key={rep.id}
                                  className="rounded-xl bg-[#FAFDFA] border border-[#E6EFE6] p-2.5 text-xs flex items-start gap-2"
                                >
                                  <CornerDownRight className="w-3.5 h-3.5 text-[#5E7263] mt-0.5 shrink-0" />
                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-center justify-between gap-2">
                                      <button
                                        type="button"
                                        onClick={() => onOpenFarmerProfile(rep.authorUid)}
                                        className="font-bold text-[#14532D] hover:underline"
                                      >
                                        {rep.authorName}
                                      </button>
                                      {isRepOwner && (
                                        <button
                                          type="button"
                                          onClick={() => void handleDeleteComment(post, rep.id)}
                                          className="text-[11px] font-semibold text-[#991B1B] hover:underline"
                                        >
                                          {t("common.delete")}
                                        </button>
                                      )}
                                    </div>
                                    <p className="text-[#334438] mt-0.5">{rep.body}</p>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {/* Comment / Reply Input */}
                  {user?.id && (
                    <form onSubmit={(e) => void handleSubmitComment(post.id, e)} className="space-y-1.5 pt-1">
                      {replyingTo?.postId === post.id && (
                        <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-[#EAF5EC] text-[11px] text-[#14532D]">
                          <span>
                            Replying to <strong>{replyingTo.comment.authorName}</strong>: &ldquo;
                            {replyingTo.comment.body.slice(0, 60)}&rdquo;
                          </span>
                          <button
                            type="button"
                            onClick={() => setReplyingTo(null)}
                            className="font-bold underline"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={commentDrafts[post.id] || ""}
                          onChange={(e) =>
                            setCommentDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))
                          }
                          placeholder={
                            replyingTo?.postId === post.id
                              ? `Write a reply to ${replyingTo.comment.authorName}...`
                              : "Write a helpful comment or @mention..."
                          }
                          className="flex-1 px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs min-h-[40px]"
                        />
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] text-white text-xs font-semibold min-h-[40px]"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>{replyingTo?.postId === post.id ? t("community.reply") : t("community.comment")}</span>
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </article>
            );
          })}

          {hasMore && (
            <div className="pt-2 text-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={onLoadMore}
                className="px-5 py-2.5 rounded-xl border border-[#CBD8CB] bg-white hover:bg-[#F7FAF7] text-xs font-semibold text-[#14532D]"
              >
                {loadingMore ? t("common.loading") : "Load More Posts"}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

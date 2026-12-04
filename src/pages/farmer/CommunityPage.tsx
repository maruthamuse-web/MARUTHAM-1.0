import {
  AlertCircle,
  Camera,
  Flag,
  Heart,
  ImagePlus,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { PageHeader } from "../../components/PageHeader";
import { useAuth } from "../../context/AuthContext";
import { CROP_GROWTH_STAGE_OPTIONS } from "../../data/indiaLocations";
import {
  createCommunityPostInFirebase,
  deleteCommunityPostFromFirebase,
  replyCommunityPostInFirebase,
  subscribeCommunityPosts,
  toggleLikeCommunityPostInFirebase,
  updateCommunityPostInFirebase,
} from "../../services/firestoreService";
import {
  createCommunityReportInFirebase,
  uploadCommunityImagesInFirebase,
} from "../../services/modulesFirestoreService";
import type { CommunityImageCategory, CommunityPost } from "../../types/marutham";

const IMAGE_CATEGORIES: CommunityImageCategory[] = [
  "Healthy Crop",
  "Disease Symptom",
  "Pest Sighting",
  "Soil/Water",
  "Harvest & Yield",
];

const REPORT_REASONS = [
  "Misleading agricultural chemical advice",
  "Spam or unrelated promotion",
  "Harassment or abusive language",
  "Incorrect / unsafe dosage claim",
];

export function CommunityPage() {
  const { user } = useAuth();
  const [posts, setPosts] = useState<CommunityPost[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("All");

  const [form, setForm] = useState({
    authorName: "",
    state: "",
    district: "",
    showLocation: true,
    cropTag: "",
    cropName: "",
    growthStage: "Vegetative",
    imageCategory: "Healthy Crop" as CommunityImageCategory,
    imageUrls: [] as string[],
    title: "",
    body: "",
  });

  const [replyDrafts, setReplyDrafts] = useState<Record<string, { author: string; text: string }>>({});
  const [reportTarget, setReportTarget] = useState<CommunityPost | null>(null);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState("");

  useEffect(() => {
    const unsubscribe = subscribeCommunityPosts(setPosts, (err) => setError(err.message));
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (user && !editingPostId) {
      setForm((f) => ({
        ...f,
        authorName: f.authorName || user.fullName,
        state: f.state || user.state || "",
        district: f.district || user.district || "",
      }));
    }
  }, [user, editingPostId]);

  const filteredPosts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return posts.filter((p) => {
      const catOk =
        categoryFilter === "All" || (p.imageCategory || "Healthy Crop") === categoryFilter;
      const searchOk =
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.body.toLowerCase().includes(q) ||
        (p.cropName || p.cropTag).toLowerCase().includes(q) ||
        p.district.toLowerCase().includes(q) ||
        p.authorName.toLowerCase().includes(q);
      return catOk && searchOk;
    });
  }, [posts, search, categoryFilter]);

  const handlePhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    if (!user?.id || !user.emailVerified) {
      setError("Please sign in with a verified farmer account to upload field photos.");
      return;
    }
    const remainingSlots = Math.max(0, 4 - form.imageUrls.length);
    if (remainingSlots === 0) {
      setError("Maximum 4 photos allowed per community post.");
      return;
    }
    setUploadingPhotos(true);
    setError(null);
    try {
      const urls = await uploadCommunityImagesInFirebase(
        user.id,
        files.slice(0, remainingSlots)
      );
      setForm((prev) => ({
        ...prev,
        imageUrls: [...prev.imageUrls, ...urls].slice(0, 4),
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload selected crop photo.");
    } finally {
      setUploadingPhotos(false);
    }
  };

  const handleRemoveImageUrl = (idx: number) => {
    setForm((prev) => ({
      ...prev,
      imageUrls: prev.imageUrls.filter((_, i) => i !== idx),
    }));
  };

  const resetForm = () => {
    setEditingPostId(null);
    setForm({
      authorName: user?.fullName || "",
      state: user?.state || "",
      district: user?.district || "",
      showLocation: true,
      cropTag: "",
      cropName: "",
      growthStage: "Vegetative",
      imageCategory: "Healthy Crop",
      imageUrls: [],
      title: "",
      body: "",
    });
    setShowForm(false);
  };

  const startEditPost = (post: CommunityPost) => {
    setEditingPostId(post.id);
    setForm({
      authorName: post.authorName,
      state: post.state || user?.state || "",
      district: post.district === "Location hidden" ? "" : post.district,
      showLocation: post.showLocation !== false,
      cropTag: post.cropTag,
      cropName: post.cropName || post.cropTag,
      growthStage: post.growthStage || "Vegetative",
      imageCategory: post.imageCategory || "Healthy Crop",
      imageUrls: post.imageUrls || [],
      title: post.title,
      body: post.body,
    });
    setShowForm(true);
    setError(null);
    setNotice(null);
  };

  const handleSavePost = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !user.emailVerified) {
      setError("Please sign in with a verified farmer account to share a field update.");
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      if (editingPostId) {
        await updateCommunityPostInFirebase(editingPostId, {
          title: form.title,
          body: form.body,
          cropTag: form.cropTag || form.cropName || "General",
          cropName: form.cropName || form.cropTag,
          growthStage: form.growthStage,
          imageCategory: form.imageCategory,
          imageUrls: form.imageUrls,
          state: form.state,
          district: form.district,
          showLocation: form.showLocation,
        });
        setNotice("Community post updated.");
      } else {
        await createCommunityPostInFirebase({
          authorName: form.authorName || user.fullName,
          state: form.state || user.state,
          district: form.district || user.district || "India",
          showLocation: form.showLocation,
          cropTag: form.cropTag || form.cropName || "General",
          cropName: form.cropName || form.cropTag,
          growthStage: form.growthStage,
          imageCategory: form.imageCategory,
          imageUrls: form.imageUrls,
          title: form.title,
          body: form.body,
        });
        setNotice("Field update published to Farmer Community.");
      }
      resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to publish post.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReply = async (post: CommunityPost, e: FormEvent) => {
    e.preventDefault();
    if (!user || !user.emailVerified) {
      setError("Please sign in with a verified farmer account to post a reply.");
      return;
    }
    const draft = replyDrafts[post.id] || { author: user.fullName, text: "" };
    const author = (draft.author || user.fullName).trim();
    const text = draft.text.trim();
    if (!author || !text) return;
    setError(null);
    try {
      await replyCommunityPostInFirebase(post, { author, text });
      setReplyDrafts((prev) => ({ ...prev, [post.id]: { author: user.fullName, text: "" } }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to submit reply.");
    }
  };

  const handleToggleLike = async (post: CommunityPost) => {
    if (!user?.id || !user.emailVerified) {
      setError("Please sign in with a verified account to appreciate field posts.");
      return;
    }
    setError(null);
    try {
      await toggleLikeCommunityPostInFirebase(post, user.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update post like.");
    }
  };

  const handleSubmitReport = async (e: FormEvent) => {
    e.preventDefault();
    if (!reportTarget || !user?.id || !user.emailVerified) {
      setError("Sign in with a verified account to submit a moderation report.");
      return;
    }
    setError(null);
    try {
      await createCommunityReportInFirebase({
        post: reportTarget,
        reporterUid: user.id,
        reporterName: user.fullName || user.email,
        reason: reportReason,
        details: reportDetails,
      });
      setNotice("Report submitted for administrator moderation review.");
      setReportTarget(null);
      setReportDetails("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit report.");
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <PageHeader
          title="Farmer Community"
          subtitle="Share field photos, pest sightings, crop stage updates, and proven cultivation practices with verified farmers across India."
        />
        <button
          type="button"
          onClick={() => {
            if (showForm) resetForm();
            else setShowForm(true);
          }}
          className="self-start sm:self-center inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] text-white text-sm font-semibold min-h-[44px] whitespace-nowrap"
        >
          {showForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
          <span>{showForm ? "Cancel" : "Share Field Update"}</span>
        </button>
      </div>

      {notice && (
        <div className="mb-5 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 text-sm text-[#166534]">
          {notice}
        </div>
      )}

      {error && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-sm text-[#991B1B]">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          {(!user || !user.emailVerified) && (
            <Link to="/farmer-auth" className="text-xs font-semibold underline text-[#14532D]">
              Sign In
            </Link>
          )}
        </div>
      )}

      {showForm && (
        <form onSubmit={handleSavePost} className="mb-6 rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[#14532D]">
              {editingPostId ? "Edit Your Field Update" : "New Farmer Community Update"}
            </h2>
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

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              placeholder="Your Name *"
              value={form.authorName}
              onChange={(e) => setForm({ ...form, authorName: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
            />
            <input
              type="text"
              placeholder="State (optional)"
              disabled={!form.showLocation}
              value={form.state}
              onChange={(e) => setForm({ ...form, state: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px] disabled:bg-[#F3F4F6]"
            />
            <input
              type="text"
              placeholder="District"
              disabled={!form.showLocation}
              value={form.district}
              onChange={(e) => setForm({ ...form, district: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px] disabled:bg-[#F3F4F6]"
            />
            <input
              type="text"
              required
              placeholder="Crop Name (e.g., Samba Paddy) *"
              value={form.cropName}
              onChange={(e) => setForm({ ...form, cropName: e.target.value, cropTag: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
            />
            <select
              value={form.growthStage}
              onChange={(e) => setForm({ ...form, growthStage: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
            >
              {CROP_GROWTH_STAGE_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  Stage: {st}
                </option>
              ))}
            </select>
            <select
              value={form.imageCategory}
              onChange={(e) =>
                setForm({ ...form, imageCategory: e.target.value as CommunityImageCategory })
              }
              className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
            >
              {IMAGE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  Category: {cat}
                </option>
              ))}
            </select>
          </div>

          <input
            type="text"
            required
            placeholder="Headline (e.g., Drip fertigation schedule that improved tomato yield)"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
          />

          <textarea
            rows={3}
            required
            placeholder="Describe what you observed in your field, treatments tried, or questions for fellow farmers..."
            value={form.body}
            onChange={(e) => setForm({ ...form, body: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm"
          />

          {/* Photo upload up to 4 images */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#CBD8CB] bg-[#F7FAF7] hover:bg-[#EAF5EC] text-xs font-semibold text-[#14532D] cursor-pointer">
                <Camera className="w-4 h-4" />
                <span>{uploadingPhotos ? "Uploading..." : "Take Crop Photo"}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  onChange={(e) => void handlePhotoUpload(e)}
                  className="sr-only"
                />
              </label>

              <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#CBD8CB] bg-[#F7FAF7] hover:bg-[#EAF5EC] text-xs font-semibold text-[#14532D] cursor-pointer">
                <ImagePlus className="w-4 h-4" />
                <span>Gallery Upload (up to 4 photos, 8 MB max each)</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={(e) => void handlePhotoUpload(e)}
                  className="sr-only"
                />
              </label>
            </div>

            {form.imageUrls.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {form.imageUrls.map((url, idx) => (
                  <div
                    key={`${url}-${idx}`}
                    className="relative rounded-xl overflow-hidden border border-[#DCE8DC] aspect-[4/3] bg-[#F4F9F4]"
                  >
                    <img
                      src={url}
                      alt={`Crop community upload ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveImageUrl(idx)}
                      aria-label="Remove uploaded photo"
                      className="absolute top-1.5 right-1.5 p-1 rounded-full bg-white/90 text-[#991B1B] shadow"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting || uploadingPhotos}
            className="px-5 py-2.5 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] disabled:opacity-60 text-white text-sm font-semibold min-h-[44px]"
          >
            {submitting
              ? "Saving..."
              : editingPostId
              ? "Save Post Changes"
              : "Post to Community"}
          </button>
        </form>
      )}

      {/* Search & Filter Bar */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 mb-6 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-[#5E7263] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search posts by crop, district, symptom, or author..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {["All", ...IMAGE_CATEGORIES].map((cat) => (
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
        <div className="mb-6 rounded-2xl border border-[#FECACA] bg-[#FEF2F2] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-[#991B1B]">
              Report Post for Moderation Review: &ldquo;{reportTarget.title}&rdquo;
            </h3>
            <button
              type="button"
              onClick={() => setReportTarget(null)}
              className="text-xs font-semibold text-[#991B1B] underline"
            >
              Cancel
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

      {filteredPosts.length === 0 ? (
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-8 text-sm text-[#4B5E50]">
          No matching community discussions found. Share a field update above or clear filters.
        </div>
      ) : (
        <div className="space-y-5">
          {filteredPosts.map((post) => {
            const draft = replyDrafts[post.id] || { author: user?.fullName || "", text: "" };
            const isOwner = Boolean(user?.id && post.authorUid === user.id);
            const likedByMe = Boolean(user?.id && post.likedByUids?.includes(user.id));
            const likesCount = post.likedByUids?.length || 0;

            return (
              <article key={post.id} className="rounded-2xl border border-[#DCE8DC] bg-white p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-[#166534] font-medium">
                    <Users className="w-4 h-4" />
                    <span>
                      {post.authorName}
                      {post.showLocation !== false && post.district
                        ? ` · ${post.district}${post.state ? `, ${post.state}` : ""}`
                        : ""}
                      {" · "}
                      {post.cropName || post.cropTag}
                      {post.growthStage ? ` (${post.growthStage})` : ""}
                      {post.imageCategory ? ` · ${post.imageCategory}` : ""}
                      {" · "}
                      {new Date(post.createdAt).toLocaleDateString()}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {post.moderationStatus === "flagged" && (
                      <span className="text-[11px] font-semibold text-[#92400E]">
                        Under Moderation Review
                      </span>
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
                          onClick={() => void deleteCommunityPostFromFirebase(post.id)}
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
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E5E7EB] text-[11px] font-medium text-[#5E7263] hover:text-[#991B1B]"
                      >
                        <Flag className="w-3 h-3" />
                        <span>Report</span>
                      </button>
                    )}
                  </div>
                </div>

                <h2 className="font-display text-xl font-bold text-[#0F1F14] mt-2">{post.title}</h2>
                <p className="text-sm text-[#334438] mt-2 leading-relaxed whitespace-pre-wrap">
                  {post.body}
                </p>

                {post.imageUrls && post.imageUrls.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
                    {post.imageUrls.map((url, idx) => (
                      <div
                        key={`${post.id}-img-${idx}`}
                        className="rounded-xl overflow-hidden border border-[#DCE8DC] aspect-[4/3] bg-[#F4F9F4]"
                      >
                        <img
                          src={url}
                          alt={`${post.cropName || post.cropTag} field photo ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ))}
                  </div>
                )}

                <div className="mt-4 pt-3 border-t border-[#EEF4EE] flex items-center gap-4 text-xs">
                  <button
                    type="button"
                    onClick={() => void handleToggleLike(post)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-semibold transition-colors ${
                      likedByMe
                        ? "border-[#0f4c29] bg-[#EAF5EC] text-[#0f4c29]"
                        : "border-[#DCE8DC] text-[#4B5E50] hover:bg-[#F7FAF7]"
                    }`}
                  >
                    <Heart className={`w-3.5 h-3.5 ${likedByMe ? "fill-current" : ""}`} />
                    <span className="tabular-nums">Helpful ({likesCount})</span>
                  </button>
                  <div className="flex items-center gap-1.5 font-semibold text-[#4B5E50]">
                    <MessageSquare className="w-4 h-4 text-[#16A34A]" />
                    <span className="tabular-nums">{post.replies.length} Replies</span>
                  </div>
                </div>

                <div className="mt-4 space-y-3">
                  {post.replies.map((rep) => (
                    <div key={rep.id} className="rounded-xl bg-[#F7FAF7] p-3 text-sm">
                      <p className="text-xs font-semibold text-[#14532D]">{rep.author}</p>
                      <p className="text-[#334438] mt-0.5">{rep.text}</p>
                    </div>
                  ))}

                  <form
                    onSubmit={(e) => void handleReply(post, e)}
                    className="flex flex-col sm:flex-row gap-2 pt-1"
                  >
                    <input
                      type="text"
                      placeholder="Your name"
                      value={draft.author}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({
                          ...prev,
                          [post.id]: { ...draft, author: e.target.value },
                        }))
                      }
                      className="sm:w-40 px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs min-h-[40px]"
                    />
                    <input
                      type="text"
                      placeholder="Write a helpful reply..."
                      value={draft.text}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({
                          ...prev,
                          [post.id]: { ...draft, text: e.target.value },
                        }))
                      }
                      className="flex-1 px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs min-h-[40px]"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-xl border border-[#14532D] text-[#14532D] hover:bg-[#EFF7F0] text-xs font-semibold min-h-[40px]"
                    >
                      Reply
                    </button>
                  </form>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

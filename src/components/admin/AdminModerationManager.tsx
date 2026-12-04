import {
  CheckCircle2,
  Flag,
  MessageSquareWarning,
  Search,
  ShoppingBasket,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  deleteCommunityPostFromFirebase,
  deleteMarketplaceListingFromFirebase,
  moderateCommunityPostInFirebase,
  moderateMarketplaceListingInFirebase,
} from "../../services/firestoreService";
import { updateCommunityReportStatusInFirebase } from "../../services/modulesFirestoreService";
import type {
  AuthUser,
  CommunityPost,
  CommunityReportRecord,
  MarketplaceListing,
} from "../../types/marutham";

interface AdminModerationManagerProps {
  reports: CommunityReportRecord[];
  posts: CommunityPost[];
  listings: MarketplaceListing[];
  actor: AuthUser;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}

export function AdminModerationManager({
  reports,
  posts,
  listings,
  actor,
  onNotice,
  onError,
}: AdminModerationManagerProps) {
  const [subTab, setSubTab] = useState<"reports" | "posts" | "marketplace">("reports");
  const [search, setSearch] = useState("");
  const [reportFilter, setReportFilter] = useState<"all" | CommunityReportRecord["status"]>("open");
  const [postFilter, setPostFilter] = useState<"all" | "active" | "flagged" | "removed">("all");
  const [listingFilter, setListingFilter] = useState<"all" | MarketplaceListing["status"]>("all");

  const openReportsCount = useMemo(
    () => reports.filter((r) => r.status === "open").length,
    [reports]
  );

  const filteredReports = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reports.filter((r) => {
      const statusOk = reportFilter === "all" || r.status === reportFilter;
      const qOk =
        !q ||
        r.postTitle.toLowerCase().includes(q) ||
        r.reporterName.toLowerCase().includes(q) ||
        r.reason.toLowerCase().includes(q) ||
        r.details.toLowerCase().includes(q);
      return statusOk && qOk;
    });
  }, [reports, reportFilter, search]);

  const filteredPosts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return posts.filter((p) => {
      const status = p.moderationStatus || "active";
      const statusOk = postFilter === "all" || status === postFilter;
      const qOk =
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.authorName.toLowerCase().includes(q) ||
        (p.cropName || p.cropTag).toLowerCase().includes(q) ||
        p.district.toLowerCase().includes(q);
      return statusOk && qOk;
    });
  }, [posts, postFilter, search]);

  const filteredListings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return listings.filter((l) => {
      const statusOk = listingFilter === "all" || l.status === listingFilter;
      const qOk =
        !q ||
        l.title.toLowerCase().includes(q) ||
        l.sellerName.toLowerCase().includes(q) ||
        l.location.toLowerCase().includes(q) ||
        l.category.toLowerCase().includes(q);
      return statusOk && qOk;
    });
  }, [listings, listingFilter, search]);

  const handleResolveReport = async (
    report: CommunityReportRecord,
    nextReportStatus: CommunityReportRecord["status"],
    postAction?: "flagged" | "removed"
  ) => {
    try {
      if (postAction && report.postId) {
        await moderateCommunityPostInFirebase(report.postId, postAction, actor);
      }
      await updateCommunityReportStatusInFirebase(report.id, nextReportStatus, actor);
      onNotice(
        postAction
          ? `Report resolved (${nextReportStatus}) and post set to ${postAction}.`
          : `Report marked as ${nextReportStatus}.`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to update report.");
    }
  };

  const handleModeratePost = async (
    postId: string,
    status: "active" | "flagged" | "removed"
  ) => {
    try {
      await moderateCommunityPostInFirebase(postId, status, actor);
      onNotice(`Community post status updated to ${status}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to moderate post.");
    }
  };

  const handleDeletePost = async (postId: string) => {
    try {
      await deleteCommunityPostFromFirebase(postId);
      onNotice("Community post permanently deleted.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to delete post.");
    }
  };

  const handleModerateListing = async (
    listingId: string,
    status: MarketplaceListing["status"]
  ) => {
    try {
      await moderateMarketplaceListingInFirebase(listingId, status, actor);
      onNotice(`Marketplace listing status set to ${status}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to update listing.");
    }
  };

  const handleDeleteListing = async (listingId: string) => {
    try {
      await deleteMarketplaceListingFromFirebase(listingId);
      onNotice("Marketplace listing removed.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to delete listing.");
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSubTab("reports")}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold min-h-[38px] ${
              subTab === "reports"
                ? "bg-[#0f4c29] text-white"
                : "bg-[#f5f9f6] text-[#334155] hover:bg-[#EAF5EC]"
            }`}
          >
            <Flag className="w-3.5 h-3.5" />
            <span>Community Reports ({openReportsCount} open)</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab("posts")}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold min-h-[38px] ${
              subTab === "posts"
                ? "bg-[#0f4c29] text-white"
                : "bg-[#f5f9f6] text-[#334155] hover:bg-[#EAF5EC]"
            }`}
          >
            <MessageSquareWarning className="w-3.5 h-3.5" />
            <span>Community Posts ({posts.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab("marketplace")}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold min-h-[38px] ${
              subTab === "marketplace"
                ? "bg-[#0f4c29] text-white"
                : "bg-[#f5f9f6] text-[#334155] hover:bg-[#EAF5EC]"
            }`}
          >
            <ShoppingBasket className="w-3.5 h-3.5" />
            <span>Marketplace Listings ({listings.length})</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, user, crop, or reason..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#CBD8CB] text-xs min-h-[38px]"
            />
          </div>

          {subTab === "reports" && (
            <select
              aria-label="Filter reports by status"
              value={reportFilter}
              onChange={(e) =>
                setReportFilter(e.target.value as "all" | CommunityReportRecord["status"])
              }
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[38px]"
            >
              <option value="all">All Reports</option>
              <option value="open">Open</option>
              <option value="reviewed">Reviewed</option>
              <option value="action_taken">Action Taken</option>
              <option value="dismissed">Dismissed</option>
            </select>
          )}

          {subTab === "posts" && (
            <select
              aria-label="Filter posts by status"
              value={postFilter}
              onChange={(e) =>
                setPostFilter(e.target.value as "all" | "active" | "flagged" | "removed")
              }
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[38px]"
            >
              <option value="all">All Posts</option>
              <option value="active">Active</option>
              <option value="flagged">Flagged</option>
              <option value="removed">Removed</option>
            </select>
          )}

          {subTab === "marketplace" && (
            <select
              aria-label="Filter marketplace listings by status"
              value={listingFilter}
              onChange={(e) =>
                setListingFilter(e.target.value as "all" | MarketplaceListing["status"])
              }
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[38px]"
            >
              <option value="all">All Listings</option>
              <option value="active">Active</option>
              <option value="sold">Sold</option>
              <option value="flagged">Flagged</option>
              <option value="archived">Archived</option>
            </select>
          )}
        </div>
      </div>

      {/* Reports Tab */}
      {subTab === "reports" && (
        <div className="rounded-2xl border border-[#DCE8DC] bg-white divide-y divide-[#EEF4EE]">
          {filteredReports.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#64748B]">
              No community moderation reports match the selected filter.
            </div>
          ) : (
            filteredReports.map((rep) => (
              <div key={rep.id} className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`px-2 py-0.5 rounded-md font-semibold ${
                        rep.status === "open"
                          ? "bg-[#FEE2E2] text-[#991B1B]"
                          : rep.status === "action_taken"
                          ? "bg-[#FEF3C7] text-[#92400E]"
                          : "bg-[#DCFCE7] text-[#166534]"
                      }`}
                    >
                      {rep.status}
                    </span>
                    <span className="font-semibold text-[#0f172a]">{rep.reason}</span>
                    <span className="text-[#64748B]">
                      · Reported by {rep.reporterName} · {new Date(rep.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-sm font-bold text-[#0f172a]">
                    Post: {rep.postTitle || rep.postId}
                  </p>
                  {rep.details && <p className="text-xs text-[#475569]">{rep.details}</p>}
                  {rep.reviewedByEmail && (
                    <p className="text-[11px] text-[#64748B]">
                      Last reviewed by {rep.reviewedByEmail}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleResolveReport(rep, "reviewed")}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#0f4c29] hover:bg-[#F0FDF4]"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Mark Reviewed</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleResolveReport(rep, "dismissed")}
                    className="px-3 py-1.5 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#475569] hover:bg-[#f8fafc]"
                  >
                    Dismiss
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleResolveReport(rep, "action_taken", "flagged")}
                    className="px-3 py-1.5 rounded-xl bg-[#FEF3C7] text-[#92400E] text-xs font-semibold hover:bg-[#FDE68A]"
                  >
                    Flag Post
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleResolveReport(rep, "action_taken", "removed")}
                    className="px-3 py-1.5 rounded-xl bg-[#DC2626] text-white text-xs font-semibold hover:bg-[#B91C1C]"
                  >
                    Remove Post
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Community Posts Tab */}
      {subTab === "posts" && (
        <div className="rounded-2xl border border-[#DCE8DC] bg-white divide-y divide-[#EEF4EE]">
          {filteredPosts.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#64748B]">
              No community posts match the selected filter.
            </div>
          ) : (
            filteredPosts.map((post) => {
              const status = post.moderationStatus || "active";
              return (
                <div key={post.id} className="p-5 flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`px-2 py-0.5 rounded-md font-semibold ${
                          status === "removed"
                            ? "bg-[#FEE2E2] text-[#991B1B]"
                            : status === "flagged"
                            ? "bg-[#FEF3C7] text-[#92400E]"
                            : "bg-[#DCFCE7] text-[#166534]"
                        }`}
                      >
                        {status}
                      </span>
                      <span className="font-semibold text-[#0f4c29]">
                        {post.cropName || post.cropTag}
                      </span>
                      <span className="text-[#64748B]">
                        by {post.authorName} · {post.district}
                        {typeof post.reportCount === "number" && post.reportCount > 0
                          ? ` · ${post.reportCount} report(s)`
                          : ""}
                      </span>
                    </div>
                    <h3 className="text-sm font-bold text-[#0f172a]">{post.title}</h3>
                    <p className="text-xs text-[#475569] line-clamp-2">{post.body}</p>
                    {post.imageUrls && post.imageUrls.length > 0 && (
                      <div className="flex gap-2 pt-1">
                        {post.imageUrls.slice(0, 4).map((url, idx) => (
                          <img
                            key={idx}
                            src={url}
                            alt={`Community attachment ${idx + 1}`}
                            className="w-12 h-12 rounded-lg object-cover border border-[#DCE8DC]"
                          />
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {status !== "active" && (
                      <button
                        type="button"
                        onClick={() => void handleModeratePost(post.id, "active")}
                        className="px-3 py-1.5 rounded-xl bg-[#EAF5EC] text-[#0f4c29] text-xs font-semibold"
                      >
                        Restore Active
                      </button>
                    )}
                    {status !== "flagged" && (
                      <button
                        type="button"
                        onClick={() => void handleModeratePost(post.id, "flagged")}
                        className="px-3 py-1.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] text-[#92400E] text-xs font-semibold"
                      >
                        Flag
                      </button>
                    )}
                    {status !== "removed" && (
                      <button
                        type="button"
                        onClick={() => void handleModeratePost(post.id, "removed")}
                        className="px-3 py-1.5 rounded-xl border border-[#FECACA] text-[#991B1B] text-xs font-semibold"
                      >
                        Hide / Remove
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDeletePost(post.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#FEF2F2] text-[#991B1B] text-xs font-semibold"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Marketplace Tab */}
      {subTab === "marketplace" && (
        <div className="rounded-2xl border border-[#DCE8DC] bg-white divide-y divide-[#EEF4EE]">
          {filteredListings.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#64748B]">
              No marketplace listings match the selected filter.
            </div>
          ) : (
            filteredListings.map((item) => (
              <div key={item.id} className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className={`px-2 py-0.5 rounded-md font-semibold ${
                        item.status === "active"
                          ? "bg-[#DCFCE7] text-[#166534]"
                          : item.status === "flagged"
                          ? "bg-[#FEE2E2] text-[#991B1B]"
                          : "bg-[#F1F5F9] text-[#334155]"
                      }`}
                    >
                      {item.status}
                    </span>
                    <span className="font-semibold text-[#0f4c29]">{item.category}</span>
                    <span className="text-[#64748B]">
                      · {item.sellerName} ({item.sellerContact}) · {item.location}
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-[#0f172a]">
                    {item.title} —{" "}
                    <span className="font-mono tabular-nums text-[#0f4c29]">
                      Rs. {item.priceInr.toLocaleString()} / {item.unit}
                    </span>
                  </h3>
                  {item.description && (
                    <p className="text-xs text-[#475569]">{item.description}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {item.status !== "active" && (
                    <button
                      type="button"
                      onClick={() => void handleModerateListing(item.id, "active")}
                      className="px-3 py-1.5 rounded-xl bg-[#EAF5EC] text-[#0f4c29] text-xs font-semibold"
                    >
                      Set Active
                    </button>
                  )}
                  {item.status !== "flagged" && (
                    <button
                      type="button"
                      onClick={() => void handleModerateListing(item.id, "flagged")}
                      className="px-3 py-1.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] text-[#92400E] text-xs font-semibold"
                    >
                      Flag
                    </button>
                  )}
                  {item.status !== "archived" && (
                    <button
                      type="button"
                      onClick={() => void handleModerateListing(item.id, "archived")}
                      className="px-3 py-1.5 rounded-xl border border-[#CBD8CB] text-[#475569] text-xs font-semibold"
                    >
                      Archive
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleDeleteListing(item.id)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#FEF2F2] text-[#991B1B] text-xs font-semibold"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

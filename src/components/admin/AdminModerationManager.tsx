import {
  BellRing,
  CheckCircle2,
  Flag,
  Megaphone,
  MessageSquareWarning,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldBan,
  ShieldCheck,
  ShoppingBasket,
  Trash2,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  deleteCommunityPostFromFirebase,
  deleteCommunityReplyFromFirebase,
  deleteMarketplaceListingFromFirebase,
  moderateCommunityPostInFirebase,
  moderateMarketplaceListingInFirebase,
} from "../../services/firestoreService";
import { apiFetch } from "../../services/apiClient";
import { updateCommunityReportStatusInFirebase } from "../../services/modulesFirestoreService";
import {
  adminManageCommunityGroup,
  adminModerateCommunityPost,
  adminPublishCommunityAnnouncement,
  adminReviewCommunityReport,
  adminSuspendCommunityUser,
  fetchAdminCommunityOverview,
} from "../../services/communityService";
import { SmartImage } from "../SmartImage";
import { AdminDeleteConfirmModal } from "./AdminDeleteConfirmModal";
import type {
  AuthUser,
  CommunityPost,
  CommunityReportRecord,
  MarketplaceListing,
} from "../../types/marutham";
import type {
  CommunityAdminOverview,
  CommunityModerationStatus,
  CommunityReportItem,
} from "../../types/community";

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
  const [subTab, setSubTab] = useState<
    "community_live" | "community_groups" | "reports" | "posts" | "marketplace"
  >("community_live");
  const [search, setSearch] = useState("");
  const [reportFilter, setReportFilter] = useState<"all" | CommunityReportRecord["status"]>("open");
  const [postFilter, setPostFilter] = useState<"all" | "active" | "flagged" | "removed">("all");
  const [listingFilter, setListingFilter] = useState<"all" | MarketplaceListing["status"]>("all");
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<
    | { kind: "community_post"; post: CommunityPost }
    | { kind: "community_reply"; post: CommunityPost; reply: CommunityPost["replies"][number] }
    | { kind: "marketplace_listing"; listing: MarketplaceListing }
    | null
  >(null);

  const [communityOverview, setCommunityOverview] = useState<CommunityAdminOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [liveBusyId, setLiveBusyId] = useState<string | null>(null);
  const [announceGroupId, setAnnounceGroupId] = useState<string>("all");
  const [announceTitle, setAnnounceTitle] = useState("");
  const [announceBody, setAnnounceBody] = useState("");
  const [announceBusy, setAnnounceBusy] = useState(false);
  const [suspendReasons, setSuspendReasons] = useState<Record<string, string>>({});

  const loadCommunityOverview = useCallback(async () => {
    setOverviewLoading(true);
    try {
      const data = await fetchAdminCommunityOverview();
      setCommunityOverview(data);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to load live community overview.");
    } finally {
      setOverviewLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    void loadCommunityOverview();
  }, [loadCommunityOverview]);

  const openReportsCount = useMemo(
    () => reports.filter((r) => r.status === "open").length,
    [reports]
  );

  const filteredLivePosts = useMemo(() => {
    const list = communityOverview?.posts || [];
    const q = search.trim().toLowerCase();
    return list.filter((p) => {
      const statusOk = postFilter === "all" || p.moderationStatus === postFilter;
      const qOk =
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.body.toLowerCase().includes(q) ||
        p.authorName.toLowerCase().includes(q) ||
        p.cropName.toLowerCase().includes(q) ||
        p.groupName.toLowerCase().includes(q);
      return statusOk && qOk;
    });
  }, [communityOverview?.posts, postFilter, search]);

  const filteredLiveReports = useMemo(() => {
    const list = communityOverview?.reports || [];
    const q = search.trim().toLowerCase();
    return list.filter((r) => {
      const statusOk = reportFilter === "all" || r.status === reportFilter;
      const qOk =
        !q ||
        r.postTitle.toLowerCase().includes(q) ||
        r.reporterName.toLowerCase().includes(q) ||
        r.reason.toLowerCase().includes(q) ||
        r.details.toLowerCase().includes(q);
      return statusOk && qOk;
    });
  }, [communityOverview?.reports, reportFilter, search]);

  const filteredLiveProfiles = useMemo(() => {
    const list = communityOverview?.profiles || [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (p) =>
        p.displayName.toLowerCase().includes(q) ||
        p.district.toLowerCase().includes(q) ||
        p.state.toLowerCase().includes(q) ||
        p.cropsCultivated.some((c) => c.toLowerCase().includes(q))
    );
  }, [communityOverview?.profiles, search]);

  const filteredLiveGroups = useMemo(() => {
    const list = communityOverview?.groups || [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.description.toLowerCase().includes(q) ||
        g.cropFocus.toLowerCase().includes(q) ||
        g.regionFocus.toLowerCase().includes(q)
    );
  }, [communityOverview?.groups, search]);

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

  const handleConfirmSoftDelete = async (reason: string) => {
    if (!pendingDelete) return;
    setDeletingBusy(true);
    try {
      if (pendingDelete.kind === "community_post") {
        await apiFetch("/api/console/messages/soft-delete", {
          method: "POST",
          body: JSON.stringify({
            sourceModule: "community_post",
            originalId: pendingDelete.post.id,
            titleOrPreview: pendingDelete.post.title,
            authorName: pendingDelete.post.authorName,
            payloadSnapshot: pendingDelete.post,
            deletionReason: reason,
          }),
        });
        await deleteCommunityPostFromFirebase(pendingDelete.post.id);
        onNotice("Community post archived in Safety Centre and removed from feed.");
      } else if (pendingDelete.kind === "community_reply") {
        await apiFetch("/api/console/messages/soft-delete", {
          method: "POST",
          body: JSON.stringify({
            sourceModule: "community_reply",
            originalId: pendingDelete.reply.id,
            parentPostId: pendingDelete.post.id,
            titleOrPreview: pendingDelete.reply.text,
            authorName: pendingDelete.reply.author,
            payloadSnapshot: { ...pendingDelete.reply, postTitle: pendingDelete.post.title },
            deletionReason: reason,
          }),
        });
        await deleteCommunityReplyFromFirebase(pendingDelete.post, pendingDelete.reply.id, actor);
        onNotice("Community reply archived in Safety Centre and removed from post.");
      } else if (pendingDelete.kind === "marketplace_listing") {
        await apiFetch("/api/console/messages/soft-delete", {
          method: "POST",
          body: JSON.stringify({
            sourceModule: "marketplace_listing",
            originalId: pendingDelete.listing.id,
            titleOrPreview: pendingDelete.listing.title,
            authorName: pendingDelete.listing.sellerName,
            payloadSnapshot: pendingDelete.listing,
            deletionReason: reason,
          }),
        });
        await deleteMarketplaceListingFromFirebase(pendingDelete.listing.id);
        onNotice("Marketplace listing archived cleanly and removed.");
      }
      setPendingDelete(null);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to archive & delete item.");
    } finally {
      setDeletingBusy(false);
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

  const handleLiveModeratePost = async (postId: string, status: CommunityModerationStatus) => {
    setLiveBusyId(postId);
    try {
      await adminModerateCommunityPost(postId, status, `Moderated by ${actor.email}`);
      onNotice(`Live community post marked as ${status}.`);
      await loadCommunityOverview();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to moderate live community post.");
    } finally {
      setLiveBusyId(null);
    }
  };

  const handleLiveReviewReport = async (
    report: CommunityReportItem,
    status: CommunityReportItem["status"],
    postAction?: CommunityModerationStatus
  ) => {
    setLiveBusyId(report.id);
    try {
      await adminReviewCommunityReport(report.id, status, postAction);
      onNotice(
        postAction
          ? `Report updated to ${status} and post set to ${postAction}.`
          : `Community report updated to ${status}.`
      );
      await loadCommunityOverview();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to update live community report.");
    } finally {
      setLiveBusyId(null);
    }
  };

  const handleSuspendCommunityAccount = async (uid: string, hours: number) => {
    setLiveBusyId(uid);
    try {
      const reason = suspendReasons[uid]?.trim() || (hours > 0 ? "Policy moderation hold" : "");
      await adminSuspendCommunityUser(uid, hours, reason);
      onNotice(
        hours > 0
          ? `Farmer community posting suspended for ${hours} hours.`
          : "Farmer community account restored."
      );
      await loadCommunityOverview();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to update suspension.");
    } finally {
      setLiveBusyId(null);
    }
  };

  const handleManageGroup = async (
    groupId: string,
    action: "delete" | "toggle_official"
  ) => {
    setLiveBusyId(groupId);
    try {
      await adminManageCommunityGroup(groupId, action);
      onNotice(
        action === "delete" ? "Community group deleted." : "Community official status updated."
      );
      await loadCommunityOverview();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to manage community group.");
    } finally {
      setLiveBusyId(null);
    }
  };

  const handleSendOfficialAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!announceTitle.trim() || !announceBody.trim()) {
      onError("Please enter both an announcement title and message.");
      return;
    }
    setAnnounceBusy(true);
    try {
      const res = await adminPublishCommunityAnnouncement({
        groupId: announceGroupId === "all" ? null : announceGroupId,
        title: announceTitle.trim(),
        body: announceBody.trim(),
      });
      setAnnounceTitle("");
      setAnnounceBody("");
      onNotice(
        `Official community announcement published and delivered to ${res.deliveredCount} farmer(s).`
      );
      await loadCommunityOverview();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to publish official announcement.");
    } finally {
      setAnnounceBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Live Community Network KPI Strip */}
      {communityOverview && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            {
              label: "Live Posts",
              value: communityOverview.stats.totalPosts,
              sub: `${communityOverview.stats.flaggedPosts} flagged · ${communityOverview.stats.removedPosts} removed`,
            },
            {
              label: "Open Reports",
              value: communityOverview.stats.openReports,
              sub: "Real-time queue",
            },
            {
              label: "Farmer Profiles",
              value: communityOverview.stats.totalProfiles,
              sub: `${communityOverview.stats.suspendedProfiles} suspended`,
            },
            {
              label: "Groups",
              value: communityOverview.stats.totalGroups,
              sub: `${communityOverview.stats.officialGroups} official · ${communityOverview.stats.customGroups} custom`,
            },
            {
              label: "Direct/Group Msgs",
              value: communityOverview.stats.totalMessages,
              sub: "Live chat archive",
            },
            {
              label: "Alerts (24h)",
              value: communityOverview.stats.notificationsSent24h,
              sub: `${communityOverview.stats.unreadNotificationsCount} unread`,
            },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-xl border border-[#DCE8DC] bg-white p-3.5 space-y-0.5"
            >
              <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5E7263]">
                {stat.label}
              </p>
              <p className="font-display text-xl font-bold text-[#0F1F14] tabular-nums">
                {stat.value}
              </p>
              <p className="text-[10px] text-[#64748B] truncate">{stat.sub}</p>
            </div>
          ))}
        </div>
      )}

      {/* Sub-navigation */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSubTab("community_live")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold min-h-[38px] ${
              subTab === "community_live"
                ? "bg-[#0f4c29] text-white"
                : "bg-[#f5f9f6] text-[#334155] hover:bg-[#EAF5EC]"
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>
              Live Community ({communityOverview?.stats.openReports ?? 0} open)
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab("community_groups")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold min-h-[38px] ${
              subTab === "community_groups"
                ? "bg-[#0f4c29] text-white"
                : "bg-[#f5f9f6] text-[#334155] hover:bg-[#EAF5EC]"
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Groups &amp; Broadcasts ({communityOverview?.stats.totalGroups ?? 0})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab("reports")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold min-h-[38px] ${
              subTab === "reports"
                ? "bg-[#0f4c29] text-white"
                : "bg-[#f5f9f6] text-[#334155] hover:bg-[#EAF5EC]"
            }`}
          >
            <Flag className="w-3.5 h-3.5" />
            <span>Firestore Reports ({openReportsCount})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab("posts")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold min-h-[38px] ${
              subTab === "posts"
                ? "bg-[#0f4c29] text-white"
                : "bg-[#f5f9f6] text-[#334155] hover:bg-[#EAF5EC]"
            }`}
          >
            <MessageSquareWarning className="w-3.5 h-3.5" />
            <span>Firestore Posts ({posts.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab("marketplace")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold min-h-[38px] ${
              subTab === "marketplace"
                ? "bg-[#0f4c29] text-white"
                : "bg-[#f5f9f6] text-[#334155] hover:bg-[#EAF5EC]"
            }`}
          >
            <ShoppingBasket className="w-3.5 h-3.5" />
            <span>Marketplace ({listings.length})</span>
          </button>

          <button
            type="button"
            onClick={() => void loadCommunityOverview()}
            disabled={overviewLoading}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#14532D] hover:bg-[#F4F9F4] min-h-[38px]"
            title="Refresh live community stats"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${overviewLoading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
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

          {(subTab === "reports" || subTab === "community_live") && (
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

          {(subTab === "posts" || subTab === "community_live") && (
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

      {/* Live Community & Reports Tab */}
      {subTab === "community_live" && (
        <div className="space-y-6">
          {/* Live Reports Queue */}
          <div className="rounded-2xl border border-[#DCE8DC] bg-white overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#EEF4EE] bg-[#F7FBF8] flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-[#0F1F14]">
                Live Community Reports Queue ({filteredLiveReports.length})
              </h3>
            </div>
            <div className="divide-y divide-[#EEF4EE]">
              {filteredLiveReports.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#64748B]">
                  No live community reports match this filter.
                </div>
              ) : (
                filteredLiveReports.map((rep) => (
                  <div
                    key={rep.id}
                    className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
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
                        <span className="font-bold text-[#0F1F14]">{rep.reason}</span>
                        <span className="text-[#64748B]">
                          · by {rep.reporterName} · {new Date(rep.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-[#14532D]">
                        Post: {rep.postTitle || rep.postId}
                      </p>
                      {rep.details && <p className="text-xs text-[#475569]">{rep.details}</p>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={liveBusyId === rep.id}
                        onClick={() => void handleLiveReviewReport(rep, "reviewed")}
                        className="px-3 py-1.5 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#0f4c29] hover:bg-[#F0FDF4]"
                      >
                        Mark Reviewed
                      </button>
                      <button
                        type="button"
                        disabled={liveBusyId === rep.id}
                        onClick={() => void handleLiveReviewReport(rep, "dismissed")}
                        className="px-3 py-1.5 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#475569]"
                      >
                        Dismiss
                      </button>
                      <button
                        type="button"
                        disabled={liveBusyId === rep.id}
                        onClick={() => void handleLiveReviewReport(rep, "action_taken", "flagged")}
                        className="px-3 py-1.5 rounded-xl bg-[#FEF3C7] text-[#92400E] text-xs font-semibold"
                      >
                        Flag Post
                      </button>
                      <button
                        type="button"
                        disabled={liveBusyId === rep.id}
                        onClick={() => void handleLiveReviewReport(rep, "action_taken", "removed")}
                        className="px-3 py-1.5 rounded-xl bg-[#DC2626] text-white text-xs font-semibold"
                      >
                        Remove Post
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Live Community Posts Moderation */}
          <div className="rounded-2xl border border-[#DCE8DC] bg-white overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#EEF4EE] bg-[#F7FBF8] flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-[#0F1F14]">
                Live Farmer Community Posts ({filteredLivePosts.length})
              </h3>
            </div>
            <div className="divide-y divide-[#EEF4EE]">
              {filteredLivePosts.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#64748B]">
                  No live community posts match this filter.
                </div>
              ) : (
                filteredLivePosts.slice(0, 40).map((post) => (
                  <div
                    key={post.id}
                    className="p-4 flex flex-col lg:flex-row lg:items-start justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`px-2 py-0.5 rounded-md font-semibold ${
                            post.moderationStatus === "removed"
                              ? "bg-[#FEE2E2] text-[#991B1B]"
                              : post.moderationStatus === "flagged"
                              ? "bg-[#FEF3C7] text-[#92400E]"
                              : "bg-[#DCFCE7] text-[#166534]"
                          }`}
                        >
                          {post.moderationStatus}
                        </span>
                        <span className="font-semibold text-[#14532D]">{post.category}</span>
                        {post.groupName && (
                          <span className="px-2 py-0.5 rounded bg-[#EAF5EC] text-[#14532D] text-[11px] font-semibold">
                            {post.groupName}
                          </span>
                        )}
                        <span className="text-[#64748B]">
                          by {post.authorName} · {post.likesCount} likes · {post.commentsCount} comments
                        </span>
                      </div>
                      <h4 className="text-sm font-bold text-[#0F1F14]">{post.title}</h4>
                      <p className="text-xs text-[#475569] line-clamp-2">{post.body}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {post.moderationStatus !== "active" && (
                        <button
                          type="button"
                          disabled={liveBusyId === post.id}
                          onClick={() => void handleLiveModeratePost(post.id, "active")}
                          className="px-3 py-1.5 rounded-xl bg-[#EAF5EC] text-[#0f4c29] text-xs font-semibold"
                        >
                          Restore Active
                        </button>
                      )}
                      {post.moderationStatus !== "flagged" && (
                        <button
                          type="button"
                          disabled={liveBusyId === post.id}
                          onClick={() => void handleLiveModeratePost(post.id, "flagged")}
                          className="px-3 py-1.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] text-[#92400E] text-xs font-semibold"
                        >
                          Flag
                        </button>
                      )}
                      {post.moderationStatus !== "removed" && (
                        <button
                          type="button"
                          disabled={liveBusyId === post.id}
                          onClick={() => void handleLiveModeratePost(post.id, "removed")}
                          className="px-3 py-1.5 rounded-xl bg-[#FEF2F2] text-[#991B1B] text-xs font-semibold"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Account Moderation & Notification Delivery Log */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-2xl border border-[#DCE8DC] bg-white overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#EEF4EE] bg-[#F7FBF8] flex items-center gap-2">
                <ShieldBan className="w-4 h-4 text-[#991B1B]" />
                <h3 className="font-display text-sm font-bold text-[#0F1F14]">
                  Community Account Moderation ({filteredLiveProfiles.length})
                </h3>
              </div>
              <div className="divide-y divide-[#EEF4EE] max-h-[380px] overflow-y-auto">
                {filteredLiveProfiles.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#64748B]">
                    No active farmer community profiles yet.
                  </div>
                ) : (
                  filteredLiveProfiles.map((prof) => {
                    const isSuspended = Boolean(
                      prof.suspendedUntil && new Date(prof.suspendedUntil).getTime() > Date.now()
                    );
                    return (
                      <div key={prof.userId} className="p-4 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="text-xs font-bold text-[#0F1F14]">
                              {prof.displayName}
                              {prof.isAgriculturalExpert && (
                                <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[#DCFCE7] text-[#14532D] text-[10px]">
                                  Expert
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] text-[#64748B]">
                              {[prof.district, prof.state].filter(Boolean).join(", ") || "India"} ·{" "}
                              {prof.postsCount} posts · {prof.followersCount} followers
                            </p>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                              isSuspended
                                ? "bg-[#FEE2E2] text-[#991B1B]"
                                : "bg-[#DCFCE7] text-[#166534]"
                            }`}
                          >
                            {isSuspended ? "Suspended" : "Active"}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            placeholder="Moderation note / reason..."
                            value={suspendReasons[prof.userId] || ""}
                            onChange={(e) =>
                              setSuspendReasons((prev) => ({
                                ...prev,
                                [prof.userId]: e.target.value,
                              }))
                            }
                            className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg border border-[#CBD8CB] text-xs"
                          />
                          {isSuspended ? (
                            <button
                              type="button"
                              disabled={liveBusyId === prof.userId}
                              onClick={() => void handleSuspendCommunityAccount(prof.userId, 0)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#DCFCE7] text-[#14532D] text-xs font-semibold"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                              <span>Restore</span>
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={liveBusyId === prof.userId}
                                onClick={() => void handleSuspendCommunityAccount(prof.userId, 24)}
                                className="px-2.5 py-1.5 rounded-lg bg-[#FEF3C7] text-[#92400E] text-xs font-semibold"
                              >
                                Suspend 24h
                              </button>
                              <button
                                type="button"
                                disabled={liveBusyId === prof.userId}
                                onClick={() => void handleSuspendCommunityAccount(prof.userId, 168)}
                                className="px-2.5 py-1.5 rounded-lg bg-[#FEE2E2] text-[#991B1B] text-xs font-semibold"
                              >
                                Suspend 7d
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-[#DCE8DC] bg-white overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#EEF4EE] bg-[#F7FBF8] flex items-center gap-2">
                <BellRing className="w-4 h-4 text-[#14532D]" />
                <h3 className="font-display text-sm font-bold text-[#0F1F14]">
                  Recent Notification Delivery Log
                </h3>
              </div>
              <div className="divide-y divide-[#EEF4EE] max-h-[380px] overflow-y-auto">
                {(communityOverview?.recentNotifications || []).length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#64748B]">
                    No community notifications dispatched yet.
                  </div>
                ) : (
                  (communityOverview?.recentNotifications || []).slice(0, 20).map((n) => (
                    <div key={n.id} className="p-3.5 space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#0F1F14]">{n.title}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            n.isRead
                              ? "bg-[#F1F5F9] text-[#475569]"
                              : "bg-[#DCFCE7] text-[#14532D]"
                          }`}
                        >
                          {n.isRead ? "Read" : "Unread"}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#475569] line-clamp-1">{n.message}</p>
                      <p className="text-[10px] text-[#64748B]">
                        {n.eventType} · {new Date(n.createdAt).toLocaleString()}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Groups & Official Announcements Tab */}
      {subTab === "community_groups" && (
        <div className="space-y-6">
          <form
            onSubmit={handleSendOfficialAnnouncement}
            className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-[#14532D]" />
              <h3 className="font-display text-base font-bold text-[#0F1F14]">
                Publish Official Community Announcement
              </h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <select
                value={announceGroupId}
                onChange={(e) => setAnnounceGroupId(e.target.value)}
                className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs bg-white"
              >
                <option value="all">All Community Farmers (Global Notice)</option>
                {(communityOverview?.groups || []).map((g) => (
                  <option key={g.id} value={g.id}>
                    Group: {g.name} ({g.memberCount} members)
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={announceTitle}
                onChange={(e) => setAnnounceTitle(e.target.value)}
                placeholder="Announcement headline..."
                className="md:col-span-2 px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs"
              />
            </div>
            <textarea
              rows={3}
              value={announceBody}
              onChange={(e) => setAnnounceBody(e.target.value)}
              placeholder="Write verified advisory, pest alert, or official farmer group notice..."
              className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={announceBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] text-white text-xs font-semibold disabled:opacity-60"
              >
                <Megaphone className="w-3.5 h-3.5" />
                <span>{announceBusy ? "Publishing..." : "Publish & Notify Farmers"}</span>
              </button>
            </div>
          </form>

          <div className="rounded-2xl border border-[#DCE8DC] bg-white overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#EEF4EE] bg-[#F7FBF8]">
              <h3 className="font-display text-sm font-bold text-[#0F1F14]">
                Farming Communities &amp; Groups ({filteredLiveGroups.length})
              </h3>
            </div>
            <div className="divide-y divide-[#EEF4EE]">
              {filteredLiveGroups.map((g) => (
                <div
                  key={g.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[#0F1F14]">{g.name}</span>
                      {g.isOfficial && (
                        <span className="px-2 py-0.5 rounded bg-[#DCFCE7] text-[#14532D] text-[10px] font-bold">
                          Official Community
                        </span>
                      )}
                      {g.isPrivate && (
                        <span className="px-2 py-0.5 rounded bg-[#FEF3C7] text-[#92400E] text-[10px] font-bold">
                          Private
                        </span>
                      )}
                      <span className="text-[11px] text-[#64748B]">
                        {g.memberCount} member(s) · {g.cropFocus} · {g.regionFocus}
                      </span>
                    </div>
                    <p className="text-xs text-[#475569] line-clamp-2">{g.description}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={liveBusyId === g.id}
                      onClick={() => void handleManageGroup(g.id, "toggle_official")}
                      className="px-3 py-1.5 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#14532D] hover:bg-[#F4F9F4]"
                    >
                      {g.isOfficial ? "Unmark Official" : "Mark Official"}
                    </button>
                    {!g.isOfficial && (
                      <button
                        type="button"
                        disabled={liveBusyId === g.id}
                        onClick={() => void handleManageGroup(g.id, "delete")}
                        className="px-3 py-1.5 rounded-xl bg-[#FEF2F2] text-[#991B1B] text-xs font-semibold"
                      >
                        Delete Group
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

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
                      <div className="space-y-1.5">
                        {post.imageUrls && post.imageUrls.length > 0 && (
                          <div className="flex gap-2 pt-1">
                            {post.imageUrls.slice(0, 4).map((url, idx) => (
                              <SmartImage
                                key={idx}
                                src={url}
                                alt={`Community attachment ${idx + 1}`}
                                fallbackTitle={post.cropName || post.cropTag}
                                containerClassName="w-12 h-12 rounded-lg overflow-hidden border border-[#DCE8DC] shrink-0"
                                className="w-12 h-12 rounded-lg object-cover"
                              />
                            ))}
                          </div>
                        )}
                        {Array.isArray(post.replies) && post.replies.length > 0 && (
                          <div className="pt-2 space-y-1.5">
                            <p className="text-[11px] font-semibold text-[#475569]">
                              Replies ({post.replies.length}):
                            </p>
                            {post.replies.map((rep) => (
                              <div
                                key={rep.id}
                                className="flex items-start justify-between gap-2 rounded-lg bg-[#F7FAF7] border border-[#E2ECE2] px-2.5 py-1.5 text-[11px]"
                              >
                                <div className="min-w-0">
                                  <span className="font-semibold text-[#0f4c29]">{rep.author}: </span>
                                  <span className="text-[#334155] break-words">{rep.text}</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setPendingDelete({ kind: "community_reply", post, reply: rep })}
                                  className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FEF2F2] text-[#991B1B] font-semibold hover:bg-[#FEE2E2]"
                                  title="Soft-delete this reply"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Delete Reply</span>
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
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
                      onClick={() => setPendingDelete({ kind: "community_post", post })}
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
                    onClick={() => setPendingDelete({ kind: "marketplace_listing", listing: item })}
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

      <AdminDeleteConfirmModal
        open={Boolean(pendingDelete)}
        title={
          pendingDelete?.kind === "community_reply"
            ? "Delete Community Reply"
            : pendingDelete?.kind === "marketplace_listing"
            ? "Delete Marketplace Listing"
            : "Delete Community Post"
        }
        sourceLabel={
          pendingDelete?.kind === "community_reply"
            ? `Reply by ${pendingDelete.reply.author}`
            : pendingDelete?.kind === "marketplace_listing"
            ? `Listing by ${pendingDelete.listing.sellerName}`
            : pendingDelete
            ? `Post by ${pendingDelete.post.authorName}`
            : ""
        }
        previewText={
          pendingDelete?.kind === "community_reply"
            ? pendingDelete.reply.text
            : pendingDelete?.kind === "marketplace_listing"
            ? pendingDelete.listing.title
            : pendingDelete
            ? `${pendingDelete.post.title} — ${pendingDelete.post.body}`
            : ""
        }
        busy={deletingBusy}
        onCancel={() => setPendingDelete(null)}
        onConfirm={handleConfirmSoftDelete}
      />
    </div>
  );
}

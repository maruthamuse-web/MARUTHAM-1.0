import {
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  MapPin,
  MessageCircle,
  Sprout,
  UserCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { CORE_SUPPORTED_LANGUAGES } from "../../i18n";
import {
  toggleFollowCommunityFarmer,
  updateMyCommunityProfile,
  uploadCommunityMediaFile,
} from "../../services/communityService";
import type { CommunityPublicProfile } from "../../types/community";
import type { AuthUser } from "../../types/marutham";

interface CommunityProfileTabProps {
  user: AuthUser | null;
  profile: CommunityPublicProfile | null;
  allProfiles: CommunityPublicProfile[];
  onProfileUpdated: (profile: CommunityPublicProfile) => void;
  onStartDirectMessage: (targetUid: string) => void;
  onOpenFarmerProfile: (uid: string) => void;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function CommunityProfileTab({
  user,
  profile,
  allProfiles,
  onProfileUpdated,
  onStartDirectMessage,
  onOpenFarmerProfile,
  onNotice,
  onError,
}: CommunityProfileTabProps) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const [form, setForm] = useState({
    displayName: profile?.displayName || user?.fullName || "",
    avatarUrl: profile?.avatarUrl || "",
    state: profile?.state || user?.state || "",
    district: profile?.district || user?.district || "",
    showLocation: profile?.showLocation !== false,
    preferredLanguage: profile?.preferredLanguage || "English",
    farmingExperienceYears: profile?.farmingExperienceYears || 0,
    bio: profile?.bio || "",
    cropsText: (profile?.cropsCultivated || []).join(", "),
    interestsText: (profile?.farmingInterests || []).join(", "),
    showOnlineStatus: profile?.showOnlineStatus !== false,
  });

  useEffect(() => {
    if (profile) {
      setForm({
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl,
        state: profile.state,
        district: profile.district,
        showLocation: profile.showLocation,
        preferredLanguage: profile.preferredLanguage,
        farmingExperienceYears: profile.farmingExperienceYears,
        bio: profile.bio,
        cropsText: profile.cropsCultivated.join(", "),
        interestsText: profile.farmingInterests.join(", "),
        showOnlineStatus: profile.showOnlineStatus,
      });
    }
  }, [profile]);

  if (!user || !profile) {
    return (
      <div className="rounded-2xl border border-[#DCE8DC] bg-white p-8 text-center text-sm text-[#4B5E50]">
        Please sign in to customize your public farmer community profile and follow fellow farmers.
      </div>
    );
  }

  const handleAvatarUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const res = await uploadCommunityMediaFile(file);
      if (res.mediaType !== "image") throw new Error("Please select an image file.");
      setForm((prev) => ({ ...prev, avatarUrl: res.url }));
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to upload avatar.");
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    onError("");
    try {
      const { profile: updated } = await updateMyCommunityProfile({
        displayName: form.displayName,
        avatarUrl: form.avatarUrl,
        state: form.state,
        district: form.district,
        showLocation: form.showLocation,
        preferredLanguage: form.preferredLanguage,
        farmingExperienceYears: Number(form.farmingExperienceYears) || 0,
        bio: form.bio,
        cropsCultivated: form.cropsText
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        farmingInterests: form.interestsText
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        showOnlineStatus: form.showOnlineStatus,
      });
      onProfileUpdated(updated);
      setEditing(false);
      onNotice("Community profile updated!");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to save profile.");
    } finally {
      setSaving(false);
    }
  };

  const otherFarmers = allProfiles.filter((p) => p.userId !== user.id);

  return (
    <div className="space-y-6">
      {/* My Public Profile Card */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="relative w-16 h-16 rounded-full bg-[#EAF5EC] border-2 border-[#BBF7D0] overflow-hidden flex items-center justify-center text-lg font-bold text-[#14532D] shrink-0">
              {profile.avatarUrl ? (
                <img src={profile.avatarUrl} alt={profile.displayName} className="w-full h-full object-cover" />
              ) : (
                profile.displayName.slice(0, 2).toUpperCase()
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-xl font-bold text-[#0F1F14]">{profile.displayName}</h2>
                {profile.isOnline && profile.showOnlineStatus && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#DCFCE7] text-[#166534] text-[10px] font-bold">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A]" />
                    Online
                  </span>
                )}
              </div>
              <p className="text-xs text-[#5E7263] mt-0.5 flex flex-wrap items-center gap-2">
                {profile.showLocation && (profile.district || profile.state) ? (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    {[profile.district, profile.state].filter(Boolean).join(", ")}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1">
                    <EyeOff className="w-3.5 h-3.5" />
                    Location kept private
                  </span>
                )}
                <span>· {profile.preferredLanguage}</span>
                {profile.farmingExperienceYears > 0 && (
                  <span>· {profile.farmingExperienceYears} yrs experience</span>
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            className="self-start px-4 py-2 rounded-xl border border-[#0f4c29] text-[#0f4c29] hover:bg-[#EAF5EC] text-xs font-semibold"
          >
            {editing ? "Cancel Editing" : "Edit Public Profile"}
          </button>
        </div>

        {/* Stats Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#EEF4EE]">
          <div className="rounded-xl bg-[#F7FAF7] p-3">
            <p className="text-[11px] text-[#5E7263]">Posts Shared</p>
            <p className="text-lg font-bold text-[#0F1F14] tabular-nums">{profile.postsCount}</p>
          </div>
          <div className="rounded-xl bg-[#F7FAF7] p-3">
            <p className="text-[11px] text-[#5E7263]">Joined Groups</p>
            <p className="text-lg font-bold text-[#0F1F14] tabular-nums">{profile.joinedGroupsCount}</p>
          </div>
          <div className="rounded-xl bg-[#F7FAF7] p-3">
            <p className="text-[11px] text-[#5E7263]">Followers</p>
            <p className="text-lg font-bold text-[#0F1F14] tabular-nums">{profile.followersCount}</p>
          </div>
          <div className="rounded-xl bg-[#F7FAF7] p-3">
            <p className="text-[11px] text-[#5E7263]">Following</p>
            <p className="text-lg font-bold text-[#0F1F14] tabular-nums">{profile.followingCount}</p>
          </div>
        </div>

        <p className="text-xs text-[#4B5E50] bg-[#FAFDFA] border border-[#E6EFE6] rounded-xl p-3">
          Privacy protection: Your phone number, email address, home address, and PIN code are strictly private and never shared on your public community profile.
        </p>

        {!editing ? (
          <div className="space-y-3">
            {profile.bio && <p className="text-sm text-[#334438]">{profile.bio}</p>}
            {profile.cropsCultivated.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-[#14532D] mr-1">Crops:</span>
                {profile.cropsCultivated.map((crop) => (
                  <span key={crop} className="px-2.5 py-1 rounded-lg bg-[#EAF5EC] text-[#14532D] text-xs font-medium">
                    {crop}
                  </span>
                ))}
              </div>
            )}
            {profile.farmingInterests.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-[#14532D] mr-1">Interests:</span>
                {profile.farmingInterests.map((item) => (
                  <span key={item} className="px-2.5 py-1 rounded-lg bg-[#F1F5F9] text-[#334155] text-xs font-medium">
                    {item}
                  </span>
                ))}
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-4 pt-2 border-t border-[#EEF4EE]">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#CBD8CB] bg-[#F7FAF7] hover:bg-[#EAF5EC] text-xs font-semibold text-[#14532D] cursor-pointer">
                <Camera className="w-4 h-4" />
                <span>{uploadingAvatar ? "Uploading..." : "Upload Profile Photo"}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleAvatarUpload(e)}
                  className="sr-only"
                />
              </label>
              {form.avatarUrl && (
                <button
                  type="button"
                  onClick={() => setForm({ ...form, avatarUrl: "" })}
                  className="text-xs font-semibold text-[#991B1B] underline"
                >
                  Remove Photo
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#334438] mb-1">Display Name</label>
                <input
                  type="text"
                  required
                  value={form.displayName}
                  onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334438] mb-1">Preferred Language</label>
                <select
                  value={form.preferredLanguage}
                  onChange={(e) => setForm({ ...form, preferredLanguage: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white text-sm"
                >
                  {CORE_SUPPORTED_LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334438] mb-1">Farming Experience (Years)</label>
                <input
                  type="number"
                  min={0}
                  max={90}
                  value={form.farmingExperienceYears}
                  onChange={(e) => setForm({ ...form, farmingExperienceYears: Number(e.target.value) || 0 })}
                  className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334438] mb-1">State (Optional)</label>
                <input
                  type="text"
                  value={form.state}
                  onChange={(e) => setForm({ ...form, state: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334438] mb-1">District (Optional)</label>
                <input
                  type="text"
                  value={form.district}
                  onChange={(e) => setForm({ ...form, district: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#334438] mb-1">Crops Cultivated (comma-separated)</label>
                <input
                  type="text"
                  placeholder="Paddy, Turmeric, Groundnut"
                  value={form.cropsText}
                  onChange={(e) => setForm({ ...form, cropsText: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334438] mb-1">Farming Interests (comma-separated)</label>
              <input
                type="text"
                placeholder="Organic compost, Drip irrigation, Seed saving"
                value={form.interestsText}
                onChange={(e) => setForm({ ...form, interestsText: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#334438] mb-1">Bio</label>
              <textarea
                rows={3}
                value={form.bio}
                onChange={(e) => setForm({ ...form, bio: e.target.value })}
                placeholder="Tell fellow farmers about your farming practices and crops..."
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm"
              />
            </div>

            <div className="flex flex-wrap gap-5">
              <label className="flex items-center gap-2 text-xs font-medium text-[#334438] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.showLocation}
                  onChange={(e) => setForm({ ...form, showLocation: e.target.checked })}
                  className="w-4 h-4 accent-[#0f4c29]"
                />
                <span>Show District &amp; State publicly</span>
              </label>

              <label className="flex items-center gap-2 text-xs font-medium text-[#334438] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.showOnlineStatus}
                  onChange={(e) => setForm({ ...form, showOnlineStatus: e.target.checked })}
                  className="w-4 h-4 accent-[#0f4c29]"
                />
                <span>Show live Online status</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] text-white text-sm font-semibold"
            >
              {saving ? "Saving..." : "Save Profile"}
            </button>
          </form>
        )}
      </div>

      {/* Fellow Registered Farmers Directory */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-base font-bold text-[#0F1F14] flex items-center gap-2">
            <Users className="w-4 h-4 text-[#0f4c29]" />
            <span>Registered Farmers Directory ({otherFarmers.length})</span>
          </h3>
        </div>

        {otherFarmers.length === 0 ? (
          <p className="text-xs text-[#5E7263]">
            Other registered farmers appear here once they join the MARUTHAM Community.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {otherFarmers.map((farmer) => {
              const isFollowing = profile.followingUids.includes(farmer.userId);
              return (
                <div
                  key={farmer.userId}
                  className="rounded-xl border border-[#DCE8DC] p-4 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => onOpenFarmerProfile(farmer.userId)}
                      className="w-11 h-11 rounded-full bg-[#EAF5EC] border border-[#BBF7D0] overflow-hidden flex items-center justify-center text-sm font-bold text-[#14532D] shrink-0"
                    >
                      {farmer.avatarUrl ? (
                        <img src={farmer.avatarUrl} alt={farmer.displayName} className="w-full h-full object-cover" />
                      ) : (
                        farmer.displayName.slice(0, 2).toUpperCase()
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenFarmerProfile(farmer.userId)}
                          className="text-sm font-bold text-[#0F1F14] hover:underline truncate"
                        >
                          {farmer.displayName}
                        </button>
                        {farmer.isOnline && farmer.showOnlineStatus && (
                          <span className="w-2 h-2 rounded-full bg-[#16A34A]" title="Online" />
                        )}
                      </div>
                      <p className="text-[11px] text-[#5E7263]">
                        {farmer.showLocation && (farmer.district || farmer.state)
                          ? `${[farmer.district, farmer.state].filter(Boolean).join(", ")} · `
                          : ""}
                        {farmer.preferredLanguage}
                      </p>
                      {farmer.cropsCultivated.length > 0 && (
                        <p className="text-[11px] text-[#166534] mt-1 truncate">
                          <Sprout className="w-3 h-3 inline mr-1" />
                          {farmer.cropsCultivated.join(", ")}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await toggleFollowCommunityFarmer(farmer.userId);
                          onProfileUpdated(res.myProfile);
                        } catch (err) {
                          onError(err instanceof Error ? err.message : "Could not update follow status.");
                        }
                      }}
                      className={`flex-1 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                        isFollowing
                          ? "bg-[#EAF5EC] border-[#0f4c29] text-[#0f4c29]"
                          : "bg-white border-[#CBD8CB] text-[#334438] hover:bg-[#F7FAF7]"
                      }`}
                    >
                      {isFollowing ? <UserCheck className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
                      <span>{isFollowing ? "Following" : "Follow"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onStartDirectMessage(farmer.userId)}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-[#0f4c29] text-white text-xs font-semibold hover:bg-[#14532D]"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>Message</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

interface CommunityProfileModalProps {
  profile: CommunityPublicProfile | null;
  currentUserId?: string;
  isFollowing: boolean;
  onClose: () => void;
  onToggleFollow: (uid: string) => void;
  onStartDirectMessage: (uid: string) => void;
}

export function CommunityProfileModal({
  profile,
  currentUserId,
  isFollowing,
  onClose,
  onToggleFollow,
  onStartDirectMessage,
}: CommunityProfileModalProps) {
  if (!profile) return null;
  const isSelf = currentUserId === profile.userId;

  return (
    <div
      role="dialog"
      aria-label={`${profile.displayName} Farmer Profile`}
      className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-4 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-14 h-14 rounded-full bg-[#EAF5EC] border border-[#BBF7D0] overflow-hidden flex items-center justify-center text-base font-bold text-[#14532D] shrink-0">
              {profile.avatarUrl ? (
                <img src={profile.avatarUrl} alt={profile.displayName} className="w-full h-full object-cover" />
              ) : (
                profile.displayName.slice(0, 2).toUpperCase()
              )}
            </div>
            <div>
              <h3 className="font-display text-lg font-bold text-[#0F1F14] flex items-center gap-1.5">
                <span>{profile.displayName}</span>
                {profile.isAgriculturalExpert && (
                  <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
                )}
              </h3>
              <p className="text-xs text-[#5E7263]">
                {profile.showLocation && (profile.district || profile.state)
                  ? `${[profile.district, profile.state].filter(Boolean).join(", ")} · `
                  : ""}
                {profile.preferredLanguage}
                {profile.showOnlineStatus && (
                  <span className="ml-1.5 inline-flex items-center gap-1">
                    {profile.isOnline ? (
                      <>
                        <Eye className="w-3 h-3 text-[#16A34A]" />
                        <span className="text-[#166534] font-semibold">Online</span>
                      </>
                    ) : (
                      <span>Offline</span>
                    )}
                  </span>
                )}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-[#F3F4F6]">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-[#F7FAF7] p-2.5">
            <p className="text-[11px] text-[#5E7263]">Posts</p>
            <p className="text-sm font-bold text-[#0F1F14] tabular-nums">{profile.postsCount}</p>
          </div>
          <div className="rounded-xl bg-[#F7FAF7] p-2.5">
            <p className="text-[11px] text-[#5E7263]">Followers</p>
            <p className="text-sm font-bold text-[#0F1F14] tabular-nums">{profile.followersCount}</p>
          </div>
          <div className="rounded-xl bg-[#F7FAF7] p-2.5">
            <p className="text-[11px] text-[#5E7263]">Groups</p>
            <p className="text-sm font-bold text-[#0F1F14] tabular-nums">{profile.joinedGroupsCount}</p>
          </div>
        </div>

        {profile.bio && <p className="text-xs text-[#334438] leading-relaxed">{profile.bio}</p>}

        {profile.cropsCultivated.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {profile.cropsCultivated.map((crop) => (
              <span key={crop} className="px-2 py-0.5 rounded-md bg-[#EAF5EC] text-[#14532D] text-[11px] font-semibold">
                {crop}
              </span>
            ))}
          </div>
        )}

        {!isSelf && currentUserId && (
          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={() => onToggleFollow(profile.userId)}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold border ${
                isFollowing
                  ? "bg-[#EAF5EC] border-[#0f4c29] text-[#0f4c29]"
                  : "bg-white border-[#CBD8CB] text-[#14532D]"
              }`}
            >
              {isFollowing ? <UserCheck className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
              <span>{isFollowing ? "Following" : "Follow"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onStartDirectMessage(profile.userId);
              }}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#0f4c29] text-white text-xs font-semibold hover:bg-[#14532D]"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Send Message</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

import { Award, HelpCircle, MapPin, MessageCircle, Search, Users } from "lucide-react";
import { useState, type FormEvent } from "react";
import { CORE_SUPPORTED_LANGUAGES } from "../../i18n";
import { searchCommunityNetwork } from "../../services/communityService";
import type { CommunitySearchResults } from "../../types/community";
import { POST_CATEGORIES } from "./CommunityFeedTab";

interface CommunitySearchTabProps {
  onOpenPost: (postId: string) => void;
  onOpenGroup: (groupId: string) => void;
  onOpenFarmerProfile: (uid: string) => void;
  onStartDirectMessage: (uid: string) => void;
  onError: (msg: string) => void;
}

export function CommunitySearchTab({
  onOpenPost,
  onOpenGroup,
  onOpenFarmerProfile,
  onStartDirectMessage,
  onError,
}: CommunitySearchTabProps) {
  const [query, setQuery] = useState("");
  const [crop, setCrop] = useState("");
  const [location, setLocation] = useState("");
  const [language, setLanguage] = useState("All");
  const [category, setCategory] = useState("All");
  const [sort, setSort] = useState<"recent" | "popular">("recent");
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<CommunitySearchResults | null>(null);

  const runSearch = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    setLoading(true);
    try {
      const data = await searchCommunityNetwork({
        q: query,
        crop,
        location,
        language,
        category,
        sort,
      });
      setResults(data);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Community search failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Unified Search Form */}
      <form onSubmit={runSearch} className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-4">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#5E7263] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search farmers, crop discussions, groups, Q&A, or agricultural experts..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2.5 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] text-white text-sm font-semibold min-h-[44px]"
          >
            {loading ? "Searching..." : "Search Community"}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <input
            type="text"
            value={crop}
            onChange={(e) => setCrop(e.target.value)}
            placeholder="Crop type (e.g., Rice, Cotton)"
            className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs min-h-[40px]"
          />
          <input
            type="text"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Location (State or District)"
            className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs min-h-[40px]"
          />
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white text-xs min-h-[40px]"
          >
            <option value="All">All Languages</option>
            {CORE_SUPPORTED_LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white text-xs min-h-[40px]"
          >
            <option value="All">All Categories</option>
            {POST_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value === "popular" ? "popular" : "recent")}
            className="px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white text-xs min-h-[40px]"
          >
            <option value="recent">Sort: Most Recent</option>
            <option value="popular">Sort: Most Popular</option>
          </select>
        </div>
      </form>

      {!results ? (
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-8 text-center text-sm text-[#4B5E50]">
          Enter a keyword or choose crop, location, or language filters above and click <strong>Search Community</strong>.
        </div>
      ) : (
        <div className="space-y-6">
          {/* Experts */}
          {results.experts.length > 0 && (
            <section className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-3">
              <h3 className="font-display text-base font-bold text-[#14532D] flex items-center gap-2">
                <Award className="w-4 h-4" />
                <span>Agricultural Experts &amp; Advisors ({results.experts.length})</span>
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {results.experts.map((exp) => (
                  <div key={exp.userId} className="rounded-xl border border-[#DCE8DC] p-3 flex items-center justify-between gap-3">
                    <div>
                      <button
                        type="button"
                        onClick={() => onOpenFarmerProfile(exp.userId)}
                        className="text-sm font-bold text-[#0F1F14] hover:underline"
                      >
                        {exp.displayName}
                      </button>
                      <p className="text-[11px] text-[#5E7263]">{exp.preferredLanguage}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onStartDirectMessage(exp.userId)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0f4c29] text-white text-xs font-semibold"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>Ask</span>
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Farmers */}
          <section className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-[#14532D] flex items-center gap-2">
              <Users className="w-4 h-4" />
              <span>Farmers ({results.farmers.length})</span>
            </h3>
            {results.farmers.length === 0 ? (
              <p className="text-xs text-[#5E7263]">No farmer profiles matched your filters.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {results.farmers.map((f) => (
                  <div key={f.userId} className="rounded-xl border border-[#DCE8DC] p-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onOpenFarmerProfile(f.userId)}
                        className="text-sm font-bold text-[#0F1F14] hover:underline truncate"
                      >
                        {f.displayName}
                      </button>
                      <p className="text-[11px] text-[#5E7263] flex items-center gap-1">
                        {f.showLocation && (f.district || f.state) && (
                          <>
                            <MapPin className="w-3 h-3" />
                            <span>{[f.district, f.state].filter(Boolean).join(", ")} · </span>
                          </>
                        )}
                        <span>{f.preferredLanguage}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenFarmerProfile(f.userId)}
                      className="px-3 py-1.5 rounded-lg border border-[#0f4c29] text-[#0f4c29] text-xs font-semibold shrink-0"
                    >
                      View Profile
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Groups */}
          <section className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-[#14532D]">
              Farming Groups ({results.groups.length})
            </h3>
            {results.groups.length === 0 ? (
              <p className="text-xs text-[#5E7263]">No groups matched your search.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {results.groups.map((g) => (
                  <div key={g.id} className="rounded-xl border border-[#DCE8DC] p-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#0F1F14] truncate">{g.name}</p>
                      <p className="text-[11px] text-[#5E7263] truncate">
                        {g.regionFocus} · {g.memberCount} members
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenGroup(g.id)}
                      className="px-3 py-1.5 rounded-lg bg-[#0f4c29] text-white text-xs font-semibold shrink-0"
                    >
                      Open
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Q&A and Posts */}
          <section className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-[#14532D] flex items-center gap-2">
              <HelpCircle className="w-4 h-4" />
              <span>Posts &amp; Q&amp;A Discussions ({results.posts.length})</span>
            </h3>
            {results.posts.length === 0 ? (
              <p className="text-xs text-[#5E7263]">No posts matched your search.</p>
            ) : (
              <div className="space-y-2.5">
                {results.posts.map((p) => (
                  <div key={p.id} className="rounded-xl border border-[#DCE8DC] p-3.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-[#166534]">
                        {p.category} · {p.cropName} · {p.authorName}
                      </p>
                      <h4 className="text-sm font-bold text-[#0F1F14]">{p.title}</h4>
                      <p className="text-xs text-[#4B5E50] line-clamp-2 mt-0.5">{p.body}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenPost(p.id)}
                      className="px-3 py-1.5 rounded-lg border border-[#0f4c29] text-[#0f4c29] text-xs font-semibold shrink-0"
                    >
                      Open
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

import { MapPin, RefreshCw, Search, TrendingUp } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { DatasetIntegrationBanner } from "../../components/DatasetIntegrationBanner";
import { PageHeader } from "../../components/PageHeader";
import { useAuth } from "../../context/AuthContext";
import { REGIONAL_MANDI_RATES } from "../../data/curatedAgriCatalog";
import { subscribeMandiPrices } from "../../services/adminRealtimeService";
import type { MandiPriceEntry } from "../../types/marutham";

export function MandiPricePage() {
  const { user } = useAuth();
  const [liveRates, setLiveRates] = useState<MandiPriceEntry[]>([]);
  const [loadingLive, setLoadingLive] = useState(true);
  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState("All");

  useEffect(() => {
    const unsub = subscribeMandiPrices(
      (rows) => {
        setLiveRates(rows);
        setLoadingLive(false);
      },
      () => {
        setLoadingLive(false);
      }
    );
    return () => unsub();
  }, []);

  const displayRates = useMemo(() => {
    if (liveRates.length > 0) {
      return liveRates;
    }
    return REGIONAL_MANDI_RATES.map((r, idx) => ({
      id: `fallback_${idx}`,
      commodity: r.commodity,
      variety: r.variety,
      market: r.market,
      district: r.district,
      state: r.state,
      minPrice: r.minPrice,
      modalPrice: r.modalPrice,
      maxPrice: r.maxPrice,
      unit: r.unit,
      trend: r.trend,
      updatedByEmail: "",
      createdAt: "",
      updatedAt: "",
    }));
  }, [liveRates]);

  const states = useMemo(
    () => ["All", ...Array.from(new Set(displayRates.map((r) => r.state).filter(Boolean))).sort()],
    [displayRates]
  );

  useEffect(() => {
    if (user?.state && states.includes(user.state)) {
      setStateFilter(user.state);
    }
  }, [user?.state, states]);

  const userCropKeywords = useMemo(
    () => (user?.mainCrops || []).map((c) => c.toLowerCase()),
    [user?.mainCrops]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return displayRates.filter((row) => {
      const stateOk = stateFilter === "All" || row.state === stateFilter;
      const searchOk =
        !q ||
        row.commodity.toLowerCase().includes(q) ||
        row.market.toLowerCase().includes(q) ||
        row.district.toLowerCase().includes(q) ||
        row.variety.toLowerCase().includes(q);
      return stateOk && searchOk;
    });
  }, [displayRates, search, stateFilter]);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
      <PageHeader
        title="Mandi Price Intelligence"
        subtitle="Compare live APMC market rates synced directly from MARUTHAM administrators alongside regional benchmarks before transporting your harvest."
      />

      {user?.state && (
        <div className="rounded-2xl border border-[#DCE8DC] bg-[#F4F9F4] p-4 mb-5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-[#14532D]">
          <div className="flex items-center gap-2 font-medium">
            <MapPin className="w-4 h-4 text-[#16A34A]" />
            <span>
              Showing regional mandis prioritized for <strong>{user.state}</strong>
              {user.district ? ` (${user.district})` : ""}.
            </span>
          </div>
          {stateFilter !== "All" && (
            <button
              type="button"
              onClick={() => setStateFilter("All")}
              className="text-xs font-semibold underline hover:text-[#166534]"
            >
              Show All States
            </button>
          )}
        </div>
      )}

      <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 mb-6 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#5E7263] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search commodity, district, variety, or mandi..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
          />
        </div>
        <select
          aria-label="Filter by state"
          value={stateFilter}
          onChange={(e) => setStateFilter(e.target.value)}
          className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
        >
          {states.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
      </div>

      <div className="rounded-2xl border border-[#DCE8DC] bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EEF4EE] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-[#16A34A]" />
            <h2 className="font-display text-lg font-semibold text-[#0F1F14]">
              Regional Mandi Rates (Rs.)
            </h2>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs text-[#166534] font-medium">
            {loadingLive ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Syncing live rates...</span>
              </>
            ) : liveRates.length > 0 ? (
              <span>Live Firebase Sync ({liveRates.length} markets)</span>
            ) : (
              <span className="text-[#5E7263]">Benchmark reference rates</span>
            )}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F7FAF7] text-[#14532D] text-xs">
              <tr>
                <th className="px-5 py-3 font-semibold">Commodity</th>
                <th className="px-5 py-3 font-semibold">Market & District</th>
                <th className="px-5 py-3 font-semibold text-right">Min Rate</th>
                <th className="px-5 py-3 font-semibold text-right">Modal Rate</th>
                <th className="px-5 py-3 font-semibold text-right">Max Rate</th>
                <th className="px-5 py-3 font-semibold text-right">Trend</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF4EE]">
              {filtered.map((row) => {
                const isUserCrop = userCropKeywords.some(
                  (kw) =>
                    row.commodity.toLowerCase().includes(kw) ||
                    kw.includes(row.commodity.toLowerCase().split(" ")[0])
                );
                return (
                  <tr
                    key={row.id}
                    className={isUserCrop ? "bg-[#F4F9F4]/80 hover:bg-[#EAF5EC]/70" : "hover:bg-[#FAFDFA]"}
                  >
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2">
                        <p className="font-semibold text-[#0F1F14]">{row.commodity}</p>
                        {isUserCrop && (
                          <span className="px-2 py-0.5 rounded-md bg-[#DCFCE7] text-[#166534] text-[10px] font-semibold">
                            Your Crop
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#5E7263]">
                        {row.variety || "Standard"} · per {row.unit}
                      </p>
                    </td>
                    <td className="px-5 py-3.5 text-[#334438]">
                      <p>{row.market}</p>
                      <p className="text-xs text-[#5E7263]">
                        {row.district}, {row.state}
                      </p>
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums text-[#4B5E50]">
                      Rs. {row.minPrice.toLocaleString()}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums font-bold text-[#14532D]">
                      Rs. {row.modalPrice.toLocaleString()}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums text-[#4B5E50]">
                      Rs. {row.maxPrice.toLocaleString()}
                    </td>
                    <td className="px-5 py-3.5 text-right text-xs font-semibold text-[#166534]">
                      {row.trend}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <DatasetIntegrationBanner moduleName="Mandi Price Intelligence" />
    </div>
  );
}

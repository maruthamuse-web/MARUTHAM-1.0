import { Database, Pencil, Plus, Search, Trash2, TrendingUp, X } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import {
  deleteMandiPriceInFirebase,
  saveMandiPriceInFirebase,
  seedInitialMandiPricesInFirebase,
} from "../../services/adminRealtimeService";
import type { AuthUser, MandiPriceEntry } from "../../types/marutham";

interface MandiPricesManagerProps {
  rates: MandiPriceEntry[];
  actor: AuthUser;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

const EMPTY_FORM = {
  commodity: "",
  variety: "",
  state: "Tamil Nadu",
  district: "",
  market: "",
  unit: "Quintal",
  minPrice: "",
  modalPrice: "",
  maxPrice: "",
  trend: "Up",
};

export function MandiPricesManager({
  rates,
  actor,
  onNotice,
  onError,
}: MandiPricesManagerProps) {
  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState("All");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const states = useMemo(
    () => ["All", ...Array.from(new Set(rates.map((r) => r.state).filter(Boolean))).sort()],
    [rates]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rates.filter((r) => {
      const stateOk = stateFilter === "All" || r.state === stateFilter;
      const searchOk =
        !q ||
        r.commodity.toLowerCase().includes(q) ||
        r.market.toLowerCase().includes(q) ||
        r.district.toLowerCase().includes(q) ||
        r.variety.toLowerCase().includes(q);
      return stateOk && searchOk;
    });
  }, [rates, search, stateFilter]);

  const openAddForm = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
  };

  const openEditForm = (row: MandiPriceEntry) => {
    setEditingId(row.id);
    setForm({
      commodity: row.commodity,
      variety: row.variety,
      state: row.state,
      district: row.district,
      market: row.market,
      unit: row.unit,
      minPrice: String(row.minPrice),
      modalPrice: String(row.modalPrice),
      maxPrice: String(row.maxPrice),
      trend: row.trend,
    });
    setShowForm(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.commodity.trim() || !form.market.trim() || !form.district.trim()) {
      onError("Commodity, APMC market name, and district are required.");
      return;
    }
    setSaving(true);
    try {
      await saveMandiPriceInFirebase(
        {
          id: editingId || undefined,
          commodity: form.commodity,
          variety: form.variety,
          state: form.state,
          district: form.district,
          market: form.market,
          unit: form.unit,
          minPrice: Number(form.minPrice) || 0,
          modalPrice: Number(form.modalPrice) || 0,
          maxPrice: Number(form.maxPrice) || 0,
          trend: form.trend,
        },
        actor
      );
      onNotice(
        editingId
          ? `Updated live mandi rate for ${form.commodity} (${form.market}).`
          : `Added ${form.commodity} (${form.market}) to live /mandi_prices stream.`
      );
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to save mandi rate.");
    } finally {
      setSaving(false);
    }
  };

  const handleSeedBenchmarks = async () => {
    setSeeding(true);
    try {
      const count = await seedInitialMandiPricesInFirebase(actor.email);
      if (count > 0) {
        onNotice(`Published ${count} regional APMC market rates into live Firestore /mandi_prices.`);
      } else {
        onNotice("Live Mandi prices collection is already populated.");
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to initialize mandi rates.");
    } finally {
      setSeeding(false);
    }
  };

  const handleDelete = async (row: MandiPriceEntry) => {
    try {
      await deleteMandiPriceInFirebase(row, actor);
      setConfirmDeleteId(null);
      onNotice(`Removed ${row.commodity} (${row.market}) from live mandi prices.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to delete mandi rate.");
    }
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-[#ffffff] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row gap-3 flex-1">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search commodity, APMC market, district..."
              className="w-full pl-10 pr-4 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
          </div>
          <select
            aria-label="Filter mandi rates by state"
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
            className="px-3.5 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
          >
            {states.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {rates.length === 0 && (
            <button
              type="button"
              disabled={seeding}
              onClick={() => void handleSeedBenchmarks()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#0f4c29] hover:bg-[#f5f9f6] min-h-[42px]"
            >
              <Database className="w-3.5 h-3.5" />
              <span>{seeding ? "Publishing..." : "Load Regional Benchmarks"}</span>
            </button>
          )}
          <button
            type="button"
            onClick={openAddForm}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] text-white text-xs font-semibold min-h-[42px] whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Add Mandi Rate</span>
          </button>
        </div>
      </div>

      {/* Add / Edit Form */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-[#0f4c29]/30 bg-[#ffffff] p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-[#EEF4EE] pb-3">
            <h2 className="font-display text-base font-bold text-[#0f4c29]">
              {editingId ? "Edit Live Mandi Market Price" : "Publish New Commodity Rate"}
            </h2>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#f5f9f6]"
              aria-label="Close form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Commodity</label>
              <input
                type="text"
                required
                placeholder="e.g., Paddy (Ponni)"
                value={form.commodity}
                onChange={(e) => setForm({ ...form, commodity: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[40px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Variety / Grade</label>
              <input
                type="text"
                placeholder="e.g., ADT-43"
                value={form.variety}
                onChange={(e) => setForm({ ...form, variety: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[40px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">State</label>
              <input
                type="text"
                required
                placeholder="Tamil Nadu"
                value={form.state}
                onChange={(e) => setForm({ ...form, state: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[40px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">District</label>
              <input
                type="text"
                required
                placeholder="Thanjavur"
                value={form.district}
                onChange={(e) => setForm({ ...form, district: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[40px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">APMC Market</label>
              <input
                type="text"
                required
                placeholder="Thanjavur APMC"
                value={form.market}
                onChange={(e) => setForm({ ...form, market: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[40px]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Min Rate (Rs.)</label>
              <input
                type="number"
                required
                min={0}
                value={form.minPrice}
                onChange={(e) => setForm({ ...form, minPrice: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono tabular-nums min-h-[40px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Modal Rate (Rs.)</label>
              <input
                type="number"
                required
                min={0}
                value={form.modalPrice}
                onChange={(e) => setForm({ ...form, modalPrice: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono tabular-nums min-h-[40px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Max Rate (Rs.)</label>
              <input
                type="number"
                required
                min={0}
                value={form.maxPrice}
                onChange={(e) => setForm({ ...form, maxPrice: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono tabular-nums min-h-[40px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Unit</label>
              <input
                type="text"
                required
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[40px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#334155] mb-1">Trend</label>
              <select
                value={form.trend}
                onChange={(e) => setForm({ ...form, trend: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[40px]"
              >
                <option value="Up">Up</option>
                <option value="Steady">Steady</option>
                <option value="Soft">Soft</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#475569] min-h-[40px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] disabled:opacity-60 text-white text-xs font-semibold min-h-[40px]"
            >
              {saving ? "Syncing..." : editingId ? "Save Changes" : "Publish Live Rate"}
            </button>
          </div>
        </form>
      )}

      {/* Data Table */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-[#ffffff] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#EEF4EE] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-[#0f4c29]" />
            <h2 className="font-display text-base font-bold text-[#0f172a]">
              Live Mandi Market Prices (<span className="font-mono tabular-nums">{filtered.length}</span>)
            </h2>
          </div>
          <span className="text-xs text-[#475569]">
            Firestore path: <span className="font-mono">/mandi_prices</span> · Updates reflect on Farmer portal immediately
          </span>
        </div>

        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-medium text-[#334155]">
              {rates.length === 0
                ? "No live Mandi prices in Firestore yet."
                : "No commodities match your current search or state filter."}
            </p>
            {rates.length === 0 && (
              <button
                type="button"
                disabled={seeding}
                onClick={() => void handleSeedBenchmarks()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0f4c29] text-white text-xs font-semibold"
              >
                <Database className="w-4 h-4" />
                <span>{seeding ? "Loading..." : "Seed Initial APMC Benchmarks"}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#f5f9f6] text-[#0f4c29] text-xs">
                <tr>
                  <th className="px-4 py-3 font-semibold">Commodity & Variety</th>
                  <th className="px-4 py-3 font-semibold">Market & State</th>
                  <th className="px-4 py-3 font-semibold text-right">Min (Rs.)</th>
                  <th className="px-4 py-3 font-semibold text-right">Modal (Rs.)</th>
                  <th className="px-4 py-3 font-semibold text-right">Max (Rs.)</th>
                  <th className="px-4 py-3 font-semibold">Trend</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF4EE]">
                {filtered.map((row) => (
                  <tr key={row.id} className="hover:bg-[#f5f9f6]/70">
                    <td className="px-4 py-2.5">
                      <p className="font-semibold text-[#0f172a]">{row.commodity}</p>
                      <p className="text-xs text-[#64748B]">
                        {row.variety || "Standard"} · per {row.unit}
                      </p>
                    </td>
                    <td className="px-4 py-2.5 text-[#334155]">
                      <p className="font-medium">{row.market}</p>
                      <p className="text-xs text-[#64748B]">
                        {row.district}, {row.state}
                      </p>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#475569]">
                      {row.minPrice.toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold text-[#0f4c29]">
                      {row.modalPrice.toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#475569]">
                      {row.maxPrice.toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 text-xs font-semibold">
                      <span
                        className={
                          row.trend === "Up"
                            ? "text-[#16A34A]"
                            : row.trend === "Soft"
                            ? "text-[#D97706]"
                            : "text-[#475569]"
                        }
                      >
                        {row.trend}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditForm(row)}
                          className="p-1.5 rounded-lg border border-[#DCE8DC] text-[#0f4c29] hover:bg-[#EFF7F0]"
                          title="Edit rate"
                          aria-label={`Edit ${row.commodity}`}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {confirmDeleteId === row.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDelete(row)}
                              className="px-2 py-1 rounded-lg bg-[#DC2626] text-white text-[11px] font-semibold"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded-lg border border-[#CBD8CB] text-[11px] font-medium"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(row.id)}
                            className="p-1.5 rounded-lg border border-[#FECACA] text-[#DC2626] hover:bg-[#FEF2F2]"
                            title="Delete rate"
                            aria-label={`Delete ${row.commodity}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

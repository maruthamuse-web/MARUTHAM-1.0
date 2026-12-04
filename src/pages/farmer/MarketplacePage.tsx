import { CheckCircle2, MapPin, Pencil, Phone, Plus, Search, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { PageHeader } from "../../components/PageHeader";
import { useAuth } from "../../context/AuthContext";
import {
  createMarketplaceListingInFirebase,
  DEFAULT_MARKETPLACE_CATEGORIES,
  deleteMarketplaceListingFromFirebase,
  subscribeMarketplace,
  updateMarketplaceListingInFirebase,
} from "../../services/firestoreService";
import type { MarketplaceListing } from "../../types/marutham";

export function MarketplacePage() {
  const { user } = useAuth();
  const [categories, setCategories] = useState<string[]>(DEFAULT_MARKETPLACE_CATEGORIES);
  const [listings, setListings] = useState<MarketplaceListing[]>([]);
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingListingId, setEditingListingId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    title: "",
    category: "Harvest Produce",
    priceInr: "",
    unit: "Quintal (100 kg)",
    quantityAvailable: "10",
    location: "",
    sellerName: "",
    sellerContact: "",
    description: "",
  });

  useEffect(() => {
    const unsubscribe = subscribeMarketplace(
      ({ categories: cats, listings: rows }) => {
        setCategories(cats);
        setListings(rows);
        if (cats.length > 0 && !cats.includes(form.category)) {
          setForm((f) => ({ ...f, category: cats[0] }));
        }
      },
      (err) => setError(err.message)
    );
    return () => unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (user) {
      setForm((f) => ({
        ...f,
        sellerName: f.sellerName || user.fullName,
        location: f.location || user.district || "",
        sellerContact: f.sellerContact || user.phone || "",
      }));
    }
  }, [user]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return listings.filter((item) => {
      const catOk = selectedCategory === "All" || item.category === selectedCategory;
      const searchOk =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.location.toLowerCase().includes(q) ||
        item.sellerName.toLowerCase().includes(q);
      return catOk && searchOk;
    });
  }, [listings, selectedCategory, search]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !user.emailVerified) {
      setError("Please sign in with a verified farmer account before publishing a marketplace listing.");
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      if (editingListingId) {
        const current = listings.find((l) => l.id === editingListingId);
        await updateMarketplaceListingInFirebase(editingListingId, {
          title: form.title,
          category: form.category,
          priceInr: Number(form.priceInr),
          unit: form.unit,
          quantityAvailable: Number(form.quantityAvailable),
          location: form.location,
          sellerContact: form.sellerContact,
          description: form.description,
          status: current?.status || "active",
        });
        setNotice("Marketplace listing updated in real time.");
      } else {
        await createMarketplaceListingInFirebase({
          ...form,
          priceInr: Number(form.priceInr),
          quantityAvailable: Number(form.quantityAvailable),
        });
        setNotice("Your listing is now live in real time on MARUTHAM Agri Marketplace.");
      }
      setEditingListingId(null);
      setShowForm(false);
      setForm({
        title: "",
        category: categories[0] || "Harvest Produce",
        priceInr: "",
        unit: "Quintal (100 kg)",
        quantityAvailable: "10",
        location: user.district || "",
        sellerName: user.fullName || "",
        sellerContact: user.phone || "",
        description: "",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save listing.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleSold = async (item: MarketplaceListing) => {
    setError(null);
    setNotice(null);
    try {
      const nextStatus = item.status === "sold" ? "active" : "sold";
      await updateMarketplaceListingInFirebase(item.id, {
        title: item.title,
        category: item.category,
        priceInr: item.priceInr,
        unit: item.unit,
        quantityAvailable: item.quantityAvailable,
        location: item.location,
        sellerContact: item.sellerContact,
        description: item.description,
        status: nextStatus,
      });
      setNotice(`Listing marked as ${nextStatus}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update listing status.");
    }
  };

  const handleDeleteListing = async (listingId: string) => {
    setError(null);
    setNotice(null);
    try {
      await deleteMarketplaceListingFromFirebase(listingId);
      setNotice("Listing removed from Agri Marketplace.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete listing.");
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <PageHeader
          title="Agri Marketplace"
          subtitle="Buy certified seeds and organic inputs, or sell harvested farm produce directly to buyers and FPOs."
        />
        <button
          type="button"
          onClick={() => setShowForm((s) => !s)}
          className="self-start sm:self-center inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white font-semibold text-sm min-h-[44px] whitespace-nowrap shrink-0"
        >
          {showForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
          <span>{showForm ? "Close Form" : "Post Produce / Input"}</span>
        </button>
      </div>

      {notice && (
        <div className="mb-6 flex items-center gap-2 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 text-sm text-[#166534]">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="mb-8 rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-[#14532D]">
              {editingListingId ? "Edit Marketplace Listing" : "Create Marketplace Listing"}
            </h2>
            {(!user || !user.emailVerified) && (
              <Link to="/farmer-auth" className="text-xs font-semibold text-[#166534] underline">
                Sign in / verify account to publish
              </Link>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1">Item / Produce Name *</label>
              <input
                type="text"
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="e.g., Samba Masuri Paddy"
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Category *</label>
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
              >
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Price (Rs.) *</label>
              <input
                type="number"
                required
                value={form.priceInr}
                onChange={(e) => setForm({ ...form, priceInr: e.target.value })}
                placeholder="2250"
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Unit *</label>
              <input
                type="text"
                required
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
                placeholder="Quintal / 50 kg bag / Litre"
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Quantity Available *</label>
              <input
                type="number"
                required
                value={form.quantityAvailable}
                onChange={(e) => setForm({ ...form, quantityAvailable: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">District / Village *</label>
              <input
                type="text"
                required
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder="e.g., Pollachi, Coimbatore"
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Seller Name *</label>
              <input
                type="text"
                required
                value={form.sellerName}
                onChange={(e) => setForm({ ...form, sellerName: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Phone Number *</label>
              <input
                type="text"
                required
                value={form.sellerContact}
                onChange={(e) => setForm({ ...form, sellerContact: e.target.value })}
                placeholder="+91 98..."
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Short Description</label>
              <input
                type="text"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Quality, moisture, harvest date..."
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
              />
            </div>
          </div>

          {error && <p className="text-sm text-[#991B1B]">{error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-3 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white font-semibold text-sm min-h-[44px]"
            >
              {submitting ? "Saving..." : editingListingId ? "Update Listing" : "Publish Listing"}
            </button>
            {editingListingId && (
              <button
                type="button"
                onClick={() => {
                  setEditingListingId(null);
                  setShowForm(false);
                }}
                className="px-4 py-3 rounded-xl border border-[#CBD8CB] text-sm font-semibold text-[#334438] min-h-[44px]"
              >
                Cancel Edit
              </button>
            )}
          </div>
        </form>
      )}

      <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 mb-6 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#5E7263] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search seeds, produce, or district..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {["All", ...categories].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold min-h-[40px] whitespace-nowrap ${
                selectedCategory === cat
                  ? "bg-[#14532D] text-white"
                  : "bg-[#F4F9F4] text-[#334438] hover:bg-[#EAF5EC]"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-8 text-sm text-[#4B5E50]">
          No active marketplace listings yet. Farmers with verified accounts can post seeds, inputs, or harvest produce above.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {filtered.map((item) => (
            <article key={item.id} className="rounded-2xl border border-[#DCE8DC] bg-white p-5 flex flex-col justify-between">
              <div>
                <p className="text-xs font-medium text-[#166534]">
                  {item.category} · Qty: {item.quantityAvailable}
                </p>
                <h3 className="font-display text-lg font-bold text-[#0F1F14] mt-1">{item.title}</h3>
                <p className="text-2xl font-display font-bold text-[#14532D] mt-2 tabular-nums">
                  Rs. {item.priceInr.toLocaleString()}
                  <span className="text-xs font-normal text-[#4B5E50]"> / {item.unit}</span>
                </p>
                {item.description && (
                  <p className="text-sm text-[#4B5E50] mt-2 leading-relaxed">{item.description}</p>
                )}
              </div>

              <div className="mt-4 pt-3 border-t border-[#EEF4EE] space-y-1.5 text-xs text-[#334438]">
                <div className="flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#16A34A]" />
                  <span>{item.location}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-[#16A34A]" />
                  <span>
                    {item.sellerName} · {item.sellerContact}
                  </span>
                </div>
                {user && (item.sellerUid === user.id || user.role === "admin" || user.role === "super_admin") && (
                  <div className="pt-2 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingListingId(item.id);
                        setForm({
                          title: item.title,
                          category: item.category,
                          priceInr: String(item.priceInr),
                          unit: item.unit,
                          quantityAvailable: String(item.quantityAvailable),
                          location: item.location,
                          sellerName: item.sellerName,
                          sellerContact: item.sellerContact,
                          description: item.description,
                        });
                        setShowForm(true);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#CBD8CB] text-[11px] font-semibold text-[#14532D]"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleSold(item)}
                      className="px-2.5 py-1.5 rounded-lg border border-[#CBD8CB] text-[11px] font-semibold text-[#334438]"
                    >
                      {item.status === "sold" ? "Mark Active" : "Mark Sold"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteListing(item.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#FECACA] text-[11px] font-semibold text-[#991B1B]"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Delete</span>
                    </button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

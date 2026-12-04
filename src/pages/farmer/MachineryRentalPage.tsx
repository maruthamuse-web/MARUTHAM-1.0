import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  MapPin,
  Phone,
  Plus,
  Search,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { PageHeader } from "../../components/PageHeader";
import { useAuth } from "../../context/AuthContext";
import { getDistrictsForState, INDIAN_STATES } from "../../data/indiaLocations";
import {
  createMachineryBookingInFirebase,
  deleteMachineryListingInFirebase,
  saveMachineryListingInFirebase,
  subscribeMachineryBookings,
  subscribeMachineryListings,
  updateMachineryAvailabilityInFirebase,
  updateMachineryBookingStatusInFirebase,
} from "../../services/modulesFirestoreService";
import type { MachineryBooking, MachineryListing } from "../../types/marutham";

const MACHINERY_CATEGORIES: MachineryListing["category"][] = [
  "Tractor",
  "Harvester",
  "Drone Sprayer",
  "Power Tiller",
  "Seed Drill",
  "Pump Set",
];

export function MachineryRentalPage() {
  const { user } = useAuth();
  const [listings, setListings] = useState<MachineryListing[]>([]);
  const [bookings, setBookings] = useState<MachineryBooking[]>([]);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("All");
  const [stateFilter, setStateFilter] = useState<string>(user?.state || "All");

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    ownerName: user?.fullName || "",
    equipmentName: "",
    category: "Tractor" as MachineryListing["category"],
    state: user?.state || "Karnataka",
    district: user?.district || "",
    ratePerHourInr: "650",
    ratePerDayInr: "3500",
    contactPhone: user?.phone || "",
    description: "",
  });

  const [bookingModal, setBookingModal] = useState<{
    listing: MachineryListing | null;
    bookingDate: string;
    durationDays: string;
    notes: string;
  }>({
    listing: null,
    bookingDate: new Date().toISOString().slice(0, 10),
    durationDays: "1",
    notes: "",
  });

  useEffect(() => {
    const unsubs = [
      subscribeMachineryListings(setListings, (err) => setError(err.message)),
    ];
    if (user?.id && user.emailVerified) {
      unsubs.push(subscribeMachineryBookings(user.id, setBookings));
    }
    return () => unsubs.forEach((u) => u());
  }, [user?.id, user?.emailVerified]);

  useEffect(() => {
    if (user) {
      setForm((f) => ({
        ...f,
        ownerName: f.ownerName || user.fullName,
        state: user.state || f.state,
        district: user.district || f.district,
        contactPhone: f.contactPhone || user.phone || "",
      }));
    }
  }, [user]);

  const districtOptions = useMemo(() => getDistrictsForState(form.state), [form.state]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return listings.filter((item) => {
      const catOk = categoryFilter === "All" || item.category === categoryFilter;
      const stOk = stateFilter === "All" || item.state.toLowerCase() === stateFilter.toLowerCase();
      const searchOk =
        !q ||
        item.equipmentName.toLowerCase().includes(q) ||
        item.district.toLowerCase().includes(q) ||
        item.ownerName.toLowerCase().includes(q);
      return catOk && stOk && searchOk;
    });
  }, [listings, categoryFilter, stateFilter, search]);

  const handleCreateListing = async (e: FormEvent) => {
    e.preventDefault();
    if (!user?.id || !user.emailVerified) {
      setError("Please sign in with a verified farmer account to list equipment for rent.");
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await saveMachineryListingInFirebase({
        ownerUid: user.id,
        ownerName: form.ownerName || user.fullName,
        equipmentName: form.equipmentName,
        category: form.category,
        state: form.state,
        district: form.district || "District",
        ratePerHourInr: Number(form.ratePerHourInr) || 0,
        ratePerDayInr: Number(form.ratePerDayInr) || 0,
        contactPhone: form.contactPhone,
        availabilityStatus: "available",
        description: form.description,
      });
      setNotice("Machinery listing published to regional farmers.");
      setShowCreateForm(false);
      setForm((prev) => ({ ...prev, equipmentName: "", description: "" }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save machinery listing.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmBooking = async (e: FormEvent) => {
    e.preventDefault();
    if (!bookingModal.listing || !user?.id || !user.emailVerified) {
      setError("Please sign in with a verified account to submit a booking request.");
      return;
    }
    const days = Math.max(1, Math.round(Number(bookingModal.durationDays) || 1));
    const estCost = days * bookingModal.listing.ratePerDayInr;
    setError(null);
    setNotice(null);
    try {
      await createMachineryBookingInFirebase({
        farmerUid: user.id,
        farmerName: user.fullName || user.email,
        listingId: bookingModal.listing.id,
        equipmentName: bookingModal.listing.equipmentName,
        bookingDate: bookingModal.bookingDate,
        durationDays: days,
        totalEstimatedInr: estCost,
        district: bookingModal.listing.district,
        notes: bookingModal.notes,
      });
      setNotice(
        `Booking request submitted for ${bookingModal.listing.equipmentName} (Est. Rs. ${estCost.toLocaleString()}). Contact owner directly to finalize operator schedule.`
      );
      setBookingModal({
        listing: null,
        bookingDate: new Date().toISOString().slice(0, 10),
        durationDays: "1",
        notes: "",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit booking request.");
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <PageHeader
          title="Farm Machinery & Custom Hiring Hub"
          subtitle="Discover tractors, harvesters, seed drills, and sprayers offered by local CHCs and farmers, estimate rental cost, and track booking requests."
        />
        <button
          type="button"
          onClick={() => setShowCreateForm((v) => !v)}
          className="self-start sm:self-center inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] text-white text-sm font-semibold min-h-[44px] whitespace-nowrap"
        >
          {showCreateForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
          <span>{showCreateForm ? "Close Form" : "List Machinery for Rent"}</span>
        </button>
      </div>

      {notice && (
        <div className="mb-5 flex items-center gap-2 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 text-sm text-[#166534]">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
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

      {showCreateForm && (
        <form
          onSubmit={handleCreateListing}
          className="mb-6 rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-4"
        >
          <h2 className="font-display text-lg font-bold text-[#14532D]">
            Publish Farm Equipment Listing
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="text"
              required
              placeholder="Equipment Name (e.g., 45HP Rotavator Tractor) *"
              value={form.equipmentName}
              onChange={(e) => setForm({ ...form, equipmentName: e.target.value })}
              className="sm:col-span-2 px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
            />
            <select
              value={form.category}
              onChange={(e) =>
                setForm({ ...form, category: e.target.value as MachineryListing["category"] })
              }
              className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
            >
              {MACHINERY_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              placeholder="Owner / CHC Name *"
              value={form.ownerName}
              onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
            />
            <select
              value={form.state}
              onChange={(e) => {
                const st = e.target.value;
                const dists = getDistrictsForState(st);
                setForm({ ...form, state: st, district: dists[0]?.name || "" });
              }}
              className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
            >
              {INDIAN_STATES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
            <select
              value={form.district}
              onChange={(e) => setForm({ ...form, district: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
            >
              <option value="">Select District</option>
              {districtOptions.map((d) => (
                <option key={d.name} value={d.name}>
                  {d.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              min="0"
              placeholder="Rate / Hour (Rs.)"
              value={form.ratePerHourInr}
              onChange={(e) => setForm({ ...form, ratePerHourInr: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[44px]"
            />
            <input
              type="number"
              required
              min="0"
              placeholder="Rate / Day (Rs.) *"
              value={form.ratePerDayInr}
              onChange={(e) => setForm({ ...form, ratePerDayInr: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[44px]"
            />
            <input
              type="text"
              required
              placeholder="Contact Phone *"
              value={form.contactPhone}
              onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
            />
            <input
              type="text"
              placeholder="Attachments, fuel terms, or service radius"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="sm:col-span-3 px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2.5 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] disabled:opacity-60 text-white text-sm font-semibold min-h-[44px]"
          >
            {submitting ? "Publishing..." : "Publish Rental Listing"}
          </button>
        </form>
      )}

      {/* Booking Request Estimator Modal */}
      {bookingModal.listing && (
        <form
          onSubmit={handleConfirmBooking}
          className="mb-6 rounded-2xl border border-[#0f4c29] bg-[#F4F9F4] p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-bold text-[#0f4c29]">
                Request Equipment Booking: {bookingModal.listing.equipmentName}
              </h2>
              <p className="text-xs text-[#334438]">
                Owner: {bookingModal.listing.ownerName} · {bookingModal.listing.district},{" "}
                {bookingModal.listing.state} · Rs.{" "}
                {bookingModal.listing.ratePerDayInr.toLocaleString()}/day
              </p>
            </div>
            <button
              type="button"
              onClick={() => setBookingModal((b) => ({ ...b, listing: null }))}
              className="text-xs font-semibold text-[#14532D] underline"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#0F1F14] mb-1">
                Required Date
              </label>
              <input
                type="date"
                required
                value={bookingModal.bookingDate}
                onChange={(e) => setBookingModal({ ...bookingModal, bookingDate: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white text-sm font-mono min-h-[42px]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F1F14] mb-1">
                Duration (Days)
              </label>
              <input
                type="number"
                min="1"
                max="365"
                required
                value={bookingModal.durationDays}
                onChange={(e) => setBookingModal({ ...bookingModal, durationDays: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white text-sm font-mono min-h-[42px]"
              />
            </div>
            <div className="rounded-xl border border-[#BBF7D0] bg-white p-3 flex flex-col justify-center">
              <span className="text-[11px] text-[#5E7263]">Estimated Rental Total</span>
              <span className="font-display text-lg font-bold text-[#0f4c29] tabular-nums">
                Rs.{" "}
                {(
                  Math.max(1, Number(bookingModal.durationDays) || 1) *
                  bookingModal.listing.ratePerDayInr
                ).toLocaleString()}
              </span>
            </div>
          </div>
          <input
            type="text"
            placeholder="Village address, crop operation (ploughing/spraying), or timing notes"
            value={bookingModal.notes}
            onChange={(e) => setBookingModal({ ...bookingModal, notes: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] bg-white text-sm"
          />
          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-[#0f4c29] text-white text-sm font-semibold"
          >
            Submit Booking Request
          </button>
        </form>
      )}

      {/* Search & Filter Bar */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 mb-6 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="relative md:col-span-2">
            <Search className="w-4 h-4 text-[#5E7263] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tractor, harvester, drone sprayer, or district..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
            />
          </div>
          <select
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
            className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
          >
            <option value="All">All States / UTs</option>
            {INDIAN_STATES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {["All", ...MACHINERY_CATEGORIES].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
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

      {/* Equipment Directory */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-8 text-sm text-[#4B5E50] mb-8">
          No farm machinery listings match the current filters. Verified farmers and Custom Hiring Centers can list equipment above.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-10">
          {filtered.map((item) => {
            const isOwner = Boolean(user?.id && item.ownerUid === user.id);
            return (
              <article
                key={item.id}
                className="rounded-2xl border border-[#DCE8DC] bg-white p-5 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold">
                    <span className="text-[#166534] inline-flex items-center gap-1">
                      <Wrench className="w-3.5 h-3.5" />
                      {item.category}
                    </span>
                    <span
                      className={
                        item.availabilityStatus === "available"
                          ? "text-[#166534]"
                          : "text-[#92400E]"
                      }
                    >
                      {item.availabilityStatus === "available"
                        ? "Available"
                        : item.availabilityStatus === "booked"
                        ? "Booked"
                        : "Maintenance"}
                    </span>
                  </div>
                  <h3 className="font-display text-lg font-bold text-[#0F1F14] mt-1">
                    {item.equipmentName}
                  </h3>
                  <p className="font-display text-xl font-bold text-[#0f4c29] mt-2 tabular-nums">
                    Rs. {item.ratePerDayInr.toLocaleString()}
                    <span className="text-xs font-normal text-[#4B5E50]"> / day</span>
                    {item.ratePerHourInr > 0 && (
                      <span className="text-xs font-mono text-[#5E7263] ml-2">
                        (Rs. {item.ratePerHourInr}/hr)
                      </span>
                    )}
                  </p>
                  {item.description && (
                    <p className="text-sm text-[#4B5E50] mt-2 leading-relaxed">
                      {item.description}
                    </p>
                  )}
                </div>

                <div className="mt-4 pt-3 border-t border-[#EEF4EE] space-y-2.5 text-xs text-[#334438]">
                  <div className="flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#16A34A]" />
                    <span>
                      {item.district}, {item.state}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-[#16A34A]" />
                    <span>
                      {item.ownerName} · {item.contactPhone || "Verify on booking"}
                    </span>
                  </div>

                  {isOwner ? (
                    <div className="flex items-center gap-2 pt-1">
                      <select
                        value={item.availabilityStatus}
                        onChange={(e) =>
                          void updateMachineryAvailabilityInFirebase(
                            item.id,
                            e.target.value as MachineryListing["availabilityStatus"]
                          )
                        }
                        className="flex-1 px-2.5 py-2 rounded-lg border border-[#CBD8CB] text-xs bg-white"
                      >
                        <option value="available">Available</option>
                        <option value="booked">Booked</option>
                        <option value="maintenance">Maintenance</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => void deleteMachineryListingInFirebase(item.id)}
                        aria-label={`Delete ${item.equipmentName}`}
                        className="p-2 rounded-lg border border-[#FECACA] text-[#991B1B]"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={item.availabilityStatus !== "available"}
                      onClick={() =>
                        setBookingModal((b) => ({
                          ...b,
                          listing: item,
                        }))
                      }
                      className="w-full py-2.5 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] disabled:opacity-50 text-white font-semibold text-xs"
                    >
                      {item.availabilityStatus === "available"
                        ? "Estimate & Request Booking"
                        : "Currently Unavailable"}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* My Machinery Bookings */}
      {user?.emailVerified && (
        <section className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Calendar className="w-5 h-5 text-[#16A34A]" />
            <h2 className="font-display text-lg font-bold text-[#0F1F14]">
              My Equipment Booking Requests ({bookings.length})
            </h2>
          </div>

          {bookings.length === 0 ? (
            <p className="text-sm text-[#4B5E50]">
              No machinery booking requests submitted yet.
            </p>
          ) : (
            <div className="divide-y divide-[#EEF4EE]">
              {bookings.map((bk) => (
                <div
                  key={bk.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                >
                  <div>
                    <p className="font-semibold text-[#0F1F14]">{bk.equipmentName}</p>
                    <p className="text-xs text-[#4B5E50] font-mono tabular-nums">
                      Date: {bk.bookingDate} · {bk.durationDays} day(s) · Est. Rs.{" "}
                      {bk.totalEstimatedInr.toLocaleString()} · Status: {bk.status}
                    </p>
                    {bk.notes && <p className="text-xs text-[#5E7263] mt-0.5">{bk.notes}</p>}
                  </div>
                  {bk.status === "requested" && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => void updateMachineryBookingStatusInFirebase(bk.id, "completed")}
                        className="px-3 py-1.5 rounded-lg bg-[#EAF5EC] text-[#14532D] text-xs font-semibold"
                      >
                        Mark Completed
                      </button>
                      <button
                        type="button"
                        onClick={() => void updateMachineryBookingStatusInFirebase(bk.id, "cancelled")}
                        className="px-3 py-1.5 rounded-lg border border-[#FECACA] text-[#991B1B] text-xs font-semibold"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

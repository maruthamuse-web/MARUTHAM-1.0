import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Filter,
  Globe,
  Heart,
  MapPin,
  Pencil,
  Phone,
  Plus,
  RotateCcw,
  Scale,
  Search,
  Send,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Store,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CartWishlistDrawer } from "../../components/marketplace/CartWishlistDrawer";
import { ProductCard } from "../../components/marketplace/ProductCard";
import { ProductCompareDrawer } from "../../components/marketplace/ProductCompareDrawer";
import { ProductDetailModal } from "../../components/marketplace/ProductDetailModal";
import { LanguageSelector } from "../../components/LanguageSelector";
import { PageHeader } from "../../components/PageHeader";
import { SmartImage } from "../../components/SmartImage";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import { apiFetch } from "../../services/apiClient";
import {
  createMarketplaceListingInFirebase,
  DEFAULT_MARKETPLACE_CATEGORIES,
  deleteMarketplaceListingFromFirebase,
  subscribeMarketplace,
  updateMarketplaceListingInFirebase,
} from "../../services/firestoreService";
import {
  fetchMarketplaceCatalog,
  fetchMarketplaceProductDetail,
  fetchMarketplaceUserState,
  getGuestCartItems,
  getGuestWishlistIds,
  getRecentlyViewedIds,
  recordRecentlyViewedId,
  removeMarketplaceCartItem,
  setGuestCartItems,
  setGuestWishlistIds,
  toggleWishlistProduct,
  upsertMarketplaceCartItem,
  type CatalogProductWithScore,
  type MarketplaceCatalogResponse,
} from "../../services/marketplaceCatalogService";
import type {
  MarketplaceCartItem,
  MarketplaceListing,
} from "../../types/marutham";

type StoreTabMode = "retail_store" | "ondc_network" | "farmer_board";
type ShowcaseRailTab = "best_sellers" | "trending" | "todays_deals" | "recent";

interface OndcSearchItem {
  id: string;
  name: string;
  brand: string;
  categoryName: string;
  sellerName: string;
  verificationStatus: string;
  currentPriceInr: number | null;
  priceStatus: string;
  purchaseUrl: string;
  imageUrl?: string;
  fulfillmentSource: string;
}

interface OndcStatusPayload {
  configured: boolean;
  network: string;
  environment: string;
  bapId: string | null;
  message: string;
}

interface OndcEnquiryItem {
  id: string;
  productId: string;
  productName: string;
  sellerName: string;
  quantity: number;
  deliveryPinCode: string;
  notes?: string;
  status: string;
  createdAt: string;
}

export function MarketplacePage() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const [mode, setMode] = useState<StoreTabMode>("retail_store");

  // ---------------------------------------------------------------------------
  // 1. FLIPKART-STYLE VERIFIED RETAIL CATALOG STATE
  // ---------------------------------------------------------------------------
  const [catalogData, setCatalogData] = useState<MarketplaceCatalogResponse | null>(null);
  const [allKnownProducts, setAllKnownProducts] = useState<CatalogProductWithScore[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  // Filters & search
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategorySlug, setSelectedCategorySlug] = useState("all");
  const [selectedBrand, setSelectedBrand] = useState("all");
  const [selectedSellerId, setSelectedSellerId] = useState("all");
  const [verificationFilter, setVerificationFilter] = useState("all");
  const [availabilityFilter, setAvailabilityFilter] = useState("all");
  const [maxPriceInput, setMaxPriceInput] = useState("");
  const [sortBy, setSortBy] = useState("relevance");
  const [page, setPage] = useState(1);
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  // Showcase rails
  const [activeRail, setActiveRail] = useState<ShowcaseRailTab>("best_sellers");
  const [recentlyViewedIds, setRecentlyViewedIds] = useState<string[]>(() =>
    getRecentlyViewedIds()
  );

  // Interactive modals & drawers
  const [inspectedProduct, setInspectedProduct] = useState<CatalogProductWithScore | null>(null);
  const [compareItems, setCompareItems] = useState<CatalogProductWithScore[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<"cart" | "wishlist">("cart");

  // Wishlist & Cart state (synced to backend when signed in, guest localStorage otherwise)
  const [wishlistIds, setWishlistIds] = useState<string[]>(() => getGuestWishlistIds());
  const [cartItems, setCartItems] = useState<MarketplaceCartItem[]>(() => getGuestCartItems());

  // Farmer Profile for Personalization
  const farmerCrops = useMemo(
    () => user?.mainCrops || [],
    [user?.mainCrops]
  );

  // Debounced search typing
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchQuery(searchInput.trim());
      setPage(1);
    }, 240);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Load main catalog
  const loadCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    setCatalogError(null);
    try {
      const res = await fetchMarketplaceCatalog({
        q: searchQuery,
        category: selectedCategorySlug,
        brand: selectedBrand,
        seller: selectedSellerId,
        verification: verificationFilter,
        availability: availabilityFilter,
        maxPrice: maxPriceInput,
        sort: sortBy,
        page,
        limit: 12,
        state: user?.state || "",
        crops: farmerCrops,
        soilType: user?.soilType || "",
      });
      setCatalogData(res);
      setAllKnownProducts((prev) => {
        const map = new Map(prev.map((p) => [p.id, p]));
        for (const p of [
          ...res.products,
          ...res.recommended,
          ...res.bestSellers,
          ...res.trending,
          ...res.todaysDeals,
        ]) {
          map.set(p.id, p);
        }
        return Array.from(map.values());
      });
    } catch (err) {
      setCatalogError(
        err instanceof Error ? err.message : "Unable to load marketplace products."
      );
    } finally {
      setLoadingCatalog(false);
    }
  }, [
    searchQuery,
    selectedCategorySlug,
    selectedBrand,
    selectedSellerId,
    verificationFilter,
    availabilityFilter,
    maxPriceInput,
    sortBy,
    page,
    user?.state,
    user?.soilType,
    farmerCrops,
  ]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  // Deep-link ?product=<id> opener
  useEffect(() => {
    const deepProductId = searchParams.get("product");
    if (!deepProductId) return;
    fetchMarketplaceProductDetail(deepProductId)
      .then((res) => {
        setInspectedProduct(res.product);
        setRecentlyViewedIds(recordRecentlyViewedId(res.product.id));
      })
      .catch(() => {
        // ignore unknown deep link
      });
  }, [searchParams]);

  // Sync wishlist & cart on auth change
  useEffect(() => {
    if (!user) {
      setWishlistIds(getGuestWishlistIds());
      setCartItems(getGuestCartItems());
      return;
    }
    fetchMarketplaceUserState()
      .then((prefs) => {
        setWishlistIds(prefs.wishlistProductIds || []);
        setCartItems(prefs.cartItems || []);
      })
      .catch(() => {
        // keep current fallback
      });
  }, [user]);

  const handleInspectProduct = (product: CatalogProductWithScore) => {
    setInspectedProduct(product);
    setRecentlyViewedIds(recordRecentlyViewedId(product.id));
  };

  const handleCloseModal = () => {
    setInspectedProduct(null);
    if (searchParams.has("product")) {
      const next = new URLSearchParams(searchParams);
      next.delete("product");
      setSearchParams(next, { replace: true });
    }
  };

  const handleToggleWishlist = async (productId: string) => {
    if (!user) {
      const exists = wishlistIds.includes(productId);
      const next = exists
        ? wishlistIds.filter((id) => id !== productId)
        : [productId, ...wishlistIds];
      setWishlistIds(next);
      setGuestWishlistIds(next);
      return;
    }
    try {
      const res = await toggleWishlistProduct(productId);
      setWishlistIds(res.wishlistProductIds);
    } catch {
      // optimistic fallback on transient error
    }
  };

  const handleAddToCart = async (
    product: CatalogProductWithScore,
    retailer?: string,
    purchaseUrl?: string
  ) => {
    const existing = cartItems.find((c) => c.productId === product.id);
    const nextQty = existing ? existing.quantity + 1 : 1;
    if (!user) {
      const now = new Date().toISOString();
      const next: MarketplaceCartItem[] = existing
        ? cartItems.map((c) =>
            c.productId === product.id ? { ...c, quantity: nextQty } : c
          )
        : [
            {
              productId: product.id,
              quantity: 1,
              selectedRetailer: retailer || product.sellerName,
              purchaseUrl: purchaseUrl || product.purchaseUrl,
              addedAt: now,
            },
            ...cartItems,
          ];
      setCartItems(next);
      setGuestCartItems(next);
      setDrawerTab("cart");
      setDrawerOpen(true);
      return;
    }
    try {
      const res = await upsertMarketplaceCartItem({
        productId: product.id,
        quantity: nextQty,
        selectedRetailer: retailer || product.sellerName,
        purchaseUrl: purchaseUrl || product.purchaseUrl,
      });
      setCartItems(res.cartItems);
      setDrawerTab("cart");
      setDrawerOpen(true);
    } catch {
      // ignore
    }
  };

  const handleUpdateCartQty = async (
    product: CatalogProductWithScore,
    nextQty: number
  ) => {
    if (!user) {
      const next = cartItems.map((c) =>
        c.productId === product.id ? { ...c, quantity: nextQty } : c
      );
      setCartItems(next);
      setGuestCartItems(next);
      return;
    }
    try {
      const res = await upsertMarketplaceCartItem({
        productId: product.id,
        quantity: nextQty,
        selectedRetailer: product.sellerName,
        purchaseUrl: product.purchaseUrl,
      });
      setCartItems(res.cartItems);
    } catch {
      // ignore
    }
  };

  const handleRemoveCartItem = async (productId: string) => {
    if (!user) {
      const next = cartItems.filter((c) => c.productId !== productId);
      setCartItems(next);
      setGuestCartItems(next);
      return;
    }
    try {
      const res = await removeMarketplaceCartItem(productId);
      setCartItems(res.cartItems);
    } catch {
      // ignore
    }
  };

  const handleToggleCompare = (product: CatalogProductWithScore) => {
    setCompareItems((prev) => {
      if (prev.some((p) => p.id === product.id)) {
        return prev.filter((p) => p.id !== product.id);
      }
      if (prev.length >= 4) {
        return [...prev.slice(1), product];
      }
      return [...prev, product];
    });
  };

  const resetAllFilters = () => {
    setSearchInput("");
    setSearchQuery("");
    setSelectedCategorySlug("all");
    setSelectedBrand("all");
    setSelectedSellerId("all");
    setVerificationFilter("all");
    setAvailabilityFilter("all");
    setMaxPriceInput("");
    setSortBy("relevance");
    setPage(1);
  };

  const hasActiveFilters =
    Boolean(searchQuery) ||
    selectedCategorySlug !== "all" ||
    selectedBrand !== "all" ||
    selectedSellerId !== "all" ||
    verificationFilter !== "all" ||
    availabilityFilter !== "all" ||
    Boolean(maxPriceInput);

  const recentlyViewedProducts = useMemo(() => {
    const map = new Map(allKnownProducts.map((p) => [p.id, p]));
    return recentlyViewedIds
      .map((id) => map.get(id))
      .filter((p): p is CatalogProductWithScore => Boolean(p));
  }, [recentlyViewedIds, allKnownProducts]);

  const activeShowcaseProducts = useMemo(() => {
    if (!catalogData) return [];
    if (activeRail === "best_sellers") return catalogData.bestSellers;
    if (activeRail === "trending") return catalogData.trending;
    if (activeRail === "todays_deals") return catalogData.todaysDeals;
    return recentlyViewedProducts;
  }, [catalogData, activeRail, recentlyViewedProducts]);

  const totalCartQty = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.quantity, 0),
    [cartItems]
  );

  // ---------------------------------------------------------------------------
  // 2. PRESERVED P2P FARMER PRODUCE BOARD STATE (FIRESTORE)
  // ---------------------------------------------------------------------------
  const [p2pCategories, setP2pCategories] = useState<string[]>(DEFAULT_MARKETPLACE_CATEGORIES);
  const [listings, setListings] = useState<MarketplaceListing[]>([]);
  const [selectedP2pCategory, setSelectedP2pCategory] = useState("All");
  const [p2pSearch, setP2pSearch] = useState("");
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
        setP2pCategories(cats);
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

  // ---------------------------------------------------------------------------
  // 3. ONDC OPEN NETWORK DISCOVERY & ENQUIRY BRIDGE
  // ---------------------------------------------------------------------------
  const [ondcQuery, setOndcQuery] = useState("");
  const [ondcCategory, setOndcCategory] = useState("");
  const [ondcStatus, setOndcStatus] = useState<OndcStatusPayload | null>(null);
  const [ondcItems, setOndcItems] = useState<OndcSearchItem[]>([]);
  const [ondcLoading, setOndcLoading] = useState(false);
  const [ondcEnquiries, setOndcEnquiries] = useState<OndcEnquiryItem[]>([]);
  const [ondcTarget, setOndcTarget] = useState<OndcSearchItem | null>(null);
  const [ondcPinCode, setOndcPinCode] = useState("");
  const [ondcQty, setOndcQty] = useState("1");
  const [ondcNotes, setOndcNotes] = useState("");
  const [ondcFeedback, setOndcFeedback] = useState<string | null>(null);
  const [ondcSubmitting, setOndcSubmitting] = useState(false);

  const loadOndcCatalog = useCallback(async () => {
    setOndcLoading(true);
    try {
      const params = new URLSearchParams();
      if (ondcQuery.trim()) params.set("q", ondcQuery.trim());
      if (ondcCategory) params.set("category", ondcCategory);
      const res = await fetch(`/api/ondc/search?${params.toString()}`);
      if (res.ok) {
        const data = (await res.json()) as {
          ondcStatus: OndcStatusPayload;
          results: OndcSearchItem[];
        };
        setOndcStatus(data.ondcStatus);
        setOndcItems(data.results || []);
      }
      if (user) {
        const enqRes = await apiFetch<{ enquiries: OndcEnquiryItem[] }>("/api/ondc/enquiries");
        setOndcEnquiries(enqRes.enquiries || []);
      }
    } catch {
      // non-blocking
    } finally {
      setOndcLoading(false);
    }
  }, [ondcQuery, ondcCategory, user]);

  useEffect(() => {
    if (mode === "ondc_network") {
      void loadOndcCatalog();
    }
  }, [mode, loadOndcCatalog]);

  const handleSubmitOndcEnquiry = async (e: FormEvent) => {
    e.preventDefault();
    if (!ondcTarget) return;
    if (!user) {
      setOndcFeedback(
        "Read-Only Public Demo: Live ONDC enquiries require a verified farmer account. You can browse verified products, compare specifications, and test the Cart & Wishlist in your browser."
      );
      return;
    }
    setOndcSubmitting(true);
    setOndcFeedback(null);
    try {
      const res = await apiFetch<{ enquiry: OndcEnquiryItem }>("/api/ondc/enquiries", {
        method: "POST",
        body: JSON.stringify({
          productId: ondcTarget.id,
          productName: ondcTarget.name,
          sellerName: ondcTarget.sellerName,
          quantity: Math.max(1, Number(ondcQty) || 1),
          deliveryPinCode: ondcPinCode.trim(),
          notes: ondcNotes.trim(),
        }),
      });
      setOndcEnquiries((prev) => [res.enquiry, ...prev]);
      setOndcFeedback(
        `Enquiry ${res.enquiry.id} recorded for ${ondcTarget.name}. Use the verified retailer portal link below for direct order checkout until ONDC BAP gateway activation completes.`
      );
      setOndcTarget(null);
      setOndcNotes("");
    } catch (err) {
      setOndcFeedback(err instanceof Error ? err.message : "Could not submit ONDC enquiry.");
    } finally {
      setOndcSubmitting(false);
    }
  };

  const filteredP2p = useMemo(() => {
    const q = p2pSearch.trim().toLowerCase();
    return listings.filter((item) => {
      const catOk = selectedP2pCategory === "All" || item.category === selectedP2pCategory;
      const searchOk =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.location.toLowerCase().includes(q) ||
        item.sellerName.toLowerCase().includes(q);
      return catOk && searchOk;
    });
  }, [listings, selectedP2pCategory, p2pSearch]);

  const handleSubmitP2p = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !user.emailVerified) {
      setError(
        "Read-Only Public Demo: Publishing live farmer board listings requires a verified farmer account. Cart & Wishlist testing works locally in your browser."
      );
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
        setNotice("Your listing is now live in real time on MARUTHAM Farmer Produce Board.");
      }
      setEditingListingId(null);
      setShowForm(false);
      setForm({
        title: "",
        category: p2pCategories[0] || "Harvest Produce",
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
      setNotice("Listing removed from Farmer Produce Board.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete listing.");
    }
  };

  return (
    <div className="bg-[#F7FAF7] min-h-screen pb-12">
      {/* Sticky Flipkart-Inspired Storefront Sub-Header */}
      <div className="bg-white border-b border-[#DCE8DC] sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-col lg:flex-row lg:items-center gap-3">
          {/* Brand + Mode Switcher */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 shrink-0">
              <div className="w-9 h-9 rounded-lg bg-[#14532D] text-white flex items-center justify-center">
                <Store className="w-4 h-4" />
              </div>
              <div>
                <p className="font-display font-bold text-sm text-[#14532D] leading-tight">
                  {t("marketplace.title")}
                </p>
                <p className="text-[11px] text-[#5E7263]">Verified Indian Farm Store</p>
              </div>
            </div>

            <div className="inline-flex rounded-lg border border-[#DCE8DC] bg-[#F7FAF7] p-0.5 shrink-0 overflow-x-auto">
              <button
                type="button"
                onClick={() => setMode("retail_store")}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap ${
                  mode === "retail_store"
                    ? "bg-[#14532D] text-white"
                    : "text-[#334438] hover:text-[#14532D]"
                }`}
              >
                Retail Catalog
              </button>
              <button
                type="button"
                onClick={() => setMode("ondc_network")}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap ${
                  mode === "ondc_network"
                    ? "bg-[#14532D] text-white"
                    : "text-[#334438] hover:text-[#14532D]"
                }`}
              >
                ONDC Network
              </button>
              <button
                type="button"
                onClick={() => setMode("farmer_board")}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap ${
                  mode === "farmer_board"
                    ? "bg-[#14532D] text-white"
                    : "text-[#334438] hover:text-[#14532D]"
                }`}
              >
                Farmer Produce ({listings.length})
              </button>
            </div>
          </div>

          {/* Search + Utility Buttons (shown on Retail Catalog) */}
          {mode === "retail_store" && (
            <div className="flex-1 flex flex-wrap sm:flex-nowrap items-center gap-2.5">
              <div className="relative flex-1 w-full sm:w-auto sm:min-w-[200px]">
                <Search className="w-4 h-4 text-[#5E7263] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder={`${t("common.search")}...`}
                  aria-label={t("common.search")}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#CBD8CB] bg-[#F7FAF7] focus:bg-white focus:border-[#14532D] outline-none text-sm min-h-[42px]"
                />
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <LanguageSelector variant="compact" />
                <button
                  type="button"
                  onClick={() => setCompareOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white hover:bg-[#F0FDF4] text-xs font-semibold text-[#14532D] min-h-[42px] whitespace-nowrap tabular-nums"
                >
                  <Scale className="w-4 h-4" />
                  <span>Compare ({compareItems.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerTab("wishlist");
                    setDrawerOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#CBD8CB] bg-white hover:bg-[#FEF2F2] text-xs font-semibold text-[#334438] min-h-[42px] whitespace-nowrap tabular-nums"
                >
                  <Heart className="w-4 h-4 text-[#DC2626]" />
                  <span className="hidden sm:inline">Wishlist</span>
                  <span>({wishlistIds.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerTab("cart");
                    setDrawerOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-xs font-semibold min-h-[42px] whitespace-nowrap tabular-nums"
                >
                  <ShoppingCart className="w-4 h-4" />
                  <span>Cart ({totalCartQty})</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* =====================================================================
          MODE A: VERIFIED INDIAN AGRI E-COMMERCE STOREFRONT
      ===================================================================== */}
      {mode === "retail_store" ? (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 space-y-8">
          {/* Hero Banner */}
          <section className="rounded-2xl border border-[#DCE8DC] bg-white overflow-hidden grid grid-cols-1 lg:grid-cols-12">
            <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between space-y-5">
              <div className="space-y-3">
                <p className="text-xs font-bold uppercase tracking-wider text-[#16A34A]">
                  {t("marketplace.title")}
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0F1F14] leading-tight">
                  {t("marketplace.subtitle")}
                </h1>
                <p className="text-sm text-[#4B5E50] leading-relaxed max-w-2xl">
                  Compare technical specifications, safety notices, and authorized Indian retailers including BigHaat, IFFCO, KisanKraft, Jain Irrigation, AgroStar, and Swaraj—then buy directly from the verified retailer portal.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategorySlug("seeds-seedlings");
                    setPage(1);
                  }}
                  className="px-4 py-2.5 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-xs font-semibold min-h-[42px] whitespace-nowrap"
                >
                  Shop Hybrid Seeds
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategorySlug("sprayers-pumps");
                    setPage(1);
                  }}
                  className="px-4 py-2.5 rounded-xl border border-[#CBD8CB] hover:bg-[#F7FAF7] text-[#14532D] text-xs font-semibold min-h-[42px] whitespace-nowrap"
                >
                  Explore Battery Sprayers
                </button>
                <button
                  type="button"
                  onClick={() => setVerificationFilter("verified_authorized")}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D] text-xs font-semibold min-h-[42px] whitespace-nowrap"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>Verified Authorized Only</span>
                </button>
              </div>
            </div>
            <div className="lg:col-span-5 min-h-[210px] bg-[#F0FDF4] border-t lg:border-t-0 lg:border-l border-[#DCE8DC]">
              <SmartImage
                src="/assets/images/marketplace_hero_inputs_1796543941851.jpg"
                alt="MARUTHAM Agri Mart seeds, sprayers, fertilizers and farming tools"
                fallbackTitle="MARUTHAM Agri Mart"
                priority
                sizes="(max-width: 1024px) 100vw, 40vw"
                className="w-full h-full object-cover"
              />
            </div>
          </section>

          {/* 14-Category Horizontal Carousel Strip */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-[#0F1F14]">
                Shop by Agricultural Category
              </h2>
              {selectedCategorySlug !== "all" && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategorySlug("all");
                    setPage(1);
                  }}
                  className="text-xs font-semibold text-[#14532D] hover:underline"
                >
                  Show All 14 Categories
                </button>
              )}
            </div>

            <div className="flex items-stretch gap-3 overflow-x-auto pb-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedCategorySlug("all");
                  setPage(1);
                }}
                className={`shrink-0 w-36 rounded-xl border p-3 text-left transition-all flex flex-col justify-between ${
                  selectedCategorySlug === "all"
                    ? "border-[#14532D] bg-[#F0FDF4] ring-1 ring-[#14532D]"
                    : "border-[#DCE8DC] bg-white hover:border-[#86EFAC]"
                }`}
              >
                <div className="w-10 h-10 rounded-lg bg-[#14532D] text-white flex items-center justify-center mb-2">
                  <Store className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs font-bold text-[#0F1F14]">All Categories</p>
                  <p className="text-[11px] text-[#5E7263] tabular-nums">
                    {catalogData?.totalCatalogProducts || 18} products
                  </p>
                </div>
              </button>

              {(catalogData?.categories || []).map((cat) => {
                const active = selectedCategorySlug === cat.slug;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => {
                      setSelectedCategorySlug(cat.slug);
                      setPage(1);
                    }}
                    className={`shrink-0 w-40 rounded-xl border p-3 text-left transition-all flex flex-col justify-between ${
                      active
                        ? "border-[#14532D] bg-[#F0FDF4] ring-1 ring-[#14532D]"
                        : "border-[#DCE8DC] bg-white hover:border-[#86EFAC]"
                    }`}
                  >
                    <div className="w-full h-16 rounded-lg overflow-hidden bg-[#F7FAF7] mb-2 border border-[#EEF4EE]">
                      <SmartImage
                        src={cat.imageUrl}
                        alt={cat.name}
                        fallbackTitle={cat.name}
                        sizes="160px"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <p className="text-xs font-bold text-[#0F1F14] line-clamp-2 leading-snug">
                      {cat.name}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Personalized Farmer Recommendations Rail */}
          {!hasActiveFilters && (catalogData?.recommended.length || 0) > 0 && (
            <section className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#16A34A]" />
                  <div>
                    <h2 className="font-display text-base sm:text-lg font-bold text-[#0F1F14]">
                      {user
                        ? `Recommended for ${user.fullName.split(" ")[0]}'s Farm`
                        : "Recommended Essentials for Indian Farms"}
                    </h2>
                    <p className="text-xs text-[#5E7263]">
                      {user && (user.state || farmerCrops.length > 0)
                        ? `Ranked for ${[user.state, ...farmerCrops].filter(Boolean).join(" · ")}`
                        : "Sign in & set your crops/state in My Farm for crop-specific matching."}
                    </p>
                  </div>
                </div>
                {!user && (
                  <Link
                    to="/sign-in"
                    className="text-xs font-semibold text-[#14532D] hover:underline whitespace-nowrap"
                  >
                    Personalize with Farm Profile
                  </Link>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
                {catalogData?.recommended.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    compact
                    isWishlisted={wishlistIds.includes(product.id)}
                    isCompared={compareItems.some((c) => c.id === product.id)}
                    onToggleWishlist={(id) => void handleToggleWishlist(id)}
                    onToggleCompare={handleToggleCompare}
                    onAddToCart={(p) => void handleAddToCart(p)}
                    onViewDetails={handleInspectProduct}
                  />
                ))}
              </div>
            </section>
          )}

          {/* Discovery Showcase Tabs: Best Sellers / Trending / Today's Deals / Recently Viewed */}
          {!hasActiveFilters && catalogData && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE8DC] pb-2">
                <div className="flex items-center gap-2 overflow-x-auto">
                  {(
                    [
                      { id: "best_sellers", label: `Best Sellers (${catalogData.bestSellers.length})` },
                      { id: "trending", label: `Trending Now (${catalogData.trending.length})` },
                      { id: "todays_deals", label: `Today's Featured (${catalogData.todaysDeals.length})` },
                      { id: "recent", label: `Recently Viewed (${recentlyViewedProducts.length})` },
                    ] as Array<{ id: ShowcaseRailTab; label: string }>
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveRail(tab.id)}
                      className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                        activeRail === tab.id
                          ? "bg-[#14532D] text-white"
                          : "bg-white border border-[#DCE8DC] text-[#334438] hover:bg-[#F0FDF4]"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {activeShowcaseProducts.length === 0 ? (
                <div className="rounded-xl border border-[#DCE8DC] bg-white p-6 text-xs text-[#64748B]">
                  {activeRail === "recent"
                    ? "Open any product's View Details modal and it will appear here in Recently Viewed."
                    : "No products currently tagged in this rail."}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {activeShowcaseProducts.slice(0, 4).map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      isWishlisted={wishlistIds.includes(product.id)}
                      isCompared={compareItems.some((c) => c.id === product.id)}
                      onToggleWishlist={(id) => void handleToggleWishlist(id)}
                      onToggleCompare={handleToggleCompare}
                      onAddToCart={(p) => void handleAddToCart(p)}
                      onViewDetails={handleInspectProduct}
                    />
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Main Catalog Filter Sidebar + Results Grid */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Filters Column */}
            <aside
              className={`lg:col-span-3 rounded-2xl border border-[#DCE8DC] bg-white p-4 space-y-5 ${
                showMobileFilters ? "block" : "hidden lg:block"
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-display font-bold text-sm text-[#0F1F14]">
                  <Filter className="w-4 h-4 text-[#14532D]" />
                  <span>{t("common.filter")}</span>
                </div>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#14532D] hover:underline"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{t("common.reset")}</span>
                  </button>
                )}
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-[#334438] mb-1">Category</label>
                  <select
                    value={selectedCategorySlug}
                    onChange={(e) => {
                      setSelectedCategorySlug(e.target.value);
                      setPage(1);
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB] bg-white min-h-[38px]"
                  >
                    <option value="all">All 14 Categories</option>
                    {(catalogData?.categories || []).map((c) => (
                      <option key={c.id} value={c.slug}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-[#334438] mb-1">Brand</label>
                  <select
                    value={selectedBrand}
                    onChange={(e) => {
                      setSelectedBrand(e.target.value);
                      setPage(1);
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB] bg-white min-h-[38px]"
                  >
                    <option value="all">All Brands</option>
                    {(catalogData?.brands || []).map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-[#334438] mb-1">
                    Retailer / Seller
                  </label>
                  <select
                    value={selectedSellerId}
                    onChange={(e) => {
                      setSelectedSellerId(e.target.value);
                      setPage(1);
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB] bg-white min-h-[38px]"
                  >
                    <option value="all">All Retailers</option>
                    {(catalogData?.sellers || []).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.sellerName}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-[#334438] mb-1">
                    Seller Verification
                  </label>
                  <select
                    value={verificationFilter}
                    onChange={(e) => {
                      setVerificationFilter(e.target.value);
                      setPage(1);
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB] bg-white min-h-[38px]"
                  >
                    <option value="all">All Sellers</option>
                    <option value="verified_authorized">Verified Authorized Only</option>
                    <option value="retailer_listed">Retailer Listed Marketplaces</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-[#334438] mb-1">Availability</label>
                  <select
                    value={availabilityFilter}
                    onChange={(e) => {
                      setAvailabilityFilter(e.target.value);
                      setPage(1);
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB] bg-white min-h-[38px]"
                  >
                    <option value="all">Any Stock Status</option>
                    <option value="in_stock">In Stock</option>
                    <option value="check_retailer">Check Live Stock on Retailer</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-[#334438] mb-1">
                    Max Priced Budget (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={maxPriceInput}
                    onChange={(e) => {
                      setMaxPriceInput(e.target.value);
                      setPage(1);
                    }}
                    placeholder="e.g. 2500"
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB] bg-white font-mono min-h-[38px]"
                  />
                  <p className="text-[11px] text-[#64748B] mt-1">
                    Filters priced products up to your ceiling.
                  </p>
                </div>
              </div>
            </aside>

            {/* Results Grid Column */}
            <div className="lg:col-span-9 space-y-4">
              <div className="rounded-xl border border-[#DCE8DC] bg-white px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setShowMobileFilters((v) => !v)}
                    className="lg:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#CBD8CB] text-xs font-semibold text-[#14532D]"
                  >
                    <Filter className="w-3.5 h-3.5" />
                    <span>{showMobileFilters ? t("common.close") : t("common.filter")}</span>
                  </button>
                  <p className="text-xs sm:text-sm font-semibold text-[#0F1F14] tabular-nums">
                    Showing {catalogData?.products.length || 0} of{" "}
                    {catalogData?.allMatchingCount || 0} agricultural products
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <label htmlFor="mkt-sort" className="text-xs font-semibold text-[#475569]">
                    Sort:
                  </label>
                  <select
                    id="mkt-sort"
                    value={sortBy}
                    onChange={(e) => {
                      setSortBy(e.target.value);
                      setPage(1);
                    }}
                    className="px-3 py-1.5 rounded-lg border border-[#CBD8CB] bg-white text-xs font-semibold text-[#0F1F14] min-h-[36px]"
                  >
                    <option value="relevance">Relevance &amp; Farm Fit</option>
                    <option value="price_asc">Price: Low to High</option>
                    <option value="price_desc">Price: High to Low</option>
                    <option value="popular">Most Popular</option>
                    <option value="rating">MARUTHAM Rating</option>
                  </select>
                </div>
              </div>

              {catalogError && (
                <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-sm text-[#991B1B]">
                  {catalogError}
                </div>
              )}

              {loadingCatalog && !catalogData ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <div
                      key={n}
                      className="rounded-xl border border-[#DCE8DC] bg-white h-80 animate-pulse"
                    />
                  ))}
                </div>
              ) : (catalogData?.products.length || 0) === 0 ? (
                <div className="rounded-2xl border border-[#DCE8DC] bg-white p-10 text-center space-y-3">
                  <p className="font-display text-base font-bold text-[#0F1F14]">
                    {t("common.noData")}
                  </p>
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="px-4 py-2 rounded-lg bg-[#14532D] text-white text-xs font-semibold"
                  >
                    {t("common.reset")}
                  </button>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                    {catalogData?.products.map((product) => (
                      <ProductCard
                        key={product.id}
                        product={product}
                        isWishlisted={wishlistIds.includes(product.id)}
                        isCompared={compareItems.some((c) => c.id === product.id)}
                        onToggleWishlist={(id) => void handleToggleWishlist(id)}
                        onToggleCompare={handleToggleCompare}
                        onAddToCart={(p) => void handleAddToCart(p)}
                        onViewDetails={handleInspectProduct}
                      />
                    ))}
                  </div>

                  {/* Pagination */}
                  {(catalogData?.totalPages || 1) > 1 && (
                    <div className="flex items-center justify-between pt-2">
                      <button
                        type="button"
                        disabled={page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        className="inline-flex items-center gap-1 px-4 py-2 rounded-lg border border-[#CBD8CB] bg-white text-xs font-semibold text-[#14532D] disabled:opacity-45"
                      >
                        <ChevronLeft className="w-4 h-4" />
                        <span>{t("common.back")}</span>
                      </button>
                      <span className="text-xs font-mono font-semibold text-[#475569] tabular-nums">
                        {catalogData?.page || 1} / {catalogData?.totalPages || 1}
                      </span>
                      <button
                        type="button"
                        disabled={page >= (catalogData?.totalPages || 1)}
                        onClick={() => setPage((p) => p + 1)}
                        className="inline-flex items-center gap-1 px-4 py-2 rounded-lg border border-[#CBD8CB] bg-white text-xs font-semibold text-[#14532D] disabled:opacity-45"
                      >
                        <span>{t("common.next")}</span>
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </section>

          {/* Verified Sellers & Indian Retailers Directory */}
          {(catalogData?.sellers.length || 0) > 0 && (
            <section className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-4">
              <div>
                <h2 className="font-display text-base font-bold text-[#0F1F14]">
                  Source Retailers &amp; Seller Verification Transparency
                </h2>
                <p className="text-xs text-[#4B5E50]">
                  Click any retailer to filter their catalog, or inspect official portal websites. Authorized badges appear only where manufacturer/cooperative portals are directly verified.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {catalogData?.sellers.map((seller) => {
                  const verified = seller.verificationStatus === "verified_authorized";
                  return (
                    <div
                      key={seller.id}
                      className="rounded-xl border border-[#E2ECE2] p-3.5 flex flex-col justify-between gap-2 bg-[#F7FAF7]"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display font-bold text-sm text-[#0F1F14]">
                            {seller.sellerName}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                              verified ? "text-[#15803D]" : "text-[#475569]"
                            }`}
                          >
                            {verified && <ShieldCheck className="w-3.5 h-3.5" />}
                            <span>{verified ? "Authorized Portal" : "Marketplace"}</span>
                          </span>
                        </div>
                        <p className="text-[11px] text-[#4B5E50] line-clamp-2">
                          {seller.catalogSummary}
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E2ECE2] text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSellerId(seller.id);
                            setPage(1);
                          }}
                          className="font-semibold text-[#14532D] hover:underline"
                        >
                          Filter Products
                        </button>
                        <a
                          href={seller.officialWebsite}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#475569] hover:text-[#14532D]"
                        >
                          <span>Official Site</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      ) : mode === "ondc_network" ? (
        /* ===================================================================
           MODE B: ONDC AGRI DISCOVERY & ENQUIRY BRIDGE
        =================================================================== */
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
          <PageHeader
            title="ONDC Open Agriculture Network Discovery"
            subtitle="Search verified agri-inputs, compare cooperative and private seller pricing, and submit delivery PIN enquiries."
          />

          <div
            className={`rounded-2xl border p-4 flex items-start gap-3 ${
              ondcStatus?.configured
                ? "border-[#BBF7D0] bg-[#F0FDF4] text-[#14532D]"
                : "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]"
            }`}
          >
            <Globe className="w-5 h-5 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm space-y-1">
              <p className="font-bold">
                {ondcStatus?.configured
                  ? `ONDC Live Participant Active (${ondcStatus.environment.toUpperCase()})`
                  : "ONDC Buyer App (BAP) Participant Keys Not Yet Configured"}
              </p>
              <p>
                {ondcStatus?.message ||
                  "ONDC live network transactions require registered ONDC BAP participant onboarding. Verified Agri Catalog price discovery and enquiry logging are active."}
              </p>
            </div>
          </div>

          {ondcFeedback && (
            <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 text-xs sm:text-sm text-[#14532D]">
              {ondcFeedback}
            </div>
          )}

          {/* ONDC Search Bar */}
          <div className="rounded-2xl border border-[#DCE8DC] bg-white p-4 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#5E7263] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={ondcQuery}
                onChange={(e) => setOndcQuery(e.target.value)}
                placeholder="Search ONDC agri inputs (e.g., Nano Urea, Paddy Seeds, Sprayer, Bio-NPK)..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
              />
            </div>
            <select
              value={ondcCategory}
              onChange={(e) => setOndcCategory(e.target.value)}
              aria-label="Filter ONDC category"
              className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
            >
              <option value="">All Categories</option>
              <option value="seeds">Seeds</option>
              <option value="fertilizers">Fertilizers</option>
              <option value="crop-protection">Crop Protection</option>
              <option value="farm-machinery">Farm Machinery</option>
              <option value="irrigation-systems">Irrigation</option>
            </select>
            <button
              type="button"
              onClick={() => void loadOndcCatalog()}
              className="px-5 py-2.5 rounded-xl bg-[#14532D] text-white text-sm font-semibold min-h-[44px]"
            >
              Search Network
            </button>
          </div>

          {ondcTarget && (
            <form
              onSubmit={handleSubmitOndcEnquiry}
              className="rounded-2xl border border-[#14532D]/30 bg-white p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-[#15803D]">Log Input Delivery Enquiry</p>
                  <h3 className="font-display text-base font-bold text-[#0F1F14]">
                    {ondcTarget.name} · {ondcTarget.sellerName}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setOndcTarget(null)}
                  className="p-1.5 rounded-lg border border-[#CBD8CB] text-[#4B5E50]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Delivery PIN Code *</label>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={ondcPinCode}
                    onChange={(e) => setOndcPinCode(e.target.value)}
                    placeholder="e.g., 571401"
                    className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Quantity *</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={ondcQty}
                    onChange={(e) => setOndcQty(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[42px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Delivery Notes</label>
                  <input
                    type="text"
                    value={ondcNotes}
                    onChange={(e) => setOndcNotes(e.target.value)}
                    placeholder="Optional village / FPO pickup note"
                    className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
                  />
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="submit"
                  disabled={ondcSubmitting}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#14532D] text-white text-xs font-semibold min-h-[42px]"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{ondcSubmitting ? "Submitting..." : "Submit Enquiry"}</span>
                </button>
                <span className="text-[11px] text-[#5E7263]">
                  No fake payment or order confirmation is generated.
                </span>
              </div>
            </form>
          )}

          {ondcLoading ? (
            <div className="rounded-2xl border border-[#DCE8DC] bg-white p-8 text-center text-sm text-[#4B5E50]">
              Querying verified agricultural sellers...
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {ondcItems.map((item) => (
                <article
                  key={item.id}
                  className="rounded-2xl border border-[#DCE8DC] bg-white p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-[#15803D]">
                      {item.categoryName} · {item.fulfillmentSource}
                    </p>
                    <h3 className="font-display text-base font-bold text-[#0F1F14]">
                      {item.name}
                    </h3>
                    <p className="text-xs text-[#4B5E50]">
                      {item.brand} · {item.sellerName}
                    </p>
                    <p className="text-lg font-display font-bold text-[#14532D] font-mono tabular-nums pt-1">
                      {item.currentPriceInr != null
                        ? `Rs. ${item.currentPriceInr.toLocaleString()}`
                        : "Check Portal Price"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 pt-3 border-t border-[#EEF4EE]">
                    <button
                      type="button"
                      onClick={() => {
                        setOndcTarget(item);
                        setOndcFeedback(null);
                      }}
                      className="flex-1 px-3 py-2 rounded-xl bg-[#14532D] text-white text-xs font-semibold min-h-[38px]"
                    >
                      Log Enquiry
                    </button>
                    {/^https?:\/\//i.test(item.purchaseUrl) && (
                      <a
                        href={item.purchaseUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#14532D] min-h-[38px]"
                      >
                        <span>Retailer</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}

          {ondcEnquiries.length > 0 && (
            <section className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-3">
              <h2 className="font-display text-base font-bold text-[#0F1F14]">
                Your Logged ONDC Enquiries ({ondcEnquiries.length})
              </h2>
              <div className="divide-y divide-[#EEF4EE] text-xs">
                {ondcEnquiries.map((enq) => (
                  <div key={enq.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-[#0F1F14]">{enq.productName}</span>
                      <span className="text-[#5E7263]">
                        {" "}
                        · {enq.sellerName} · Qty {enq.quantity} · PIN {enq.deliveryPinCode}
                      </span>
                    </div>
                    <span className="font-mono text-[#15803D]">
                      {enq.status.replace(/_/g, " ")} · {new Date(enq.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      ) : (
        /* ===================================================================
           MODE C: PRESERVED P2P FARMER PRODUCE BOARD (FIRESTORE)
        =================================================================== */
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
            <PageHeader
              title="Farmer Produce & Local Input Board"
              subtitle="Direct peer-to-peer listings by verified MARUTHAM farmers and FPOs alongside the retail catalog."
            />
            <button
              type="button"
              onClick={() => setShowForm((s) => !s)}
              className="self-start sm:self-center inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white font-semibold text-sm min-h-[44px] whitespace-nowrap shrink-0"
            >
              {showForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              <span>{showForm ? t("common.close") : t("common.add")}</span>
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
              onSubmit={handleSubmitP2p}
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
                    {p2pCategories.map((c) => (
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
                  {submitting ? t("common.saving") : editingListingId ? t("common.update") : t("common.submit")}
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
                    {t("common.cancel")}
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
                value={p2pSearch}
                onChange={(e) => setP2pSearch(e.target.value)}
                placeholder="Search farmer produce, seeds, or district..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {["All", ...p2pCategories].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedP2pCategory(cat)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold min-h-[40px] whitespace-nowrap ${
                    selectedP2pCategory === cat
                      ? "bg-[#14532D] text-white"
                      : "bg-[#F4F9F4] text-[#334438] hover:bg-[#EAF5EC]"
                  }`}
                >
                  {cat === "All" ? t("common.all") : cat}
                </button>
              ))}
            </div>
          </div>

          {filteredP2p.length === 0 ? (
            <div className="rounded-2xl border border-[#DCE8DC] bg-white p-8 text-sm text-[#4B5E50]">
              {t("common.noData")}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {filteredP2p.map((item) => (
                <article
                  key={item.id}
                  className="rounded-2xl border border-[#DCE8DC] bg-white p-5 flex flex-col justify-between"
                >
                  <div>
                    <p className="text-xs font-medium text-[#166534]">
                      {item.category} · Qty: {item.quantityAvailable}
                    </p>
                    <h3 className="font-display text-lg font-bold text-[#0F1F14] mt-1">
                      {item.title}
                    </h3>
                    <p className="text-2xl font-display font-bold text-[#14532D] mt-2 tabular-nums">
                      Rs. {item.priceInr.toLocaleString()}
                      <span className="text-xs font-normal text-[#4B5E50]"> / {item.unit}</span>
                    </p>
                    {item.description && (
                      <p className="text-sm text-[#4B5E50] mt-2 leading-relaxed">
                        {item.description}
                      </p>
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
                    {user &&
                      (item.sellerUid === user.id ||
                        user.role === "admin" ||
                        user.role === "super_admin") && (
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
      )}

      {/* Modals & Drawers */}
      <ProductDetailModal
        product={inspectedProduct}
        isWishlisted={inspectedProduct ? wishlistIds.includes(inspectedProduct.id) : false}
        isCompared={inspectedProduct ? compareItems.some((c) => c.id === inspectedProduct.id) : false}
        onClose={handleCloseModal}
        onToggleWishlist={(id) => void handleToggleWishlist(id)}
        onToggleCompare={handleToggleCompare}
        onAddToCart={(p, retailer, url) => void handleAddToCart(p, retailer, url)}
        onSelectRelated={(p) => handleInspectProduct(p)}
      />

      <ProductCompareDrawer
        items={compareItems}
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        onRemoveItem={(id) => setCompareItems((prev) => prev.filter((p) => p.id !== id))}
        onClearAll={() => setCompareItems([])}
        onInspect={(p) => {
          setCompareOpen(false);
          handleInspectProduct(p);
        }}
      />

      <CartWishlistDrawer
        open={drawerOpen}
        activeTab={drawerTab}
        onChangeTab={setDrawerTab}
        onClose={() => setDrawerOpen(false)}
        catalogProducts={allKnownProducts}
        wishlistIds={wishlistIds}
        cartItems={cartItems}
        onToggleWishlist={(id) => void handleToggleWishlist(id)}
        onUpdateCartQty={(p, qty) => void handleUpdateCartQty(p, qty)}
        onRemoveCartItem={(id) => void handleRemoveCartItem(id)}
        onAddToCart={(p) => void handleAddToCart(p)}
        onInspectProduct={(p) => {
          setDrawerOpen(false);
          handleInspectProduct(p);
        }}
      />
    </div>
  );
}

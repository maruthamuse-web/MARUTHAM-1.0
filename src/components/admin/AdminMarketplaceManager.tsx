import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileUp,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Store,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import {
  bulkImportAdminMarketplaceCsv,
  createAdminMarketplaceCategory,
  deleteAdminMarketplaceProduct,
  fetchAdminMarketplaceOverview,
  runAdminMarketplaceLinkCheck,
  saveAdminMarketplaceProduct,
  saveAdminMarketplaceSeller,
  type AdminMarketplaceOverviewResponse,
  type LinkCheckResultItem,
} from "../../services/marketplaceCatalogService";
import type {
  AvailabilityStatus,
  MarketplaceProduct,
  MarketplaceSeller,
  PriceStatus,
  SellerVerificationStatus,
} from "../../types/marutham";
import { useAuth } from "../../context/AuthContext";
import { notifyFarmersOnAdminContentChange } from "../../services/notificationService";
import { formatInrPrice } from "../marketplace/ProductCard";
import { SmartImage } from "../SmartImage";

type SubSection = "products" | "sellers" | "categories" | "csv_import" | "link_health";

const SAMPLE_CSV_TEMPLATE = `name,brand,category_slug,seller_id,purchase_url,current_price_inr,original_price_inr,availability_status,delivery_info,target_crops,target_states,short_description,safety_warning
Syngenta Isabion Amino Acid Bio-Stimulant 500ml,Syngenta,organic-fertilizers,seller-bighaat,https://www.bighaat.com,480,550,in_stock,Verify delivery PIN on BigHaat,Tomato|Chilli|Grapes,All India,Organic amino-acid bio-stimulant supporting flowering and stress recovery.,Follow label dilution rate`;

export function AdminMarketplaceManager() {
  const { user } = useAuth();
  const [subSection, setSubSection] = useState<SubSection>("products");
  const [overview, setOverview] = useState<AdminMarketplaceOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Product Form State
  const [showProductForm, setShowProductForm] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);
  const [productForm, setProductForm] = useState({
    name: "",
    brand: "",
    categorySlug: "seeds-seedlings",
    sellerId: "seller-bighaat",
    purchaseUrl: "",
    imageUrl: "",
    shortDescription: "",
    description: "",
    currentPriceInr: "",
    originalPriceInr: "",
    priceStatus: "verified_price" as PriceStatus,
    availabilityStatus: "in_stock" as AvailabilityStatus,
    deliveryInfo: "Verify delivery PIN on retailer website",
    targetCrops: "All Crops",
    targetStates: "All India",
    safetyWarning: "",
    legalRestrictionNote: "",
    isBestSeller: false,
    isTrending: false,
    isTodayDeal: false,
  });

  // Seller Form State
  const [editingSellerId, setEditingSellerId] = useState<string | null>(null);
  const [savingSeller, setSavingSeller] = useState(false);
  const [sellerForm, setSellerForm] = useState({
    sellerName: "",
    businessName: "",
    officialWebsite: "",
    verificationStatus: "retailer_listed" as SellerVerificationStatus,
    verificationEvidence: "",
    contactEmail: "",
    contactPhone: "",
    catalogSummary: "",
  });

  // Category Form State
  const [catName, setCatName] = useState("");
  const [catDesc, setCatDesc] = useState("");
  const [savingCat, setSavingCat] = useState(false);

  // CSV Import State
  const [csvText, setCsvText] = useState("");
  const [importingCsv, setImportingCsv] = useState(false);
  const [csvReport, setCsvReport] = useState<{
    importedCount: number;
    rejectedRows: Array<{ rowNumber: number; name: string; reason: string }>;
  } | null>(null);

  // Link Check State
  const [checkingLinks, setCheckingLinks] = useState(false);
  const [linkResults, setLinkResults] = useState<LinkCheckResultItem[]>([]);
  const [lastLinkCheckAt, setLastLinkCheckAt] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminMarketplaceOverview();
      setOverview(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load marketplace admin overview.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const startEditProduct = (p: MarketplaceProduct) => {
    setEditingProductId(p.id);
    setProductForm({
      name: p.name,
      brand: p.brand,
      categorySlug: p.categorySlug,
      sellerId: p.sellerId,
      purchaseUrl: p.purchaseUrl,
      imageUrl: p.images[0] || "",
      shortDescription: p.shortDescription,
      description: p.description,
      currentPriceInr: p.currentPriceInr !== null ? String(p.currentPriceInr) : "",
      originalPriceInr: p.originalPriceInr !== null ? String(p.originalPriceInr) : "",
      priceStatus: p.priceStatus,
      availabilityStatus: p.availabilityStatus,
      deliveryInfo: p.deliveryInfo,
      targetCrops: p.targetCrops.join(", "),
      targetStates: p.targetStates.join(", "),
      safetyWarning: p.safetyWarning || "",
      legalRestrictionNote: p.legalRestrictionNote || "",
      isBestSeller: p.isBestSeller,
      isTrending: p.isTrending,
      isTodayDeal: p.isTodayDeal,
    });
    setShowProductForm(true);
    setSubSection("products");
  };

  const resetProductForm = () => {
    setEditingProductId(null);
    setProductForm({
      name: "",
      brand: "",
      categorySlug: overview?.categories[0]?.slug || "seeds-seedlings",
      sellerId: overview?.sellers[0]?.id || "seller-bighaat",
      purchaseUrl: "",
      imageUrl: "",
      shortDescription: "",
      description: "",
      currentPriceInr: "",
      originalPriceInr: "",
      priceStatus: "verified_price",
      availabilityStatus: "in_stock",
      deliveryInfo: "Verify delivery PIN on retailer website",
      targetCrops: "All Crops",
      targetStates: "All India",
      safetyWarning: "",
      legalRestrictionNote: "",
      isBestSeller: false,
      isTrending: false,
      isTodayDeal: false,
    });
  };

  const handleSaveProduct = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProduct(true);
    setError(null);
    setNotice(null);
    try {
      const parsedPrice = productForm.currentPriceInr.trim()
        ? Number(productForm.currentPriceInr)
        : null;
      const parsedOrig = productForm.originalPriceInr.trim()
        ? Number(productForm.originalPriceInr)
        : null;

      await saveAdminMarketplaceProduct(
        {
          name: productForm.name,
          brand: productForm.brand,
          categorySlug: productForm.categorySlug,
          shortDescription: productForm.shortDescription,
          description: productForm.description || productForm.shortDescription,
          images: productForm.imageUrl.trim() ? [productForm.imageUrl.trim()] : [],
          specifications: {},
          sellerId: productForm.sellerId,
          purchaseUrl: productForm.purchaseUrl,
          currentPriceInr: parsedPrice,
          originalPriceInr: parsedOrig,
          priceStatus: parsedPrice ? productForm.priceStatus : "check_retailer",
          availabilityStatus: productForm.availabilityStatus,
          deliveryInfo: productForm.deliveryInfo,
          targetCrops: productForm.targetCrops.split(",").map((s) => s.trim()).filter(Boolean),
          targetStates: productForm.targetStates.split(",").map((s) => s.trim()).filter(Boolean),
          isBestSeller: productForm.isBestSeller,
          isTrending: productForm.isTrending,
          isTodayDeal: productForm.isTodayDeal,
          safetyWarning: productForm.safetyWarning || undefined,
          legalRestrictionNote: productForm.legalRestrictionNote || undefined,
        },
        editingProductId || undefined
      );

      setNotice(
        editingProductId
          ? `Updated "${productForm.name}" in catalog.`
          : `Added "${productForm.name}" to catalog.`
      );
      if (!editingProductId || productForm.isTodayDeal) {
        const parsedStates = productForm.targetStates
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        const targetState =
          parsedStates.length === 1 && !parsedStates[0].toLowerCase().includes("all")
            ? parsedStates[0]
            : "All";
        const parsedCrops = productForm.targetCrops
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        void notifyFarmersOnAdminContentChange(
          {
            category: "marketplace_updates",
            title: productForm.isTodayDeal
              ? `Marketplace Deal: ${productForm.name}`
              : `New Marketplace Product: ${productForm.name}`,
            message: `${productForm.shortDescription.slice(0, 150)}${
              parsedPrice ? ` — ₹${parsedPrice}` : ""
            }`,
            targetState,
            targetCrop: parsedCrops.length === 1 ? parsedCrops[0] : "All",
            actionPath: "/marketplace",
            relatedContentType: "marketplace_product",
          },
          user
        );
      }
      resetProductForm();
      setShowProductForm(false);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save product.");
    } finally {
      setSavingProduct(false);
    }
  };

  const handleDeleteProduct = async (p: MarketplaceProduct) => {
    setError(null);
    setNotice(null);
    try {
      await deleteAdminMarketplaceProduct(p.id);
      setNotice(`Removed "${p.name}" from marketplace catalog.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    }
  };

  const handleSaveSeller = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSeller(true);
    setError(null);
    setNotice(null);
    try {
      await saveAdminMarketplaceSeller(sellerForm, editingSellerId || undefined);
      setNotice(
        editingSellerId
          ? `Updated seller verification for ${sellerForm.sellerName}.`
          : `Added seller "${sellerForm.sellerName}".`
      );
      setEditingSellerId(null);
      setSellerForm({
        sellerName: "",
        businessName: "",
        officialWebsite: "",
        verificationStatus: "retailer_listed",
        verificationEvidence: "",
        contactEmail: "",
        contactPhone: "",
        catalogSummary: "",
      });
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save seller.");
    } finally {
      setSavingSeller(false);
    }
  };

  const handleStartEditSeller = (s: MarketplaceSeller) => {
    setEditingSellerId(s.id);
    setSellerForm({
      sellerName: s.sellerName,
      businessName: s.businessName,
      officialWebsite: s.officialWebsite,
      verificationStatus: s.verificationStatus,
      verificationEvidence: s.verificationEvidence,
      contactEmail: s.contactEmail || "",
      contactPhone: s.contactPhone || "",
      catalogSummary: s.catalogSummary,
    });
  };

  const handleAddCategory = async (e: FormEvent) => {
    e.preventDefault();
    setSavingCat(true);
    setError(null);
    setNotice(null);
    try {
      const cat = await createAdminMarketplaceCategory({
        name: catName,
        description: catDesc,
      });
      setNotice(`Added marketplace category "${cat.name}".`);
      void notifyFarmersOnAdminContentChange(
        {
          category: "marketplace_updates",
          title: `New Marketplace Category: ${cat.name}`,
          message: cat.description || `Explore ${cat.name} inputs and tools in Agri Marketplace.`,
          actionPath: "/marketplace",
          relatedContentType: "marketplace_category",
          relatedContentId: cat.slug,
        },
        user
      );
      setCatName("");
      setCatDesc("");
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create category.");
    } finally {
      setSavingCat(false);
    }
  };

  const handleCsvFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
  };

  const handleBulkCsvImport = async (e: FormEvent) => {
    e.preventDefault();
    setImportingCsv(true);
    setError(null);
    setNotice(null);
    setCsvReport(null);
    try {
      const report = await bulkImportAdminMarketplaceCsv(csvText);
      setCsvReport(report);
      setNotice(`Imported ${report.importedCount} products (${report.rejectedRows.length} skipped).`);
      if (report.importedCount > 0) {
        void notifyFarmersOnAdminContentChange(
          {
            category: "marketplace_updates",
            title: `${report.importedCount} New Marketplace Products Added`,
            message: "Fresh agri-inputs and equipment have been added to the verified Agri Marketplace.",
            actionPath: "/marketplace",
            relatedContentType: "marketplace_bulk_import",
          },
          user
        );
      }
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : "CSV import failed.");
    } finally {
      setImportingCsv(false);
    }
  };

  const handleDownloadSampleCsv = () => {
    const blob = new Blob([SAMPLE_CSV_TEMPLATE], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "marutham_marketplace_template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRunLinkCheck = async () => {
    setCheckingLinks(true);
    setError(null);
    setNotice(null);
    try {
      const res = await runAdminMarketplaceLinkCheck();
      setLinkResults(res.results);
      setLastLinkCheckAt(res.checkedAt);
      const brokenCount = res.results.filter((r) => r.linkHealth === "broken_or_unreachable").length;
      setNotice(
        `Verified ${res.results.length} external retailer links (${brokenCount} unreachable/broken).`
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Link health verification failed.");
    } finally {
      setCheckingLinks(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Header Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-[#DCE8DC] bg-white p-4">
          <p className="text-xs font-semibold text-[#5E7263]">Catalog Products</p>
          <p className="font-display text-2xl font-bold text-[#14532D] mt-1 tabular-nums">
            {overview?.totalCatalogProducts ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-[#DCE8DC] bg-white p-4">
          <p className="text-xs font-semibold text-[#5E7263]">Active Categories</p>
          <p className="font-display text-2xl font-bold text-[#0F1F14] mt-1 tabular-nums">
            {overview?.categories.length ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-[#DCE8DC] bg-white p-4">
          <p className="text-xs font-semibold text-[#5E7263]">Verified Sellers</p>
          <p className="font-display text-2xl font-bold text-[#15803D] mt-1 tabular-nums">
            {overview?.sellers.filter((s) => s.verificationStatus === "verified_authorized").length ?? 0}{" "}
            <span className="text-xs font-normal text-[#64748B]">
              / {overview?.sellers.length ?? 0}
            </span>
          </p>
        </div>
        <div className="rounded-xl border border-[#DCE8DC] bg-white p-4">
          <p className="text-xs font-semibold text-[#5E7263]">Persistence Mode</p>
          <p className="font-display text-sm font-bold text-[#0F1F14] mt-2">
            {overview?.persistenceMode === "supabase" ? "Supabase PostgreSQL + Cache" : "Server Store (DB JSON)"}
          </p>
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-xs text-[#166534] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#DCE8DC] pb-3">
        {(
          [
            { id: "products", label: "Products & Pricing", icon: Store },
            { id: "sellers", label: "Seller Verification", icon: ShieldCheck },
            { id: "categories", label: "Categories (14)", icon: Plus },
            { id: "csv_import", label: "Bulk CSV Import", icon: FileUp },
            { id: "link_health", label: "Link & Availability Monitor", icon: Link2 },
          ] as Array<{ id: SubSection; label: string; icon: typeof Store }>
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubSection(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap ${
                active
                  ? "bg-[#14532D] text-white"
                  : "bg-white border border-[#CBD8CB] text-[#334438] hover:bg-[#F7FAF7]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* SECTION 1: PRODUCTS & PRICING */}
      {subSection === "products" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display font-bold text-base text-[#0F1F14]">
                Verified Retail Catalog Management
              </h3>
              <p className="text-xs text-[#4B5E50]">
                Every product requires a valid HTTPS retailer URL. Leave price blank if live price is only shown on the retailer website.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                if (showProductForm) {
                  setShowProductForm(false);
                  resetProductForm();
                } else {
                  resetProductForm();
                  setShowProductForm(true);
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-xs font-semibold min-h-[40px]"
            >
              {showProductForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              <span>{showProductForm ? "Close Editor" : "Add Product"}</span>
            </button>
          </div>

          {showProductForm && (
            <form
              onSubmit={handleSaveProduct}
              className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-4"
            >
              <h4 className="font-display font-bold text-sm text-[#14532D]">
                {editingProductId ? "Edit Catalog Product" : "Add New Verified Product"}
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                <div>
                  <label className="block font-semibold mb-1">Product Name *</label>
                  <input
                    type="text"
                    required
                    value={productForm.name}
                    onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Brand *</label>
                  <input
                    type="text"
                    required
                    value={productForm.brand}
                    onChange={(e) => setProductForm({ ...productForm, brand: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Category *</label>
                  <select
                    value={productForm.categorySlug}
                    onChange={(e) =>
                      setProductForm({ ...productForm, categorySlug: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB] bg-white"
                  >
                    {(overview?.categories || []).map((c) => (
                      <option key={c.id} value={c.slug}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Verified Retailer / Seller *</label>
                  <select
                    value={productForm.sellerId}
                    onChange={(e) => setProductForm({ ...productForm, sellerId: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB] bg-white"
                  >
                    {(overview?.sellers || []).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.sellerName} ({s.verificationStatus})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold mb-1">Official Retailer Purchase URL *</label>
                  <input
                    type="url"
                    required
                    value={productForm.purchaseUrl}
                    onChange={(e) =>
                      setProductForm({ ...productForm, purchaseUrl: e.target.value })
                    }
                    placeholder="https://www.bighaat.com/products/..."
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Current Price (₹, leave blank if dynamic)</label>
                  <input
                    type="number"
                    min={0}
                    value={productForm.currentPriceInr}
                    onChange={(e) =>
                      setProductForm({ ...productForm, currentPriceInr: e.target.value })
                    }
                    placeholder="Blank = Check on retailer"
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB] font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Original MRP (₹, optional)</label>
                  <input
                    type="number"
                    min={0}
                    value={productForm.originalPriceInr}
                    onChange={(e) =>
                      setProductForm({ ...productForm, originalPriceInr: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB] font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Availability Status</label>
                  <select
                    value={productForm.availabilityStatus}
                    onChange={(e) =>
                      setProductForm({
                        ...productForm,
                        availabilityStatus: e.target.value as AvailabilityStatus,
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB] bg-white"
                  >
                    <option value="in_stock">In Stock</option>
                    <option value="low_stock">Limited Stock</option>
                    <option value="out_of_stock">Out of Stock</option>
                    <option value="check_retailer">Verify on Retailer Website</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Image URL (or /src/assets/images/...)</label>
                  <input
                    type="text"
                    value={productForm.imageUrl}
                    onChange={(e) => setProductForm({ ...productForm, imageUrl: e.target.value })}
                    placeholder="/src/assets/images/product_seeds_tomato_pack_1796543942341.jpg"
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Target Crops (comma-separated)</label>
                  <input
                    type="text"
                    value={productForm.targetCrops}
                    onChange={(e) =>
                      setProductForm({ ...productForm, targetCrops: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Target States (comma-separated)</label>
                  <input
                    type="text"
                    value={productForm.targetStates}
                    onChange={(e) =>
                      setProductForm({ ...productForm, targetStates: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB]"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block font-semibold mb-1">Short Description *</label>
                  <input
                    type="text"
                    required
                    value={productForm.shortDescription}
                    onChange={(e) =>
                      setProductForm({ ...productForm, shortDescription: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB]"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block font-semibold mb-1">Full Agronomic Description</label>
                  <textarea
                    rows={2}
                    value={productForm.description}
                    onChange={(e) =>
                      setProductForm({ ...productForm, description: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold mb-1">Chemical / PPE Safety Warning (optional)</label>
                  <input
                    type="text"
                    value={productForm.safetyWarning}
                    onChange={(e) =>
                      setProductForm({ ...productForm, safetyWarning: e.target.value })
                    }
                    placeholder="Mandatory gloves/mask/label dose note for pesticides..."
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB]"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Delivery &amp; PIN Info</label>
                  <input
                    type="text"
                    value={productForm.deliveryInfo}
                    onChange={(e) =>
                      setProductForm({ ...productForm, deliveryInfo: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-5 text-xs">
                <label className="inline-flex items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    checked={productForm.isBestSeller}
                    onChange={(e) =>
                      setProductForm({ ...productForm, isBestSeller: e.target.checked })
                    }
                  />
                  <span>Best Seller Rail</span>
                </label>
                <label className="inline-flex items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    checked={productForm.isTrending}
                    onChange={(e) =>
                      setProductForm({ ...productForm, isTrending: e.target.checked })
                    }
                  />
                  <span>Trending Now Rail</span>
                </label>
                <label className="inline-flex items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    checked={productForm.isTodayDeal}
                    onChange={(e) =>
                      setProductForm({ ...productForm, isTodayDeal: e.target.checked })
                    }
                  />
                  <span>Today&apos;s Featured Rail</span>
                </label>
              </div>

              <button
                type="submit"
                disabled={savingProduct}
                className="px-5 py-2.5 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-xs font-semibold"
              >
                {savingProduct ? "Saving..." : editingProductId ? "Save Changes" : "Publish Product"}
              </button>
            </form>
          )}

          <div className="rounded-2xl border border-[#DCE8DC] bg-white overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[780px]">
              <thead className="bg-[#F7FAF7] text-[#14532D] border-b border-[#DCE8DC]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Product</th>
                  <th className="px-4 py-3 font-semibold">Category</th>
                  <th className="px-4 py-3 font-semibold">Retailer</th>
                  <th className="px-4 py-3 font-semibold">Price Status</th>
                  <th className="px-4 py-3 font-semibold">Availability</th>
                  <th className="px-4 py-3 font-semibold">Last Checked</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF4EE]">
                {loading && !overview ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-[#64748B]">
                      Loading catalog...
                    </td>
                  </tr>
                ) : (
                  (overview?.products || []).map((p) => (
                    <tr key={p.id} className="hover:bg-[#FAFCFA]">
                      <td className="px-4 py-3">
                        <p className="font-bold text-[#0F1F14]">{p.name}</p>
                        <p className="text-[11px] text-[#5E7263]">{p.brand}</p>
                      </td>
                      <td className="px-4 py-3 text-[#334438]">{p.categoryName}</td>
                      <td className="px-4 py-3">
                        <a
                          href={p.purchaseUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-[#14532D] hover:underline"
                        >
                          <span>{p.sellerName}</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums font-semibold">
                        {p.priceStatus === "verified_price" && p.currentPriceInr !== null
                          ? formatInrPrice(p.currentPriceInr)
                          : "Check retailer"}
                      </td>
                      <td className="px-4 py-3 capitalize">{p.availabilityStatus.replace("_", " ")}</td>
                      <td className="px-4 py-3 font-mono text-[11px] text-[#64748B]">
                        {new Date(p.lastCheckedAt).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => startEditProduct(p)}
                            className="p-1.5 rounded-lg border border-[#CBD8CB] text-[#14532D] hover:bg-[#F0FDF4]"
                            aria-label={`Edit ${p.name}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteProduct(p)}
                            className="p-1.5 rounded-lg border border-[#FECACA] text-[#991B1B] hover:bg-[#FEF2F2]"
                            aria-label={`Delete ${p.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION 2: SELLER VERIFICATION */}
      {subSection === "sellers" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSaveSeller}
            className="lg:col-span-5 rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-3 text-xs"
          >
            <h3 className="font-display font-bold text-sm text-[#14532D]">
              {editingSellerId ? "Update & Verify Seller" : "Register Agricultural Seller"}
            </h3>
            <div>
              <label className="block font-semibold mb-1">Display Name *</label>
              <input
                type="text"
                required
                value={sellerForm.sellerName}
                onChange={(e) => setSellerForm({ ...sellerForm, sellerName: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB]"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Registered Business Name *</label>
              <input
                type="text"
                required
                value={sellerForm.businessName}
                onChange={(e) => setSellerForm({ ...sellerForm, businessName: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB]"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Official Website URL *</label>
              <input
                type="url"
                required
                value={sellerForm.officialWebsite}
                onChange={(e) =>
                  setSellerForm({ ...sellerForm, officialWebsite: e.target.value })
                }
                placeholder="https://..."
                className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB]"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Verification Status *</label>
              <select
                value={sellerForm.verificationStatus}
                onChange={(e) =>
                  setSellerForm({
                    ...sellerForm,
                    verificationStatus: e.target.value as SellerVerificationStatus,
                  })
                }
                className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB] bg-white"
              >
                <option value="verified_authorized">Verified Authorized Portal / OEM</option>
                <option value="retailer_listed">Retailer Listed Marketplace</option>
                <option value="unverified">Unverified</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Verification Evidence Note *</label>
              <textarea
                rows={2}
                required
                value={sellerForm.verificationEvidence}
                onChange={(e) =>
                  setSellerForm({ ...sellerForm, verificationEvidence: e.target.value })
                }
                placeholder="Explain domain verification, cooperative charter, or dealer authorization..."
                className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB]"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={savingSeller}
                className="px-4 py-2 rounded-lg bg-[#14532D] text-white font-semibold"
              >
                {savingSeller ? "Saving..." : editingSellerId ? "Save Seller" : "Register Seller"}
              </button>
              {editingSellerId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingSellerId(null);
                    setSellerForm({
                      sellerName: "",
                      businessName: "",
                      officialWebsite: "",
                      verificationStatus: "retailer_listed",
                      verificationEvidence: "",
                      contactEmail: "",
                      contactPhone: "",
                      catalogSummary: "",
                    });
                  }}
                  className="px-3 py-2 rounded-lg border border-[#CBD8CB] font-semibold"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {(overview?.sellers || []).map((s) => (
              <div
                key={s.id}
                className="rounded-xl border border-[#DCE8DC] bg-white p-4 flex flex-wrap items-start justify-between gap-3 text-xs"
              >
                <div className="space-y-1 max-w-xl">
                  <div className="flex items-center gap-2">
                    <span className="font-display font-bold text-sm text-[#0F1F14]">
                      {s.sellerName}
                    </span>
                    <span
                      className={`font-semibold ${
                        s.verificationStatus === "verified_authorized"
                          ? "text-[#15803D]"
                          : "text-[#475569]"
                      }`}
                    >
                      · {s.verificationStatus.replace("_", " ")}
                    </span>
                  </div>
                  <p className="text-[#4B5E50]">{s.businessName}</p>
                  <p className="text-[#64748B]">{s.verificationEvidence}</p>
                </div>
                <div className="flex items-center gap-2">
                  <a
                    href={s.officialWebsite}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1.5 rounded-lg border border-[#CBD8CB] text-[#14532D] font-semibold inline-flex items-center gap-1"
                  >
                    <span>Site</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <button
                    type="button"
                    onClick={() => handleStartEditSeller(s)}
                    className="px-2.5 py-1.5 rounded-lg border border-[#CBD8CB] text-[#0F1F14] font-semibold"
                  >
                    Edit / Verify
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION 3: CATEGORIES */}
      {subSection === "categories" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleAddCategory}
            className="lg:col-span-4 rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-3 text-xs"
          >
            <h3 className="font-display font-bold text-sm text-[#14532D]">
              Add Marketplace Category
            </h3>
            <div>
              <label className="block font-semibold mb-1">Category Name *</label>
              <input
                type="text"
                required
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="e.g. Solar Farm Equipment"
                className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB]"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Description</label>
              <textarea
                rows={2}
                value={catDesc}
                onChange={(e) => setCatDesc(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB]"
              />
            </div>
            <button
              type="submit"
              disabled={savingCat}
              className="px-4 py-2 rounded-lg bg-[#14532D] text-white font-semibold"
            >
              {savingCat ? "Adding..." : "Add Category"}
            </button>
          </form>

          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(overview?.categories || []).map((c) => (
              <div
                key={c.id}
                className="rounded-xl border border-[#DCE8DC] bg-white p-3.5 flex items-center gap-3"
              >
                <div className="w-12 h-12 rounded-lg overflow-hidden border border-[#EEF4EE] shrink-0">
                  <SmartImage
                    src={c.imageUrl}
                    alt={c.name}
                    fallbackTitle={c.name}
                    sizes="48px"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <p className="font-display font-bold text-xs text-[#0F1F14]">{c.name}</p>
                  <p className="text-[11px] font-mono text-[#64748B] truncate">{c.slug}</p>
                  <p className="text-[11px] text-[#4B5E50] line-clamp-1">{c.description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION 4: BULK CSV IMPORT */}
      {subSection === "csv_import" && (
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display font-bold text-base text-[#0F1F14]">
                Bulk Import Products via CSV
              </h3>
              <p className="text-xs text-[#4B5E50]">
                Required columns: <code>name, brand, category_slug, seller_id, purchase_url</code>. Invalid or private URLs are rejected automatically.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadSampleCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#CBD8CB] text-xs font-semibold text-[#14532D] hover:bg-[#F7FAF7]"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download CSV Template</span>
            </button>
          </div>

          <form onSubmit={handleBulkCsvImport} className="space-y-3">
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => void handleCsvFileUpload(e)}
              className="block text-xs text-[#334438]"
            />
            <textarea
              rows={7}
              required
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder={SAMPLE_CSV_TEMPLATE}
              className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] font-mono text-[11px]"
            />
            <button
              type="submit"
              disabled={importingCsv}
              className="px-5 py-2.5 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-xs font-semibold"
            >
              {importingCsv ? "Validating & Importing..." : "Import CSV Products"}
            </button>
          </form>

          {csvReport && (
            <div className="rounded-xl border border-[#DCE8DC] bg-[#F7FAF7] p-4 text-xs space-y-2">
              <p className="font-bold text-[#14532D]">
                Imported: {csvReport.importedCount} · Rejected: {csvReport.rejectedRows.length}
              </p>
              {csvReport.rejectedRows.map((rej) => (
                <p key={rej.rowNumber} className="text-[#991B1B]">
                  Row {rej.rowNumber} ({rej.name}): {rej.reason}
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SECTION 5: LINK HEALTH & AVAILABILITY MONITOR */}
      {subSection === "link_health" && (
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display font-bold text-base text-[#0F1F14]">
                External Retailer URL &amp; Availability Verification
              </h3>
              <p className="text-xs text-[#4B5E50]">
                Executes live SSRF-safe HTTP checks against every product&apos;s external purchase URL and updates verification timestamps.
              </p>
            </div>
            <button
              type="button"
              disabled={checkingLinks}
              onClick={() => void handleRunLinkCheck()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-xs font-semibold"
            >
              <RefreshCw className={`w-4 h-4 ${checkingLinks ? "animate-spin" : ""}`} />
              <span>{checkingLinks ? "Checking Retailer URLs..." : "Run Link Check Now"}</span>
            </button>
          </div>

          {lastLinkCheckAt && (
            <p className="text-xs font-mono text-[#64748B]">
              Last manual verification run: {new Date(lastLinkCheckAt).toLocaleString()}
            </p>
          )}

          {linkResults.length > 0 && (
            <div className="overflow-x-auto border border-[#DCE8DC] rounded-xl">
              <table className="w-full text-left text-xs min-w-[680px]">
                <thead className="bg-[#F7FAF7] text-[#14532D] border-b border-[#DCE8DC]">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Product</th>
                    <th className="px-4 py-2.5 font-semibold">Health</th>
                    <th className="px-4 py-2.5 font-semibold">HTTP</th>
                    <th className="px-4 py-2.5 font-semibold">Diagnostic Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF4EE]">
                  {linkResults.map((row) => (
                    <tr key={row.productId}>
                      <td className="px-4 py-2.5 font-semibold text-[#0F1F14]">
                        {row.productName}
                      </td>
                      <td className="px-4 py-2.5 font-semibold">
                        <span
                          className={
                            row.linkHealth === "verified"
                              ? "text-[#15803D]"
                              : row.linkHealth === "rate_limited"
                                ? "text-[#B45309]"
                                : "text-[#DC2626]"
                          }
                        >
                          {row.linkHealth}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono">{row.httpStatus ?? "ERR"}</td>
                      <td className="px-4 py-2.5 text-[#4B5E50]">{row.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

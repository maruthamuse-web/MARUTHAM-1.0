import crypto from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  AvailabilityStatus,
  MarketplaceCartItem,
  MarketplaceCategoryMeta,
  MarketplaceProduct,
  MarketplaceReview,
  MarketplaceSeller,
  PriceStatus,
  ProductRetailerOffer,
  SellerVerificationStatus,
} from "../src/types/marutham.ts";
import { readDb, writeDb } from "./store.ts";

export interface ValidatedUrlResult {
  valid: boolean;
  url: string;
  error?: string;
}

const PRIVATE_IP_PATTERNS = [
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^::1$/,
  /^fc00:/i,
  /^fe80:/i,
];

export function validateExternalRetailerUrl(raw: unknown): ValidatedUrlResult {
  if (typeof raw !== "string" || !raw.trim()) {
    return { valid: false, url: "", error: "Purchase URL is required." };
  }
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, url: "", error: "Invalid URL format." };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { valid: false, url: "", error: "Only HTTP and HTTPS retailer URLs are permitted." };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    PRIVATE_IP_PATTERNS.some((re) => re.test(host))
  ) {
    return {
      valid: false,
      url: "",
      error: "Localhost and internal private network URLs are blocked for security.",
    };
  }

  return { valid: true, url: parsed.toString() };
}

export function slugifyMarketplaceText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96);
}

export function sanitizeImageList(raw: unknown, fallbackImg: string): string[] {
  if (!Array.isArray(raw)) {
    return [fallbackImg];
  }
  const cleaned = raw
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter((item) => {
      if (!item) return false;
      if (item.startsWith("/src/assets/images/")) return true;
      return validateExternalRetailerUrl(item).valid;
    });
  return cleaned.length > 0 ? cleaned.slice(0, 6) : [fallbackImg];
}

export function computeProductRating(
  productId: string,
  reviews: MarketplaceReview[]
): { rating: number | null; reviewCount: number | null; ratingSource: string | null } {
  const matching = reviews.filter((r) => r.productId === productId);
  if (matching.length === 0) {
    return { rating: null, reviewCount: null, ratingSource: null };
  }
  const total = matching.reduce((sum, r) => sum + Number(r.rating || 0), 0);
  const avg = Math.round((total / matching.length) * 10) / 10;
  return {
    rating: avg,
    reviewCount: matching.length,
    ratingSource: "MARUTHAM Farmer Reviews",
  };
}

export interface PersonalizedCatalogProduct extends MarketplaceProduct {
  recommendationScore: number;
  recommendationReason: string | null;
}

export interface CatalogQueryParams {
  q?: string;
  category?: string;
  brand?: string;
  seller?: string;
  verification?: string;
  availability?: string;
  crop?: string;
  minPrice?: number | null;
  maxPrice?: number | null;
  sort?: string;
  page?: number;
  limit?: number;
  state?: string;
  crops?: string[];
  soilType?: string;
  season?: string;
  includeArchived?: boolean;
}

function enrichProductsWithReviews(
  products: MarketplaceProduct[],
  sellers: MarketplaceSeller[],
  reviews: MarketplaceReview[]
): MarketplaceProduct[] {
  const sellerMap = new Map(sellers.map((s) => [s.id, s]));
  return products.map((product) => {
    const seller = sellerMap.get(product.sellerId);
    const revStats = computeProductRating(product.id, reviews);
    return {
      ...product,
      sellerName: seller?.sellerName || product.sellerName,
      sellerVerificationStatus: seller?.verificationStatus || product.sellerVerificationStatus,
      sellerVerificationEvidence: seller?.verificationEvidence || product.sellerVerificationEvidence,
      rating: revStats.rating,
      reviewCount: revStats.reviewCount,
      ratingSource: revStats.ratingSource,
    };
  });
}

function scoreProductForFarmer(
  product: MarketplaceProduct,
  farmerProfile: { state?: string; crops?: string[]; soilType?: string; season?: string }
): { score: number; reason: string | null } {
  let score = 0;
  const reasons: string[] = [];

  const farmerCrops = (farmerProfile.crops || [])
    .map((c) => c.trim().toLowerCase())
    .filter(Boolean);
  const farmerState = (farmerProfile.state || "").trim().toLowerCase();
  const farmerSoil = (farmerProfile.soilType || "").trim().toLowerCase();
  const farmerSeason = (farmerProfile.season || "").trim().toLowerCase();

  if (farmerCrops.length > 0) {
    const matchedCrops = product.targetCrops.filter((tc) => {
      const lower = tc.toLowerCase();
      return lower === "all crops" || farmerCrops.some((fc) => lower.includes(fc) || fc.includes(lower));
    });
    if (matchedCrops.length > 0) {
      const isSpecific = matchedCrops.some((c) => c.toLowerCase() !== "all crops");
      score += isSpecific ? 45 : 15;
      if (isSpecific) {
        reasons.push(`Suited for ${matchedCrops.filter((c) => c.toLowerCase() !== "all crops").slice(0, 2).join(", ")}`);
      }
    }
  }

  if (farmerState) {
    const matchesState = product.targetStates.some((st) => {
      const lower = st.toLowerCase();
      return lower === "all india" || lower === farmerState || lower.includes(farmerState);
    });
    if (matchesState) {
      const explicitState = product.targetStates.some((st) => st.toLowerCase() === farmerState);
      score += explicitState ? 25 : 8;
      if (explicitState) {
        reasons.push(`Available for ${farmerProfile.state}`);
      }
    }
  }

  if (farmerSoil && product.soilTypes.some((s) => s.toLowerCase().includes(farmerSoil))) {
    score += 15;
    reasons.push(`${farmerProfile.soilType} match`);
  }

  if (farmerSeason && product.seasonality.some((s) => s.toLowerCase().includes(farmerSeason))) {
    score += 12;
  }

  if (product.sellerVerificationStatus === "verified_authorized") {
    score += 8;
  }
  if (product.availabilityStatus === "in_stock") {
    score += 5;
  }

  return {
    score,
    reason: reasons.length > 0 ? reasons.join(" · ") : null,
  };
}

export function queryMarketplaceCatalog(
  params: CatalogQueryParams,
  persistenceMode: "supabase" | "local_store"
) {
  const db = readDb();
  const enriched = enrichProductsWithReviews(
    db.marketplaceCatalogProducts,
    db.marketplaceSellers,
    db.marketplaceProductReviews
  );

  const visibleProducts = params.includeArchived
    ? enriched
    : enriched.filter((p) => p.status !== "archived");

  const scoredAll: PersonalizedCatalogProduct[] = visibleProducts.map((product) => {
    const { score, reason } = scoreProductForFarmer(product, {
      state: params.state,
      crops: params.crops,
      soilType: params.soilType,
      season: params.season,
    });
    return {
      ...product,
      recommendationScore: score,
      recommendationReason: reason,
    };
  });

  const q = (params.q || "").trim().toLowerCase();
  const category = (params.category || "").trim().toLowerCase();
  const brand = (params.brand || "").trim().toLowerCase();
  const seller = (params.seller || "").trim().toLowerCase();
  const verification = (params.verification || "").trim().toLowerCase();
  const availability = (params.availability || "").trim().toLowerCase();
  const crop = (params.crop || "").trim().toLowerCase();

  let filtered = scoredAll.filter((p) => {
    if (category && category !== "all" && p.categorySlug.toLowerCase() !== category) {
      return false;
    }
    if (brand && brand !== "all" && p.brand.toLowerCase() !== brand) {
      return false;
    }
    if (seller && seller !== "all" && p.sellerId.toLowerCase() !== seller && p.sellerName.toLowerCase() !== seller) {
      return false;
    }
    if (verification && verification !== "all" && p.sellerVerificationStatus !== verification) {
      return false;
    }
    if (availability && availability !== "all" && p.availabilityStatus !== availability) {
      return false;
    }
    if (crop && crop !== "all") {
      const cropMatch = p.targetCrops.some((tc) => tc.toLowerCase().includes(crop));
      if (!cropMatch) return false;
    }
    if (typeof params.minPrice === "number" && !Number.isNaN(params.minPrice)) {
      if (p.currentPriceInr === null || p.currentPriceInr < params.minPrice) return false;
    }
    if (typeof params.maxPrice === "number" && !Number.isNaN(params.maxPrice)) {
      if (p.currentPriceInr === null || p.currentPriceInr > params.maxPrice) return false;
    }
    if (q) {
      const haystack = [
        p.name,
        p.brand,
        p.categoryName,
        p.shortDescription,
        p.description,
        p.sellerName,
        ...p.targetCrops,
        ...p.farmingRequirements,
        ...Object.values(p.specifications),
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  const sortMode = params.sort || "relevance";
  filtered = [...filtered].sort((a, b) => {
    if (sortMode === "price_asc") {
      if (a.currentPriceInr === null && b.currentPriceInr === null) return 0;
      if (a.currentPriceInr === null) return 1;
      if (b.currentPriceInr === null) return -1;
      return a.currentPriceInr - b.currentPriceInr;
    }
    if (sortMode === "price_desc") {
      if (a.currentPriceInr === null && b.currentPriceInr === null) return 0;
      if (a.currentPriceInr === null) return 1;
      if (b.currentPriceInr === null) return -1;
      return b.currentPriceInr - a.currentPriceInr;
    }
    if (sortMode === "popular") {
      const aPop = (a.isBestSeller ? 2 : 0) + (a.isTrending ? 1 : 0);
      const bPop = (b.isBestSeller ? 2 : 0) + (b.isTrending ? 1 : 0);
      if (bPop !== aPop) return bPop - aPop;
      return b.recommendationScore - a.recommendationScore;
    }
    if (sortMode === "rating") {
      const aRat = a.rating ?? -1;
      const bRat = b.rating ?? -1;
      if (bRat !== aRat) return bRat - aRat;
      return (b.reviewCount ?? 0) - (a.reviewCount ?? 0);
    }
    // Relevance: personalization score + search title hit boost + verified/in-stock boost
    const aTitleHit = q && a.name.toLowerCase().includes(q) ? 30 : 0;
    const bTitleHit = q && b.name.toLowerCase().includes(q) ? 30 : 0;
    return b.recommendationScore + bTitleHit - (a.recommendationScore + aTitleHit);
  });

  const page = Math.max(1, Number(params.page) || 1);
  const limit = Math.min(60, Math.max(1, Number(params.limit) || 24));
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * limit;
  const paginatedProducts = filtered.slice(start, start + limit);

  const recommended = [...scoredAll]
    .sort((a, b) => b.recommendationScore - a.recommendationScore)
    .slice(0, 6);
  const bestSellers = scoredAll.filter((p) => p.isBestSeller).slice(0, 8);
  const trending = scoredAll.filter((p) => p.isTrending).slice(0, 8);
  const todaysDeals = scoredAll.filter((p) => p.isTodayDeal).slice(0, 8);

  const brands = Array.from(new Set(visibleProducts.map((p) => p.brand))).sort();

  return {
    products: paginatedProducts,
    allMatchingCount: total,
    page: safePage,
    limit,
    totalPages,
    categories: db.marketplaceCatalogCategories
      .filter((c) => c.isActive)
      .sort((a, b) => a.displayOrder - b.displayOrder),
    sellers: db.marketplaceSellers.filter((s) => s.isActive),
    brands,
    recommended,
    bestSellers,
    trending,
    todaysDeals,
    totalCatalogProducts: visibleProducts.length,
    persistenceMode,
  };
}

export function getMarketplaceProductById(productId: string) {
  const db = readDb();
  const enriched = enrichProductsWithReviews(
    db.marketplaceCatalogProducts,
    db.marketplaceSellers,
    db.marketplaceProductReviews
  );
  const product = enriched.find((p) => p.id === productId || p.slug === productId);
  if (!product) return null;

  const reviews = db.marketplaceProductReviews
    .filter((r) => r.productId === product.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const relatedProducts = enriched
    .filter((p) => p.id !== product.id && p.status === "active")
    .sort((a, b) => {
      const aSameCat = a.categorySlug === product.categorySlug ? 2 : 0;
      const bSameCat = b.categorySlug === product.categorySlug ? 2 : 0;
      return bSameCat - aSameCat;
    })
    .slice(0, 4);

  const seller = db.marketplaceSellers.find((s) => s.id === product.sellerId) || null;

  return { product, seller, reviews, relatedProducts };
}

export interface ProductUpsertInput {
  id?: string;
  name: string;
  brand: string;
  categorySlug: string;
  shortDescription: string;
  description: string;
  images?: string[];
  specifications?: Record<string, string>;
  sellerId: string;
  purchaseUrl: string;
  currentPriceInr: number | null;
  originalPriceInr: number | null;
  priceStatus?: PriceStatus;
  availabilityStatus?: AvailabilityStatus;
  deliveryInfo?: string;
  targetCrops?: string[];
  targetStates?: string[];
  soilTypes?: string[];
  farmingRequirements?: string[];
  seasonality?: string[];
  isBestSeller?: boolean;
  isTrending?: boolean;
  isTodayDeal?: boolean;
  safetyWarning?: string;
  legalRestrictionNote?: string;
  dataSourceLabel?: string;
  status?: "active" | "unavailable" | "archived";
}

export async function upsertMarketplaceProduct(
  input: ProductUpsertInput,
  supabaseAdmin: SupabaseClient | null
): Promise<MarketplaceProduct> {
  const urlCheck = validateExternalRetailerUrl(input.purchaseUrl);
  if (!urlCheck.valid) {
    throw new Error(urlCheck.error || "Invalid purchase URL.");
  }

  const db = readDb();
  const category = db.marketplaceCatalogCategories.find((c) => c.slug === input.categorySlug);
  if (!category) {
    throw new Error(`Unknown marketplace category "${input.categorySlug}".`);
  }
  const seller = db.marketplaceSellers.find((s) => s.id === input.sellerId);
  if (!seller) {
    throw new Error(`Unknown seller "${input.sellerId}". Please register the seller first.`);
  }

  const now = new Date().toISOString();
  const cleanName = String(input.name || "").trim();
  const cleanBrand = String(input.brand || "").trim();
  if (!cleanName || !cleanBrand) {
    throw new Error("Product name and brand are required.");
  }

  const priceVal =
    input.currentPriceInr !== null && input.currentPriceInr !== undefined && Number(input.currentPriceInr) > 0
      ? Number(input.currentPriceInr)
      : null;
  const origVal =
    input.originalPriceInr !== null && input.originalPriceInr !== undefined && Number(input.originalPriceInr) > 0
      ? Number(input.originalPriceInr)
      : null;
  const discountPct =
    priceVal !== null && origVal !== null && origVal > priceVal
      ? Math.round(((origVal - priceVal) / origVal) * 100)
      : null;

  const resolvedPriceStatus: PriceStatus =
    input.priceStatus || (priceVal !== null ? "verified_price" : "check_retailer");
  const resolvedAvailability: AvailabilityStatus = input.availabilityStatus || "check_retailer";

  const existingIdx = input.id
    ? db.marketplaceCatalogProducts.findIndex((p) => p.id === input.id)
    : -1;
  const id = existingIdx >= 0 ? db.marketplaceCatalogProducts[existingIdx].id : input.id || `prod-${slugifyMarketplaceText(cleanName).slice(0, 32)}-${crypto.randomUUID().slice(0, 6)}`;
  const existing = existingIdx >= 0 ? db.marketplaceCatalogProducts[existingIdx] : null;

  const images = sanitizeImageList(input.images, category.imageUrl || "/src/assets/images/product_seeds_tomato_pack_1796543942341.jpg");
  const primaryOffer: ProductRetailerOffer = {
    retailerName: seller.sellerName,
    sellerId: seller.id,
    currentPriceInr: priceVal,
    originalPriceInr: origVal,
    discountPct,
    priceStatus: resolvedPriceStatus,
    availabilityStatus: resolvedAvailability,
    deliveryInfo: String(input.deliveryInfo || "Verify delivery PIN on retailer website").trim(),
    purchaseUrl: urlCheck.url,
    sourceNote: String(input.dataSourceLabel || `${seller.sellerName} Official Product Listing`).trim(),
    lastCheckedAt: now,
  };

  const extraOffers = existing
    ? existing.retailerOffers.filter((o) => o.sellerId !== seller.id || o.retailerName !== seller.sellerName)
    : [];

  const product: MarketplaceProduct = {
    id,
    slug: existing?.slug || slugifyMarketplaceText(`${cleanBrand}-${cleanName}`),
    name: cleanName,
    brand: cleanBrand,
    categorySlug: category.slug,
    categoryName: category.name,
    shortDescription: String(input.shortDescription || cleanName).trim().slice(0, 260),
    description: String(input.description || input.shortDescription || cleanName).trim().slice(0, 2000),
    images,
    specifications: input.specifications || existing?.specifications || {},
    sellerId: seller.id,
    sellerName: seller.sellerName,
    sellerVerificationStatus: seller.verificationStatus,
    sellerVerificationEvidence: seller.verificationEvidence,
    purchaseUrl: urlCheck.url,
    currentPriceInr: priceVal,
    originalPriceInr: origVal,
    discountPct,
    priceStatus: resolvedPriceStatus,
    availabilityStatus: resolvedAvailability,
    deliveryInfo: primaryOffer.deliveryInfo,
    rating: existing?.rating ?? null,
    reviewCount: existing?.reviewCount ?? null,
    ratingSource: existing?.ratingSource ?? null,
    targetCrops: Array.isArray(input.targetCrops) && input.targetCrops.length > 0 ? input.targetCrops : ["All Crops"],
    targetStates: Array.isArray(input.targetStates) && input.targetStates.length > 0 ? input.targetStates : ["All India"],
    soilTypes: Array.isArray(input.soilTypes) && input.soilTypes.length > 0 ? input.soilTypes : ["All"],
    farmingRequirements: Array.isArray(input.farmingRequirements) ? input.farmingRequirements : [],
    seasonality: Array.isArray(input.seasonality) && input.seasonality.length > 0 ? input.seasonality : ["All Year"],
    isBestSeller: Boolean(input.isBestSeller),
    isTrending: Boolean(input.isTrending),
    isTodayDeal: Boolean(input.isTodayDeal),
    safetyWarning: input.safetyWarning?.trim() || undefined,
    legalRestrictionNote: input.legalRestrictionNote?.trim() || undefined,
    retailerOffers: [primaryOffer, ...extraOffers],
    dataSourceLabel: primaryOffer.sourceNote,
    lastCheckedAt: now,
    lastLinkStatus: existing?.lastLinkStatus ?? null,
    status: input.status || "active",
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  if (existingIdx >= 0) {
    db.marketplaceCatalogProducts[existingIdx] = product;
  } else {
    db.marketplaceCatalogProducts.unshift(product);
  }
  writeDb(db);

  if (supabaseAdmin) {
    await syncProductToSupabase(supabaseAdmin, product, category, seller).catch(() => {});
  }

  return product;
}

export async function syncProductToSupabase(
  supabaseAdmin: SupabaseClient,
  product: MarketplaceProduct,
  category?: MarketplaceCategoryMeta,
  seller?: MarketplaceSeller
) {
  if (category) {
    await supabaseAdmin.from("marketplace_categories").upsert({
      id: category.id,
      slug: category.slug,
      name: category.name,
      description: category.description,
      image_url: category.imageUrl,
      display_order: category.displayOrder,
      is_active: category.isActive,
      updated_at: new Date().toISOString(),
    });
  }

  if (seller) {
    await supabaseAdmin.from("marketplace_sellers").upsert({
      id: seller.id,
      seller_name: seller.sellerName,
      business_name: seller.businessName,
      official_website: seller.officialWebsite,
      verification_status: seller.verificationStatus,
      verification_evidence: seller.verificationEvidence,
      contact_email: seller.contactEmail || "",
      contact_phone: seller.contactPhone || "",
      catalog_summary: seller.catalogSummary,
      is_active: seller.isActive,
      last_verified_at: seller.lastVerifiedAt,
      updated_at: new Date().toISOString(),
    });
  }

  await supabaseAdmin.from("marketplace_products").upsert({
    id: product.id,
    slug: product.slug,
    name: product.name,
    brand: product.brand,
    category_slug: product.categorySlug,
    category_name: product.categoryName,
    short_description: product.shortDescription,
    description: product.description,
    specifications: product.specifications,
    seller_id: product.sellerId,
    seller_name: product.sellerName,
    purchase_url: product.purchaseUrl,
    target_crops: product.targetCrops,
    target_states: product.targetStates,
    soil_types: product.soilTypes,
    farming_requirements: product.farmingRequirements,
    seasonality: product.seasonality,
    is_best_seller: product.isBestSeller,
    is_trending: product.isTrending,
    is_today_deal: product.isTodayDeal,
    safety_warning: product.safetyWarning || "",
    legal_restriction_note: product.legalRestrictionNote || "",
    data_source_label: product.dataSourceLabel,
    status: product.status,
    last_checked_at: product.lastCheckedAt,
    last_link_status: product.lastLinkStatus ?? null,
    created_at: product.createdAt,
    updated_at: product.updatedAt,
  });

  await supabaseAdmin.from("product_prices").upsert(
    {
      product_id: product.id,
      seller_id: product.sellerId,
      retailer_name: product.sellerName,
      current_price_inr: product.currentPriceInr,
      original_price_inr: product.originalPriceInr,
      discount_pct: product.discountPct,
      price_status: product.priceStatus,
      purchase_url: product.purchaseUrl,
      source_note: product.dataSourceLabel,
      last_checked_at: product.lastCheckedAt,
    },
    { onConflict: "product_id,seller_id,retailer_name" }
  );

  await supabaseAdmin.from("product_availability").upsert(
    {
      product_id: product.id,
      seller_id: product.sellerId,
      availability_status: product.availabilityStatus,
      delivery_info: product.deliveryInfo,
      last_checked_at: product.lastCheckedAt,
    },
    { onConflict: "product_id,seller_id" }
  );
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export async function bulkImportProductsFromCsv(
  csvText: string,
  supabaseAdmin: SupabaseClient | null
): Promise<{
  importedCount: number;
  rejectedRows: Array<{ rowNumber: number; name: string; reason: string }>;
  importedProducts: MarketplaceProduct[];
}> {
  const lines = csvText
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    throw new Error("CSV must contain a header row and at least one product row.");
  }

  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const idx = (key: string) => headers.indexOf(key);

  const requiredCols = ["name", "brand", "category_slug", "seller_id", "purchase_url"];
  for (const col of requiredCols) {
    if (idx(col) === -1) {
      throw new Error(`Missing required CSV column "${col}".`);
    }
  }

  const rejectedRows: Array<{ rowNumber: number; name: string; reason: string }> = [];
  const importedProducts: MarketplaceProduct[] = [];

  for (let i = 1; i < lines.length; i += 1) {
    const row = parseCsvLine(lines[i]);
    const get = (col: string) => {
      const colIdx = idx(col);
      return colIdx >= 0 && colIdx < row.length ? row[colIdx] : "";
    };

    const name = get("name");
    const brand = get("brand");
    const categorySlug = get("category_slug");
    const sellerId = get("seller_id");
    const purchaseUrl = get("purchase_url");

    try {
      const priceRaw = get("current_price_inr");
      const origRaw = get("original_price_inr");
      const currentPriceInr = priceRaw && !Number.isNaN(Number(priceRaw)) ? Number(priceRaw) : null;
      const originalPriceInr = origRaw && !Number.isNaN(Number(origRaw)) ? Number(origRaw) : null;
      const availRaw = get("availability_status") as AvailabilityStatus;
      const validAvail: AvailabilityStatus = ["in_stock", "low_stock", "out_of_stock", "check_retailer"].includes(availRaw)
        ? availRaw
        : "check_retailer";

      const targetCrops = get("target_crops")
        ? get("target_crops").split("|").map((s) => s.trim()).filter(Boolean)
        : ["All Crops"];
      const targetStates = get("target_states")
        ? get("target_states").split("|").map((s) => s.trim()).filter(Boolean)
        : ["All India"];

      const product = await upsertMarketplaceProduct(
        {
          name,
          brand,
          categorySlug,
          shortDescription: get("short_description") || name,
          description: get("description") || get("short_description") || name,
          images: get("image_url") ? [get("image_url")] : undefined,
          sellerId,
          purchaseUrl,
          currentPriceInr,
          originalPriceInr,
          availabilityStatus: validAvail,
          deliveryInfo: get("delivery_info") || undefined,
          targetCrops,
          targetStates,
          safetyWarning: get("safety_warning") || undefined,
          legalRestrictionNote: get("legal_restriction_note") || undefined,
          dataSourceLabel: get("data_source_label") || "Admin CSV Import",
        },
        supabaseAdmin
      );
      importedProducts.push(product);
    } catch (err) {
      rejectedRows.push({
        rowNumber: i + 1,
        name: name || `Row ${i + 1}`,
        reason: err instanceof Error ? err.message : "Invalid row",
      });
    }
  }

  return {
    importedCount: importedProducts.length,
    rejectedRows,
    importedProducts,
  };
}

export interface LinkCheckResultItem {
  productId: string;
  productName: string;
  purchaseUrl: string;
  httpStatus: number | null;
  linkHealth: "verified" | "rate_limited" | "broken_or_unreachable";
  checkedAt: string;
  note: string;
}

export async function checkProductLinksHealth(
  productIds?: string[]
): Promise<{ checkedAt: string; results: LinkCheckResultItem[] }> {
  const db = readDb();
  const targets =
    Array.isArray(productIds) && productIds.length > 0
      ? db.marketplaceCatalogProducts.filter((p) => productIds.includes(p.id))
      : db.marketplaceCatalogProducts.filter((p) => p.status !== "archived");

  const checkedAt = new Date().toISOString();
  const results: LinkCheckResultItem[] = [];

  for (const product of targets) {
    const urlCheck = validateExternalRetailerUrl(product.purchaseUrl);
    if (!urlCheck.valid) {
      product.lastCheckedAt = checkedAt;
      product.lastLinkStatus = 0;
      results.push({
        productId: product.id,
        productName: product.name,
        purchaseUrl: product.purchaseUrl,
        httpStatus: 0,
        linkHealth: "broken_or_unreachable",
        checkedAt,
        note: urlCheck.error || "Invalid URL",
      });
      continue;
    }

    try {
      const res = await fetch(urlCheck.url, {
        method: "HEAD",
        redirect: "follow",
        signal: AbortSignal.timeout(5500),
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; MaruthamCatalogVerifier/1.0)",
        },
      });
      const status = res.status;
      product.lastCheckedAt = checkedAt;
      product.lastLinkStatus = status;

      if (status >= 200 && status < 400) {
        results.push({
          productId: product.id,
          productName: product.name,
          purchaseUrl: urlCheck.url,
          httpStatus: status,
          linkHealth: "verified",
          checkedAt,
          note: `HTTP ${status} OK`,
        });
      } else if (status === 429 || status === 503 || status === 403) {
        results.push({
          productId: product.id,
          productName: product.name,
          purchaseUrl: urlCheck.url,
          httpStatus: status,
          linkHealth: "rate_limited",
          checkedAt,
          note: `Retailer anti-bot status (${status}); browser navigation still opens external PDP.`,
        });
      } else {
        results.push({
          productId: product.id,
          productName: product.name,
          purchaseUrl: urlCheck.url,
          httpStatus: status,
          linkHealth: "broken_or_unreachable",
          checkedAt,
          note: `HTTP ${status} returned by retailer host`,
        });
      }
    } catch (err) {
      product.lastCheckedAt = checkedAt;
      product.lastLinkStatus = null;
      results.push({
        productId: product.id,
        productName: product.name,
        purchaseUrl: urlCheck.url,
        httpStatus: null,
        linkHealth: "broken_or_unreachable",
        checkedAt,
        note: err instanceof Error ? err.message : "Network timeout/error",
      });
    }
  }

  writeDb(db);
  return { checkedAt, results };
}

export function upsertMarketplaceSeller(input: {
  id?: string;
  sellerName: string;
  businessName: string;
  officialWebsite: string;
  verificationStatus: SellerVerificationStatus;
  verificationEvidence: string;
  contactEmail?: string;
  contactPhone?: string;
  catalogSummary?: string;
  isActive?: boolean;
}): MarketplaceSeller {
  const urlCheck = validateExternalRetailerUrl(input.officialWebsite);
  if (!urlCheck.valid) {
    throw new Error(urlCheck.error || "Valid official seller website URL is required.");
  }
  const sellerName = String(input.sellerName || "").trim();
  const businessName = String(input.businessName || "").trim();
  const verificationEvidence = String(input.verificationEvidence || "").trim();
  if (!sellerName || !businessName) {
    throw new Error("Seller name and legal business name are required.");
  }
  if (input.verificationStatus === "verified_authorized" && verificationEvidence.length < 12) {
    throw new Error(
      "Verified Authorized Seller status requires concrete verification evidence (website/authorized portal note)."
    );
  }

  const db = readDb();
  const now = new Date().toISOString();
  const id = input.id || `seller-${slugifyMarketplaceText(sellerName)}`;
  const existingIdx = db.marketplaceSellers.findIndex((s) => s.id === id);

  const seller: MarketplaceSeller = {
    id,
    sellerName,
    businessName,
    officialWebsite: urlCheck.url,
    verificationStatus: input.verificationStatus,
    verificationEvidence: verificationEvidence || "Retailer listing recorded by Marutham admin.",
    contactEmail: input.contactEmail?.trim() || "",
    contactPhone: input.contactPhone?.trim() || "",
    catalogSummary: input.catalogSummary?.trim() || "",
    isActive: input.isActive !== false,
    lastVerifiedAt: now,
  };

  if (existingIdx >= 0) {
    db.marketplaceSellers[existingIdx] = seller;
  } else {
    db.marketplaceSellers.push(seller);
  }

  // Cascade verification metadata to products belonging to this seller
  for (const product of db.marketplaceCatalogProducts) {
    if (product.sellerId === seller.id) {
      product.sellerName = seller.sellerName;
      product.sellerVerificationStatus = seller.verificationStatus;
      product.sellerVerificationEvidence = seller.verificationEvidence;
      product.updatedAt = now;
    }
  }

  writeDb(db);
  return seller;
}

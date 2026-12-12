import { apiFetch, setInMemoryAuthToken } from "./apiClient";
import { auth } from "./firebase";
import type {
  MarketplaceCartItem,
  MarketplaceCategoryMeta,
  MarketplaceProduct,
  MarketplaceReview,
  MarketplaceSeller,
  PriceStatus,
  AvailabilityStatus,
  SellerVerificationStatus,
} from "../types/marutham";

export interface CatalogProductWithScore extends MarketplaceProduct {
  recommendationScore?: number;
  recommendationReason?: string | null;
}

export interface MarketplaceCatalogResponse {
  products: CatalogProductWithScore[];
  allMatchingCount: number;
  page: number;
  limit: number;
  totalPages: number;
  categories: MarketplaceCategoryMeta[];
  sellers: MarketplaceSeller[];
  brands: string[];
  recommended: CatalogProductWithScore[];
  bestSellers: CatalogProductWithScore[];
  trending: CatalogProductWithScore[];
  todaysDeals: CatalogProductWithScore[];
  totalCatalogProducts: number;
  persistenceMode: "supabase" | "local_store";
}

export interface MarketplaceProductDetailResponse {
  product: CatalogProductWithScore;
  seller: MarketplaceSeller | null;
  reviews: MarketplaceReview[];
  relatedProducts: CatalogProductWithScore[];
}

export interface MarketplaceUserStateResponse {
  wishlistProductIds: string[];
  cartItems: MarketplaceCartItem[];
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

const LOCAL_RECENTLY_VIEWED_KEY = "marutham_mkt_recently_viewed_v1";
const LOCAL_WISHLIST_KEY = "marutham_mkt_guest_wishlist_v1";
const LOCAL_CART_KEY = "marutham_mkt_guest_cart_v1";

async function ensureFreshTokenIfFirebaseUser() {
  if (auth.currentUser) {
    try {
      const token = await auth.currentUser.getIdToken();
      if (token) setInMemoryAuthToken(token);
    } catch {
      // keep existing token if refresh fails
    }
  }
}

export async function fetchMarketplaceCatalog(params: {
  q?: string;
  category?: string;
  brand?: string;
  seller?: string;
  verification?: string;
  availability?: string;
  crop?: string;
  minPrice?: string | number;
  maxPrice?: string | number;
  sort?: string;
  page?: number;
  limit?: number;
  state?: string;
  crops?: string[];
  soilType?: string;
  season?: string;
}): Promise<MarketplaceCatalogResponse> {
  const qs = new URLSearchParams();
  if (params.q) qs.set("q", params.q);
  if (params.category && params.category !== "all") qs.set("category", params.category);
  if (params.brand && params.brand !== "all") qs.set("brand", params.brand);
  if (params.seller && params.seller !== "all") qs.set("seller", params.seller);
  if (params.verification && params.verification !== "all") qs.set("verification", params.verification);
  if (params.availability && params.availability !== "all") qs.set("availability", params.availability);
  if (params.crop && params.crop !== "all") qs.set("crop", params.crop);
  if (params.minPrice !== undefined && params.minPrice !== "") qs.set("minPrice", String(params.minPrice));
  if (params.maxPrice !== undefined && params.maxPrice !== "") qs.set("maxPrice", String(params.maxPrice));
  if (params.sort) qs.set("sort", params.sort);
  if (params.page) qs.set("page", String(params.page));
  if (params.limit) qs.set("limit", String(params.limit));
  if (params.state) qs.set("state", params.state);
  if (params.crops && params.crops.length > 0) qs.set("crops", params.crops.join(","));
  if (params.soilType) qs.set("soilType", params.soilType);
  if (params.season) qs.set("season", params.season);

  return apiFetch<MarketplaceCatalogResponse>(`/api/marketplace/catalog?${qs.toString()}`);
}

export async function fetchMarketplaceProductDetail(
  productId: string
): Promise<MarketplaceProductDetailResponse> {
  return apiFetch<MarketplaceProductDetailResponse>(
    `/api/marketplace/products/${encodeURIComponent(productId)}`
  );
}

export async function submitMarketplaceReview(
  productId: string,
  payload: { rating: number; title: string; body: string }
): Promise<{ review: MarketplaceReview; product: CatalogProductWithScore; reviews: MarketplaceReview[] }> {
  await ensureFreshTokenIfFirebaseUser();
  return apiFetch(`/api/marketplace/products/${encodeURIComponent(productId)}/reviews`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchMarketplaceUserState(): Promise<MarketplaceUserStateResponse> {
  await ensureFreshTokenIfFirebaseUser();
  return apiFetch<MarketplaceUserStateResponse>("/api/marketplace/user-state");
}

export async function toggleWishlistProduct(
  productId: string
): Promise<{ saved: boolean; wishlistProductIds: string[] }> {
  await ensureFreshTokenIfFirebaseUser();
  return apiFetch("/api/marketplace/wishlist/toggle", {
    method: "POST",
    body: JSON.stringify({ productId }),
  });
}

export async function upsertMarketplaceCartItem(payload: {
  productId: string;
  quantity: number;
  selectedRetailer?: string;
  purchaseUrl?: string;
}): Promise<{ cartItems: MarketplaceCartItem[] }> {
  await ensureFreshTokenIfFirebaseUser();
  return apiFetch("/api/marketplace/cart", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function removeMarketplaceCartItem(
  productId: string
): Promise<{ cartItems: MarketplaceCartItem[] }> {
  await ensureFreshTokenIfFirebaseUser();
  return apiFetch(`/api/marketplace/cart/${encodeURIComponent(productId)}`, {
    method: "DELETE",
  });
}

// Guest browser storage helpers
export function getGuestWishlistIds(): string[] {
  try {
    const raw = localStorage.getItem(LOCAL_WISHLIST_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

export function setGuestWishlistIds(ids: string[]) {
  try {
    localStorage.setItem(LOCAL_WISHLIST_KEY, JSON.stringify(ids.slice(0, 60)));
  } catch {
    // ignore
  }
}

export function getGuestCartItems(): MarketplaceCartItem[] {
  try {
    const raw = localStorage.getItem(LOCAL_CART_KEY);
    return raw ? (JSON.parse(raw) as MarketplaceCartItem[]) : [];
  } catch {
    return [];
  }
}

export function setGuestCartItems(items: MarketplaceCartItem[]) {
  try {
    localStorage.setItem(LOCAL_CART_KEY, JSON.stringify(items.slice(0, 60)));
  } catch {
    // ignore
  }
}

export function getRecentlyViewedIds(): string[] {
  try {
    const raw = localStorage.getItem(LOCAL_RECENTLY_VIEWED_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

export function recordRecentlyViewedId(productId: string): string[] {
  const existing = getRecentlyViewedIds().filter((id) => id !== productId);
  const next = [productId, ...existing].slice(0, 10);
  try {
    localStorage.setItem(LOCAL_RECENTLY_VIEWED_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

// Admin API helpers
export interface AdminMarketplaceOverviewResponse extends MarketplaceCatalogResponse {
  totalReviewsCount: number;
}

export async function fetchAdminMarketplaceOverview(): Promise<AdminMarketplaceOverviewResponse> {
  await ensureFreshTokenIfFirebaseUser();
  return apiFetch<AdminMarketplaceOverviewResponse>("/api/console/marketplace/overview");
}

export interface AdminProductPayload {
  name: string;
  brand: string;
  categorySlug: string;
  shortDescription: string;
  description: string;
  images: string[];
  specifications: Record<string, string>;
  sellerId: string;
  purchaseUrl: string;
  currentPriceInr: number | null;
  originalPriceInr: number | null;
  priceStatus: PriceStatus;
  availabilityStatus: AvailabilityStatus;
  deliveryInfo: string;
  targetCrops: string[];
  targetStates: string[];
  isBestSeller: boolean;
  isTrending: boolean;
  isTodayDeal: boolean;
  safetyWarning?: string;
  legalRestrictionNote?: string;
  dataSourceLabel?: string;
  status?: "active" | "unavailable" | "archived";
}

export async function saveAdminMarketplaceProduct(
  payload: AdminProductPayload,
  editingId?: string
): Promise<MarketplaceProduct> {
  await ensureFreshTokenIfFirebaseUser();
  if (editingId) {
    return apiFetch<MarketplaceProduct>(
      `/api/console/marketplace/products/${encodeURIComponent(editingId)}`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      }
    );
  }
  return apiFetch<MarketplaceProduct>("/api/console/marketplace/products", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function deleteAdminMarketplaceProduct(productId: string): Promise<void> {
  await ensureFreshTokenIfFirebaseUser();
  await apiFetch(`/api/console/marketplace/products/${encodeURIComponent(productId)}`, {
    method: "DELETE",
  });
}

export async function createAdminMarketplaceCategory(payload: {
  name: string;
  description?: string;
  imageUrl?: string;
}): Promise<MarketplaceCategoryMeta> {
  await ensureFreshTokenIfFirebaseUser();
  return apiFetch<MarketplaceCategoryMeta>("/api/console/marketplace/categories", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function saveAdminMarketplaceSeller(
  payload: {
    sellerName: string;
    businessName: string;
    officialWebsite: string;
    verificationStatus: SellerVerificationStatus;
    verificationEvidence: string;
    contactEmail?: string;
    contactPhone?: string;
    catalogSummary?: string;
  },
  editingId?: string
): Promise<MarketplaceSeller> {
  await ensureFreshTokenIfFirebaseUser();
  if (editingId) {
    return apiFetch<MarketplaceSeller>(
      `/api/console/marketplace/sellers/${encodeURIComponent(editingId)}`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      }
    );
  }
  return apiFetch<MarketplaceSeller>("/api/console/marketplace/sellers", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function bulkImportAdminMarketplaceCsv(csvText: string): Promise<{
  importedCount: number;
  rejectedRows: Array<{ rowNumber: number; name: string; reason: string }>;
}> {
  await ensureFreshTokenIfFirebaseUser();
  return apiFetch("/api/console/marketplace/import-csv", {
    method: "POST",
    body: JSON.stringify({ csvText }),
  });
}

export async function runAdminMarketplaceLinkCheck(productIds?: string[]): Promise<{
  checkedAt: string;
  results: LinkCheckResultItem[];
}> {
  await ensureFreshTokenIfFirebaseUser();
  return apiFetch("/api/console/marketplace/check-links", {
    method: "POST",
    body: JSON.stringify({ productIds }),
  });
}

import {
  AlertTriangle,
  ExternalLink,
  Heart,
  Scale,
  ShieldCheck,
  ShoppingCart,
  Star,
} from "lucide-react";
import { useLanguage } from "../../context/LanguageContext";
import type { CatalogProductWithScore } from "../../services/marketplaceCatalogService";
import { SmartImage } from "../SmartImage";

interface ProductCardProps {
  product: CatalogProductWithScore;
  isWishlisted: boolean;
  isCompared: boolean;
  onToggleWishlist: (productId: string) => void;
  onToggleCompare: (product: CatalogProductWithScore) => void;
  onAddToCart: (product: CatalogProductWithScore) => void;
  onViewDetails: (product: CatalogProductWithScore) => void;
  compact?: boolean;
}

export function formatInrPrice(amount: number | null): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) return "";
  return `₹${amount.toLocaleString("en-IN")}`;
}

export function availabilityLabel(status: CatalogProductWithScore["availabilityStatus"]): {
  text: string;
  tone: string;
} {
  if (status === "in_stock") return { text: "In stock", tone: "text-[#15803D]" };
  if (status === "low_stock") return { text: "Limited stock", tone: "text-[#B45309]" };
  if (status === "out_of_stock") return { text: "Out of stock", tone: "text-[#B91C1C]" };
  return { text: "Verify stock on retailer", tone: "text-[#475569]" };
}

export function ProductCard({
  product,
  isWishlisted,
  isCompared,
  onToggleWishlist,
  onToggleCompare,
  onAddToCart,
  onViewDetails,
  compact = false,
}: ProductCardProps) {
  const { t } = useLanguage();
  const avail = availabilityLabel(product.availabilityStatus);
  const primaryImage = product.images[0] || "";
  const isVerifiedSeller = product.sellerVerificationStatus === "verified_authorized";

  return (
    <article className="group rounded-xl border border-[#DCE8DC] bg-white hover:border-[#86EFAC] hover:shadow-sm transition-all flex flex-col justify-between overflow-hidden">
      <div>
        <div className="relative aspect-[4/3] w-full bg-[#F7FAF7] border-b border-[#EEF4EE] overflow-hidden">
          <button
            type="button"
            onClick={() => onViewDetails(product)}
            className="w-full h-full block text-left focus:outline-none"
            aria-label={`Inspect ${product.name}`}
          >
            <SmartImage
              src={primaryImage}
              alt={product.name}
              fallbackTitle={product.brand}
              fallbackSubtitle={product.categoryName}
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
            />
          </button>

          <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onToggleWishlist(product.id)}
              aria-label={isWishlisted ? "Remove from wishlist" : "Save to wishlist"}
              className={`w-8 h-8 rounded-full border flex items-center justify-center bg-white/95 transition-colors ${
                isWishlisted
                  ? "border-[#FCA5A5] text-[#DC2626]"
                  : "border-[#DCE8DC] text-[#64748B] hover:text-[#DC2626]"
              }`}
            >
              <Heart className={`w-4 h-4 ${isWishlisted ? "fill-current" : ""}`} />
            </button>
            <button
              type="button"
              onClick={() => onToggleCompare(product)}
              aria-label={isCompared ? "Remove from comparison" : "Compare product"}
              className={`w-8 h-8 rounded-full border flex items-center justify-center bg-white/95 transition-colors ${
                isCompared
                  ? "border-[#16A34A] text-[#14532D] bg-[#F0FDF4]"
                  : "border-[#DCE8DC] text-[#64748B] hover:text-[#14532D]"
              }`}
            >
              <Scale className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className={compact ? "p-3.5 space-y-1.5" : "p-4 space-y-2"}>
          <div className="flex items-center justify-between gap-2 text-[11px] text-[#5E7263]">
            <span className="font-semibold text-[#166534] truncate">
              {product.brand} · {product.categoryName}
            </span>
            {product.safetyWarning && (
              <span
                className="inline-flex items-center gap-1 text-[#B45309] font-semibold shrink-0"
                title={product.safetyWarning}
              >
                <AlertTriangle className="w-3 h-3" />
                <span>Label Care</span>
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => onViewDetails(product)}
            className="text-left block w-full"
          >
            <h3
              className={`font-display font-bold text-[#0F1F14] group-hover:text-[#14532D] transition-colors line-clamp-2 leading-snug ${
                compact ? "text-sm" : "text-[15px]"
              }`}
            >
              {product.name}
            </h3>
          </button>

          {!compact && (
            <p className="text-xs text-[#4B5E50] line-clamp-2 leading-relaxed">
              {product.shortDescription}
            </p>
          )}

          {product.recommendationReason && (
            <p className="text-[11px] font-medium text-[#15803D] line-clamp-1">
              {product.recommendationReason}
            </p>
          )}

          {/* Price or Truthful Unpriced Retailer Prompt */}
          <div className="pt-1">
            {product.priceStatus === "verified_price" && product.currentPriceInr !== null ? (
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="font-display text-lg font-bold text-[#0F1F14] tabular-nums">
                  {formatInrPrice(product.currentPriceInr)}
                </span>
                {product.originalPriceInr !== null &&
                  product.originalPriceInr > product.currentPriceInr && (
                    <span className="text-xs text-[#64748B] line-through tabular-nums">
                      {formatInrPrice(product.originalPriceInr)}
                    </span>
                  )}
                {product.discountPct !== null && product.discountPct > 0 && (
                  <span className="text-xs font-bold text-[#15803D] tabular-nums">
                    {product.discountPct}% off
                  </span>
                )}
              </div>
            ) : (
              <p className="text-xs font-semibold text-[#14532D]">
                Check price on retailer website
              </p>
            )}
          </div>

          {/* Seller Verification + MARUTHAM Reviews (only shown when real reviews exist) */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#475569]">
            <span className="inline-flex items-center gap-1 truncate">
              {isVerifiedSeller && <ShieldCheck className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />}
              <span className={isVerifiedSeller ? "font-semibold text-[#14532D]" : "font-medium"}>
                {product.sellerName}
              </span>
            </span>

            {product.rating !== null && product.reviewCount !== null ? (
              <span className="inline-flex items-center gap-1 font-semibold text-[#0F1F14] tabular-nums">
                <Star className="w-3 h-3 fill-[#F59E0B] text-[#F59E0B]" />
                <span>{product.rating.toFixed(1)}</span>
                <span className="text-[#64748B]">({product.reviewCount})</span>
              </span>
            ) : (
              <span className={`font-medium ${avail.tone}`}>{avail.text}</span>
            )}
          </div>
        </div>
      </div>

      <div className="px-4 pb-4 pt-2 border-t border-[#F1F5F9] flex items-center gap-2">
        <button
          type="button"
          onClick={() => onViewDetails(product)}
          className="flex-1 px-3 py-2 rounded-lg border border-[#CBD8CB] hover:bg-[#F7FAF7] text-[#14532D] font-semibold text-xs text-center whitespace-nowrap min-h-[38px]"
        >
          {t("common.open")}
        </button>
        <button
          type="button"
          onClick={() => onAddToCart(product)}
          title="Save to Marketplace Cart"
          aria-label={`Add ${product.name} to cart`}
          className="px-2.5 py-2 rounded-lg border border-[#CBD8CB] hover:bg-[#F0FDF4] text-[#14532D] min-h-[38px] shrink-0"
        >
          <ShoppingCart className="w-4 h-4" />
        </button>
        <a
          href={product.purchaseUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-[#14532D] hover:bg-[#166534] text-white font-semibold text-xs whitespace-nowrap min-h-[38px]"
        >
          <span>Buy Now</span>
          <ExternalLink className="w-3 h-3 shrink-0" />
        </a>
      </div>
    </article>
  );
}

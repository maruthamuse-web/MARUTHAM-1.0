import {
  AlertTriangle,
  Check,
  ExternalLink,
  Heart,
  Info,
  Scale,
  Share2,
  ShieldAlert,
  ShieldCheck,
  ShoppingCart,
  Star,
  Truck,
  X,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import {
  fetchMarketplaceProductDetail,
  submitMarketplaceReview,
  type CatalogProductWithScore,
} from "../../services/marketplaceCatalogService";
import type { MarketplaceReview, MarketplaceSeller } from "../../types/marutham";
import { availabilityLabel, formatInrPrice } from "./ProductCard";
import { SmartImage } from "../SmartImage";

interface ProductDetailModalProps {
  product: CatalogProductWithScore | null;
  isWishlisted: boolean;
  isCompared: boolean;
  onClose: () => void;
  onToggleWishlist: (productId: string) => void;
  onToggleCompare: (product: CatalogProductWithScore) => void;
  onAddToCart: (product: CatalogProductWithScore, retailer?: string, purchaseUrl?: string) => void;
  onSelectRelated: (product: CatalogProductWithScore) => void;
}

export function ProductDetailModal({
  product,
  isWishlisted,
  isCompared,
  onClose,
  onToggleWishlist,
  onToggleCompare,
  onAddToCart,
  onSelectRelated,
}: ProductDetailModalProps) {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [liveProduct, setLiveProduct] = useState<CatalogProductWithScore | null>(product);
  const [seller, setSeller] = useState<MarketplaceSeller | null>(null);
  const [reviews, setReviews] = useState<MarketplaceReview[]>([]);
  const [related, setRelated] = useState<CatalogProductWithScore[]>([]);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [imgError, setImgError] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);

  const [reviewRating, setReviewRating] = useState(5);
  const [reviewTitle, setReviewTitle] = useState("");
  const [reviewBody, setReviewBody] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewNotice, setReviewNotice] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);

  useEffect(() => {
    setLiveProduct(product);
    setActiveImageIdx(0);
    setImgError(false);
    setReviewNotice(null);
    setReviewError(null);
    if (!product) return;

    let cancelled = false;
    fetchMarketplaceProductDetail(product.id)
      .then((res) => {
        if (cancelled) return;
        setLiveProduct(res.product);
        setSeller(res.seller);
        setReviews(res.reviews);
        setRelated(res.relatedProducts);
      })
      .catch(() => {
        // retain passed snapshot
      });

    return () => {
      cancelled = true;
    };
  }, [product]);

  if (!liveProduct) return null;

  const avail = availabilityLabel(liveProduct.availabilityStatus);
  const activeImg = liveProduct.images[activeImageIdx] || liveProduct.images[0] || "";
  const isVerifiedSeller = liveProduct.sellerVerificationStatus === "verified_authorized";

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/marketplace?product=${encodeURIComponent(liveProduct.id)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleReviewSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmittingReview(true);
    setReviewError(null);
    setReviewNotice(null);
    try {
      const res = await submitMarketplaceReview(liveProduct.id, {
        rating: reviewRating,
        title: reviewTitle,
        body: reviewBody,
      });
      setLiveProduct(res.product);
      setReviews(res.reviews);
      setReviewTitle("");
      setReviewBody("");
      setReviewNotice("Thank you. Your farmer field review is now published.");
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : "Could not submit review.");
    } finally {
      setSubmittingReview(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={liveProduct.name}
    >
      <div className="bg-white rounded-2xl border border-[#DCE8DC] w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        {/* Sticky modal header */}
        <div className="px-5 py-3.5 border-b border-[#E2ECE2] flex items-center justify-between gap-3 bg-[#F7FAF7]">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#166534] truncate">
              {liveProduct.categoryName} · {liveProduct.brand}
            </p>
            <h2 className="font-display text-base sm:text-lg font-bold text-[#0F1F14] truncate">
              {liveProduct.name}
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleShare()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#CBD8CB] bg-white text-xs font-semibold text-[#334438] hover:bg-[#F0FDF4]"
            >
              {copiedShare ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Share2 className="w-3.5 h-3.5" />}
              <span>{copiedShare ? "Link Copied" : "Share"}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close product details"
              className="w-9 h-9 rounded-lg border border-[#CBD8CB] bg-white flex items-center justify-center text-[#334438] hover:bg-[#FEE2E2] hover:text-[#991B1B]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable body */}
        <div className="overflow-y-auto p-5 sm:p-6 space-y-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Gallery Column */}
            <div className="lg:col-span-5 space-y-3">
              <div className="aspect-[4/3] rounded-xl border border-[#DCE8DC] bg-[#F7FAF7] overflow-hidden">
                {!imgError && activeImg ? (
                  <SmartImage
                    src={activeImg}
                    alt={liveProduct.name}
                    fallbackTitle={liveProduct.brand}
                    fallbackSubtitle={liveProduct.name}
                    priority
                    sizes="(max-width: 1024px) 100vw, 40vw"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-[#F0FDF4] to-[#DCFCE7] text-[#14532D]">
                    <span className="text-xs font-bold uppercase tracking-wider">{liveProduct.brand}</span>
                    <span className="text-sm font-medium mt-1">{liveProduct.name}</span>
                  </div>
                )}
              </div>

              {liveProduct.images.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {liveProduct.images.map((imgUrl, idx) => (
                    <button
                      key={imgUrl + idx}
                      type="button"
                      onClick={() => {
                        setActiveImageIdx(idx);
                        setImgError(false);
                      }}
                      className={`w-16 h-12 rounded-lg border overflow-hidden shrink-0 ${
                        idx === activeImageIdx ? "border-[#14532D] ring-2 ring-[#16A34A]/40" : "border-[#DCE8DC]"
                      }`}
                    >
                      <SmartImage
                        src={imgUrl}
                        alt={`${liveProduct.name} view ${idx + 1}`}
                        fallbackTitle={liveProduct.brand}
                        sizes="64px"
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}

              {/* Data freshness disclosure */}
              <div className="rounded-xl border border-[#DCE8DC] bg-[#F7FAF7] p-3.5 text-xs text-[#475569] space-y-1">
                <p className="font-semibold text-[#14532D]">Source &amp; Link Verification</p>
                <p>{liveProduct.dataSourceLabel}</p>
                <p className="font-mono text-[11px]">
                  Last checked: {new Date(liveProduct.lastCheckedAt).toLocaleString()}
                </p>
              </div>
            </div>

            {/* Info + Actions Column */}
            <div className="lg:col-span-7 space-y-5">
              <div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-[#475569]">
                  <span className="font-semibold text-[#166534]">Brand: {liveProduct.brand}</span>
                  <span>·</span>
                  <span className={`font-semibold ${avail.tone}`}>{avail.text}</span>
                  {liveProduct.rating !== null && liveProduct.reviewCount !== null ? (
                    <>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1 font-semibold text-[#0F1F14]">
                        <Star className="w-3.5 h-3.5 fill-[#F59E0B] text-[#F59E0B]" />
                        <span>
                          {liveProduct.rating.toFixed(1)} ({liveProduct.reviewCount} MARUTHAM reviews)
                        </span>
                      </span>
                    </>
                  ) : (
                    <>
                      <span>·</span>
                      <span className="text-[#64748B]">No MARUTHAM farmer reviews yet</span>
                    </>
                  )}
                </div>

                <h3 className="font-display text-2xl font-bold text-[#0F1F14] mt-2 leading-tight">
                  {liveProduct.name}
                </h3>
                <p className="text-sm text-[#4B5E50] mt-2 leading-relaxed">{liveProduct.description}</p>
              </div>

              {/* Price block */}
              <div className="rounded-xl border border-[#DCE8DC] bg-[#F7FAF7] p-4">
                {liveProduct.priceStatus === "verified_price" && liveProduct.currentPriceInr !== null ? (
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-baseline gap-3">
                      <span className="font-display text-3xl font-bold text-[#14532D] tabular-nums">
                        {formatInrPrice(liveProduct.currentPriceInr)}
                      </span>
                      {liveProduct.originalPriceInr !== null &&
                        liveProduct.originalPriceInr > liveProduct.currentPriceInr && (
                          <span className="text-sm text-[#64748B] line-through tabular-nums">
                            {formatInrPrice(liveProduct.originalPriceInr)}
                          </span>
                        )}
                      {liveProduct.discountPct !== null && liveProduct.discountPct > 0 && (
                        <span className="text-sm font-bold text-[#15803D] tabular-nums">
                          Save {liveProduct.discountPct}%
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#475569]">
                      Verify final PIN-code pricing &amp; live inventory directly on {liveProduct.sellerName}.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <p className="font-display text-lg font-bold text-[#14532D]">
                      Check live price on {liveProduct.sellerName}
                    </p>
                    <p className="text-xs text-[#475569]">
                      Live price is not fetched automatically via API for this retailer; click Buy Now to view real-time store pricing.
                    </p>
                  </div>
                )}

                <div className="mt-3 pt-3 border-t border-[#DCE8DC] flex flex-wrap items-center gap-4 text-xs text-[#334438]">
                  <span className="inline-flex items-center gap-1.5">
                    <Truck className="w-4 h-4 text-[#16A34A]" />
                    <span>{liveProduct.deliveryInfo}</span>
                  </span>
                </div>
              </div>

              {/* Safety / Legal Restriction Alert */}
              {(liveProduct.safetyWarning || liveProduct.legalRestrictionNote) && (
                <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 space-y-2 text-xs text-[#92400E]">
                  <div className="flex items-center gap-2 font-bold text-[#78350F]">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>Agricultural Chemical Safety &amp; Usage Advisory</span>
                  </div>
                  {liveProduct.safetyWarning && (
                    <p className="leading-relaxed">
                      <strong>Safety Warning:</strong> {liveProduct.safetyWarning}
                    </p>
                  )}
                  {liveProduct.legalRestrictionNote && (
                    <p className="leading-relaxed">
                      <strong>Regulatory Notice:</strong> {liveProduct.legalRestrictionNote}
                    </p>
                  )}
                </div>
              )}

              {/* Verified Seller Info */}
              <div className="rounded-xl border border-[#DCE8DC] p-4 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {isVerifiedSeller ? (
                      <ShieldCheck className="w-4 h-4 text-[#16A34A]" />
                    ) : (
                      <Info className="w-4 h-4 text-[#475569]" />
                    )}
                    <span className="font-display font-bold text-sm text-[#0F1F14]">
                      Sold via {liveProduct.sellerName}
                    </span>
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      isVerifiedSeller ? "text-[#15803D]" : "text-[#475569]"
                    }`}
                  >
                    {isVerifiedSeller
                      ? "Verified Authorized Seller / Manufacturer"
                      : "Retailer Listed Marketplace"}
                  </span>
                </div>
                <p className="text-xs text-[#4B5E50]">
                  {seller?.businessName || liveProduct.sellerName} —{" "}
                  {liveProduct.sellerVerificationEvidence || seller?.verificationEvidence}
                </p>
              </div>

              {/* Primary CTA Row */}
              <div className="flex flex-wrap items-center gap-3">
                <a
                  href={liveProduct.purchaseUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white font-semibold text-sm min-h-[44px] whitespace-nowrap"
                >
                  <span>Buy Now on {liveProduct.sellerName}</span>
                  <ExternalLink className="w-4 h-4" />
                </a>
                <button
                  type="button"
                  onClick={() => onAddToCart(liveProduct)}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl border border-[#14532D] text-[#14532D] hover:bg-[#F0FDF4] font-semibold text-sm min-h-[44px] whitespace-nowrap"
                >
                  <ShoppingCart className="w-4 h-4" />
                  <span>Add to Cart</span>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleWishlist(liveProduct.id)}
                  className={`inline-flex items-center gap-2 px-4 py-3 rounded-xl border text-sm font-semibold min-h-[44px] whitespace-nowrap ${
                    isWishlisted
                      ? "border-[#FCA5A5] bg-[#FEF2F2] text-[#DC2626]"
                      : "border-[#CBD8CB] text-[#334438] hover:bg-[#F7FAF7]"
                  }`}
                >
                  <Heart className={`w-4 h-4 ${isWishlisted ? "fill-current" : ""}`} />
                  <span>{isWishlisted ? "Wishlisted" : "Wishlist"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onToggleCompare(liveProduct)}
                  className={`inline-flex items-center gap-2 px-4 py-3 rounded-xl border text-sm font-semibold min-h-[44px] whitespace-nowrap ${
                    isCompared
                      ? "border-[#16A34A] bg-[#F0FDF4] text-[#14532D]"
                      : "border-[#CBD8CB] text-[#334438] hover:bg-[#F7FAF7]"
                  }`}
                >
                  <Scale className="w-4 h-4" />
                  <span>{isCompared ? "In Compare" : "Compare"}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Technical Specifications & Suitability */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-[#DCE8DC] overflow-hidden">
              <div className="px-4 py-3 bg-[#F7FAF7] border-b border-[#DCE8DC]">
                <h4 className="font-display font-bold text-sm text-[#14532D]">
                  Technical Specifications
                </h4>
              </div>
              <dl className="divide-y divide-[#EEF4EE] text-xs">
                {Object.entries(liveProduct.specifications).map(([key, val]) => (
                  <div key={key} className="grid grid-cols-3 gap-2 px-4 py-2.5">
                    <dt className="font-semibold text-[#475569]">{key}</dt>
                    <dd className="col-span-2 text-[#0F1F14] font-medium">{val}</dd>
                  </div>
                ))}
                <div className="grid grid-cols-3 gap-2 px-4 py-2.5">
                  <dt className="font-semibold text-[#475569]">Target Crops</dt>
                  <dd className="col-span-2 text-[#0F1F14] font-medium">
                    {liveProduct.targetCrops.join(", ")}
                  </dd>
                </div>
                <div className="grid grid-cols-3 gap-2 px-4 py-2.5">
                  <dt className="font-semibold text-[#475569]">Suitable Regions</dt>
                  <dd className="col-span-2 text-[#0F1F14] font-medium">
                    {liveProduct.targetStates.join(", ")}
                  </dd>
                </div>
              </dl>
            </div>

            {/* Retailer Price Comparison Table */}
            <div className="rounded-xl border border-[#DCE8DC] overflow-hidden">
              <div className="px-4 py-3 bg-[#F7FAF7] border-b border-[#DCE8DC]">
                <h4 className="font-display font-bold text-sm text-[#14532D]">
                  Retailer Offers &amp; Purchase Links
                </h4>
              </div>
              <div className="divide-y divide-[#EEF4EE]">
                {liveProduct.retailerOffers.map((offer) => (
                  <div
                    key={`${offer.sellerId}-${offer.retailerName}`}
                    className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-bold text-[#0F1F14]">{offer.retailerName}</p>
                      <p className="text-[#4B5E50]">{offer.deliveryInfo}</p>
                      <p className="text-[11px] text-[#64748B]">{offer.sourceNote}</p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        {offer.priceStatus === "verified_price" && offer.currentPriceInr !== null ? (
                          <p className="font-display font-bold text-sm text-[#14532D] tabular-nums">
                            {formatInrPrice(offer.currentPriceInr)}
                          </p>
                        ) : (
                          <p className="font-semibold text-[#14532D]">Check on site</p>
                        )}
                      </div>
                      <a
                        href={offer.purchaseUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#14532D] hover:bg-[#166534] text-white font-semibold whitespace-nowrap"
                      >
                        <span>Visit Store</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Farmer Community Reviews */}
          <div className="rounded-xl border border-[#DCE8DC] p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-display font-bold text-base text-[#14532D]">
                  MARUTHAM Farmer Field Reviews
                </h4>
                <p className="text-xs text-[#475569]">
                  Only real reviews submitted by registered MARUTHAM farmers appear here.
                </p>
              </div>
              {liveProduct.rating !== null && (
                <span className="font-display font-bold text-sm text-[#0F1F14] tabular-nums">
                  {liveProduct.rating.toFixed(1)} / 5 ({liveProduct.reviewCount} reviews)
                </span>
              )}
            </div>

            {user ? (
              <form onSubmit={handleReviewSubmit} className="rounded-xl bg-[#F7FAF7] border border-[#DCE8DC] p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="text-xs font-semibold text-[#14532D]">Your Rating:</label>
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setReviewRating(star)}
                        aria-label={`Rate ${star} out of 5`}
                        className="p-1"
                      >
                        <Star
                          className={`w-5 h-5 ${
                            star <= reviewRating
                              ? "fill-[#F59E0B] text-[#F59E0B]"
                              : "text-[#CBD5E1]"
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={reviewTitle}
                    onChange={(e) => setReviewTitle(e.target.value)}
                    placeholder="Short headline (optional)"
                    className="flex-1 min-w-[200px] px-3 py-2 rounded-lg border border-[#CBD8CB] bg-white text-xs"
                  />
                </div>
                <textarea
                  rows={2}
                  required
                  value={reviewBody}
                  onChange={(e) => setReviewBody(e.target.value)}
                  placeholder="Share crop results, germination quality, or equipment durability with fellow farmers..."
                  className="w-full px-3 py-2 rounded-lg border border-[#CBD8CB] bg-white text-xs"
                />
                {reviewError && (
                  <p className="text-xs text-[#991B1B] flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>{reviewError}</span>
                  </p>
                )}
                {reviewNotice && <p className="text-xs text-[#15803D] font-semibold">{reviewNotice}</p>}
                <button
                  type="submit"
                  disabled={submittingReview}
                  className="px-4 py-2 rounded-lg bg-[#14532D] hover:bg-[#166534] text-white text-xs font-semibold"
                >
                  {submittingReview ? t("common.saving") : t("common.submit")}
                </button>
              </form>
            ) : (
              <div className="rounded-xl bg-[#F7FAF7] border border-[#DCE8DC] p-3.5 flex items-center justify-between gap-3 text-xs">
                <span className="text-[#475569]">{t("auth.guardSignInDesc")}</span>
                <Link to="/sign-in" className="font-semibold text-[#14532D] underline whitespace-nowrap">
                  {t("nav.signIn")}
                </Link>
              </div>
            )}

            {reviews.length === 0 ? (
              <p className="text-xs text-[#64748B]">
                {t("common.noData")}
              </p>
            ) : (
              <div className="divide-y divide-[#EEF4EE]">
                {reviews.map((rev) => (
                  <div key={rev.id} className="py-3 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-[#0F1F14]">
                        {rev.title} ·{" "}
                        <span className="text-[#15803D] font-semibold">{rev.rating}/5</span>
                      </span>
                      <span className="text-[#64748B]">
                        {rev.authorName} · {new Date(rev.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                    <p className="text-xs text-[#334438] leading-relaxed">{rev.body}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Related Products */}
          {related.length > 0 && (
            <div className="space-y-3">
              <h4 className="font-display font-bold text-sm text-[#14532D]">
                Similar Agricultural Products
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {related.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectRelated(item)}
                    className="text-left rounded-xl border border-[#DCE8DC] hover:border-[#16A34A] p-3 bg-white transition-colors space-y-1"
                  >
                    <p className="text-[11px] font-semibold text-[#166534]">{item.brand}</p>
                    <p className="text-xs font-bold text-[#0F1F14] line-clamp-2">{item.name}</p>
                    <p className="text-xs font-semibold text-[#14532D] tabular-nums">
                      {item.priceStatus === "verified_price" && item.currentPriceInr !== null
                        ? formatInrPrice(item.currentPriceInr)
                        : "Check on retailer"}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

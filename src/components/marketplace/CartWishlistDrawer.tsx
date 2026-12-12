import {
  ExternalLink,
  Heart,
  Info,
  Minus,
  Plus,
  ShoppingCart,
  Trash2,
  X,
} from "lucide-react";
import { useMemo } from "react";
import { useLanguage } from "../../context/LanguageContext";
import type { CatalogProductWithScore } from "../../services/marketplaceCatalogService";
import type { MarketplaceCartItem } from "../../types/marutham";
import { formatInrPrice } from "./ProductCard";

interface CartWishlistDrawerProps {
  open: boolean;
  activeTab: "cart" | "wishlist";
  onChangeTab: (tab: "cart" | "wishlist") => void;
  onClose: () => void;
  catalogProducts: CatalogProductWithScore[];
  wishlistIds: string[];
  cartItems: MarketplaceCartItem[];
  onToggleWishlist: (productId: string) => void;
  onUpdateCartQty: (product: CatalogProductWithScore, nextQty: number) => void;
  onRemoveCartItem: (productId: string) => void;
  onAddToCart: (product: CatalogProductWithScore) => void;
  onInspectProduct: (product: CatalogProductWithScore) => void;
}

export function CartWishlistDrawer({
  open,
  activeTab,
  onChangeTab,
  onClose,
  catalogProducts,
  wishlistIds,
  cartItems,
  onToggleWishlist,
  onUpdateCartQty,
  onRemoveCartItem,
  onAddToCart,
  onInspectProduct,
}: CartWishlistDrawerProps) {
  const { t } = useLanguage();
  const productMap = useMemo(
    () => new Map(catalogProducts.map((p) => [p.id, p])),
    [catalogProducts]
  );

  const wishlistProducts = useMemo(
    () =>
      wishlistIds
        .map((id) => productMap.get(id))
        .filter((p): p is CatalogProductWithScore => Boolean(p)),
    [wishlistIds, productMap]
  );

  const resolvedCartRows = useMemo(() => {
    return cartItems
      .map((item) => {
        const product = productMap.get(item.productId);
        if (!product) return null;
        return { item, product };
      })
      .filter((row): row is { item: MarketplaceCartItem; product: CatalogProductWithScore } => Boolean(row));
  }, [cartItems, productMap]);

  const { pricedSubtotal, unpricedCount } = useMemo(() => {
    let total = 0;
    let unpriced = 0;
    for (const { item, product } of resolvedCartRows) {
      if (product.priceStatus === "verified_price" && product.currentPriceInr !== null) {
        total += product.currentPriceInr * item.quantity;
      } else {
        unpriced += 1;
      }
    }
    return { pricedSubtotal: total, unpricedCount: unpriced };
  }, [resolvedCartRows]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Marketplace Cart and Wishlist"
    >
      <div className="bg-white w-full max-w-md h-full flex flex-col border-l border-[#DCE8DC] shadow-2xl">
        {/* Header */}
        <div className="p-4 border-b border-[#DCE8DC] bg-[#F7FAF7] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onChangeTab("cart")}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold min-h-[38px] ${
                activeTab === "cart"
                  ? "bg-[#14532D] text-white"
                  : "bg-white border border-[#CBD8CB] text-[#334438]"
              }`}
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              <span>Cart ({resolvedCartRows.length})</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeTab("wishlist")}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold min-h-[38px] ${
                activeTab === "wishlist"
                  ? "bg-[#14532D] text-white"
                  : "bg-white border border-[#CBD8CB] text-[#334438]"
              }`}
            >
              <Heart className="w-3.5 h-3.5" />
              <span>Wishlist ({wishlistProducts.length})</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="w-9 h-9 rounded-lg border border-[#CBD8CB] bg-white flex items-center justify-center text-[#334438]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {activeTab === "cart" ? (
            resolvedCartRows.length === 0 ? (
              <div className="text-center py-12 space-y-2">
                <ShoppingCart className="w-8 h-8 text-[#94A3B8] mx-auto" />
                <p className="text-sm font-semibold text-[#0F1F14]">Your shopping cart is empty</p>
                <p className="text-xs text-[#64748B]">
                  Save farm inputs here to review quantities and open official retailer checkouts.
                </p>
              </div>
            ) : (
              resolvedCartRows.map(({ item, product }) => (
                <div
                  key={product.id}
                  className="rounded-xl border border-[#DCE8DC] p-3.5 space-y-3 bg-white"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-[#166534]">
                        {product.brand} · {product.sellerName}
                      </p>
                      <button
                        type="button"
                        onClick={() => onInspectProduct(product)}
                        className="text-xs font-bold text-[#0F1F14] hover:text-[#14532D] text-left line-clamp-2"
                      >
                        {product.name}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveCartItem(product.id)}
                      aria-label={`Remove ${product.name}`}
                      className="p-1.5 text-[#64748B] hover:text-[#DC2626]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center border border-[#CBD8CB] rounded-lg overflow-hidden">
                      <button
                        type="button"
                        onClick={() =>
                          item.quantity > 1
                            ? onUpdateCartQty(product, item.quantity - 1)
                            : onRemoveCartItem(product.id)
                        }
                        aria-label="Decrease quantity"
                        className="px-2.5 py-1.5 hover:bg-[#F7FAF7] text-[#334438]"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="px-3 text-xs font-mono font-bold tabular-nums">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpdateCartQty(product, item.quantity + 1)}
                        aria-label="Increase quantity"
                        className="px-2.5 py-1.5 hover:bg-[#F7FAF7] text-[#334438]"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>

                    <div className="text-right">
                      {product.priceStatus === "verified_price" && product.currentPriceInr !== null ? (
                        <p className="font-display font-bold text-sm text-[#14532D] tabular-nums">
                          {formatInrPrice(product.currentPriceInr * item.quantity)}
                        </p>
                      ) : (
                        <p className="text-xs font-semibold text-[#14532D]">
                          Check on {product.sellerName}
                        </p>
                      )}
                    </div>
                  </div>

                  <a
                    href={item.purchaseUrl || product.purchaseUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#14532D] hover:bg-[#166534] text-white text-xs font-semibold"
                  >
                    <span>Buy on {product.sellerName}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              ))
            )
          ) : wishlistProducts.length === 0 ? (
            <div className="text-center py-12 space-y-2">
              <Heart className="w-8 h-8 text-[#94A3B8] mx-auto" />
              <p className="text-sm font-semibold text-[#0F1F14]">No saved wishlist items</p>
              <p className="text-xs text-[#64748B]">
                Tap the heart icon on any seed, fertilizer, or tool to save it for this season.
              </p>
            </div>
          ) : (
            wishlistProducts.map((product) => (
              <div
                key={product.id}
                className="rounded-xl border border-[#DCE8DC] p-3.5 space-y-2.5 bg-white"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-[#166534]">
                      {product.brand} · {product.sellerName}
                    </p>
                    <button
                      type="button"
                      onClick={() => onInspectProduct(product)}
                      className="text-xs font-bold text-[#0F1F14] hover:text-[#14532D] text-left line-clamp-2"
                    >
                      {product.name}
                    </button>
                    <p className="text-xs font-semibold text-[#14532D] mt-1 tabular-nums">
                      {product.priceStatus === "verified_price" && product.currentPriceInr !== null
                        ? formatInrPrice(product.currentPriceInr)
                        : "Check price on retailer website"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleWishlist(product.id)}
                    aria-label="Remove from wishlist"
                    className="p-1.5 text-[#DC2626]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onAddToCart(product)}
                    className="flex-1 px-3 py-2 rounded-lg border border-[#CBD8CB] text-xs font-semibold text-[#14532D] hover:bg-[#F7FAF7]"
                  >
                    Move to Cart
                  </button>
                  <a
                    href={product.purchaseUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-[#14532D] text-white text-xs font-semibold"
                  >
                    <span>Buy Now</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer Summary */}
        {activeTab === "cart" && resolvedCartRows.length > 0 && (
          <div className="p-4 border-t border-[#DCE8DC] bg-[#F7FAF7] space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[#475569] font-medium">Estimated Priced Items Total</span>
              <span className="font-display font-bold text-base text-[#14532D] tabular-nums">
                {pricedSubtotal > 0 ? formatInrPrice(pricedSubtotal) : "Check on retailer"}
              </span>
            </div>
            {unpricedCount > 0 && (
              <p className="text-[11px] text-[#B45309]">
                + {unpricedCount} item(s) require live price check on the retailer website.
              </p>
            )}
            <div className="flex items-start gap-2 rounded-lg bg-white border border-[#DCE8DC] p-2.5 text-[11px] text-[#475569]">
              <Info className="w-3.5 h-3.5 text-[#16A34A] shrink-0 mt-0.5" />
              <span>
                MARUTHAM does not process third-party payments. Each item&apos;s &ldquo;Buy on Retailer&rdquo; button opens the official seller checkout page directly.
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

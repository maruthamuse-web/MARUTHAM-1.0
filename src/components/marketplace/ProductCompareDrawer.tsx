import { ExternalLink, Scale, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { useLanguage } from "../../context/LanguageContext";
import type { CatalogProductWithScore } from "../../services/marketplaceCatalogService";
import { availabilityLabel, formatInrPrice } from "./ProductCard";

interface ProductCompareDrawerProps {
  items: CatalogProductWithScore[];
  open: boolean;
  onClose: () => void;
  onRemoveItem: (productId: string) => void;
  onClearAll: () => void;
  onInspect: (product: CatalogProductWithScore) => void;
}

export function ProductCompareDrawer({
  items,
  open,
  onClose,
  onRemoveItem,
  onClearAll,
  onInspect,
}: ProductCompareDrawerProps) {
  const { t } = useLanguage();
  if (!open) return null;

  const specKeys = Array.from(
    new Set(items.flatMap((p) => Object.keys(p.specifications || {})))
  ).slice(0, 8);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Compare Agricultural Products"
    >
      <div className="bg-white w-full max-w-5xl rounded-t-2xl sm:rounded-2xl border border-[#DCE8DC] max-h-[88vh] flex flex-col overflow-hidden shadow-xl">
        <div className="px-5 py-4 bg-[#F7FAF7] border-b border-[#DCE8DC] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Scale className="w-5 h-5 text-[#14532D]" />
            <div>
              <h2 className="font-display font-bold text-base text-[#0F1F14]">
                Side-by-Side Product Comparison ({items.length})
              </h2>
              <p className="text-xs text-[#475569]">
                Compare price, seller authorization, specifications, and crop fit before buying.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {items.length > 0 && (
              <button
                type="button"
                onClick={onClearAll}
                className="px-3 py-1.5 rounded-lg border border-[#CBD8CB] bg-white text-xs font-semibold text-[#334438] hover:bg-[#FEE2E2] hover:text-[#991B1B]"
              >
                {t("common.reset")}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t("common.close")}
              className="w-9 h-9 rounded-lg border border-[#CBD8CB] bg-white flex items-center justify-center text-[#334438]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="overflow-auto p-5">
          {items.length === 0 ? (
            <p className="text-sm text-[#4B5E50] py-8 text-center">
              Select up to 4 products from the catalog using the compare button to inspect differences side-by-side.
            </p>
          ) : (
            <table className="w-full text-left text-xs border-collapse min-w-[640px]">
              <thead>
                <tr className="border-b border-[#DCE8DC]">
                  <th className="py-3 pr-4 font-semibold text-[#475569] w-44 align-top">Attribute</th>
                  {items.map((p) => (
                    <th key={p.id} className="py-3 px-3 align-top min-w-[200px]">
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onInspect(p)}
                          className="font-display text-sm font-bold text-[#0F1F14] hover:text-[#14532D] text-left"
                        >
                          {p.name}
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveItem(p.id)}
                          aria-label={`Remove ${p.name}`}
                          className="text-[#64748B] hover:text-[#DC2626] p-1 shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="text-[11px] font-medium text-[#166534] mt-0.5">{p.brand}</p>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF4EE]">
                <tr>
                  <td className="py-3 pr-4 font-semibold text-[#475569]">Price</td>
                  {items.map((p) => (
                    <td key={p.id} className="py-3 px-3 font-bold text-[#14532D] tabular-nums">
                      {p.priceStatus === "verified_price" && p.currentPriceInr !== null
                        ? `${formatInrPrice(p.currentPriceInr)}${p.discountPct ? ` (${p.discountPct}% off)` : ""}`
                        : "Check price on retailer website"}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-4 font-semibold text-[#475569]">Retailer / Seller</td>
                  {items.map((p) => (
                    <td key={p.id} className="py-3 px-3">
                      <span className="inline-flex items-center gap-1 font-semibold text-[#0F1F14]">
                        {p.sellerVerificationStatus === "verified_authorized" && (
                          <ShieldCheck className="w-3.5 h-3.5 text-[#16A34A]" />
                        )}
                        <span>{p.sellerName}</span>
                      </span>
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-4 font-semibold text-[#475569]">Availability</td>
                  {items.map((p) => {
                    const av = availabilityLabel(p.availabilityStatus);
                    return (
                      <td key={p.id} className={`py-3 px-3 font-semibold ${av.tone}`}>
                        {av.text}
                      </td>
                    );
                  })}
                </tr>
                <tr>
                  <td className="py-3 pr-4 font-semibold text-[#475569]">Target Crops</td>
                  {items.map((p) => (
                    <td key={p.id} className="py-3 px-3 text-[#334438]">
                      {p.targetCrops.join(", ")}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-3 pr-4 font-semibold text-[#475569]">Safety Advisory</td>
                  {items.map((p) => (
                    <td key={p.id} className="py-3 px-3">
                      {p.safetyWarning ? (
                        <span className="inline-flex items-start gap-1 text-[#B45309]">
                          <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{p.safetyWarning}</span>
                        </span>
                      ) : (
                        <span className="text-[#64748B]">Standard handling</span>
                      )}
                    </td>
                  ))}
                </tr>
                {specKeys.map((key) => (
                  <tr key={key}>
                    <td className="py-2.5 pr-4 font-semibold text-[#475569]">{key}</td>
                    {items.map((p) => (
                      <td key={p.id} className="py-2.5 px-3 text-[#0F1F14]">
                        {p.specifications[key] || "—"}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr>
                  <td className="py-3 pr-4 font-semibold text-[#475569]">Retailer Link</td>
                  {items.map((p) => (
                    <td key={p.id} className="py-3 px-3">
                      <a
                        href={p.purchaseUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#14532D] text-white font-semibold hover:bg-[#166534]"
                      >
                        <span>Buy Now</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

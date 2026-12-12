import { Sprout } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { assetUrl } from "../utils/runtimeHelpers";

interface SmartImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  containerClassName?: string;
  priority?: boolean;
  sizes?: string;
  fallbackSrc?: string;
  fallbackTitle?: string;
  fallbackSubtitle?: string;
}

const DEFAULT_FALLBACK_IMAGE = "/assets/images/hero_marutham_field_1796187732251.jpg";

function extractLocalManagedAssetName(rawSrc: string): string | null {
  const match = rawSrc.match(/(?:^|\/)(?:src\/)?assets\/images\/([a-zA-Z0-9_-]+)\.(?:jpg|jpeg|png|webp)$/i);
  return match ? match[1] : null;
}

interface ResolvedPictureSources {
  webpSrcSet?: string;
  imgSrc: string;
  isManagedLocal: boolean;
}

function resolveSources(rawSrc?: string | null): ResolvedPictureSources {
  const trimmed = (rawSrc || "").trim();
  if (!trimmed) {
    return { imgSrc: "", isManagedLocal: false };
  }

  // Inline data URLs, blob previews, or external HTTPS URLs pass straight through
  if (/^(data:|blob:|https?:)/i.test(trimmed)) {
    return { imgSrc: trimmed, isManagedLocal: false };
  }

  const managedName = extractLocalManagedAssetName(trimmed);
  if (managedName) {
    return {
      webpSrcSet: `${assetUrl(`/assets/images/${managedName}-sm.webp`)} 480w, ${assetUrl(
        `/assets/images/${managedName}.webp`
      )} 960w`,
      imgSrc: assetUrl(`/assets/images/${managedName}.jpg`),
      isManagedLocal: true,
    };
  }

  return {
    imgSrc: assetUrl(trimmed),
    isManagedLocal: false,
  };
}

export function SmartImage({
  src,
  alt,
  className = "w-full h-full object-cover",
  containerClassName = "w-full h-full",
  priority = false,
  sizes = "(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw",
  fallbackSrc = DEFAULT_FALLBACK_IMAGE,
  fallbackTitle,
  fallbackSubtitle,
}: SmartImageProps) {
  const [stage, setStage] = useState<"primary" | "secondary" | "placeholder">(() =>
    src && src.trim() ? "primary" : fallbackSrc ? "secondary" : "placeholder"
  );

  useEffect(() => {
    setStage(src && src.trim() ? "primary" : fallbackSrc ? "secondary" : "placeholder");
  }, [src, fallbackSrc]);

  const activeRawSrc = stage === "primary" ? src : stage === "secondary" ? fallbackSrc : "";
  const resolved = useMemo(() => resolveSources(activeRawSrc), [activeRawSrc]);

  if (stage === "placeholder" || !resolved.imgSrc) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center p-4 text-center bg-gradient-to-br from-[#EAF5EC] via-[#DCFCE7] to-[#D1FAE5] text-[#14532D] ${containerClassName}`}
      >
        <div className="w-10 h-10 rounded-xl bg-white/80 border border-[#BBF7D0] flex items-center justify-center mb-2">
          <Sprout className="w-5 h-5 text-[#16A34A]" aria-hidden="true" />
        </div>
        <span className="text-xs font-bold leading-snug line-clamp-2">
          {fallbackTitle || alt}
        </span>
        {fallbackSubtitle && (
          <span className="text-[11px] text-[#166534] mt-0.5 line-clamp-1">
            {fallbackSubtitle}
          </span>
        )}
      </div>
    );
  }

  const handleError = () => {
    if (stage === "primary" && fallbackSrc && fallbackSrc !== src) {
      setStage("secondary");
    } else {
      setStage("placeholder");
    }
  };

  return (
    <picture className={`block ${containerClassName}`}>
      {resolved.webpSrcSet && (
        <source type="image/webp" srcSet={resolved.webpSrcSet} sizes={sizes} />
      )}
      <img
        src={resolved.imgSrc}
        alt={alt}
        referrerPolicy="no-referrer"
        loading={priority ? "eager" : "lazy"}
        decoding={priority ? "sync" : "async"}
        fetchPriority={priority ? "high" : "auto"}
        onError={handleError}
        className={className}
      />
    </picture>
  );
}

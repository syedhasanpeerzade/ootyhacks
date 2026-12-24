import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { TaxonIcon } from "../common/TaxonIcon";
import { useStackedCardCovered } from "../StackedDeck";

function canPlayHoverVideo() {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return (
    window.matchMedia("(hover: hover) and (pointer: fine)").matches &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Renders taxon card media in Home -> Species Distribution.
 * - Static `.jpg` default for all cards.
 * - Renders layered `<video>` (`opacity: 0` by default) when `hoverVideoSrc` is provided.
 */
export function TaxonMedia({ taxon, hoverVideoSrc, active = false, videoRef }) {
  const src = hoverVideoSrc ?? taxon.hoverVideoSrc;

  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden bg-canvas">
      <img
        src={taxon.img}
        alt={taxon.label}
        loading="lazy"
        decoding="async"
        className="h-full w-full object-cover"
        onError={(e) => {
          e.currentTarget.style.display = "none";
        }}
      />
      {src && (
        <video
          ref={videoRef}
          src={src}
          muted
          loop
          playsInline
          preload="none"
          aria-hidden="true"
          data-active={active ? "true" : "false"}
          className="taxon-media-video pointer-events-none absolute inset-0 h-full w-full object-cover"
        />
      )}
    </div>
  );
}

/**
 * Card wrapper in Home -> Species Distribution owning hover and :focus-visible triggers.
 */
export function TaxonCard({ taxon, count, hoverVideoSrc }) {
  const videoRef = useRef(null);
  const [videoActive, setVideoActive] = useState(false);
  const resolvedVideoSrc = hoverVideoSrc ?? taxon.hoverVideoSrc ?? null;
  const isCardCovered = useStackedCardCovered();

  const stopVideo = useCallback(() => {
    setVideoActive(false);
    const el = videoRef.current;
    if (el) {
      el.pause();
    }
  }, []);

  useEffect(() => {
    if (isCardCovered) {
      stopVideo();
    }
  }, [isCardCovered, stopVideo]);

  const startVideo = useCallback(() => {
    if (isCardCovered || !resolvedVideoSrc || !canPlayHoverVideo()) {
      stopVideo();
      return;
    }
    setVideoActive(true);
    const el = videoRef.current;
    if (!el) return;
    const playPromise = el.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {});
    }
  }, [resolvedVideoSrc, stopVideo]);

  const handleFocus = useCallback(
    (e) => {
      if (!resolvedVideoSrc) return;
      try {
        if (e.currentTarget.matches(":focus-visible")) {
          startVideo();
        }
      } catch {
        startVideo();
      }
    },
    [resolvedVideoSrc, startVideo]
  );

  useEffect(() => {
    if (!resolvedVideoSrc || typeof window === "undefined" || !window.matchMedia) return undefined;
    const mqReduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const mqHover = window.matchMedia("(hover: hover) and (pointer: fine)");
    const onPolicyChange = () => {
      if (mqReduced.matches || !mqHover.matches) {
        stopVideo();
      }
    };
    mqReduced.addEventListener?.("change", onPolicyChange);
    mqHover.addEventListener?.("change", onPolicyChange);
    return () => {
      mqReduced.removeEventListener?.("change", onPolicyChange);
      mqHover.removeEventListener?.("change", onPolicyChange);
    };
  }, [resolvedVideoSrc, stopVideo]);

  return (
    <Link
      to={`/research?q=${encodeURIComponent(taxon.label)}`}
      data-taxon={taxon.key}
      data-has-video={resolvedVideoSrc ? "true" : undefined}
      data-video-active={videoActive ? "true" : undefined}
      onMouseEnter={resolvedVideoSrc ? startVideo : undefined}
      onMouseLeave={resolvedVideoSrc ? stopVideo : undefined}
      onFocus={resolvedVideoSrc ? handleFocus : undefined}
      onBlur={resolvedVideoSrc ? stopVideo : undefined}
      className="taxon-card group block overflow-hidden rounded-lg border border-line bg-surfaceAlt transition-colors duration-300 hover:border-accent/55 focus-visible:outline-none focus-visible:border-accent/60 focus-visible:ring-2 focus-visible:ring-accent/50"
    >
      <TaxonMedia
        taxon={taxon}
        hoverVideoSrc={resolvedVideoSrc}
        active={videoActive}
        videoRef={videoRef}
      />
      <div className="px-2.5 py-2">
        <div className="flex items-center gap-1.5 text-[12px] font-medium text-ink">
          <TaxonIcon taxonKey={taxon.key} className="h-3.5 w-3.5 shrink-0 text-accent" />
          <span className="truncate">{taxon.label}</span>
        </div>
        <div className="mt-0.5 flex items-center justify-between text-[11px] font-mono text-inkMuted">
          <span>{count > 0 ? `${count} obs` : "No records yet"}</span>
          <ChevronRight
            aria-hidden="true"
            className="h-3 w-3 shrink-0 text-inkDim transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-accent"
          />
        </div>
      </div>
    </Link>
  );
}

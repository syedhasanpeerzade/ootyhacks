import { forwardRef, memo, useCallback, useLayoutEffect, useRef } from "react";

let sharedObserver = null;

function getSharedObserver() {
  if (sharedObserver || typeof IntersectionObserver === "undefined") {
    return sharedObserver;
  }
  sharedObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.dataset.revealed = "true";
          sharedObserver.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.08, rootMargin: "0px 0px -24px 0px" }
  );
  return sharedObserver;
}

/**
 * Lightweight, GPU-composited viewport reveal wrapper using a single shared
 * IntersectionObserver and CSS opacity/transform transitions (no JS scroll loops,
 * no wheel/touch interception, and zero React re-renders).
 */
export const SmoothScrollSection = memo(
  forwardRef(function SmoothScrollSection(
    {
      as = "section",
      snap = true,
      immediate = false,
      animateEntrance = true,
      className = "",
      children,
      ...rest
    },
    forwardedRef
  ) {
    const internalRef = useRef(null);

    const setRefs = useCallback(
      (node) => {
        internalRef.current = node;
        if (typeof forwardedRef === "function") {
          forwardedRef(node);
        } else if (forwardedRef) {
          forwardedRef.current = node;
        }
      },
      [forwardedRef]
    );

    const shouldReveal = animateEntrance && !immediate;

    useLayoutEffect(() => {
      const el = internalRef.current;
      if (!el || !shouldReveal) return undefined;

      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        el.dataset.revealed = "true";
        return undefined;
      }

      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.96) {
        el.dataset.revealed = "true";
        return undefined;
      }

      const observer = getSharedObserver();
      if (!observer) {
        el.dataset.revealed = "true";
        return undefined;
      }

      observer.observe(el);
      return () => observer.unobserve(el);
    }, [shouldReveal]);

    const Tag = as;
    const combinedClassName = [
      snap ? "snap-section" : "",
      shouldReveal ? "scroll-reveal" : "",
      className
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <Tag ref={setRefs} className={combinedClassName} {...rest}>
        {children}
      </Tag>
    );
  })
);

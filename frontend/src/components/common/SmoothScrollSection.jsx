import { forwardRef, memo } from "react";

/**
 * Lightweight passthrough container preserving semantic markup without
 * triggering in-page scroll animations.
 */
export const SmoothScrollSection = memo(
  forwardRef(function SmoothScrollSection(
    { as = "section", snap: _snap, immediate: _immediate, animateEntrance: _animateEntrance, className = "", children, ...rest },
    forwardedRef
  ) {
    const Tag = as;
    return (
      <Tag ref={forwardedRef} className={className} {...rest}>
        {children}
      </Tag>
    );
  })
);

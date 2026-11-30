import { useLayoutEffect, useRef } from "react";

/*
  Animates elements marked with data-reveal as they scroll into view.

  Content is only hidden by this script, and only when it can also show it
  again. With reduced motion switched on, or in an old browser, everything is
  simply visible.
*/
export default function useScrollReveal() {
  const rootRef = useRef(null);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !("IntersectionObserver" in window)) return undefined;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      return undefined;
    }

    const items = Array.from(root.querySelectorAll("[data-reveal]"));
    const observer = new IntersectionObserver(
      (entries) => {
        // Items arriving together appear one after another.
        entries
          .filter((entry) => entry.isIntersecting)
          .forEach((entry, order) => {
            entry.target.style.animationDelay = `${Math.min(order, 5) * 110}ms`;
            entry.target.dataset.revealState = "in";
            observer.unobserve(entry.target);
          });
      },
      { threshold: 0.12 },
    );

    items.forEach((item) => {
      item.dataset.revealState = "waiting";
      observer.observe(item);
    });

    // Keyboard users must never land on something still hidden.
    const showFocused = (event) => {
      const item = event.target.closest?.('[data-reveal-state="waiting"]');
      if (item) item.dataset.revealState = "in";
    };
    root.addEventListener("focusin", showFocused);

    return () => {
      observer.disconnect();
      root.removeEventListener("focusin", showFocused);
      items.forEach((item) => delete item.dataset.revealState);
    };
  }, []);

  return rootRef;
}

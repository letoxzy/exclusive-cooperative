import { useEffect, useRef, useState } from "react";

const DURATION_MS = 1400;

/** Counts from zero to the value the first time it is seen. */
function CountUp({ value, prefix = "" }) {
  const ref = useRef(null);
  const [shown, setShown] = useState(value);

  useEffect(() => {
    const node = ref.current;
    if (!node || !("IntersectionObserver" in window)) return undefined;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      return undefined;
    }

    let frame;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        let start;
        const tick = (time) => {
          start ??= time;
          const progress = Math.min(1, (time - start) / DURATION_MS);
          setShown(Math.round(value * (1 - (1 - progress) ** 3)));
          if (progress < 1) frame = requestAnimationFrame(tick);
        };
        setShown(0);
        frame = requestAnimationFrame(tick);
      },
      { threshold: 0.6 },
    );
    observer.observe(node);

    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [value]);

  const format = (number) => `${prefix}${number.toLocaleString("en-NG")}`;

  return (
    <span ref={ref} className="highlight-number">
      {/* Screen readers get the real figure, not the counting. */}
      <span aria-hidden="true">{format(shown)}</span>
      <span className="visually-hidden">{format(value)}</span>
    </span>
  );
}

export default CountUp;

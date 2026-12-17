import { useEffect, useState } from "react";
import { API_URL } from "../utils/api";

// The office can change the monthly withdrawal share, so pages ask for it
// instead of printing a fixed number. Falls back to 40/60 if it cannot load.
let cached = null;
let inflight = null;

const load = () => {
  if (cached) return Promise.resolve(cached);
  if (!inflight) {
    inflight = fetch(`${API_URL}/public/withdrawal-percent`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const percent = Number(d?.percent);
        if (Number.isFinite(percent) && percent >= 1 && percent <= 100) {
          cached = { percent, locked: Math.round((100 - percent) * 100) / 100 };
        }
        return cached;
      })
      .catch(() => null)
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
};

export default function useWithdrawalPercent() {
  const [value, setValue] = useState(cached || { percent: 40, locked: 60 });

  useEffect(() => {
    let alive = true;
    load().then((v) => {
      if (alive && v) setValue(v);
    });
    return () => {
      alive = false;
    };
  }, []);

  return value;
}

import { useCallback, useEffect, useState } from "react";

const STORAGE_KEY = "member-sidebar-open";
const SMALL_SCREEN = "(max-width: 900px)";

function isSmallScreen() {
  try {
    return window.matchMedia(SMALL_SCREEN).matches;
  } catch {
    return false;
  }
}

function savedChoice() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== "closed";
  } catch {
    return true; // storage blocked: just start open
  }
}

/**
 * Open / close state for the member sidebar.
 *  - Computer screens: remembers your last choice (open by default).
 *  - Small screens: always starts closed; the menu slides over the page.
 */
export default function useMemberSidebar() {
  const [overlay, setOverlay] = useState(isSmallScreen);
  const [open, setOpen] = useState(() => (isSmallScreen() ? false : savedChoice()));

  // Follow the screen size when the window is resized or the phone is turned.
  useEffect(() => {
    let query;
    try {
      query = window.matchMedia(SMALL_SCREEN);
    } catch {
      return undefined;
    }
    const onChange = (event) => {
      setOverlay(event.matches);
      setOpen(event.matches ? false : savedChoice());
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  const set = useCallback(
    (value) => {
      setOpen(value);
      if (!overlay) {
        try {
          window.localStorage.setItem(STORAGE_KEY, value ? "open" : "closed");
        } catch {
          /* not remembered, still works */
        }
      }
    },
    [overlay],
  );

  const toggle = useCallback(() => set(!open), [set, open]);
  const close = useCallback(() => set(false), [set]);
  const closeIfOverlay = useCallback(() => {
    if (overlay) setOpen(false);
  }, [overlay]);

  // Escape closes the pop-out menu.
  useEffect(() => {
    if (!overlay || !open) return undefined;
    const onKey = (event) => event.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [overlay, open]);

  return { open, overlay, toggle, close, closeIfOverlay };
}

import { useCallback, useEffect, useState } from "react";
import request from "../utils/api";

const KEY = "member-theme";

function readStored() {
  try {
    const value = localStorage.getItem(KEY);
    return value === "dark" || value === "light" ? value : null;
  } catch {
    return null;
  }
}

/**
 * Light or dark look for the member area. Dark mode is applied to the whole
 * page (see member-layout.css) and is switched off again when the member
 * leaves the member area.
 */
export default function useMemberTheme(token) {
  const [theme, setTheme] = useState(
    () =>
      readStored() ||
      (window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light"),
  );

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("member-dark", theme === "dark");
    return () => root.classList.remove("member-dark");
  }, [theme]);

  const toggle = useCallback(() => {
    setTheme((current) => {
      const next = current === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(KEY, next);
      } catch {
        /* the choice lasts until the page is closed */
      }
      // Keep the account's theme in step (the mobile app reads the same value).
      request("/users/me/theme", {
        method: "PATCH",
        body: { themePreference: next },
        token,
      }).catch(() => {});
      return next;
    });
  }, [token]);

  return { theme, toggle };
}

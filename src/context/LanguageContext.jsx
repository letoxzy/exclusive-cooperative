import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { useAuth } from "./AuthContext";
import request from "../utils/api";
import { LANGUAGES, translate } from "../i18n/member";

const STORAGE_KEY = "member-language";
const CODES = LANGUAGES.map((l) => l.code);

const LanguageContext = createContext({
  language: "en",
  setLanguage: () => {},
  t: (key, vars) => translate("en", key, vars),
});

function stored() {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return CODES.includes(value) ? value : null;
  } catch {
    return null;
  }
}

/** The language of the member area. It is remembered in this browser and saved on the account. */
export function LanguageProvider({ children }) {
  const { user } = useAuth();
  const [language, setLanguageState] = useState(
    () => stored() || (CODES.includes(user?.language) ? user.language : "en"),
  );

  const setLanguage = useCallback(
    (code) => {
      if (!CODES.includes(code)) return;
      setLanguageState(code);
      try {
        localStorage.setItem(STORAGE_KEY, code);
      } catch {
        /* private window: the choice lasts until the page is closed */
      }
      // Save it on the account too, so the mobile app and the website agree.
      request("/me-language", {
        method: "PATCH",
        body: { language: code },
        token: user?.token,
      }).catch(() => {});
    },
    [user?.token],
  );

  const value = useMemo(
    () => ({
      language,
      setLanguage,
      t: (key, vars) => translate(language, key, vars),
    }),
    [language, setLanguage],
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export const useT = () => useContext(LanguageContext);

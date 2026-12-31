import { useEffect, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import {
  FaThLarge,
  FaPiggyBank,
  FaHandHoldingUsd,
  FaExchangeAlt,
  FaBullseye,
  FaUserFriends,
  FaMoon,
  FaSun,
  FaMoneyCheckAlt,
  FaIdCard,
  FaUser,
  FaCog,
  FaGlobe,
  FaSignOutAlt,
  FaBars,
  FaTimes,
} from "react-icons/fa";

import logo from "../assets/logo.png";
import { useAuth } from "../context/AuthContext";
import useMemberSidebar from "../hooks/useMemberSidebar";
import MemberNotifications from "./MemberNotifications";
import { LanguageProvider, useT } from "../context/LanguageContext";
import { LANGUAGES } from "../i18n/member";
import useMemberTheme from "../hooks/useMemberTheme";
import ChatPopup from "./ChatPopup";
import "../styles/member-layout.css";
import "../styles/member-dark.css";

const MENU = [
  { key: "nav.dashboard", to: "/dashboard", icon: FaThLarge, match: "home" },
  { key: "nav.savings", to: "/dashboard/savings", icon: FaPiggyBank, match: "savings" },
  { key: "nav.goals", to: "/goals", icon: FaBullseye, match: "/goals" },
  { key: "nav.loans", to: "/dashboard/loans", icon: FaHandHoldingUsd, match: "loan" },
  { key: "nav.transactions", to: "/dashboard/transactions", icon: FaExchangeAlt, match: "transactions" },
  { key: "nav.withdraw", to: "/withdrawals", icon: FaMoneyCheckAlt, match: "/withdrawals" },
  { key: "nav.referrals", to: "/referrals", icon: FaUserFriends, match: "/referrals" },
  { key: "nav.membership", to: "/membership", icon: FaIdCard, match: "/membership" },
  { key: "nav.profile", to: "/profile", icon: FaUser, match: "/profile" },
  { key: "nav.settings", to: "/settings", icon: FaCog, match: "/settings" },
];

function isActive(item, pathname) {
  if (item.match === "home") return pathname === "/dashboard";
  if (item.match === "transactions") return pathname.startsWith("/dashboard/transactions");
  if (item.match === "savings") return pathname.startsWith("/dashboard/savings");
  if (item.match === "loan") {
    return pathname.startsWith("/dashboard/loans") || pathname.startsWith("/loans");
  }
  return pathname.startsWith(item.match);
}

function titleKey(pathname) {
  if (pathname.startsWith("/dashboard/transactions")) return "nav.transactions";
  if (pathname.startsWith("/dashboard/savings")) return "nav.savings";
  if (pathname.startsWith("/dashboard/loans") || pathname.startsWith("/loans")) return "nav.loans";
  if (pathname.startsWith("/goals")) return "nav.goals";
  if (pathname.startsWith("/referrals")) return "nav.referrals";
  if (pathname.startsWith("/notifications")) return "nav.notifications";
  if (pathname.startsWith("/withdrawals")) return "nav.withdraw";
  if (pathname.startsWith("/membership")) return "nav.membership";
  if (pathname.startsWith("/profile")) return "nav.profile";
  if (pathname.startsWith("/help")) return "nav.help";
  if (pathname.startsWith("/legal/privacy")) return "nav.privacy";
  if (pathname.startsWith("/legal/terms")) return "nav.terms";
  if (pathname.startsWith("/settings/delete-account")) return "nav.delete";
  if (pathname.startsWith("/settings")) return "nav.settings";
  return "nav.dashboard";
}

function initials(name = "") {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join("") || "M"
  );
}

/** Left-sidebar layout for the signed-in member (no public navbar or footer). */
function MemberLayoutInner() {
  const { user, logout } = useAuth();
  const { t, language, setLanguage } = useT();
  const theme = useMemberTheme(user?.token);
  const sidebar = useMemberSidebar();
  const { pathname } = useLocation();
  const [photoFailed, setPhotoFailed] = useState(false);

  // A new photo gets a fresh try.
  useEffect(() => setPhotoFailed(false), [user?.avatarUrl]);

  // Every new page starts at the top.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  // On a phone, close the menu after choosing something.
  useEffect(() => {
    sidebar.closeIfOverlay();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  return (
    <div className="member-layout">
      <aside
        id="member-sidebar"
        className={`member-sidebar ${sidebar.open ? "" : "is-closed"}`}
        aria-hidden={!sidebar.open}
      >
        <div className="member-brand">
          <img src={logo} alt="Exclusive Cooperative" />
          <div className="member-brand-text">
            <strong>Exclusive</strong>
            <span>Cooperative</span>
          </div>
          {sidebar.overlay && (
            <button
              type="button"
              className="member-sidebar-close"
              onClick={sidebar.close}
              aria-label={t("nav.close_menu")}
            >
              <FaTimes />
            </button>
          )}
        </div>

        <nav className="member-nav" aria-label="Member menu">
          <p className="member-nav-label">{t("nav.main_menu")}</p>
          {MENU.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.key}
                to={item.to}
                className={`member-nav-item ${
                  isActive(item, pathname) ? "active" : ""
                }`}
              >
                <Icon className="member-nav-icon" />
                <span>{t(item.key)}</span>
              </Link>
            );
          })}
        </nav>

        <div className="member-sidebar-bottom">
          {/* On a phone these live here, so the page title has room in the top bar. */}
          <div className="member-sidebar-prefs">
            <select
              className="member-lang"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              aria-label={t("nav.language")}
            >
              {LANGUAGES.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="member-theme-btn"
              onClick={theme.toggle}
              aria-label={theme.theme === "dark" ? t("nav.light_mode") : t("nav.dark_mode")}
              title={theme.theme === "dark" ? t("nav.light_mode") : t("nav.dark_mode")}
            >
              {theme.theme === "dark" ? <FaSun /> : <FaMoon />}
            </button>
          </div>
          <Link to="/" className="member-nav-item">
            <FaGlobe className="member-nav-icon" />
            <span>{t("nav.visit_website")}</span>
          </Link>
          <button
            type="button"
            className="member-nav-item member-logout"
            onClick={logout}
          >
            <FaSignOutAlt className="member-nav-icon" />
            <span>{t("nav.log_out")}</span>
          </button>
        </div>
      </aside>

      {sidebar.overlay && sidebar.open && (
        <div className="member-backdrop" onClick={sidebar.close} />
      )}

      <div className="member-main">
        <header className="member-topbar">
          <div className="member-topbar-title">
            <button
              type="button"
              className="member-toggle"
              onClick={sidebar.toggle}
              aria-label={sidebar.open ? t("nav.close_menu") : t("nav.open_menu")}
              aria-expanded={sidebar.open}
              aria-controls="member-sidebar"
            >
              <FaBars />
            </button>
            <h1>{t(titleKey(pathname))}</h1>
          </div>

          <div className="member-topbar-actions">
            <select
              className="member-lang member-lang-top"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              aria-label={t("nav.language")}
              title={t("lang.choose")}
            >
              {LANGUAGES.map((item) => (
                <option key={item.code} value={item.code}>
                  {item.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="member-theme-btn member-theme-top"
              onClick={theme.toggle}
              aria-label={theme.theme === "dark" ? t("nav.light_mode") : t("nav.dark_mode")}
              title={theme.theme === "dark" ? t("nav.light_mode") : t("nav.dark_mode")}
            >
              {theme.theme === "dark" ? <FaSun /> : <FaMoon />}
            </button>
            <MemberNotifications />
            <Link to="/profile" className="member-avatar" title="Profile">
              {user?.avatarUrl && !photoFailed ? (
                <img
                  src={user.avatarUrl}
                  alt=""
                  onError={() => setPhotoFailed(true)}
                />
              ) : (
                initials(user?.fullName)
              )}
            </Link>
          </div>
        </header>

        <main className="member-content">
          <Outlet />
        </main>
      </div>

      <ChatPopup />
    </div>
  );
}


/** The member area, with its own language setting. */
function MemberLayout() {
  return (
    <LanguageProvider>
      <MemberLayoutInner />
    </LanguageProvider>
  );
}

export default MemberLayout;

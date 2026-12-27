import { useEffect } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import {
  FaThLarge,
  FaPiggyBank,
  FaHandHoldingUsd,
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
import ChatPopup from "./ChatPopup";
import "../styles/member-layout.css";

/*
 * Savings and Loans are sections of the dashboard page, so they link to a
 * place on it (#savings / #loan). Everything else is its own page.
 */
const MENU = [
  { label: "Dashboard", to: "/dashboard", icon: FaThLarge, match: "home" },
  { label: "Savings", to: "/dashboard#savings", icon: FaPiggyBank, match: "savings" },
  { label: "Loans", to: "/dashboard#loan", icon: FaHandHoldingUsd, match: "loan" },
  { label: "Withdraw", to: "/withdrawals", icon: FaMoneyCheckAlt, match: "/withdrawals" },
  { label: "Membership", to: "/membership", icon: FaIdCard, match: "/membership" },
  { label: "Profile", to: "/profile", icon: FaUser, match: "/profile" },
  { label: "Settings", to: "/settings", icon: FaCog, match: "/settings" },
];

function isActive(item, pathname, hash) {
  if (item.match === "home") return pathname === "/dashboard" && !hash;
  if (item.match === "savings") return pathname === "/dashboard" && hash === "#savings";
  if (item.match === "loan") {
    return (
      (pathname === "/dashboard" && hash === "#loan") ||
      pathname.startsWith("/loans")
    );
  }
  return pathname.startsWith(item.match);
}

function titleFor(pathname, hash) {
  if (pathname === "/dashboard") {
    if (hash === "#savings") return "Savings";
    if (hash === "#loan") return "Loans";
    return "Dashboard";
  }
  if (pathname.startsWith("/withdrawals")) return "Withdraw";
  if (pathname.startsWith("/membership")) return "Membership";
  if (pathname.startsWith("/loans")) return "Loans";
  if (pathname.startsWith("/profile")) return "Profile";
  if (pathname.startsWith("/settings")) return "Settings";
  return "Dashboard";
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
function MemberLayout() {
  const { user, logout } = useAuth();
  const sidebar = useMemberSidebar();
  const { pathname, hash } = useLocation();

  // Go to the top of a new page, or to the section named in the link.
  useEffect(() => {
    if (!hash) {
      window.scrollTo(0, 0);
      return undefined;
    }
    const timer = setTimeout(() => {
      document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: "smooth" });
    }, 120);
    return () => clearTimeout(timer);
  }, [pathname, hash]);

  // On a phone, close the menu after choosing something.
  useEffect(() => {
    sidebar.closeIfOverlay();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, hash]);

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
              aria-label="Close menu"
            >
              <FaTimes />
            </button>
          )}
        </div>

        <nav className="member-nav" aria-label="Member menu">
          <p className="member-nav-label">MAIN MENU</p>
          {MENU.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.label}
                to={item.to}
                className={`member-nav-item ${
                  isActive(item, pathname, hash) ? "active" : ""
                }`}
                onClick={() => {
                  // Tapping the link you are already on should still scroll.
                  if (item.to === `${pathname}${hash}` && !hash) {
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }
                }}
              >
                <Icon className="member-nav-icon" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="member-sidebar-bottom">
          <Link to="/" className="member-nav-item">
            <FaGlobe className="member-nav-icon" />
            <span>Visit website</span>
          </Link>
          <button
            type="button"
            className="member-nav-item member-logout"
            onClick={logout}
          >
            <FaSignOutAlt className="member-nav-icon" />
            <span>Log out</span>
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
              aria-label={sidebar.open ? "Close menu" : "Open menu"}
              aria-expanded={sidebar.open}
              aria-controls="member-sidebar"
            >
              <FaBars />
            </button>
            <h1>{titleFor(pathname, hash)}</h1>
          </div>

          <div className="member-topbar-actions">
            <MemberNotifications />
            <Link to="/profile" className="member-avatar" title="Profile">
              {initials(user?.fullName)}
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

export default MemberLayout;

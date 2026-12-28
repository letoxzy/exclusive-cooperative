import { useEffect, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import {
  FaThLarge,
  FaPiggyBank,
  FaHandHoldingUsd,
  FaExchangeAlt,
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

const MENU = [
  { label: "Dashboard", to: "/dashboard", icon: FaThLarge, match: "home" },
  { label: "Savings", to: "/dashboard/savings", icon: FaPiggyBank, match: "savings" },
  { label: "Loans", to: "/dashboard/loans", icon: FaHandHoldingUsd, match: "loan" },
  { label: "Transactions", to: "/dashboard/transactions", icon: FaExchangeAlt, match: "transactions" },
  { label: "Withdraw", to: "/withdrawals", icon: FaMoneyCheckAlt, match: "/withdrawals" },
  { label: "Membership", to: "/membership", icon: FaIdCard, match: "/membership" },
  { label: "Profile", to: "/profile", icon: FaUser, match: "/profile" },
  { label: "Settings", to: "/settings", icon: FaCog, match: "/settings" },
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

function titleFor(pathname) {
  if (pathname.startsWith("/dashboard/transactions")) return "Transactions";
  if (pathname.startsWith("/dashboard/savings")) return "Savings";
  if (pathname.startsWith("/dashboard/loans") || pathname.startsWith("/loans")) {
    return "Loans";
  }
  if (pathname.startsWith("/withdrawals")) return "Withdraw";
  if (pathname.startsWith("/membership")) return "Membership";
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
                  isActive(item, pathname) ? "active" : ""
                }`}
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
            <h1>{titleFor(pathname)}</h1>
          </div>

          <div className="member-topbar-actions">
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

export default MemberLayout;

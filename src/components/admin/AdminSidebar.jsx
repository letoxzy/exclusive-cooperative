import {
  FaThLarge,
  FaUsers,
  FaIdCard,
  FaWallet,
  FaHandHoldingUsd,
  FaFileInvoiceDollar,
  FaMoneyBillWave,
  FaCoins,
  FaExchangeAlt,
  FaMoneyCheckAlt,
  FaChartBar,
  FaChartPie,
  FaToggleOn,
  FaFileExcel,
  FaCog,
  FaImages,
  FaSignOutAlt,
  FaBook,
  FaBalanceScale,
  FaClipboardList,
  FaUserSlash,
  FaCommentDots,
  FaBullhorn,
  FaUserPlus,
  FaExclamationTriangle,
  FaCalendarDay,
  FaFileDownload,
} from "react-icons/fa";

import logo from "../../assets/logo.png";
import { useAuth } from "../../context/AuthContext";
import { visibleSections } from "../../utils/adminAccess";

const menuItems = [
  {
    id: "overview",
    label: "Overview",
    icon: FaThLarge,
  },
  {
    id: "members",
    label: "Members",
    icon: FaUsers,
  },
  {
    id: "membership",
    label: "Membership Applications",
    icon: FaIdCard,
  },
  {
    id: "savings",
    label: "Savings & Deposits",
    icon: FaWallet,
  },
  {
    id: "loans",
    label: "Loans",
    icon: FaHandHoldingUsd,
  },
  {
    id: "loan-eligibility",
    label: "Full Loan Applications",
    icon: FaIdCard,
  },
  {
    id: "loan-requests",
    label: "Loan Requests",
    icon: FaFileInvoiceDollar,
  },
  {
    id: "repayments",
    label: "Repayments",
    icon: FaMoneyBillWave,
  },
  {
    id: "dividends",
    label: "Dividends",
    icon: FaCoins,
  },
  {
    id: "transactions",
    label: "Transactions",
    icon: FaExchangeAlt,
  },
  {
    id: "withdrawals",
    label: "Withdrawals",
    icon: FaMoneyCheckAlt,
  },
  {
    id: "statistics",
    label: "Statistics",
    icon: FaChartPie,
  },
  {
    id: "reports",
    label: "Reports",
    icon: FaChartBar,
  },
  {
    id: "ledger",
    label: "Ledger",
    icon: FaBook,
  },
  {
    id: "reconciliation",
    label: "Reconciliation",
    icon: FaBalanceScale,
  },
  {
    id: "deletions",
    label: "Deletion Requests",
    icon: FaUserSlash,
  },
  {
    id: "audit",
    label: "Audit Log",
    icon: FaClipboardList,
  },
  {
    id: "gallery",
    label: "Gallery",
    icon: FaImages,
  },
  {
    id: "manualsavings",
    label: "Manual Contributions",
    icon: FaFileExcel,
  },
  {
    id: "services",
    label: "Service Controls",
    icon: FaToggleOn,
  },
  {
    id: "chat",
    label: "Member Chat",
    icon: FaCommentDots,
  },
  {
    id: "announcements",
    label: "Announcements",
    icon: FaBullhorn,
  },
  {
    id: "overdue",
    label: "Overdue Loans",
    icon: FaExclamationTriangle,
  },
  {
    id: "summary",
    label: "Daily Summary",
    icon: FaCalendarDay,
  },
  {
    id: "export",
    label: "Export Data",
    icon: FaFileDownload,
  },
  {
    id: "referrals",
    label: "Referrals",
    icon: FaUserPlus,
  },
  {
    id: "settings",
    label: "Settings",
    icon: FaCog,
  },
];

function AdminSidebar({ open = true, activeSection, onNavigate, onLogout, badges = {} }) {
  const { user } = useAuth();
  // Each office only sees the tabs its role may use.
  const itemsById = Object.fromEntries(menuItems.map((item) => [item.id, item]));
  const visibleItems = visibleSections(user)
    .map((id) => itemsById[id])
    .filter(Boolean);

  return (
    <aside
      id="admin-sidebar"
      className={`admin-sidebar ${open ? "" : "is-closed"}`}
      aria-hidden={!open}
    >
      <div className="admin-brand">
        <img src={logo} alt="Exclusive Cooperative" />
        <div className="admin-brand-text">
          <strong>Exclusive</strong>
          <span>Cooperative</span>
        </div>
      </div>

      <nav className="admin-navigation">
        <p className="admin-nav-label">MAIN MENU</p>

        {visibleItems.map((item) => {
          const Icon = item.icon;

          return (
            <button
              key={item.id}
              type="button"
              className={`admin-nav-item ${
                activeSection === item.id ? "active" : ""
              }`}
              onClick={() => onNavigate(item.id)}
            >
              <Icon className="admin-nav-icon" />
              <span>{item.label}</span>
              {badges[item.id] > 0 && (
                <span className="admin-nav-badge" aria-label={`${badges[item.id]} waiting`}>
                  {badges[item.id] > 99 ? "99+" : badges[item.id]}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="admin-sidebar-bottom">
        <button
          type="button"
          className="admin-nav-item logout-item"
          onClick={onLogout}
        >
          <FaSignOutAlt className="admin-nav-icon" />
          <span>Logout</span>
        </button>
      </div>
    </aside>
  );
}

export default AdminSidebar;

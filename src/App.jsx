import { lazy, Suspense } from "react";
import { Routes, Route, useLocation } from "react-router-dom";

import Navbar from "./components/Navbar";
import Footer from "./components/Footer";
import ProtectedRoute from "./components/ProtectedRoute";
import AdminRoute from "./components/AdminRoute";
import MemberLayout from "./components/MemberLayout";
import Referrals from "./pages/Referrals";
import Goals from "./pages/Goals";
import Notifications from "./pages/Notifications";
import PushPrompt from "./components/PushPrompt";
import InstallPrompt from "./components/InstallPrompt";
import ServiceUnavailableModal from "./components/ServiceUnavailableModal";

// Lazy-loaded pages
const Home = lazy(() => import("./pages/Home"));
const Gallery = lazy(() => import("./pages/Gallery"));
const About = lazy(() => import("./pages/About"));
const Membership = lazy(() => import("./pages/Membership"));
const Savings = lazy(() => import("./pages/Savings"));
const Loans = lazy(() => import("./pages/Loans"));
const Contact = lazy(() => import("./pages/Contact"));
const MemberHelp = lazy(() => import("./pages/MemberHelp"));
const Login = lazy(() => import("./pages/Login"));
const VerifyLogin = lazy(() => import("./pages/VerifyLogin"));
const Register = lazy(() => import("./pages/Register"));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Profile = lazy(() => import("./pages/Profile"));
const Settings = lazy(() => import("./pages/Settings"));
const ChangePassword = lazy(() => import("./pages/ChangePassword"));
const Withdrawals = lazy(() => import("./pages/Withdrawals"));
const PaymentCallback = lazy(() => import("./pages/PaymentCallback"));
const MembershipPaymentCallback = lazy(() => import("./pages/MembershipPaymentCallback"));
const AdminDashboard = lazy(() => import("./pages/AdminDashboard"));
const LoanApplication = lazy(() => import("./pages/LoanApplication"));
const FullLoanApplication = lazy(() => import("./pages/FullLoanApplication"));
const DeleteAccount = lazy(() => import("./pages/DeleteAccount"));
const Privacy = lazy(() => import("./pages/Privacy"));
const Terms = lazy(() => import("./pages/Terms"));
const DownloadApp = lazy(() => import("./pages/DownloadApp"));

const MEMBER_PATHS = [
  "/dashboard",
  "/referrals",
  "/goals",
  "/notifications",
  "/profile",
  "/settings",
  "/help",
  "/legal",
  "/withdrawals",
  "/membership",
  "/loans/apply",
  "/loans/apply-full",
  "/payment-callback",
];

function App() {
  const location = useLocation();

  // Admin has its own completely separate layout.
  const isAdminPage = location.pathname.startsWith("/admin");

  // Signed-in member pages use the left-sidebar layout instead of the website
  // navbar and footer (see MemberLayout).
  const isMemberPage = MEMBER_PATHS.some(
    (path) =>
      location.pathname === path || location.pathname.startsWith(`${path}/`),
  );
  const hasSiteChrome = !isAdminPage && !isMemberPage;

  return (
    <>
      {hasSiteChrome && <Navbar />}

      <PushPrompt />
      <InstallPrompt />
      <ServiceUnavailableModal />

      <div className={hasSiteChrome ? "site-content" : ""}>
        <Suspense
          fallback={
            <div className="page-loading">
              <p>Loading...</p>
            </div>
          }
        >
          <Routes>
            <Route path="/" element={<Home />} />

            <Route path="/about" element={<About />} />

            <Route path="/gallery" element={<Gallery />} />



            <Route path="/savings" element={<Savings />} />

            <Route path="/loans" element={<Loans />} />



            <Route path="/contact" element={<Contact />} />

            <Route path="/download" element={<DownloadApp />} />

            <Route path="/delete-account" element={<DeleteAccount />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/terms" element={<Terms />} />

            <Route path="/login" element={<Login />} />

            <Route path="/verify-login" element={<VerifyLogin />} />

            <Route path="/register" element={<Register />} />

            <Route path="/forgot-password" element={<ForgotPassword />} />

            <Route path="/reset-password/:token" element={<ResetPassword />} />





            {/* Signed-in member pages share the sidebar layout. */}
            <Route
              element={
                <ProtectedRoute>
                  <MemberLayout />
                </ProtectedRoute>
              }
            >
              <Route path="/membership" element={<Membership />} />
              <Route path="/membership/payment-callback" element={<MembershipPaymentCallback />} />
              <Route path="/loans/apply" element={<LoanApplication />} />
              <Route path="/loans/apply-full" element={<FullLoanApplication />} />
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/dashboard/savings" element={<Dashboard view="savings" />} />
              <Route path="/dashboard/loans" element={<Dashboard view="loans" />} />
              <Route path="/dashboard/transactions" element={<Dashboard view="transactions" />} />
              <Route path="/referrals" element={<Referrals />} />
              <Route path="/goals" element={<Goals />} />
              <Route path="/notifications" element={<Notifications />} />
              <Route path="/profile" element={<Profile />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/settings/delete-account" element={<DeleteAccount embedded />} />
              <Route path="/help" element={<MemberHelp />} />
              <Route path="/legal/privacy" element={<Privacy embedded />} />
              <Route path="/legal/terms" element={<Terms embedded />} />
              <Route path="/withdrawals" element={<Withdrawals />} />
              <Route path="/payment-callback" element={<PaymentCallback />} />
            </Route>

            <Route
              path="/change-password"
              element={
                <ProtectedRoute allowPasswordChange>
                  <ChangePassword />
                </ProtectedRoute>
              }
            />



            <Route
              path="/admin"
              element={
                <AdminRoute>
                  <AdminDashboard />
                </AdminRoute>
              }
            />
          </Routes>
        </Suspense>
      </div>

      {hasSiteChrome && <Footer />}
    </>
  );
}

export default App;

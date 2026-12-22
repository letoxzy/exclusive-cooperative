# Exclusive Cooperative — Website

Website and member portal for **Exclusive (Oshodi/Isolo) Cooperative Multipurpose Society Limited**, built with React and Vite.

Visitors can learn about the cooperative, read the terms and privacy policy, install the mobile app and contact the office. Members sign in to see their dashboard, apply for membership and loans, withdraw savings and manage their profile. Staff use the admin dashboard to run the cooperative.

The website, the mobile app and the backend API share the same accounts, so a member signs in with the same details everywhere.

| Part                   | Stack                                       | Hosted on                                                 |
| ---------------------- | ------------------------------------------- | --------------------------------------------------------- |
| Website (this repo)    | React 19, Vite, React Router                | Vercel (`https://www.exclusivecooperative.com`)           |
| Backend API            | Node, Express, MongoDB (Mongoose)           | Render (`https://exclusive-cooperative-api.onrender.com`) |
| Mobile app             | Expo, React Native, TypeScript              | Google Play (built with EAS)                              |
| Payments               | Paystack                                    |                                                           |
| Identity (KYC)         | Dojah                                       |                                                           |
| Contact form email     | EmailJS                                     |                                                           |

---

## Getting started

```bash
npm install
npm run dev        # starts the site at http://localhost:5173
```

| Command           | What it does                                  |
| ----------------- | --------------------------------------------- |
| `npm run dev`     | Local development server with hot reload      |
| `npm run build`   | Production build into `dist/`                 |
| `npm run preview` | Serves the production build locally to check  |
| `npm run lint`    | Runs ESLint over the project                  |

Use a current LTS version of Node.js. There are no automated tests yet, so check changes in the browser (and on a phone-sized window) before deploying.

---

## Configuration

Settings are Vite environment variables. Vite reads them **when the site is built**, so after changing one you must redeploy.

| Variable                | Purpose                                                              | Default if unset              |
| ----------------------- | -------------------------------------------------------------------- | ----------------------------- |
| `VITE_API_URL`          | Backend API address. Must end in `/api`, with no trailing space.     | `http://localhost:5000/api`   |
| `VITE_DOJAH_APP_ID`     | Dojah app ID for identity verification                               | none (verification will fail) |
| `VITE_DOJAH_PUBLIC_KEY` | Dojah **public** key                                                 | none                          |
| `VITE_DOJAH_WIDGET_ID`  | Dojah widget ID (must match the live widget when going live)         | none                          |

For local work, create a `.env.local` file (never commit it):

```
VITE_API_URL=http://localhost:5000/api
```

On Vercel, add the same variables under **Project → Settings → Environment Variables**, then redeploy. Production value:

```
VITE_API_URL=https://exclusive-cooperative-api.onrender.com/api
```

Never put a secret in a `VITE_*` variable: everything in them can be read by anyone who opens the site. Dojah public keys and IDs are meant for the browser; secret keys belong on the backend only.

**Contact form:** the Contact page sends mail through EmailJS. The service ID, template ID and public key are set in `src/pages/Contact.jsx`. EmailJS public keys are designed to be visible in the browser; if you change the EmailJS account, update them there.

### Backend settings the website depends on

The API must allow this site's address. On Render set `CLIENT_URL` to `https://www.exclusivecooperative.com` (and add any other address you serve the site from). The site sends the login cookie with every request (`credentials: "include"`), so a wrong `CLIENT_URL` shows up as every request failing in the browser.

---

## Pages and routes

### Public

| Route                               | Page                                                                 |
| ----------------------------------- | -------------------------------------------------------------------- |
| `/`                                 | Home                                                                 |
| `/about`, `/gallery`                | About the cooperative, photo gallery                                 |
| `/savings`, `/loans`                | Savings and loans pages                                              |
| `/contact`                          | Contact form (EmailJS)                                               |
| `/download`                         | Download the mobile app                                              |
| `/privacy`, `/terms`                | Privacy Policy and Terms (needed for Google Play)                    |
| `/delete-account`                   | Public account-deletion instructions (the Play Console "Delete account URL") |
| `/login`, `/verify-login`           | Sign in, and the one-time code step                                  |
| `/register`                         | Create an account                                                    |
| `/forgot-password`, `/reset-password/:token` | Password reset                                              |

### Members (sign-in required)

| Route                              | Page                                           |
| ---------------------------------- | ---------------------------------------------- |
| `/dashboard`                       | Member dashboard                               |
| `/profile`, `/settings`, `/change-password` | Profile and account settings          |
| `/membership`                      | Membership application (identity verification through Dojah where required) |
| `/loans/apply`, `/loans/apply-full`| Loan request and the Full Loan Application     |
| `/withdrawals`                     | Savings withdrawals                            |
| `/payment-callback`, `/membership/payment-callback` | Return pages after a Paystack payment |

### Admin (staff accounts only)

`/admin` opens the admin dashboard. Panels include: members and membership applications, KYC review, loan requests and full loan applications, overdue loans, loan statistics, transactions and ledger, manual contributions, membership fees, withdrawal limits, savings overview, dividends, referrals, announcements, member chat, gallery management, daily summary, reconciliation, export data, audit log, deletion requests, service controls and the income/expense chart. Routes are guarded by `ProtectedRoute` and `AdminRoute`; the server checks permissions again on every request, so hiding a link is never the only protection.

---

## How login works

- The API signs members in with a cookie, and the site includes it on every request.
- A bearer token is also supported where needed (`src/utils/api.js`). The site does not store the login token in `localStorage`.
- `src/context/AuthContext.jsx` holds the signed-in member; `ProtectedRoute` sends signed-out visitors to `/login`.
- All server calls go through `src/utils/api.js`, which turns network failures and error responses into readable messages.

---

## Install as an app and push notifications

The site is a progressive web app (PWA):

- `src/utils/pwa.js` adds the manifest tags and registers the service worker `/sw.js` (kept in `public/`), which also receives push notifications.
- `InstallPrompt` offers "install" on supported browsers. `PushPrompt` and `src/utils/webPush.js` ask permission for browser notifications. The backend needs its web-push (VAPID) keys set for this to work.
- Browser alerts are separate from the mobile app's phone alerts.

---

## Search engines and sharing

- `index.html` holds the default title, description and share tags.
- Public pages set their own title, description and canonical link with `react-helmet-async` (`<Helmet>`). Add `<Helmet>` to any new public page. Private pages (dashboard, profile, admin) do not need it.
- Pages that do not set their own canonical link fall back to the default in `index.html`, which points at the home page. Give every new public page its own canonical.

---

## Project structure

```
src/
  main.jsx, App.jsx      app start-up and all routes
  pages/                 one file per page (Home, Loans, Dashboard, AdminDashboard, ...)
  components/
    admin/               admin dashboard panels and modals
    home/                home page sections (gallery slider, counters)
    Navbar, Footer, ProtectedRoute, AdminRoute, InstallPrompt, PushPrompt, ...
  context/               AuthContext (sign-in state), ToastContext (messages)
  hooks/                 small reusable hooks
  utils/                 api.js, pwa.js, webPush.js, dojahConnect.js, passwordPolicy.js, ...
  styles/                CSS
  assets/                images
public/                  static files served as they are (service worker, icons)
index.html               page shell, default meta tags
vercel.json              Vercel routing, security headers and caching
```

---

## Deploying (Vercel)

1. Connect the repository to Vercel; the framework is detected as Vite (build command `npm run build`, output folder `dist`).
2. Set the environment variables above, then deploy.
3. `vercel.json` does three things:
   - sends every path to `index.html`, so links such as `/loans` work when opened directly or refreshed;
   - adds security headers (no content-type guessing, no embedding the site in other pages, strict referrer policy, restricted browser features, HTTPS-only for a year);
   - caches built files under `/assets/` for a year and always re-checks `/sw.js` so updates reach people quickly.
4. After deploying, open the live site and check: sign-in, a Paystack return page, the Dojah widget and the Contact form.

Things to know about the headers: `X-Frame-Options: DENY` stops the site being shown inside an iframe (remove it only if you really need to embed the site somewhere), and the HTTPS-only header assumes your domain is HTTPS-only. No Content-Security-Policy is set yet; add one carefully, because the site talks to Paystack, Dojah, EmailJS, Cloudinary and the API, and a wrong policy would break them.

---

## Before going live

1. `VITE_API_URL` points at the live API (with `/api`), and the API's `CLIENT_URL` matches this site.
2. Dojah variables are the **live** ones and the widget ID matches the live widget.
3. The privacy and terms pages have no `[BRACKET]` placeholders left and a lawyer has reviewed them.
4. `/privacy`, `/terms` and `/delete-account` are public (Google Play checks them).
5. Contact form sends a test message to the office mailbox.

---

## Notes

- Money rules (fees, interest, withdrawal limits, dividends) are decided and enforced by the backend. The website only shows them, so never rely on a number typed in the browser.
- The site and the mobile app show the same loan terms; if you change a rate in the backend, check both.
- Keep `.env*` files out of Git, and rotate any secret that was ever shared or committed.
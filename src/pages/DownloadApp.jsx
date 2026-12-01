import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { FaAndroid, FaShieldAlt, FaDownload, FaCheckCircle } from "react-icons/fa";
import request from "../utils/api";
import { isInAppBrowser, isInstalledApp, isIos, openInstallHelp } from "../utils/pwa";
import "../styles/download-app.css";

// Used until the server answers, or if it cannot be reached. It always points to
// the newest GitHub release, so each release must attach a file with this name.
const LATEST_APK_URL =
  "https://github.com/letoxzy/cooperative-app-downloads/releases/latest/download/exclusive-cooperative.apk";

// Change this if the app's size changes a lot.
const APP_SIZE = "about 150–160 MB";

// The server's wording when APP_RELEASE_NOTES is not set. It is not real news.
const DEFAULT_NOTES = "A newer version of Exclusive Cooperative is available.";

const isHttps = (value) => /^https:\/\//i.test(value);
const isApkLink = (value) => isHttps(value) && /\.apk(\?.*)?$/i.test(value);

/** Turns the server's settings into what the page shows. */
export function readRelease(config) {
  const apkUrl = String(config?.apkUrl || "").trim();
  const storeUrl = String(config?.storeUrl || "").trim();
  // storeUrl may be this very page, so only use it when it is the app file.
  let url = LATEST_APK_URL;
  if (isHttps(apkUrl)) url = apkUrl;
  else if (isApkLink(storeUrl)) url = storeUrl;

  const version = String(config?.latestVersion || "").trim().replace(/^v/i, "");
  const text = String(config?.releaseNotes || "").trim();
  // One point per line. In Render, "|" can be used to separate points too.
  const notes =
    version && text !== DEFAULT_NOTES
      ? text
          .split(/\r?\n|\\n|\|/)
          .map((line) => line.replace(/^\s*[-•*]\s*/, "").trim())
          .filter(Boolean)
      : [];

  return { url, version, notes };
}

function DownloadApp() {
  const [release, setRelease] = useState(() => readRelease(null));
  const [downloads, setDownloads] = useState(null); // null = not known, so hidden

  useEffect(() => {
    let active = true;
    request("/app-config?platform=android")
      .then((config) => {
        if (active) setRelease(readRelease(config));
      })
      .catch(() => {}); // The button still works with the latest-release link.
    request("/app-downloads")
      .then((data) => {
        if (active && Number.isInteger(data?.count) && data.count >= 0) {
          setDownloads(data.count);
        }
      })
      .catch(() => {}); // No number is better than a wrong one.
    return () => {
      active = false;
    };
  }, []);

  const iphone = isIos();
  const android =
    typeof navigator !== "undefined" && /android/i.test(navigator.userAgent || "");
  const inApp = !iphone && isInAppBrowser();

  return (
    <main className="download-page">
      <Helmet>
        <title>Download the App | Exclusive Cooperative</title>
        <meta
          name="description"
          content="Download the official Exclusive Cooperative app for Android."
        />
      </Helmet>

      <section className="download-hero">
        <div className="download-kicker">
          <span className="download-kicker-dot" />
          EXCLUSIVE COOPERATIVE MOBILE
        </div>

        <div className="download-hero-grid">
          <div className="download-copy">
            <div className="download-brand">
              <img src="/logo.png" alt="" width="68" height="68" />
              <div>
                <strong>Exclusive Cooperative</strong>
                <span>
                  {release.version ? `Version ${release.version} · ` : ""}Official
                  Android app
                </span>
              </div>
            </div>

            <h1>Cooperative access, right in your pocket.</h1>
            <p className="download-lead">
              Access your Exclusive Cooperative account on your Android phone,
              with membership, savings, loans, and account tools in one place.
            </p>

            {downloads !== null && (
              <p className="download-count">
                <FaDownload aria-hidden="true" />
                <span>
                  <strong>{downloads.toLocaleString("en-NG")}</strong>{" "}
                  {downloads === 1 ? "download" : "downloads"}
                </span>
              </p>
            )}

            {iphone ? (
              <div className="download-notice">
                <strong>This app file is for Android phones.</strong>
                <p>
                  It will not install on an iPhone or iPad. You can add our
                  website to your home screen instead.
                </p>
                {!isInstalledApp() && (
                  <button
                    type="button"
                    className="download-primary-button"
                    onClick={openInstallHelp}
                  >
                    Show me how
                  </button>
                )}
              </div>
            ) : (
              <>
                {inApp && (
                  <p className="download-warning" role="note">
                    You opened this inside another app, so the download may not
                    start. Open the menu and choose{" "}
                    <strong>Open in Chrome</strong> or{" "}
                    <strong>Open in browser</strong>.
                  </p>
                )}
                <a className="download-primary-button" href={release.url}>
                  <FaDownload aria-hidden="true" />
                  Download for Android
                </a>
                <p className="download-version-note">
                  App file (APK) · Large download, {APP_SIZE}. Wi-Fi is best if
                  your data is limited.
                </p>
                {!android && (
                  <p className="download-version-note">
                    Using a computer? Open this page on your Android phone to
                    install the app.
                  </p>
                )}
              </>
            )}
          </div>

          <div className="download-phone-card" aria-label="App features">
            <div className="download-phone-top">
              <img className="download-app-mark" src="/logo.png" alt="" />
              <div>
                <span className="download-phone-eyebrow">EXCLUSIVE</span>
                <strong>Cooperative</strong>
              </div>
            </div>
            <div className="download-feature-row">
              <span className="download-feature-icon"><FaCheckCircle /></span>
              <div><strong>Membership</strong><span>Keep your account close</span></div>
            </div>
            <div className="download-feature-row">
              <span className="download-feature-icon"><FaCheckCircle /></span>
              <div><strong>Savings & contributions</strong><span>Review your cooperative activity</span></div>
            </div>
            <div className="download-feature-row">
              <span className="download-feature-icon"><FaCheckCircle /></span>
              <div><strong>Loans & verification</strong><span>Follow your application securely</span></div>
            </div>
            <div className="download-phone-footer">
              <FaAndroid aria-hidden="true" />
              <span>Designed for Android</span>
            </div>
          </div>
        </div>
      </section>

      {release.notes.length > 0 && (
        <section className="download-whats-new">
          <h2>What&apos;s new in version {release.version}</h2>
          <ul>
            {release.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="download-instructions">
        <div className="download-section-heading">
          <span>GET STARTED</span>
          <h2>How to install the app</h2>
          <p>
            Follow these steps on your Android phone. The exact words may be a
            little different on your phone.
          </p>
        </div>
        <div className="download-steps">
          <article className="download-step">
            <span className="download-step-number">01</span>
            <h3>Download the file</h3>
            <p>
              Tap <strong>Download for Android</strong>. Your browser may warn
              you about app files. Check that you came from this website, then
              choose to download. Wait until it finishes.
            </p>
          </article>
          <article className="download-step">
            <span className="download-step-number">02</span>
            <h3>Open and install</h3>
            <p>
              Open the downloaded file. If your phone asks, allow your browser to
              install apps, then tap <strong>Install</strong>. You can switch
              that permission off again afterwards.
            </p>
          </article>
          <article className="download-step">
            <span className="download-step-number">03</span>
            <h3>Sign in</h3>
            <p>Open Exclusive Cooperative and sign in with your account.</p>
          </article>
        </div>
        <p className="download-update-tip">
          <strong>Already have the app?</strong> Install the new file over the old
          one. You do not need to remove the old app first. If your phone says the
          app was not installed, contact us before removing anything.
        </p>
      </section>

      <section className="download-safety">
        <div className="download-safety-icon"><FaShieldAlt aria-hidden="true" /></div>
        <div>
          <h2>Download safely</h2>
          <p>
            Install only releases linked from this website. Never share your
            password, PIN, or verification codes with anyone. For help, contact
            the cooperative using the details on our <Link to="/contact">Contact page</Link>.
          </p>
        </div>
      </section>
    </main>
  );
}

export default DownloadApp;

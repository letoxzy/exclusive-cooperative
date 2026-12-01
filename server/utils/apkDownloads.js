// How many times the Android app file has been downloaded.
//
// GitHub counts every download of a release file, including people who use the
// direct link, so we read its number instead of counting button taps. The total
// covers the .apk files of all releases: deleting an old release (or replacing
// its file) removes that release's downloads from the total.
//
// Optional on Render: APK_DOWNLOADS_REPO=owner/repository (must be public).

const DEFAULT_REPO = "letoxzy/cooperative-app-downloads";
const FRESH_MS = 10 * 60 * 1000; // ask GitHub at most every 10 minutes
const RETRY_MS = 2 * 60 * 1000; // after a failure, wait before asking again
const TIMEOUT_MS = 8000;
const PER_PAGE = 100;
const MAX_PAGES = 5;

export function createDownloadCounter({ fetchImpl = (...args) => fetch(...args), now = Date.now } = {}) {
  let count = null; // last number GitHub gave us
  let nextCheck = 0;
  let pending = null;

  async function readFromGitHub() {
    const repo = process.env.APK_DOWNLOADS_REPO || DEFAULT_REPO;
    let total = 0;
    for (let page = 1; page <= MAX_PAGES; page++) {
      const response = await fetchImpl(
        `https://api.github.com/repos/${repo}/releases?per_page=${PER_PAGE}&page=${page}`,
        {
          headers: { Accept: "application/vnd.github+json", "User-Agent": "exclusive-cooperative" },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
      if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
      const releases = await response.json();
      if (!Array.isArray(releases)) throw new Error("Unexpected answer from GitHub");

      for (const release of releases) {
        if (release.draft) continue;
        for (const asset of release.assets || []) {
          if (/\.apk$/i.test(asset.name || "")) total += Number(asset.download_count) || 0;
        }
      }
      if (releases.length < PER_PAGE) break;
    }
    return total;
  }

  return async function getDownloadCount() {
    if (now() < nextCheck) return count;
    // Many visitors at once share one request to GitHub.
    pending ??= readFromGitHub()
      .then((total) => {
        count = total;
        nextCheck = now() + FRESH_MS;
      })
      .catch((error) => {
        console.error("[APK DOWNLOADS]", error.message);
        nextCheck = now() + RETRY_MS; // keep showing the last good number
      })
      .finally(() => {
        pending = null;
      });
    await pending;
    return count;
  };
}

const getDownloadCount = createDownloadCounter();

// GET /api/app-downloads (public). "count" is null when it is not known.
export const appDownloadsHandler = async (req, res) => {
  const count = await getDownloadCount();
  res.set("Cache-Control", "no-store");
  res.json({ count });
};

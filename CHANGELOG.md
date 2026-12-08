# Changelog

All notable changes to LeetCode Coach Extension will be documented in this file.

## [0.2.0] — Unreleased

A rewrite of the whole extension, focused on a calmer practice flow and on correctness. Existing progress is migrated automatically on update (storage schema v1 → v2).

### Changed
- **New panel on problem pages.** The card now runs in the content script's isolated world, rendered in a Shadow DOM, instead of a `<script>` injected into LeetCode's page. The panel can be dragged by its header and resized from any edge or corner. It remembers its position and size, follows LeetCode's light/dark theme, and follows LeetCode's in-app navigation between problems. The launcher can be dragged up and down, and shows whether the problem is scheduled or due today.
- **Redesigned review card.** A "think first" start screen, then 理解題目 / 提示 / 解答 tabs. Before the first hint and the solution, the card asks you to confirm inside the card instead of in a native `confirm()` dialog; this can be turned off. Hints are shown one at a time with previous/next. Each of the five scores is described and shows the interval it would schedule. After you submit, the card shows the next review date and offers undo. The card shows a friendly state when there is no tutorial, when loading fails, or when the extension was updated.
- **Rebuilt pages, sharing one light/dark theme:**
  - **Overview:** today's review, a suggested new problem, streak and stats, an activity heatmap, and pattern proficiency.
  - **Toolbar popup:** a compact version of the overview.
  - **Review sessions:** today, mistakes, review ahead, or a hand-picked list, with a summary at the end.
  - **Problem list:** includes untried problems from the content repo, with filters, sorting, and state kept in the URL.
  - **Settings:** changes save automatically.
- The separate mistakes page is now a view of the problem list (`all-problems.html?view=mistakes`).
- **The daily review cap is now per day.** Reviews already done today count toward it; first attempts at new problems do not. When the cap is used up, the overview says how many problems are still due and offers to keep going.

### Added
- **C++ syntax highlighting** for code blocks marked `language-cpp`, next to the existing Python highlighting. The content repo now writes all code in C++. Template brackets, function definitions, preprocessor lines and raw strings are recognised; a variable built with `(…)`, as in `vector<int> dp(n);`, is not mistaken for a function.
- **Keyboard shortcuts:**
  - `Alt+Shift+L` toggles the panel and `Alt+Shift+K` opens the popup.
  - Inside the card: `E`/`H`/`A` open the tabs, `←`/`→` move between hints, `1`–`5` pick a score, `Enter` submits, `Z` undoes and `S` skips.
- **Undo** for the last rating. It never discards a rating saved afterwards in another tab.
- **Rating problems without a tutorial.** Problems the content repo does not cover yet can still be rated and scheduled.
- **New settings:**
  - Theme, launcher visibility, confirm-before-reveal, and hiding pattern tags.
  - A content source can be tested before it is applied. It accepts `owner/repo`, GitHub URLs or raw URLs, and asks for host permission only when needed.
  - Clear the content cache.
  - Import a backup by merging or replacing.
  - Clear all progress.
- **Options page and first-run help.** An Options entry (right-click the toolbar icon) and a short welcome guide on first install.
- **Developer tooling:**
  - `npm run check`: manifest, syntax, page references, import paths, and MV3 CSP rules.
  - `npm run dev`: a local server for the card playground and the browser tests.
  - Browser tests for the HTML sanitizer.
  - 82 unit tests, up from 23.

### Fixed
- Dates used UTC, so in Taiwan the day changed at 08:00 instead of midnight. Dates are now local.
- A first 5 (熟練) was scheduled 8 days out, the interval for a 4, instead of 21.
- Mistakes came back in the same day's queue after being reviewed. A problem rated today is no longer due again until tomorrow.
- When more problems were due than the daily cap, a random subset was chosen. The most urgent are now kept: mistakes first, then the most overdue.
- The panel did not appear when you reached a problem through LeetCode's in-app navigation, for example from the problem list, because the content script only matched `/problems/*` page loads.
- Clicking the 提示 tab again skipped ahead to the next unseen hint. This revealed more than you asked for and lowered the auto-estimated score.
- After the extension was updated or reloaded, open LeetCode tabs failed silently. They now say to reload the page.
- The "auto-score" setting had no effect.
- The content cache was not keyed by content source, so switching sources kept serving the old content for up to a day. A problem that was missing stayed "missing" for 24 hours after it was added; it now rechecks after 30 minutes.
- Submitting a rating fetched the problem's metadata again.
- Importing a backup replaced all progress without validating the records. Imports are now validated and can be merged. A backup's content source is applied only if this browser already has access to it.
- Rating a problem twice on the same day, for example on LeetCode and again in review mode, counted as two days. The interval doubled again, and two quick low scores made the problem a mistake. Only the day's last rating counts now.
- Content requests had no timeout, so a stalled connection left the card loading indefinitely. They now give up after 12 seconds and fall back to the cached copy when there is one.
- Navigation fixes:
  - The "back" links used `history.back()`, which did nothing in a freshly opened tab.
  - 「複習所有錯題」 started the regular daily queue instead of the mistakes.
  - The 「本週」 tile counted ratings from the last seven days but was labelled as problems this week.
- Skipping during the short delay after a submit in review mode could skip an extra problem.
- The toolbar badge could stay up to an hour stale after midnight and ignored changes to the daily cap.
- Release workflow: the rolling `main-snapshot` prerelease kept old assets and an old commit. Release zips are now byte-for-byte reproducible.

### Security
- Tutorial HTML is sanitised with an allowlist before it is displayed. Scripts, event handlers, `javascript:` URLs, remote resources and unscoped styles are removed, and `<style>` blocks are confined to the content area.
- The extension no longer runs code in LeetCode's page context. Storage writes go through the service worker, which only accepts messages from the extension itself.

### Removed
- `src/content/injector.js` and `injector.css` (replaced by `src/content/`), `mistakes.html`/`mistakes.js`, and `list-shared.css`.
- The unused storage keys `behavior_log_pending`, `stats_cache` and the old `cache_*` entries are deleted on update.

## [0.1.2] — 2026-04-26

### Fixed
- **Hints / Solution buttons silently unresponsive on subsequent clicks**: the previous fix attached per-button click listeners after each render, but DOM mutations during view swaps could still leave a partially-broken state. Replaced the entire listener strategy with a **single delegated click handler at the shadow root**, attached once in `connectedCallback`. Standard event-delegation pattern — all clicks bubble to the shadow root regardless of which subtree is currently rendered. Verified end-to-end on real leetcode.com via Playwright: 提示, 解答, hint prev/next, pattern toggle, all action buttons fire correctly.
- **Card jumping up and down when content swaps**: the floating panel was anchored to `bottom: 60px`, so when content height changed, the top of the card moved (header + stage buttons appeared to jump). Restructured to a **stable-size flex column**: `:host` and `.root` are flex columns; `.header / .stages / .hint-nav / .rating / .actions / .footer-meta` are `flex: 0 0 auto` (fixed); only `.content-area` is `flex: 1` with internal `overflow-y: auto`. The injection panel `.lcc-content` got `position: fixed` with `height: min(640px, calc(100vh - 120px))`. Verified: header position is **0 px of movement across 4 content transitions** (vs ~200+ px before).

### Added
- **「📚 開啟複習模式」link inside the review-card** when the card is shown on a leetcode.com problem page. One click opens the dashboard's review-mode in a new tab. Card emits `open-review-mode` event; `injector.js` sends a message to `background.js` which calls `chrome.tabs.create()` — this is required because Arc, Brave, Edge strict mode and some Chrome adblockers block `window.open(chrome-extension://...)` from a content script with `ERR_BLOCKED_BY_CLIENT`. Routing through the service worker bypasses this client-side blocking. Verified on real Chromium with the unpacked extension on real leetcode.com — new tab opens, review-mode page renders cleanly.
- **Pattern tags hidden by default** in the card header. Replaced the always-visible pattern badges with a dashed `🏷️ 顯示 pattern` toggle button that reveals them on click. Difficulty badge stays visible (it's not a spoiler). Avoids accidentally giving away the algorithm pattern before the user has thought about the problem.

## [0.1.1] — 2026-04-26

### Fixed
- **Release zip layout**: files now sit at the **zip root** (instead of being nested under an inner `leetcode-coach-extension/` folder). When users extracted v0.1.0 with Windows Explorer or macOS Finder, the OS already created a wrapper folder named after the zip, causing a double-nested structure (`leetcode-coach-extension-v0.1.0/leetcode-coach-extension/manifest.json`). Pointing Chrome's "Load unpacked" at the outer folder failed with **"資訊清單檔案遺失或無法讀取"**. v0.1.1 produces a single-level layout that "just works" with stock OS extraction tools.
- CI smoke test now simulates OS-default extraction and asserts `manifest.json` lives at the root of the extract folder, plus rejects any double-nesting regression.

### Changed
- README install instructions clarified, plus a new troubleshooting note for the manifest-missing error.

## [0.1.0] — 2026-04-26

### Added
- Initial release.
- `<review-card>` Web Component with three-stage content (explanation / hints / solution) and 5-level scoring.
- LeetCode content-script injection on `leetcode.com/problems/*`.
- Dashboard with stats, 30-day heatmap, and pattern proficiency.
- Review-mode for queued daily review.
- All-problems list, mistakes book, settings page (with import/export).
- Spaced repetition scheduler (1/2/4/8/21-day base intervals with exponential growth on streaks).
- Auto-score estimation from behavior log.
- Background service worker with daily badge update.
- Build script (zero-dep zipping, deterministic output).
- CI/CD: tests, syntax check, build smoke, release zip with SHA-256, rolling `main-snapshot` prerelease.

### Known issue (fixed in 0.1.1)
- Zip extracted to a double-nested structure on Windows / macOS default extractors.

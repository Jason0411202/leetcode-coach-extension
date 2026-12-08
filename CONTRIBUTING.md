# Contributing

歡迎貢獻！開 PR 前請先讀完這份文件。

## 設計原則

1. **單一核心元件**：`ReviewCard`（`src/components/review-card.js`）同時用在 LeetCode 面板和複習中心。新功能優先擴充它，而不是另外做一套 UI。
2. **送出才寫入**：使用者看了哪些內容只記在卡片狀態裡，按「送出」才寫入儲存；跳過、關閉都不寫。
3. **Schema 版本化**：改動儲存的資料結構時，要調高 `src/lib/storage.js` 的 `SCHEMA_VERSION`，在 `migrate()` 加上遷移，並確認 `parseBackup()` 還能讀舊版備份。
4. **優雅降級**：沒有教學、載入失敗、擴充功能被重新載入時，都要顯示看得懂、能繼續操作的畫面，不能直接壞掉。
5. **題庫內容不可信**：題庫的 HTML 一律經過 `sanitizeHtml()`（`src/lib/sanitize.js`）才能顯示；其他字串放進 HTML 前用 `escapeHtml()`。
6. **不收集任何資料**：沒有後端、telemetry、analytics。「把錯誤回報到某個服務」之類的提案不會被接受。

## 開發流程

需要 Node.js 22 以上，沒有相依套件，不用 `npm install`。

```bash
git checkout -b feature/your-feature

npm run dev      # http://localhost:5173/test/test-card.html 可以直接操作卡片（假資料）
npm test         # 單元測試
npm run check    # 靜態檢查（manifest、語法、頁面、import 路徑、CSP）
npm run build    # 檢查 + 建置 dist/ 與 zip
```

在 `chrome://extensions` 用「載入未封裝項目」載入 repo 根目錄（或 `dist/leetcode-coach-extension/`）。改完程式後：

- **擴充功能頁面**（`src/dashboard/`）：重新整理該頁即可
- **service worker、content script**：在 `chrome://extensions` 按重新載入 ⟳，再重新整理 LeetCode 分頁

## 架構重點

- **Content script 是 ES module**：`src/content/loader.js`（一般 script）用 `import()` 載入 `main.js`。從 content script 載入的模組都必須在 `manifest.json` 的 `web_accessible_resources`（`src/content/*`、`src/components/*`、`src/lib/*`）裡，`npm run check` 會檢查。
- **寫入的路徑**：擴充功能頁面直接呼叫 `src/lib/storage.js`；content script 可以直接讀 `chrome.storage.local`，但寫入一定要送訊息給 service worker（`src/background.js`），由它呼叫 `storage.js`。`storage.js` 用 Web Locks 避免同時寫入互相覆蓋，而 Web Locks 依 origin 區分，content script 跑在 leetcode.com 的 origin，跟擴充功能頁面拿不到同一把鎖。
- **日期**：一律用 `src/lib/dates.js` 的本地日期（`YYYY-MM-DD`），不要用 `toISOString().slice(0, 10)`，那是 UTC 日期。
- **主題色**：`src/lib/theme-tokens.js`（卡片用）和 `src/dashboard/common.css`（頁面用）的色票必須一致，有測試會檢查。
- **MV3 CSP**：HTML 裡不能有 inline `<script>` 或 `onclick` 這類屬性，`npm run check` 會檢查。

## 不要

- ❌ 引入框架或任何執行期相依套件（React、Vue、jQuery 等），維持 vanilla JS
- ❌ 繞過 `src/lib/storage.js` 直接寫 `chrome.storage`
- ❌ 把沒經過 `sanitizeHtml()` 的題庫 HTML 放進 DOM
- ❌ 加入任何外部追蹤、analytics 或第三方 CDN
- ❌ 加入自動雲端同步：個人資料只留在本機是核心承諾

## 要

- ✅ PR 描述說清楚「為什麼」，或對應一個 issue
- ✅ 改純函式時加單元測試（`test/*.test.mjs`）；需要 `chrome.storage` 的測試用 `test/helpers/chrome-mock.mjs`
- ✅ 改 `src/lib/sanitize.js` 時，`npm run dev` 後開 `/test/sanitize-browser.html`，確認全部通過
- ✅ 有視覺改動時，在 PR 附上淺色和深色模式的前後截圖
- ✅ commit message 用 conventional 格式：`feat:`、`fix:`、`refactor:`、`docs:`、`test:`、`chore:`

## Release 流程（維護者）

1. 把 `manifest.json` 和 `package.json` 的 `version` 改成新版本（`npm run check` 會檢查兩者一致）
2. 在 `CHANGELOG.md` 寫好這個版本的內容
3. commit、打 tag、push：

   ```bash
   git commit -am "chore: release v0.2.1"
   git tag v0.2.1
   git push origin main v0.2.1
   ```

4. GitHub Actions 會確認 tag 和 `manifest.json` 的版本一致，然後建立 Release，附上 zip 與 SHA-256

push 到 `main` 時，`main-snapshot` 預先發行版也會自動更新。

## 回報 Bug

開 issue，附上：

- Chrome 版本、作業系統
- 擴充功能版本（`chrome://extensions` 可以看到）
- 重現步驟
- console 的錯誤訊息：題目頁的問題看該頁的 DevTools（F12）；擴充功能頁面的問題看那一頁的 DevTools；背景的問題在 `chrome://extensions` 點「service worker」

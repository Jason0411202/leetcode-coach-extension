# LeetCode Coach — Chrome 擴充功能

在 LeetCode 題目頁旁邊開一張中文教學卡片，用「先想 → 提示 → 解答 → 自評」的節奏練題；評完分，系統用間隔重複（spaced repetition）幫你排好下次複習的日子。

- **題目頁的教學面板**：理解題目、由淺入深的提示、完整解答，看提示或解答前會先確認，避免被劇透
- **自評 1–5 分，自動排複習**：連續答得好，間隔會越拉越長；不想評分也可以直接送出，系統依你看過的內容推估
- **錯題本**：連續兩天低分自動列入，每天都會出現，直到你答好為止
- **複習中心**：今日複習、只練錯題、提前複習，全程鍵盤操作
- **學習總覽**：連續練習天數、練習熱度圖、各 pattern 的熟練度
- **跟隨 LeetCode 的深淺色主題**，面板可拖曳、可調整大小，位置會記住
- **不收集任何資料**：紀錄只存在你的瀏覽器裡，唯一的網路連線是下載教學內容

教學內容來自 [leetcode-coach-content](https://github.com/Jason0411202/leetcode-coach-content)，每天自動新增 LeetCode 每日一題。

## 安裝

需要 Chrome 120 以上（Edge、Brave、Arc 等 Chromium 瀏覽器也可以）。

### 從 Releases 下載（推薦）

1. 到 [Releases 頁面](https://github.com/Jason0411202/leetcode-coach-extension/releases) 下載最新的 `leetcode-coach-extension-v*.zip`
2. 解壓縮：Windows 按右鍵 →「解壓縮全部」，macOS 雙擊。打開解壓出來的資料夾，應該**直接**看到 `manifest.json`、`icons/`、`src/`
3. Chrome 開啟 `chrome://extensions`，打開右上角的「**開發人員模式**」
4. 按「**載入未封裝項目**」，選擇步驟 2 的資料夾

完成後打開任一 [LeetCode 題目](https://leetcode.com/problems/two-sum/)，右下角會出現藍色的 Coach 按鈕。

> **看到「資訊清單檔案遺失或無法讀取」？** 代表選錯資料夾了。有些解壓縮工具（例如 7-Zip）會多包一層資料夾，請往裡面找，選**直接包含 `manifest.json`** 的那一層。

想用 `main` 分支的最新版本，可以下載 [`main-snapshot`](https://github.com/Jason0411202/leetcode-coach-extension/releases/tag/main-snapshot) 預先發行版。

### 更新到新版

把新版解壓縮到**同一個資料夾**覆蓋舊檔，再到 `chrome://extensions` 按擴充功能上的重新載入 ⟳。練習紀錄存在瀏覽器裡，不會因為更新而消失。已經開著的 LeetCode 分頁重新整理一次即可。

### 從原始碼建置

需要 Node.js 22 以上，不需要 `npm install`（沒有任何相依套件）。

```bash
git clone https://github.com/Jason0411202/leetcode-coach-extension.git
cd leetcode-coach-extension
npm run build    # 產生 dist/leetcode-coach-extension/ 與 zip
```

在 `chrome://extensions` 載入 `dist/leetcode-coach-extension/`。開發時也可以直接載入 repo 根目錄，改完程式按重新載入 ⟳ 就好。

## 使用方式

### 在題目頁練習

1. 打開 LeetCode 題目頁，按右下角的 **Coach 按鈕**（或 <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd>）展開面板。按鈕上的小圓點表示這題已在複習排程中，或今天要複習。
2. **先自己想**。卡住了再依序打開「🔍 理解題目 → 💡 提示 → ✅ 解答」，提示會一個一個給。
3. 做完之後**自評 1–5 分**，按「送出」。不選分數直接送出時，會依你看過的內容推估分數。
4. 送出後會顯示下次複習的日期；按錯了可以按「復原」。

面板可以拖曳標題列移動、拖曳邊緣或角落調整大小，按 <kbd>Esc</kbd> 收起。題庫還沒有教學的題目也能評分，一樣會排進複習。

### 每天複習

- **工具列圖示**上的數字是今天要複習的題數。點圖示可以看今日複習、推薦新題和學習統計。
- 按「**開始複習**」進入複習中心，一題接一題複習。也可以選「只練錯題」或「提前複習」。
- **題目**頁列出你練過的題目和題庫中所有有教學的題目，可以依狀態、難度、pattern 篩選與排序；篩選後按「複習這 N 題」就能只複習這些題目。

### 快捷鍵

| 按鍵 | 功能 |
| --- | --- |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>K</kbd> | 開啟 LeetCode Coach 視窗（工具列圖示） |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>L</kbd> | 在 LeetCode 題目頁開關面板 |
| <kbd>E</kbd> / <kbd>H</kbd> / <kbd>A</kbd> | 理解題目／提示（再按一次看下一個）／解答 |
| <kbd>←</kbd> <kbd>→</kbd> | 上一個／下一個提示 |
| <kbd>1</kbd>–<kbd>5</kbd> | 選擇分數 |
| <kbd>Enter</kbd> | 送出選好的分數；送出後再按一次，前往下一題（複習中心）或收起面板（題目頁） |
| <kbd>Z</kbd> | 復原剛剛的評分 |
| <kbd>S</kbd> | 跳過這題，不記錄（複習中心） |
| <kbd>Esc</kbd> | 收起面板（LeetCode 題目頁） |

前兩個快捷鍵可以在 `chrome://extensions/shortcuts` 修改。

## 評分與複習排程

| 分數 | 意思 | 下次複習 |
| --- | --- | --- |
| 1 不會 | 完全沒頭緒，看了解答也還不太懂 | 1 天後 |
| 2 看懂 | 自己想不出來，看完解答才懂 | 2 天後 |
| 3 半會 | 有方向，但需要提示才寫得出來 | 4 天後 |
| 4 會 | 不靠提示，自己寫出來了 | 8 天後 |
| 5 熟練 | 很快寫出最佳解，非常熟練 | 21 天後 |

- **越熟越少出現**：連續 *n* 天拿到 4 分以上，間隔變成上表的 2<sup>n−1</sup> 倍，最長 180 天。
- **同一天評分多次**：只算當天最後一次。在題目頁評過分、又在複習中心評一次，不會讓間隔多翻一倍。
- **自動推估**：沒選分數就送出時，看過解答或 3 個以上提示算 2 分，看過提示算 3 分，只看理解題目算 4 分，什麼都沒看算 5 分。推估的分數比較不可靠，所以複習間隔打 7 折（至少 1 天）。可以在設定中關閉。
- **錯題本**：最近兩天的評分都在 2 分以下的題目。錯題每天都會排進今日複習，直到你答好為止。
- **今日複習**：包含到期的題目和錯題，今天已經評過分的不會重複出現。每日上限（預設 20 題）是一天最多複習幾題，第一次練的新題不算；到期的題目超過上限時，先排錯題和逾期最久的，其餘明天再排，想多練也可以選擇現在繼續。

## 設定

點工具列視窗右上角的設定圖示，或在工具列的擴充功能圖示上按右鍵 →「選項」。變更會自動儲存。

- **練習與複習**：每日複習上限、自動推估分數、看提示／解答前先確認、預設隱藏 pattern 標籤
- **外觀與操作**：主題（自動／淺色／深色）、是否在題目頁顯示 Coach 按鈕
- **內容來源**：改用自己 fork 的題庫（填 `owner/repo`、GitHub 網址或 raw 網址都可以），可以先測試再套用；清除內容快取
- **資料與備份**：匯出／匯入備份（可合併或取代）、清除所有練習紀錄

## 內容來源

預設從 `https://raw.githubusercontent.com/Jason0411202/leetcode-coach-content/main` 讀取題庫，內容快取 24 小時。題目的資料格式請見 [leetcode-coach-content](https://github.com/Jason0411202/leetcode-coach-content)。

教學內容在顯示前會經過白名單過濾（移除 script、事件屬性、外部資源等），並放在 Shadow DOM 裡，不會影響 LeetCode 頁面本身。

## 隱私

- 沒有後端、沒有 telemetry、沒有分析追蹤
- 唯一的網路連線：從題庫網址下載教學內容
- 評分、複習排程和設定都存在這台電腦的 `chrome.storage.local`，不會同步到雲端。換電腦前請在設定中匯出備份
- 權限：`storage`（存紀錄）、`alarms`（每天更新圖示上的數字）、讀取 `raw.githubusercontent.com`（下載題庫）。改用其他網址的題庫時，才會另外請求那個網站的權限

## 開發

需要 Node.js 22 以上，沒有相依套件。

```bash
npm test             # 單元測試（node --test）
npm run check        # 靜態檢查：manifest、語法、頁面、import 路徑、CSP
npm run build        # 檢查 + 產生 dist/leetcode-coach-extension/ 與可重現的 zip
npm run dev          # 本機伺服器 http://localhost:5173
```

`npm run dev` 之後可以開這兩個頁面：

- `/test/test-card.html`：不用安裝擴充功能，直接操作教學卡片（使用假資料）
- `/test/sanitize-browser.html`：在真的瀏覽器裡跑 HTML 過濾器的測試

```
src/
├── background.js            service worker：寫入儲存、工具列數字、開啟頁面
├── content/                 LeetCode 題目頁
│   ├── loader.js            content script，載入 main.js（ES module）
│   ├── main.js              Coach 按鈕與面板：拖曳、調整大小、跟隨換頁與主題
│   ├── bridge.js            透過 service worker 讀寫資料
│   ├── geometry.js          面板位置與大小的計算
│   └── panel.css.js
├── components/
│   ├── review-card.js       教學卡片（題目頁與複習中心共用）
│   ├── review-card.css.js
│   └── icons.js
├── dashboard/               擴充功能頁面
│   ├── popup.html           工具列視窗
│   ├── dashboard.*          學習總覽
│   ├── review-mode.*        複習中心
│   ├── all-problems.*       題目列表
│   ├── settings.*           設定
│   └── common.*             共用樣式與工具
└── lib/
    ├── scheduler.js         間隔重複排程（純函式）
    ├── auto-score.js        自動推估分數
    ├── storage.js           資料讀寫、遷移、備份
    ├── content-fetcher.js   下載題庫與快取
    ├── sanitize.js          教學內容的 HTML 白名單過濾
    └── …
```

更多開發說明請見 [CONTRIBUTING.md](CONTRIBUTING.md)。

## CI／發佈

- **Pull request 與非 `main` 分支**：跑單元測試、靜態檢查、語法檢查，建置兩次確認 zip 完全相同，再檢查 zip 的內容
- **push 到 `main`**：同上，並更新 [`main-snapshot`](https://github.com/Jason0411202/leetcode-coach-extension/releases/tag/main-snapshot) 預先發行版
- **push `v*.*.*` tag**：同上，tag 必須和 `manifest.json` 的版本相同，然後建立正式 Release，附上 zip 與 SHA-256

## 授權

MIT，詳見 [LICENSE](LICENSE)。

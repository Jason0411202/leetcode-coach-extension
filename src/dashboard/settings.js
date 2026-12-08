/**
 * Settings page. Toggles and selects save immediately; the content source
 * is tested before it is applied (and asks for host access when needed).
 */
import { $, $$, confirmDialog, escapeHtml, initPage, onStorageChange, openDialog, toast } from './common.js';
import {
  DEFAULT_CONTENT_REPO_URL,
  DEFAULT_ISSUE_REPO,
  clearAllProblems,
  exportAll,
  getAllProblems,
  getSettings,
  importBackup,
  parseBackup,
  restoreAllProblems,
  updateSettings
} from '../lib/storage.js';
import { clearContentCache, isValidManifest, joinUrl } from '../lib/content-fetcher.js';
import { hostPermissionFor, normalizeRepoUrl } from '../lib/repo-url.js';
import { MAX_DAILY_CAP } from '../lib/scheduler.js';
import { todayDateString } from '../lib/dates.js';

const COMMAND_LABELS = {
  _execute_action: '開啟工具列視窗',
  'toggle-panel': '在 LeetCode 開關 Coach 面板'
};
const ISSUE_REPO_RE = /^[\w.-]+\/[\w.-]+$/;

let settings = null;
let tested = { url: '', ok: false };

async function main() {
  settings = await initPage();
  $('#version').textContent = `v${chrome.runtime.getManifest().version}`;
  fillForm();
  bindPractice();
  bindContent();
  bindData();
  renderShortcuts();
  renderDataSummary();
  onStorageChange(['settings'], async () => {
    settings = await getSettings();
    fillForm();
  });
  onStorageChange(['problems'], renderDataSummary);
}

function fillForm() {
  for (const input of $$('input[data-bool]')) input.checked = Boolean(settings[input.dataset.bool]);
  $('#theme').value = settings.theme;
  if (document.activeElement !== $('#daily-cap')) $('#daily-cap').value = String(settings.daily_review_cap);
  $('#current-url').textContent = settings.content_repo_url;
  $('#reset-url').hidden = settings.content_repo_url === DEFAULT_CONTENT_REPO_URL;
  const urlInput = $('#content-url');
  if (!urlInput.dataset.dirty) urlInput.value = settings.content_repo_url;
  if (document.activeElement !== $('#issue-repo')) $('#issue-repo').value = settings.github_repo_for_issues;
  updateApplyButton();
}

async function save(patch, message = '已儲存') {
  try {
    settings = await updateSettings(patch);
    toast(message);
  } catch (err) {
    toast(`儲存失敗：${err?.message || err}`, { type: 'error' });
  }
}

// ---------------------------------------------------------------- practice

function bindPractice() {
  for (const input of $$('input[data-bool]')) {
    input.addEventListener('change', () => save({ [input.dataset.bool]: input.checked }));
  }
  $('#theme').addEventListener('change', e => save({ theme: e.target.value }));

  const cap = $('#daily-cap');
  cap.addEventListener('change', () => {
    const n = Number(cap.value);
    if (!Number.isInteger(n) || n < 1 || n > MAX_DAILY_CAP) {
      cap.setAttribute('aria-invalid', 'true');
      toast(`請輸入 1–${MAX_DAILY_CAP} 之間的整數`, { type: 'error' });
      return;
    }
    cap.removeAttribute('aria-invalid');
    if (n !== settings.daily_review_cap) save({ daily_review_cap: n });
  });
  cap.addEventListener('keydown', e => {
    if (e.key === 'Enter') cap.blur();
  });

  $('#edit-shortcuts').addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }));
}

async function renderShortcuts() {
  const commands = await chrome.commands.getAll();
  $('#shortcuts').innerHTML = commands
    .filter(c => COMMAND_LABELS[c.name])
    .map(c => `<li><span>${escapeHtml(COMMAND_LABELS[c.name])}</span>${c.shortcut
      ? c.shortcut.split('+').map(k => `<kbd>${escapeHtml(k)}</kbd>`).join('+')
      : '<span class="muted">未設定</span>'}</li>`)
    .join('');
}

// ----------------------------------------------------------------- content

function setStatus(kind, text) {
  const el = $('#url-status');
  el.className = `status ${kind}`;
  el.textContent = text;
}

function updateApplyButton() {
  const parsed = normalizeRepoUrl($('#content-url').value);
  $('#apply-url').disabled = !parsed.ok || parsed.url === settings.content_repo_url;
}

/** Ask for access to a non-GitHub host. Must run inside the click handler. */
async function ensureAccess(url) {
  const origin = hostPermissionFor(url);
  if (!origin) return true;
  try {
    return await chrome.permissions.request({ origins: [origin] });
  } catch {
    return false;
  }
}

async function testSource(url) {
  let res;
  try {
    res = await fetch(joinUrl(url, 'manifest.json'), { cache: 'no-cache' });
  } catch {
    return { ok: false, message: '無法連線，請確認網址與網路' };
  }
  if (res.status === 404) return { ok: false, message: '找不到 manifest.json，這個網址可能不是題庫的根目錄' };
  if (!res.ok) return { ok: false, message: `伺服器回應 HTTP ${res.status}` };
  let data;
  try {
    data = await res.json();
  } catch {
    return { ok: false, message: 'manifest.json 不是有效的 JSON' };
  }
  if (!isValidManifest(data)) return { ok: false, message: 'manifest.json 格式不符' };
  const updated = typeof data.updated_at === 'string' ? `，更新於 ${data.updated_at.slice(0, 10)}` : '';
  return { ok: true, message: `連線成功：找到 ${data.problems.length} 題${updated}` };
}

async function runTest(parsed) {
  if (!(await ensureAccess(parsed.url))) {
    setStatus('error', '需要允許存取這個網站才能讀取題庫');
    return false;
  }
  setStatus('pending', '測試中…');
  const result = await testSource(parsed.url);
  tested = { url: parsed.url, ok: result.ok };
  setStatus(result.ok ? 'ok' : 'error', `${result.ok ? '✓' : '✕'} ${result.message}`);
  return result.ok;
}

function bindContent() {
  const input = $('#content-url');
  input.addEventListener('input', () => {
    input.dataset.dirty = '1';
    input.removeAttribute('aria-invalid');
    tested = { url: '', ok: false };
    setStatus('', '');
    updateApplyButton();
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') $('#test-url').click();
  });

  $('#test-url').addEventListener('click', async () => {
    const parsed = normalizeRepoUrl(input.value);
    if (!parsed.ok) {
      input.setAttribute('aria-invalid', 'true');
      setStatus('error', parsed.error);
      return;
    }
    if (parsed.url !== input.value.trim()) input.value = parsed.url;
    await runTest(parsed);
  });

  $('#apply-url').addEventListener('click', async () => {
    const parsed = normalizeRepoUrl(input.value);
    if (!parsed.ok) {
      setStatus('error', parsed.error);
      return;
    }
    const ok = tested.url === parsed.url && tested.ok ? true : await runTest(parsed);
    if (!ok) {
      const force = await confirmDialog({
        title: '無法讀取這個題庫',
        message: '測試沒有通過。仍要套用嗎？套用後若讀不到內容，卡片會顯示「無法載入」。',
        confirmText: '仍要套用'
      });
      if (!force) return;
    }
    await applySource(parsed);
  });

  $('#reset-url').addEventListener('click', () => applySource({ url: DEFAULT_CONTENT_REPO_URL, issueRepo: DEFAULT_ISSUE_REPO }));

  $('#save-issue').addEventListener('click', () => {
    const value = $('#issue-repo').value.trim();
    if (!ISSUE_REPO_RE.test(value)) {
      $('#issue-repo').setAttribute('aria-invalid', 'true');
      toast('請輸入 owner/repo 格式，例如 Jason0411202/leetcode-coach-content', { type: 'error' });
      return;
    }
    $('#issue-repo').removeAttribute('aria-invalid');
    save({ github_repo_for_issues: value });
  });

  $('#clear-cache').addEventListener('click', async () => {
    await clearContentCache();
    toast('已清除內容快取，下次開啟題目會重新下載');
  });
}

async function applySource({ url, issueRepo }) {
  const patch = { content_repo_url: url };
  // Point issue reports at the new repo too, unless the user picked one by hand.
  const previousRepo = normalizeRepoUrl(settings.content_repo_url);
  const issueWasDerived = settings.github_repo_for_issues === DEFAULT_ISSUE_REPO ||
    (previousRepo.ok && previousRepo.issueRepo === settings.github_repo_for_issues);
  if (issueRepo && issueWasDerived) patch.github_repo_for_issues = issueRepo;
  delete $('#content-url').dataset.dirty;
  await save(patch, url === DEFAULT_CONTENT_REPO_URL ? '已恢復預設題庫' : '已套用新的題庫來源');
  fillForm();
}

// -------------------------------------------------------------------- data

async function renderDataSummary() {
  const problems = await getAllProblems();
  const count = Object.keys(problems).length;
  const ratings = Object.values(problems).reduce((n, p) => n + (p.ratings?.length || 0), 0);
  $('#data-summary').textContent = count ? `目前有 ${count} 題、${ratings} 次評分。` : '目前還沒有紀錄。';
  $('#clear-data').disabled = count === 0;
}

function bindData() {
  $('#export').addEventListener('click', async () => {
    const data = await exportAll();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `leetcode-coach-backup-${todayDateString()}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    toast(`已匯出 ${Object.keys(data.problems).length} 題的紀錄`);
  });

  const file = $('#import-file');
  $('#import').addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const chosen = file.files?.[0];
    file.value = '';
    if (chosen) await importFile(chosen);
  });

  $('#clear-data').addEventListener('click', async () => {
    const count = Object.keys(await getAllProblems()).length;
    const ok = await confirmDialog({
      title: '清除所有練習紀錄？',
      message: `會刪除 ${count} 題的評分與複習排程，設定會保留。建議先匯出備份。`,
      confirmText: '全部清除',
      danger: true
    });
    if (!ok) return;
    const removed = await clearAllProblems();
    toast('已清除所有練習紀錄', {
      action: {
        label: '復原',
        onClick: async () => {
          await restoreAllProblems(removed);
          toast('已復原');
        }
      }
    });
  });
}

/**
 * A backup can name a content source this browser has no access to (or one
 * the settings page would not accept). Returns the normalised URL when it can
 * be used as is, or null to keep the current source.
 */
async function usableContentSource(wanted) {
  if (!wanted || wanted === settings.content_repo_url) return settings.content_repo_url;
  const parsed = normalizeRepoUrl(wanted);
  if (!parsed.ok) return null;
  const origin = hostPermissionFor(parsed.url);
  if (!origin) return parsed.url;
  try {
    return (await chrome.permissions.contains({ origins: [origin] })) ? parsed.url : null;
  } catch {
    return null;
  }
}

async function importFile(chosen) {
  let parsed;
  try {
    if (chosen.size > 20 * 1024 * 1024) throw new Error('檔案太大（超過 20 MB）');
    parsed = parseBackup(JSON.parse(await chosen.text()));
  } catch (err) {
    toast(err instanceof SyntaxError ? '這不是有效的 JSON 檔案' : err.message, { type: 'error' });
    return;
  }
  const { summary } = parsed;
  const current = Object.keys(await getAllProblems()).length;
  const info = document.createElement('div');
  info.className = 'import-info';
  info.innerHTML = `
    <ul>
      <li>備份內容：<strong>${summary.problemCount}</strong> 題、${summary.ratingCount} 次評分${summary.exportedAt ? `（${escapeHtml(summary.exportedAt.slice(0, 10))} 匯出）` : ''}</li>
      ${summary.skipped ? `<li class="warn">有 ${summary.skipped} 筆格式錯誤的資料會被略過</li>` : ''}
      <li>目前紀錄：${current} 題</li>
    </ul>
    <p><strong>合併</strong>：保留現有紀錄，加入備份中的評分（重複的會自動略過）。<br>
    <strong>取代</strong>：刪除現有紀錄，完全改用備份${parsed.settings ? '（包含設定）' : ''}。</p>`;
  const choice = await openDialog({
    title: '匯入備份',
    content: info,
    buttons: [
      { value: 'cancel', label: '取消' },
      { value: 'replace', label: '取代', kind: 'danger' },
      { value: 'merge', label: '合併（建議）', kind: 'primary', autofocus: true }
    ]
  });
  if (choice !== 'merge' && choice !== 'replace') return;
  let keptSource = false;
  if (choice === 'replace' && parsed.settings) {
    const usable = await usableContentSource(parsed.settings.content_repo_url);
    keptSource = !usable;
    parsed = { ...parsed, settings: { ...parsed.settings, content_repo_url: usable || settings.content_repo_url } };
  }
  try {
    const result = await importBackup(parsed, { mode: choice });
    const done = choice === 'merge' ? `已合併，現在共有 ${result.problemCount} 題` : `已取代，現在共有 ${result.problemCount} 題`;
    toast(keptSource ? `${done}。備份裡的題庫網址在這個瀏覽器還沒有授權，已保留目前的內容來源。` : done);
  } catch (err) {
    toast(`匯入失敗：${err?.message || err}`, { type: 'error' });
  }
}

main().catch(err => {
  console.error(err);
  toast(`載入失敗：${err?.message || err}`, { type: 'error' });
});

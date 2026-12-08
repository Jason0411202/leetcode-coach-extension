/**
 * Turn whatever the user pastes as "content source" into a raw base URL.
 *
 * Accepted:
 *   owner/repo                                   → raw …/owner/repo/main
 *   https://github.com/owner/repo[.git]          → raw …/owner/repo/main
 *   https://github.com/owner/repo/tree/branch    → raw …/owner/repo/branch
 *   https://raw.githubusercontent.com/o/r/branch[/manifest.json]
 *   any other https:// base URL (and http://localhost for development)
 */

const RAW_HOST = 'raw.githubusercontent.com';
const NAME_RE = /^[\w.-]+$/;

/**
 * @param {string} input
 * @returns {{ok: true, url: string, issueRepo: string|null} | {ok: false, error: string}}
 */
export function normalizeRepoUrl(input) {
  const text = String(input ?? '').trim();
  if (!text) return { ok: false, error: '請輸入內容來源網址' };

  const short = /^([\w.-]+)\/([\w.-]+?)(?:\.git)?$/.exec(text);
  if (short && !text.includes(':')) {
    return { ok: true, url: `https://${RAW_HOST}/${short[1]}/${short[2]}/main`, issueRepo: `${short[1]}/${short[2]}` };
  }

  let u;
  try {
    u = new URL(text);
  } catch {
    return { ok: false, error: '網址格式不正確' };
  }
  const isLocal = u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname);
  if (u.protocol !== 'https:' && !isLocal) return { ok: false, error: '請使用 https:// 開頭的網址' };

  const parts = u.pathname
    .replace(/\/+$/, '')
    .replace(/\/manifest\.json$/i, '')
    .split('/')
    .filter(Boolean);

  if (u.hostname === 'github.com' || u.hostname === 'www.github.com') {
    if (parts.length < 2) return { ok: false, error: '請提供完整的 repo 網址，例如 https://github.com/owner/repo' };
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/, '');
    if (!NAME_RE.test(owner) || !NAME_RE.test(repo)) return { ok: false, error: 'repo 名稱格式不正確' };
    const hasRef = (parts[2] === 'tree' || parts[2] === 'blob') && parts[3];
    const rest = hasRef ? parts.slice(3) : ['main'];
    return { ok: true, url: `https://${RAW_HOST}/${owner}/${repo}/${rest.join('/')}`, issueRepo: `${owner}/${repo}` };
  }

  if (u.hostname === RAW_HOST) {
    if (parts.length < 3) return { ok: false, error: '缺少分支名稱，例如 …/owner/repo/main' };
    return { ok: true, url: `https://${RAW_HOST}/${parts.join('/')}`, issueRepo: `${parts[0]}/${parts[1]}` };
  }

  return { ok: true, url: `${u.origin}${parts.length ? `/${parts.join('/')}` : ''}`, issueRepo: null };
}

/** The origin pattern to request host permission for, or null when already granted by the manifest. */
export function hostPermissionFor(url) {
  try {
    const u = new URL(url);
    if (u.hostname === RAW_HOST) return null;
    return `${u.protocol}//${u.hostname}/*`;
  } catch {
    return null;
  }
}

/**
 * Build a "new issue" URL on the content repo, pre-filled to match its
 * .github/ISSUE_TEMPLATE/content-issue.md.
 */
import { leetcodeProblemUrl } from './util.js';

const FALLBACK_REPO = 'Jason0411202/leetcode-coach-content';

const ISSUE_TYPES = [
  '題目缺漏(repo 中還沒這題)',
  '解法錯誤',
  '提示不清楚 / 太透露 / 太隱晦',
  '翻譯/中文不通順',
  '視覺化(SVG)有問題',
  '其他'
];

/**
 * @param {object} p
 * @param {string} p.repo        'owner/repo'
 * @param {string} p.slug
 * @param {string} [p.titleZh]
 * @param {string} [p.titleEn]
 * @param {boolean} [p.missing]  the repo has no content for this problem
 * @param {string} [p.section]   where the user was, e.g. '提示 2'
 * @param {string} [p.version]   extension version
 */
export function buildIssueUrl({ repo, slug, titleZh = '', titleEn = '', missing = false, section = '', version = '' }) {
  const target = /^[\w.-]+\/[\w.-]+$/.test(repo || '') ? repo : FALLBACK_REPO;
  const title = `[Content] ${slug}: ${missing ? '題目缺漏' : '內容問題'}`;
  const names = [titleZh, titleEn].filter(Boolean).join(' / ');
  const lines = [
    `**Slug:** ${slug}`,
    ...(names ? [`**題目:** ${names}`] : []),
    `**LeetCode:** ${leetcodeProblemUrl(slug)}`,
    '',
    '**問題類型:**',
    ...ISSUE_TYPES.map((t, i) => `- [${missing && i === 0 ? 'x' : ' '}] ${t}`),
    '',
    ...(section ? [`**發生位置:** ${section}`, ''] : []),
    '**詳細描述:**',
    '',
    '<!-- 如果是解法錯誤,請貼出能讓 solution 失敗的測試案例 -->',
    '',
    '**期望:**',
    '',
    ...(version ? ['---', `<sub>回報自 LeetCode Coach v${version}</sub>`] : [])
  ];
  const query = [
    ['title', title],
    ['body', lines.join('\n')],
    ['labels', 'content']
  ].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return `https://github.com/${target}/issues/new?${query}`;
}

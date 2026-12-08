/**
 * Design tokens shared by the review card (Shadow DOM, built from these
 * objects) and the extension pages (src/dashboard/common.css repeats them —
 * test/theme-tokens.test.mjs keeps the two in sync).
 *
 * The --lc-* names are a public contract: content-repo HTML uses
 * --lc-primary, --lc-success, --lc-warning, --lc-danger, --lc-bg, --lc-text,
 * --lc-border and --lc-muted. Light-mode accents meet WCAG AA (≥ 4.5:1) on
 * the light background.
 */

export const LIGHT_TOKENS = Object.freeze({
  '--lc-primary': '#3366d6',
  '--lc-success': '#1a7f37',
  '--lc-warning': '#9a6700',
  '--lc-danger': '#cf222e',
  '--lc-bg': '#ffffff',
  '--lc-surface': '#f6f8fa',
  '--lc-text': '#1f2328',
  '--lc-border': '#d0d7de',
  '--lc-muted': '#656d76',
  '--lc-on-primary': '#ffffff',
  '--lc-code-bg': 'rgba(175, 184, 193, 0.22)',
  '--lc-score-1': '#cf222e',
  '--lc-score-2': '#bc4c00',
  '--lc-score-3': '#9a6700',
  '--lc-score-4': '#1a7f37',
  '--lc-score-5': '#8250df',
  '--lc-shadow': '0 12px 32px rgba(31, 35, 40, 0.16), 0 2px 6px rgba(31, 35, 40, 0.08)'
});

export const DARK_TOKENS = Object.freeze({
  '--lc-primary': '#7ea6ff',
  '--lc-success': '#4ac26b',
  '--lc-warning': '#d9a32a',
  '--lc-danger': '#ff6b61',
  '--lc-bg': '#1b1d21',
  '--lc-surface': '#23262b',
  '--lc-text': '#e6e8eb',
  '--lc-border': '#383c43',
  '--lc-muted': '#9aa1ab',
  '--lc-on-primary': '#0f1420',
  '--lc-code-bg': 'rgba(110, 118, 129, 0.3)',
  '--lc-score-1': '#ff6b61',
  '--lc-score-2': '#f0883e',
  '--lc-score-3': '#d9a32a',
  '--lc-score-4': '#4ac26b',
  '--lc-score-5': '#b392f0',
  '--lc-shadow': '0 16px 40px rgba(0, 0, 0, 0.5), 0 2px 8px rgba(0, 0, 0, 0.35)'
});

export function tokensToCss(tokens) {
  return Object.entries(tokens).map(([name, value]) => `${name}: ${value};`).join(' ');
}

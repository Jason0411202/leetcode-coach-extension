/**
 * Auto-score: estimate a 1–5 score from what the user looked at, for when
 * they submit without rating. Conservative — it prefers to underestimate so
 * that the problem comes back sooner.
 */

export const SCORE_LABELS = Object.freeze(['', '不會', '看懂', '半會', '會', '熟練']);

export const SCORE_DESCRIPTIONS = Object.freeze([
  '',
  '完全沒頭緒，看了解答也還不太懂',
  '自己想不出來，看完解答才懂',
  '有方向，但需要提示才寫得出來',
  '不靠提示，自己寫出來了',
  '很快寫出最佳解，非常熟練'
]);

/**
 * @param {{viewed_explanation?: boolean, viewed_hint_level?: number, viewed_solution?: boolean}} log
 * @returns {1|2|3|4|5}
 */
export function autoScore(log) {
  const {
    viewed_explanation = false,
    viewed_hint_level = 0,
    viewed_solution = false
  } = log || {};

  if (viewed_solution) return 2;
  if (viewed_hint_level >= 3) return 2;
  if (viewed_hint_level >= 1) return 3;
  if (viewed_explanation) return 4;
  return 5;
}

export function autoScoreLabel(log) {
  return SCORE_LABELS[autoScore(log)];
}

export function scoreLabel(score) {
  return SCORE_LABELS[score] ?? '';
}

export function scoreDescription(score) {
  return SCORE_DESCRIPTIONS[score] ?? '';
}

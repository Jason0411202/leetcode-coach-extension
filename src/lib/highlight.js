/**
 * Tiny, dependency-free Python syntax highlighter for the solution code
 * blocks. Pure functions: tokenizePython() is lossless — concatenating the
 * token texts always reproduces the input exactly.
 */
import { escapeHtml } from './util.js';

const KEYWORDS = new Set([
  'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'case', 'class',
  'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from', 'global', 'if',
  'import', 'in', 'is', 'lambda', 'match', 'nonlocal', 'not', 'or', 'pass', 'raise', 'return',
  'try', 'while', 'with', 'yield'
]);

const BUILTINS = new Set([
  'abs', 'all', 'any', 'bin', 'bool', 'bytes', 'chr', 'dict', 'divmod', 'enumerate', 'filter',
  'float', 'frozenset', 'getattr', 'hasattr', 'hash', 'hex', 'int', 'isinstance', 'iter', 'len',
  'list', 'map', 'max', 'min', 'next', 'object', 'oct', 'ord', 'pow', 'print', 'range',
  'reversed', 'round', 'set', 'setattr', 'slice', 'sorted', 'str', 'sum', 'super', 'tuple',
  'type', 'zip', 'self', 'cls', 'deque', 'defaultdict', 'Counter', 'heapq', 'bisect',
  'collections', 'math', 'functools', 'itertools', 'lru_cache', 'cache', 'inf',
  'List', 'Dict', 'Set', 'Tuple', 'Optional', 'ListNode', 'TreeNode'
]);

const OPERATORS = new Set(['+', '-', '*', '/', '%', '=', '<', '>', '!', '&', '|', '^', '~', ':']);

const IDENT_START = /[A-Za-z_À-￿]/;
const IDENT_CHAR = /[A-Za-z0-9_À-￿]/;
const RE_STRING_START = /([rRbBuUfF]{0,2})('''|"""|'|")/y;
const RE_NUMBER = /(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?[jJ]?)/y;
const RE_IDENT = /[A-Za-z_À-￿][A-Za-z0-9_À-￿]*/y;
const RE_BLANK = /[ \t\r\f\v]+/y;
const RE_DECORATOR = /@[A-Za-z_][\w.]*/y;

function scanString(src, start, quote) {
  let j = start;
  while (j < src.length) {
    const ch = src[j];
    if (ch === '\\') {
      j += 2; // an escaped char never ends the string (true for raw strings too)
      continue;
    }
    if (quote.length === 3) {
      if (src.startsWith(quote, j)) return j + 3;
    } else {
      if (ch === quote) return j + 1;
      if (ch === '\n') return j; // unterminated single-line string
    }
    j++;
  }
  return src.length;
}

/**
 * @param {string} src
 * @returns {Array<{type: 'kw'|'str'|'com'|'num'|'fn'|'call'|'bi'|'deco'|'op'|'text', text: string}>}
 */
export function tokenizePython(src) {
  const code = String(src ?? '');
  const out = [];
  let i = 0;
  let prevWord = '';
  let lineStart = true;

  const push = (type, text) => {
    const last = out[out.length - 1];
    if (type === 'text' && last?.type === 'text') last.text += text;
    else out.push({ type, text });
  };

  while (i < code.length) {
    const c = code[i];
    const prev = i > 0 ? code[i - 1] : '';

    if (c === '#') {
      let end = code.indexOf('\n', i);
      if (end < 0) end = code.length;
      push('com', code.slice(i, end));
      i = end;
      continue;
    }
    if (c === '\n') {
      push('text', c);
      i++;
      lineStart = true;
      continue;
    }
    RE_BLANK.lastIndex = i;
    const blank = RE_BLANK.exec(code);
    if (blank) {
      push('text', blank[0]);
      i += blank[0].length;
      continue;
    }
    if ((c === '"' || c === "'" || /[rRbBuUfF]/.test(c)) && !IDENT_CHAR.test(prev)) {
      RE_STRING_START.lastIndex = i;
      const m = RE_STRING_START.exec(code);
      if (m) {
        const end = scanString(code, i + m[0].length, m[2]);
        push('str', code.slice(i, end));
        i = end;
        lineStart = false;
        prevWord = '';
        continue;
      }
    }
    if ((/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(code[i + 1] || ''))) && !IDENT_CHAR.test(prev)) {
      RE_NUMBER.lastIndex = i;
      const m = RE_NUMBER.exec(code);
      if (m && m[0]) {
        push('num', m[0]);
        i += m[0].length;
        lineStart = false;
        prevWord = '';
        continue;
      }
    }
    if (IDENT_START.test(c)) {
      RE_IDENT.lastIndex = i;
      const word = RE_IDENT.exec(code)[0];
      let type = 'text';
      if (KEYWORDS.has(word)) type = 'kw';
      else if (prevWord === 'def' || prevWord === 'class') type = 'fn';
      else if (BUILTINS.has(word)) type = 'bi';
      else {
        let k = i + word.length;
        while (code[k] === ' ') k++;
        if (code[k] === '(') type = 'call';
      }
      push(type, word);
      prevWord = word;
      i += word.length;
      lineStart = false;
      continue;
    }
    if (c === '@' && lineStart) {
      RE_DECORATOR.lastIndex = i;
      const m = RE_DECORATOR.exec(code);
      if (m) {
        push('deco', m[0]);
        i += m[0].length;
        lineStart = false;
        continue;
      }
    }
    push(OPERATORS.has(c) ? 'op' : 'text', c);
    i++;
    lineStart = false;
    prevWord = '';
  }
  return out;
}

/** Highlighted, HTML-escaped markup for a Python snippet. */
export function highlightPython(src) {
  return tokenizePython(src)
    .map(t => (t.type === 'text' ? escapeHtml(t.text) : `<span class="tok-${t.type}">${escapeHtml(t.text)}</span>`))
    .join('');
}

/**
 * Tiny, dependency-free Python and C++ syntax highlighters for the code
 * blocks in tutorial content. Pure functions: the tokenizers are lossless —
 * concatenating the token texts always reproduces the input exactly.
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

function renderTokens(tokens) {
  return tokens
    .map(t => (t.type === 'text' ? escapeHtml(t.text) : `<span class="tok-${t.type}">${escapeHtml(t.text)}</span>`))
    .join('');
}

/** Highlighted, HTML-escaped markup for a Python snippet. */
export function highlightPython(src) {
  return renderTokens(tokenizePython(src));
}

// --------------------------------------------------------------------- C++

const CPP_KEYWORDS = new Set([
  'alignas', 'alignof', 'and', 'and_eq', 'asm', 'auto', 'bitand', 'bitor', 'bool', 'break', 'case', 'catch',
  'char', 'char8_t', 'char16_t', 'char32_t', 'class', 'compl', 'concept', 'const', 'consteval', 'constexpr',
  'constinit', 'const_cast', 'continue', 'co_await', 'co_return', 'co_yield', 'decltype', 'default', 'delete',
  'do', 'double', 'dynamic_cast', 'else', 'enum', 'explicit', 'export', 'extern', 'false', 'final', 'float',
  'for', 'friend', 'goto', 'if', 'inline', 'int', 'long', 'mutable', 'namespace', 'new', 'noexcept', 'not',
  'not_eq', 'nullptr', 'operator', 'or', 'or_eq', 'override', 'private', 'protected', 'public', 'register',
  'reinterpret_cast', 'requires', 'return', 'short', 'signed', 'sizeof', 'static', 'static_assert',
  'static_cast', 'struct', 'switch', 'template', 'this', 'thread_local', 'throw', 'true', 'try', 'typedef',
  'typeid', 'typename', 'union', 'unsigned', 'using', 'virtual', 'void', 'volatile', 'wchar_t', 'while', 'xor',
  'xor_eq'
]);

/** Keywords that name a type, so `int f(` and `long long x(` read as declarations. */
const CPP_TYPE_KEYWORDS = new Set([
  'auto', 'bool', 'char', 'char8_t', 'char16_t', 'char32_t', 'double', 'float', 'int', 'long', 'short',
  'signed', 'unsigned', 'void', 'wchar_t'
]);

/** The identifier after these keywords is the name being declared. */
const CPP_DECL_KEYWORDS = new Set(['class', 'struct', 'enum', 'union', 'namespace']);

const CPP_BUILTINS = new Set([
  'std', 'string', 'string_view', 'vector', 'array', 'deque', 'list', 'forward_list', 'map', 'multimap', 'set',
  'multiset', 'unordered_map', 'unordered_set', 'unordered_multimap', 'unordered_multiset', 'stack', 'queue',
  'priority_queue', 'pair', 'tuple', 'bitset', 'optional', 'function', 'greater', 'less', 'hash',
  'numeric_limits', 'size_t', 'int8_t', 'int16_t', 'int32_t', 'int64_t', 'uint8_t', 'uint16_t', 'uint32_t',
  'uint64_t', 'shared_ptr', 'unique_ptr', 'make_pair', 'make_tuple', 'make_shared', 'make_unique', 'sort',
  'stable_sort', 'reverse', 'min', 'max', 'swap', 'abs', 'llabs', 'accumulate', 'lower_bound', 'upper_bound',
  'binary_search', 'min_element', 'max_element', 'iota', 'gcd', 'lcm', 'to_string', 'stoi', 'stol', 'stoll',
  'memset', 'next_permutation', 'INT_MAX', 'INT_MIN', 'LLONG_MAX', 'LLONG_MIN', 'LONG_MAX', 'LONG_MIN',
  'UINT_MAX', 'ULLONG_MAX', 'ListNode', 'TreeNode'
]);

/** Names whose `<…>` is a template argument list, not a comparison. */
const CPP_TEMPLATES = new Set([
  'vector', 'array', 'deque', 'list', 'forward_list', 'map', 'multimap', 'set', 'multiset', 'unordered_map',
  'unordered_set', 'unordered_multimap', 'unordered_multiset', 'stack', 'queue', 'priority_queue', 'pair',
  'tuple', 'bitset', 'optional', 'function', 'greater', 'less', 'hash', 'numeric_limits', 'shared_ptr',
  'unique_ptr', 'make_pair', 'make_tuple', 'make_shared', 'make_unique', 'static_cast', 'dynamic_cast',
  'reinterpret_cast', 'const_cast', 'template'
]);

const CPP_OPERATORS = new Set(['+', '-', '*', '/', '%', '=', '<', '>', '!', '&', '|', '^', '~', '?']);
const RE_CPP_NUMBER = /(?:0[xX][0-9a-fA-F']+|0[bB][01']+|(?:\d[\d']*(?:\.[\d']*)?|\.\d[\d']*)(?:[eE][+-]?\d[\d']*)?)[uUlLfFzZ]*/y;
const RE_CPP_STRING_PREFIX = /^(?:u8|u|U|L)?R?$/;
const RE_PLAIN_IDENT = /^[A-Za-z_À-￿][A-Za-z0-9_À-￿]*$/;
const STATEMENT_START = new Set(['{', '}', ';', ':']);

/** End index of a quoted literal whose opening quote sits just before `start`. */
function scanCppQuoted(src, start, quote) {
  let j = start;
  while (j < src.length) {
    const ch = src[j];
    if (ch === '\\') {
      j += 2;
      continue;
    }
    if (ch === quote) return j + 1;
    if (ch === '\n') return j; // unterminated
    j++;
  }
  return src.length;
}

/** End index of a raw string R"delim(…)delim" whose `"` sits just before `start`, or -1. */
function scanRawString(src, start) {
  const open = src.indexOf('(', start);
  if (open < 0 || open - start > 16) return -1;
  const delim = src.slice(start, open);
  if (/[\s\\()"]/.test(delim)) return -1;
  const close = src.indexOf(`)${delim}"`, open + 1);
  return close < 0 ? src.length : close + delim.length + 2;
}

/** Does a function body follow the parenthesised list that opens at `open`? */
function bodyFollows(src, open, prevSignificant) {
  let depth = 0;
  let j = open;
  for (; j < src.length; j++) {
    if (src[j] === '(') depth++;
    else if (src[j] === ')' && --depth === 0) break;
  }
  if (j >= src.length) return false;
  const rest = src.slice(j + 1, j + 120).replace(/^(?:\s|\b(?:const|noexcept|override|final)\b)*/, '');
  if (rest.startsWith('{')) return true;
  // constructor initialiser list: `Foo(int n) : n(n) {`
  return rest.startsWith(':') && !rest.startsWith('::') && (!prevSignificant || STATEMENT_START.has(prevSignificant.text));
}

/** Is `prev` (and the token before it) the end of a type, as in `vector<int> f(` or `TreeNode* f(`? */
function endsType(prev, before) {
  if (!prev) return false;
  if (prev.type === 'kw') return CPP_TYPE_KEYWORDS.has(prev.text);
  if (prev.type === 'bi') return true;
  if (prev.type === 'text') return prev.text === '>' || RE_PLAIN_IDENT.test(prev.text);
  if (prev.type === 'op' && (prev.text === '*' || prev.text === '&')) {
    return Boolean(before) && ((before.type === 'kw' && CPP_TYPE_KEYWORDS.has(before.text)) ||
      before.type === 'bi' || (before.type === 'text' && before.text === '>'));
  }
  return false;
}

/**
 * @param {string} src
 * @returns {Array<{type: 'kw'|'str'|'com'|'num'|'fn'|'call'|'bi'|'deco'|'op'|'text', text: string}>}
 *   `deco` marks preprocessor lines.
 */
export function tokenizeCpp(src) {
  const code = String(src ?? '');
  const out = [];
  const recent = []; // the last two significant (non-blank) tokens
  let i = 0;
  let lineStart = true;
  let templateDepth = 0;
  let lastWord = '';
  let lastWordEnd = -1;

  const push = (type, text) => {
    const last = out[out.length - 1];
    if (type === 'text' && last?.type === 'text') last.text += text;
    else out.push({ type, text });
    if (text.trim()) {
      recent.push({ type, text });
      if (recent.length > 2) recent.shift();
    }
  };

  while (i < code.length) {
    const c = code[i];
    const next = code[i + 1] || '';
    const prev = i > 0 ? code[i - 1] : '';

    if (c === '/' && next === '/') {
      let end = code.indexOf('\n', i);
      if (end < 0) end = code.length;
      push('com', code.slice(i, end));
      i = end;
      continue;
    }
    if (c === '/' && next === '*') {
      const close = code.indexOf('*/', i + 2);
      const end = close < 0 ? code.length : close + 2;
      push('com', code.slice(i, end));
      i = end;
      lineStart = false;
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
    if (c === '#' && lineStart) {
      let end = code.indexOf('\n', i);
      if (end < 0) end = code.length;
      push('deco', code.slice(i, end));
      i = end;
      continue;
    }
    lineStart = false;

    if (c === '"' || (c === "'" && !IDENT_CHAR.test(prev))) {
      const end = scanCppQuoted(code, i + 1, c);
      push('str', code.slice(i, end));
      i = end;
      continue;
    }
    if ((/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(next))) && !IDENT_CHAR.test(prev)) {
      RE_CPP_NUMBER.lastIndex = i;
      const m = RE_CPP_NUMBER.exec(code);
      if (m && m[0]) {
        push('num', m[0]);
        i += m[0].length;
        continue;
      }
    }
    if (IDENT_START.test(c)) {
      RE_IDENT.lastIndex = i;
      const word = RE_IDENT.exec(code)[0];
      const quote = code[i + word.length];
      if ((quote === '"' || quote === "'") && RE_CPP_STRING_PREFIX.test(word)) {
        // prefixed literal: u8"…", L'x', R"(…)"
        let end = quote === '"' && word.endsWith('R') ? scanRawString(code, i + word.length + 1) : -1;
        if (end < 0) end = scanCppQuoted(code, i + word.length + 1, quote);
        push('str', code.slice(i, end));
        i = end;
        continue;
      }
      let k = i - 1;
      while (k >= 0 && (code[k] === ' ' || code[k] === '\t')) k--;
      const member = code[k] === '.' || (code[k] === '>' && code[k - 1] === '-');
      const [before, prevTok] = recent.length === 2 ? recent : [undefined, recent[0]];
      let type = 'text';
      if (!member && CPP_KEYWORDS.has(word)) type = 'kw';
      else if (prevTok?.type === 'kw' && CPP_DECL_KEYWORDS.has(prevTok.text)) type = 'fn';
      else if (!member && CPP_BUILTINS.has(word)) type = 'bi';
      else {
        let p = i + word.length;
        while (code[p] === ' ') p++;
        if (code[p] === '(') {
          if (member) type = 'call';
          else if (bodyFollows(code, p, prevTok)) type = 'fn';
          else type = endsType(prevTok, before) ? 'text' : 'call'; // `vector<int> dp(n);` declares a variable
        }
      }
      push(type, word);
      i += word.length;
      lastWord = word;
      lastWordEnd = i;
      continue;
    }
    if (c === '<' && CPP_TEMPLATES.has(lastWord) &&
        (lastWordEnd === i || (lastWord === 'template' && !code.slice(lastWordEnd, i).trim()))) {
      templateDepth++;
      push('text', c);
      i++;
      lastWord = '';
      continue;
    }
    if (c === '>' && templateDepth > 0) {
      templateDepth--;
      push('text', c);
      i++;
      continue;
    }
    push(CPP_OPERATORS.has(c) ? 'op' : 'text', c);
    i++;
    lastWord = '';
  }
  return out;
}

/** Highlighted, HTML-escaped markup for a C++ snippet. */
export function highlightCpp(src) {
  return renderTokens(tokenizeCpp(src));
}

const HIGHLIGHTERS = [
  [/^py(?:thon)?3?$/i, highlightPython],
  [/^(?:cpp|c\+\+|cc|cxx|hpp)$/i, highlightCpp]
];

/** The highlighter for a code block's `language-…` name, or null when there is none. */
export function highlighterFor(lang) {
  return HIGHLIGHTERS.find(([re]) => re.test(String(lang || '')))?.[1] ?? null;
}

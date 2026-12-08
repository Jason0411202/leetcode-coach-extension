/**
 * Allowlist HTML sanitiser for content-repo HTML.
 *
 * The content repo is filled by an unattended daily routine that pushes
 * straight to main, so its HTML is treated as untrusted:
 *   - parsed in an inert <template> (nothing loads, nothing runs)
 *   - only known HTML / SVG elements survive; dangerous ones are dropped with
 *     their content, unknown ones are unwrapped (their text is kept)
 *   - only known attributes survive; no event handlers, no data-* (they could
 *     collide with the card's own delegated actions), no script URLs
 *   - links must be http(s)/mailto/#, images https or inline raster data
 *   - CSS may not load external resources: url() is limited to #fragment
 *     references (SVG markers/gradients)
 *   - <style> blocks are re-serialised through the CSSOM and wrapped in
 *     @scope(<content area>) so they cannot restyle the card around them
 *
 * Inline styles and inline SVG — which the content relies on — are preserved.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

const HTML_TAGS = new Set([
  'a', 'abbr', 'article', 'aside', 'b', 'bdi', 'bdo', 'blockquote', 'br', 'caption', 'center',
  'cite', 'code', 'col', 'colgroup', 'dd', 'del', 'details', 'dfn', 'div', 'dl', 'dt', 'em',
  'figcaption', 'figure', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'i',
  'img', 'ins', 'kbd', 'li', 'mark', 'ol', 'p', 'pre', 'q', 'rp', 'rt', 'ruby', 's', 'samp',
  'section', 'small', 'span', 'strong', 'sub', 'summary', 'sup', 'table', 'tbody', 'td',
  'tfoot', 'th', 'thead', 'time', 'tr', 'u', 'ul', 'var', 'wbr'
]);

const SVG_TAGS = new Set([
  'svg', 'g', 'defs', 'marker', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline',
  'polygon', 'text', 'tspan', 'textpath', 'title', 'desc', 'lineargradient', 'radialgradient',
  'stop', 'clippath', 'mask', 'pattern', 'symbol', 'use'
]);

/** Removed together with everything inside them. */
const DROP_TAGS = new Set([
  'script', 'noscript', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'form',
  'input', 'button', 'select', 'option', 'optgroup', 'textarea', 'datalist', 'output', 'link',
  'meta', 'base', 'template', 'slot', 'portal', 'dialog', 'foreignobject', 'animate',
  'animatemotion', 'animatetransform', 'set', 'image', 'feimage', 'audio', 'video', 'source',
  'track', 'canvas', 'math', 'head', 'title'
]);

const HTML_GLOBAL_ATTRS = new Set(['class', 'id', 'style', 'title', 'lang', 'dir', 'role', 'hidden']);

const HTML_TAG_ATTRS = {
  a: new Set(['href', 'name']),
  img: new Set(['src', 'alt', 'width', 'height']),
  td: new Set(['colspan', 'rowspan', 'align', 'valign', 'width']),
  th: new Set(['colspan', 'rowspan', 'align', 'valign', 'width', 'scope']),
  col: new Set(['span', 'width']),
  colgroup: new Set(['span']),
  ol: new Set(['start', 'type', 'reversed']),
  ul: new Set(['type']),
  li: new Set(['value']),
  details: new Set(['open']),
  time: new Set(['datetime']),
  table: new Set(['width', 'border', 'cellpadding', 'cellspacing', 'align']),
  blockquote: new Set(['cite']),
  q: new Set(['cite'])
};

const SVG_ATTRS = new Set([
  'class', 'id', 'style', 'role', 'focusable', 'viewbox', 'xmlns', 'xmlns:xlink', 'version',
  'width', 'height', 'x', 'y', 'x1', 'x2', 'y1', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'dx', 'dy',
  'd', 'points', 'transform', 'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width',
  'stroke-opacity', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap',
  'stroke-linejoin', 'stroke-miterlimit', 'opacity', 'font-size', 'font-family',
  'font-weight', 'font-style', 'font-variant', 'text-anchor', 'dominant-baseline',
  'alignment-baseline', 'baseline-shift', 'letter-spacing', 'word-spacing', 'text-decoration',
  'writing-mode', 'marker-start', 'marker-mid', 'marker-end', 'markerwidth', 'markerheight',
  'markerunits', 'refx', 'refy', 'orient', 'preserveaspectratio', 'offset', 'stop-color',
  'stop-opacity', 'gradientunits', 'gradienttransform', 'spreadmethod', 'fx', 'fy', 'fr',
  'patternunits', 'patterncontentunits', 'patterntransform', 'clip-path', 'clip-rule',
  'clippathunits', 'mask', 'maskunits', 'maskcontentunits', 'visibility', 'display', 'color',
  'vector-effect', 'paint-order', 'shape-rendering', 'text-rendering', 'pathlength',
  'textlength', 'lengthadjust', 'startoffset', 'rotate', 'href', 'xlink:href', 'overflow'
]);

const FRAGMENT_URL_RE = /^\s*url\(\s*(['"]?)#[\w.:-]+\1\s*\)\s*$/i;

function hasScriptUrl(value) {
  // Strip whitespace/control characters that browsers ignore inside schemes.
  return /(?:java|vb)script:|data:text\/html/i.test(String(value).replace(/[\u0000-\u0020\u00a0]+/g, ''));
}

function isSafeHref(value) {
  return /^(?:https?:|mailto:|#)/i.test(value.trim());
}

function isSafeImageSrc(value) {
  const v = value.trim();
  return /^https:\/\//i.test(v) || /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(v);
}

/** CSS text may only reference #fragments via url() and must not use legacy script hooks. */
export function isSafeCss(text) {
  const s = String(text).toLowerCase();
  if (/expression\s*\(|javascript:|vbscript:|-moz-binding|behavior\s*:|image-set\s*\(|@import/.test(s)) return false;
  const urls = s.match(/url\s*\([^)]*\)?/g) || [];
  return urls.every(u => /^url\s*\(\s*(['"]?)#/.test(u));
}

function cleanStyleAttribute(el) {
  const decl = el.style;
  if (!decl || decl.length === 0) {
    el.removeAttribute('style');
    return;
  }
  const unsafe = [];
  for (let i = 0; i < decl.length; i++) {
    const prop = decl[i];
    if (!isSafeCss(decl.getPropertyValue(prop))) unsafe.push(prop);
  }
  unsafe.forEach(prop => decl.removeProperty(prop));
  // Shorthands that contain var() keep their original text (longhands read
  // as empty), so check the serialised result as a whole as well.
  const text = decl.cssText;
  if (!text || !isSafeCss(text)) el.removeAttribute('style');
  else el.setAttribute('style', text);
}

function cleanAttributes(el, tag, isSvg) {
  for (const attr of [...el.attributes]) {
    const name = attr.name.toLowerCase();
    const value = attr.value;
    let keep;
    if (name.startsWith('on')) keep = false;
    else if (name === 'style') keep = true;
    else if (name.startsWith('aria-')) keep = true;
    else if (isSvg) keep = SVG_ATTRS.has(name);
    else keep = HTML_GLOBAL_ATTRS.has(name) || Boolean(HTML_TAG_ATTRS[tag]?.has(name));

    if (keep && name !== 'style') {
      if (hasScriptUrl(value)) keep = false;
      else if (name === 'href' || name === 'xlink:href') keep = isSvg ? value.trim().startsWith('#') : isSafeHref(value);
      else if (name === 'src') keep = isSafeImageSrc(value);
      else if (/url\s*\(/i.test(value)) keep = FRAGMENT_URL_RE.test(value);
    }
    if (!keep) el.removeAttribute(attr.name);
  }
  if (el.hasAttribute('style')) cleanStyleAttribute(el);

  if (!isSvg && tag === 'a') {
    const href = el.getAttribute('href');
    if (href && !href.trim().startsWith('#')) {
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener noreferrer');
    }
  }
  if (!isSvg && tag === 'img') {
    if (!el.hasAttribute('src')) return false;
    el.setAttribute('loading', 'lazy');
    el.setAttribute('decoding', 'async');
    el.setAttribute('referrerpolicy', 'no-referrer');
  }
  return true;
}

/** Re-serialise a <style> block through the CSSOM and scope it to `scopeSelector`. */
function scopeStyleText(text, scopeSelector) {
  if (!scopeSelector || typeof CSSStyleSheet !== 'function') return '';
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(text); // @import rules are ignored by replaceSync
    const rules = [...sheet.cssRules].map(rule => rule.cssText).filter(isSafeCss);
    return rules.length ? `@scope (${scopeSelector}) {\n${rules.join('\n')}\n}` : '';
  } catch {
    return '';
  }
}

function cleanChildren(parent, options) {
  for (const node of [...parent.childNodes]) {
    if (node.nodeType === 3) continue; // text
    if (node.nodeType !== 1) {
      node.remove(); // comments, processing instructions, …
      continue;
    }
    const el = node;
    const isSvg = el.namespaceURI === SVG_NS;
    const tag = el.localName.toLowerCase();

    if (tag === 'style') {
      const scoped = scopeStyleText(el.textContent || '', options.scopeSelector);
      if (!scoped) {
        el.remove();
        continue;
      }
      const style = el.ownerDocument.createElement('style');
      style.textContent = scoped;
      el.replaceWith(style);
      continue;
    }
    if ((DROP_TAGS.has(tag) && !(isSvg && tag === 'title')) || el.namespaceURI === 'http://www.w3.org/1998/Math/MathML') {
      el.remove();
      continue;
    }
    const allowed = isSvg ? SVG_TAGS.has(tag) : HTML_TAGS.has(tag);
    if (!allowed) {
      cleanChildren(el, options);
      el.replaceWith(...el.childNodes);
      continue;
    }
    if (!cleanAttributes(el, tag, isSvg)) {
      el.remove();
      continue;
    }
    cleanChildren(el, options);
  }
}

/**
 * Sanitise an HTML string into a DocumentFragment owned by `doc`.
 * @param {string} html
 * @param {{doc?: Document, scopeSelector?: string}} [options]
 *   scopeSelector — selector of the element the content is rendered into;
 *   <style> blocks are scoped to it (and dropped when it is not given)
 */
export function sanitizeHtml(html, { doc = globalThis.document, scopeSelector = '' } = {}) {
  const template = doc.createElement('template');
  template.innerHTML = typeof html === 'string' ? html : '';
  cleanChildren(template.content, { scopeSelector });
  return doc.importNode(template.content, true);
}

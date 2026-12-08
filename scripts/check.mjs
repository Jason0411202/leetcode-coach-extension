#!/usr/bin/env node
/**
 * Static checks that catch "loads fine in the editor, breaks in Chrome"
 * mistakes. Run with `npm run check`; the build runs it too.
 *
 *  - manifest.json is valid and every file it references exists
 *  - manifest and package.json versions match
 *  - every shipped .js file parses (node --check)
 *  - HTML pages: referenced scripts/styles/pages exist, no inline scripts or
 *    on* handler attributes (both blocked by the extension CSP)
 *  - every relative import (static and dynamic) resolves to a file
 *  - chrome.runtime.getURL('…') and 'src/…' path literals point at files
 *  - the content script's module graph stays inside web_accessible_resources
 *    (anything else fails to load on leetcode.com)
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function toPosix(p) {
  return p.split(sep).join('/');
}

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

/** Glob with a single trailing "*" (the only form the manifest uses). */
function matchesWar(rel, pattern) {
  if (pattern.endsWith('/*')) return rel.startsWith(pattern.slice(0, -1)) && !rel.slice(pattern.length - 1).includes('/');
  return rel === pattern;
}

const IMPORT_RE = /(?:^|[\s;}])(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|(?:^|[\s;(}])import\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

function importsOf(source) {
  const specs = [];
  for (const m of source.matchAll(IMPORT_RE)) {
    const spec = m[1] || m[2] || m[3];
    if (spec) specs.push(spec);
  }
  return specs;
}

export function runChecks(root = ROOT) {
  const errors = [];
  const fail = msg => errors.push(msg);
  const exists = rel => existsSync(join(root, rel));

  // ---- manifest + package -------------------------------------------------
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
  } catch (err) {
    return [`manifest.json: ${err.message}`];
  }
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  if (!/^\d+\.\d+\.\d+$/.test(manifest.version)) fail(`manifest.json: invalid version "${manifest.version}"`);
  if (pkg.version !== manifest.version) fail(`version mismatch: package.json ${pkg.version} ≠ manifest.json ${manifest.version}`);
  if (manifest.manifest_version !== 3) fail('manifest.json: manifest_version must be 3');

  const referenced = [
    manifest.background?.service_worker,
    manifest.action?.default_popup,
    manifest.options_page,
    manifest.options_ui?.page,
    ...Object.values(manifest.action?.default_icon || {}),
    ...Object.values(manifest.icons || {}),
    ...(manifest.content_scripts || []).flatMap(cs => [...(cs.js || []), ...(cs.css || [])])
  ].filter(Boolean);
  for (const rel of referenced) if (!exists(rel)) fail(`manifest.json references a missing file: ${rel}`);

  const warPatterns = (manifest.web_accessible_resources || []).flatMap(w => w.resources || []);
  for (const pattern of warPatterns) {
    const dir = pattern.endsWith('/*') ? pattern.slice(0, -2) : null;
    if (dir ? !exists(dir) : !exists(pattern)) fail(`web_accessible_resources: nothing matches ${pattern}`);
  }

  const srcFiles = walk(join(root, 'src')).map(f => toPosix(relative(root, f)));
  const jsFiles = srcFiles.filter(f => f.endsWith('.js'));
  const htmlFiles = srcFiles.filter(f => f.endsWith('.html'));

  // ---- syntax ---------------------------------------------------------------
  // e.g. a stray backtick inside a CSS-in-JS template literal
  for (const file of jsFiles) {
    const res = spawnSync(process.execPath, ['--check', join(root, file)], { encoding: 'utf8' });
    if (res.status !== 0) {
      const lines = (res.stderr || res.error?.message || '').trim().split(/\r?\n/).filter(Boolean);
      const detail = lines.find(l => /Error/.test(l)) || lines[lines.length - 1] || 'syntax error';
      fail(`${file}: ${detail}`);
    }
  }

  // ---- HTML pages ---------------------------------------------------------
  for (const page of htmlFiles) {
    const html = readFileSync(join(root, page), 'utf8');
    const base = posix.dirname(page);
    for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      const src = /\bsrc=["']([^"']+)["']/i.exec(m[1])?.[1];
      if (!src && m[2].trim()) fail(`${page}: inline <script> is blocked by the extension CSP`);
      if (src && !/^[a-z]+:/i.test(src) && !exists(posix.join(base, src))) fail(`${page}: missing script ${src}`);
    }
    for (const m of html.matchAll(/<link\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi)) {
      if (!/^[a-z]+:/i.test(m[1]) && !exists(posix.join(base, m[1]))) fail(`${page}: missing stylesheet ${m[1]}`);
    }
    for (const m of html.matchAll(/<a\b[^>]*\bhref=["']([^"'#?]+\.html)(?:[?#][^"']*)?["']/gi)) {
      if (!/^[a-z]+:/i.test(m[1]) && !exists(posix.join(base, m[1]))) fail(`${page}: link to missing page ${m[1]}`);
    }
    const handler = /<[a-z][^>]*\son[a-z]+\s*=/i.exec(html);
    if (handler) fail(`${page}: inline event handler attribute (blocked by CSP): ${handler[0].slice(0, 60)}…`);
  }

  // ---- JS imports and path literals ----------------------------------------
  const graph = new Map();
  for (const file of jsFiles) {
    const source = readFileSync(join(root, file), 'utf8');
    const deps = [];
    for (const spec of importsOf(source)) {
      if (!spec.startsWith('.')) {
        fail(`${file}: bare import "${spec}" cannot load in an extension without a bundler`);
        continue;
      }
      const target = posix.normalize(posix.join(posix.dirname(file), spec));
      if (!exists(target)) fail(`${file}: import "${spec}" → ${target} does not exist`);
      deps.push(target);
    }
    graph.set(file, deps);
    for (const m of source.matchAll(/getURL\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      if (!exists(m[1].replace(/^\//, ''))) fail(`${file}: chrome.runtime.getURL("${m[1]}") → file not found`);
    }
    for (const m of source.matchAll(/['"](src\/[\w./-]+\.(?:html|js|css))['"]/g)) {
      if (!exists(m[1])) fail(`${file}: path "${m[1]}" does not exist`);
    }
    // Page links written inside HTML template strings, e.g. href="review-mode.html?mode=today"
    for (const m of source.matchAll(/href=["']([\w-]+\.html)(?:[?#][^"']*)?["']/g)) {
      if (!exists(posix.join(posix.dirname(file), m[1]))) fail(`${file}: link to missing page ${m[1]}`);
    }
  }

  // ---- content script module graph ⊆ web_accessible_resources --------------
  const entries = new Set();
  for (const file of jsFiles) {
    const source = readFileSync(join(root, file), 'utf8');
    for (const m of source.matchAll(/getURL\(\s*['"]([^'"]+\.js)['"]\s*\)/g)) {
      if ((manifest.content_scripts || []).some(cs => (cs.js || []).includes(file))) entries.add(m[1].replace(/^\//, ''));
    }
  }
  const seen = new Set();
  const stack = [...entries];
  while (stack.length) {
    const file = stack.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!warPatterns.some(p => matchesWar(file, p))) {
      fail(`content script imports ${file}, which is not in web_accessible_resources`);
    }
    stack.push(...(graph.get(file) || []));
  }
  if (manifest.content_scripts?.length && !entries.size) {
    fail('content script: no chrome.runtime.getURL(…) module entry found in the loader');
  }

  return errors;
}

const invokedDirectly = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (invokedDirectly) {
  const errors = runChecks();
  if (errors.length) {
    console.error(`[check] ${errors.length} problem(s):`);
    for (const e of errors) console.error(`  ✗ ${e}`);
    process.exit(1);
  }
  console.log('[check] ✓ manifest, pages, imports and content-script resources look good');
}

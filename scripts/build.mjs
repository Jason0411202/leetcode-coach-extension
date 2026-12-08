#!/usr/bin/env node
/**
 * Build dist/leetcode-coach-extension/ (load it via chrome://extensions →
 * "Load unpacked") and a reproducible zip for releases.
 *
 *   node scripts/build.mjs            unpacked dir + dist/leetcode-coach-extension-v<version>.zip
 *   node scripts/build.mjs --no-zip   unpacked dir only
 *
 * Runs scripts/check.mjs first. The zip is byte-for-byte reproducible:
 * entries are sorted and every timestamp is SOURCE_DATE_EPOCH (or a fixed
 * date), so the same commit always yields the same sha256.
 */
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { constants, deflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { runChecks } from './check.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const PKG_NAME = 'leetcode-coach-extension';
const PKG_DIR = join(DIST, PKG_NAME);
const INCLUDE = ['manifest.json', 'icons', 'src'];
const IGNORE = /(^|[\\/])(\.DS_Store|Thumbs\.db|desktop\.ini)$/i;
const noZip = process.argv.includes('--no-zip');

const log = msg => console.log(`[build] ${msg}`);

const problems = runChecks(ROOT);
if (problems.length) {
  console.error(`[build] static checks failed:`);
  for (const p of problems) console.error(`  ✗ ${p}`);
  process.exit(1);
}

const manifest = JSON.parse(readFileSync(join(ROOT, 'manifest.json'), 'utf8'));
const VERSION = manifest.version;
log(`Building ${PKG_NAME} v${VERSION}`);

rmSync(DIST, { recursive: true, force: true });
mkdirSync(PKG_DIR, { recursive: true });

function listFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (IGNORE.test(full)) continue;
    if (statSync(full).isDirectory()) out.push(...listFiles(full));
    else out.push(full);
  }
  return out;
}

const files = [];
for (const item of INCLUDE) {
  const src = join(ROOT, item);
  const list = statSync(src).isDirectory() ? listFiles(src) : [src];
  for (const full of list) {
    const rel = relative(ROOT, full).split(sep).join('/');
    const out = join(PKG_DIR, rel);
    mkdirSync(dirname(out), { recursive: true });
    copyFileSync(full, out);
    files.push({ rel, data: readFileSync(full) });
  }
}
const unpacked = files.reduce((n, f) => n + f.data.length, 0);
log(`Copied ${files.length} files (${(unpacked / 1024).toFixed(1)} KB)`);

if (noZip) {
  log(`Done → ${relative(ROOT, PKG_DIR)}`);
  process.exit(0);
}

// ---------------------------------------------------------------- zip

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A fixed timestamp keeps the archive reproducible. */
function zipTimestamp() {
  const epoch = Number(process.env.SOURCE_DATE_EPOCH);
  const d = Number.isFinite(epoch) && epoch > 315532800 ? new Date(epoch * 1000) : new Date(Date.UTC(2024, 0, 1));
  return {
    time: (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | Math.floor(d.getUTCSeconds() / 2),
    date: ((d.getUTCFullYear() - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate()
  };
}

function buildZip(entries) {
  const { time, date } = zipTimestamp();
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const { rel, data } of entries) {
    const name = Buffer.from(rel, 'utf8');
    const deflated = deflateRawSync(data, { level: constants.Z_BEST_COMPRESSION });
    const compress = deflated.length < data.length;
    const body = compress ? deflated : data;
    const method = compress ? 8 : 0;
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, name, body);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(method, 10);
    entry.writeUInt16LE(time, 12);
    entry.writeUInt16LE(date, 14);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(body.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, name);

    offset += local.length + name.length + body.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, directory, end]);
}

// Files sit at the zip root: extracting creates one folder that contains
// manifest.json directly, ready for "Load unpacked".
const sorted = [...files].sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
const zip = buildZip(sorted);
const zipName = `${PKG_NAME}-v${VERSION}.zip`;
writeFileSync(join(DIST, zipName), zip);
const sha256 = createHash('sha256').update(zip).digest('hex');
writeFileSync(join(DIST, 'release.json'), `${JSON.stringify({
  name: PKG_NAME,
  version: VERSION,
  zip_filename: zipName,
  zip_size_bytes: zip.length,
  zip_sha256: sha256,
  total_files: files.length,
  unpacked_size_bytes: unpacked
}, null, 2)}\n`);

log(`✓ ${zipName} (${(zip.length / 1024).toFixed(1)} KB)`);
log(`  sha256 ${sha256}`);

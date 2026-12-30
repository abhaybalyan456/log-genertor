/* Log folder generator — shared browser / Cloudflare Pages Functions pipeline.
 * 1. Scrub forbidden client/mod traces from log text
 * 2. Brand two fresh mods into mod list, resource list and startup lines
 * 3. Shift every timestamp onto the current local date/time
 * 4. Pack two .log.gz files + latest.log into logs.zip
 */
(function (root, factory) {
  const api = factory(root);
  root.LogGenerator = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  // Any line containing ANY of these terms (case / punctuation insensitive) is deleted in full.
  const DEFAULT_BANNED_TERMS = 'combined, client.jar, apple skin, appleskin, mouse tweaks, mousetweaks';

  const TS_PREFIX = /^\[(\d{2}):(\d{2}):(\d{2})\](\s\[[^\]]+\]:\s)/;
  const RE_LOADING = /^\[\d{2}:\d{2}:\d{2}\](\s\[[^\]]+\]:\s)?Loading (\d+) mods:$/;
  const RE_RELOAD = /^\[\d{2}:\d{2}:\d{2}\](\s\[[^\]]+\]:\s)?Reloading ResourceManager: (.+)$/;
  const RE_MOD_TOP = /^\t- (\S+) (.+)$/;
  const RE_MOD_CHILD = /^\t   [|\\]-- /;
  const RE_STACK = /^(\tat |Caused by:|\.\.\. \d+ more)/;

  function normalizeForMatch(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/[_\-\s]+/g, ' ').trim();
  }

  function parseTerms(raw) {
    const parts = Array.isArray(raw) ? raw : String(raw == null ? DEFAULT_BANNED_TERMS : raw).split(/[\n,;]+/);
    const seen = new Set();
    const out = [];
    for (const p of parts) {
      const t = normalizeForMatch(p);
      if (t && !seen.has(t)) { seen.add(t); out.push(t); }
    }
    return out;
  }

  function bannedMatch(text, terms) {
    const hay = normalizeForMatch(text);
    for (const term of terms) {
      if (hay.indexOf(term) >= 0) return term;
    }
    return null;
  }

  function displayName(id) {
    const clean = id.replace(/[^a-z0-9_-]/gi, '');
    const cap = clean.charAt(0).toUpperCase() + clean.slice(1);
    return clean.toLowerCase() === 'echo' ? 'EchoClient' : cap;
  }

  function sanitizeId(raw, fallback) {
    const v = String(raw || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    return v || fallback;
  }

  function pad2(n) { return String(n).padStart(2, '0'); }
  function fmtTime(d) {
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }
  function fmtDate(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function fmtBytes(n) {
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(2) + ' MB';
  }
  function fmtClock(d) {
    return fmtDate(d) + ' ' + fmtTime(d);
  }

  /* ------------------------- scrub + inject ------------------------- */

  function processLines(lines, opts) {
    const modA = sanitizeId(opts.modA, 'adin');
    const modB = sanitizeId(opts.modB, 'echo');
    const terms = parseTerms(opts.bannedTerms);
    const stats = { removed: { combined: 0, appleskin: 0 }, removedByTerm: {}, deletedLines: 0, injected: 0, retimed: 0 };
    const aliases = new Set(['adin', 'echo', 'echoclient', modA.toLowerCase(), modB.toLowerCase()]);
    const isOldBrand = (s) => aliases.has(String(s).trim().toLowerCase());

    function countRemoval(term) {
      stats.deletedLines++;
      stats.removedByTerm[term] = (stats.removedByTerm[term] || 0) + 1;
      if (/combined|client\.jar/.test(term)) stats.removed.combined++;
      else stats.removed.appleskin++;
    }

    // Pass 1: delete the ENTIRE line on any forbidden term, plus orphaned stack traces
    const cleaned = [];
    let droppingTrace = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      const hit = bannedMatch(line, terms);
      if (hit) {
        countRemoval(hit);
        if (line.startsWith('\t- ') || line.startsWith('\t   ')) {
          // Drop dependency tree lines belonging to this mod entry
          while (i + 1 < lines.length && (RE_MOD_CHILD.test(lines[i + 1]) || lines[i + 1].startsWith('\t   '))) {
            i++;
            countRemoval(hit);
          }
        }
        if (TS_PREFIX.test(line)) droppingTrace = true;
        continue;
      }

      if (droppingTrace && (RE_STACK.test(line) || line.trim() === '')) continue;
      droppingTrace = false;

      // Keep resource-manager lines that are clean, and ensure both fresh names appear
      const reload = line.match(RE_RELOAD);
      if (reload) {
        const prefix = '[' + line.slice(1, 9) + ']' + reload[1] + 'Reloading ResourceManager: ';
        const items = reload[2].split(', ');
        const kept = [];
        for (const item of items) {
          if (isOldBrand(item)) continue;
          if (bannedMatch(item, terms)) continue;
          if (item !== modA && item !== modB && !kept.includes(item)) kept.push(item);
        }
        const vanillaIdx = kept.indexOf('vanilla');
        if (vanillaIdx >= 0) kept.splice(vanillaIdx + 1, 0, modA, modB);
        else kept.unshift('vanilla', modA, modB);
        cleaned.push(prefix + kept.join(', '));
        stats.injected += 2;
        continue;
      }

      cleaned.push(line);
    }

    // Pass 2: rebuild the Fabric mod list block with the two fresh names
    const loadingIdx = cleaned.findIndex((l) => RE_LOADING.test(l));
    if (loadingIdx >= 0) {
      let end = loadingIdx + 1;
      while (end < cleaned.length && (RE_MOD_TOP.test(cleaned[end]) || RE_MOD_CHILD.test(cleaned[end]))) end++;
      const groups = [];
      for (let i = loadingIdx + 1; i < end; ) {
        const m = cleaned[i].match(RE_MOD_TOP);
        if (!m) { i++; continue; }
        const children = [];
        let j = i + 1;
        while (j < end && RE_MOD_CHILD.test(cleaned[j])) { children.push(cleaned[j]); j++; }
        if (!isOldBrand(m[1]) && !bannedMatch(m[1], terms)) groups.push({ id: m[1], head: cleaned[i], children });
        i = j;
      }
      if (!groups.some((g) => g.id === modA)) {
        groups.push({ id: modA, head: '\t- ' + modA + ' 1.0.0', children: [] });
        stats.injected++;
      }
      if (!groups.some((g) => g.id === modB)) {
        groups.push({ id: modB, head: '\t- ' + modB + ' 1.3.39-26.2', children: [] });
        stats.injected++;
      }
      groups.sort((a, b) => a.id.toLowerCase().localeCompare(b.id.toLowerCase()));
      const rebuilt = [];
      for (const g of groups) { rebuilt.push(g.head, ...g.children); }
      cleaned.splice(loadingIdx + 1, end - loadingIdx - 1, ...rebuilt);
      cleaned[loadingIdx] = cleaned[loadingIdx].replace(/Loading \d+ mods:/, 'Loading ' + rebuilt.length + ' mods:');
    }

    // Pass 3: brand the startup / module lines
    const stampOf = (line) => (line.match(TS_PREFIX) ? line.slice(1, 9) : '');
    const INFO = ' [Render thread/INFO]: ';

    const lineB = '[' + (stampOf(cleaned.find((l) => /\[voicechat\] Registering events/.test(l)) || '') || '00:00:00') + ']' + INFO +
      displayName(modB) + ' 26.2 loaded (Auto Crystal, Auto Totem, Key Pearl, Crystal Optimizer)';
    const lineA = '[' + (stampOf(cleaned.find((l) => /\[voicechat\] Initialized 1 plugin/.test(l)) || '') || '00:00:00') + ']' + INFO +
      displayName(modA) + ' 1.0.0 loaded (Click GUI, Keybinds, Config)';
    const keybinds = '[' + (stampOf(cleaned.find((l) => /\[voicechat\] Registering events/.test(l)) || '') || '00:00:00') + ']' + INFO +
      'Module keybinds: ' + modA + 'ClickGUI=key.keyboard.right.shift, ' + modA + 'AutoAnchor=key.keyboard.g, ' +
      modB + 'AutoCrystal=key.keyboard.r, ' + modB + 'AutoTotem=key.keyboard.t, ' + modB + 'KeyPearl=key.keyboard.p';

    let hasB = false, hasA = false, hasKeys = false;
    for (let i = 0; i < cleaned.length; i++) {
      const l = cleaned[i];
      const loadedB = new RegExp('( loaded \\(Auto Crystal|EchoClient .* loaded|\\b(?:echo|' + modB + ')\\b.* loaded)', 'i');
      const loadedA = new RegExp('( loaded \\(Click GUI|\\b(?:adin|' + modA + ')\\b.* loaded)', 'i');
      if (loadedB.test(l)) {
        cleaned[i] = lineB;
        hasB = true;
      } else if (loadedA.test(l)) {
        cleaned[i] = lineA;
        hasA = true;
      } else if (/Module keybinds:/i.test(l)) {
        cleaned[i] = keybinds;
        hasKeys = true;
      }
    }
    if (!hasB || !hasA || !hasKeys) {
      let anchor = cleaned.findIndex((l) => /\[voicechat\] Registering events/.test(l));
      if (anchor < 0) anchor = cleaned.findIndex((l) => /\[voicechat\] Initialized/.test(l));
      if (anchor < 0) anchor = Math.min(cleaned.length - 1, 135);
      const ts = stampOf(cleaned[anchor]) || '00:00:00';
      const insert = [];
      if (!hasA) insert.push('[' + ts + ']' + INFO + displayName(modA) + ' 1.0.0 loaded (Click GUI, Keybinds, Config)');
      if (!hasB) insert.push('[' + ts + ']' + INFO + displayName(modB) + ' 26.2 loaded (Auto Crystal, Auto Totem, Key Pearl, Crystal Optimizer)');
      if (!hasKeys) insert.push('[' + ts + ']' + INFO + 'Module keybinds: ' + modA + 'ClickGUI=key.keyboard.right.shift, ' + modA + 'AutoAnchor=key.keyboard.g, ' + modB + 'AutoCrystal=key.keyboard.r, ' + modB + 'AutoTotem=key.keyboard.t, ' + modB + 'KeyPearl=key.keyboard.p');
      cleaned.splice(anchor + 1, 0, ...insert);
      stats.injected += insert.length;
    }

    return { lines: cleaned, stats };
  }

  /* ------------------------- time rewrite ------------------------- */

  function secOfDay(line) {
    const m = line.match(TS_PREFIX);
    if (!m) return null;
    return (+m[1] * 3600) + (+m[2] * 60) + (+m[3]);
  }

  function buildTimeline(processedFiles, now, mode) {
    let prevLastAbs = null;
    const startsAbs = [];
    const absPerLine = processedFiles.map((file, fi) => {
      const absList = new Array(file.lines.length).fill(null);
      const times = file.lines.map(secOfDay);
      const firstTime = times.find((t) => t !== null);
      if (firstTime === null) {
        startsAbs.push(prevLastAbs || 0);
        return absList;
      }
      let firstAbs = firstTime;
      if (prevLastAbs !== null) {
        let gap = (firstTime - (prevLastAbs % 86400) + 86400) % 86400;
        if (gap > 6 * 3600) gap = 0;
        firstAbs = prevLastAbs + gap;
      }
      startsAbs.push(firstAbs);
      let abs = firstAbs, prev = null;
      for (let i = 0; i < times.length; i++) {
        const t = times[i];
        if (t === null) continue;
        if (prev === null) abs = firstAbs;
        else {
          let d = (t - prev + 86400) % 86400;
          if (d > 6 * 3600) d = 0;
          abs += d;
        }
        absList[i] = abs;
        prev = t;
      }
      prevLastAbs = abs;
      return absList;
    });

    const origin = startsAbs[0] || 0;
    const span = Math.max(0, (prevLastAbs || 0) - origin);
    const endMs = mode === 'start' ? now.getTime() + span * 1000 : now.getTime();
    const startMs = endMs - span * 1000;
    const map = (abs) => new Date(startMs + (abs - origin) * 1000);

    return { startsAbs, absPerLine, map, startMs, endMs, span };
  }

  function applyTimeline(processedFiles, timeline, crlfFlags) {
    return processedFiles.map((file, fi) => {
      const absList = timeline.absPerLine[fi];
      let retimed = 0;
      const out = file.lines.map((line, i) => {
        if (!TS_PREFIX.test(line)) return line;
        if (absList[i] === null) return line;
        retimed++;
        return '[' + fmtTime(timeline.map(absList[i])) + ']' + line.slice(10);
      });
      file.stats.retimed = retimed;
      const startDate = timeline.map(timeline.startsAbs[fi] || 0);
      return { lines: out, text: out.join(crlfFlags[fi] ? '\r\n' : '\n'), startDate };
    });
  }

  /* ------------------------- gzip + zip ------------------------- */

  const CRC_TABLE = (function () {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function gzipStored(bytes) {
    const out = [];
    const push = (arr) => out.push(arr);
    push(new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xff]));
    let off = 0;
    do {
      const len = Math.min(65535, bytes.length - off);
      const last = off + len >= bytes.length ? 1 : 0;
      const hdr = new Uint8Array([last, len & 0xff, (len >>> 8) & 0xff, (~len) & 0xff, ((~len) >>> 8) & 0xff]);
      push(hdr);
      push(bytes.subarray(off, off + len));
      off += len;
    } while (off < bytes.length);
    const crc = crc32(bytes);
    const trailer = new Uint8Array([crc & 0xff, (crc >>> 8) & 0xff, (crc >>> 16) & 0xff, (crc >>> 24) & 0xff,
      bytes.length & 0xff, (bytes.length >>> 8) & 0xff, (bytes.length >>> 16) & 0xff, (bytes.length >>> 24) & 0xff]);
    push(trailer);
    let total = 0;
    for (const part of out) total += part.length;
    const res = new Uint8Array(total);
    let p = 0;
    for (const part of out) { res.set(part, p); p += part.length; }
    return res;
  }

  async function gzipText(text) {
    const bytes = new TextEncoder().encode(text);
    if (typeof CompressionStream !== 'undefined') {
      try {
        const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
        return new Uint8Array(await new Response(stream).arrayBuffer());
      } catch (_) { /* fall through to stored gzip */ }
    }
    return gzipStored(bytes);
  }

  async function gunzipBytes(buf) {
    if (typeof DecompressionStream !== 'undefined') {
      const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    // minimal stored-deflate fallback
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    let pos = 10;
    if (buf[3] & 0x04) { pos += 2 + view.getUint16(pos, true); }
    const chunks = [];
    while (pos < buf.length - 8) {
      const last = buf[pos] & 1;
      const type = (buf[pos] >> 1) & 3;
      const len = view.getUint16(pos + 1, true);
      if (type !== 0) throw new Error('This browser cannot decompress the uploaded .gz file.');
      chunks.push(buf.subarray(pos + 5, pos + 5 + len));
      pos += 5 + len;
      if (last) break;
    }
    const total = chunks.reduce((a, b) => a + b.length, 0);
    const res = new Uint8Array(total);
    let p = 0;
    for (const c of chunks) { res.set(c, p); p += c.length; }
    return res;
  }

  function dosDateTime(date) {
    const year = Math.max(1980, date.getFullYear());
    return {
      time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
      date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
    };
  }

  function createZip(entries) {
    const enc = new TextEncoder();
    const locals = [], centrals = [];
    let offset = 0;
    for (const e of entries) {
      const name = enc.encode(e.name);
      const data = e.data;
      const crc = crc32(data);
      const dt = dosDateTime(e.date || new Date());
      const lh = new Uint8Array(30 + name.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8
      lv.setUint16(8, 0, true);      // store
      lv.setUint16(10, dt.time, true);
      lv.setUint16(12, dt.date, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, name.length, true);
      lv.setUint16(28, 0, true);
      lh.set(name, 30);
      locals.push(lh, data);

      const ch = new Uint8Array(46 + name.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, dt.time, true);
      cv.setUint16(14, dt.date, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, name.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      ch.set(name, 46);
      centrals.push(ch);
      offset += lh.length + data.length;
    }
    const centralSize = centrals.reduce((a, b) => a + b.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    const all = [...locals, ...centrals, eocd];
    const total = all.reduce((a, b) => a + b.length, 0);
    const out = new Uint8Array(total);
    let p = 0;
    for (const part of all) { out.set(part, p); p += part.length; }
    return out;
  }

  async function inflateRaw(bytes) {
    if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot read deflated zip entries.');
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function parseZip(buf) {
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    let eocd = -1;
    for (let i = buf.length - 22; i >= 0; i--) {
      if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Invalid zip archive.');
    const count = view.getUint16(eocd + 10, true);
    let pos = view.getUint32(eocd + 16, true);
    const enc = new TextDecoder();
    const out = [];
    for (let i = 0; i < count; i++) {
      if (view.getUint32(pos, true) !== 0x02014b50) break;
      const method = view.getUint16(pos + 10, true);
      const compSize = view.getUint32(pos + 20, true);
      const nameLen = view.getUint16(pos + 28, true);
      const extraLen = view.getUint16(pos + 30, true);
      const commentLen = view.getUint16(pos + 32, true);
      const localOff = view.getUint32(pos + 42, true);
      const name = enc.decode(buf.subarray(pos + 46, pos + 46 + nameLen));
      const lName = view.getUint16(localOff + 26, true);
      const lExtra = view.getUint16(localOff + 28, true);
      const dataStart = localOff + 30 + lName + lExtra;
      const raw = buf.subarray(dataStart, dataStart + compSize);
      if (!name.endsWith('/')) {
        const data = method === 0 ? raw : await inflateRaw(raw);
        out.push({ name, text: new TextDecoder().decode(data) });
      }
      pos += 46 + nameLen + extraLen + commentLen;
    }
    return out;
  }

  /* ------------------------- main pipeline ------------------------- */

  function builtInFiles() {
    const s = root.LOG_SAMPLES;
    return [
      { name: '2026-12-30-1.log.gz', text: s.session1.text, crlf: s.session1.crlf },
      { name: '2026-12-30-2.log.gz', text: s.session2.text, crlf: s.session2.crlf },
      { name: 'latest.log', text: s.latest.text, crlf: s.latest.crlf },
    ];
  }

  async function generate(opts) {
    const now = opts.now || new Date();
    const terms = parseTerms(opts.bannedTerms);
    const sources = (opts.files && opts.files.length ? opts.files : builtInFiles()).slice();
    // Keep the canonical order: two dated sessions, then latest.log
    sources.sort((a, b) => {
      const al = /^latest\.log$/i.test(a.name) ? 2 : 0;
      const bl = /^latest\.log$/i.test(b.name) ? 2 : 0;
      return al - bl || a.name.localeCompare(b.name);
    });

    const processed = sources.map((f) => processLines(f.text.replace(/\r\n/g, '\n').split('\n'), opts));
    const timeline = buildTimeline(processed, now, opts.timing || 'end');
    const timed = applyTimeline(processed, timeline, sources.map((f) => !!f.crlf));

    const built = [];
    for (let i = 0; i < timed.length; i++) {
      const src = sources[i];
      const isLatest = /^latest\.log$/i.test(src.name);
      const startDate = timed[i].startDate;
      const name = isLatest ? 'latest.log' : fmtDate(startDate) + '-' + (built.filter((x) => !x.isLatest).length + 1) + '.log.gz';
      const bytes = new TextEncoder().encode(timed[i].text);
      const gz = isLatest ? null : await gzipText(timed[i].text);
      const violations = terms.filter((t) => bannedMatch(timed[i].text, terms) === t);
      built.push({
        name,
        text: timed[i].text,
        bytes: isLatest ? bytes : gz,
        rawSize: bytes.length,
        size: isLatest ? bytes.length : gz.length,
        isLatest,
        date: startDate,
        stats: processed[i].stats,
        violations,
      });
    }

    const zipBytes = createZip(built.map((f) => ({ name: f.name, data: f.bytes, date: f.date })));
    const totalRemoved = built.reduce((a, f) => ({
      combined: a.combined + f.stats.removed.combined,
      appleskin: a.appleskin + f.stats.removed.appleskin,
    }), { combined: 0, appleskin: 0 });
    const violations = built.flatMap((f) => f.violations.map((v) => f.name + ': ' + v));
    const totalDeletedLines = built.reduce((a, f) => a + f.stats.deletedLines, 0);

    return { files: built, zipBytes, totalRemoved, totalDeletedLines, terms, violations, now, timeline };
  }

  async function ingestFiles(fileList) {
    const collected = [];
    for (const file of Array.from(fileList)) {
      const lower = file.name.toLowerCase();
      const buf = new Uint8Array(await file.arrayBuffer());
      if (lower.endsWith('.zip')) {
        collected.push(...await parseZip(buf));
      } else if (lower.endsWith('.gz')) {
        const raw = await gunzipBytes(buf);
        collected.push({ name: file.name.replace(/\.gz$/i, ''), text: new TextDecoder().decode(raw) });
      } else {
        collected.push({ name: file.name, text: new TextDecoder().decode(buf) });
      }
    }
    const normalized = collected.map((f) => ({
      name: f.name.replace(/^.*[\\/]/, ''),
      text: f.text.replace(/\r\n/g, '\n'),
      crlf: /\r\n/.test(f.text),
    })).filter((f) => /\.(log|gz|txt)$/i.test(f.name) || /^\d{4}-\d{2}-\d{2}/.test(f.name));

    const dated = normalized.filter((f) => !/^latest\.log$/i.test(f.name))
      .sort((a, b) => b.name.localeCompare(a.name)).slice(0, 2);
    const latest = normalized.filter((f) => /^latest\.log$/i.test(f.name)).slice(0, 1);
    const chosen = [...dated.reverse(), ...latest];
    if (!chosen.length) throw new Error('No .log or .log.gz files found in the upload.');
    return chosen;
  }

  function download(bytes, filename) {
    if (typeof document === 'undefined') return;
    const blob = new Blob([bytes], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  return {
    DEFAULT_BANNED_TERMS, parseTerms, bannedMatch, normalizeForMatch,
    generate, ingestFiles, download, createZip, gzipText,
    sanitizeId, displayName, fmtBytes, fmtClock, fmtDate, fmtTime,
  };
});

(function () {
  'use strict';

  const G = window.LogGenerator;
  const $ = (id) => document.getElementById(id);

  const state = {
    modA: 'adin',
    modB: 'echo',
    timing: 'end',
    bannedTerms: G.DEFAULT_BANNED_TERMS,
    customFiles: null,
    result: null,
    activeFile: 0,
    search: '',
  };

  let toastTimer = null;
  function toast(msg, isError) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.toggle('error', !!isError);
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
  }

  function esc(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function highlight(text, query) {
    let html = esc(text);
    if (query) {
      const q = esc(query).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      html = html.replace(new RegExp('(' + q + ')', 'gi'), '<mark>$1</mark>');
    }
    return html;
  }

  function updateClock() {
    const now = new Date();
    $('clockValue').textContent = G.fmtTime(now);
    $('footerStamp').textContent = G.fmtClock(now);
  }

  function updateModPreview() {
    const a = G.sanitizeId(state.modA, 'adin');
    const b = G.sanitizeId(state.modB, 'echo');
    $('modPreview').innerHTML =
      esc(G.displayName(a) + ' 1.0.0 loaded (Click GUI, Keybinds, Config)') + '<br>' +
      esc(G.displayName(b) + ' 26.2 loaded (Auto Crystal, Auto Totem, Key Pearl, Crystal Optimizer)');
  }

  function renderFileList(result) {
    $('fileList').innerHTML = result.files.map((f, i) =>
      '<div class="file-row" role="listitem">' +
        '<span class="ext">' + (f.isLatest ? 'TXT' : 'GZ') + '</span>' +
        '<span class="fname" title="' + esc(f.name) + '">' + esc(f.name) + '</span>' +
        '<span class="fdate">' + esc(G.fmtClock(f.date)) + '</span>' +
        '<span class="fsize">' + esc(G.fmtBytes(f.size)) + '</span>' +
      '</div>'
    ).join('');
    $('tabs').innerHTML = result.files.map((f, i) =>
      '<button class="tab' + (i === state.activeFile ? ' active' : '') + '" type="button" role="tab" data-tab="' + i + '">' +
        esc(f.name) + '</button>'
    ).join('');
    $('zipSize').textContent = G.fmtBytes(result.zipBytes.length);
    const clean = result.violations.length === 0;
    const badge = $('cleanBadge');
    badge.classList.toggle('dirty', !clean);
    badge.innerHTML = clean ? '<span class="check-mark">✓</span> CLEAN' : '✕ ' + result.violations.length + ' MATCH';
    badge.title = clean ? 'No forbidden client or mod identifiers remain' : result.violations.join(' | ');
    const byTerm = result.files.reduce((acc, f) => {
      for (const k in f.stats.removedByTerm) acc[k] = (acc[k] || 0) + f.stats.removedByTerm[k];
      return acc;
    }, {});
    const terms = G.parseTerms(state.bannedTerms);
    $('termStats').innerHTML = terms.map((t) =>
      '<span class="term-chip' + (!byTerm[t] ? ' zero' : '') + '">' + esc(t) + ' <b>' + (byTerm[t] || 0) + '</b></span>'
    ).join('') + '<span class="term-chip"><b>' + result.totalDeletedLines + '</b> lines removed</span>';
  }

  function renderViewer() {
    const result = state.result;
    if (!result) return;
    const f = result.files[state.activeFile] || result.files[0];
    if (!f) return;
    const lines = f.text.split('\n');
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    const query = state.search.trim();
    const modRe = new RegExp('\\b(' + G.sanitizeId(state.modA, 'adin') + '|' + G.sanitizeId(state.modB, 'echo') + '|' +
      G.displayName(G.sanitizeId(state.modA, 'adin')) + '|' + G.displayName(G.sanitizeId(state.modB, 'echo')) + ')\\b', 'i');

    const chunks = [];
    let matches = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      let html = highlight(line, query);
      if (query) {
        const lower = line.toLowerCase(), q = query.toLowerCase();
        let idx = lower.indexOf(q);
        while (idx >= 0) { matches++; idx = lower.indexOf(q, idx + q.length); }
      }
      const ts = line.match(/^\[\d\d:\d\d:\d\d\]/);
      if (ts) html = '<span class="ts">' + html.slice(0, 10) + '</span>' + html.slice(10);
      const lvl = line.match(/\[(INFO|WARN|ERROR)\]/);
      if (lvl) {
        const pos = html.indexOf('[' + lvl[1] + ']');
        if (pos >= 0) html = html.slice(0, pos) + '<span class="level">' + html.slice(pos, pos + lvl[0].length) + '</span>' + html.slice(pos + lvl[0].length);
      }
      const cls = ['log-line'];
      if (modRe.test(line)) cls.push('is-mod');
      if (/\bWARN\]/.test(line)) cls.push('is-warn');
      if (/\bERROR\]/.test(line)) cls.push('is-error');
      chunks.push('<div class="' + cls.join(' ') + '"><span class="ln">' + (i + 1) + '</span><span class="txt">' + html + '</span></div>');
    }
    $('viewer').innerHTML = chunks.join('');
    $('viewLines').textContent = lines.length + ' lines';
    $('viewSize').textContent = G.fmtBytes(f.rawSize) + ' raw / ' + G.fmtBytes(f.size) + ' stored';
    $('viewRange').textContent = (lines.find((l) => /^\[\d\d:\d\d:\d\d\]/.test(l)) || '').slice(1, 9) + ' – ' +
      (lines.slice().reverse().find((l) => /^\[\d\d:\d\d:\d\d\]/.test(l)) || '').slice(1, 9);
    $('viewMatches').textContent = query ? matches + ' match' + (matches === 1 ? '' : 'es') : '';
  }

  async function build(options) {
    const opts = {
      modA: state.modA,
      modB: state.modB,
      timing: state.timing,
      bannedTerms: state.bannedTerms,
      now: new Date(),
      files: state.customFiles,
    };
    const result = await G.generate(opts);
    state.result = result;
    if (state.activeFile >= result.files.length) state.activeFile = 0;
    renderFileList(result);
    renderViewer();
    $('lastBuildStatus').textContent = 'BUILT ' + G.fmtClock(result.now);
    if (options && options.download) {
      G.download(result.zipBytes, 'logs.zip');
      toast('Downloaded logs.zip · ' + G.fmtBytes(result.zipBytes.length) + ' · ' + G.fmtClock(result.now));
    }
    return result;
  }

  function wire() {
    $('themeBtn').addEventListener('click', () => {
      const root = document.documentElement;
      const next = root.dataset.theme === 'graphite' ? 'paper' : 'graphite';
      root.dataset.theme = next;
      try { localStorage.setItem('lfg-theme', next); } catch (_) {}
    });

    for (const id of ['modA', 'modB']) {
      $(id).addEventListener('input', () => {
        state[id] = $(id).value;
        updateModPreview();
        build();
      });
      $(id).addEventListener('blur', () => {
        $(id).value = G.sanitizeId(state[id], id === 'modA' ? 'adin' : 'echo');
        state[id] = $(id).value;
        updateModPreview();
        build();
      });
    }
    $('timing').addEventListener('change', () => {
      state.timing = $('timing').value;
      build();
    });
    $('bannedTerms').addEventListener('input', () => {
      state.bannedTerms = $('bannedTerms').value;
      build();
    });
    $('downloadBtn').addEventListener('click', () => build({ download: true }).catch((e) => toast(e.message, true)));
    $('refreshBtn').addEventListener('click', () => {
      build().then(() => toast('Timestamps refreshed to ' + G.fmtClock(new Date())));
    });
    $('search').addEventListener('input', () => {
      state.search = $('search').value;
      renderViewer();
    });
    $('tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tab]');
      if (!btn) return;
      state.activeFile = +btn.dataset.tab;
      document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', +t.dataset.tab === state.activeFile));
      renderViewer();
    });

    const zone = $('dropzone');
    const input = $('fileInput');
    async function handleFiles(files) {
      if (!files || !files.length) return;
      try {
        const chosen = await G.ingestFiles(files);
        state.customFiles = chosen;
        $('sourceStatus').textContent = 'SOURCE: ' + chosen.length + ' UPLOADED FILE' + (chosen.length === 1 ? '' : 'S');
        $('resetSource').hidden = false;
        await build();
        toast('Loaded ' + chosen.length + ' uploaded log file(s)');
      } catch (err) {
        toast(err.message || 'Could not read uploaded files', true);
      }
      input.value = '';
    }
    input.addEventListener('change', () => handleFiles(input.files));
    ['dragenter', 'dragover'].forEach((ev) => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.add('drag'); }));
    ['dragleave', 'drop'].forEach((ev) => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.remove('drag'); }));
    zone.addEventListener('drop', (e) => handleFiles(e.dataTransfer.files));
    $('resetSource').addEventListener('click', () => {
      state.customFiles = null;
      $('sourceStatus').textContent = 'SOURCE: BUNDLED SAMPLES (30 DEC)';
      $('resetSource').hidden = true;
      build().then(() => toast('Restored bundled samples'));
    });
  }

  function init() {
    try {
      if (localStorage.getItem('lfg-theme') === 'graphite') document.documentElement.dataset.theme = 'graphite';
    } catch (_) {}
    updateClock();
    setInterval(updateClock, 1000);
    updateModPreview();
    wire();
    build();
  }

  init();
})();

/* Zweedse puzzel maker - gebruikersinterface */
(function () {
  'use strict';

  var Gen = window.ZPGen, Imp = window.ZPImport, Xl = window.XlsxMini, Store = window.ZPStore;
  var EMPTY = Gen.EMPTY, LETTER = Gen.LETTER, CLUE = Gen.CLUE, ACROSS = Gen.ACROSS, DOWN = Gen.DOWN;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  var state = {
    words: [],          // woordenbank (rijen uit de database)
    puzzle: null,
    user: [], bad: [],  // ingevulde letters en fout-markeringen per cel
    sel: null,          // {i, dir, clueCell}
    showSol: false,
    shown: 200          // aantal zichtbare rijen in de woordenlijst
  };
  var cellEls = [];

  /* =========================================================
     Tabs + opslag
     ========================================================= */
  function initTabs() {
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (b) {
      b.addEventListener('click', function () {
        Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (x) { x.classList.toggle('active', x === b); });
        $('tab-make').hidden = b.dataset.tab !== 'make';
        $('tab-words').hidden = b.dataset.tab !== 'words';
      });
    });
    var badge = $('storeBadge');
    badge.textContent = Store.label;
    badge.classList.toggle('local', !Store.isRemote);
  }

  async function reloadWords() {
    try {
      state.words = await Store.loadAll();
    } catch (e) {
      $('genStatus').textContent = 'Woordenbank laden mislukt: ' + e.message;
      $('genStatus').className = 'status err';
      state.words = [];
    }
    $('wordCountBadge').textContent = '(' + state.words.length + ')';
    renderWordList();
    renderSources();
  }

  /* =========================================================
     Puzzel genereren
     ========================================================= */
  function onGenerate() {
    var status = $('genStatus');
    if (state.words.length < 10) {
      status.className = 'status err';
      status.textContent = 'De woordenbank is (bijna) leeg. Upload eerst een Excel-bestand op het tabblad Woordenbank.';
      return;
    }
    var parts = $('sizeSelect').value.split('x');
    var cols = parseInt(parts[0], 10), rows = parseInt(parts[1], 10);
    status.className = 'status';
    status.textContent = 'Puzzel wordt gemaakt…';
    $('genBtn').disabled = true;
    setTimeout(function () {
      var p = null;
      try {
        p = Gen.generate(state.words.map(function (w) { return { answer: w.answer, clue: w.clue }; }), { cols: cols, rows: rows });
      } catch (e) { console.error(e); }
      $('genBtn').disabled = false;
      if (!p || p.stats.words < 3) {
        status.className = 'status err';
        status.textContent = 'Er kon geen puzzel worden gemaakt. Voeg meer woorden toe (liefst 100+) en probeer opnieuw.';
        return;
      }
      status.className = 'status ok';
      status.textContent = 'Klaar: ' + p.stats.words + ' woorden in een raster van ' + p.C + ' × ' + p.R +
        ' (' + Math.round(p.stats.density * 100) + '% gevuld).' +
        (p.stats.words < 12 ? ' Tip: met meer woorden in de woordenbank worden puzzels vollediger.' : '');
      loadPuzzle(p);
    }, 40);
  }

  /* =========================================================
     Raster tekenen (scherm en print)
     ========================================================= */
  // Kiest de grootste lettergrootte (als fractie van de celgrootte) waarbij de tekst nog in het vakje past
  var FIT_SIZES = [0.30, 0.26, 0.23, 0.20, 0.18, 0.16, 0.145, 0.13, 0.12, 0.11, 0.10];
  function clueK(text, two) {
    var words = String(text).split(/\s+/).filter(Boolean);
    var longest = words.reduce(function (m, w) { return Math.max(m, w.length); }, 1);
    var maxH = two ? 0.34 : 0.78, maxW = 0.70;
    for (var q = 0; q < FIT_SIZES.length; q++) {
      var k = FIT_SIZES[q], cap = Math.floor(maxW / (0.6 * k));
      if (cap < longest) continue;
      var lines = 1, cur = 0;
      for (var z = 0; z < words.length; z++) {
        var len = words[z].length;
        if (cur === 0) cur = len;
        else if (cur + 1 + len <= cap) cur += 1 + len;
        else { lines++; cur = len; }
      }
      if (lines * k * 1.1 <= maxH) return k;
    }
    return 0.095;
  }

  function buildGridHTML(p, opts) {
    var html = '<div class="pgrid" style="width:calc(var(--cs) * ' + p.C + ');height:calc(var(--cs) * ' + p.R + ');grid-template-columns:repeat(' + p.C + ',var(--cs));grid-template-rows:repeat(' + p.R + ',var(--cs))">';
    for (var i = 0; i < p.cells.length; i++) {
      var x = p.cells[i];
      if (x.t === CLUE) {
        var a = x.ca >= 0 ? p.words[x.ca] : null, d = x.cd >= 0 ? p.words[x.cd] : null, two = !!(a && d);
        html += '<div class="cell clue' + (two ? ' two' : '') + '" data-i="' + i + '">';
        if (a) html += '<div class="cl cl-a"><span style="font-size:calc(var(--cs) * ' + clueK(a.clue, two) + ')">' + esc(a.clue) + '</span></div>';
        if (d) html += '<div class="cl cl-d"><span style="font-size:calc(var(--cs) * ' + clueK(d.clue, two) + ')">' + esc(d.clue) + '</span></div>';
        html += '</div>';
      } else if (x.t === LETTER) {
        html += '<div class="cell letter" data-i="' + i + '"><span class="l">' + (opts && opts.solution ? esc(x.ch) : '') + '</span></div>';
      } else {
        html += '<div class="cell blank"></div>';
      }
    }
    return html + '</div>';
  }

  function screenCellSize(p) {
    var w = $('gridWrap').clientWidth || 600;
    return Math.max(34, Math.min(52, Math.floor((w - 6) / p.C)));
  }

  function loadPuzzle(p) {
    state.puzzle = p;
    state.user = new Array(p.cells.length).fill('');
    state.bad = new Array(p.cells.length).fill(false);
    state.sel = null;
    state.showSol = false;
    $('solBtn').textContent = 'Toon oplossing';
    $('playMsg').textContent = '';
    $('playMsg').className = 'status';
    $('puzzleArea').hidden = false;
    drawScreenGrid();
    // selecteer het eerste across-woord zodat je direct kunt typen
    if (p.words.length) {
      var w = p.words[0];
      state.sel = { i: w.cells[0], dir: w.dir, clueCell: null };
    }
    render();
  }

  function drawScreenGrid() {
    var p = state.puzzle; if (!p) return;
    var host = $('gridHost');
    host.style.setProperty('--cs', screenCellSize(p) + 'px');
    host.innerHTML = buildGridHTML(p, { solution: false });
    cellEls = [];
    Array.prototype.forEach.call(host.querySelectorAll('[data-i]'), function (el) { cellEls[+el.dataset.i] = el; });
  }

  /* =========================================================
     Spelen
     ========================================================= */
  function curWord() {
    var p = state.puzzle, s = state.sel; if (!p || !s) return null;
    var id = s.dir === ACROSS ? p.wa[s.i] : p.wd[s.i];
    return id >= 0 ? p.words[id] : null;
  }

  function render() {
    var p = state.puzzle; if (!p) return;
    var w = curWord(), inWord = {}, clueCells = {};
    if (w) {
      w.cells.forEach(function (i) { inWord[i] = true; });
      var dr = w.dir === DOWN ? 1 : 0, dc = w.dir === ACROSS ? 1 : 0;
      clueCells[(w.r - dr) * p.C + (w.c - dc)] = true;
    }
    for (var i = 0; i < p.cells.length; i++) {
      var el = cellEls[i], x = p.cells[i];
      if (!el) continue;
      if (x.t === LETTER) {
        var shown = state.showSol ? x.ch : state.user[i];
        el.firstChild.textContent = shown || '';
        el.classList.toggle('hl', !!inWord[i]);
        el.classList.toggle('cur', !!(state.sel && state.sel.i === i));
        el.classList.toggle('bad', !!state.bad[i] && !state.showSol);
        el.classList.toggle('sol', state.showSol);
      } else if (x.t === CLUE) {
        el.classList.toggle('hlc', !!clueCells[i]);
      }
    }
    var bar = $('clueBar');
    if (w) {
      bar.innerHTML = '<span class="dirtag">' + (w.dir === ACROSS ? '→ rechts' : '↓ omlaag') + '</span>' + esc(w.clue) + ' <span class="hint">(' + w.answer.length + ' letters)</span>';
    } else {
      bar.textContent = 'Kies een vakje om te beginnen.';
    }
  }

  function focusKbd() {
    try { $('kbd').focus({ preventScroll: true }); } catch (e) { $('kbd').focus(); }
  }

  function selectCell(i) {
    var p = state.puzzle; if (!p) return;
    var x = p.cells[i], s = state.sel;
    if (x.t === CLUE) {
      var wid;
      if (x.ca >= 0 && x.cd >= 0) wid = (s && s.clueCell === i && p.words[x.ca].cells[0] === s.i && s.dir === ACROSS) ? x.cd : x.ca;
      else wid = x.ca >= 0 ? x.ca : x.cd;
      if (wid < 0) return;
      var w = p.words[wid];
      state.sel = { i: w.cells[0], dir: w.dir, clueCell: i };
    } else if (x.t === LETTER) {
      var dir = s ? s.dir : ACROSS;
      var has = [p.wa[i] >= 0, p.wd[i] >= 0];
      if (s && s.i === i && has[0] && has[1]) dir = 1 - dir;
      else if (!has[dir]) dir = 1 - dir;
      state.sel = { i: i, dir: dir, clueCell: null };
    } else return;
    render();
    focusKbd();
  }

  function typeLetter(ch) {
    var p = state.puzzle, s = state.sel; if (!p || !s || state.showSol) return;
    state.user[s.i] = ch; state.bad[s.i] = false;
    var w = curWord();
    if (w) {
      var k = w.cells.indexOf(s.i);
      if (k >= 0 && k < w.cells.length - 1) s.i = w.cells[k + 1];
    }
    s.clueCell = null;
    render();
    checkWin();
  }

  function backspace() {
    var s = state.sel; if (!s || state.showSol) return;
    if (state.user[s.i]) { state.user[s.i] = ''; state.bad[s.i] = false; }
    else {
      var w = curWord();
      if (w) {
        var k = w.cells.indexOf(s.i);
        if (k > 0) { s.i = w.cells[k - 1]; state.user[s.i] = ''; state.bad[s.i] = false; }
      }
    }
    render();
  }

  function moveSel(dr, dc) {
    var p = state.puzzle, s = state.sel; if (!p || !s) return;
    var r = Math.floor(s.i / p.C), c = s.i % p.C;
    for (;;) {
      r += dr; c += dc;
      if (r < 0 || c < 0 || r >= p.R || c >= p.C) return;
      var i = r * p.C + c;
      if (p.cells[i].t === LETTER) {
        s.i = i; s.clueCell = null;
        var want = dr !== 0 ? DOWN : ACROSS;
        if ((want === ACROSS ? p.wa[i] : p.wd[i]) >= 0) s.dir = want;
        else if ((s.dir === ACROSS ? p.wa[i] : p.wd[i]) < 0) s.dir = 1 - s.dir;
        render();
        return;
      }
    }
  }

  function checkWin() {
    var p = state.puzzle, ok = true, filled = true;
    for (var i = 0; i < p.cells.length; i++) {
      if (p.cells[i].t !== LETTER) continue;
      if (!state.user[i]) { filled = false; ok = false; break; }
      if (state.user[i] !== p.cells[i].ch) ok = false;
    }
    var m = $('playMsg');
    if (filled && ok) { m.className = 'status ok'; m.textContent = '🎉 Gefeliciteerd, de puzzel is helemaal goed opgelost!'; }
    else if (filled) { m.className = 'status err'; m.textContent = 'Alles is ingevuld, maar er zitten nog fouten in. Druk op Controleer.'; }
    else if (m.className !== 'status') { m.className = 'status'; m.textContent = ''; }
  }

  function onCheck() {
    var p = state.puzzle; if (!p) return;
    var wrong = 0, empty = 0;
    for (var i = 0; i < p.cells.length; i++) {
      if (p.cells[i].t !== LETTER) continue;
      if (!state.user[i]) { empty++; state.bad[i] = false; continue; }
      state.bad[i] = state.user[i] !== p.cells[i].ch;
      if (state.bad[i]) wrong++;
    }
    var m = $('playMsg');
    if (wrong === 0 && empty === 0) { m.className = 'status ok'; m.textContent = '🎉 Alles klopt!'; }
    else if (wrong === 0) { m.className = 'status ok'; m.textContent = 'Tot nu toe alles goed. Nog ' + empty + ' vakjes open.'; }
    else { m.className = 'status err'; m.textContent = wrong + ' vakje(s) zijn fout (rood). Nog ' + empty + ' leeg.'; }
    render();
  }

  function onHint() {
    var p = state.puzzle, s = state.sel; if (!p || !s) return;
    state.user[s.i] = p.cells[s.i].ch; state.bad[s.i] = false;
    render(); checkWin();
  }

  function onClear() {
    var p = state.puzzle; if (!p) return;
    state.user = new Array(p.cells.length).fill('');
    state.bad = new Array(p.cells.length).fill(false);
    $('playMsg').textContent = ''; $('playMsg').className = 'status';
    render();
  }

  function onToggleSolution() {
    state.showSol = !state.showSol;
    $('solBtn').textContent = state.showSol ? 'Verberg oplossing' : 'Toon oplossing';
    render();
  }

  function initPlay() {
    $('gridHost').addEventListener('click', function (e) {
      var el = e.target.closest('[data-i]');
      if (el && el.classList.contains('cell')) selectCell(+el.dataset.i);
    });
    var kbd = $('kbd');
    kbd.addEventListener('keydown', function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      var k = e.key;
      if (k === 'Backspace') { e.preventDefault(); backspace(); }
      else if (k === 'Delete') { e.preventDefault(); if (state.sel && !state.showSol) { state.user[state.sel.i] = ''; state.bad[state.sel.i] = false; render(); } }
      else if (k === 'ArrowLeft') { e.preventDefault(); moveSel(0, -1); }
      else if (k === 'ArrowRight') { e.preventDefault(); moveSel(0, 1); }
      else if (k === 'ArrowUp') { e.preventDefault(); moveSel(-1, 0); }
      else if (k === 'ArrowDown') { e.preventDefault(); moveSel(1, 0); }
      else if (k === ' ' || k === 'Tab' || k === 'Enter') {
        e.preventDefault();
        if (state.sel) selectCell(state.sel.i);  // wisselt van richting als dat kan
      }
      else if (k.length === 1) {
        e.preventDefault();
        var l = Gen.normalizeAnswer(k);
        if (l.length === 1) typeLetter(l);
      }
    });
    kbd.addEventListener('input', function () {  // mobiele toetsenborden
      var v = kbd.value; kbd.value = '';
      var l = Gen.normalizeAnswer(v.slice(-1));
      if (l.length === 1) typeLetter(l);
    });
    $('checkBtn').addEventListener('click', onCheck);
    $('hintBtn').addEventListener('click', onHint);
    $('clearBtn').addEventListener('click', onClear);
    $('solBtn').addEventListener('click', onToggleSolution);
    $('printBtn').addEventListener('click', onPrint);
    var t;
    window.addEventListener('resize', function () {
      clearTimeout(t);
      t = setTimeout(function () { if (state.puzzle) { drawScreenGrid(); render(); } }, 150);
    });
  }

  /* =========================================================
     Printen
     ========================================================= */
  function onPrint() {
    var p = state.puzzle; if (!p) return;
    var title = $('titleInput').value.trim() || 'Zweedse puzzel';
    var cs = Math.min(17, 188 / p.C, 215 / p.R);
    var html = '<div class="print-page"><h1>' + esc(title) + '</h1><div class="pwrap" style="--cs:' + cs.toFixed(2) + 'mm">' +
      buildGridHTML(p, { solution: false }) + '</div><div class="foot">' + p.stats.words + ' woorden</div></div>';
    if ($('printSol').checked) {
      var cs2 = Math.min(10, 150 / p.C, 200 / p.R);
      html += '<div class="print-page"><h2>Oplossing – ' + esc(title) + '</h2><div class="pwrap" style="--cs:' + cs2.toFixed(2) + 'mm">' +
        buildGridHTML(p, { solution: true }) + '</div></div>';
    }
    $('printRoot').innerHTML = html;
    setTimeout(function () { window.print(); }, 60);
  }

  /* =========================================================
     Woordenbank: upload, lijst, export
     ========================================================= */
  async function handleFiles(fileList) {
    var report = $('importReport');
    report.innerHTML = '';
    var files = Array.prototype.slice.call(fileList);
    for (var f = 0; f < files.length; f++) {
      var file = files[f];
      var box = document.createElement('div');
      box.className = 'file';
      box.innerHTML = '<strong>' + esc(file.name) + '</strong> – bezig…';
      report.appendChild(box);
      try {
        if (!/\.xlsx$/i.test(file.name)) throw new Error('Alleen .xlsx-bestanden worden ondersteund (sla een .xls of .csv eerst op als Excel-werkmap).');
        var sheet = await Xl.readXlsx(await file.arrayBuffer());
        var parsed = Imp.parseWordRows(sheet.rows, file.name);
        var existing = new Set(state.words.map(function (w) { return w.answer + '|' + (w.clue_key || Gen.normalizeClueKey(w.clue)); }));
        var fresh = parsed.words.filter(function (w) { return !existing.has(w.answer + '|' + w.clue_key); });
        var already = parsed.words.length - fresh.length;
        var added = fresh.length ? await Store.addMany(fresh) : 0;
        already += fresh.length - added;
        await reloadWords();
        var inv = parsed.invalid;
        var html = '<strong>' + esc(file.name) + '</strong> (werkblad “' + esc(sheet.sheetName) + '”): ' +
          parsed.total + ' regels gelezen → <strong>' + added + ' nieuw toegevoegd</strong>, ' + already + ' al aanwezig, ' + inv.length + ' overgeslagen.';
        if (!parsed.headerFound) html += '<br><span class="hint">Geen kopregel “Vraag/Antwoord” gevonden: kolom A is als vraag en kolom B als antwoord gelezen.</span>';
        if (parsed.longClues) html += '<br><span class="hint">Let op: ' + parsed.longClues + (parsed.longClues === 1 ? ' vraag is' : ' vragen zijn') + ' langer dan 40 tekens; dat past slecht in een vakje.</span>';
        if (inv.length) {
          html += '<ul>' + inv.slice(0, 15).map(function (x) {
            return '<li>Regel ' + x.line + ': ' + esc(x.reason) + (x.answer ? ' (“' + esc(x.answer) + '”)' : '') + '</li>';
          }).join('') + (inv.length > 15 ? '<li>… en ' + (inv.length - 15) + ' meer</li>' : '') + '</ul>';
        }
        box.innerHTML = html;
      } catch (e) {
        box.className = 'file err';
        box.innerHTML = '<strong>' + esc(file.name) + '</strong>: ' + esc(e.message);
      }
    }
    $('fileInput').value = '';
  }

  function renderSources() {
    var groups = {};
    state.words.forEach(function (w) { var k = w.source_file || '(onbekend)'; groups[k] = (groups[k] || 0) + 1; });
    var names = Object.keys(groups).sort();
    var host = $('sourceList');
    if (!names.length) { host.innerHTML = '<span class="hint">Nog geen woorden. Upload hierboven een Excel-bestand.</span>'; return; }
    host.innerHTML = names.map(function (n) {
      return '<div class="src"><span class="name">' + esc(n) + '</span><span class="n">' + groups[n] + ' woorden</span>' +
        '<button type="button" class="danger" data-src="' + esc(n) + '">Verwijder deze upload</button></div>';
    }).join('');
  }

  function renderWordList() {
    var q = $('searchInput').value.trim().toLowerCase();
    var qn = Gen.normalizeAnswer(q);
    var list = state.words.filter(function (w) {
      if (!q) return true;
      return (qn && w.answer.indexOf(qn.toUpperCase()) >= 0) || w.clue.toLowerCase().indexOf(q) >= 0;
    });
    var uniq = new Set(state.words.map(function (w) { return w.answer; })).size;
    $('wordStats').textContent = state.words.length + ' vraag/antwoord-paren, ' + uniq + ' unieke antwoorden' + (q ? ' · ' + list.length + ' gevonden' : '');
    var tb = $('wordTable').querySelector('tbody');
    tb.innerHTML = list.slice(0, state.shown).map(function (w) {
      return '<tr><td class="ans">' + esc(w.answer) + '</td><td>' + esc(w.clue) + '</td><td class="tsrc">' + esc(w.source_file || '') + '</td>' +
        '<td><button type="button" class="danger" data-del="' + esc(w.id) + '" title="Verwijderen">✕</button></td></tr>';
    }).join('');
    $('moreBtn').hidden = list.length <= state.shown;
  }

  function download(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }

  function initWords() {
    $('fileInput').addEventListener('change', function (e) { if (e.target.files.length) handleFiles(e.target.files); });
    $('searchInput').addEventListener('input', function () { state.shown = 200; renderWordList(); });
    $('moreBtn').addEventListener('click', function () { state.shown += 300; renderWordList(); });
    $('wordTable').addEventListener('click', async function (e) {
      var b = e.target.closest('[data-del]'); if (!b) return;
      try { await Store.remove(b.dataset.del); await reloadWords(); }
      catch (err) { alert('Verwijderen mislukt: ' + err.message); }
    });
    $('sourceList').addEventListener('click', async function (e) {
      var b = e.target.closest('[data-src]'); if (!b) return;
      var name = b.dataset.src;
      if (!confirm('Alle woorden die uit “' + name + '” komen verwijderen?')) return;
      try { await Store.removeSource(name === '(onbekend)' ? '' : name); await reloadWords(); }
      catch (err) { alert('Verwijderen mislukt: ' + err.message); }
    });
    $('tplBtn').addEventListener('click', async function () {
      var blob = await Xl.writeXlsx('Woorden', [
        ['Vraag', 'Antwoord'],
        ['Hoofdstad van Frankrijk', 'Parijs'],
        ['Blaffend huisdier', 'Hond'],
        ['Regeringsstad aan zee', 'Den Haag']
      ], { widths: [50, 22] });
      download(blob, 'woorden-sjabloon.xlsx');
    });
    $('exportBtn').addEventListener('click', async function () {
      if (!state.words.length) { alert('De woordenbank is leeg.'); return; }
      var rows = [['Vraag', 'Antwoord', 'Bron', 'Toegevoegd op']].concat(state.words.map(function (w) {
        return [w.clue, w.answer, w.source_file || '', (w.created_at || '').slice(0, 10)];
      }));
      var blob = await Xl.writeXlsx('Woordenbank', rows, { widths: [50, 22, 34, 16] });
      download(blob, 'woordenbank-export.xlsx');
    });
    $('genBtn').addEventListener('click', onGenerate);
  }

  /* =========================================================
     Start
     ========================================================= */
  initTabs();
  initPlay();
  initWords();
  reloadWords();
})();

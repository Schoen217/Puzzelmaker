/* Zweedse puzzel generator
 *
 * Regels van het raster:
 *  - Een vraagvak (CLUE) bevat één of twee vragen: één naar rechts (->) en/of één naar beneden (v).
 *  - Het antwoord begint direct na het vraagvak (rechts of eronder).
 *  - Elke reeks van 2+ aaneengesloten letters is een woord met een eigen vraag.
 *    Letters die toevallig naast elkaar komen te staan, worden alleen geaccepteerd als die
 *    reeks ook een woord uit de woordenbank is ("impliciet woord").
 *  - Een woord eindigt altijd tegen de rand, een vraagvak of een leeg vak.
 */
(function (root) {
  'use strict';

  var EMPTY = 0, LETTER = 1, CLUE = 2;
  var ACROSS = 0, DOWN = 1;

  function normalizeAnswer(s) {
    return String(s == null ? '' : s)
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toUpperCase().replace(/[^A-Z]/g, '');
  }

  function normalizeClueKey(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim();
  }

  // Kleine seedbare random generator (handig voor tests)
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ---------- Raster met undo-log ---------- */
  function Grid(R, C) {
    var n = R * C;
    this.R = R; this.C = C;
    this.type = new Uint8Array(n);
    this.ch = new Array(n).fill('');
    this.wa = new Int16Array(n).fill(-1);  // id van across-woord dat deze letter bevat
    this.wd = new Int16Array(n).fill(-1);  // id van down-woord
    this.ca = new Int16Array(n).fill(-1);  // vraagvak: id van across-woord
    this.cd = new Int16Array(n).fill(-1);  // vraagvak: id van down-woord
    this.nl = new Uint8Array(n);           // leeg vak waar geen letter meer mag komen
    this.words = [];
    this.used = new Set();
    this.log = [];
  }
  Grid.prototype.mark = function () { return this.log.length; };
  Grid.prototype.set = function (arr, i, v) {
    this.log.push([arr, i, arr[i]]);
    arr[i] = v;
  };
  Grid.prototype.pushWord = function (w) {
    this.log.push(['W', w.answer]);
    this.words.push(w);
    this.used.add(w.answer);
  };
  Grid.prototype.undo = function (m) {
    while (this.log.length > m) {
      var e = this.log.pop();
      if (e[0] === 'W') { this.words.pop(); this.used.delete(e[1]); }
      else e[0][e[1]] = e[2];
    }
  };
  // maximale letterreeks door cel i in richting dir
  Grid.prototype.run = function (i, dir) {
    var C = this.C, R = this.R;
    var r = Math.floor(i / C), c = i % C;
    var dr = dir === DOWN ? 1 : 0, dc = dir === ACROSS ? 1 : 0;
    while (r - dr >= 0 && c - dc >= 0 && this.type[(r - dr) * C + (c - dc)] === LETTER) { r -= dr; c -= dc; }
    var r0 = r, c0 = c, s = '', cells = [];
    while (r < R && c < C && this.type[r * C + c] === LETTER) {
      s += this.ch[r * C + c]; cells.push(r * C + c); r += dr; c += dc;
    }
    return { r: r0, c: c0, len: s.length, str: s, cells: cells };
  };

  /* ---------- Een woord plaatsen (zonder gevolgen voor buren) ---------- */
  function placeRaw(G, w, r, c, dir, info) {
    var a = w.answer, L = a.length, R = G.R, C = G.C;
    var dr = dir === DOWN ? 1 : 0, dc = dir === ACROSS ? 1 : 0;
    var cr = r - dr, cc = c - dc;
    if (r < 0 || c < 0 || cr < 0 || cc < 0) return false;
    if (r + dr * (L - 1) >= R || c + dc * (L - 1) >= C) return false;
    if (G.used.has(a)) return false;
    var ci = cr * C + cc;
    if (G.type[ci] === LETTER) return false;
    if ((dir === ACROSS ? G.ca[ci] : G.cd[ci]) !== -1) return false;
    var er = r + dr * L, ec = c + dc * L;
    if (er < R && ec < C && G.type[er * C + ec] === LETTER) return false;

    var cross = 0, k, i, t;
    for (k = 0; k < L; k++) {
      i = (r + dr * k) * C + (c + dc * k);
      t = G.type[i];
      if (t === CLUE) return false;
      if (t === LETTER) {
        if (G.ch[i] !== a[k]) return false;
        if ((dir === ACROSS ? G.wa[i] : G.wd[i]) !== -1) return false;
        cross++;
      } else if (G.nl[i]) return false;
    }

    var wid = G.words.length;
    G.pushWord({ answer: a, clue: w.clue, r: r, c: c, dir: dir });
    if (G.type[ci] !== CLUE) G.set(G.type, ci, CLUE);
    G.set(dir === ACROSS ? G.ca : G.cd, ci, wid);
    for (k = 0; k < L; k++) {
      i = (r + dr * k) * C + (c + dc * k);
      if (G.type[i] === EMPTY) {
        G.set(G.type, i, LETTER);
        G.set(G.ch, i, a[k]);
        if (info) info.cells.push(i);
      }
      G.set(dir === ACROSS ? G.wa : G.wd, i, wid);
    }
    if (er < R && ec < C) {
      var ei = er * C + ec;
      if (G.type[ei] === EMPTY && !G.nl[ei]) G.set(G.nl, ei, 1);
    }
    if (info) { info.newLetters += L - cross; info.crossings += cross; }
    return true;
  }

  function pickClue(pool, ans, rand) {
    var arr = pool.byAnswer.get(ans);
    if (!arr) return null;
    return arr[Math.floor(rand() * arr.length)];
  }

  /* ---------- Plaatsen + controle van nieuwe buur-reeksen ---------- */
  function placeWithImplied(G, w, r, c, dir, pool, rand) {
    var m = G.mark();
    var info = { newLetters: 0, crossings: 0, implied: 0, cells: [] };
    if (!placeRaw(G, w, r, c, dir, info)) { G.undo(m); return null; }
    var perp = dir === ACROSS ? DOWN : ACROSS;
    var perpArr = perp === DOWN ? G.wd : G.wa;
    var cells = info.cells.slice();
    for (var q = 0; q < cells.length; q++) {
      var i = cells[q];
      if (perpArr[i] !== -1) continue;
      var run = G.run(i, perp);
      if (run.len < 2) continue;
      for (var z = 0; z < run.cells.length; z++) {
        if (perpArr[run.cells[z]] !== -1) { G.undo(m); return null; }
      }
      var clue = pickClue(pool, run.str, rand);
      if (clue === null) { G.undo(m); return null; }
      if (!placeRaw(G, { answer: run.str, clue: clue }, run.r, run.c, perp, null)) { G.undo(m); return null; }
      info.implied++;
    }
    return info;
  }

  /* ---------- Woordenbank ---------- */
  // rows: [{answer, clue}] ; answer mag ongenormaliseerd zijn
  function makePool(rows, maxLen) {
    var byAnswer = new Map();
    rows.forEach(function (r) {
      var a = normalizeAnswer(r.answer);
      var clue = String(r.clue == null ? '' : r.clue).trim();
      if (a.length < 2 || !clue) return;
      if (maxLen && a.length > maxLen) return;
      var arr = byAnswer.get(a);
      if (!arr) { arr = []; byAnswer.set(a, arr); }
      if (arr.indexOf(clue) === -1) arr.push(clue);
    });
    return { byAnswer: byAnswer, answers: Array.from(byAnswer.keys()) };
  }

  function shuffleSample(arr, n, rand) {
    if (arr.length <= n) return arr.slice();
    var out = [], seen = new Set();
    while (out.length < n) {
      var j = Math.floor(rand() * arr.length);
      if (!seen.has(j)) { seen.add(j); out.push(arr[j]); }
    }
    return out;
  }

  /* ---------- Eén poging ---------- */
  function buildOne(R, C, pool, rand, deadline, sampleSize) {
    var G = new Grid(R, C);
    var i, k;

    // Startwoord: lang woord naar rechts, vraagvak links ervan
    var longEnough = pool.answers.filter(function (a) { return a.length >= Math.max(4, Math.floor(C * 0.55)) && a.length <= C - 1; });
    var seedList = longEnough.length ? longEnough : pool.answers.filter(function (a) { return a.length <= C - 1; });
    if (!seedList.length) return G;
    var seedAns = seedList[Math.floor(rand() * seedList.length)];
    var r0 = 2 + Math.floor(rand() * Math.max(1, Math.floor(R / 4)));
    placeWithImplied(G, { answer: seedAns, clue: pickClue(pool, seedAns, rand) }, r0, 1, ACROSS, pool, rand);

    var guard = 0;
    while (guard++ < 400 && Date.now() < deadline) {
      // index letter -> cellen
      var idx = {};
      for (i = 0; i < R * C; i++) {
        if (G.type[i] === LETTER) (idx[G.ch[i]] || (idx[G.ch[i]] = [])).push(i);
      }
      var cand = pool.answers.filter(function (a) { return !G.used.has(a); });
      var sample = shuffleSample(cand, sampleSize, rand);
      var best = null;
      for (var s = 0; s < sample.length; s++) {
        var ans = sample[s], L = ans.length;
        for (k = 0; k < L; k++) {
          var list = idx[ans[k]];
          if (!list) continue;
          for (var q = 0; q < list.length; q++) {
            var cell = list[q], cr = Math.floor(cell / C), cc = cell % C;
            for (var dir = 0; dir < 2; dir++) {
              if ((dir === ACROSS ? G.wa[cell] : G.wd[cell]) !== -1) continue;
              var sr = dir === DOWN ? cr - k : cr;
              var sc = dir === ACROSS ? cc - k : cc;
              if (sr < 0 || sc < 0) continue;
              var m = G.mark();
              var clue = pickClue(pool, ans, rand);
              var info = placeWithImplied(G, { answer: ans, clue: clue }, sr, sc, dir, pool, rand);
              if (info) {
                var score = info.crossings * 3 + info.implied * 6 + rand() * 4 + L * 0.2;
                if (!best || score > best.score) best = { score: score, ans: ans, r: sr, c: sc, dir: dir };
                G.undo(m);
              }
            }
          }
        }
      }
      if (!best) break;
      var ok = placeWithImplied(G, { answer: best.ans, clue: pickClue(pool, best.ans, rand) }, best.r, best.c, best.dir, pool, rand);
      if (!ok) break;
    }
    return G;
  }

  /* ---------- Bijsnijden en omzetten naar een puzzel-object ---------- */
  function toPuzzle(G) {
    var R = G.R, C = G.C, r, c;
    var minR = R, maxR = -1, minC = C, maxC = -1;
    for (r = 0; r < R; r++) for (c = 0; c < C; c++) {
      if (G.type[r * C + c] !== EMPTY) {
        if (r < minR) minR = r; if (r > maxR) maxR = r;
        if (c < minC) minC = c; if (c > maxC) maxC = c;
      }
    }
    if (maxR < 0) return null;
    var nR = maxR - minR + 1, nC = maxC - minC + 1;
    var cells = [], letters = 0, clues = 0;
    for (r = minR; r <= maxR; r++) for (c = minC; c <= maxC; c++) {
      var i = r * C + c, t = G.type[i];
      if (t === LETTER) { letters++; cells.push({ t: LETTER, ch: G.ch[i] }); }
      else if (t === CLUE) { clues++; cells.push({ t: CLUE, ca: G.ca[i], cd: G.cd[i] }); }
      else cells.push({ t: EMPTY });
    }
    var words = G.words.map(function (w) { return { answer: w.answer, clue: w.clue, r: w.r - minR, c: w.c - minC, dir: w.dir }; });
    var p = { R: nR, C: nC, cells: cells, words: words,
      stats: { words: words.length, letters: letters, clues: clues, density: (letters + clues) / (nR * nC) } };
    return decorate(p);
  }

  // Voegt afgeleide info toe: cellijsten per woord en woord-id per cel
  function decorate(p) {
    var n = p.R * p.C;
    p.wa = new Array(n).fill(-1);
    p.wd = new Array(n).fill(-1);
    p.words.forEach(function (w, id) {
      var dr = w.dir === DOWN ? 1 : 0, dc = w.dir === ACROSS ? 1 : 0;
      w.id = id; w.cells = [];
      for (var k = 0; k < w.answer.length; k++) {
        var i = (w.r + dr * k) * p.C + (w.c + dc * k);
        w.cells.push(i);
        (w.dir === ACROSS ? p.wa : p.wd)[i] = id;
      }
    });
    return p;
  }

  /* ---------- Hoofdfunctie ---------- */
  // opts: {cols, rows, timeMs, seed, sampleSize}
  function generate(rows, opts) {
    opts = opts || {};
    var R = opts.rows || 15, C = opts.cols || 12;
    var rand = opts.seed != null ? mulberry32(opts.seed) : Math.random;
    var timeMs = opts.timeMs || 2000;
    var sample = opts.sampleSize || 150;
    var pool = makePool(rows, Math.max(R, C) - 1);
    if (pool.answers.length < 3) return null;
    var start = Date.now(), best = null, bestScore = -1, attempts = 0;
    while (attempts < 80 && (attempts === 0 || Date.now() - start < timeMs)) {
      attempts++;
      var deadline = Math.max(start + timeMs, Date.now() + 300);
      var G = buildOne(R, C, pool, rand, deadline, sample);
      var p = toPuzzle(G);
      if (!p) continue;
      var score = p.stats.letters * p.stats.density * p.stats.density;
      if (score > bestScore) { bestScore = score; best = p; }
    }
    if (best) best.stats.attempts = attempts;
    return best;
  }

  /* ---------- Controle (gebruikt in tests) ---------- */
  function validate(p) {
    var errs = [], R = p.R, C = p.C;
    var at = function (r, c) { return (r < 0 || c < 0 || r >= R || c >= C) ? null : p.cells[r * C + c]; };
    var seen = new Set();
    p.words.forEach(function (w) {
      var dr = w.dir === DOWN ? 1 : 0, dc = w.dir === ACROSS ? 1 : 0;
      var cc = at(w.r - dr, w.c - dc);
      if (!cc || cc.t !== CLUE) errs.push('geen vraagvak voor ' + w.answer);
      else if ((w.dir === ACROSS ? cc.ca : cc.cd) !== w.id) errs.push('vraagvak wijst naar verkeerd woord ' + w.answer);
      var e = at(w.r + dr * w.answer.length, w.c + dc * w.answer.length);
      if (e && e.t === LETTER) errs.push('woord loopt door: ' + w.answer);
      for (var k = 0; k < w.answer.length; k++) {
        var x = at(w.r + dr * k, w.c + dc * k);
        if (!x || x.t !== LETTER || x.ch !== w.answer[k]) errs.push('letter klopt niet in ' + w.answer);
      }
      if (seen.has(w.answer)) errs.push('dubbel antwoord ' + w.answer);
      seen.add(w.answer);
    });
    // elke letterreeks van 2+ moet precies een woord zijn
    [ACROSS, DOWN].forEach(function (dir) {
      var dr = dir === DOWN ? 1 : 0, dc = dir === ACROSS ? 1 : 0;
      for (var r = 0; r < R; r++) for (var c = 0; c < C; c++) {
        var x = at(r, c), prev = at(r - dr, c - dc);
        if (x.t === LETTER && !(prev && prev.t === LETTER)) {
          var s = '', rr = r, cc2 = c, y;
          while ((y = at(rr, cc2)) && y.t === LETTER) { s += y.ch; rr += dr; cc2 += dc; }
          if (s.length >= 2) {
            var ok = p.words.some(function (w) { return w.dir === dir && w.r === r && w.c === c && w.answer === s; });
            if (!ok) errs.push('losse reeks ' + s + ' op ' + r + ',' + c);
          }
        }
      }
    });
    p.cells.forEach(function (x, i) {
      if (x.t === LETTER && p.wa[i] < 0 && p.wd[i] < 0) errs.push('wees-letter op ' + i);
    });
    return errs;
  }

  var api = {
    EMPTY: EMPTY, LETTER: LETTER, CLUE: CLUE, ACROSS: ACROSS, DOWN: DOWN,
    normalizeAnswer: normalizeAnswer, normalizeClueKey: normalizeClueKey,
    generate: generate, validate: validate, decorate: decorate, makePool: makePool
  };
  root.ZPGen = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);

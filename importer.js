/* Zet de rijen uit een Excel-werkblad om naar woorden (vraag + antwoord) en controleert ze. */
(function (root) {
  'use strict';

  var Gen = root.ZPGen || (typeof require !== 'undefined' ? require('./generator.js') : null);

  function plain(s) {
    return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  }

  var CLUE_HEADERS = /^(vraag|omschrijving|definitie|hint|clue|vraag\/omschrijving|question)$/;
  var ANSWER_HEADERS = /^(antwoord|woord|oplossing|answer|word)$/;

  // rows: array van arrays (tekst). Kolom "Vraag" en "Antwoord" worden op kopnaam herkend;
  // anders wordt kolom A = vraag en kolom B = antwoord gebruikt.
  function parseWordRows(rows, sourceName) {
    var result = { words: [], invalid: [], total: 0, headerFound: false, longClues: 0 };
    if (!rows || !rows.length) return result;

    var clueCol = 0, ansCol = 1, start = 0;
    var head = rows[0].map(plain);
    var ci = head.findIndex(function (h) { return CLUE_HEADERS.test(h); });
    var ai = head.findIndex(function (h) { return ANSWER_HEADERS.test(h); });
    if (ci >= 0 && ai >= 0) { clueCol = ci; ansCol = ai; start = 1; result.headerFound = true; }

    var seen = new Set();
    for (var r = start; r < rows.length; r++) {
      var row = rows[r];
      var clue = String(row[clueCol] == null ? '' : row[clueCol]).replace(/\s+/g, ' ').trim();
      var rawAns = String(row[ansCol] == null ? '' : row[ansCol]).trim();
      if (!clue && !rawAns) continue; // lege rij
      result.total++;
      var line = r + 1;
      if (!clue || !rawAns) { result.invalid.push({ line: line, clue: clue, answer: rawAns, reason: 'Vraag of antwoord ontbreekt' }); continue; }
      if (/\d/.test(rawAns)) { result.invalid.push({ line: line, clue: clue, answer: rawAns, reason: 'Antwoord bevat cijfers' }); continue; }
      var ans = Gen.normalizeAnswer(rawAns);
      if (ans.length < 2) { result.invalid.push({ line: line, clue: clue, answer: rawAns, reason: 'Antwoord is te kort (minimaal 2 letters)' }); continue; }
      if (ans.length > 25) { result.invalid.push({ line: line, clue: clue, answer: rawAns, reason: 'Antwoord is te lang (maximaal 25 letters)' }); continue; }
      var key = ans + '|' + Gen.normalizeClueKey(clue);
      if (seen.has(key)) { result.invalid.push({ line: line, clue: clue, answer: rawAns, reason: 'Dubbele regel in dit bestand', duplicate: true }); continue; }
      seen.add(key);
      if (clue.length > 40) result.longClues++;
      result.words.push({ answer: ans, clue: clue, clue_key: Gen.normalizeClueKey(clue), source_file: sourceName || '' });
    }
    return result;
  }

  var api = { parseWordRows: parseWordRows };
  root.ZPImport = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);

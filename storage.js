/* Opslag van de woordenbank: Supabase (gedeeld) of localStorage (alleen deze browser). */
(function (root) {
  'use strict';

  var cfg = root.ZP_CONFIG || {};
  var url = String(cfg.SUPABASE_URL || '').replace(/\/+$/, '');
  var key = String(cfg.SUPABASE_KEY || '');
  var remote = !!(url && key);

  /* ---------- Supabase (REST) ---------- */
  function headers(extra) {
    var h = { apikey: key, 'Content-Type': 'application/json' };
    if (/^eyJ/.test(key)) h.Authorization = 'Bearer ' + key;
    for (var k in (extra || {})) h[k] = extra[k];
    return h;
  }
  async function req(path, opt) {
    var res;
    try { res = await fetch(url + '/rest/v1/' + path, opt); }
    catch (e) { throw new Error('Geen verbinding met Supabase (controleer SUPABASE_URL in config.js).'); }
    if (!res.ok) {
      var t = '';
      try { t = await res.text(); } catch (e) { /* negeren */ }
      throw new Error('Supabase-fout ' + res.status + ': ' + t.slice(0, 300));
    }
    return res;
  }
  var Remote = {
    label: 'Supabase (gedeelde database)',
    async loadAll() {
      var out = [], offset = 0, step = 1000;
      for (;;) {
        var res = await req('words?select=id,answer,clue,clue_key,source_file,created_at&order=answer.asc,id.asc&limit=' + step + '&offset=' + offset,
          { headers: headers() });
        var rows = await res.json();
        out = out.concat(rows);
        if (rows.length < step) break;
        offset += step;
      }
      return out;
    },
    async addMany(rows) {
      var added = 0;
      for (var i = 0; i < rows.length; i += 500) {
        var chunk = rows.slice(i, i + 500);
        var res = await req('words?on_conflict=answer,clue_key', {
          method: 'POST',
          headers: headers({ Prefer: 'resolution=ignore-duplicates,return=representation' }),
          body: JSON.stringify(chunk)
        });
        var inserted = await res.json();
        added += inserted.length;
      }
      return added;
    },
    async remove(id) {
      await req('words?id=eq.' + encodeURIComponent(id), { method: 'DELETE', headers: headers() });
    },
    async removeSource(name) {
      await req('words?source_file=eq.' + encodeURIComponent(name), { method: 'DELETE', headers: headers() });
    }
  };

  /* ---------- Lokaal ---------- */
  var LS_KEY = 'zweedse_puzzel_woorden_v1';
  function lsRead() {
    try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]'); } catch (e) { return []; }
  }
  function lsWrite(a) { localStorage.setItem(LS_KEY, JSON.stringify(a)); }
  function uid() { return 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9); }
  var Local = {
    label: 'Lokale modus (alleen in deze browser)',
    async loadAll() {
      return lsRead().sort(function (a, b) { return a.answer < b.answer ? -1 : a.answer > b.answer ? 1 : 0; });
    },
    async addMany(rows) {
      var all = lsRead(), keys = new Set(all.map(function (w) { return w.answer + '|' + w.clue_key; })), added = 0;
      rows.forEach(function (r) {
        var k = r.answer + '|' + r.clue_key;
        if (keys.has(k)) return;
        keys.add(k);
        all.push({ id: uid(), answer: r.answer, clue: r.clue, clue_key: r.clue_key, source_file: r.source_file, created_at: new Date().toISOString() });
        added++;
      });
      lsWrite(all);
      return added;
    },
    async remove(id) { lsWrite(lsRead().filter(function (w) { return w.id !== id; })); },
    async removeSource(name) { lsWrite(lsRead().filter(function (w) { return w.source_file !== name; })); }
  };

  var api = remote ? Remote : Local;
  api.isRemote = remote;
  root.ZPStore = api;
})(typeof self !== 'undefined' ? self : globalThis);

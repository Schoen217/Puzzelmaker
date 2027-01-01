/* Minimale .xlsx lezer/schrijver (zonder externe afhankelijkheden behalve JSZip).
 * Leest het eerste werkblad als een tabel met tekstwaarden, en schrijft een eenvoudig werkblad. */
(function (root) {
  'use strict';

  function decodeXml(s) {
    return String(s)
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&#(\d+);/g, function (m, n) { return String.fromCodePoint(+n); })
      .replace(/&#x([0-9a-fA-F]+);/g, function (m, h) { return String.fromCodePoint(parseInt(h, 16)); })
      .replace(/&amp;/g, '&');
  }
  function encodeXml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  }
  function attrs(s) {
    var o = {}, re = /([\w:.-]+)\s*=\s*"([^"]*)"/g, m;
    while ((m = re.exec(s))) o[m[1]] = decodeXml(m[2]);
    return o;
  }
  function colToIndex(ref) {
    var m = /^([A-Z]+)/.exec(ref); if (!m) return 0;
    var s = m[1], n = 0;
    for (var i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
    return n - 1;
  }
  function indexToCol(i) {
    var s = ''; i++;
    while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
    return s;
  }
  function textOfSi(xml) {
    xml = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
    var out = '', re = /<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g, m;
    while ((m = re.exec(xml))) out += m[1] ? decodeXml(m[1]) : '';
    return out;
  }

  // data: ArrayBuffer | Uint8Array | Buffer
  async function readXlsx(data) {
    var JSZip = root.JSZip;
    var zip;
    try { zip = await JSZip.loadAsync(data); }
    catch (e) { throw new Error('Dit is geen geldig .xlsx-bestand (sla het bestand op als Excel-werkmap .xlsx).'); }
    var wbFile = zip.file('xl/workbook.xml');
    if (!wbFile) throw new Error('Dit is geen geldig .xlsx-bestand (sla het bestand op als Excel-werkmap .xlsx).');
    var wb = await wbFile.async('string');
    var relsF = zip.file('xl/_rels/workbook.xml.rels');
    var rels = relsF ? await relsF.async('string') : '';

    var relMap = {}, m, re = /<Relationship\b([^>]*?)\/?>/g;
    while ((m = re.exec(rels))) { var a = attrs(m[1]); if (a.Id) relMap[a.Id] = a.Target; }

    var sheets = [];
    re = /<sheet\b([^>]*?)\/?>/g;
    while ((m = re.exec(wb))) {
      var sa = attrs(m[1]);
      var target = relMap[sa['r:id']];
      if (!target) continue;
      var path = target.charAt(0) === '/' ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
      sheets.push({ name: sa.name, path: path });
    }
    if (!sheets.length) throw new Error('Geen werkblad gevonden in het bestand.');

    var shared = [];
    var ssF = zip.file('xl/sharedStrings.xml');
    if (ssF) {
      var ss = await ssF.async('string');
      var sre = /<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g;
      while ((m = sre.exec(ss))) shared.push(m[1] ? textOfSi(m[1]) : '');
    }

    var sh = sheets[0];
    var shF = zip.file(sh.path);
    if (!shF) throw new Error('Werkblad kon niet worden gelezen.');
    var xml = await shF.async('string');

    var grid = {}, maxR = -1, maxC = -1;
    var cre = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    while ((m = cre.exec(xml))) {
      var ca = attrs(m[1]), inner = m[2] || '';
      if (!ca.r) continue;
      var rr = parseInt(ca.r.replace(/^[A-Z]+/, ''), 10) - 1, cc = colToIndex(ca.r);
      var val = '';
      if (ca.t === 'inlineStr') val = textOfSi(inner);
      else {
        var vm = /<v>([\s\S]*?)<\/v>/.exec(inner);
        if (vm) {
          if (ca.t === 's') val = shared[parseInt(vm[1], 10)] || '';
          else if (ca.t === 'b') val = vm[1] === '1' ? 'TRUE' : 'FALSE';
          else val = decodeXml(vm[1]);
        }
      }
      if (val === '') continue;
      (grid[rr] || (grid[rr] = {}))[cc] = val;
      if (rr > maxR) maxR = rr;
      if (cc > maxC) maxC = cc;
    }
    var rows = [];
    for (var r = 0; r <= maxR; r++) {
      var row = [];
      for (var c = 0; c <= maxC; c++) row.push((grid[r] && grid[r][c] != null) ? grid[r][c] : '');
      rows.push(row);
    }
    return { sheetName: sh.name, rows: rows };
  }

  // rows: array van arrays (eerste rij = kopregel, vet). type: 'blob' (browser) of 'uint8array' (node)
  async function writeXlsx(sheetName, rows, opts) {
    opts = opts || {};
    var JSZip = root.JSZip, zip = new JSZip();
    var widths = opts.widths || [];
    var safeName = encodeXml(String(sheetName || 'Blad1').replace(/[\\\/\?\*\[\]:]/g, ' ').slice(0, 31));

    var sheetRows = rows.map(function (row, ri) {
      var cells = row.map(function (v, ci) {
        if (v === '' || v == null) return '';
        var ref = indexToCol(ci) + (ri + 1);
        return '<c r="' + ref + '" t="inlineStr"' + (ri === 0 ? ' s="1"' : '') + '><is><t xml:space="preserve">' + encodeXml(v) + '</t></is></c>';
      }).join('');
      return '<row r="' + (ri + 1) + '">' + cells + '</row>';
    }).join('');
    var cols = widths.length ? '<cols>' + widths.map(function (w, i) {
      return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>';
    }).join('') + '</cols>' : '';

    zip.file('[Content_Types].xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '</Types>');
    zip.file('_rels/.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>');
    zip.file('xl/workbook.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets><sheet name="' + safeName + '" sheetId="1" r:id="rId1"/></sheets></workbook>');
    zip.file('xl/_rels/workbook.xml.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '</Relationships>');
    zip.file('xl/styles.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      '</styleSheet>');
    zip.file('xl/worksheets/sheet1.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      cols + '<sheetData>' + sheetRows + '</sheetData></worksheet>');

    return zip.generateAsync({
      type: opts.type || 'blob',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      compression: 'DEFLATE'
    });
  }

  var api = { readXlsx: readXlsx, writeXlsx: writeXlsx };
  root.XlsxMini = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);

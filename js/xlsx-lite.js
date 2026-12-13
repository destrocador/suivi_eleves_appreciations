/**
 * xlsx-lite.js — Lecteur & Exporteur CSV / XLSX 100 % local, zéro dépendance externe.
 * Utilise uniquement les API natives du navigateur (DecompressionStream, DOMParser, TextDecoder).
 * Compatible Pronote (encodages UTF-8 et Windows-1252, séparateurs ; , \t, fichiers .xlsx).
 */
(function (global) {
  'use strict';

  // --- Utilitaires binaires ---
  function readUInt16LE(bytes, offset) {
    return bytes[offset] | (bytes[offset + 1] << 8);
  }
  function readUInt32LE(bytes, offset) {
    return (
      (bytes[offset] |
        (bytes[offset + 1] << 8) |
        (bytes[offset + 2] << 16) |
        (bytes[offset + 3] << 24)) >>>
      0
    );
  }
  function writeUInt16LE(arr, val) {
    arr.push(val & 0xff, (val >>> 8) & 0xff);
  }
  function writeUInt32LE(arr, val) {
    arr.push(val & 0xff, (val >>> 8) & 0xff, (val >>> 16) & 0xff, (val >>> 24) & 0xff);
  }

  // Table CRC32 pour création d'archives ZIP (.xlsx)
  const CRC_TABLE = (function () {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  async function inflateRaw(compressedBytes) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error(
        "Votre navigateur ne supporte pas DecompressionStream. Utilisez Edge, Chrome ou Firefox récent, ou importez au format CSV."
      );
    }
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(compressedBytes);
    writer.close();
    const chunks = [];
    const reader = ds.readable.getReader();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
    let total = 0;
    for (const c of chunks) total += c.length;
    const out = new Uint8Array(total);
    let pos = 0;
    for (const c of chunks) {
      out.set(c, pos);
      pos += c.length;
    }
    return out;
  }

  // --- Lecteur ZIP (Central Directory) ---
  async function unzipEntries(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    // Chercher EOCD (0x06054b50) depuis la fin
    let eocdOffset = -1;
    const minOffset = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= minOffset; i--) {
      if (
        bytes[i] === 0x50 &&
        bytes[i + 1] === 0x4b &&
        bytes[i + 2] === 0x05 &&
        bytes[i + 3] === 0x06
      ) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) {
      throw new Error("Fichier Excel (.xlsx) invalide ou corrompu (archive ZIP non reconnue). Si c'est un ancien .xls, enregistrez-le en .xlsx ou .csv.");
    }

    const totalEntries = readUInt16LE(bytes, eocdOffset + 10);
    const cdOffset = readUInt32LE(bytes, eocdOffset + 16);
    const dec = new TextDecoder('utf-8');
    const entries = {};

    let offset = cdOffset;
    for (let i = 0; i < totalEntries; i++) {
      if (readUInt32LE(bytes, offset) !== 0x02014b50) break;
      const method = readUInt16LE(bytes, offset + 10);
      const compSize = readUInt32LE(bytes, offset + 20);
      const nameLen = readUInt16LE(bytes, offset + 28);
      const extraLen = readUInt16LE(bytes, offset + 30);
      const commentLen = readUInt16LE(bytes, offset + 32);
      const localHeaderOffset = readUInt32LE(bytes, offset + 42);
      const name = dec.decode(bytes.subarray(offset + 46, offset + 46 + nameLen));
      offset += 46 + nameLen + extraLen + commentLen;

      if (name.endsWith('/')) continue;
      // Lire l'en-tête local
      const lhNameLen = readUInt16LE(bytes, localHeaderOffset + 26);
      const lhExtraLen = readUInt16LE(bytes, localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
      const rawData = bytes.subarray(dataStart, dataStart + compSize);

      entries[name] = { method, rawData };
    }

    return {
      has(path) {
        return Boolean(entries[path]);
      },
      list() {
        return Object.keys(entries);
      },
      async getText(path) {
        const e = entries[path];
        if (!e) return null;
        let data = e.rawData;
        if (e.method === 8) {
          data = await inflateRaw(data);
        } else if (e.method !== 0) {
          throw new Error('Méthode de compression ZIP non supportée : ' + e.method);
        }
        return new TextDecoder('utf-8').decode(data);
      },
    };
  }

  // Convertit une référence de colonne Excel ("A", "Z", "AA") en index 0-based
  function colLettersToIndex(letters) {
    let idx = 0;
    for (let i = 0; i < letters.length; i++) {
      idx = idx * 26 + (letters.charCodeAt(i) - 64);
    }
    return idx - 1;
  }

  function indexToColLetters(index) {
    let n = index + 1;
    let s = '';
    while (n > 0) {
      const r = (n - 1) % 26;
      s = String.fromCharCode(65 + r) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function parseXml(xmlText) {
    const parser = new DOMParser();
    return parser.parseFromString(xmlText, 'application/xml');
  }

  /**
   * Lit un fichier .xlsx (ArrayBuffer) et retourne { sheets: [{ name, rows: string[][] }] }
   */
  async function readXlsx(arrayBuffer) {
    const zip = await unzipEntries(arrayBuffer);

    // 1. Shared strings
    const sharedStrings = [];
    const ssXml = await zip.getText('xl/sharedStrings.xml');
    if (ssXml) {
      const doc = parseXml(ssXml);
      const siNodes = doc.getElementsByTagName('si');
      for (let i = 0; i < siNodes.length; i++) {
        const tNodes = siNodes[i].getElementsByTagName('t');
        let text = '';
        for (let j = 0; j < tNodes.length; j++) {
          text += tNodes[j].textContent || '';
        }
        sharedStrings.push(text);
      }
    }

    // 2. Liste des feuilles (workbook.xml + rels)
    const sheetDefs = [];
    const wbXml = await zip.getText('xl/workbook.xml');
    const relsXml = await zip.getText('xl/_rels/workbook.xml.rels');
    const relMap = {};
    if (relsXml) {
      const rDoc = parseXml(relsXml);
      const rels = rDoc.getElementsByTagName('Relationship');
      for (let i = 0; i < rels.length; i++) {
        const id = rels[i].getAttribute('Id');
        let target = rels[i].getAttribute('Target') || '';
        target = target.replace(/^\/+/, '');
        if (!target.startsWith('xl/')) target = 'xl/' + target;
        relMap[id] = target;
      }
    }
    if (wbXml) {
      const wbDoc = parseXml(wbXml);
      const sheets = wbDoc.getElementsByTagName('sheet');
      for (let i = 0; i < sheets.length; i++) {
        const name = sheets[i].getAttribute('name') || 'Feuille ' + (i + 1);
        const rId =
          sheets[i].getAttribute('r:id') ||
          sheets[i].getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
        const path = relMap[rId] || 'xl/worksheets/sheet' + (i + 1) + '.xml';
        sheetDefs.push({ name, path });
      }
    }
    if (!sheetDefs.length) {
      const candidates = zip.list().filter((p) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(p)).sort();
      candidates.forEach((p, idx) => sheetDefs.push({ name: 'Feuille ' + (idx + 1), path: p }));
    }

    // 3. Parser chaque feuille
    const resultSheets = [];
    for (const def of sheetDefs) {
      const sXml = await zip.getText(def.path);
      if (!sXml) continue;
      const doc = parseXml(sXml);
      const rowNodes = doc.getElementsByTagName('row');
      const rows = [];
      let maxCol = 0;

      for (let r = 0; r < rowNodes.length; r++) {
        const rowNode = rowNodes[r];
        const cellNodes = rowNode.getElementsByTagName('c');
        const rowArr = [];
        let implicitCol = 0;

        for (let c = 0; c < cellNodes.length; c++) {
          const cell = cellNodes[c];
          const ref = cell.getAttribute('r') || '';
          const colMatch = ref.match(/^([A-Z]+)/i);
          const colIdx = colMatch ? colLettersToIndex(colMatch[1].toUpperCase()) : implicitCol;
          implicitCol = colIdx + 1;
          if (colIdx + 1 > maxCol) maxCol = colIdx + 1;

          const type = cell.getAttribute('t') || '';
          let value = '';
          if (type === 's') {
            const vNode = cell.getElementsByTagName('v')[0];
            const idx = vNode ? parseInt(vNode.textContent, 10) : -1;
            value = idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : '';
          } else if (type === 'inlineStr') {
            const tNodes = cell.getElementsByTagName('t');
            for (let j = 0; j < tNodes.length; j++) value += tNodes[j].textContent || '';
          } else if (type === 'b') {
            const vNode = cell.getElementsByTagName('v')[0];
            value = vNode && vNode.textContent === '1' ? 'VRAI' : 'FAUX';
          } else {
            const vNode = cell.getElementsByTagName('v')[0];
            value = vNode ? vNode.textContent || '' : '';
          }

          while (rowArr.length <= colIdx) rowArr.push('');
          rowArr[colIdx] = String(value).trim();
        }
        // Ignorer les lignes totalement vides
        if (rowArr.some((v) => v !== '')) {
          rows.push(rowArr);
        }
      }

      // Normaliser la largeur des lignes
      for (const row of rows) {
        while (row.length < maxCol) row.push('');
      }
      resultSheets.push({ name: def.name, rows });
    }

    return { sheets: resultSheets };
  }

  // --- Lecteur CSV robuste (UTF-8 / Windows-1252, détection auto séparateur) ---
  function decodeTextBuffer(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    // Vérifier BOM UTF-8
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      return new TextDecoder('utf-8').decode(bytes.subarray(3));
    }
    // Vérifier BOM UTF-16LE
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
      return new TextDecoder('utf-16le').decode(bytes.subarray(2));
    }
    // Tenter UTF-8 strict (fatal: true) : si échec -> Windows-1252 (classique Pronote/Excel FR)
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (_) {
      return new TextDecoder('windows-1252').decode(bytes);
    }
  }

  function detectCsvDelimiter(text) {
    const sampleLines = text
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0)
      .slice(0, 10);
    const candidates = [';', '\t', ','];
    let best = ';';
    let bestScore = -1;

    for (const sep of candidates) {
      let counts = sampleLines.map((line) => {
        let inQuotes = false;
        let count = 0;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (ch === '"') inQuotes = !inQuotes;
          else if (!inQuotes && ch === sep) count++;
        }
        return count;
      });
      const nonZero = counts.filter((c) => c > 0);
      if (!nonZero.length) continue;
      const avg = nonZero.reduce((a, b) => a + b, 0) / counts.length;
      // Bonus si le nombre de colonnes est constant
      const variance = counts.reduce((acc, c) => acc + Math.abs(c - avg), 0);
      const score = avg * 10 - variance;
      if (score > bestScore) {
        bestScore = score;
        best = sep;
      }
    }
    return best;
  }

  function parseCsvText(text, forcedDelimiter) {
    const sep = forcedDelimiter || detectCsvDelimiter(text);
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === sep) {
          row.push(field.trim());
          field = '';
        } else if (ch === '\r') {
          if (text[i + 1] === '\n') i++;
          row.push(field.trim());
          if (row.some((v) => v !== '')) rows.push(row);
          row = [];
          field = '';
        } else if (ch === '\n') {
          row.push(field.trim());
          if (row.some((v) => v !== '')) rows.push(row);
          row = [];
          field = '';
        } else {
          field += ch;
        }
      }
    }
    if (field.length > 0 || row.length > 0) {
      row.push(field.trim());
      if (row.some((v) => v !== '')) rows.push(row);
    }
    return { delimiter: sep, rows };
  }

  // --- Export CSV (UTF-8 BOM + séparateur ';' compatible Excel FR & Pronote) ---
  function buildCsvBlob(rows, delimiter = ';') {
    const lines = rows.map((row) =>
      row
        .map((cell) => {
          const s = cell == null ? '' : String(cell);
          if (s.includes(delimiter) || s.includes('"') || s.includes('\n') || s.includes('\r')) {
            return '"' + s.replace(/"/g, '""') + '"';
          }
          return s;
        })
        .join(delimiter)
    );
    const bom = new Uint8Array([0xef, 0xbb, 0xbf]);
    return new Blob([bom, lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  }

  // --- Export XLSX natif (archive ZIP stockée non-compressée = 100 % valide et instantanée) ---
  function escapeXml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function createStoredZip(files) {
    const enc = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const file of files) {
      const nameBytes = enc.encode(file.name);
      const dataBytes = typeof file.content === 'string' ? enc.encode(file.content) : file.content;
      const crc = crc32(dataBytes);
      const size = dataBytes.length;

      const lh = [];
      writeUInt32LE(lh, 0x04034b50); // signature
      writeUInt16LE(lh, 20); // version
      writeUInt16LE(lh, 0x0800); // UTF-8 flag
      writeUInt16LE(lh, 0); // method: STORE
      writeUInt16LE(lh, 0); // mod time
      writeUInt16LE(lh, 0); // mod date
      writeUInt32LE(lh, crc);
      writeUInt32LE(lh, size);
      writeUInt32LE(lh, size);
      writeUInt16LE(lh, nameBytes.length);
      writeUInt16LE(lh, 0); // extra len

      const lhBytes = new Uint8Array(lh);
      localParts.push(lhBytes, nameBytes, dataBytes);

      const ch = [];
      writeUInt32LE(ch, 0x02014b50); // central dir sig
      writeUInt16LE(ch, 20);
      writeUInt16LE(ch, 20);
      writeUInt16LE(ch, 0x0800);
      writeUInt16LE(ch, 0);
      writeUInt16LE(ch, 0);
      writeUInt16LE(ch, 0);
      writeUInt32LE(ch, crc);
      writeUInt32LE(ch, size);
      writeUInt32LE(ch, size);
      writeUInt16LE(ch, nameBytes.length);
      writeUInt16LE(ch, 0);
      writeUInt16LE(ch, 0);
      writeUInt16LE(ch, 0);
      writeUInt16LE(ch, 0);
      writeUInt32LE(ch, 0);
      writeUInt32LE(ch, offset);

      centralParts.push(new Uint8Array(ch), nameBytes);
      offset += lhBytes.length + nameBytes.length + dataBytes.length;
    }

    let cdSize = 0;
    for (const p of centralParts) cdSize += p.length;

    const eocd = [];
    writeUInt32LE(eocd, 0x06054b50);
    writeUInt16LE(eocd, 0);
    writeUInt16LE(eocd, 0);
    writeUInt16LE(eocd, files.length);
    writeUInt16LE(eocd, files.length);
    writeUInt32LE(eocd, cdSize);
    writeUInt32LE(eocd, offset);
    writeUInt16LE(eocd, 0);

    return new Blob([...localParts, ...centralParts, new Uint8Array(eocd)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
  }

  function buildXlsxBlob(sheetName, rows) {
    const safeName = String(sheetName || 'Appreciations').replace(/[\\/*?:[\]]/g, '').slice(0, 31) || 'Feuille1';

    let sheetRowsXml = '';
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      sheetRowsXml += `<row r="${r + 1}">`;
      for (let c = 0; c < row.length; c++) {
        const ref = indexToColLetters(c) + (r + 1);
        const val = row[c];
        if (typeof val === 'number' && Number.isFinite(val)) {
          sheetRowsXml += `<c r="${ref}"><v>${val}</v></c>`;
        } else {
          sheetRowsXml += `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(val)}</t></is></c>`;
        }
      }
      sheetRowsXml += '</row>';
    }

    const files = [
      {
        name: '[Content_Types].xml',
        content:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
          '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
          '</Types>',
      },
      {
        name: '_rels/.rels',
        content:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
          '</Relationships>',
      },
      {
        name: 'xl/workbook.xml',
        content:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
          `<sheets><sheet name="${escapeXml(safeName)}" sheetId="1" r:id="rId1"/></sheets>` +
          '</workbook>',
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        content:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
          '</Relationships>',
      },
      {
        name: 'xl/worksheets/sheet1.xml',
        content:
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
          `<sheetData>${sheetRowsXml}</sheetData>` +
          '</worksheet>',
      },
    ];

    return createStoredZip(files);
  }

  global.XlsxLite = {
    readXlsx,
    decodeTextBuffer,
    parseCsvText,
    detectCsvDelimiter,
    buildCsvBlob,
    buildXlsxBlob,
  };
})(window);

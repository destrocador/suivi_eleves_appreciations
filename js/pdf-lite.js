/**
 * pdf-lite.js — Extracteur de texte PDF 100 % local, zéro dépendance externe.
 * Conçu pour lire les pré-bulletins et bulletins Pronote en local dans le navigateur :
 *  - Support FlateDecode (via DecompressionStream natif)
 *  - Support des flux d'objets compressés (/ObjStm, PDF 1.5+)
 *  - Support des tables /ToUnicode (beginbfchar & beginbfrange) pour les accents français
 *  - Support WinAnsiEncoding / octaux \ddd
 *  - Reconstruction visuelle des lignes par coordonnées (X, Y) dans l'ordre des pages
 */
(function (global) {
  'use strict';

  // Table WinAnsi (CP1252) pour les octets 0x80..0x9F
  const WINANSI_EXT = {
    0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026,
    0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02c6, 0x89: 0x2030, 0x8a: 0x0160,
    0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019,
    0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014,
    0x98: 0x02dc, 0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a, 0x9c: 0x0153,
    0x9e: 0x017e, 0x9f: 0x0178,
  };

  function bytesToLatin1(bytes) {
    let out = '';
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + CHUNK, bytes.length)));
    }
    return out;
  }

  function decodeWinAnsiByte(code) {
    if (code >= 0x80 && code <= 0x9f && WINANSI_EXT[code]) {
      return String.fromCharCode(WINANSI_EXT[code]);
    }
    return String.fromCharCode(code);
  }

  async function decompressWithFormat(bytes, format) {
    // Utilise Response + pipeThrough (évite tout deadlock de backpressure dans Chromium sur les flux > 64 Ko)
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  }

  async function inflatePdfStream(bytes) {
    // Nettoyer les éventuels retours à la ligne en début/fin
    let start = 0;
    let end = bytes.length;
    while (end > start && (bytes[end - 1] === 0x0a || bytes[end - 1] === 0x0d || bytes[end - 1] === 0x20)) {
      end--;
    }
    const slice = bytes.subarray(start, end);
    try {
      return await decompressWithFormat(slice, 'deflate');
    } catch (_) {
      // Fallback : si en-tête zlib présent (2 octets) mais checksum/trailer tronqué, tenter deflate-raw
      try {
        if (slice.length > 2) {
          return await decompressWithFormat(slice.subarray(2), 'deflate-raw');
        }
      } catch (__) {
        try {
          return await decompressWithFormat(slice, 'deflate-raw');
        } catch (___) {
          return null;
        }
      }
    }
    return null;
  }

  // --- Extraction de tous les objets indirects (N G obj ... endobj) ---
  function indexPdfObjects(bytes, latin1) {
    const objects = new Map();
    const re = /(?:^|[\r\n\s])(\d+)\s+(\d+)\s+obj\b/g;
    let match;
    const positions = [];
    while ((match = re.exec(latin1)) !== null) {
      const objNum = parseInt(match[1], 10);
      const bodyStart = match.index + match[0].length;
      positions.push({ objNum, bodyStart });
    }

    for (let i = 0; i < positions.length; i++) {
      const { objNum, bodyStart } = positions[i];
      const searchEnd = i + 1 < positions.length ? positions[i + 1].bodyStart : latin1.length;
      const endObjIdx = latin1.indexOf('endobj', bodyStart);
      const bodyEnd = endObjIdx !== -1 && endObjIdx < searchEnd ? endObjIdx : searchEnd;
      const bodyStr = latin1.slice(bodyStart, bodyEnd);

      // Détecter la présence d'un stream binaire
      const streamMatch = /\bstream\r?\n/.exec(bodyStr);
      let dictStr = bodyStr;
      let streamBytes = null;

      if (streamMatch) {
        dictStr = bodyStr.slice(0, streamMatch.index);
        const absStreamStart = bodyStart + streamMatch.index + streamMatch[0].length;
        // Trouver endstream (depuis la fin du corps pour éviter les faux positifs dans le binaire)
        const endStreamRel = bodyStr.lastIndexOf('endstream');
        if (endStreamRel > streamMatch.index) {
          let absStreamEnd = bodyStart + endStreamRel;
          // Retirer le CRLF/LF juste avant endstream
          if (absStreamEnd > absStreamStart && bytes[absStreamEnd - 1] === 0x0a) absStreamEnd--;
          if (absStreamEnd > absStreamStart && bytes[absStreamEnd - 1] === 0x0d) absStreamEnd--;
          streamBytes = bytes.subarray(absStreamStart, absStreamEnd);
        }
      }

      // Les mises à jour incrémentales remplacent les objets plus anciens
      objects.set(objNum, { objNum, dictStr, streamBytes, decodedStream: null });
    }
    return objects;
  }

  // Décompresse le stream d'un objet si nécessaire
  async function getStreamBytes(obj) {
    if (!obj || !obj.streamBytes) return null;
    if (obj.decodedStream !== null) return obj.decodedStream || null;
    const isFlate = /\/Filter\s*(\[\s*)?\/FlateDecode\b/.test(obj.dictStr);
    if (isFlate) {
      const inflated = await inflatePdfStream(obj.streamBytes);
      // Ne jamais renvoyer des octets compressés bruts en cas d'échec (évite de parser du binaire)
      obj.decodedStream = inflated || false;
      return inflated || null;
    }
    obj.decodedStream = obj.streamBytes;
    return obj.decodedStream;
  }

  // Extrait les objets contenus dans les /ObjStm (PDF 1.5+)
  async function expandObjectStreams(objects) {
    const objStms = [];
    for (const obj of objects.values()) {
      if (/\/Type\s*\/ObjStm\b/.test(obj.dictStr) && obj.streamBytes) {
        objStms.push(obj);
      }
    }

    for (const stm of objStms) {
      const nMatch = stm.dictStr.match(/\/N\s+(\d+)/);
      const firstMatch = stm.dictStr.match(/\/First\s+(\d+)/);
      if (!nMatch || !firstMatch) continue;
      const n = parseInt(nMatch[1], 10);
      const first = parseInt(firstMatch[1], 10);
      const data = await getStreamBytes(stm);
      if (!data || data.length <= first) continue;

      const headerStr = bytesToLatin1(data.subarray(0, first)).trim();
      const nums = headerStr.split(/\s+/).map((x) => parseInt(x, 10));
      const bodyStr = bytesToLatin1(data.subarray(first));

      const entries = [];
      for (let i = 0; i < n && i * 2 + 1 < nums.length; i++) {
        entries.push({ objNum: nums[i * 2], offset: nums[i * 2 + 1] });
      }
      for (let i = 0; i < entries.length; i++) {
        const start = entries[i].offset;
        const end = i + 1 < entries.length ? entries[i + 1].offset : bodyStr.length;
        const subBody = bodyStr.slice(start, end).trim();
        if (!objects.has(entries[i].objNum)) {
          objects.set(entries[i].objNum, {
            objNum: entries[i].objNum,
            dictStr: subBody,
            streamBytes: null,
            decodedStream: null,
          });
        }
      }
    }
  }

  // --- Parseur de dictionnaire léger ---
  function extractBalanced(str, startIdx, openCh, closeCh) {
    let depth = 0;
    for (let i = startIdx; i < str.length; i++) {
      if (openCh.length === 2) {
        if (str[i] === openCh[0] && str[i + 1] === openCh[1]) {
          depth++;
          i++;
          continue;
        }
        if (str[i] === closeCh[0] && str[i + 1] === closeCh[1]) {
          depth--;
          i++;
          if (depth === 0) return str.slice(startIdx, i + 1);
          continue;
        }
      } else {
        if (str[i] === openCh) depth++;
        else if (str[i] === closeCh) {
          depth--;
          if (depth === 0) return str.slice(startIdx, i + 1);
        }
      }
    }
    return str.slice(startIdx);
  }

  function getRefList(str) {
    const refs = [];
    const re = /(\d+)\s+\d+\s+R\b/g;
    let m;
    while ((m = re.exec(str)) !== null) {
      refs.push(parseInt(m[1], 10));
    }
    return refs;
  }

  function getKeyValue(dictStr, keyName) {
    const re = new RegExp('\\/' + keyName + '(?![A-Za-z0-9_])\\s*');
    const m = re.exec(dictStr);
    if (!m) return null;
    const pos = m.index + m[0].length;
    if (dictStr.startsWith('<<', pos)) return extractBalanced(dictStr, pos, '<<', '>>');
    if (dictStr[pos] === '[') return extractBalanced(dictStr, pos, '[', ']');
    const rest = dictStr.slice(pos);
    const refMatch = rest.match(/^(\d+)\s+\d+\s+R\b/);
    if (refMatch) return { ref: parseInt(refMatch[1], 10) };
    const tokMatch = rest.match(/^(\/[^\s\/\[\]<>()]+|[^\s\/\[\]<>()]+)/);
    return tokMatch ? tokMatch[1] : null;
  }

  function resolveDictStr(val, objects) {
    if (!val) return '';
    if (typeof val === 'object' && val.ref) {
      const target = objects.get(val.ref);
      return target ? target.dictStr : '';
    }
    return typeof val === 'string' ? val : '';
  }

  // --- Parseur de CMap /ToUnicode ---
  function hexToUnicodeString(hex) {
    const clean = hex.replace(/\s+/g, '');
    if (!clean.length) return '';
    let out = '';
    if (clean.length <= 4) {
      const cp = parseInt(clean, 16);
      if (Number.isFinite(cp) && cp > 0) out = String.fromCodePoint(cp);
    } else {
      for (let i = 0; i < clean.length; i += 4) {
        const part = clean.slice(i, i + 4);
        const cp = parseInt(part, 16);
        if (Number.isFinite(cp) && cp > 0) out += String.fromCharCode(cp);
      }
    }
    return out;
  }

  function parseToUnicodeCMap(cmapText) {
    const map = new Map();
    let codeByteLen = 1;

    // Détecter la longueur des codes (1 ou 2 octets) depuis codespacerange
    const csMatch = cmapText.match(/begincodespacerange([\s\S]*?)endcodespacerange/);
    if (csMatch) {
      const hexMatch = csMatch[1].match(/<([0-9A-Fa-f]+)>/);
      if (hexMatch && hexMatch[1].length >= 4) codeByteLen = 2;
    }

    // beginbfchar ... endbfchar
    const charRe = /beginbfchar([\s\S]*?)endbfchar/g;
    let m;
    while ((m = charRe.exec(cmapText)) !== null) {
      const pairRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
      let pm;
      while ((pm = pairRe.exec(m[1])) !== null) {
        const srcHex = pm[1].toUpperCase();
        if (srcHex.length >= 4) codeByteLen = 2;
        const code = parseInt(srcHex, 16);
        map.set(code, hexToUnicodeString(pm[2]));
      }
    }

    // beginbfrange ... endbfrange
    const rangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
    while ((m = rangeRe.exec(cmapText)) !== null) {
      const block = m[1];
      const lineRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(\[[\s\S]*?\]|<[0-9A-Fa-f]+>)/g;
      let lm;
      while ((lm = lineRe.exec(block)) !== null) {
        if (lm[1].length >= 4) codeByteLen = 2;
        const lo = parseInt(lm[1], 16);
        const hi = parseInt(lm[2], 16);
        const target = lm[3].trim();
        if (target.startsWith('[')) {
          const items = [];
          const itemRe = /<([0-9A-Fa-f]+)>/g;
          let im;
          while ((im = itemRe.exec(target)) !== null) items.push(im[1]);
          for (let c = lo; c <= hi && c - lo < items.length; c++) {
            map.set(c, hexToUnicodeString(items[c - lo]));
          }
        } else {
          const dstHex = target.slice(1, -1);
          const baseVal = parseInt(dstHex, 16);
          const span = Math.min(hi - lo, 2048);
          for (let i = 0; i <= span; i++) {
            const val = baseVal + i;
            map.set(lo + i, String.fromCodePoint(val));
          }
        }
      }
    }

    return { map, codeByteLen };
  }

  // --- Chargement des polices d'une page (et héritage Resources) ---
  async function buildFontDecoders(pageObj, objects, fontCache) {
    const decoders = new Map();
    const resVal = getKeyValue(pageObj.dictStr, 'Resources');
    let resStr = resolveDictStr(resVal, objects);

    // Si pas de Resources directes sur la page, remonter vers /Parent
    if (!resStr || !/\/Font\b/.test(resStr)) {
      const parentVal = getKeyValue(pageObj.dictStr, 'Parent');
      if (parentVal && parentVal.ref) {
        const parentObj = objects.get(parentVal.ref);
        if (parentObj) {
          const pRes = resolveDictStr(getKeyValue(parentObj.dictStr, 'Resources'), objects);
          if (pRes) resStr = resStr + '\n' + pRes;
        }
      }
    }

    const fontVal = getKeyValue(resStr, 'Font');
    const fontDictStr = resolveDictStr(fontVal, objects);
    if (!fontDictStr) return decoders;

    // Extraire chaque entrée /F1 12 0 R
    const entryRe = /\/([A-Za-z0-9_+-]+)\s+(\d+)\s+\d+\s+R\b/g;
    let m;
    while ((m = entryRe.exec(fontDictStr)) !== null) {
      const fontName = m[1];
      const fontObjNum = parseInt(m[2], 10);

      if (fontCache.has(fontObjNum)) {
        decoders.set(fontName, fontCache.get(fontObjNum));
        continue;
      }

      const fontObj = objects.get(fontObjNum);
      let decoder = { cmap: null, isIdentity2Byte: false };
      if (fontObj) {
        const tuVal = getKeyValue(fontObj.dictStr, 'ToUnicode');
        if (tuVal && tuVal.ref) {
          const tuObj = objects.get(tuVal.ref);
          const tuBytes = await getStreamBytes(tuObj);
          if (tuBytes) {
            const cmapText = bytesToLatin1(tuBytes);
            decoder.cmap = parseToUnicodeCMap(cmapText);
          }
        }
        if (/\/Identity-H\b|\/Type0\b/.test(fontObj.dictStr)) {
          decoder.isIdentity2Byte = true;
        }
      }
      fontCache.set(fontObjNum, decoder);
      decoders.set(fontName, decoder);
    }

    return decoders;
  }

  // --- Décodage d'une chaîne PDF (littérale (...) ou hexadécimale <...>) ---
  function unescapePdfLiteral(raw) {
    const bytes = [];
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (ch === '\\') {
        const next = raw[i + 1];
        if (next === 'n') { bytes.push(10); i++; }
        else if (next === 'r') { bytes.push(13); i++; }
        else if (next === 't') { bytes.push(9); i++; }
        else if (next === 'b') { bytes.push(8); i++; }
        else if (next === 'f') { bytes.push(12); i++; }
        else if (next === '(' || next === ')' || next === '\\') { bytes.push(next.charCodeAt(0)); i++; }
        else if (next === '\r') { i++; if (raw[i + 1] === '\n') i++; }
        else if (next === '\n') { i++; }
        else if (next >= '0' && next <= '7') {
          let oct = next;
          if (raw[i + 2] >= '0' && raw[i + 2] <= '7') {
            oct += raw[i + 2];
            if (raw[i + 3] >= '0' && raw[i + 3] <= '7') {
              oct += raw[i + 3];
              i += 3;
            } else {
              i += 2;
            }
          } else {
            i += 1;
          }
          bytes.push(parseInt(oct, 8) & 0xff);
        } else if (next !== undefined) {
          bytes.push(next.charCodeAt(0) & 0xff);
          i++;
        }
      } else {
        bytes.push(ch.charCodeAt(0) & 0xff);
      }
    }
    return bytes;
  }

  function hexToBytes(hexStr) {
    const clean = hexStr.replace(/\s+/g, '');
    const padded = clean.length % 2 === 1 ? clean + '0' : clean;
    const bytes = [];
    for (let i = 0; i < padded.length; i += 2) {
      bytes.push(parseInt(padded.slice(i, i + 2), 16));
    }
    return bytes;
  }

  function decodePdfBytes(bytes, fontDecoder) {
    if (!bytes || !bytes.length) return '';
    if (fontDecoder && fontDecoder.cmap && fontDecoder.cmap.map.size > 0) {
      const { map, codeByteLen } = fontDecoder.cmap;
      const use2Byte = codeByteLen === 2 || fontDecoder.isIdentity2Byte;
      let out = '';
      if (use2Byte && bytes.length >= 2) {
        for (let i = 0; i < bytes.length; i += 2) {
          const code = i + 1 < bytes.length ? (bytes[i] << 8) | bytes[i + 1] : bytes[i];
          if (map.has(code)) {
            out += map.get(code);
          } else if (map.has(bytes[i])) {
            out += map.get(bytes[i]);
            i--; // revenir sur 1 octet
          } else if (code >= 32 && code < 0xffff) {
            out += decodeWinAnsiByte(bytes[i]) + (i + 1 < bytes.length ? decodeWinAnsiByte(bytes[i + 1]) : '');
          }
        }
        return out;
      } else {
        for (let i = 0; i < bytes.length; i++) {
          const b = bytes[i];
          out += map.has(b) ? map.get(b) : decodeWinAnsiByte(b);
        }
        return out;
      }
    }

    // Sans CMap : détecter éventuel BOM UTF-16BE
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      let out = '';
      for (let i = 2; i + 1 < bytes.length; i += 2) {
        out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
      }
      return out;
    }

    // Fallback WinAnsiEncoding
    let out = '';
    for (let i = 0; i < bytes.length; i++) {
      out += decodeWinAnsiByte(bytes[i]);
    }
    return out;
  }

  // --- Analyseur de Content Stream (opérateurs texte BT..ET) ---
  function tokenizeContentStream(streamText) {
    const tokens = [];
    const len = streamText.length;
    let i = 0;

    while (i < len) {
      const ch = streamText[i];
      // Espaces
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\0') {
        i++;
        continue;
      }
      // Commentaire %
      if (ch === '%') {
        while (i < len && streamText[i] !== '\n' && streamText[i] !== '\r') i++;
        continue;
      }
      // Chaîne littérale (...)
      if (ch === '(') {
        let depth = 1;
        let raw = '';
        i++;
        while (i < len && depth > 0) {
          const c = streamText[i];
          if (c === '\\') {
            raw += c + (streamText[i + 1] || '');
            i += 2;
            continue;
          }
          if (c === '(') depth++;
          else if (c === ')') {
            depth--;
            if (depth === 0) {
              i++;
              break;
            }
          }
          raw += c;
          i++;
        }
        tokens.push({ type: 'str', bytes: unescapePdfLiteral(raw) });
        continue;
      }
      // Dictionnaire <<...>> ignoré ou chaîne hexadécimale <...>
      if (ch === '<') {
        if (streamText[i + 1] === '<') {
          let depth = 1;
          i += 2;
          while (i < len && depth > 0) {
            if (streamText[i] === '<' && streamText[i + 1] === '<') { depth++; i += 2; }
            else if (streamText[i] === '>' && streamText[i + 1] === '>') { depth--; i += 2; }
            else i++;
          }
          continue;
        }
        let hex = '';
        i++;
        while (i < len && streamText[i] !== '>') {
          hex += streamText[i++];
        }
        i++; // skip '>'
        tokens.push({ type: 'str', bytes: hexToBytes(hex) });
        continue;
      }
      // Tableau [...]
      if (ch === '[') {
        tokens.push({ type: 'arr_start' });
        i++;
        continue;
      }
      if (ch === ']') {
        tokens.push({ type: 'arr_end' });
        i++;
        continue;
      }
      // Nom /Font
      if (ch === '/') {
        let name = '';
        i++;
        while (i < len && !/[\s\[\]<>()\/%]/.test(streamText[i])) {
          name += streamText[i++];
        }
        tokens.push({ type: 'name', value: name });
        continue;
      }
      // Délimiteurs isolés (ex. ')' ou '>' résiduels) : avancer impérativement pour éviter toute boucle infinie
      if (ch === ')' || ch === '>') {
        i++;
        continue;
      }
      // Nombre ou opérateur
      const wordStart = i;
      let word = '';
      while (i < len && !/[\s\[\]<>()\/%]/.test(streamText[i])) {
        word += streamText[i++];
      }
      if (i === wordStart) {
        // Garde-fou absolu anti-boucle infinie
        i++;
        continue;
      }
      // Ignorer les données binaires d'une image inline (BI ... ID <binaire> EI)
      if (word === 'ID' && tokens.length > 0 && tokens.slice(-20).some((t) => t.type === 'op' && t.value === 'BI')) {
        const eiIdx = streamText.indexOf('EI', i + 1);
        i = eiIdx !== -1 ? eiIdx + 2 : len;
        continue;
      }
      if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) {
        tokens.push({ type: 'num', value: parseFloat(word) });
      } else if (word) {
        tokens.push({ type: 'op', value: word });
      }
    }
    return tokens;
  }

  function extractTextRunsFromStream(streamText, fontDecoders) {
    const tokens = tokenizeContentStream(streamText);
    const runs = [];

    let inText = false;
    let currentFont = null;
    let fontSize = 10;
    let leading = 12;
    let tx = 0;
    let ty = 0;
    let lineX = 0;
    let lineY = 0;

    // Pile CTM basique (translation) pour q / Q / cm
    const ctmStack = [];
    let ctmX = 0;
    let ctmY = 0;
    let ctmScaleX = 1;
    let ctmScaleY = 1;

    const operands = [];
    let inArray = false;
    let currentArray = [];

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.type === 'arr_start') {
        inArray = true;
        currentArray = [];
        continue;
      }
      if (tok.type === 'arr_end') {
        inArray = false;
        operands.push({ type: 'arr', items: currentArray });
        currentArray = [];
        continue;
      }
      if (inArray) {
        currentArray.push(tok);
        continue;
      }
      if (tok.type !== 'op') {
        operands.push(tok);
        continue;
      }

      const op = tok.value;
      if (op === 'q') {
        ctmStack.push({ ctmX, ctmY, ctmScaleX, ctmScaleY });
      } else if (op === 'Q') {
        const prev = ctmStack.pop();
        if (prev) ({ ctmX, ctmY, ctmScaleX, ctmScaleY } = prev);
      } else if (op === 'cm' && operands.length >= 6) {
        const a = operands[operands.length - 6].value || 1;
        const d = operands[operands.length - 3].value || 1;
        const e = operands[operands.length - 2].value || 0;
        const f = operands[operands.length - 1].value || 0;
        ctmX += e * ctmScaleX;
        ctmY += f * ctmScaleY;
        if (Math.abs(a) > 0.001) ctmScaleX *= a;
        if (Math.abs(d) > 0.001) ctmScaleY *= d;
      } else if (op === 'BT') {
        inText = true;
        tx = 0; ty = 0; lineX = 0; lineY = 0;
      } else if (op === 'ET') {
        inText = false;
      } else if (op === 'Tf' && operands.length >= 2) {
        const nameTok = operands[operands.length - 2];
        const sizeTok = operands[operands.length - 1];
        if (nameTok.type === 'name') currentFont = fontDecoders.get(nameTok.value) || null;
        if (sizeTok.type === 'num') fontSize = Math.abs(sizeTok.value) || 10;
      } else if (op === 'TL' && operands.length >= 1) {
        leading = operands[operands.length - 1].value || 12;
      } else if (op === 'Tm' && operands.length >= 6) {
        const e = operands[operands.length - 2].value || 0;
        const f = operands[operands.length - 1].value || 0;
        tx = lineX = e;
        ty = lineY = f;
      } else if ((op === 'Td' || op === 'TD') && operands.length >= 2) {
        const dx = operands[operands.length - 2].value || 0;
        const dy = operands[operands.length - 1].value || 0;
        if (op === 'TD') leading = -dy;
        lineX += dx;
        lineY += dy;
        tx = lineX;
        ty = lineY;
      } else if (op === 'T*') {
        lineY -= leading;
        tx = lineX;
        ty = lineY;
      } else if (inText && (op === 'Tj' || op === "'" || op === '"')) {
        if (op === "'" || op === '"') {
          lineY -= leading;
          tx = lineX;
          ty = lineY;
        }
        const strTok = operands[operands.length - 1];
        if (strTok && strTok.type === 'str') {
          const text = decodePdfBytes(strTok.bytes, currentFont);
          if (text) {
            const effSize = fontSize * Math.abs(ctmScaleX || 1);
            runs.push({
              x: ctmX + tx * ctmScaleX,
              y: ctmY + ty * ctmScaleY,
              text,
              fontSize: effSize > 1 ? effSize : fontSize,
            });
            tx += text.length * fontSize * 0.48;
          }
        }
      } else if (inText && op === 'TJ') {
        const arrTok = operands[operands.length - 1];
        if (arrTok && arrTok.type === 'arr') {
          let combined = '';
          const startX = ctmX + tx * ctmScaleX;
          const startY = ctmY + ty * ctmScaleY;
          for (const item of arrTok.items) {
            if (item.type === 'str') {
              combined += decodePdfBytes(item.bytes, currentFont);
            } else if (item.type === 'num') {
              // Un grand décalage négatif dans TJ signifie un espace entre mots
              if (item.value < -140 && combined && !combined.endsWith(' ')) {
                combined += ' ';
              }
            }
          }
          if (combined) {
            const effSize = fontSize * Math.abs(ctmScaleX || 1);
            runs.push({ x: startX, y: startY, text: combined, fontSize: effSize > 1 ? effSize : fontSize });
            tx += combined.length * fontSize * 0.48;
          }
        }
      }

      operands.length = 0;
    }

    return runs;
  }

  // --- Regroupement des fragments (X, Y) en lignes visuelles ordonnées ---
  function buildLinesFromRuns(runs) {
    if (!runs.length) return [];
    // Trier de haut en bas (Y décroissant) puis gauche à droite (X croissant)
    const sorted = runs
      .map((r) => ({ ...r, text: r.text.replace(/\u0000/g, '') }))
      .filter((r) => r.text.length > 0)
      .sort((a, b) => {
        if (Math.abs(b.y - a.y) > 3.2) return b.y - a.y;
        return a.x - b.x;
      });

    const lines = [];
    for (const run of sorted) {
      const last = lines.length ? lines[lines.length - 1] : null;
      if (last && Math.abs(last.y - run.y) <= 3.5) {
        last.items.push(run);
      } else {
        lines.push({ y: run.y, items: [run] });
      }
    }

    // Re-trier les lignes de haut en bas et les items de gauche à droite
    lines.sort((a, b) => b.y - a.y);

    return lines
      .map((line) => {
        line.items.sort((a, b) => a.x - b.x);
        let text = '';
        let prevEndX = null;
        for (const item of line.items) {
          if (prevEndX !== null) {
            const gap = item.x - prevEndX;
            if (gap > 25) {
              text += '   '; // Séparateur de colonne visuelle
            } else if (gap > 2.2 && !text.endsWith(' ') && !item.text.startsWith(' ')) {
              text += ' ';
            }
          }
          text += item.text;
          prevEndX = item.x + item.text.length * (item.fontSize || 9) * 0.46;
        }
        return { y: line.y, text: text.replace(/[ \t]+/g, ' ').trim(), rawText: text.trim(), items: line.items };
      })
      .filter((l) => l.text.length > 0);
  }

  // --- Parcours ordonné de l'arbre des pages (/Pages -> /Kids) ---
  function collectOrderedPages(objects) {
    // Trouver le nœud racine /Catalog -> /Pages
    let rootPagesRef = null;
    for (const obj of objects.values()) {
      if (/\/Type\s*\/Catalog\b/.test(obj.dictStr)) {
        const pVal = getKeyValue(obj.dictStr, 'Pages');
        if (pVal && pVal.ref) {
          rootPagesRef = pVal.ref;
          break;
        }
      }
    }

    const pageObjs = [];
    const visited = new Set();

    function walk(refNum) {
      if (visited.has(refNum)) return;
      visited.add(refNum);
      const obj = objects.get(refNum);
      if (!obj) return;
      if (/\/Type\s*\/Page\b(?!s)/.test(obj.dictStr)) {
        pageObjs.push(obj);
        return;
      }
      const kidsVal = getKeyValue(obj.dictStr, 'Kids');
      if (typeof kidsVal === 'string') {
        const refs = getRefList(kidsVal);
        for (const r of refs) walk(r);
      }
    }

    if (rootPagesRef) walk(rootPagesRef);

    // Fallback si /Catalog non trouvé
    if (!pageObjs.length) {
      for (const obj of objects.values()) {
        if (/\/Type\s*\/Page\b(?!s)/.test(obj.dictStr)) {
          pageObjs.push(obj);
        }
      }
    }
    return pageObjs;
  }

  /**
   * Extrait tout le texte d'un fichier PDF (ArrayBuffer) page par page.
   */
  async function extractPdfText(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    // Vérifier signature %PDF-
    const head = bytesToLatin1(bytes.subarray(0, 16));
    if (!head.includes('%PDF-')) {
      throw new Error("Le fichier sélectionné ne semble pas être un PDF valide.");
    }

    const latin1 = bytesToLatin1(bytes);
    if (/\/Encrypt\b/.test(latin1)) {
      throw new Error(
        "Ce PDF est chiffré/protégé par mot de passe. Astuce : ouvrez-le dans votre lecteur PDF, faites Ctrl+A puis Ctrl+C, et collez le texte dans la zone « Coller depuis le PDF » juste en dessous."
      );
    }

    const objects = indexPdfObjects(bytes, latin1);
    await expandObjectStreams(objects);

    const pageObjs = collectOrderedPages(objects);
    const fontCache = new Map();
    const pages = [];

    for (let idx = 0; idx < pageObjs.length; idx++) {
      const pageObj = pageObjs[idx];
      const fontDecoders = await buildFontDecoders(pageObj, objects, fontCache);

      // Récupérer tous les flux /Contents de la page
      const contentsVal = getKeyValue(pageObj.dictStr, 'Contents');
      let contentRefs = [];
      if (contentsVal && contentsVal.ref) {
        const target = objects.get(contentsVal.ref);
        if (target && !target.streamBytes && /^\s*\[/.test(target.dictStr)) {
          contentRefs = getRefList(target.dictStr);
        } else {
          contentRefs = [contentsVal.ref];
        }
      } else if (typeof contentsVal === 'string') {
        contentRefs = getRefList(contentsVal);
      }

      const allRuns = [];
      for (const ref of contentRefs) {
        const streamObj = objects.get(ref);
        const decoded = await getStreamBytes(streamObj);
        if (!decoded) continue;
        const streamText = bytesToLatin1(decoded);
        const runs = extractTextRunsFromStream(streamText, fontDecoders);
        for (const r of runs) allRuns.push(r);
      }

      const lines = buildLinesFromRuns(allRuns);
      const text = lines.map((l) => l.text).join('\n');
      pages.push({
        pageNumber: idx + 1,
        text,
        lines,
      });
    }

    const fullText = pages.map((p) => p.text).join('\n\n--- PAGE ---\n\n');
    return {
      pageCount: pages.length,
      pages,
      fullText,
    };
  }

  global.PdfLite = {
    extractPdfText,
  };
})(window);

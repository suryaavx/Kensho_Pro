/* ============================================================================
 * [MODULE SECTION: OFFLINE EXCEL / CSV COMPARE ENGINE & VIEWPORT (excel_compare.js)]
 * WHAT THIS IS: 100% offline parser, date/time decoder, & Rev A vs Rev B diff
 *   engine for Excel (.xlsx / .xlsm) and delimited (.csv / .tsv) workbooks,
 *   mounted inside Kensho Pro's Compare viewport (#vp). Supports native zoom,
 *   synchronized Split View with red diff cells, and color-coded 3-sheet .xlsx
 *   + .csv export.
 * WHY / HOW TO EDIT: Pure JS ZIP/XML + CSV parser & .xlsx writer (zero deps).
 * ============================================================================ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  }
  if (typeof window !== 'undefined') {
    window.ExcelCompare = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const EXCEL_EXT_RE = /\.(xlsx|xlsm|csv|tsv)$/i;

  const State = {
    active: false,
    slotA: null, // { name, path, workbook }
    slotB: null, // { name, path, workbook }
    selectedSheet: '',
    keyColumn: '__ROW__', // '__ROW__' or column index string '0', '1', ...
    viewMode: 'unified',  // 'unified' | 'side'
    zoom: 1.0,            // 0.5 .. 2.5
    changesOnly: false,
    ignoreCaseWs: false,
    numTol: 0,
    searchQuery: '',
    lastDiff: null,
    deviations: [],
    selectedDevIdx: -1
  };

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function escXml(s) {
    return String(s == null ? '' : s)
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function decodeXmlEntities(s) {
    if (!s) return '';
    return String(s)
      .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => {
        const cp = parseInt(h, 16);
        return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
      })
      .replace(/&#(\d+);/g, (_, d) => {
        const cp = parseInt(d, 10);
        return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
      })
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  }

  function colLettersToIndex(letters) {
    let idx = 0;
    const up = String(letters || '').toUpperCase();
    for (let i = 0; i < up.length; i++) {
      const code = up.charCodeAt(i);
      if (code >= 65 && code <= 90) {
        idx = idx * 26 + (code - 64);
      }
    }
    return Math.max(0, idx - 1);
  }

  function indexToColLetters(idx) {
    let n = Math.max(0, Math.floor(idx)) + 1;
    let out = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      out = String.fromCharCode(65 + rem) + out;
      n = Math.floor((n - 1) / 26);
    }
    return out;
  }

  // ---- Pure-JS Offline ZIP Reader & Writer for .xlsx / .xlsm ----
  async function inflateRawBytes(u8) {
    if (typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      writer.write(u8);
      writer.close();
      const chunks = [];
      const reader = ds.readable.getReader();
      let total = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) { chunks.push(value); total += value.byteLength; }
      }
      const merged = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) { merged.set(c, off); off += c.byteLength; }
      return merged;
    }
    if (typeof require === 'function') {
      const zlib = require('zlib');
      return new Uint8Array(zlib.inflateRawSync(Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength)));
    }
    throw new Error('Raw deflate decompression is unavailable in this runtime.');
  }

  async function unzipEntries(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocdOff = -1;
    const minOff = Math.max(0, u8.length - 65558);
    for (let i = u8.length - 22; i >= minOff; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) {
        eocdOff = i;
        break;
      }
    }
    if (eocdOff < 0) throw new Error('Invalid .xlsx archive (missing ZIP directory).');

    const cdCount = dv.getUint16(eocdOff + 10, true);
    const cdOffset = dv.getUint32(eocdOff + 16, true);
    const dec = new TextDecoder('utf-8');
    const entries = new Map();

    let ptr = cdOffset;
    for (let i = 0; i < cdCount && ptr + 46 <= u8.length; i++) {
      if (dv.getUint32(ptr, true) !== 0x02014b50) break;
      const method = dv.getUint16(ptr + 10, true);
      const compSize = dv.getUint32(ptr + 20, true);
      const nameLen = dv.getUint16(ptr + 28, true);
      const extraLen = dv.getUint16(ptr + 30, true);
      const commentLen = dv.getUint16(ptr + 32, true);
      const localHdrOff = dv.getUint32(ptr + 42, true);
      const name = dec.decode(u8.subarray(ptr + 46, ptr + 46 + nameLen)).replace(/^\/+/, '');
      ptr += 46 + nameLen + extraLen + commentLen;

      if (localHdrOff + 30 > u8.length || dv.getUint32(localHdrOff, true) !== 0x04034b50) continue;
      const lNameLen = dv.getUint16(localHdrOff + 26, true);
      const lExtraLen = dv.getUint16(localHdrOff + 28, true);
      const dataStart = localHdrOff + 30 + lNameLen + lExtraLen;
      const compData = u8.subarray(dataStart, dataStart + compSize);

      if (method === 0) {
        entries.set(name, compData);
      } else if (method === 8) {
        entries.set(name, await inflateRawBytes(compData));
      }
    }
    return entries;
  }

  const CRC32_TABLE = (() => {
    const tbl = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
      tbl[n] = c >>> 0;
    }
    return tbl;
  })();

  function crc32Bytes(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function buildZipArchive(fileEntries) {
    const enc = new TextEncoder();
    const locals = [];
    const centrals = [];
    let offset = 0;
    for (const [name, content] of fileEntries) {
      const nb = enc.encode(name);
      const db = content instanceof Uint8Array ? content : enc.encode(String(content));
      const crc = crc32Bytes(db);

      const lh = new Uint8Array(30 + nb.length);
      const ldv = new DataView(lh.buffer);
      ldv.setUint32(0, 0x04034b50, true);
      ldv.setUint16(4, 20, true);
      ldv.setUint16(8, 0, true); // stored
      ldv.setUint32(14, crc, true);
      ldv.setUint32(18, db.length, true);
      ldv.setUint32(22, db.length, true);
      ldv.setUint16(26, nb.length, true);
      lh.set(nb, 30);
      locals.push(lh, db);

      const ch = new Uint8Array(46 + nb.length);
      const cdv = new DataView(ch.buffer);
      cdv.setUint32(0, 0x02014b50, true);
      cdv.setUint16(4, 20, true);
      cdv.setUint16(6, 20, true);
      cdv.setUint32(16, crc, true);
      cdv.setUint32(20, db.length, true);
      cdv.setUint32(24, db.length, true);
      cdv.setUint16(28, nb.length, true);
      cdv.setUint32(42, offset, true);
      ch.set(nb, 46);
      centrals.push(ch);

      offset += lh.length + db.length;
    }
    const cdSize = centrals.reduce((s, b) => s + b.length, 0);
    const eocd = new Uint8Array(22);
    const edv = new DataView(eocd.buffer);
    edv.setUint32(0, 0x06054b50, true);
    edv.setUint16(8, centrals.length, true);
    edv.setUint16(10, centrals.length, true);
    edv.setUint32(12, cdSize, true);
    edv.setUint32(16, offset, true);

    const out = new Uint8Array(offset + cdSize + 22);
    let pos = 0;
    for (const b of locals) { out.set(b, pos); pos += b.length; }
    for (const b of centrals) { out.set(b, pos); pos += b.length; }
    out.set(eocd, pos);
    return out;
  }

  // ---- Excel Date / Time Format Detection & Serial Decoder ----
  const BUILTIN_DATE_FMT_IDS = new Set([14, 15, 16, 17, 22]);
  const BUILTIN_TIME_FMT_IDS = new Set([18, 19, 20, 21, 45, 46, 47]);

  function classifyNumFmtCode(numFmtId, fmtCode) {
    if (BUILTIN_DATE_FMT_IDS.has(numFmtId)) return numFmtId === 22 ? 'datetime' : 'date';
    if (BUILTIN_TIME_FMT_IDS.has(numFmtId)) return 'time';
    if (!fmtCode) return '';
    // Strip quoted literals, escaped chars, and [Color]/[Locale] brackets
    const stripped = String(fmtCode)
      .replace(/"[^"]*"/g, '')
      .replace(/\\./g, '')
      .replace(/\[[^\]]*\]/g, '')
      .toLowerCase();
    const hasDate = /[yd]|(^|[^a-z])m{1,5}([^a-z]|$)/.test(stripped) && !/^[#0.,?\s%e+-]+$/.test(stripped);
    const hasTime = /[hs]|am\/pm|a\/p/.test(stripped);
    if (hasDate && hasTime) return 'datetime';
    if (hasDate) return 'date';
    if (hasTime) return 'time';
    return '';
  }

  const EXCEL_THEME_COLORS = [
    '#FFFFFF', '#000000', '#E7E6E6', '#44546A', '#4472C4',
    '#ED7D31', '#A5A5A5', '#FFC000', '#5B9BD5', '#70AD47'
  ];
  const EXCEL_INDEXED_COLORS = {
    0: '#000000', 1: '#FFFFFF', 2: '#FF0000', 3: '#00FF00', 4: '#0000FF', 5: '#FFFF00',
    6: '#FF00FF', 7: '#00FFFF', 8: '#000000', 9: '#FFFFFF', 10: '#FF0000', 11: '#00FF00',
    12: '#0000FF', 13: '#FFFF00', 14: '#FF00FF', 15: '#00FFFF', 16: '#800000', 17: '#008000',
    18: '#000080', 19: '#808000', 20: '#800080', 21: '#008080', 22: '#C0C0C0', 23: '#808080',
    24: '#9999FF', 25: '#993366', 26: '#FFFFCC', 27: '#CCFFFF', 28: '#660066', 29: '#FF8080',
    30: '#0066CC', 31: '#CCCCFF', 40: '#00CCFF', 41: '#CCFFFF', 42: '#CCFFCC', 43: '#FFFF99',
    44: '#99CCFF', 45: '#FF99CC', 46: '#CC99FF', 47: '#FFCC99', 48: '#3366FF', 49: '#33CCCC',
    50: '#99CC00', 51: '#FFCC00', 52: '#FF9900', 53: '#FF6600', 54: '#666699', 55: '#969696'
  };

  function applyTintToHex(hex, tint) {
    if (!hex || !Number.isFinite(tint) || Math.abs(tint) < 1e-4) return hex;
    const h = hex.replace('#', '');
    if (h.length !== 6) return hex;
    let r = parseInt(h.slice(0, 2), 16);
    let g = parseInt(h.slice(2, 4), 16);
    let b = parseInt(h.slice(4, 6), 16);
    const adj = c => tint < 0
      ? Math.round(c * (1 + tint))
      : Math.round(c + (255 - c) * tint);
    r = Math.max(0, Math.min(255, adj(r)));
    g = Math.max(0, Math.min(255, adj(g)));
    b = Math.max(0, Math.min(255, adj(b)));
    return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
  }

  function resolveExcelColorTag(tagBody) {
    if (!tagBody) return '';
    const rgbM = /\brgb="([0-9A-Fa-f]{6,8})"/.exec(tagBody);
    if (rgbM) {
      const raw = rgbM[1];
      const hex6 = raw.length === 8 ? raw.slice(2) : raw;
      return '#' + hex6.toUpperCase();
    }
    const idxM = /\bindexed="(\d+)"/.exec(tagBody);
    if (idxM) {
      const idx = parseInt(idxM[1], 10);
      if (EXCEL_INDEXED_COLORS[idx]) return EXCEL_INDEXED_COLORS[idx];
    }
    const thM = /\btheme="(\d+)"/.exec(tagBody);
    if (thM) {
      const thIdx = parseInt(thM[1], 10);
      const base = EXCEL_THEME_COLORS[thIdx];
      if (base) {
        const tintM = /\btint="([^"]+)"/.exec(tagBody);
        return tintM ? applyTintToHex(base, parseFloat(tintM[1])) : base;
      }
    }
    return '';
  }

  function contrastTextForBg(bgHex) {
    if (!bgHex || !/^#[0-9A-Fa-f]{6}$/.test(bgHex)) return '';
    const r = parseInt(bgHex.slice(1, 3), 16);
    const g = parseInt(bgHex.slice(3, 5), 16);
    const b = parseInt(bgHex.slice(5, 7), 16);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return lum > 0.58 ? '#111827' : '#F8FAFC';
  }

  function parseStylesXml(xml) {
    const xfList = [];
    if (!xml) return xfList;
    const numFmts = new Map();
    const nfRe = /<numFmt\b([^>]+)\/?>/g;
    let m;
    while ((m = nfRe.exec(xml)) !== null) {
      const idM = /\bnumFmtId="(\d+)"/.exec(m[1]);
      const codeM = /\bformatCode="([^"]*)"/.exec(m[1]);
      if (idM && codeM) numFmts.set(parseInt(idM[1], 10), decodeXmlEntities(codeM[1]));
    }

    const fonts = [];
    const fontsM = /<fonts\b[^>]*>([\s\S]*?)<\/fonts>/.exec(xml);
    if (fontsM) {
      const fRe = /<font\b[^>]*>([\s\S]*?)<\/font>/g;
      let fm;
      while ((fm = fRe.exec(fontsM[1])) !== null) {
        const body = fm[1];
        const bM = /<b\b([^>]*?)\/?\s*>/.exec(body);
        const bold = !!(bM && !/\bval="(?:0|false)"/i.test(bM[1] || ''));
        const colM = /<color\b([^>]+)\/?>/.exec(body);
        const fg = colM ? resolveExcelColorTag(colM[1]) : '';
        fonts.push({ bold, fg });
      }
    }

    const fills = [];
    const fillsM = /<fills\b[^>]*>([\s\S]*?)<\/fills>/.exec(xml);
    if (fillsM) {
      const flRe = /<fill\b[^>]*>([\s\S]*?)<\/fill>/g;
      let flm;
      while ((flm = flRe.exec(fillsM[1])) !== null) {
        const body = flm[1];
        let bg = '';
        const pfM = /<patternFill\b([^>]*?)(?:\/>|>([\s\S]*?)<\/patternFill>)/.exec(body);
        if (pfM) {
          const pTypeM = /\bpatternType="([^"]+)"/.exec(pfM[1] || '');
          const pType = pTypeM ? pTypeM[1] : '';
          if (pType && pType !== 'none' && pType !== 'gray125') {
            const fgM = /<fgColor\b([^>]+)\/?>/.exec(pfM[2] || '');
            if (fgM) bg = resolveExcelColorTag(fgM[1]);
          }
        }
        fills.push({ bg });
      }
    }

    const cellXfsM = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml);
    if (cellXfsM) {
      const xfRe = /<xf\b([^>]*?)(?:\/>|>[\s\S]*?<\/xf>)/g;
      let xm;
      while ((xm = xfRe.exec(cellXfsM[1])) !== null) {
        const attrs = xm[1] || '';
        const idM = /\bnumFmtId="(\d+)"/.exec(attrs);
        const fillM = /\bfillId="(\d+)"/.exec(attrs);
        const fontM = /\bfontId="(\d+)"/.exec(attrs);
        const nfId = idM ? parseInt(idM[1], 10) : 0;
        const fillId = fillM ? parseInt(fillM[1], 10) : 0;
        const fontId = fontM ? parseInt(fontM[1], 10) : 0;
        const kind = classifyNumFmtCode(nfId, numFmts.get(nfId) || '');
        const fillObj = fills[fillId] || {};
        const fontObj = fonts[fontId] || {};
        xfList.push({
          kind,
          bg: fillObj.bg || '',
          fg: fontObj.fg || '',
          bold: !!fontObj.bold
        });
      }
    }
    return xfList;
  }

  function formatExcelSerial(serialVal, kind, is1904 = false) {
    const num = Number(serialVal);
    if (!Number.isFinite(num) || num < 0) return String(serialVal);
    const pad2 = n => String(n).padStart(2, '0');
    const wholeDays = Math.floor(num);
    let fracDay = num - wholeDays;
    let totalSecs = Math.round(fracDay * 86400);
    let extraDay = 0;
    if (totalSecs >= 86400) { totalSecs -= 86400; extraDay = 1; }
    const hh = Math.floor(totalSecs / 3600);
    const mm = Math.floor((totalSecs % 3600) / 60);
    const ss = totalSecs % 60;
    const timeStr = `${pad2(hh)}:${pad2(mm)}:${pad2(ss)}`;
    if (kind === 'time' || (wholeDays === 0 && kind === 'datetime')) {
      return timeStr;
    }
    // Support both Excel 1900 epoch (with 1900-02-29 leap bug) and 1904 Mac epoch
    const utcMs = is1904
      ? (Date.UTC(1904, 0, 1) + (wholeDays + extraDay) * 86400000)
      : (Date.UTC(1899, 11, 31) + (wholeDays + extraDay - (wholeDays >= 60 ? 1 : 0)) * 86400000);
    const dt = new Date(utcMs);
    const dateStr = `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
    if (kind === 'datetime' || fracDay > 1e-6) {
      return `${dateStr} ${timeStr}`;
    }
    return dateStr;
  }

  function parseSharedStringsXml(xml) {
    const list = [];
    if (!xml) return list;
    const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let m;
    while ((m = siRe.exec(xml)) !== null) {
      const inner = m[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
      let text = '';
      const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
      let tm;
      while ((tm = tRe.exec(inner)) !== null) {
        text += decodeXmlEntities(tm[1]);
      }
      list.push(text);
    }
    return list;
  }

  function parseSheetXml(xml, sharedStrings, xfList = [], is1904 = false) {
    const rowsMap = new Map();
    const stylesMap = new Map();
    let maxRow = 0;
    let maxCol = 0;

    const rowRe = /<row\b([^>]*)>([\s\S]*?)<\/row>/g;
    let rm;
    let autoRow = 0;
    while ((rm = rowRe.exec(xml)) !== null) {
      const rAttrs = rm[1] || '';
      const rNumMatch = /\br="(\d+)"/.exec(rAttrs);
      const rIdx = rNumMatch ? (parseInt(rNumMatch[1], 10) - 1) : autoRow;
      autoRow = rIdx + 1;
      if (rIdx > maxRow) maxRow = rIdx;

      const rowBody = rm[2] || '';
      const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
      let cm;
      let autoCol = 0;
      while ((cm = cellRe.exec(rowBody)) !== null) {
        const cAttrs = cm[1] || '';
        const cBody = cm[2] || '';
        const refMatch = /\br="([A-Za-z]+)(\d+)"/.exec(cAttrs);
        const cIdx = refMatch ? colLettersToIndex(refMatch[1]) : autoCol;
        autoCol = cIdx + 1;
        if (cIdx > maxCol) maxCol = cIdx;

        const typeMatch = /\bt="([^"]+)"/.exec(cAttrs);
        const styleMatch = /\bs="(\d+)"/.exec(cAttrs);
        const styleIdx = styleMatch ? parseInt(styleMatch[1], 10) : -1;
        const xfObj = (styleIdx >= 0 && styleIdx < xfList.length) ? xfList[styleIdx] : null;
        const fmtKind = xfObj ? (typeof xfObj === 'string' ? xfObj : (xfObj.kind || '')) : '';
        if (xfObj && typeof xfObj === 'object' && (xfObj.bg || xfObj.fg || xfObj.bold)) {
          let sMap = stylesMap.get(rIdx);
          if (!sMap) { sMap = new Map(); stylesMap.set(rIdx, sMap); }
          sMap.set(cIdx, { bg: xfObj.bg || '', fg: xfObj.fg || '', bold: !!xfObj.bold });
        }
        const cellType = typeMatch ? typeMatch[1] : '';
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(cBody);
        const fMatch = /<f\b[^>]*>([\s\S]*?)<\/f>/.exec(cBody);

        let val = '';
        if (cellType === 's') {
          const sIdx = vMatch ? parseInt(vMatch[1], 10) : -1;
          val = (sIdx >= 0 && sIdx < sharedStrings.length) ? sharedStrings[sIdx] : '';
        } else if (cellType === 'inlineStr') {
          let isTxt = '';
          const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
          let tm;
          while ((tm = tRe.exec(cBody)) !== null) isTxt += decodeXmlEntities(tm[1]);
          val = isTxt;
        } else if (cellType === 'b') {
          val = (vMatch && vMatch[1] === '1') ? 'TRUE' : 'FALSE';
        } else if (vMatch) {
          const rawV = decodeXmlEntities(vMatch[1]);
          if (fmtKind && (cellType === '' || cellType === 'n') && rawV !== '' && !Number.isNaN(Number(rawV))) {
            val = formatExcelSerial(rawV, fmtKind, is1904);
          } else {
            val = rawV;
          }
        } else if (fMatch) {
          val = '=' + decodeXmlEntities(fMatch[1]);
        }

        if (val !== '' || fMatch) {
          let rMap = rowsMap.get(rIdx);
          if (!rMap) { rMap = new Map(); rowsMap.set(rIdx, rMap); }
          rMap.set(cIdx, val);
        }
      }
    }

    const numRows = rowsMap.size > 0 ? (maxRow + 1) : 0;
    const numCols = rowsMap.size > 0 ? (maxCol + 1) : 0;
    const rows = [];
    const styles = [];
    for (let r = 0; r < numRows; r++) {
      const rMap = rowsMap.get(r);
      const sMap = stylesMap.get(r);
      const arr = new Array(numCols).fill('');
      const sArr = new Array(numCols).fill(null);
      if (rMap) {
        for (const [c, v] of rMap.entries()) arr[c] = v;
      }
      if (sMap) {
        for (const [c, sv] of sMap.entries()) sArr[c] = sv;
      }
      rows.push(arr);
      styles.push(sArr);
    }
    return { rows, styles, numRows, numCols };
  }

  async function parseXLSX(bytes) {
    const entries = await unzipEntries(bytes);
    const dec = new TextDecoder('utf-8');
    const readText = (p) => {
      const b = entries.get(p) || entries.get(p.replace(/^xl\//, ''));
      return b ? dec.decode(b) : '';
    };

    const sharedStrings = parseSharedStringsXml(readText('xl/sharedStrings.xml'));
    const xfTypes = parseStylesXml(readText('xl/styles.xml'));
    const wbXml = readText('xl/workbook.xml');
    const is1904 = /\bdate1904="(?:1|true)"/i.test(wbXml);
    const relsXml = readText('xl/_rels/workbook.xml.rels');

    const relMap = new Map();
    const relRe = /<Relationship\b([^>]+)\/?>/g;
    let rm;
    while ((rm = relRe.exec(relsXml)) !== null) {
      const attrs = rm[1];
      const idM = /\bId="([^"]+)"/.exec(attrs);
      const tgtM = /\bTarget="([^"]+)"/.exec(attrs);
      if (idM && tgtM) {
        let tgt = tgtM[1].replace(/^\/+/, '');
        if (!tgt.startsWith('xl/')) tgt = 'xl/' + tgt.replace(/^\.\.\//, '');
        relMap.set(idM[1], tgt);
      }
    }

    const sheets = [];
    const sheetRe = /<sheet\b([^>]+)\/?>/g;
    let sm;
    let fallbackIdx = 1;
    while ((sm = sheetRe.exec(wbXml)) !== null) {
      const attrs = sm[1];
      const nameM = /\bname="([^"]+)"/.exec(attrs);
      const ridM = /\br:id="([^"]+)"/.exec(attrs);
      const name = nameM ? decodeXmlEntities(nameM[1]) : `Sheet${fallbackIdx}`;
      const targetPath = (ridM && relMap.get(ridM[1])) || `xl/worksheets/sheet${fallbackIdx}.xml`;
      fallbackIdx++;
      const sXml = readText(targetPath);
      const parsed = sXml ? parseSheetXml(sXml, sharedStrings, xfTypes, is1904) : { rows: [], styles: [], numRows: 0, numCols: 0 };
      sheets.push({ name, ...parsed });
    }

    if (!sheets.length) {
      for (const [k, v] of entries.entries()) {
        if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(k)) {
          const parsed = parseSheetXml(dec.decode(v), sharedStrings, xfTypes, is1904);
          sheets.push({ name: k.split('/').pop().replace(/\.xml$/i, ''), ...parsed });
        }
      }
    }
    return { format: 'xlsx', sheets };
  }

  function parseDelimitedText(text, delim) {
    const clean = String(text || '').replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;
    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (inQuotes) {
        if (ch === '"') {
          if (clean[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === delim) {
          row.push(field);
          field = '';
        } else if (ch === '\r') {
          if (clean[i + 1] === '\n') i++;
          row.push(field);
          rows.push(row);
          row = [];
          field = '';
        } else if (ch === '\n') {
          row.push(field);
          rows.push(row);
          row = [];
          field = '';
        } else {
          field += ch;
        }
      }
    }
    if (field.length > 0 || row.length > 0) {
      row.push(field);
      rows.push(row);
    }
    while (rows.length && rows[rows.length - 1].every(c => c === '')) rows.pop();
    const numCols = rows.reduce((m, r) => Math.max(m, r.length), 0);
    for (const r of rows) {
      while (r.length < numCols) r.push('');
    }
    return { format: delim === '\t' ? 'tsv' : 'csv', sheets: [{ name: 'Sheet1', rows, numRows: rows.length, numCols }] };
  }

  async function parseWorkbook(bytes, fileName = 'workbook.xlsx') {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const isZipMagic = u8.length >= 4 && u8[0] === 0x50 && u8[1] === 0x4B;
    if (isZipMagic || /\.(xlsx|xlsm)$/i.test(fileName)) {
      return await parseXLSX(u8);
    }
    const text = new TextDecoder('utf-8').decode(u8);
    const delim = /\.tsv$/i.test(fileName) ? '\t' : ',';
    return parseDelimitedText(text, delim);
  }

  function cellsEqual(a, b, opts = {}) {
    const sa = String(a == null ? '' : a);
    const sb = String(b == null ? '' : b);
    if (sa === sb) return true;
    const tol = Number(opts.numTol) || 0;
    if (tol > 0) {
      const na = Number(sa.trim().replace(/,/g, ''));
      const nb = Number(sb.trim().replace(/,/g, ''));
      if (sa.trim() !== '' && sb.trim() !== '' && Number.isFinite(na) && Number.isFinite(nb)) {
        if (Math.abs(na - nb) <= tol) return true;
      }
    }
    if (opts.ignoreCaseWs) {
      const ca = sa.trim().replace(/\s+/g, ' ').toLowerCase();
      const cb = sb.trim().replace(/\s+/g, ' ').toLowerCase();
      return ca === cb;
    }
    return false;
  }

  function compareSheets(sheetA, sheetB, opts = {}) {
    const rowsA = (sheetA && sheetA.rows) || [];
    const rowsB = (sheetB && sheetB.rows) || [];
    const stylesA = (sheetA && sheetA.styles) || [];
    const stylesB = (sheetB && sheetB.styles) || [];
    const numCols = Math.max(
      (sheetA && sheetA.numCols) || 0,
      (sheetB && sheetB.numCols) || 0,
      rowsA.reduce((m, r) => Math.max(m, r.length), 0),
      rowsB.reduce((m, r) => Math.max(m, r.length), 0)
    );
    const keyCol = opts.keyColumn != null ? String(opts.keyColumn) : '__ROW__';
    const useKeyCol = keyCol !== '__ROW__' && Number.isInteger(parseInt(keyCol, 10)) && parseInt(keyCol, 10) >= 0;
    const keyIdx = useKeyCol ? parseInt(keyCol, 10) : -1;

    const diffRows = [];
    let addedRows = 0, removedRows = 0, modifiedRows = 0, unchangedRows = 0, changedCells = 0;

    const compareRowPair = (rIdxA, rowA, rIdxB, rowB, keyLabel) => {
      const sRowA = (rIdxA != null && stylesA[rIdxA]) || null;
      const sRowB = (rIdxB != null && stylesB[rIdxB]) || null;
      const cells = [];
      let rowChanged = false;
      for (let c = 0; c < numCols; c++) {
        const va = rowA ? (rowA[c] ?? '') : '';
        const vb = rowB ? (rowB[c] ?? '') : '';
        const eq = cellsEqual(va, vb, opts);
        if (!eq) { rowChanged = true; changedCells++; }
        cells.push({ col: c, a: va, b: vb, changed: !eq, styleA: sRowA ? (sRowA[c] || null) : null, styleB: sRowB ? (sRowB[c] || null) : null });
      }
      if (rowChanged) modifiedRows++;
      else unchangedRows++;
      diffRows.push({
        status: rowChanged ? 'modified' : 'same',
        rowA: rIdxA != null ? rIdxA + 1 : null,
        rowB: rIdxB != null ? rIdxB + 1 : null,
        key: keyLabel || '',
        cells
      });
    };

    if (!useKeyCol) {
      const maxR = Math.max(rowsA.length, rowsB.length);
      for (let r = 0; r < maxR; r++) {
        const ra = r < rowsA.length ? rowsA[r] : null;
        const rb = r < rowsB.length ? rowsB[r] : null;
        if (ra && !rb) {
          removedRows++;
          const sRowA = stylesA[r] || null;
          const cells = Array.from({ length: numCols }, (_, c) => ({ col: c, a: ra[c] ?? '', b: '', changed: (ra[c] ?? '') !== '', styleA: sRowA ? (sRowA[c] || null) : null, styleB: null }));
          changedCells += cells.filter(x => x.changed).length;
          diffRows.push({ status: 'removed', rowA: r + 1, rowB: null, key: '', cells });
        } else if (!ra && rb) {
          addedRows++;
          const sRowB = stylesB[r] || null;
          const cells = Array.from({ length: numCols }, (_, c) => ({ col: c, a: '', b: rb[c] ?? '', changed: (rb[c] ?? '') !== '', styleA: null, styleB: sRowB ? (sRowB[c] || null) : null }));
          changedCells += cells.filter(x => x.changed).length;
          diffRows.push({ status: 'added', rowA: null, rowB: r + 1, key: '', cells });
        } else {
          compareRowPair(r, ra, r, rb, '');
        }
      }
    } else {
      if (rowsA.length > 0 || rowsB.length > 0) {
        compareRowPair(rowsA.length ? 0 : null, rowsA[0] || null, rowsB.length ? 0 : null, rowsB[0] || null, 'HEADER');
      }
      const normKey = (row, fallbackIdx) => {
        const raw = row && row[keyIdx] != null ? String(row[keyIdx]).trim() : '';
        return raw ? (opts.ignoreCaseWs ? raw.toLowerCase() : raw) : `__EMPTY_${fallbackIdx}`;
      };
      const mapB = new Map();
      for (let rb = 1; rb < rowsB.length; rb++) {
        const k = normKey(rowsB[rb], rb);
        let bkt = mapB.get(k);
        if (!bkt) { bkt = { list: [], cur: 0 }; mapB.set(k, bkt); }
        bkt.list.push({ idx: rb, row: rowsB[rb] });
      }
      const usedB = new Set();
      for (let ra = 1; ra < rowsA.length; ra++) {
        const k = normKey(rowsA[ra], ra);
        const bucket = mapB.get(k);
        const match = (bucket && bucket.cur < bucket.list.length) ? bucket.list[bucket.cur++] : null;
        if (match) {
          usedB.add(match.idx);
          compareRowPair(ra, rowsA[ra], match.idx, match.row, k);
        } else {
          removedRows++;
          const sRowA = stylesA[ra] || null;
          const cells = Array.from({ length: numCols }, (_, c) => ({ col: c, a: rowsA[ra][c] ?? '', b: '', changed: (rowsA[ra][c] ?? '') !== '', styleA: sRowA ? (sRowA[c] || null) : null, styleB: null }));
          changedCells += cells.filter(x => x.changed).length;
          diffRows.push({ status: 'removed', rowA: ra + 1, rowB: null, key: k, cells });
        }
      }
      for (let rb = 1; rb < rowsB.length; rb++) {
        if (usedB.has(rb)) continue;
        const k = normKey(rowsB[rb], rb);
        addedRows++;
        const sRowB = stylesB[rb] || null;
        const cells = Array.from({ length: numCols }, (_, c) => ({ col: c, a: '', b: rowsB[rb][c] ?? '', changed: (rowsB[rb][c] ?? '') !== '', styleA: null, styleB: sRowB ? (sRowB[c] || null) : null }));
        changedCells += cells.filter(x => x.changed).length;
        diffRows.push({ status: 'added', rowA: null, rowB: rb + 1, key: k, cells });
      }
    }

    return {
      numCols,
      rows: diffRows,
      stats: {
        totalRows: diffRows.length,
        addedRows,
        removedRows,
        modifiedRows,
        unchangedRows,
        changedCells
      }
    };
  }

  function exportDiffToCSV(diff, sheetName = 'Sheet1') {
    if (!diff || !Array.isArray(diff.rows)) return '';
    const csvCell = v => {
      const s = String(v == null ? '' : v);
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const colHdrs = Array.from({ length: diff.numCols }, (_, c) => indexToColLetters(c));
    const lines = [
      ['Sheet', 'Status', 'Rev A Row', 'Rev B Row', ...colHdrs].map(csvCell).join(',')
    ];
    for (const r of diff.rows) {
      const vals = r.cells.map(c => c.changed && r.status === 'modified' ? `${c.a} -> ${c.b}` : (r.status === 'removed' ? c.a : c.b));
      lines.push([sheetName, r.status.toUpperCase(), r.rowA || '', r.rowB || '', ...vals].map(csvCell).join(','));
    }
    return '\uFEFF' + lines.join('\r\n') + '\r\n';
  }

  // ---- Color-Coded 3-Sheet .xlsx Workbook Exporter (<Sheet>_RevA Red, <Sheet>_RevB Green, CS_<Sheet>_RevA_RevB) ----
  function sanitizeExcelSheetName(raw, suffix = '') {
    const clean = String(raw || 'Sheet1').replace(/[\\/?*\[\]:]/g, '_').trim() || 'Sheet1';
    const maxBase = Math.max(1, 31 - suffix.length);
    return clean.slice(0, maxBase) + suffix;
  }

  function buildWorksheetXml(rowsSpec, tabRgbHex = null) {
    // rowsSpec: array of { cells: [{ v, s }] }
    // Style indices in styles.xml below:
    // 0 = normal, 1 = bold hdr neutral, 2 = Red Rev A hdr, 3 = Green Rev B hdr,
    // 4 = Red fill (Rev A / removed / changed), 5 = Green fill (Rev B / added), 6 = Amber fill (Modified A->B), 7 = Blue CS hdr
    const tabColorXml = tabRgbHex ? `<sheetPr><tabColor rgb="FF${tabRgbHex}"/></sheetPr>` : '';
    const parts = [];
    for (let rIdx = 0; rIdx < rowsSpec.length; rIdx++) {
      const rNum = rIdx + 1;
      const cells = rowsSpec[rIdx].cells;
      parts.push(`<row r="${rNum}">`);
      for (let cIdx = 0; cIdx < cells.length; cIdx++) {
        const cell = cells[cIdx];
        const ref = indexToColLetters(cIdx) + rNum;
        const sAttr = cell.s ? ` s="${cell.s}"` : '';
        const val = cell.v == null ? '' : String(cell.v);
        if (val === '') parts.push(`<c r="${ref}"${sAttr}/>`);
        else parts.push(`<c r="${ref}" t="inlineStr"${sAttr}><is><t xml:space="preserve">${escXml(val)}</t></is></c>`);
      }
      parts.push('</row>');
    }
    const rowXmls = parts.join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      tabColorXml +
      `<sheetData>${rowXmls}</sheetData>` +
      `</worksheet>`;
  }

  function exportDiffToXLSX(sheetA, sheetB, diff, sheetName = 'Sheet1', nameA = 'Rev A', nameB = 'Rev B') {
    const baseName = String(sheetName || 'Sheet1').replace(/^CS_/i, '');
    const tabNameA = sanitizeExcelSheetName(baseName, '_RevA');
    const tabNameB = sanitizeExcelSheetName(baseName, '_RevB');
    const tabNameCS = sanitizeExcelSheetName('CS_' + baseName, '_RevA_RevB');
    const numCols = Math.max(1, (diff && diff.numCols) || 1);
    const colHdrs = Array.from({ length: numCols }, (_, c) => indexToColLetters(c));

    // Sheet 1: <Sheet>_RevA (Red Old Sheet)
    const rowsSpecA = [
      { cells: [{ v: `REV A (OLD / BASE): ${nameA}`, s: 2 }, ...colHdrs.map(() => ({ v: '', s: 2 }))] },
      { cells: [{ v: 'Row #', s: 2 }, ...colHdrs.map(h => ({ v: h, s: 2 }))] }
    ];
    if (diff && Array.isArray(diff.rows)) {
      for (const r of diff.rows) {
        if (r.status === 'added') continue;
        rowsSpecA.push({
          cells: [
            { v: r.rowA || '', s: r.status === 'removed' ? 4 : 0 },
            ...r.cells.map(c => ({ v: c.a, s: (r.status === 'removed' || c.changed) ? 4 : 0 }))
          ]
        });
      }
    }

    // Sheet 2: <Sheet>_RevB (Green New Sheet)
    const rowsSpecB = [
      { cells: [{ v: `REV B (NEW / REVISED): ${nameB}`, s: 3 }, ...colHdrs.map(() => ({ v: '', s: 3 }))] },
      { cells: [{ v: 'Row #', s: 3 }, ...colHdrs.map(h => ({ v: h, s: 3 }))] }
    ];
    if (diff && Array.isArray(diff.rows)) {
      for (const r of diff.rows) {
        if (r.status === 'removed') continue;
        rowsSpecB.push({
          cells: [
            { v: r.rowB || '', s: r.status === 'added' ? 5 : 0 },
            ...r.cells.map(c => ({ v: c.b, s: (r.status === 'added' || c.changed) ? 5 : 0 }))
          ]
        });
      }
    }

    // Sheet 3: CS_<Sheet>_RevA_RevB (Comparison Sheet)
    const st = (diff && diff.stats) || { addedRows: 0, removedRows: 0, modifiedRows: 0, changedCells: 0, unchangedRows: 0 };
    const rowsSpecCS = [
      { cells: [
        { v: `COMPARE SHEET: ${baseName}`, s: 7 },
        { v: `Rev A (Old): ${nameA}`, s: 2 },
        { v: `Rev B (New): ${nameB}`, s: 3 },
        { v: `+${st.addedRows} Added | -${st.removedRows} Removed | ${st.changedCells} Changed Cells`, s: 7 }
      ] },
      { cells: [{ v: 'Status', s: 1 }, { v: 'Rev A Row', s: 2 }, { v: 'Rev B Row', s: 3 }, ...colHdrs.map(h => ({ v: h, s: 1 }))] }
    ];
    if (diff && Array.isArray(diff.rows)) {
      for (const r of diff.rows) {
        const stStyle = r.status === 'removed' ? 4 : (r.status === 'added' ? 5 : (r.status === 'modified' ? 6 : 0));
        rowsSpecCS.push({
          cells: [
            { v: r.status.toUpperCase(), s: stStyle },
            { v: r.rowA || '', s: r.status === 'removed' ? 4 : 0 },
            { v: r.rowB || '', s: r.status === 'added' ? 5 : 0 },
            ...r.cells.map(c => {
              if (r.status === 'modified' && c.changed) return { v: `${c.a === '' ? '∅' : c.a} -> ${c.b === '' ? '∅' : c.b}`, s: 4 };
              if (r.status === 'removed') return { v: c.a, s: 4 };
              if (r.status === 'added') return { v: c.b, s: 5 };
              return { v: c.b, s: 0 };
            })
          ]
        });
      }
    }

    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="8">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFDC2626"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF059669"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEE2E2"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFD1FAE5"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF2563EB"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="8">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="6" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
    <xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="0" xfId="0" applyFill="1"/>
    <xf numFmtId="0" fontId="0" fillId="5" borderId="0" xfId="0" applyFill="1"/>
    <xf numFmtId="0" fontId="0" fillId="7" borderId="0" xfId="0" applyFill="1"/>
    <xf numFmtId="0" fontId="1" fillId="6" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
  </cellXfs>
</styleSheet>`;

    const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;

    const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

    const wbXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="${escXml(tabNameA)}" sheetId="1" r:id="rId1"/>
    <sheet name="${escXml(tabNameB)}" sheetId="2" r:id="rId2"/>
    <sheet name="${escXml(tabNameCS)}" sheetId="3" r:id="rId3"/>
  </sheets>
</workbook>`;

    const wbRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>
  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

    return buildZipArchive([
      ['[Content_Types].xml', contentTypesXml],
      ['_rels/.rels', rootRelsXml],
      ['xl/workbook.xml', wbXml],
      ['xl/_rels/workbook.xml.rels', wbRelsXml],
      ['xl/styles.xml', stylesXml],
      ['xl/worksheets/sheet1.xml', buildWorksheetXml(rowsSpecA, 'EF4444')],
      ['xl/worksheets/sheet2.xml', buildWorksheetXml(rowsSpecB, '10B981')],
      ['xl/worksheets/sheet3.xml', buildWorksheetXml(rowsSpecCS, '3B82F6')]
    ]);
  }

  function getSheetNamesUnion() {
    const names = [];
    const seen = new Set();
    for (const slot of [State.slotA, State.slotB]) {
      if (!slot || !slot.workbook || !Array.isArray(slot.workbook.sheets)) continue;
      for (const sh of slot.workbook.sheets) {
        if (!seen.has(sh.name)) { seen.add(sh.name); names.push(sh.name); }
      }
    }
    return names;
  }

  function getOverlayEl() {
    if (typeof document === 'undefined') return null;
    const vp = document.getElementById('vp');
    if (!vp) return null;
    let el = document.getElementById('excel-compare-stage');
    if (!el) {
      el = document.createElement('div');
      el.id = 'excel-compare-stage';
      el.className = 'excel-compare-stage';
      el.hidden = true;
      // Allow native text selection inside Excel cells without #vp drag-panning hijacking the mouse!
      ['mousedown', 'pointerdown', 'mousemove', 'pointermove'].forEach(evName => {
        el.addEventListener(evName, e => {
          if (State.active && !e.target.closest('button, select, input')) {
            e.stopPropagation();
          }
        });
      });
      el.addEventListener('wheel', e => {
        if (!State.active) return;
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          e.stopPropagation();
          setZoom(State.zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12));
        }
      }, { passive: false });
      vp.appendChild(el);
    }
    return el;
  }

  function setZoom(nextZ) {
    const clamped = Math.max(0.5, Math.min(2.5, Math.round((Number(nextZ) || 1) * 100) / 100));
    if (Math.abs(clamped - State.zoom) < 0.005) return State.zoom;
    State.zoom = clamped;
    applyZoomToDOM();
    return State.zoom;
  }

  function applyZoomToDOM() {
    if (typeof document === 'undefined') return;
    const stage = document.getElementById('excel-compare-stage');
    if (!stage) return;
    const z = State.zoom || 1.0;
    stage.style.setProperty('--xc-zoom', String(z));
    stage.querySelectorAll('.xc-table').forEach(tbl => {
      tbl.style.fontSize = (12 * z).toFixed(2) + 'px';
    });
    const lbl = document.getElementById('xc-zoom-lbl');
    if (lbl) lbl.textContent = Math.round(z * 100) + '%';
    const cmpZoom = document.getElementById('cHudZoomLabel');
    if (cmpZoom && State.active) cmpZoom.textContent = Math.round(z * 100) + '%';
  }

  function hideOverlay() {
    const wasActive = !!State.active;
    State.active = false;
    State.deviations = [];
    State.selectedDevIdx = -1;
    if (typeof document === 'undefined') return;
    const el = document.getElementById('excel-compare-stage');
    if (el) el.hidden = true;
    const stage = document.getElementById('stage');
    if (stage) stage.style.visibility = '';
    if (wasActive && typeof window !== 'undefined' && window.UIRibbon && window.UIRibbon.DefectState && typeof window.UIRibbon.DefectState.loadFromRegions === 'function') {
      window.UIRibbon.DefectState.loadFromRegions([], 1);
    }
  }

  function buildDeviationList(diff, sheetName) {
    const out = [];
    if (!diff || !Array.isArray(diff.rows)) return out;
    diff.rows.forEach((r, rIdx) => {
      if (r.status === 'same') return;
      if (r.status === 'added') {
        const preview = r.cells.map(c => c.b).filter(Boolean).slice(0, 3).join(' | ');
        out.push({
          idx: out.length,
          rowIdx: rIdx,
          sheet: sheetName,
          kind: 'added',
          badge: 'ADDED (Rev B New)',
          loc: `${sheetName} · Rev B Row ${r.rowB}`,
          detail: preview ? `Added in Rev B (New): ${preview}` : `New row added in Rev B (Row ${r.rowB})`
        });
      } else if (r.status === 'removed') {
        const preview = r.cells.map(c => c.a).filter(Boolean).slice(0, 3).join(' | ');
        out.push({
          idx: out.length,
          rowIdx: rIdx,
          sheet: sheetName,
          kind: 'removed',
          badge: 'REMOVED (Rev A Old)',
          loc: `${sheetName} · Rev A Row ${r.rowA}`,
          detail: preview ? `Removed from Rev A (Old): ${preview}` : `Row removed from Rev A (Row ${r.rowA})`
        });
      } else if (r.status === 'modified') {
        const changed = r.cells.filter(c => c.changed);
        changed.forEach(c => {
          const cellRef = `${indexToColLetters(c.col)}${r.rowB || r.rowA || (rIdx + 1)}`;
          out.push({
            idx: out.length,
            rowIdx: rIdx,
            colIdx: c.col,
            sheet: sheetName,
            kind: 'modified',
            badge: 'MODIFIED',
            loc: `${sheetName}!${cellRef}`,
            detail: `Rev A (Old): ${c.a === '' ? '∅' : c.a}  →  Rev B (New): ${c.b === '' ? '∅' : c.b}`
          });
        });
      }
    });
    return out;
  }

  function focusDeviation(devIdx) {
    if (!State.deviations || !State.deviations.length) return;
    const clamped = Math.max(0, Math.min(State.deviations.length - 1, devIdx));
    State.selectedDevIdx = clamped;
    const dev = State.deviations[clamped];
    if (typeof document === 'undefined') return;
    const listEl = document.getElementById('list');
    if (listEl) {
      listEl.querySelectorAll('.xc-diff-item').forEach((n, i) => {
        const isSel = i === clamped;
        n.classList.toggle('sel', isSel);
        if (isSel && typeof n.scrollIntoView === 'function') {
          try { n.scrollIntoView({ block: 'nearest' }); } catch (_) {}
        }
      });
    }
    const stageEl = document.getElementById('excel-compare-stage');
    if (stageEl && dev) {
      stageEl.querySelectorAll('tr.xc-row-focus').forEach(tr => tr.classList.remove('xc-row-focus'));
      stageEl.querySelectorAll('td.xc-cell-focus').forEach(td => td.classList.remove('xc-cell-focus'));
      let targets = stageEl.querySelectorAll(`tr[data-xc-ridx="${dev.rowIdx}"]`);
      if (!targets.length && State.searchQuery) {
        State.searchQuery = '';
        renderCompareUI();
        targets = stageEl.querySelectorAll(`tr[data-xc-ridx="${dev.rowIdx}"]`);
      }
      targets.forEach((tr, ti) => {
        tr.classList.add('xc-row-focus');
        if (dev.colIdx != null) {
          const cellEl = tr.querySelector(`td[data-xc-col="${dev.colIdx}"]`);
          if (cellEl) cellEl.classList.add('xc-cell-focus');
        }
        if (ti === 0 && typeof tr.scrollIntoView === 'function') {
          try { tr.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {}
        }
      });
    }
  }

  function stepDeviation(delta) {
    if (!State.deviations || !State.deviations.length) return false;
    const n = State.deviations.length;
    const next = State.selectedDevIdx < 0
      ? (delta > 0 ? 0 : n - 1)
      : (State.selectedDevIdx + delta + n) % n;
    focusDeviation(next);
    return true;
  }

  function syncSidebarDiffs(diff, sheetName) {
    State.deviations = buildDeviationList(diff, sheetName);
    if (State.selectedDevIdx >= State.deviations.length) State.selectedDevIdx = -1;
    if (typeof document === 'undefined') return;

    const sumEl = document.getElementById('sum');
    if (sumEl) {
      if (!State.slotA || !State.slotB) {
        const loaded = State.slotA ? `Rev A (Old / Base): ${escHtml(State.slotA.name)}` : `Rev B (New / Revised): ${escHtml(State.slotB ? State.slotB.name : '')}`;
        const missing = State.slotA ? 'Rev B (New / Revised)' : 'Rev A (Old / Base)';
        sumEl.innerHTML = `<b>Excel Preview:</b> ${loaded}<br><span style="color:var(--mute)">Open <b>${missing}</b> to record all cell deviations here.</span>`;
      } else {
        const s = diff.stats;
        const devCount = State.deviations.length;
        sumEl.innerHTML = devCount
          ? `<b>${devCount}</b> deviation${devCount === 1 ? '' : 's'} in <b>${escHtml(sheetName)}</b> &middot; <span style="color:#ef4444;font-weight:700">Rev A = Old (Base)</span> vs <span style="color:#10b981;font-weight:700">Rev B = New (Revised)</span><br><span style="color:#ef4444">−${s.removedRows} Rev A Only</span>, <span style="color:#10b981">+${s.addedRows} Rev B Only</span>, <span style="color:#f59e0b">${s.changedCells} Changed Cells</span>.`
          : `<b style="color:var(--g)">No deviations</b> in <b>${escHtml(sheetName)}</b> (Rev A and Rev B match).`;
      }
    }

    const listEl = document.getElementById('list');
    if (listEl) {
      listEl.innerHTML = '';
      const frag = document.createDocumentFragment();
      const maxCards = 600;
      const items = State.deviations.slice(0, maxCards);
      items.forEach((dev, i) => {
        const card = document.createElement('div');
        card.className = 'it xc-diff-item' + (i === State.selectedDevIdx ? ' sel' : '');
        const tagCol = dev.kind === 'added' ? '#10b981' : (dev.kind === 'removed' ? '#ef4444' : '#f59e0b');
        card.innerHTML = `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:2px">
            <span style="font-size:10.5px;font-weight:700;color:${tagCol}">#${i + 1} ${escHtml(dev.badge)}</span>
            <span style="font-family:Consolas,monospace;font-size:10.5px;color:var(--mute)">${escHtml(dev.loc)}</span>
          </div>
          <div style="font-size:11.5px;line-height:1.35;word-break:break-word">${escHtml(dev.detail)}</div>
        `;
        card.onclick = () => focusDeviation(i);
        frag.appendChild(card);
      });
      if (State.deviations.length > maxCards) {
        const more = document.createElement('div');
        more.style.cssText = 'padding:8px;font-size:11px;color:var(--mute);text-align:center';
        more.textContent = `Showing first ${maxCards} of ${State.deviations.length} deviations. Use Export Excel (.xlsx) or CSV for the full list.`;
        frag.appendChild(more);
      }
      listEl.appendChild(frag);
    }

    // Feed deviations directly into the visible DIFFERENCES & DRC checklist pane (#defect-checklist-pane)
    if (typeof window !== 'undefined' && window.UIRibbon && window.UIRibbon.DefectState && typeof window.UIRibbon.DefectState.loadFromRegions === 'function') {
      const ds = window.UIRibbon.DefectState;
      const regions = State.deviations.map((dev, i) => ({
        x: (dev.colIdx || 0) * 80,
        y: (dev.rowIdx || 0) * 24,
        w: 80,
        h: 24,
        kind: dev.kind === 'removed' ? 'r' : (dev.kind === 'added' ? 'a' : 'c'),
        pixelCount: dev.kind === 'modified' ? 300 : 600,
        dxfLayer: dev.loc,
        dxfSummary: dev.detail,
        note: `${dev.badge}: ${dev.detail}`,
        excelRowIdx: dev.rowIdx,
        excelDevIdx: i
      }));
      ds.loadFromRegions(regions, 1);
    }
  }

  function renderCompareUI() {
    if (typeof document === 'undefined') return;
    const el = getOverlayEl();
    if (!el) return;
    const prevActive = document.activeElement;
    const wasSearchFocused = !!(prevActive && prevActive.id === 'xc-search');
    const searchSelStart = wasSearchFocused ? prevActive.selectionStart : null;
    const searchSelEnd = wasSearchFocused ? prevActive.selectionEnd : null;

    State.active = true;
    el.hidden = false;
    const emptyEl = document.getElementById('empty');
    if (emptyEl) emptyEl.hidden = true;
    const stage = document.getElementById('stage');
    if (stage) stage.style.visibility = 'hidden';

    const sheetNames = getSheetNamesUnion();
    if (!State.selectedSheet || !sheetNames.includes(State.selectedSheet)) {
      State.selectedSheet = sheetNames[0] || 'Sheet1';
    }
    const shA = State.slotA && State.slotA.workbook.sheets.find(s => s.name === State.selectedSheet) || null;
    const shB = State.slotB && State.slotB.workbook.sheets.find(s => s.name === State.selectedSheet) || null;

    const hdrRow = (shA && shA.rows && shA.rows[0]) || (shB && shB.rows && shB.rows[0]) || [];
    const diff = compareSheets(shA, shB, {
      keyColumn: State.keyColumn,
      numTol: State.numTol,
      ignoreCaseWs: State.ignoreCaseWs
    });
    State.lastDiff = diff;
    syncSidebarDiffs(diff, State.selectedSheet);

    const q = State.searchQuery.trim().toLowerCase();
    const indexedRows = diff.rows.map((r, rIdx) => ({ r, rIdx }));
    const visibleRows = indexedRows.filter(({ r }) => {
      if (State.changesOnly && r.status === 'same') return false;
      if (q) {
        return r.cells.some(c => String(c.a).toLowerCase().includes(q) || String(c.b).toLowerCase().includes(q));
      }
      return true;
    });

    const maxRenderRows = 1500;
    const displayRows = visibleRows.slice(0, maxRenderRows);
    const colIndices = Array.from({ length: diff.numCols }, (_, i) => i);
    const nameA = State.slotA ? State.slotA.name : 'Not loaded (Click Open A)';
    const nameB = State.slotB ? State.slotB.name : 'Not loaded (Click Open B)';

    const buildCellInlineStyle = (stObj) => {
      if (!stObj) return '';
      const parts = [];
      if (stObj.bg) {
        parts.push(`background-color:${stObj.bg}`);
        const autoFg = stObj.fg || contrastTextForBg(stObj.bg);
        if (autoFg) parts.push(`color:${autoFg}`);
      } else if (stObj.fg) {
        parts.push(`color:${stObj.fg}`);
      }
      if (stObj.bold) parts.push('font-weight:700');
      return parts.length ? ` style="${parts.join(';')}"` : '';
    };

    let bodyContentHtml = '';
    if (!displayRows.length) {
      bodyContentHtml = '<div class="xc-empty">No matching rows found for the active filter.</div>';
    } else if (State.viewMode === 'side') {
      const paneATable = `
        <table class="xc-table">
          <thead>
            <tr>
              <th class="xc-col-st">St</th>
              <th class="xc-col-rn">A#</th>
              ${colIndices.map(c => `<th>${indexToColLetters(c)}${hdrRow[c] ? ` <small>${escHtml(String(hdrRow[c]).slice(0, 14))}</small>` : ''}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${displayRows.map(({ r, rIdx }) => `
              <tr class="xc-row-${r.status}" data-xc-ridx="${rIdx}">
                <td class="xc-st-cell"><span class="xc-badge xc-b-${r.status}">${r.status === 'same' ? '=' : r.status === 'added' ? '+' : r.status === 'removed' ? '−' : '~'}</span></td>
                <td class="xc-rn">${r.rowA || '—'}</td>
                ${r.cells.map(c => {
                  const origSt = buildCellInlineStyle(c.styleA);
                  const cls = r.status === 'removed' ? 'xc-split-cell-rem' : (c.changed ? 'xc-split-cell-mod-a' : '');
                  const tip = c.changed ? `Rev A (Old): ${escHtml(c.a || '∅')} → Rev B (New): ${escHtml(c.b || '∅')}` : '';
                  return `<td class="${cls}" data-xc-col="${c.col}"${origSt} title="${tip}">${escHtml(r.status === 'added' ? '' : c.a)}</td>`;
                }).join('')}
              </tr>
            `).join('')}
          </tbody>
        </table>`;
      const paneBTable = `
        <table class="xc-table">
          <thead>
            <tr>
              <th class="xc-col-st">St</th>
              <th class="xc-col-rn">B#</th>
              ${colIndices.map(c => `<th>${indexToColLetters(c)}${hdrRow[c] ? ` <small>${escHtml(String(hdrRow[c]).slice(0, 14))}</small>` : ''}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${displayRows.map(({ r, rIdx }) => `
              <tr class="xc-row-${r.status}" data-xc-ridx="${rIdx}">
                <td class="xc-st-cell"><span class="xc-badge xc-b-${r.status}">${r.status === 'same' ? '=' : r.status === 'added' ? '+' : r.status === 'removed' ? '−' : '~'}</span></td>
                <td class="xc-rn">${r.rowB || '—'}</td>
                ${r.cells.map(c => {
                  const origSt = buildCellInlineStyle(c.styleB || c.styleA);
                  if (r.status === 'modified' && c.changed) {
                    return `<td class="xc-split-cell-mod-b" data-xc-col="${c.col}"${origSt} title="Changed from: ${escHtml(c.a || '∅')} → ${escHtml(c.b || '∅')}"><span class="xc-old">${escHtml(c.a || '∅')}</span><span class="xc-arr">→</span><span class="xc-new">${escHtml(c.b || '∅')}</span></td>`;
                  }
                  const cls = r.status === 'added' ? 'xc-split-cell-add' : '';
                  return `<td class="${cls}" data-xc-col="${c.col}"${origSt}>${escHtml(r.status === 'removed' ? '' : c.b)}</td>`;
                }).join('')}
              </tr>
            `).join('')}
          </tbody>
        </table>`;
      bodyContentHtml = `
        <div class="xc-split-wrap">
          <div class="xc-split-pane">
            <div class="xc-split-hdr xc-split-hdr-a">REV A (OLD / BASE · RED): ${escHtml(nameA)}</div>
            <div class="xc-split-scroll" id="xc-split-a">${paneATable}</div>
          </div>
          <div class="xc-split-pane">
            <div class="xc-split-hdr xc-split-hdr-b">REV B (NEW / REVISED · GREEN): ${escHtml(nameB)}</div>
            <div class="xc-split-scroll" id="xc-split-b">${paneBTable}</div>
          </div>
        </div>`;
    } else {
      bodyContentHtml = `
        <table class="xc-table">
          <thead>
            <tr>
              <th class="xc-col-st">Status</th>
              <th class="xc-col-rn">Rev A (Old)</th>
              <th class="xc-col-rn">Rev B (New)</th>
              ${colIndices.map(c => `<th>${indexToColLetters(c)}${hdrRow[c] ? ` <small>${escHtml(String(hdrRow[c]).slice(0, 16))}</small>` : ''}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${displayRows.map(({ r, rIdx }) => `
              <tr class="xc-row-${r.status}" data-xc-ridx="${rIdx}">
                <td class="xc-st-cell"><span class="xc-badge xc-b-${r.status}">${r.status === 'same' ? 'SAME' : r.status === 'added' ? 'ADDED (B)' : r.status === 'removed' ? 'REMOVED (A)' : 'MOD'}</span></td>
                <td class="xc-rn">${r.rowA || '—'}</td>
                <td class="xc-rn">${r.rowB || '—'}</td>
                ${r.cells.map(c => {
                  const origSt = buildCellInlineStyle(r.status === 'removed' ? c.styleA : (c.styleB || c.styleA));
                  if (r.status === 'modified' && c.changed) {
                    return `<td class="xc-cell-mod" data-xc-col="${c.col}"${origSt} title="Rev A (Old): ${escHtml(c.a || '∅')} → Rev B (New): ${escHtml(c.b || '∅')}"><span class="xc-old">${escHtml(c.a || '∅')}</span><span class="xc-arr">→</span><span class="xc-new">${escHtml(c.b || '∅')}</span></td>`;
                  }
                  const val = r.status === 'removed' ? c.a : c.b;
                  return `<td data-xc-col="${c.col}"${origSt}>${escHtml(val)}</td>`;
                }).join('')}
              </tr>
            `).join('')}
          </tbody>
        </table>`;
    }

    el.innerHTML = `
      <div class="xc-toolbar">
        <div class="xc-files-bar">
          <span class="xc-slot-pill xc-slot-a" title="${escHtml(nameA)}"><b>Rev A (Old / Base · Red):</b> ${escHtml(nameA)}</span>
          <button type="button" class="rp-btn-sm" id="xc-swap-btn" title="Swap Rev A (Old) and Rev B (New)">⇄ Swap A/B</button>
          <span class="xc-slot-pill xc-slot-b" title="${escHtml(nameB)}"><b>Rev B (New / Revised · Green):</b> ${escHtml(nameB)}</span>
        </div>
        <div class="xc-controls-bar">
          <label class="xc-ctrl">Sheet
            <select id="xc-sheet-sel">${sheetNames.map(n => `<option value="${escHtml(n)}" ${n === State.selectedSheet ? 'selected' : ''}>${escHtml(n)}</option>`).join('')}</select>
          </label>
          <label class="xc-ctrl" title="Match rows by exact position or by a Key Column (e.g. Part Number / RefDes)">Match
            <select id="xc-key-sel">
              <option value="__ROW__" ${State.keyColumn === '__ROW__' ? 'selected' : ''}>Row Position</option>
              ${colIndices.map(c => `<option value="${c}" ${State.keyColumn === String(c) ? 'selected' : ''}>Key: ${indexToColLetters(c)}${hdrRow[c] ? ` (${escHtml(String(hdrRow[c]).slice(0, 18))})` : ''}</option>`).join('')}
            </select>
          </label>
          <label class="xc-ctrl">View
            <select id="xc-view-sel">
              <option value="unified" ${State.viewMode === 'unified' ? 'selected' : ''}>Unified Diff</option>
              <option value="side" ${State.viewMode === 'side' ? 'selected' : ''}>Split View (A | B)</option>
            </select>
          </label>
          <label class="xc-ctrl">Tol
            <select id="xc-tol-sel">
              <option value="0" ${State.numTol === 0 ? 'selected' : ''}>Exact</option>
              <option value="0.001" ${State.numTol === 0.001 ? 'selected' : ''}>±0.001</option>
              <option value="0.01" ${State.numTol === 0.01 ? 'selected' : ''}>±0.01</option>
              <option value="0.1" ${State.numTol === 0.1 ? 'selected' : ''}>±0.1</option>
            </select>
          </label>
          <div class="xc-zoom-grp" title="Zoom Excel Table (Ctrl + Mouse Wheel)">
            <button type="button" class="rp-btn-sm" id="xc-zoom-out">−</button>
            <span id="xc-zoom-lbl">${Math.round((State.zoom || 1) * 100)}%</span>
            <button type="button" class="rp-btn-sm" id="xc-zoom-in">+</button>
          </div>
          <label class="xc-chk"><input type="checkbox" id="xc-changes-only" ${State.changesOnly ? 'checked' : ''} /> Changes Only</label>
          <label class="xc-chk"><input type="checkbox" id="xc-ignore-ws" ${State.ignoreCaseWs ? 'checked' : ''} /> Ignore Case/WS</label>
          <input type="search" id="xc-search" class="xc-search" placeholder="Filter cells…" value="${escHtml(State.searchQuery)}" />
          <button type="button" class="rp-btn-sm xc-btn-xlsx" id="xc-export-xlsx" title="Export 3-Sheet Color-Coded Excel Workbook (_RevA Red, _RevB Green, CS_RevA_RevB)">Export Excel (.xlsx)</button>
          <button type="button" class="rp-btn-sm" id="xc-export-csv" title="Export Diff Table as CSV">Export CSV</button>
        </div>
        <div class="xc-stats-bar">
          <span class="xc-stat xc-stat-add">+${diff.stats.addedRows} Added</span>
          <span class="xc-stat xc-stat-rem">−${diff.stats.removedRows} Removed</span>
          <span class="xc-stat xc-stat-mod">~${diff.stats.modifiedRows} Modified Rows (${diff.stats.changedCells} Cells)</span>
          <span class="xc-stat xc-stat-same">${diff.stats.unchangedRows} Unchanged</span>
          ${visibleRows.length > maxRenderRows ? `<span class="xc-stat">Showing first ${maxRenderRows} of ${visibleRows.length} rows</span>` : ''}
        </div>
      </div>
      <div class="xc-table-wrap ${State.viewMode === 'side' ? 'xc-table-wrap-split' : ''}">
        ${(!State.slotA || !State.slotB) ? `<div class="xc-hint">Loaded ${State.slotA ? 'Rev A' : 'Rev B'} (${escHtml(State.slotA ? nameA : nameB)}). Open the ${State.slotA ? 'Rev B' : 'Rev A'} Excel/CSV file using <b>Open ${State.slotA ? 'B' : 'A'}</b> to see cell-by-cell differences.</div>` : ''}
        ${bodyContentHtml}
      </div>
    `;

    applyZoomToDOM();
    if (wasSearchFocused) {
      const sInp = document.getElementById('xc-search');
      if (sInp) {
        sInp.focus();
        if (searchSelStart != null && typeof sInp.setSelectionRange === 'function') {
          try { sInp.setSelectionRange(searchSelStart, searchSelEnd); } catch (_) {}
        }
      }
    }

    // Synchronize Split View scrolling (Pane A <-> Pane B)
    if (State.viewMode === 'side') {
      const pA = document.getElementById('xc-split-a');
      const pB = document.getElementById('xc-split-b');
      if (pA && pB) {
        let syncing = false;
        const syncScroll = (src, dst) => {
          if (syncing) return;
          syncing = true;
          dst.scrollTop = src.scrollTop;
          dst.scrollLeft = src.scrollLeft;
          syncing = false;
        };
        pA.onscroll = () => syncScroll(pA, pB);
        pB.onscroll = () => syncScroll(pB, pA);
      }
    }

    const bind = (id, ev, fn) => { const n = document.getElementById(id); if (n) n[ev] = fn; };
    bind('xc-sheet-sel', 'onchange', e => { State.selectedSheet = e.target.value; renderCompareUI(); });
    bind('xc-key-sel', 'onchange', e => { State.keyColumn = e.target.value; renderCompareUI(); });
    bind('xc-view-sel', 'onchange', e => { State.viewMode = e.target.value; renderCompareUI(); });
    bind('xc-tol-sel', 'onchange', e => { State.numTol = parseFloat(e.target.value) || 0; renderCompareUI(); });
    bind('xc-zoom-out', 'onclick', () => setZoom(State.zoom / 1.15));
    bind('xc-zoom-in', 'onclick', () => setZoom(State.zoom * 1.15));
    bind('xc-zoom-lbl', 'onclick', () => setZoom(1.0));
    bind('xc-changes-only', 'onchange', e => { State.changesOnly = !!e.target.checked; renderCompareUI(); });
    bind('xc-ignore-ws', 'onchange', e => { State.ignoreCaseWs = !!e.target.checked; renderCompareUI(); });
    bind('xc-search', 'oninput', e => { State.searchQuery = e.target.value; renderCompareUI(); });
    bind('xc-swap-btn', 'onclick', () => swapSlots());
    bind('xc-export-xlsx', 'onclick', async () => {
      const xlsxBytes = exportDiffToXLSX(shA, shB, State.lastDiff, State.selectedSheet, nameA, nameB);
      const outName = `CS_${State.selectedSheet}_RevA_RevB.xlsx`;
      if (window.native && window.native.saveFile) {
        const saved = await window.native.saveFile({
          name: outName,
          bytes: xlsxBytes,
          filters: [{ name: 'Excel Workbook (.xlsx)', extensions: ['xlsx'] }]
        });
        if (saved && window.rpToast) window.rpToast(`Exported 3-sheet color-coded Excel Compare workbook (${State.selectedSheet}).`);
      } else {
        const blob = new Blob([xlsxBytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = outName; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }
    });
    bind('xc-export-csv', 'onclick', async () => {
      const csv = exportDiffToCSV(State.lastDiff, State.selectedSheet);
      if (!csv) return;
      const bytes = new TextEncoder().encode(csv);
      const outName = `CS_${State.selectedSheet}_RevA_RevB.csv`;
      if (window.native && window.native.saveFile) {
        const saved = await window.native.saveFile({
          name: outName,
          bytes,
          filters: [{ name: 'CSV Diff Report (.csv)', extensions: ['csv'] }]
        });
        if (saved && window.rpToast) window.rpToast(`Exported Excel Diff Report (${State.selectedSheet}).`);
      } else {
        const blob = new Blob([bytes], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = outName; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }
    });
  }

  async function loadSlot(slotKey, bytes, name, filePath = '') {
    const k = slotKey === 'B' ? 'B' : 'A';
    const workbook = await parseWorkbook(bytes, name);
    const entry = { name: String(name || `Rev_${k}.xlsx`), path: filePath || '', workbook };
    if (k === 'A') State.slotA = entry;
    else State.slotB = entry;

    if (typeof document !== 'undefined') {
      if (window.CMP && window.CMP.names) window.CMP.names[k] = entry.name;
      const lbl = document.getElementById(k === 'A' ? 'lblA' : 'lblB');
      if (lbl) lbl.textContent = `${k}: ${entry.name}`;
      if (typeof window.setView === 'function' && document.body && document.body.dataset.view !== 'compare') {
        window.setView('compare');
      }
      renderCompareUI();
      if (window.rpToast) {
        const s = State.lastDiff ? State.lastDiff.stats : null;
        if (State.slotA && State.slotB && s) {
          window.rpToast(`Excel Compare ready: +${s.addedRows} added, −${s.removedRows} removed, ${s.changedCells} changed cells.`);
        } else {
          window.rpToast(`Loaded Excel ${k}: ${entry.name}`);
        }
      }
    }
    return entry;
  }

  function swapSlots() {
    [State.slotA, State.slotB] = [State.slotB, State.slotA];
    if (typeof document !== 'undefined') {
      if (window.CMP && window.CMP.names) {
        window.CMP.names.A = State.slotA ? State.slotA.name : '';
        window.CMP.names.B = State.slotB ? State.slotB.name : '';
      }
      const lblA = document.getElementById('lblA');
      const lblB = document.getElementById('lblB');
      if (lblA) lblA.textContent = State.slotA ? `A: ${State.slotA.name}` : 'A: —';
      if (lblB) lblB.textContent = State.slotB ? `B: ${State.slotB.name}` : 'B: —';
      if (State.active) renderCompareUI();
    }
  }

  return {
    State,
    EXCEL_EXT_RE,
    isExcelExt: name => EXCEL_EXT_RE.test(String(name || '')),
    isActive: () => !!State.active,
    parseWorkbook,
    parseXLSX,
    parseDelimitedText,
    formatExcelSerial,
    compareSheets,
    exportDiffToCSV,
    exportDiffToXLSX,
    buildDeviationList,
    focusDeviation,
    stepDeviation,
    setZoom,
    loadSlot,
    swapSlots,
    hideOverlay,
    renderCompareUI
  };
});

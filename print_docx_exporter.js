/* Dam San native DOCX exporter 077
 * Converts the existing print HTML into a real OOXML .docx package.
 * The print HTML/layout remains authoritative; this module only replaces packaging.
 */
(function (global) {
  'use strict';

  const VERSION = '20261227-adaptive-table-levels';
  const DOCX_VERSION = '9.10.0';
  const MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const A4_WIDTH_TWIP = 11906;
  const A4_HEIGHT_TWIP = 16838;
  const DEFAULT_FOOTER_TWIP = 567;
  const DOCX_SOURCES = [
    'https://cdn.jsdelivr.net/npm/docx@' + DOCX_VERSION + '/dist/index.iife.js',
    'https://unpkg.com/docx@' + DOCX_VERSION + '/dist/index.iife.js'
  ];

  let loaderPromise = null;

  function ensureDocxReady() {
    if (global.docx && global.docx.Document && global.docx.Packer) {
      return Promise.resolve(global.docx);
    }
    if (loaderPromise) return loaderPromise;

    loaderPromise = new Promise(function (resolve, reject) {
      let index = 0;

      function tryNext(lastError) {
        if (global.docx && global.docx.Document && global.docx.Packer) {
          resolve(global.docx);
          return;
        }
        if (index >= DOCX_SOURCES.length) {
          reject(lastError || new Error('Không tải được thư viện tạo DOCX chuẩn.'));
          return;
        }

        const src = DOCX_SOURCES[index++];
        const existing = document.querySelector('script[data-damsan-docx-src="' + src + '"]');
        if (existing) {
          if (existing.dataset.loaded === '1' && global.docx) {
            resolve(global.docx);
            return;
          }
          existing.addEventListener('load', function () {
            existing.dataset.loaded = '1';
            if (global.docx) resolve(global.docx);
            else tryNext(new Error('Thư viện DOCX đã tải nhưng không tạo được global docx.'));
          }, { once: true });
          existing.addEventListener('error', function () {
            tryNext(new Error('Lỗi tải ' + src));
          }, { once: true });
          return;
        }

        const script = document.createElement('script');
        script.src = src;
        script.async = true;
        script.dataset.damsanDocxSrc = src;
        script.onload = function () {
          script.dataset.loaded = '1';
          if (global.docx && global.docx.Document && global.docx.Packer) {
            resolve(global.docx);
          } else {
            tryNext(new Error('Thư viện DOCX không khởi tạo đúng sau khi tải ' + src));
          }
        };
        script.onerror = function () {
          tryNext(new Error('Lỗi tải ' + src));
        };
        document.head.appendChild(script);
      }

      tryNext();
    }).catch(function (error) {
      loaderPromise = null;
      throw error;
    });

    return loaderPromise;
  }

  function cmToTwip(value) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.round(n * 566.9291338583) : 0;
  }

  function ptToTwip(value) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.round(n * 20) : 0;
  }

  function ptToHalfPoint(value) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.max(1, Math.round(n * 2)) : 24;
  }

  function parsePt(value, fallback) {
    const match = String(value || '').match(/(-?\d+(?:\.\d+)?)\s*pt/i);
    return match ? Number(match[1]) : fallback;
  }

  function parsePercent(value, fallback) {
    const match = String(value || '').match(/(-?\d+(?:\.\d+)?)\s*%/);
    return match ? Number(match[1]) : fallback;
  }

  function normalizeFontName(value, fallback) {
    const raw = String(value || '').trim();
    if (!raw) return fallback;
    return raw.split(',')[0].trim().replace(/^['"]|['"]$/g, '') || fallback;
  }

  function colorToHex(value, fallback) {
    const v = String(value || '').trim().toLowerCase();
    if (!v) return fallback || '000000';
    if (/^#[0-9a-f]{6}$/.test(v)) return v.slice(1).toUpperCase();
    if (/^#[0-9a-f]{3}$/.test(v)) {
      return (v[1] + v[1] + v[2] + v[2] + v[3] + v[3]).toUpperCase();
    }
    if (v === 'red') return 'FF0000';
    if (v === 'black') return '000000';
    if (v === 'white') return 'FFFFFF';
    if (v === 'gray' || v === 'grey') return '808080';
    const rgb = v.match(/rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/);
    if (rgb) {
      return [rgb[1], rgb[2], rgb[3]].map(function (n) {
        return Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0');
      }).join('').toUpperCase();
    }
    return fallback || '000000';
  }

  function defaultTextStyle(options) {
    const body = (options && options.bodyStyle) || {};
    return {
      font: body.font || 'Times New Roman',
      sizePt: Number(body.size) || 12,
      bold: !!body.bold,
      italics: !!body.italic,
      underline: !!body.underline,
      color: '000000',
      alignment: body.align || 'justify',
      line: Number(body.line) || 1.15,
      beforePt: Number(body.before) || 0,
      afterPt: Number(body.after) || 3,
      leftPt: 0,
      superScript: false,
      subScript: false
    };
  }

  function copyStyle(style) {
    return Object.assign({}, style || {});
  }

  function styleFromElement(el, inherited) {
    const next = copyStyle(inherited);
    if (!el || !el.style) return next;

    if (el.style.fontFamily) next.font = normalizeFontName(el.style.fontFamily, next.font);
    if (el.style.fontSize) next.sizePt = parsePt(el.style.fontSize, next.sizePt);
    if (el.style.fontWeight) {
      const fw = String(el.style.fontWeight).toLowerCase();
      next.bold = fw === 'bold' || Number(fw) >= 600;
    }
    if (el.style.fontStyle) next.italics = String(el.style.fontStyle).toLowerCase() === 'italic';
    if (el.style.textDecoration) next.underline = String(el.style.textDecoration).toLowerCase().indexOf('underline') >= 0;
    if (el.style.color) next.color = colorToHex(el.style.color, next.color);
    if (el.style.textAlign) next.alignment = el.style.textAlign;
    else if (el.getAttribute && /^(center|right|left|justify)$/i.test(el.getAttribute('align') || '')) next.alignment = el.getAttribute('align');
    if (el.style.lineHeight) {
      const pct = parsePercent(el.style.lineHeight, null);
      if (pct != null) next.line = pct / 100;
    }
    if (el.style.marginTop) next.beforePt = parsePt(el.style.marginTop, next.beforePt);
    if (el.style.marginBottom) next.afterPt = parsePt(el.style.marginBottom, next.afterPt);
    if (el.style.marginLeft) next.leftPt = parsePt(el.style.marginLeft, next.leftPt || 0);

    const tag = String(el.tagName || '').toLowerCase();
    if (tag === 'b' || tag === 'strong') next.bold = true;
    if (tag === 'i' || tag === 'em') next.italics = true;
    if (tag === 'u') next.underline = true;
    if (tag === 'sup') next.superScript = true;
    if (tag === 'sub') next.subScript = true;
    return next;
  }

  function alignmentValue(api, value) {
    const v = String(value || '').toLowerCase();
    if (v === 'center') return api.AlignmentType.CENTER;
    if (v === 'right') return api.AlignmentType.RIGHT;
    if (v === 'left') return api.AlignmentType.LEFT;
    if (v === 'justify') return api.AlignmentType.JUSTIFIED;
    return api.AlignmentType.JUSTIFIED;
  }

  function borderNone(api) {
    return {
      top: { style: api.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      bottom: { style: api.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      left: { style: api.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      right: { style: api.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      insideHorizontal: { style: api.BorderStyle.NONE, size: 0, color: 'FFFFFF' },
      insideVertical: { style: api.BorderStyle.NONE, size: 0, color: 'FFFFFF' }
    };
  }

  function borderSingle(api) {
    return {
      top: { style: api.BorderStyle.SINGLE, size: 4, color: '000000' },
      bottom: { style: api.BorderStyle.SINGLE, size: 4, color: '000000' },
      left: { style: api.BorderStyle.SINGLE, size: 4, color: '000000' },
      right: { style: api.BorderStyle.SINGLE, size: 4, color: '000000' },
      insideHorizontal: { style: api.BorderStyle.SINGLE, size: 4, color: '000000' },
      insideVertical: { style: api.BorderStyle.SINGLE, size: 4, color: '000000' }
    };
  }

  function paragraphOptions(api, style) {
    const s = style || {};
    return {
      alignment: alignmentValue(api, s.alignment),
      spacing: {
        before: ptToTwip(s.beforePt || 0),
        after: ptToTwip(s.afterPt || 0),
        line: Math.max(1, Math.round(240 * (Number(s.line) || 1.15)))
      },
      indent: (s.leftPt || 0) ? { left: ptToTwip(s.leftPt) } : undefined
    };
  }

  function textRun(api, text, style) {
    const s = style || {};
    const options = {
      text: String(text == null ? '' : text),
      font: s.font || 'Times New Roman',
      size: ptToHalfPoint(s.sizePt || 12),
      bold: !!s.bold,
      italics: !!s.italics,
      color: s.color || '000000'
    };
    if (s.underline) options.underline = { type: api.UnderlineType.SINGLE };
    if (s.superScript) options.superScript = true;
    if (s.subScript) options.subScript = true;
    return new api.TextRun(options);
  }

  function normalizeTextNode(value) {
    return String(value || '').replace(/[\t\r\n]+/g, ' ').replace(/ {2,}/g, ' ');
  }

  function decodeDataUrl(src) {
    const match = String(src || '').match(/^data:([^;,]+)?(?:;charset=[^;,]+)?(;base64)?,(.*)$/i);
    if (!match) return null;
    const mime = (match[1] || 'application/octet-stream').toLowerCase();
    let bytes;
    if (match[2]) {
      const binary = atob(match[3]);
      bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    } else {
      const decoded = decodeURIComponent(match[3]);
      bytes = new TextEncoder().encode(decoded);
    }
    return { mime: mime, bytes: bytes };
  }

  function imageTypeFromMime(mime) {
    if (mime === 'image/png') return 'png';
    if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpg';
    if (mime === 'image/gif') return 'gif';
    if (mime === 'image/bmp') return 'bmp';
    if (mime === 'image/svg+xml') return 'svg';
    return null;
  }

  function imageDimensions(src, el) {
    const attrW = Number(el && (el.getAttribute('width') || (el.style && el.style.width && parseFloat(el.style.width))));
    const attrH = Number(el && (el.getAttribute('height') || (el.style && el.style.height && parseFloat(el.style.height))));
    if (attrW > 0 && attrH > 0) return Promise.resolve({ width: attrW, height: attrH });

    return new Promise(function (resolve, reject) {
      const image = new Image();
      image.onload = function () {
        resolve({ width: image.naturalWidth || image.width || 1, height: image.naturalHeight || image.height || 1 });
      };
      image.onerror = function () {
        reject(new Error('Không đọc được kích thước hình ảnh để nhúng vào DOCX.'));
      };
      image.src = src;
    });
  }

  async function imageRun(api, el, ctx) {
    const src = el.getAttribute('src') || '';
    let payload = decodeDataUrl(src);

    if (!payload && /^https?:/i.test(src)) {
      const response = await fetch(src, { mode: 'cors', credentials: 'omit' });
      if (!response.ok) throw new Error('Không tải được hình ảnh ngoài để nhúng vào DOCX.');
      const blob = await response.blob();
      payload = { mime: blob.type || 'application/octet-stream', bytes: new Uint8Array(await blob.arrayBuffer()) };
    }

    if (!payload) throw new Error('DOCX chuẩn chỉ nhúng được hình ảnh có dữ liệu hợp lệ.');
    const type = imageTypeFromMime(payload.mime);
    if (!type) throw new Error('Định dạng hình ảnh chưa được hỗ trợ khi xuất DOCX: ' + payload.mime);

    const dims = await imageDimensions(src, el);
    const maxWidth = Math.max(100, Number(ctx.maxImageWidthPx) || 600);
    const scale = dims.width > maxWidth ? maxWidth / dims.width : 1;
    const width = Math.max(1, Math.round(dims.width * scale));
    const height = Math.max(1, Math.round(dims.height * scale));

    return new api.ImageRun({
      type: type,
      data: payload.bytes,
      transformation: { width: width, height: height }
    });
  }

  async function inlineChildren(api, node, inherited, ctx) {
    const output = [];
    const children = Array.from(node.childNodes || []);

    for (const child of children) {
      if (child.nodeType === Node.TEXT_NODE) {
        const txt = normalizeTextNode(child.nodeValue);
        if (txt) output.push(textRun(api, txt, inherited));
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;

      const tag = String(child.tagName || '').toLowerCase();
      const style = styleFromElement(child, inherited);

      if (tag === 'br') {
        output.push(new api.TextRun({ text: '', break: 1, font: style.font || inherited.font, size: ptToHalfPoint(style.sizePt || inherited.sizePt || 12) }));
      } else if (tag === 'img') {
        output.push(await imageRun(api, child, ctx));
      } else if (tag === 'span') {
        const msoField = child.getAttribute('style') || '';
        if (/mso-field-code/i.test(msoField)) continue;
        output.push.apply(output, await inlineChildren(api, child, style, ctx));
      } else if (tag === 'b' || tag === 'strong' || tag === 'i' || tag === 'em' || tag === 'u' || tag === 'sup' || tag === 'sub' || tag === 'font' || tag === 'a') {
        output.push.apply(output, await inlineChildren(api, child, style, ctx));
      } else {
        output.push.apply(output, await inlineChildren(api, child, style, ctx));
      }
    }

    return output;
  }

  function isIgnorableEmptyParagraph(el) {
    if (!el || String(el.tagName || '').toLowerCase() !== 'p') return false;
    const text = String(el.textContent || '').replace(/\u00a0/g, ' ').trim();
    if (text) return false;
    // Preserve genuinely intentional visual content. The empty <p></p> artifacts
    // produced around Word <br> normalization must not become a real DOCX line.
    if (el.querySelector && el.querySelector('img,table,hr,br')) return false;
    return true;
  }

  async function choiceParagraphFromElement(api, el, inherited, ctx) {
    const style = styleFromElement(el, inherited);
    style.alignment = 'left';
    style.beforePt = 0;
    style.afterPt = 0;

    const columns = Math.max(1, Math.min(4, Number(el.getAttribute('data-choice-columns')) || 1));
    const items = Array.from(el.children || []).filter(function (child) {
      return child.getAttribute && child.getAttribute('data-choice-item') === '1';
    });

    const runs = [];
    for (let i = 0; i < items.length; i++) {
      if (i > 0) {
        runs.push(new api.TextRun({
          text: '\t',
          font: style.font || 'Times New Roman',
          size: ptToHalfPoint(style.sizePt || 12)
        }));
      }
      runs.push.apply(runs, await inlineChildren(api, items[i], styleFromElement(items[i], style), ctx));
    }

    const options = Object.assign(paragraphOptions(api, style), {
      children: runs,
      keepLines: true
    });

    if (columns > 1) {
      const tabStops = [];
      for (let i = 1; i < columns; i++) {
        tabStops.push({
          type: api.TabStopType.LEFT,
          position: Math.round(ctx.contentWidthTwip * i / columns)
        });
      }
      options.tabStops = tabStops;
    }

    return new api.Paragraph(options);
  }

  async function paragraphFromElement(api, el, inherited, ctx) {
    if (el.classList && el.classList.contains('choice-tab-row')) {
      return choiceParagraphFromElement(api, el, inherited, ctx);
    }
    const style = styleFromElement(el, inherited);
    const runs = await inlineChildren(api, el, style, ctx);
    return new api.Paragraph(Object.assign(paragraphOptions(api, style), { children: runs }));
  }

  function tablePercent(el) {
    const styleWidth = el && el.style ? el.style.width : '';
    const pct = parsePercent(styleWidth, null);
    if (pct != null) return Math.max(1, Math.min(100, pct));
    const attrWidth = el && el.getAttribute ? el.getAttribute('width') : '';
    const attrPct = parsePercent(attrWidth, null);
    if (attrPct != null) return Math.max(1, Math.min(100, attrPct));
    return 100;
  }

  function isBorderedTable(el) {
    if (!el) return false;
    if (el.classList && el.classList.contains('da')) return true;
    const borderAttr = el.getAttribute && el.getAttribute('border');
    if (borderAttr && borderAttr !== '0') return true;
    return false;
  }

  function cellHasBorder(cell) {
    const border = cell && cell.style ? String(cell.style.border || '') : '';
    return !!border && border !== 'none' && border.indexOf('0') !== 0;
  }

  function inferColumnPercentages(table, count) {
    if (count <= 0) return [];
    const text = String(table.textContent || '');
    if (count === 2 && /Họ tên học sinh/i.test(text) && /MÃ ĐỀ/i.test(text)) return [78, 22];
    if (count === 2 && /TRƯỜNG/i.test(text) && (/KIỂM TRA/i.test(text) || /ĐÁP ÁN CHÍNH THỨC/i.test(text))) return [45, 55];

    const firstRow = table.rows && table.rows.length ? table.rows[0] : null;
    if (firstRow) {
      const explicit = Array.from(firstRow.cells || []).map(function (cell) {
        return parsePercent(cell.style && cell.style.width, null);
      });
      if (explicit.length === count && explicit.every(function (v) { return v != null && v > 0; })) {
        const sum = explicit.reduce(function (a, b) { return a + b; }, 0);
        return explicit.map(function (v) { return v / sum * 100; });
      }
    }
    return new Array(count).fill(100 / count);
  }

  // For question data, measure both the longest unbroken word and the whole
  // cell. Numeric columns only need their widest value; descriptive headers
  // are granted the remaining space. Source percentage widths are preferences,
  // not hard constraints. All grid widths sum exactly to the printable width.
  let tableMeasureCanvas = null;
  function measureTableTextTwip(text, style) {
    const size = Number(style.sizePt) || 12;
    try {
      if (!tableMeasureCanvas) tableMeasureCanvas = document.createElement('canvas');
      const ctx = tableMeasureCanvas.getContext('2d');
      if (ctx) {
        ctx.font = (style.italics ? 'italic ' : '') + (style.bold ? 'bold ' : '') +
          size + 'pt "' + String(style.font || 'Times New Roman').replace(/"/g, '') + '"';
        return ctx.measureText(text).width * 15;
      }
    } catch (_) {}
    return Array.from(text).reduce((sum, char) => sum + (/\s/.test(char) ? .28 : /[\d.,]/.test(char) ? .5 : .56), 0) * size * 20;
  }

  function dataColumnWidths(table, logicalRows, count, width, inherited, pad) {
    const minima = Array(count).fill(pad * 2 + 70);
    const preferred = minima.slice();
    const merged = [];
    for (const row of logicalRows) for (const entry of row) {
      const style = styleFromElement(entry.cell, inherited);
      if (String(entry.cell.tagName).toLowerCase() === 'th' ||
          (entry.cell.querySelector && entry.cell.querySelector('b,strong'))) style.bold = true;
      const text = String(entry.cell.textContent || '').replace(/\s+/g, ' ').trim();
      const words = text.split(/\s+/);
      const min = Math.max(0, ...words.map(word => measureTableTextTwip(word, style))) + pad * 2 + 40;
      const want = Math.max(min, Math.min(measureTableTextTwip(text, style) + pad * 2 + 40,
        width * (count <= 2 ? .75 : .45)));
      if (entry.span === 1) {
        minima[entry.start] = Math.max(minima[entry.start], min);
        preferred[entry.start] = Math.max(preferred[entry.start], want);
      } else {
        merged.push({ start: entry.start, span: entry.span, min, want });
      }
    }
    for (const group of merged) {
      const ensureSpan = (values, target) => {
        const sum = values.slice(group.start, group.start + group.span).reduce((a,b) => a+b,0);
        if (target > sum) for (let i = group.start; i < group.start + group.span; i++) values[i] += (target - sum) / group.span;
      };
      ensureSpan(minima, group.min);
      ensureSpan(preferred, group.want);
    }
    // Honor meaningful original column percentages when present, while never
    // making an explicit narrow column smaller than its measured minimum.
    const percent = inferColumnPercentages(table, count);
    const unequal = percent.some(p => Math.abs(p - 100 / count) > .1);
    const target = preferred.map((p,i) => Math.max(p, minima[i], unequal ? width * percent[i] / 100 : 0));
    const sumMin = minima.reduce((a,b)=>a+b,0);
    const sumTarget = target.reduce((a,b)=>a+b,0);
    let sizes;
    if (sumMin >= width) {
      // If a dense table cannot fit every word on one line, allow Word to
      // wrap; retain positive widths and the page-width bound.
      sizes = minima.map(v => width * v / sumMin);
    } else if (sumTarget >= width) {
      sizes = minima.map((v,i) => v + (width - sumMin) * (target[i] - v) / (sumTarget - sumMin));
    } else {
      sizes = target.map(v => v * width / sumTarget);
    }
    const rounded = sizes.map(v => Math.max(1, Math.floor(v)));
    let residual = width - rounded.reduce((a,b)=>a+b,0);
    const order = sizes.map((v,i)=>({i, fraction:v-Math.floor(v)})).sort((a,b)=>b.fraction-a.fraction);
    for (let i=0; residual>0; i++,residual--) rounded[order[i % count].i]++;
    // Minimum 1 twip can increase the total for pathological very dense grids.
    for (let i=count-1; residual<0; i=(i+count-1)%count) {
      const col=order[i].i;
      if (rounded[col]>1) { rounded[col]--; residual++; }
    }
    return rounded;
  }

  async function tableFromElement(api, table, inherited, ctx) {
    const rowElements = Array.from(table.rows || []);
    if (!rowElements.length) return new api.Paragraph({ children: [] });

    // Determine logical column positions, including cells occupied by vertical
    // merges. docx.Table inserts native continuation cells for rowSpan.
    const occupied = [];
    let maxColumns = 0;
    const logicalRows = rowElements.map(function (row, rowIndex) {
      let col = 0;
      return Array.from(row.cells || []).map(function (cell) {
        const span = Math.max(1, cell.colSpan || 1);
        const rowSpan = Math.max(1, Math.min(rowElements.length - rowIndex,
          cell.rowSpan === 0 ? rowElements.length - rowIndex : (cell.rowSpan || 1)));
        while (Array.from({length: span}, (_, offset) => occupied[col + offset] > rowIndex).some(Boolean)) col++;
        const start = col;
        for (let i = start; i < start + span; i++) occupied[i] = rowIndex + rowSpan;
        col += span;
        maxColumns = Math.max(maxColumns, col);
        return { cell: cell, span: span, rowSpan: rowSpan, start: start };
      });
    });

    if (!maxColumns) return new api.Paragraph({ children: [] });
    const tableBordered = isBorderedTable(table);
    const dataTable = table.getAttribute('data-damsan-exam-table') === '1' ||
      (tableBordered && !(table.classList && table.classList.contains('da')));
    const percent = dataTable ? 100 : tablePercent(table);
    const tableWidth = Math.max(maxColumns, Math.round(ctx.contentWidthTwip * percent / 100));
    const pad = dataTable && maxColumns >= 8 ? 40 : 90;
    const columnWidths = dataTable
      ? dataColumnWidths(table, logicalRows, maxColumns, tableWidth, inherited, pad)
      : inferColumnPercentages(table, maxColumns).map(p => Math.max(1, Math.round(tableWidth * p / 100)));
    const rows = [];

    for (const logicalRow of logicalRows) {
      const cells = [];
      for (const entry of logicalRow) {
        const cellEl = entry.cell;
        const span = entry.span;
        const widthTwip = columnWidths.slice(entry.start, entry.start + span).reduce(function (a, b) { return a + b; }, 0) || Math.round(tableWidth / maxColumns);

        let cellStyle = styleFromElement(cellEl, inherited);
        if (dataTable) { cellStyle.beforePt = 0; cellStyle.afterPt = 0; }
        if (table.classList && table.classList.contains('da')) cellStyle.alignment = 'center';
        if (String(cellEl.tagName || '').toLowerCase() === 'th') {
          cellStyle.bold = true;
          cellStyle.alignment = 'center';
        }

        let children = await containerChildren(api, cellEl, cellStyle, Object.assign({}, ctx, { contentWidthTwip: Math.max(1, widthTwip - pad * 2) }));
        if (!children.length) children = [new api.Paragraph({ children: [] })];

        const useBorder = tableBordered || cellHasBorder(cellEl);
        const verticalValue = String((cellEl.style && cellEl.style.verticalAlign) || '').toLowerCase();
        const verticalAlign = verticalValue === 'bottom'
          ? api.VerticalAlign.BOTTOM
          : (verticalValue === 'middle' || verticalValue === 'center')
            ? api.VerticalAlign.CENTER
            : api.VerticalAlign.TOP;

        const cellOptions = {
          children: children,
          verticalAlign: verticalAlign,
          width: { size: widthTwip, type: api.WidthType.DXA },
          borders: useBorder ? borderSingle(api) : borderNone(api),
          margins: { top: dataTable ? 40 : 72, bottom: dataTable ? 40 : 72, left: pad, right: pad }
        };
        if (span > 1) cellOptions.columnSpan = span;
        if (entry.rowSpan > 1) cellOptions.rowSpan = entry.rowSpan;
        if (String(cellEl.tagName || '').toLowerCase() === 'th' && api.ShadingType) {
          cellOptions.shading = { fill: 'F2F2F2', type: api.ShadingType.CLEAR };
        }
        cells.push(new api.TableCell(cellOptions));
      }

      rows.push(new api.TableRow({ children: cells, cantSplit: false }));
    }

    return new api.Table({
      rows: rows,
      width: dataTable ? { size: 100, type: api.WidthType.PERCENTAGE } : { size: tableWidth, type: api.WidthType.DXA },
      columnWidths: columnWidths,
      layout: dataTable ? api.TableLayoutType.AUTOFIT : api.TableLayoutType.FIXED,
      alignment: api.AlignmentType.CENTER,
      borders: tableBordered ? borderSingle(api) : borderNone(api)
    });
  }

  async function divAsCenteredParagraph(api, el, inherited, ctx) {
    const style = styleFromElement(el, inherited);
    style.alignment = 'center';
    const runs = await inlineChildren(api, el, style, ctx);
    return new api.Paragraph(Object.assign(paragraphOptions(api, style), { children: runs }));
  }

  async function containerChildren(api, root, inherited, ctx) {
    const out = [];
    let inlineBuffer = [];

    async function flushInline() {
      if (!inlineBuffer.length) return;
      const holder = document.createElement('span');
      inlineBuffer.forEach(function (n) { holder.appendChild(n.cloneNode(true)); });
      const runs = await inlineChildren(api, holder, inherited, ctx);
      if (runs.length) out.push(new api.Paragraph(Object.assign(paragraphOptions(api, inherited), { children: runs })));
      inlineBuffer = [];
    }

    for (const child of Array.from(root.childNodes || [])) {
      if (child.nodeType === Node.TEXT_NODE) {
        if (normalizeTextNode(child.nodeValue).trim()) inlineBuffer.push(child);
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;

      const tag = String(child.tagName || '').toLowerCase();
      const styleText = child.getAttribute('style') || '';
      if (child.id === 'f1' || /mso-element\s*:\s*footer/i.test(styleText)) {
        continue;
      }

      if (tag !== 'table' && tag !== 'div' && child.querySelector && child.querySelector('table')) {
        // A legacy/canonical fragment can contain a table inside a paragraph
        // or inline wrapper. Never send that subtree to inlineChildren.
        await flushInline();
        out.push.apply(out, await containerChildren(api, child, styleFromElement(child, inherited), ctx));
      } else if (tag === 'p' || /^h[1-6]$/.test(tag)) {
        await flushInline();
        if (tag === 'p' && isIgnorableEmptyParagraph(child)) continue;
        out.push(await paragraphFromElement(api, child, inherited, ctx));
      } else if (tag === 'table') {
        await flushInline();
        out.push(await tableFromElement(api, child, inherited, ctx));
      } else if (tag === 'hr') {
        await flushInline();
        out.push(new api.Paragraph({
          spacing: { before: 0, after: 240 },
          border: { bottom: { style: api.BorderStyle.SINGLE, size: 6, color: '000000', space: 1 } },
          children: []
        }));
      } else if (tag === 'div') {
        await flushInline();
        const align = String(child.getAttribute('align') || child.style.textAlign || '').toLowerCase();
        const directBlock = Array.from(child.children || []).some(function (e) {
          const t = String(e.tagName || '').toLowerCase();
          return t === 'p' || t === 'table' || t === 'hr' || /^h[1-6]$/.test(t) || t === 'div';
        });
        if (align === 'center' && !directBlock && !(child.querySelector && child.querySelector('table'))) {
          out.push(await divAsCenteredParagraph(api, child, inherited, ctx));
        } else {
          out.push.apply(out, await containerChildren(api, child, styleFromElement(child, inherited), ctx));
        }
      } else if (tag === 'br') {
        await flushInline();
      } else {
        inlineBuffer.push(child);
      }
    }

    await flushInline();
    return out;
  }

  function footerFromHtml(api, parsed, baseStyle) {
    const footerEl = parsed.querySelector('#f1') || Array.from(parsed.querySelectorAll('div')).find(function (el) {
      return /mso-element\s*:\s*footer/i.test(el.getAttribute('style') || '');
    });

    const text = footerEl ? String(footerEl.textContent || '') : '';
    const codeMatch = text.match(/Mã đề\s+([^\s-]+)/i);
    const prefix = codeMatch ? ('Mã đề ' + codeMatch[1] + ' - Trang ') : 'Trang ';
    const footerStyle = copyStyle(baseStyle);
    footerStyle.alignment = 'right';
    footerStyle.bold = false;
    footerStyle.italics = false;
    footerStyle.underline = false;
    footerStyle.beforePt = 0;
    footerStyle.afterPt = 0;

    return new api.Footer({
      children: [
        new api.Paragraph(Object.assign(paragraphOptions(api, footerStyle), {
          children: [
            new api.TextRun({
              font: footerStyle.font || 'Times New Roman',
              size: ptToHalfPoint(footerStyle.sizePt || 12),
              children: [prefix, api.PageNumber.CURRENT, ' / ', api.PageNumber.TOTAL_PAGES]
            })
          ]
        }))
      ]
    });
  }

  function buildContext(options) {
    const margins = (options && options.marginsCm) || {};
    const left = cmToTwip(margins.left);
    const right = cmToTwip(margins.right);
    const top = cmToTwip(margins.top);
    const bottom = cmToTwip(margins.bottom);
    const contentWidthTwip = Math.max(1000, A4_WIDTH_TWIP - left - right);
    const maxImageWidthPx = Math.max(100, Math.floor(contentWidthTwip / 20 * 96 / 72));
    return {
      margins: { top: top, right: right, bottom: bottom, left: left, footer: DEFAULT_FOOTER_TWIP },
      contentWidthTwip: contentWidthTwip,
      maxImageWidthPx: Math.min(600, maxImageWidthPx)
    };
  }

  function sanitizeFilename(filename) {
    const raw = String(filename || 'DeThi.docx').replace(/[\\/:*?"<>|]+/g, '_');
    return /\.docx$/i.test(raw) ? raw : raw.replace(/\.doc$/i, '') + '.docx';
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = sanitizeFilename(filename);
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  async function buildDocument(options) {
    const api = await ensureDocxReady();
    const parser = new DOMParser();
    const parsed = parser.parseFromString(String(options.html || ''), 'text/html');
    const baseStyle = defaultTextStyle(options);
    const ctx = buildContext(options);
    const body = parsed.body;
    if (!body) throw new Error('Không đọc được nội dung bản in để tạo DOCX.');

    const footer = footerFromHtml(api, parsed, baseStyle);
    const children = await containerChildren(api, body, baseStyle, ctx);
    if (!children.length) throw new Error('Bản in không có nội dung để xuất DOCX.');

    const page = {
      size: {
        width: A4_WIDTH_TWIP,
        height: A4_HEIGHT_TWIP,
        orientation: api.PageOrientation.PORTRAIT
      },
      margin: ctx.margins,
      pageNumbers: api.NumberFormat ? { start: 1, formatType: api.NumberFormat.DECIMAL } : { start: 1 }
    };

    const doc = new api.Document({
      creator: 'Dam San Online Test',
      title: sanitizeFilename(options.filename || 'DeThi.docx'),
      description: 'Native OOXML export generated from the Dam San print layout.',
      sections: [{
        properties: { page: page },
        footers: { default: footer },
        children: children
      }]
    });

    return { api: api, doc: doc };
  }

  async function packDocument(options) {
    const built = await buildDocument(options);
    const packed = await built.api.Packer.toBlob(built.doc);
    const buffer = await packed.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4B) {
      throw new Error('Bộ tạo DOCX không trả về gói OOXML hợp lệ (thiếu ZIP signature).');
    }
    return new Blob([buffer], { type: MIME });
  }

  async function downloadHtml(options) {
    const filename = sanitizeFilename(options && options.filename);
    const blob = await packDocument(options || {});
    triggerDownload(blob, filename);
    return { filename: filename, size: blob.size, mime: MIME, version: VERSION };
  }

  global.DamSanDocxExporter = Object.freeze({
    version: VERSION,
    libraryVersion: DOCX_VERSION,
    mime: MIME,
    ensureReady: ensureDocxReady,
    buildDocument: buildDocument,
    packDocument: packDocument,
    downloadHtml: downloadHtml,
    sanitizeFilename: sanitizeFilename,
    constants: Object.freeze({
      A4_WIDTH_TWIP: A4_WIDTH_TWIP,
      A4_HEIGHT_TWIP: A4_HEIGHT_TWIP
    })
  });
})(window);

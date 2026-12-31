(async function () {
  const resultEl = document.getElementById('probeResult');
  const setResult = (state, text) => {
    document.body.dataset.result = state;
    resultEl.textContent = text;
    console.log('NATIVE_DOCX_PROBE', state, text);
  };


  async function tableIntegrityProbe() {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'width:1px;height:1px;border:0';
    const loaded = new Promise((resolve, reject) => {
      frame.onload = resolve;
      frame.onerror = reject;
    });
    frame.src = '../Tron_De_Trac_Nghiem_V8.html?v=20261227-adaptive-table-levels';
    document.body.appendChild(frame);
    await loaded;
    const w = frame.contentWindow;
    const d = frame.contentDocument;
    const check = (condition, text) => { if (!condition) throw new Error(text); };
    const exporter = w.DamSanDocxExporter;
    check(exporter && w.parseHTMLToJSON && w.generateExams, 'mixer unavailable');
    const opts = { filename: 'table-integrity.docx',
      bodyStyle: { font: 'Times New Roman', size: 12, align: 'justify', line: 1.15 },
      marginsCm: { top: 2, right: 2, bottom: 2, left: 2 } };
    function fixture(sourceIndex) {
      const question = (part) => {
        const marker = 'S' + sourceIndex + 'P' + part;
        return '<p>Câu 1: Cho bảng số liệu:</p>' +
          '<p style="text-align:center;font-weight:bold">TÊN BẢNG ' + marker + '</p>' +
          '<p style="text-align:right">(Đơn vị: tấn)</p>' +
          '<table border="1" style="width:85%"><tr><td rowspan="2"><p>Chỉ tiêu</p></td><td colspan="2"><p>Năm</p></td></tr>' +
          '<tr><td><p>2023</p></td><td><p>2024</p></td></tr>' +
          '<tr><td><p>Câu 9: không phải câu hỏi</p></td><td><p>1,25</p></td><td><p>2,50</p></td></tr></table>' +
          '<p style="text-align:right">(Nguồn: KIỂM THỬ ' + marker + ')</p>' +
          '<p>Chọn kết quả.</p>';
      };
      // Exact shape of the reported defect: row labels + twelve numeric months.
      const wideTable = '<p style="text-align:center;font-weight:bold">BẢNG LƯU LƯỢNG 12 THÁNG</p>' +
        '<table border="1"><tr><th>Trạm/Tháng</th>' +
        Array.from({length:12}, (_,i)=>'<th>'+(i+1)+'</th>').join('') + '</tr>' +
        [['Hà Nội (sông Hồng)',1023,906,854,1005,1578,3469,5891,6245,4399,2909,2024,1285],
         ['Yên Thượng (sông Cả)',215,169,150,147,275,419,560,918,1358,1119,561,295]]
          .map(row=>'<tr>'+row.map(v=>'<td><p>'+v+'</p></td>').join('')+'</tr>').join('')+'</table>';
      return '<p>PHẦN I</p>' + question(1) + '<p>A. Một</p><p>B. Hai</p><p>C. Ba</p><p>D. Vĩ tuyến (16°B).</p><p>Đáp án: D</p>' +
        '<p>PHẦN II</p>' + question(2) + '<p><strong>[NB]</strong></p><p>a) Một [VD]</p><p><b>[TH]</b> b) Hai</p><p>c) Ba <span>[VDC]</span></p><p>d) Bốn [NB]</p><p>Đáp án: Đ-S-Đ-S</p>' +
        '<p>PHẦN III</p>' + question(3) + wideTable + '<p>Đáp án: 12,5</p>';
    }
    let capture = [];
    let representative = null;
    const tableFirst = w.parseHTMLToJSON('<p>PHẦN III</p><p>Câu 1:</p><table><tr><td><p>Đáp án: chỉ là dữ liệu</p></td><td>42</td></tr></table><p>Tính.</p><p>Đáp án: 42</p>');
    check(tableFirst.hopLe && tableFirst.duLieu.length === 1 && tableFirst.duLieu[0].NoiDung.includes('<table') && tableFirst.duLieu[0].DapAnDung === "'42", 'table-first question or answer-like cell was split');

    d.getElementById('optShuffleQ').checked = true;
    d.getElementById('optShuffleP1').checked = true;
    d.getElementById('optShuffleP2').checked = true;
    d.getElementById('optDetectStyledAnswer').checked = true;
    const styled = w.parseHTMLToJSON('<p>PHẦN II</p><p>Câu 1: Đọc tư liệu.</p><p><b>[NB]</b> a) Một</p><p><b>[TH]</b> b) <b>Hai</b></p><p>c) Ba <b>[VD]</b></p><p>d) Bốn [VDC]</p>');
    check(styled.hopLe && styled.duLieu[0].DapAnDung === 'S-Đ-S-S', 'bold level tag or closing bold tag corrupted styled answer key');

    const incomplete = w.parseHTMLToJSON('<p>Câu 1: Chọn.</p><p>A. Một</p><p>B. Hai</p><p>C. Ba</p><p>D. Bốn</p><p>Đáp án: A</p><p>Câu 2: Thiếu.</p><p>A. Một</p>');
    check(!incomplete.hopLe && incomplete.duLieu.length === 0, 'invalid source was partially accepted');
    for (let sourceIndex = 0; sourceIndex < 4; sourceIndex++) {
      let html = fixture(sourceIndex);
      // Simulate an importer that omitted paragraph alignment; semantic roles
      // next to a table must still be recovered.
      if (sourceIndex === 2) html = html.replace(/ style="text-align:(?:center|right)(?:;font-weight:bold)?"/g, '');
      if (sourceIndex === 0) {
        // Exercise the actual .docx -> Mammoth -> parser path, not just pasted HTML.
        for (let n = 0; !w.mammoth && n < 50; n++) await new Promise(r => setTimeout(r, 200));
        check(w.mammoth, 'Mammoth did not load');
        const original = await exporter.packDocument({...opts, html: '<!DOCTYPE html><html><body>' + html + '</body></html>'});
        const imported = await w.mammoth.convertToHtml({arrayBuffer: await original.arrayBuffer()}, w.getMammothOptions());
        html = imported.value;
      }
      const parsed = w.parseHTMLToJSON(html);
      const p2 = parsed.duLieu.find(q => q.Phan === '2');
      check(p2 && !/\[(NB|TH|VD|VDC)\]/i.test([p2.NoiDung,p2.DapAnA,p2.DapAnB,p2.DapAnC,p2.DapAnD].join(' ')), 'level leaked from parser');
      check(parsed.hopLe && parsed.duLieu.length === 3, 'expected exactly three questions, source ' + sourceIndex);
      for (const q of parsed.duLieu) {
        check(q.NoiDung.includes('<table') && q.NoiDung.includes('Câu 9: không phải câu hỏi'), 'table contents lost in source ' + sourceIndex);
      }
      w.generateExams(parsed.duLieu, 4, 101 + sourceIndex * 4, 1);
      const mixed = w.eval('danhSachDeThi');
      check(mixed.length === 12, 'wrong mixed question count');
      for (const item of mixed) {
        const original = parsed.duLieu.find(q => q.Phan === item.Phan);
        check(item.NoiDung === original.NoiDung, 'stimulus changed during shuffle');
        if (item.Phan === '1') {
          check(item['DapAn' + item.DapAnDung] === 'Vĩ tuyến (16°B).', 'P1 key or degree notation corrupted');
          check(['A','B','C','D'].map(l=>item['DapAn'+l]).sort().join('|') === ['Một','Hai','Ba','Vĩ tuyến (16°B).'].sort().join('|'), 'P1 choice contents corrupted');
        }
        if (item.Phan === '2') {
          const expected = {Một:'Đ', Hai:'S', Ba:'Đ', Bốn:'S'};
          ['A','B','C','D'].forEach((letter, i) => check(item.DapAnDung.split('-')[i] === expected[item['DapAn' + letter]], 'P2 key mismatch'));
        }
        if (item.Phan === '3') check(item.DapAnDung === "'12,5", 'P3 key mismatch');
      }
      capture = [];
      w.DamSanDocxExporter = {downloadHtml: async options => {
        capture.push(options);
        return {filename: options.filename, size: 12345};
      }};
      w.exportWordExamOnly();
      check(capture.length === 4, 'expected four exports from each input');
      for (const options of capture) {
        const body = new DOMParser().parseFromString(options.html, 'text/html').body;
        check(!/\[(NB|TH|VD|VDC)\]/i.test(body.textContent), 'cognitive level leaked in printable exam');
        const wide = Array.from(body.querySelectorAll('table')).find(t => t.textContent.includes('Yên Thượng (sông Cả)'));
        check(wide && wide.rows[0].cells.length === 13 && wide.style.width === '100%' && wide.style.tableLayout === 'auto', 'wide table not fit to page');
        const dataTables = Array.from(body.querySelectorAll('table')).filter(t => t.textContent.includes('Câu 9: không phải câu hỏi'));
        check(dataTables.length === 3, 'missing tables in ' + options.filename);
        dataTables.forEach((table, i) => {
          check(!table.closest('p'), 'table nested in paragraph');
          check(table.getAttribute('border') === '1', 'missing border');
          check(table.rows.length === 3 && table.rows[0].cells[0].rowSpan === 2 && table.rows[0].cells[1].colSpan === 2, 'merged grid lost');
          check(table.rows[2].cells[1].textContent.trim() === '1,25' && table.rows[2].cells[2].textContent.trim() === '2,50', 'numeric data changed');
          check(table.previousElementSibling.style.textAlign === 'right', 'unit not right aligned');
          check(table.previousElementSibling.previousElementSibling.style.textAlign === 'center', 'title not centered');
          check(table.nextElementSibling.style.textAlign === 'right', 'source not right aligned');
        });
        if (sourceIndex === 0 && !representative) representative = options;
      }
    }
    w.DamSanDocxExporter = exporter;
    const mixedBlob = await exporter.packDocument(representative);
    const bytes = new Uint8Array(await mixedBlob.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    window.__tableIntegrityProbeBase64 = btoa(binary);
    frame.remove();
  }

  try {
    if (!window.DamSanDocxExporter) throw new Error('DamSanDocxExporter global missing');

    const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII=';
    const html = [
      '<html><head><meta charset="utf-8"></head><body>',
      '<div class="WordSection1">',
      '<table border="0" style="width:100%"><tr>',
      '<td style="white-space:nowrap;text-align:center;vertical-align:top"><p style="font-family:Times New Roman;font-size:12pt;font-weight:bold;text-align:center">TRƯỜNG PTDTNT THPT ĐAM SAN</p></td>',
      '<td style="white-space:nowrap;text-align:center;vertical-align:top"><p style="font-family:Times New Roman;font-size:12pt;font-weight:bold;text-align:center">KIỂM TRA</p></td>',
      '</tr></table>',
      '<hr/>',
      '<table style="width:100%"><tr><td>Họ tên học sinh: ................................ Lớp: ............</td><td><table><tr><td style="border:1pt solid #000;text-align:center"><b>MÃ ĐỀ: 101</b></td></tr></table></td></tr></table>',
      '<p style="font-family:Times New Roman;font-size:12pt;font-weight:bold;text-align:justify;margin-top:12pt;margin-bottom:6pt">PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn.</p>',
      '<p style="font-family:Times New Roman;font-size:12pt;text-align:justify"><b>Câu 1:</b> Nội dung kiểm tra DOCX chuẩn.</p>',
      '<p></p>',
      '<p class="choice-tab-row choice-cols-4" data-choice-columns="4" style="margin:0;text-align:left">' +
        '<span class="choice-item" data-choice-item="1">A. Một</span>' +
        '<span class="choice-item" data-choice-item="1">B. Hai</span>' +
        '<span class="choice-item" data-choice-item="1">C. Ba</span>' +
        '<span class="choice-item" data-choice-item="1">D. Bốn</span>' +
      '</p>',
      '<div align="center"><img src="' + tinyPng + '"></div>',
      '<table border="1" style="width:80%;margin:6pt auto"><tr><th>Năm</th><th>Giá trị</th></tr><tr><td>2025</td><td>100</td></tr></table>',
      '<p style="text-align:center;font-weight:bold;font-size:12pt;margin-top:20pt;margin-bottom:6pt">----------HẾT---------</p>',
      '<div style="mso-element:footer" id="f1"><p class="MsoFooter">Mã đề 101 - Trang <span style="mso-field-code: PAGE"></span> / <span style="mso-field-code: NUMPAGES"></span></p></div>',
      '</div></body></html>'
    ].join('');

    const blob = await window.DamSanDocxExporter.packDocument({
      html,
      filename: 'DeThi_MaDe_101.docx',
      bodyStyle: { font: 'Times New Roman', size: 12, align: 'justify', line: 1.15, before: 0, after: 3 },
      marginsCm: { top: 2, right: 2, bottom: 2, left: 2 }
    });

    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (blob.type !== 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
      throw new Error('wrong MIME: ' + blob.type);
    }
    if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4B) {
      throw new Error('missing PK ZIP signature');
    }
    if (bytes.length < 5000) {
      throw new Error('DOCX unexpectedly small: ' + bytes.length);
    }

    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    window.__nativeDocxProbeBase64 = btoa(binary);

    await tableIntegrityProbe();
    setResult('PASS', 'native DOCX converter executed in Chrome; 4 sources/16 mixed exam HTMLs checked; bytes=' + bytes.length);
  } catch (error) {
    setResult('FAIL', error && error.stack ? error.stack : String(error));
  }
})();

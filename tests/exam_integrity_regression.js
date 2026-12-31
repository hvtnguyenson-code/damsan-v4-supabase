/* Pure-Node regression on actual direct + V8 parser/shuffler. Browser table
   protection and Mammoth roundtrip are also covered by the existing browser probe. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const file = p => fs.readFileSync(p,'utf8').replace(/\r\n/g,'\n');
const core=file('exam_integrity.js'), gv=file('giaovien.js'), v8=file('Tron_De_Trac_Nghiem_V8.html');
const slice=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
function runtime(which) {
    const ctx=vm.createContext({document:{getElementById:()=>({checked:true})},console});
    ctx.window=ctx;
    vm.runInContext(core,ctx);
    if(which==='direct') {
        vm.runInContext('let danhSachDeThi=[];'+slice(gv,'window.parseHTMLToJSON =','// TRẠM KIỂM DỊCH: ĐIỀU HƯỚNG')+slice(gv,'function generateExams(','function getRoomTargetSchoolId('),ctx);
    } else {
        vm.runInContext('let danhSachDeThi=[];'+slice(v8,'  function autoFixHTML(','  async function scanAndMix(')+slice(v8,'  function splitQuestionsWithGroups(','  function processMixing(')+slice(v8,'  function stripCognitiveLabels(','  // ==========================================\n  // XUẤT HTML LÕI')+'\nfunction protectExamBlocks(h){return DamSanExamIntegrity.protectTables(h)}',ctx);
    }
    return ctx;
}
const direct=runtime('direct'), mixer=runtime('v8');
const plain=x=>JSON.parse(JSON.stringify(x));
const letters=['A','B','C','D'];
const options=q=>letters.map(l=>q['DapAn'+l]);
const ok = (ctx,h) => {
    const r=plain(ctx.parseHTMLToJSON(h));
    assert(r.hopLe, r.thongBao);
    assert.equal((r.quarantine||[]).length,0,JSON.stringify(r.quarantine));
    return r.duLieu;
};
function reject(ctx,h) {
    let r;
    try { r=plain(ctx.parseHTMLToJSON(h)); } catch(err) { assert(err.message); return; }
    assert(!r.hopLe || (r.quarantine||[]).length>0, 'bad question silently accepted');
    if(ctx===mixer) assert.equal((r.duLieu||[]).length,0,'partial exam leaked');
}
const question=(choices,key='D')=>'<p>Câu 1: Chọn phương án.</p>'+choices.map((x,i)=>'<p>'+letters[i]+'. '+x+'</p>').join('')+'<p>Đáp án: '+key+'</p>';
let checks=0;
for (const ctx of [direct,mixer]) {
    const add = (h, expected, key) => { const q=ok(ctx,h)[0];assert.deepEqual(options(q),expected);assert.equal(q.DapAnDung,key);checks++;return q; };
    const coordinate=['Sông A','Núi B','Núi C','Ranh giới (16°B).'];
    add(question(coordinate),coordinate,'D');
    add(question(['16° B).','P(A) > 0','x<sup>2</sup>; P(B)','Dấu C. nằm trong nội dung']),['16° B).','P(A) > 0','x<sup>2</sup>; P(B)','Dấu C. nằm trong nội dung'],'D');
    add('<p>Câu 1: Chọn.</p><p>A.16°B). B.Tây C.Nam D.Đông</p><p>Đáp án: A.</p>',['16°B).','Tây','Nam','Đông'],'A');
    add('<p>Câu 1: Chọn.</p><p><b>A</b><b>.</b> Một</p><p><b>B.</b> Hai</p><p><b>C.</b> Ba</p><p><b>D.</b> Bốn</p><p><b>Đáp án:</b> C</p>',['Một','Hai','Ba','Bốn'],'C');
    add('<p>Câu 1: Chọn.</p><p>A. Một</p><p><b>B. Hai</b></p><p>C. Ba</p><p>D. Bốn</p>',['Một','Hai','Ba','Bốn'],'B');
    add('<p>PHẦN II</p><p>Câu 1: Xét.</p><p><b>[NB]</b> a) Một</p><p><b>[TH]</b> b) <b>Hai</b></p><p>c) Ba <b>[VD]</b></p><p>d) Bốn [VDC]</p>',['Một','Hai','Ba','Bốn'],'S-Đ-S-S');
    add('<p>PHẦN II</p><p>Câu 1: Xét.</p><p>[NB] a) 16°B).</p><p>b) P(A).</p><p>c) Ba</p><p>d) Bốn</p><p>Đáp án: S - Đ - S - Đ</p>',['16°B).','P(A).','Ba','Bốn'],'S-Đ-S-Đ');
    add('<p>Câu 1: Chọn.</p><ol><li>Một</li><li>Hai</li><li>Ba</li><li>Bốn</li></ol><p>Đáp án: B</p>',['Một','Hai','Ba','Bốn'],'B');
    add('<p>Câu 1: Chọn.</p><p>A. Một</p><p>B. Hai</p><p>C. Ba</p><p>D. Bốn</p><p><b>Đáp án: B</b></p><p><b>Câu 2: Chọn.</b></p><p>A. X</p><p>B. Y</p><p>C. Z</p><p>D. W</p><p>Đáp án: A</p>',['Một','Hai','Ba','Bốn'],'B');
    const table='<table><tr><td>Câu 8: Đáp án: A.</td><td>16°B)</td></tr></table>';
    const short=ok(ctx,'<p>PHẦN III</p><p>Câu 1: Số liệu.</p>'+table+'<p>Đáp án: 0</p>')[0];
    assert(short.NoiDung.includes(table));assert.equal(short.DapAnDung,"'0");checks++;
    const emptyKey=question(coordinate).replace('<p>Đáp án: D</p>','');
    [
        emptyKey,
        question(['Một','Hai','Ba','.']),
        question(['Một','Hai','Ba','']),
        question(['Một','Hai','Ba','Hai']),
        question(coordinate,'E'),
        question(coordinate,'D hoặc A'),
        question(coordinate).replace('<p>C. Núi C</p>',''),
        question(coordinate).replace('<p>C. Núi C</p>','<p>B. Thừa</p><p>C. Núi C</p>'),
        '<p>PHẦN II</p><p>Câu 1: Xét.</p><p>a) Một</p><p>b) Hai</p><p>c) Ba</p><p>d) Bốn</p><p>Đáp án: Đ-S</p>',
        '<p>PHẦN II</p><p>Câu 1: Xét.</p><p>a) Một</p><p>b) Hai</p><p>c) Ba</p><p>d) Bốn</p>',
        '<p>PHẦN III</p><p>Câu 1: Tính.</p>',
        '<p>PHẦN II</p><p>Câu 1: Xét.</p><p><b>a) Một</b></p><p><b>b) Hai</b></p><p><b>c) Ba</b></p><p><b>d) Bốn</b></p>',
        question(coordinate)+'<p>Câu 2: Thiếu phương án.</p><p>A. Một</p>',
        question(coordinate)+'<p>PHẦN II.</p><p>Không có câu hỏi.</p>',
        '<p># Câu 1: Thiếu phần dẫn.</p><p>A. Một</p><p>B. Hai</p><p>C. Ba</p><p>D. Bốn</p><p>Đáp án: A</p>'
    ].forEach(h=>{reject(ctx,h);checks++;});
    const group=ok(ctx,'<p># Dữ kiện dùng cho các câu sau (P(A)).</p>'+question(coordinate).replace('Câu 1:', '# Câu 1:').replace('Chọn phương án.', 'Chọn theo Câu 2: và PHẦN II trong sách.'));
    assert.equal(group.length,1);assert(group[0].NoiDung.includes('Dữ kiện dùng'));assert(group[0].NoiDung.includes('PHẦN II'));checks++;
    const base=ok(ctx,question(coordinate)+'<p>PHẦN II</p><p>Câu 1: Xét.</p><p>a) Một</p><p>b) Hai</p><p>c) Ba</p><p>d) Bốn</p><p>Đáp án: Đ-S-S-Đ</p>');
    if(ctx===direct) ctx.generateExams(base,100,'TEST',101,1);
    else ctx.generateExams(base,100,101,1);
    const variants=plain(vm.runInContext('danhSachDeThi',ctx));
    assert.equal(variants.length,200);
    for(const q of variants) {
        if(q.Phan==='1') {assert.equal(q['DapAn'+q.DapAnDung],coordinate[3]);assert.deepEqual(options(q).sort(),coordinate.slice().sort());}
        else {const map={Một:'Đ',Hai:'S',Ba:'S',Bốn:'Đ'};assert.deepEqual(q.DapAnDung.split('-'),options(q).map(t=>map[t]));}
    }
    checks+=variants.length;
}
// Exhaust all 24 permutations, not merely a random sample.
function perms(a){return a.length?a.flatMap((e,i)=>perms(a.filter((_,j)=>j!==i)).map(p=>[e,...p])):[[]]}
const api=direct.DamSanExamIntegrity;
for(const order of perms([0,1,2,3])) for(const part of ['1','2']) {
    const q={Phan:part,NoiDung:'Question',DapAnA:'A content',DapAnB:'B content',DapAnC:'C content',DapAnD:'D content',DapAnDung:part==='1'?'D':'Đ-S-S-Đ'};
    api.shuffleChoices(q, arr=>{const initial=arr.slice();order.forEach((n,i)=>arr[i]=initial[n]);});
    assert.deepEqual(options(q),order.map(i=>letters[i]+' content'));
    assert.equal(q.DapAnDung,part==='1'?letters[order.indexOf(3)]:order.map(i=>['Đ','S','S','Đ'][i]).join('-'));
    checks++;
}
assert(gv.includes('integrityVersion !== DamSanExamIntegrity.VERSION'));
assert(v8.includes('integrityVersion: DamSanExamIntegrity.VERSION'));
assert.match(gv,/async function luuDeThiLenSupabase[^]*?DamSanExamIntegrity.validateExam\(deThiArray\)/);
assert.match(gv,/async function luuDeThiLenNhieuPhongSupabase[^]*?DamSanExamIntegrity.validateExam\(deThiArray\)/);
// Optional private file test: HTML + expected choices/keys produced from uploaded
// OOXML locally, never committed to the public repository.
if(process.env.EXAM_SAMPLE_JSON){
    const example=JSON.parse(fs.readFileSync(process.env.EXAM_SAMPLE_JSON,'utf8'));
    for(const ctx of [direct,mixer]){
        const qs=ok(ctx,example.html);
        assert.equal(qs.length,example.expected.length);
        qs.forEach((q,i)=>{assert.equal(q.Phan,example.expected[i].part);assert.deepEqual(options(q),example.expected[i].choices);assert.equal(q.DapAnDung,example.expected[i].key);});
        checks+=qs.length;
    }
}
console.log('EXAM_INTEGRITY_REGRESSION_PASS — '+checks+' checks');

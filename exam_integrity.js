/* Shared source-option extraction and exam integrity checks. No DOM or network dependency. */
(function (root) {
    'use strict';
    const LETTERS = ['A', 'B', 'C', 'D'];
    const VERSION = '20261231-exam-integrity-01';
    const stylePattern = /<(?:b|strong|u)\b|(?:font-weight\s*:\s*(?:bold|[6-9]00)|text-decoration\s*:\s*underline|color\s*:\s*(?:red|#(?:ff0000|c00000|f00)\b|rgb\(\s*255\s*,\s*0\s*,\s*0\s*\)))/i;
    const entity = /&(?:nbsp|#160|#xA0|deg|#176|#xB0|lt|gt|amp|quot|apos);/iy;
    const decoded = {nbsp:' ', '#160':' ', '#xa0':' ', deg:'°', '#176':'°', '#xb0':'°', lt:'<', gt:'>', amp:'&', quot:'"', apos:"'"};
    // Record positions in the *unmodified* HTML. Inline tags never introduce whitespace.
    function scan(html) {
        // The legacy question splitter can leave an open tag fragment at
        // the end (e.g. the next paragraph's <b). It is not source text.
        html = html.replace(/<\/?[a-z][^<>]*$/i, '');
        let text = '', start = [], end = [];
        const put = (s, a, b) => { text += s; start.push(a); end.push(b); };
        const tags = /<\/?[a-z][^>]*>|<!--[\s\S]*?-->/iy;
        for (let i = 0; i < html.length;) {
            tags.lastIndex = i;
            const tag = tags.exec(html);
            if (tag) {
                if (/^<\/?(?:p|div|li|ul|ol|br|tr|td|th|h[1-6])\b/i.test(tag[0])) put('\n', i, tags.lastIndex);
                i = tags.lastIndex; continue;
            }
            entity.lastIndex = i;
            const e = entity.exec(html);
            if (e) { put(decoded[e[0].slice(1,-1).toLowerCase()], i, entity.lastIndex); i = entity.lastIndex; continue; }
            put(html[i], i, i + 1); i++;
        }
        return {text, start, end};
    }
    function sectionBounds(html) {
        const v=scan(html);
        const bounds={p2:-1,p3:-1};
        let previous=1;
        for (const m of v.text.matchAll(/(?:^|\n)[ \t]*PH(?:ẦN|AN)[ \t]*(III|II|I|[123])(?=\b|[.:])/gi)) {
            const part={I:1,II:2,III:3,"1":1,"2":2,"3":3}[m[1].toUpperCase()];
            if (part===1 && previous===1) continue;
            if (part<=previous) throw new Error('Tiêu đề phần bị lặp hoặc không đúng thứ tự.');
            previous=part;
            bounds[part===2?'p2':'p3']=v.start[m.index];
        }
        return bounds;
    }
    function questionMarkers(html) {
        const v=scan(html), markers=[];
        const re=/(?:^|\n)[ \t]*(?:\[(NB|TH|VD|VDC)\]\s*)?(?:(#?[ \t]*(?:Câu|Bài)\s*\d+\s*[:.\-])|(#))/gi;
        for (const m of v.text.matchAll(re)) {
            const full=m[0].trim();
            const index=v.start[m.index];
            const end=v.end[m.index+m[0].length-1];
            markers.push({index,length:end-index,full,mucDo:m[1]?.toUpperCase()||'NB',markerRaw:m[2]||m[3]});
        }
        return markers;
    }
    function cleanText(html) {
        // Keep the actual entities and mathematical superscripts/subscripts; drop
        // answer-marking decoration, not the visible content. Image tokens survive.
        return String(html || '').replace(/<\/?[a-z][^<>]*$/i, '').replace(/<\/?(?:p|div|li|ul|ol|br|tr|td|th)\b[^>]*>/gi, ' ')
            .replace(/<(?!\/?(?:sup|sub)\b)[a-z/!][^>]*>/gi, '')
            .replace(/&nbsp;|&#160;|&#xA0;/gi, ' ').replace(/\s+/g,' ').trim();
    }
    function stripLevels(html) {
        const gap = '(?:\\s|&nbsp;|<\\/?(?:b|strong|i|em|u|span|font|sup|sub)\\b[^>]*>)*';
        const label = '\\[' + gap + '(?:N' + gap + 'B|T' + gap + 'H|V' + gap + 'D(?:' + gap + 'C)?)' + gap + '\\]';
        let result = String(html || '').replace(new RegExp(label,'gi'), '');
        let prior;
        do { prior = result; result = result.replace(/<(b|strong|u|i|em|span|font|p|div)\b[^>]*>(?:\s|&nbsp;|<br\s*\/?>)*<\/\1>/gi,''); } while (prior !== result);
        return result.replace(/^(?:\s*<\/(?:b|strong|u|i|em|span|font)>)+/gi, '');
    }
    function protectTables(html) {
        const blocks = [];
        let prefix = 'DAMSAN_TABLE_';
        while (html.includes('[['+prefix)) prefix += '_';
        let depth = 0, begin = 0, last = 0, out = '';
        for (const m of html.matchAll(/<\/?table\b[^>]*>/gi)) {
            if (/^<\//.test(m[0])) {
                if (depth && --depth === 0) {
                    out += html.slice(last, begin) + '[['+prefix+blocks.length+']]';
                    last = m.index+m[0].length; blocks.push(html.slice(begin,last));
                }
            } else { if (depth++ === 0) begin = m.index; }
        }
        if (depth) throw new Error('Bảng trong đề không hoàn chỉnh.');
        return {html:out+html.slice(last), restore:s=>String(s||'').replace(new RegExp('\\[\\['+prefix+'(\\d+)\\]\\]','g'),(m,n)=>blocks[Number(n)]??m)};
    }
    function answerBoundary(html, view) {
        const re = /(?:^|\s)(Đáp\s*(?:án|số)\s*[:.])/giu;
        const found = [...view.text.matchAll(re)].map(m => {
            const pos = m.index + m[0].length - m[1].length;
            return {pos, after: pos+m[1].length, block: !view.text.slice(view.text.lastIndexOf('\n',pos-1)+1,pos).trim()};
        });
        const structural = found.filter(m=>m.block);
        const candidates = structural.length ? structural : found;
        if (candidates.length > 1) throw new Error('Có nhiều dòng đáp án, không xác định được đáp án duy nhất.');
        const m = candidates[0];
        if (!m) return null;
        return {rawStart:view.start[m.pos], value:view.text.slice(m.after).trim()};
    }
    function styled(raw) {
        return stylePattern.test(raw);
    }
    function splitOptions(html, part, detectStyled) {
        if (part === '2') html = stripLevels(html);
        const v = scan(html), ans = answerBoundary(html,v);
        const stop = ans ? v.start.indexOf(ans.rawStart) : v.text.length;
        const body = v.text.slice(0,stop);
        const markers = [];
        // Structural boundaries outrank inline punctuation. Never manufacture a
        // delimiter inside content (16°B), P(A), abbreviations, etc.).
        for (const m of body.matchAll(/(?:^|\s)([A-D])\s*[.)/:]/gi)) {
            const pos = m.index + m[0].indexOf(m[1]);
            const line = body.slice(body.lastIndexOf('\n',pos-1)+1,pos);
            const block = !line.trim();
            if (!block) {
                const prev = body.slice(0,pos).trimEnd();
                if (/[°º(]$/.test(prev)) continue;
                // Ignore candidates inside parentheses, e.g. "(chọn phương án B)".
                const tail = prev.slice(Math.max(0,prev.lastIndexOf('\n')+1));
                if ((tail.match(/\(/g)||[]).length > (tail.match(/\)/g)||[]).length) continue;
            }
            markers.push({letter:m[1].toUpperCase(),pos,after:m.index+m[0].length,block});
        }
        // Recover a Word automatic ordered list only when it is the single
        // four-item list at the end of the question and an explicit answer
        // follows. Never reinterpret an arbitrary bullet list or table.
        if (!markers.length && ans) {
            const beforeAnswer=html.slice(0,ans.rawStart);
            const lists=[...beforeAnswer.matchAll(/<ol\b[^>]*>([\s\S]*?)<\/ol>/gi)];
            if (lists.length===1) {
                const list=lists[0];
                const items=[...list[1].matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)];
                const trailing=beforeAnswer.slice(list.index+list[0].length);
                if (items.length===4 && !/<(?:ol|ul)\b/i.test(list[1]) && !scan(trailing).text.trim()) {
                    let i=0;
                    const labelled=list[0].replace(/<li\b[^>]*>/gi,tag=>tag+LETTERS[i++]+'. ');
                    return splitOptions(html.slice(0,list.index)+labelled+html.slice(list.index+list[0].length),part,detectStyled);
                }
            }
        }
        const structural = markers.filter(m=>m.block);
        const ordered = ms=>ms.map(m=>m.letter).join('')==='ABCD';
        let chosen;
        if (ordered(structural)) chosen = structural;
        else if (ordered(markers)) chosen = markers;
        else throw new Error('Không tách được đúng một dãy phương án A–D theo thứ tự. Kiểm tra dấu đầu dòng.');
        const chunks = chosen.map((m,i)=>{
            const next = chosen[i+1];
            // Include styling preceding the label on the same line, and exclude
            // opening formatting belonging to the following option.
            const begin = v.end[m.after-1];
            const limit = next ? v.start[next.pos] : (ans ? ans.rawStart : html.length);
            const rawMarkup = html.slice(begin,limit);
            const raw = rawMarkup.replace(/(?:\s|<(?!\/(?:sup|sub)\b)[^>]+>)*$/i,'');
            // Styling on the label itself, not an unrelated tag in the stem.
            const labelStart = v.start[m.pos];
            const prefix = html.slice(0,labelStart);
            const breaks = [...prefix.matchAll(/<\/?(?:p|div|li|br)\b[^>]*>/gi)];
            const boundary = breaks.length ? breaks[breaks.length-1].index : 0;
            const beforeLabel = prefix.slice(boundary).replace(/^<\/?(?:p|div|li|br)\b[^>]*>/i,'');
            // Only a formatting wrapper immediately preceding the label can
            // mark it; a bold word elsewhere in the stem must not.
            const labelStyled = /^(?:\s|&nbsp;|<[^>]+>)*$/i.test(beforeLabel) && styled(beforeLabel);
            const rawTrim = rawMarkup.trim().replace(/^(?:\s*<\/(?:b|strong|u|i|em|span|font)>)+/i,'').trim();
            const wholeStyle = rawTrim.match(/^<(b|strong|u|span|font)\b[^>]*>([\s\S]*?)<\/\1>(?:\s|&nbsp;|<[^>]+>)*$/i);
            const contentStyled = !!wholeStyle && styled(wholeStyle[0].slice(0,wholeStyle[0].indexOf('>')+1));
            return {text:cleanText(raw), marked:labelStyled || contentStyled};
        });
        let key = '';
        if (ans) {
            if (part === '1' && /^[A-D]\.?$/i.test(ans.value)) key=ans.value[0].toUpperCase();
            if (part === '2' && /^[ĐS](?:\s*[-–—]\s*[ĐS]|\s+[ĐS]|[ĐS]){3}\.?$/i.test(ans.value)) key=ans.value.toUpperCase().match(/[ĐS]/g).join('-');
        } else if (detectStyled) {
            const marked=chunks.map((c,i)=>c.marked?LETTERS[i]:null).filter(Boolean);
            if (part==='1' && marked.length===1) key=marked[0];
            if (part==='2' && marked.length>0 && marked.length<4) key=chunks.map(c=>c.marked?'Đ':'S').join('-');
        }
        if (!key) throw new Error('Thiếu hoặc không xác định được đáp án hợp lệ.');
        const stem=html.slice(0,v.start[chosen[0].pos]).replace(/(?:\s|<(?:\/?p|\/?div|\/?b|\/?strong|\/?u|\/?span|\/?i|\/?em)\b[^>]*>)*$/i,'');
        return {stem, options:chunks.map(c=>c.text), key};
    }
    function splitShort(html, detectStyled = false) {
        const v=scan(html), ans=answerBoundary(html,v);
        if (ans && ans.value) return {stem:html.slice(0,ans.rawStart), key:"'"+ans.value.replace(/^'/,'')};
        // Legacy styled answer convention is safe only for a separate, fully
        // highlighted numeric paragraph, not arbitrary bold words in a stem.
        const last=html.match(/<p\b[^>]*>\s*(<(?:b|strong|u|span|font)\b[^>]*>[\s\S]*?<\/(?:b|strong|u|span|font)>)\s*<\/p>\s*(?:<[^>]+>\s*)*$/i);
        if (detectStyled && last && styled(last[1])) {
            const value=scan(last[1]).text.trim();
            if (/^[+-]?\d+(?:[.,]\d+)?$/.test(value)) return {stem:html.slice(0,last.index), key:"'"+value};
        }
        throw new Error('Phần III cần dòng đáp án rõ ràng.');
    }
    function meaningful(value) {
        const html=String(value??'');
        const t=scan(html).text.replace(/\s+/g,' ').trim();
        // A lone period or empty option is always invalid; mathematical symbols
        // (e.g. >, =, ∅) remain legitimate, as do image-only options.
        return (t!=='' && !/^\.+$/.test(t)) || /<img\b[^>]*\bsrc\s*=/i.test(html);
    }
    function validateQuestion(q, context='Câu hỏi') {
        const part=String(q.Phan??q.phan??'1');
        const stem=q.NoiDung??q.noi_dung;
        const key=String(q.DapAnDung??q.dap_an_dung??'').trim();
        if (!meaningful(stem)) throw new Error(context+': thiếu nội dung.');
        if (part==='1'||part==='2') {
            const choices=LETTERS.map(l=>q['DapAn'+l]??q[l]??q[l.toLowerCase()]);
            if (choices.some(x=>!meaningful(x))) throw new Error(context+': có phương án trống hoặc chỉ là dấu chấm.');
            if (part==='1' && new Set(choices.map(x=>String(x).trim())).size!==4) throw new Error(context+': phương án trùng nhau.');
            if (!(part==='1'?/^[A-D]$/:/^[ĐS](?:-[ĐS]){3}$/).test(key)) throw new Error(context+': đáp án không hợp lệ.');
        } else if (part==='3') {
            if (!meaningful(key.replace(/^'/,''))) throw new Error(context+': thiếu đáp án.');
        } else throw new Error(context+': phần không hợp lệ.');
        return q;
    }
    function validateExam(questions) {
        if (!Array.isArray(questions)||!questions.length) throw new Error('Đề thi không có câu hỏi.');
        questions.forEach((q,i)=>validateQuestion(q,'Mã '+(q.MaDe??q.ma_de??'gốc')+', câu '+(q.CauSo??i+1)));
    }
    function shuffleChoices(q, shuffle) {
        const part=String(q.Phan), original=String(q.DapAnDung).trim();
        const keys=part==='2'?original.split('-'):null;
        const options=LETTERS.map((id,i)=>({id,text:q['DapAn'+id],correct:part==='1'?id===original:keys[i]}));
        shuffle(options);
        if (new Set(options.map(o=>o.id)).size!==4) throw new Error('Mất định danh phương án khi trộn.');
        options.forEach((o,i)=>{q['DapAn'+LETTERS[i]]=o.text;});
        q.DapAnDung=part==='1'?LETTERS[options.findIndex(o=>o.correct)]:options.map(o=>o.correct).join('-');
        validateQuestion(q);
    }
    root.DamSanExamIntegrity={VERSION,stripLevels,protectTables,sectionBounds,questionMarkers,splitOptions,splitShort,validateQuestion,validateExam,shuffleChoices};
})(typeof window!=='undefined'?window:globalThis);

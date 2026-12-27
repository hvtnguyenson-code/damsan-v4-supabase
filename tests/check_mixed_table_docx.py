import zipfile
import xml.etree.ElementTree as ET
import sys
NS = {'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
# Inspect the real mixed DOCX produced by the V8 export path.
with zipfile.ZipFile(sys.argv[1]) as z:
    mixed = ET.fromstring(z.read('word/document.xml')).find('w:body', NS)
blocks = list(mixed)
def text_of(node):
    return ''.join(t.text or '' for t in node.findall('.//w:t', NS))
def alignment(node):
    jc = node.find('w:pPr/w:jc', NS)
    return None if jc is None else jc.attrib.get('{%s}val' % NS['w'])
data_tables = [(i, tbl) for i, tbl in enumerate(blocks)
               if tbl.tag == '{%s}tbl' % NS['w'] and 'Câu 9: không phải câu hỏi' in text_of(tbl)]
assert len(data_tables) == 3, 'expected 3 native data tables'
for i, table in data_tables:
    rows = table.findall('w:tr', NS)
    assert len(rows) == 3
    assert rows[0].find('w:tc/w:tcPr/w:vMerge', NS) is not None
    assert rows[1].find('w:tc/w:tcPr/w:vMerge', NS) is not None
    assert rows[0].findall('w:tc', NS)[1].find('w:tcPr/w:gridSpan', NS).attrib['{%s}val' % NS['w']] == '2'
    assert [text_of(c) for c in rows[2].findall('w:tc', NS)] == ['Câu 9: không phải câu hỏi', '1,25', '2,50']
    borders = table.find('w:tblPr/w:tblBorders', NS)
    assert borders is not None and borders.find('w:insideV', NS).attrib['{%s}val' % NS['w']] == 'single'
    assert alignment(blocks[i-2]) == 'center' and 'TÊN BẢNG' in text_of(blocks[i-2])
    assert alignment(blocks[i-1]) == 'right' and 'Đơn vị:' in text_of(blocks[i-1])
    assert alignment(blocks[i+1]) == 'right' and 'Nguồn:' in text_of(blocks[i+1])
print('PASS mixed DOCX native tables, merged cells, exact numeric data and surrounding alignment')

# The reported 13-column table must be native Word AutoFit-to-window, not a
# fixed equal-width grid. Its preferred grid must fit precisely in A4 margins.
wide = next(t for t in blocks if t.tag == '{%s}tbl' % NS['w'] and 'Yên Thượng (sông Cả)' in text_of(t))
w = '{%s}' % NS['w']
grid = [int(c.attrib[w+'w']) for c in wide.findall('w:tblGrid/w:gridCol', NS)]
assert len(grid) == 13, grid
assert grid[0] > 1.8 * max(grid[1:]), 'text label column still too narrow: '+str(grid)
section = mixed.find('w:sectPr', NS)
pg = section.find('w:pgSz', NS)
margin = section.find('w:pgMar', NS)
printable = int(pg.attrib[w+'w']) - int(margin.attrib[w+'left']) - int(margin.attrib[w+'right'])
assert sum(grid) == printable, (grid, printable)
layout = wide.find('w:tblPr/w:tblLayout', NS)
assert layout.attrib[w+'type'] == 'autofit'
width = wide.find('w:tblPr/w:tblW', NS)
assert width.attrib[w+'type'] == 'pct' and width.attrib[w+'w'] in ('5000','100%'), width.attrib
assert 'Trạm/Tháng' in text_of(wide) and '6245' in text_of(wide) and '295' in text_of(wide)
for label in ('[NB]', '[TH]', '[VD]', '[VDC]'):
    assert label not in text_of(mixed), 'cognitive metadata leaked: '+label
print('PASS 13-column table uses native AutoFit and adaptive grid; level tags absent')

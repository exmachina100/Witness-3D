import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutSheet, fitScale, pageSvg, pageDxf, pagePdf, viewPage, scaleText, SHEET_VIEWS } from '../src/drawingSheet.js';

const rect = (w, h) => [{ points: [-w / 2, -h / 2, w / 2, -h / 2, w / 2, h / 2, -w / 2, h / 2, -w / 2, -h / 2] }];

test('views are perpendicular frames', () => {
  for (const v of Object.values(SHEET_VIEWS)) assert.equal(v.toward.reduce((s, c, i) => s + c * v.x[i], 0), 0);
});

test('auto scale picks the largest standard scale that fits', () => {
  assert.equal(fitScale({ a: rect(100, 50) }, [150, 100]), 1);
  assert.equal(fitScale({ a: rect(400, 50) }, [150, 100]), 1 / 5);
  assert.equal(fitScale({ a: rect(10, 5) }, [150, 100]), 10);
  assert.equal(scaleText(0.2), '1:5');
  assert.equal(scaleText(2), '2:1');
});

test('sheet: views placed, aligned, dimensioned, titled', () => {
  const views = { front: rect(120, 40), top: rect(120, 70), right: rect(70, 40), iso: rect(110, 90) };
  const page = layoutSheet(views, { sheet: 'A3', title: 'PEBBLE', date: '2026-12-11' });
  assert.equal(page.width, 420);
  assert.equal(page.scale, 1);
  const texts = page.texts.map(t => t.text);
  for (const t of ['FRONT', 'TOP', 'RIGHT', 'ISO', 'PEBBLE', '1:1', '3RD ANGLE', '120', '40', '70']) assert.ok(texts.includes(t), t);
  // Front and Top share x; Front and Right share y.
  const xs = (pg = page) => pg.lines.filter(l => l.style === 'visible' && l.points.length === 10).map(l => [Math.min(...l.points.filter((_, i) => i % 2 === 0)), Math.min(...l.points.filter((_, i) => i % 2))]);
  const [front, top, right] = xs();
  assert.ok(Math.abs(front[0] - top[0]) < 1e-9);
  assert.ok(Math.abs(front[1] - right[1]) < 1e-9);
  assert.ok(top[1] > front[1] && right[0] > front[0]);
  const first = layoutSheet(views, { projection: 'first' });
  const [f1, t1, r1] = xs(first);
  assert.ok(t1[1] < f1[1] && r1[0] < f1[0]);
});

test('writers: SVG, DXF and a well-formed PDF', () => {
  const page = layoutSheet({ front: rect(50, 20), top: rect(50, 30) }, { sheet: 'A4', title: 'A (B) \\ C' });
  assert.match(pageSvg(page), /<text[^>]*>FRONT<\/text>/);
  const dxf = pageDxf(page);
  assert.match(dxf, /\nTEXT\n/);
  assert.match(dxf, /\nEOF\n$/);
  const pdf = new TextDecoder('latin1').decode(pagePdf(page));
  assert.ok(pdf.startsWith('%PDF-1.4'));
  assert.match(pdf, /\(A \\\(B\\\) \\\\ C\) Tj/);
  const xref = Number(pdf.match(/startxref\n(\d+)/)[1]);
  assert.equal(pdf.slice(xref, xref + 4), 'xref');
  for (const m of pdf.matchAll(/(\d{10}) 00000 n/g)) assert.match(pdf.slice(Number(m[1])), /^\d+ 0 obj/);
  const v = viewPage([{ points: [10, 10, 30, 20] }]);
  assert.equal(v.width, 30);
});

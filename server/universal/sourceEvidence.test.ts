import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSourceEvidenceLines } from './sourceEvidence.ts';

test('timestamp-only lines become locators for following transcript lines', () => {
  const lines = buildSourceEvidenceLines('00:01:23\nBuy when price breaks the previous high.\n00:02:10\nExit when price closes below support.');
  assert.deepEqual(lines.map(line => line.locator), ['00:01:23', '00:02:10']);
  assert.equal(lines[0].text, 'Buy when price breaks the previous high.');
  assert.equal(lines[0].sourceLine, 2);
});

test('page and section headings are carried forward without being treated as trading rules', () => {
  const lines = buildSourceEvidenceLines('Page 12\nEnter after a bullish engulfing candle.\nSection 3.2\nMove stop to breakeven.');
  assert.deepEqual(lines.map(line => line.locator), ['Page 12', 'Section 3.2']);
  assert.equal(lines[1].text, 'Move stop to breakeven.');
});

test('explicit locators on a quote are retained and long lines keep their source line', () => {
  const quote = 'Page 7: ' + 'A setup is valid when price breaks the prior high. '.repeat(30);
  const lines = buildSourceEvidenceLines(quote);
  assert.ok(lines.length > 1);
  assert.ok(lines.every(line => line.locator === 'Page 7' && line.sourceLine === 1));
  assert.ok(lines.every(line => quote.includes(line.text)));
});

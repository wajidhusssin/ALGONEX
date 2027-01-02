import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSourceEvidenceLines } from './sourceEvidence.ts';

test('timestamp-only lines become locators for following transcript lines', () => {
  const { lines } = buildSourceEvidenceLines('00:01:23\nBuy when price breaks the previous high.\n00:02:10\nExit when price closes below support.');
  assert.deepEqual(lines.map(line => line.locator), ['00:01:23', '00:02:10']);
  assert.equal(lines[0].text, 'Buy when price breaks the previous high.');
  assert.equal(lines[0].sourceLine, 2);
});

test('page and section headings are carried forward without being treated as trading rules', () => {
  const { lines } = buildSourceEvidenceLines('Page 12\nEnter after a bullish engulfing candle.\nSection 3.2\nMove stop to breakeven.');
  assert.deepEqual(lines.map(line => line.locator), ['Page 12', 'Section 3.2']);
  assert.equal(lines[1].text, 'Move stop to breakeven.');
});

test('DOCX paragraph headings are carried forward without becoming rule text', () => {
  const { lines } = buildSourceEvidenceLines('Paragraph 1\nUse a bullish close above the prior high.\nParagraph 2\nMove the stop below the latest swing low.');
  assert.deepEqual(lines.map(line => line.locator), ['Paragraph 1', 'Paragraph 2']);
  assert.equal(lines[0].text, 'Use a bullish close above the prior high.');
  assert.equal(lines[1].sourceLine, 4);
});

test('explicit locators on a quote are retained and long lines keep their source line', () => {
  const quote = 'Page 7: ' + 'A setup is valid when price breaks the prior high. '.repeat(30);
  const { lines } = buildSourceEvidenceLines(quote);
  assert.ok(lines.length > 1);
  assert.ok(lines.every(line => line.locator === 'Page 7' && line.sourceLine === 1));
  assert.ok(lines.every(line => quote.includes(line.text)));
});

test('repeated quotations retain distinct page locators', () => {
  const { lines } = buildSourceEvidenceLines('Page 2\nWait for a close above resistance.\nPage 9\nWait for a close above resistance.');
  assert.deepEqual(lines.map(line => line.locator), ['Page 2', 'Page 9']);
  assert.equal(lines[0].text, lines[1].text);
});

test('source parsing reports when the 500-line evidence limit omits source text', () => {
  const source = Array.from({ length: 700 }, (_, index) => 'Rule line ' + (index + 1)).join('\n');
  const result = buildSourceEvidenceLines(source);
  assert.equal(result.lines.length, 500);
  assert.equal(result.truncated, true);
});

test('source parsing does not mark an input truncated when it fits the evidence limit', () => {
  const source = Array.from({ length: 500 }, (_, index) => 'Rule line ' + (index + 1)).join('\n');
  const result = buildSourceEvidenceLines(source);
  assert.equal(result.lines.length, 500);
  assert.equal(result.truncated, false);
});


test('fails closed for non-string source input without throwing', () => {
  for (const source of [null, undefined, [], {}, 42, true]) {
    assert.deepEqual(buildSourceEvidenceLines(source), { lines: [], truncated: false });
  }
});

test('supports classic Mac carriage-return line endings', () => {
  const { lines } = buildSourceEvidenceLines('Page 4\\rEnter after a bullish close.\\rPage 5\\rMove stop below support.');
  assert.deepEqual(lines.map(line => line.locator), ['Page 4', 'Page 5']);
  assert.equal(lines[1].text, 'Move stop below support.');
});

test('caps extremely large source text and reports truncation', () => {
  const source = 'A'.repeat(2_000_001);
  const result = buildSourceEvidenceLines(source);
  assert.equal(result.truncated, true);
  assert.equal(result.lines.length, 1);
  assert.equal(result.lines[0].text.length, 2_000_000);
});

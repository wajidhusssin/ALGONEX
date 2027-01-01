import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSubtitleText } from './subtitleText.ts';

test('parses WebVTT cues and preserves start timestamps', () => {
  const result = parseSubtitleText('WEBVTT\\n\\n00:00:01.200 --> 00:00:03.400 align:start\\nBuy after the candle closes.\\n\\n00:00:04.000 --> 00:00:06.000\\nMove stop below the swing low.');
  assert.equal(result, '00:00:01\\nBuy after the candle closes.\\n00:00:04\\nMove stop below the swing low.');
});

test('parses SRT cues and removes cue numbering and markup', () => {
  const result = parseSubtitleText('1\\n00:01:02,500 --> 00:01:05,000\\n<i>Enter</i> above resistance.\\n\\n2\\n00:01:06,000 --> 00:01:08,000\\nExit below support.');
  assert.equal(result, '00:01:02\\nEnter above resistance.\\n00:01:06\\nExit below support.');
});

test('ignores WebVTT metadata blocks and rejects files without timed cues', () => {
  const result = parseSubtitleText('WEBVTT\\n\\nNOTE generated captions\\nignore this\\n\\n00:00:01.000 --> 00:00:02.000\\nA valid caption.');
  assert.equal(result, '00:00:01\\nA valid caption.');
  assert.throws(() => parseSubtitleText('This is not a subtitle file.'), /No timestamped subtitle cues/);
});

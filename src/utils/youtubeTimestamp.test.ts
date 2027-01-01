import test from 'node:test';
import assert from 'node:assert/strict';
import { youtubeTimestampUrl } from './youtubeTimestamp.ts';

test('creates timestamp links for standard and short YouTube URLs', () => {
  assert.equal(youtubeTimestampUrl('https://www.youtube.com/watch?v=abcDEF12345', '01:02'), 'https://www.youtube.com/watch?v=abcDEF12345&t=62s');
  assert.equal(youtubeTimestampUrl('https://youtu.be/abcDEF12345', '00:01:02'), 'https://www.youtube.com/watch?v=abcDEF12345&t=62s');
});

test('supports Shorts, live, embed and mobile YouTube URL forms', () => {
  for (const url of ['https://youtube.com/shorts/abcDEF12345','https://youtube.com/live/abcDEF12345','https://youtube.com/embed/abcDEF12345','https://m.youtube.com/watch?v=abcDEF12345']) {
    assert.equal(youtubeTimestampUrl(url, '00:00:09'), 'https://www.youtube.com/watch?v=abcDEF12345&t=9s');
  }
});

test('rejects malformed timestamps, invalid video IDs and non-YouTube hosts', () => {
  assert.equal(youtubeTimestampUrl('https://youtube.com/watch?v=abcDEF12345', 'not-a-time'), null);
  assert.equal(youtubeTimestampUrl('https://youtube.com/watch?v=bad', '00:10'), null);
  assert.equal(youtubeTimestampUrl('https://youtube.com.evil.example/watch?v=abcDEF12345', '00:10'), null);
  assert.equal(youtubeTimestampUrl('https://example.com/watch?v=abcDEF12345', '00:10'), null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidYouTubeVideoUrl } from './youtubeSourceUrl.ts';

test('accepts supported YouTube video URL formats', () => {
  for (const url of [
    'https://www.youtube.com/watch?v=Abc_1234567',
    'https://youtu.be/Abc_1234567',
    'https://youtube.com/shorts/Abc_1234567',
    'https://m.youtube.com/live/Abc_1234567',
    'https://www.youtube.com/embed/Abc_1234567'
  ]) assert.equal(isValidYouTubeVideoUrl(url), true, url);
});

test('rejects host lookalikes, invalid video paths and malformed URLs', () => {
  for (const url of [
    'https://youtube.com.evil.example/watch?v=Abc_1234567',
    'https://evil-youtube.com/watch?v=Abc_1234567',
    'https://youtube.com/',
    'https://youtube.com/watch',
    'https://youtube.com/watch?v=short',
    'https://youtu.be/',
    'javascript:alert(1)',
    'https://user:pass@youtube.com/watch?v=Abc_1234567',
    'not a url'
  ]) assert.equal(isValidYouTubeVideoUrl(url), false, url);
});

test('rejects non-string and oversized inputs', () => {
  assert.equal(isValidYouTubeVideoUrl(null), false);
  assert.equal(isValidYouTubeVideoUrl(42), false);
  assert.equal(isValidYouTubeVideoUrl('https://youtube.com/watch?v=Abc_1234567' + 'x'.repeat(2050)), false);
});

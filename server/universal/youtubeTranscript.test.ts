import test from 'node:test';
import assert from 'node:assert/strict';
import { parseYouTubeCaptionTracks, parseYouTubeJson3Transcript, fetchYouTubeTranscript } from './youtubeTranscript.ts';

test('extracts caption tracks from embedded player JSON without losing escaped URL parameters',()=>{
  const html='<script>{"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[{"baseUrl":"https://www.youtube.com/api/timedtext?v=abc\\u0026lang=en","languageCode":"en","kind":"asr"}]}}}</script>';
  const tracks=parseYouTubeCaptionTracks(html);
  assert.equal(tracks.length,1);
  assert.equal(tracks[0].languageCode,'en');
  assert.ok(tracks[0].baseUrl.includes('&lang=en'));
});

test('preserves caption timestamps and transcript wording from JSON3 events',()=>{
  const rows=parseYouTubeJson3Transcript({events:[
    {tStartMs:65000,segs:[{utf8:'Break above '},{utf8:'the prior high.'}]},
    {tStartMs:3661000,segs:[{utf8:'Move stop to breakeven.'}]}
  ]});
  assert.deepEqual(rows,[{timestamp:'01:05',text:'Break above the prior high.'},{timestamp:'01:01:01',text:'Move stop to breakeven.'}]);
});

test('rejects invalid or non-YouTube URLs before any network request',async()=>{
  let called=false;
  await assert.rejects(fetchYouTubeTranscript('https://example.com/watch?v=abcdefgh',async()=>{called=true;throw new Error('must not fetch');}));
  assert.equal(called,false);
});

test('reports unavailable public captions instead of inventing transcript text',async()=>{
  const fetcher=async (url:string) => new Response('<html><title>Video - YouTube</title></html>',{status:200,headers:{'content-type':'text/html'}}) as Response;
  await assert.rejects(fetchYouTubeTranscript('https://youtu.be/abcdefgh',fetcher),/no publicly accessible captions/);
});

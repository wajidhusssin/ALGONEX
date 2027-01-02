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

test('rejects non-HTTPS caption URLs before fetching them', async () => {
  const html = '<script>{"captionTracks":[{"baseUrl":"http://www.youtube.com/api/timedtext?lang=en","languageCode":"en"}]}</script>';
  let calls = 0;
  const fetcher = async (url: string) => {
    calls++;
    return new Response(html, { status: 200 }) as Response;
  };
  await assert.rejects(fetchYouTubeTranscript('https://youtu.be/abcdefgh', fetcher), /outside its allowed domain/);
  assert.equal(calls, 1);
});

test('stops reading a streamed caption response as soon as its byte limit is exceeded', async () => {
  const html = '<script>{"captionTracks":[{"baseUrl":"https://www.youtube.com/api/timedtext?lang=en","languageCode":"en"}]}</script>';
  let cancelled = false;
  let calls = 0;
  const fetcher = async () => {
    calls++;
    if (calls === 1) return new Response(html, { status: 200 }) as Response;
    let emitted = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (emitted === 0) controller.enqueue(new Uint8Array(2 * 1024 * 1024));
        else if (emitted === 1) controller.enqueue(new Uint8Array(1024 * 1024 + 1));
        else controller.close();
        emitted++;
      },
      cancel() { cancelled = true; }
    });
    return new Response(body, { status: 200 }) as Response;
  };
  await assert.rejects(fetchYouTubeTranscript('https://youtu.be/abcdefgh', fetcher), /safe download limit/);
  assert.equal(calls, 2);
  assert.equal(cancelled, true);
});

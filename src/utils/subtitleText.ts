export function parseSubtitleText(source: string): string {
  const normalized = source.replace(/^\\uFEFF/, '').replace(/\\r/g, '');
  const lines = normalized.split('\\n');
  const cues: string[] = [];
  let timestamp = '';
  let text: string[] = [];
  let skipBlock = false;

  const flush = () => {
    const caption = text.join(' ').replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').trim();
    if (timestamp && caption) cues.push(timestamp + '\\n' + caption);
    timestamp = '';
    text = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flush();
      skipBlock = false;
      continue;
    }
    if (/^(WEBVTT|NOTE(?:\\s|$)|STYLE$|REGION$)/i.test(line)) {
      flush();
      skipBlock = true;
      continue;
    }
    if (skipBlock) continue;

    const match = line.match(/^(\\d{1,2}:\\d{2}(?::\\d{2})?[.,]\\d{1,3})\\s+-->\\s+\\d{1,2}:\\d{2}(?::\\d{2})?[.,]\\d{1,3}/);
    if (match) {
      flush();
      timestamp = match[1].replace(',', '.').replace(/\\.\\d+$/, '');
      continue;
    }
    if (/^\\d+$/.test(line) && !timestamp) continue;
    if (timestamp) text.push(line);
  }
  flush();
  if (!cues.length) throw new Error('No timestamped subtitle cues were found in this VTT/SRT file.');
  return cues.join('\\n');
}

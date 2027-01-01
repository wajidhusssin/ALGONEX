export const youtubeTimestampUrl = (videoUrl: string, locator: string): string | null => {
  const match = locator.match(/^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})(?:\.(\d+))?$/);
  if (!match) return null;
  try {
    const url = new URL(videoUrl);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (!['youtube.com', 'm.youtube.com', 'youtu.be'].includes(host)) return null;
    const parts = url.pathname.split('/').filter(Boolean);
    const id = host === 'youtu.be'
      ? parts[0]
      : url.searchParams.get('v') || (['shorts', 'live', 'embed', 'v'].includes(parts[0] || '') ? parts[1] : null);
    if (!id || !/^[A-Za-z0-9_-]{6,20}$/.test(id)) return null;
    const seconds = Number(match[1] || 0) * 3600 + Number(match[2]) * 60 + Number(match[3]);
    return 'https://www.youtube.com/watch?v=' + encodeURIComponent(id) + '&t=' + seconds + 's';
  } catch {
    return null;
  }
};

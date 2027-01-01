export const isValidYouTubeVideoUrl = (value: unknown): value is string => {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return false;
    const host = url.hostname.toLowerCase().replace(/^www\\./, '');
    if (!['youtube.com', 'm.youtube.com', 'youtu.be'].includes(host)) return false;
    const parts = url.pathname.split('/').filter(Boolean);
    const id = host === 'youtu.be'
      ? parts[0]
      : url.searchParams.get('v') || (['shorts', 'live', 'embed', 'v'].includes(parts[0] || '') ? parts[1] : null);
    return typeof id === 'string' && /^[A-Za-z0-9_-]{6,20}$/.test(id);
  } catch {
    return false;
  }
};

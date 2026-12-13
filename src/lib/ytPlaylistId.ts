/** The playlist id in a YouTube or YouTube Music link (or the bare id), else null. */
export function youtubePlaylistId(input: string): string | null {
  const raw = input.trim();
  if (/^(PL|OLAK5uy_|VLPL|FL|UU|RDCLAK)[\w-]{10,}$/.test(raw)) return raw;
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!/(^|\.)(youtube\.com|youtu\.be)$/i.test(url.hostname)) return null;
    return url.searchParams.get('list');
  } catch {
    return null;
  }
}

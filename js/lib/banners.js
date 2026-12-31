// Saved histories keep the banner address of their day, and the older ones point to the official site,
// which no longer serves them here. Show the song's banner of today instead.
export function withCurrentBanners(rows, catalog) {
  const banners = new Map(catalog.map((row) => [row.song_id, row.banner_url]));
  return (rows || []).map((row) => ({
    ...row,
    banner_url: banners.get(row.song_id) || (String(row.banner_url || "").startsWith("http") ? "" : row.banner_url),
  }));
}

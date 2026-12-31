// Text matching shared by the song list and the user list.
// NFKC folds full-width/half-width forms; katakana is folded to hiragana so that
// either spelling finds the same song.
export function foldText(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u30a1-\u30f6]/g, char => String.fromCharCode(char.charCodeAt(0) - 0x60));
}

// Words separated by spaces (full-width included) must all be present, in any order.
export function createMatcher(query) {
  const words = foldText(query).split(/\s+/).filter(Boolean);
  return foldedText => words.every(word => foldedText.includes(word));
}

const foldedSongs = new WeakMap();

// Rows are replaced, never edited, when scores reload, so the text can be cached per row.
export function songSearchText(row) {
  let text = foldedSongs.get(row);
  if (text === undefined) {
    text = foldText(`${row.genre} ${row.title} ${row.artist}`);
    foldedSongs.set(row, text);
  }
  return text;
}

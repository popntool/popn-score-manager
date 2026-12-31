const RANKED_FIELDS = new Set(["pop_class", "official_popn_class", "highest_clear_level"]);

// Rank among everyone in the list, highest first. Search and sort direction do not
// change it. Equal values share a rank; private or uncounted values get none.
export function rankUsers(rows, field) {
  const ranks = new Map();
  if (!RANKED_FIELDS.has(field)) return ranks;
  const ranked = rows
    .filter(row => row[field] != null && Number(row[field]) > 0)
    .sort((a, b) => Number(b[field]) - Number(a[field]));
  ranked.forEach((row, index) => {
    const previous = ranked[index - 1];
    const tied = previous && Number(previous[field]) === Number(row[field]);
    ranks.set(row.user_id, tied ? ranks.get(previous.user_id) : index + 1);
  });
  return ranks;
}

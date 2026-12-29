/** Formatted text as one plain line. */
export function plainText(value: string) {
  return value.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^\s*(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, "").replace(/\*+|~~|`+|(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}_])/gu, "").replace(/\s+/g, " ").trim();
}

/** The start of a text, or the part around a word, in at most about 140 characters. */
export function excerpt(value: string, word = "") {
  const plain = plainText(value);
  const found = plain.toLowerCase().indexOf(word.toLowerCase());
  const start = found < 40 ? 0 : plain.lastIndexOf(" ", found - 30) + 1;
  return `${start ? "…" : ""}${plain.slice(start, start + 140)}${plain.length > start + 140 ? "…" : ""}`;
}

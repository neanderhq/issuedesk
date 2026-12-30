import { wordsOf } from "./markdown";

/** Formatted text as one plain line. */
export function plainText(value: string) {
  return wordsOf(value).replace(/\s+/g, " ").trim();
}

/** The start of a text, or the part around a word, in at most about 140 characters. */
export function excerpt(value: string, word = "") {
  const plain = plainText(value);
  const found = plain.toLowerCase().indexOf(word.toLowerCase());
  const start = found < 40 ? 0 : plain.lastIndexOf(" ", found - 30) + 1;
  return `${start ? "…" : ""}${plain.slice(start, start + 140)}${plain.length > start + 140 ? "…" : ""}`;
}

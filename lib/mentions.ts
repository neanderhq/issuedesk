export type NamedMember = { userId: string; name: string | null };

const isWord = (character: string | undefined) => character !== undefined && /[\p{L}\p{N}_]/u.test(character);

/** The people a text names with @ and their full name. "@Ann Lee" is Ann Lee, not also Ann. */
export function mentionedMembers(text: string, members: NamedMember[]) {
  const named = members.flatMap(({ userId, name }) => name?.trim() ? [{ userId, name: name.trim().toLowerCase() }] : []).sort((a, b) => b.name.length - a.name.length);
  const lower = text.toLowerCase();
  const found = new Set<string>();
  for (let at = lower.indexOf("@"); at >= 0; at = lower.indexOf("@", at + 1)) {
    if (isWord(lower[at - 1])) continue;
    const match = named.find(({ name }) => lower.startsWith(name, at + 1) && !isWord(lower[at + 1 + name.length]));
    if (match) for (const { userId, name } of named) if (name === match.name) found.add(userId);
  }
  return [...found];
}

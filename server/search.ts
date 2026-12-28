import { and, asc, desc, eq, exists, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "./db";
import { jsonError, type requireWorkspaceAccess } from "./http";
import { comments, issues, projects } from "./schema";

type Access = Extract<Awaited<ReturnType<typeof requireWorkspaceAccess>>, { membership: unknown }>;
const limit = 20;
const querySchema = z.string().trim().min(1).max(200).refine((value) => !/[\u0000-\u001f\u007f-\u009f]/.test(value));

const wordsOf = (query: string) => [...new Set(query.trim().toLowerCase().split(/\s+/).filter(Boolean))].slice(0, 8);
const containing = (word: string) => `%${word.replace(/[\\%_]/g, "\\$&")}%`;
const identifierSql = (prefix: string) => sql`(${prefix}::text || '-' || ${issues.issueNumber}::text)`;

/** Every word has to be somewhere on the issue: in its number, title, description or comments. */
export function issueMatches(query: string, issueKeyPrefix: string): SQL | undefined {
  return and(...wordsOf(query).map((word) => or(
    ilike(issues.title, containing(word)),
    ilike(issues.description, containing(word)),
    ilike(identifierSql(issueKeyPrefix), containing(word)),
    exists(getDb().select({ id: comments.id }).from(comments).where(and(eq(comments.issueId, issues.id), isNull(comments.deletedAt), ilike(comments.body, containing(word))))),
  )));
}

/** A line of the text around the word that was found, as plain text. */
function excerpt(text: string, word: string) {
  const plain = text.replace(/[*_`#>~]+/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\s+/g, " ").trim();
  const found = plain.toLowerCase().indexOf(word);
  const start = found < 40 ? 0 : plain.lastIndexOf(" ", found - 30) + 1;
  return `${start ? "…" : ""}${plain.slice(start, start + 140)}${plain.length > start + 140 ? "…" : ""}`;
}

/** The search that is open to everyone everywhere. It names issues and projects, not every detail of them. */
export async function searchRoute(request: Request, access: Access) {
  if (request.method !== "GET") return jsonError("Method not allowed", 405);
  const parsed = querySchema.safeParse(new URL(request.url).searchParams.get("q") ?? "");
  if (!parsed.success) return jsonError("Type what to look for, up to 200 characters.", 400);
  const query = parsed.data;
  const { workspaceId, issueKeyPrefix } = access.membership;
  const words = wordsOf(query);
  const database = getDb();

  // "12", "#12" and "ID-12" name one issue. It comes first.
  const typed = /^(?:#|([A-Z][A-Z0-9]*)-)?([1-9]\d{0,8})$/i.exec(query);
  const number = typed && (!typed[1] || typed[1].toLowerCase() === issueKeyPrefix.toLowerCase()) ? Number(typed[2]) : 0;
  const inTitle = and(...words.map((word) => or(ilike(issues.title, containing(word)), ilike(identifierSql(issueKeyPrefix), containing(word)))));
  const rank = sql<number>`case when ${issues.issueNumber} = ${number} then 0 when ${inTitle} then 1 else 2 end`;

  const [issueRows, projectRows] = await Promise.all([
    database.select({ id: issues.id, issueNumber: issues.issueNumber, title: issues.title, description: issues.description, status: issues.status, archivedAt: issues.archivedAt, rank })
      .from(issues).where(and(eq(issues.workspaceId, workspaceId), isNull(issues.deletedAt), or(eq(issues.issueNumber, number), issueMatches(query, issueKeyPrefix))))
      .orderBy(sql`${issues.issueNumber} = ${number} desc`, sql`${issues.archivedAt} is not null`, rank, desc(issues.updatedAt), desc(issues.issueNumber)).limit(limit + 1),
    database.select({ id: projects.id, name: projects.name, archivedAt: projects.archivedAt })
      .from(projects).where(and(eq(projects.workspaceId, workspaceId), ...words.map((word) => ilike(projects.name, containing(word)))))
      .orderBy(sql`${projects.archivedAt} is not null`, asc(projects.name)).limit(limit + 1),
  ]);
  const shown = issueRows.slice(0, limit);

  // Say where a word was found when the title does not have it.
  const missing = new Map(shown.map((issue) => [issue.id, issue.issueNumber === number ? undefined : words.find((word) => !`${issueKeyPrefix}-${issue.issueNumber} ${issue.title}`.toLowerCase().includes(word))]));
  const inComments = shown.filter((issue) => { const word = missing.get(issue.id); return word && !issue.description.toLowerCase().includes(word); }).map(({ id }) => id);
  const found = inComments.length ? await database.select({ issueId: comments.issueId, body: comments.body }).from(comments)
    .where(and(inArray(comments.issueId, inComments), isNull(comments.deletedAt), or(...words.map((word) => ilike(comments.body, containing(word)))))).orderBy(desc(comments.createdAt)) : [];
  return Response.json({
    issues: shown.map(({ issueNumber, description, archivedAt, rank: _rank, ...issue }) => {
      const word = missing.get(issue.id);
      const comment = word && found.find((item) => item.issueId === issue.id && item.body.toLowerCase().includes(word));
      const match = !word ? null : comment ? { in: "comment", text: excerpt(comment.body, word) } : { in: "description", text: excerpt(description, word) };
      return { ...issue, identifier: `${issueKeyPrefix}-${issueNumber}`, archived: archivedAt !== null, match };
    }),
    projects: projectRows.slice(0, limit).map(({ archivedAt, ...project }) => ({ ...project, archived: archivedAt !== null })),
    more: issueRows.length > limit || projectRows.length > limit,
  });
}

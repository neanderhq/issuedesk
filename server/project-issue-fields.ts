import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb, lockWorkspace } from "./db";
import { jsonError, type requireWorkspaceAccess, validateMutationAndParse } from "./http";
import { issueFieldValues, issues, projectIssueFieldOptions, projectIssueFields, projects } from "./schema";
import { textInput } from "./validation";

type Access = Extract<Awaited<ReturnType<typeof requireWorkspaceAccess>>, { membership: unknown }>;
const idSchema = z.uuid().toLowerCase();
const nameSchema = textInput(80).min(1, "Enter a name");
const createSchema = z.object({
  name: nameSchema,
  options: z.array(nameSchema).min(1).max(30).refine(
    (names) => new Set(names.map((name) => name.toLowerCase())).size === names.length,
    "Choice names must be unique",
  ),
}).strict();
const retireSchema = z.object({ optionId: idSchema }).strict();
const selectionSchema = z.object({
  version: z.number().int().positive(),
  fieldId: idSchema,
  optionId: idSchema.nullable(),
}).strict();

type Option = { id: string; name: string; retiredAt: Date | null };
type Field = {
  id: string; name: string; projectId: string; projectName: string; readOnly: boolean;
  optionId: string | null; options: Option[];
};

async function readFields(workspaceId: string, projectIds: string[], issueId?: string) {
  if (!projectIds.length) return [];
  const rows = await getDb().select({
    id: projectIssueFields.id,
    name: projectIssueFields.name,
    projectId: projects.id,
    projectName: projects.name,
    archivedAt: projects.archivedAt,
    option: { id: projectIssueFieldOptions.id, name: projectIssueFieldOptions.name, retiredAt: projectIssueFieldOptions.retiredAt },
    optionId: issueFieldValues.optionId,
  }).from(projectIssueFields)
    .innerJoin(projects, eq(projects.id, projectIssueFields.projectId))
    .innerJoin(projectIssueFieldOptions, eq(projectIssueFieldOptions.fieldId, projectIssueFields.id))
    .leftJoin(issueFieldValues, issueId
      ? and(eq(issueFieldValues.fieldId, projectIssueFields.id), eq(issueFieldValues.issueId, issueId))
      : sql`false`)
    .where(and(eq(projects.workspaceId, workspaceId), inArray(projects.id, projectIds)))
    .orderBy(asc(projects.name), asc(projectIssueFields.name), asc(projectIssueFieldOptions.position));

  const fields = new Map<string, Field>();
  for (const row of rows) {
    const field = fields.get(row.id);
    if (field) {
      field.options.push(row.option);
    } else {
      fields.set(row.id, {
        id: row.id, name: row.name, projectId: row.projectId, projectName: row.projectName,
        readOnly: Boolean(row.archivedAt), optionId: row.optionId, options: [row.option],
      });
    }
  }
  return [...fields.values()];
}

export async function projectIssueFieldsRoute(request: Request, access: Access, rawProjectId: string, rawFieldId?: string) {
  const projectId = idSchema.safeParse(rawProjectId);
  const fieldId = rawFieldId === undefined ? undefined : idSchema.safeParse(rawFieldId);
  if (!projectId.success || fieldId?.success === false) return jsonError("Invalid project or field id", 400);

  const workspaceId = access.membership.workspaceId;
  const database = getDb();
  const scope = and(eq(projects.id, projectId.data), eq(projects.workspaceId, workspaceId));
  if (request.method === "GET" && !fieldId) {
    const [project] = await database.select({ id: projects.id, archivedAt: projects.archivedAt }).from(projects).where(scope).limit(1);
    if (!project) return jsonError("Project not found", 404);
    return Response.json({
      fields: await readFields(workspaceId, [project.id]),
      canManageFields: access.membership.role === "Admin" && !project.archivedAt,
    });
  }
  if (access.membership.role !== "Admin") return jsonError("Only an Admin can configure project issue fields", 403);

  if (request.method === "POST" && !fieldId) {
    const parsed = await validateMutationAndParse(request, createSchema);
    if ("response" in parsed) return parsed.response;
    return database.transaction(async (transaction) => {
      await lockWorkspace(transaction, workspaceId);
      const [project] = await transaction.select().from(projects).where(scope).for("update").limit(1);
      if (!project) return jsonError("Project not found", 404);
      if (project.archivedAt) return jsonError("Archived projects are read-only", 400);
      const [field] = await transaction.insert(projectIssueFields)
        .values({ projectId: project.id, name: parsed.data.name }).onConflictDoNothing().returning();
      if (!field) return jsonError("A project field already has this name", 409);

      const options = await transaction.insert(projectIssueFieldOptions)
        .values(parsed.data.options.map((name, position) => ({ fieldId: field.id, name, position })))
        .returning({ id: projectIssueFieldOptions.id, name: projectIssueFieldOptions.name, retiredAt: projectIssueFieldOptions.retiredAt });
      await transaction.update(projects).set({ version: project.version + 1 }).where(scope);
      return Response.json({ ...field, options }, { status: 201 });
    });
  }
  if (request.method === "PATCH" && fieldId?.success) {
    const parsed = await validateMutationAndParse(request, retireSchema);
    if ("response" in parsed) return parsed.response;
    return database.transaction(async (transaction) => {
      await lockWorkspace(transaction, workspaceId);
      const [project] = await transaction.select().from(projects).where(scope).for("update").limit(1);
      if (!project) return jsonError("Project not found", 404);
      if (project.archivedAt) return jsonError("Archived projects are read-only", 400);
      const [field] = await transaction.select({ id: projectIssueFields.id }).from(projectIssueFields)
        .where(and(eq(projectIssueFields.id, fieldId.data), eq(projectIssueFields.projectId, project.id))).limit(1);
      if (!field) return jsonError("Project field not found", 404);

      const optionScope = and(eq(projectIssueFieldOptions.id, parsed.data.optionId), eq(projectIssueFieldOptions.fieldId, field.id));
      const [retired] = await transaction.update(projectIssueFieldOptions).set({ retiredAt: new Date() })
        .where(and(optionScope, isNull(projectIssueFieldOptions.retiredAt))).returning();
      if (retired) {
        await transaction.update(projects).set({ version: project.version + 1 }).where(scope);
        return Response.json(retired);
      }
      const [existing] = await transaction.select().from(projectIssueFieldOptions).where(optionScope).limit(1);
      return existing ? Response.json(existing) : jsonError("Choice not found in this field", 404);
    });
  }
  return jsonError("Method not allowed", 405);
}

export async function issueFieldValuesRoute(request: Request, access: Access, rawIssueId: string) {
  const issueId = idSchema.safeParse(rawIssueId);
  if (!issueId.success) return jsonError("Invalid issue id", 400);
  const database = getDb();
  const workspaceId = access.membership.workspaceId;
  const scope = and(eq(issues.id, issueId.data), eq(issues.workspaceId, workspaceId));
  if (request.method === "GET") {
    const [issue] = await database.select().from(issues).where(scope).limit(1);
    if (!issue) return jsonError("Issue not found", 404);
    const projectIds = [issue.projectId, issue.secondaryProjectId].filter((id): id is string => id !== null);
    return Response.json({ fields: await readFields(workspaceId, projectIds, issue.id) });
  }
  if (request.method !== "PATCH") return jsonError("Method not allowed", 405);
  const parsed = await validateMutationAndParse(request, selectionSchema);
  if ("response" in parsed) return parsed.response;
  const { fieldId, optionId, version } = parsed.data;
  return database.transaction(async (transaction) => {
    await lockWorkspace(transaction, workspaceId);
    const [issue] = await transaction.select().from(issues).where(scope).for("update").limit(1);
    if (!issue) return jsonError("Issue not found", 404);
    if (issue.archivedAt) return jsonError("Archived issues are read-only", 400);
    if (issue.version !== version) return jsonError("Issue has changed. Reload the issue and try again.", 409);

    const projectIds = [issue.projectId, issue.secondaryProjectId].filter((id): id is string => id !== null);
    const [project] = projectIds.length ? await transaction.select({ id: projects.id }).from(projects)
      .innerJoin(projectIssueFields, eq(projectIssueFields.projectId, projects.id))
      .where(and(inArray(projects.id, projectIds), eq(projects.workspaceId, workspaceId),
        eq(projectIssueFields.id, fieldId), isNull(projects.archivedAt)))
      .for("share", { of: projects }).limit(1) : [];
    if (!project) return jsonError("Field must belong to an active project on this issue", 400);

    const valueScope = and(eq(issueFieldValues.issueId, issue.id), eq(issueFieldValues.fieldId, fieldId));
    if (optionId) {
      const [option] = await transaction.select({ id: projectIssueFieldOptions.id }).from(projectIssueFieldOptions)
        .where(and(eq(projectIssueFieldOptions.id, optionId), eq(projectIssueFieldOptions.fieldId, fieldId), isNull(projectIssueFieldOptions.retiredAt)))
        .limit(1);
      if (!option) return jsonError("Choose an active option from this field", 400);
      await transaction.insert(issueFieldValues).values({ issueId: issue.id, fieldId, optionId })
        .onConflictDoUpdate({ target: [issueFieldValues.issueId, issueFieldValues.fieldId], set: { optionId } });
    } else {
      await transaction.delete(issueFieldValues).where(valueScope);
    }
    await transaction.update(issues).set({ version: issue.version + 1 }).where(scope);
    return Response.json({ fieldId, optionId, version: issue.version + 1 });
  });
}

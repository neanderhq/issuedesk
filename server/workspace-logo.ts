import { sql, type SQL } from "drizzle-orm";
import { validateAttachmentFile } from "./attachment-files";
import { appOrigin } from "./auth-configuration";
import { workspaceLogos } from "./schema";

export const maxLogoBytes = 128 * 1024;
const maxLogoSide = 512;

/** The page makes a small PNG of every picture. Anything else did not come from there. */
export function logoProblem(bytes: Buffer) {
  if (bytes.length > maxLogoBytes) return "The logo must be 128 KB or smaller";
  if ("error" in validateAttachmentFile("logo.png", bytes)) return "The logo must be a PNG picture";
  const [width, height] = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  if (!width || !height || width > maxLogoSide || height > maxLogoSide) return `The logo must be at most ${maxLogoSide} by ${maxLogoSide} pixels`;
  return null;
}

/** Where the picture is, for a query that joins `workspaceLogos`. It changes with every new picture. */
export const logoAddress: SQL<string | null> = sql<string | null>`'/api/logo/' || ${workspaceLogos.id} || '?v=' || floor(extract(epoch from ${workspaceLogos.updatedAt}) * 1000)::bigint`;

/** An email needs the whole address. */
export const logoForMail = (logo: string | null) => logo ? new URL(logo, appOrigin()).href : null;

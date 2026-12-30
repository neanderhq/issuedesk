import { and, eq, sql, type SQL } from "drizzle-orm";
import { validateAttachmentFile } from "./attachment-files";
import { getDb } from "./db";
import { memberships, userPictures } from "./schema";

export const maxPictureBytes = 128 * 1024;
const maxPictureSide = 512;

/** Width and height as a JPEG's frame header has them. */
function jpegSize(bytes: Buffer) {
  for (let offset = 2; offset + 9 < bytes.length; offset += 2 + bytes.readUInt16BE(offset + 2)) {
    while (bytes[offset + 1] === 0xff) offset += 1;
    const marker = bytes[offset + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [bytes.readUInt16BE(offset + 7), bytes.readUInt16BE(offset + 5)];
  }
  return null;
}

/** The page makes a small JPEG of every photo. Anything else did not come from there. */
export function pictureProblem(bytes: Buffer) {
  if (bytes.length > maxPictureBytes) return "The picture must be 128 KB or smaller";
  if ("error" in validateAttachmentFile("picture.jpg", bytes)) return "The picture must be a JPEG";
  const size = jpegSize(bytes);
  if (!size || size.some((side) => !side || side > maxPictureSide)) return `The picture must be at most ${maxPictureSide} by ${maxPictureSide} pixels`;
  return null;
}

/** It changes with every new picture, so a browser may keep each one. */
export const pictureAddress: SQL<string> = sql<string>`'/api/pictures/' || ${userPictures.id} || '?v=' || floor(extract(epoch from ${userPictures.updatedAt}) * 1000)::bigint`;

/** Everyone in the workspace who has a picture, also those who left: their work still shows them. */
export async function peoplePictures(workspaceId: string): Promise<Record<string, string>> {
  const rows = await getDb().select({ userId: userPictures.userId, address: pictureAddress }).from(userPictures)
    .innerJoin(memberships, and(eq(memberships.userId, userPictures.userId), eq(memberships.workspaceId, workspaceId)));
  return Object.fromEntries(rows.map((row) => [row.userId, row.address]));
}

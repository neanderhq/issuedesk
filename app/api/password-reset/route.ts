import { jsonError, validateMutation } from "../../../server/http";
export async function POST(request: Request) { return await validateMutation(request) ?? jsonError("Use the password reset link from your email.", 410); }

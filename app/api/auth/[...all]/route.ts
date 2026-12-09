import { jsonError, validateMutation } from "../../../../server/http";
export function GET() { return jsonError("Use Neander managed sign-in.", 410); }
export async function POST(request: Request) { return await validateMutation(request) ?? jsonError("Legacy password authentication is no longer supported. Use Neander managed sign-in.", 410); }

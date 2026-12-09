import { jsonError, validateMutation } from "../../../server/http";
export async function POST(request: Request) { return await validateMutation(request) ?? jsonError("Request a reset through Neander managed sign-in.", 410); }

import { jsonError, validateMutation } from "../../../server/http";
export async function POST(request: Request) { return await validateMutation(request) ?? jsonError("Request a reset with Forgot password on the sign-in page.", 410); }

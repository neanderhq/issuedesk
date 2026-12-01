import { jsonError, requireWorkspaceAccess, runRoute, validateMutation } from "../../../../../../server/http";
export async function POST(request: Request) {
  return runRoute("legacy-admin-reset", async () => {
    const invalid = await validateMutation(request); if (invalid) return invalid;
    const access = await requireWorkspaceAccess(request, true); if ("response" in access) return access.response;
    return jsonError("Members recover their managed identity from Forgot password. Admins cannot read or replace their credentials.", 410);
  });
}

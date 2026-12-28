export type AccountMailKind = "verify" | "reset";
export type AccountMailContent = { subject: string; html: string; text: string };
export type InvitationMail = { url: string; role: string; expiresAt: Date; workspaceName: string; invitedBy: string };
type Letter = { subject: string; preview: string; title: string; intro: string; recipientLabel: string; recipient: string; action: string; actionUrl: string; safety: string; ignore: string; footer: string };

function escape(value: string) {
  return value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

export function renderAccountMail(kind: AccountMailKind, recipient: string, actionUrl: string): AccountMailContent {
  const verify = kind === "verify";
  const subject = verify ? "Verify your email for IssueDesk" : "Reset your IssueDesk password";
  const preview = verify ? "Confirm your email address to continue in IssueDesk." : "Use this private link to choose a new password.";
  const title = verify ? "Verify your email" : "Choose a new password";
  const action = verify ? "Verify email address" : "Reset password";
  const intro = verify
    ? "Confirm this email address, then return to the IssueDesk page you opened to finish signing in or setting up your workspace."
    : "A password reset was requested for your IssueDesk account. Use the private link below to choose a new password. Your workspace role will stay the same.";
  const safety = verify
    ? "This private link can be used once. If it has expired, return to IssueDesk and request another verification email."
    : "This private link can be used once. If it has expired, return to IssueDesk and request another reset email.";
  const ignore = "If you did not request this email, you can ignore it. Do not forward this private link.";
  return letter({ subject, preview, title, intro, recipientLabel: "Account", recipient, action, actionUrl, safety, ignore, footer: "IssueDesk · Account security" });
}

export function renderInvitationMail(recipient: string, { url, role, expiresAt, workspaceName, invitedBy }: InvitationMail): AccountMailContent {
  return letter({
    subject: `${invitedBy} invited you to ${workspaceName} on IssueDesk`.replace(/\s+/g, " "),
    preview: `Join ${workspaceName} to plan and track work together.`,
    title: `Join ${workspaceName}`,
    intro: `${invitedBy} invited you to work in ${workspaceName} on IssueDesk as ${role === "Admin" ? "an Admin" : "a Member"}.`,
    recipientLabel: "Invited email", recipient, action: "Accept invitation", actionUrl: url,
    safety: `This private link works for this email address until ${expiresAt.toISOString().slice(0, 10)} (UTC). After that, ask ${invitedBy} to send it again.`,
    ignore: "If you did not expect this invitation, you can ignore it. Do not forward this private link.",
    footer: "IssueDesk · Workspace invitation",
  });
}

// Conservative, self-contained email HTML. No scripts, images, external fonts or CSS.
function letter({ subject, preview, title, intro, recipientLabel, recipient, action, actionUrl, safety, ignore, footer }: Letter): AccountMailContent {
  const text = ["IssueDesk", title, intro, `${recipientLabel}: ${recipient}`, `${action}: ${actionUrl}`, safety, ignore, footer].join("\n\n");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(subject)}</title></head><body style="margin:0;padding:0;background:#f5f5f6;color:#24242b;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5"><div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escape(preview)}</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse"><tr><td style="padding:24px 16px"><table role="presentation" align="center" width="100%" cellspacing="0" cellpadding="0" style="max-width:608px;border-collapse:collapse;background:#ffffff;border:1px solid #dedee3;border-radius:8px"><tr><td style="padding:24px"><p style="margin:0 0 24px;font-size:16px;font-weight:bold">IssueDesk</p><h1 style="margin:0 0 16px;font-size:24px;line-height:32px">${escape(title)}</h1><p style="margin:0 0 16px">${escape(intro)}</p><p style="margin:0 0 24px;overflow-wrap:anywhere;word-break:break-word">${escape(recipientLabel)}: <strong>${escape(recipient)}</strong></p><p style="margin:0 0 24px"><a href="${escape(actionUrl)}" style="display:inline-block;box-sizing:border-box;min-height:48px;max-width:100%;padding:12px 20px;border-radius:6px;background:#24242b;color:#ffffff;font-weight:bold;text-align:center;text-decoration:underline">${escape(action)}</a></p><p style="margin:0 0 16px">${escape(safety)}</p><p style="margin:0 0 16px">${escape(ignore)}</p><p style="margin:0 0 8px;font-size:14px;line-height:22px">If the button does not open, copy this address into your browser:</p><p style="margin:0;font-size:14px;line-height:22px;overflow-wrap:anywhere;word-break:break-all"><a href="${escape(actionUrl)}" style="color:#24242b;text-decoration:underline">${escape(actionUrl)}</a></p><p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #dedee3;color:#52525d;font-size:14px;line-height:22px">${escape(footer)}</p></td></tr></table></td></tr></table></body></html>`;
  return { subject, html, text };
}

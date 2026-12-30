export type AccountMailKind = "verify" | "reset";
export type AccountMailContent = { subject: string; html: string; text: string };
export type InvitationMail = { url: string; role: string; expiresAt: Date; workspaceName: string; logo?: string | null; invitedBy: string };
type Notice = { text: string; quote: string | null };
export type NoticesMail = { workspaceName: string; logo?: string | null; inboxUrl: string; settingsUrl: string; issues: { identifier: string; title: string; url: string; notices: Notice[] }[] };
type Letter = { subject: string; preview: string; title: string; intro: string; recipientLabel: string; recipient: string; action: string; actionUrl: string; safety: string; ignore: string; footer: string; issues?: NoticesMail["issues"]; settingsUrl?: string; company?: { name: string; logo?: string | null } };

function escape(value: string) {
  return value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

export function renderAccountMail(kind: AccountMailKind, recipient: string, actionUrl: string): AccountMailContent {
  const verify = kind === "verify";
  const subject = verify ? "Verify your email for Neander Project & Issue Tracking" : "Reset your Neander Project & Issue Tracking password";
  const preview = verify ? "Confirm your email address to continue in Neander Project & Issue Tracking." : "Use this private link to choose a new password.";
  const title = verify ? "Verify your email" : "Choose a new password";
  const action = verify ? "Verify email address" : "Reset password";
  const intro = verify
    ? "Confirm this email address, then return to the Neander Project & Issue Tracking page you opened to finish signing in or setting up your workspace."
    : "A password reset was requested for your Neander Project & Issue Tracking account. Use the private link below to choose a new password. Your workspace role will stay the same.";
  const safety = verify
    ? "This private link can be used once. If it has expired, return to Neander Project & Issue Tracking and request another verification email."
    : "This private link can be used once. If it has expired, return to Neander Project & Issue Tracking and request another reset email.";
  const ignore = "If you did not request this email, you can ignore it. Do not forward this private link.";
  return letter({ subject, preview, title, intro, recipientLabel: "Account", recipient, action, actionUrl, safety, ignore, footer: "Neander Project & Issue Tracking · Account security" });
}

export function renderInvitationMail(recipient: string, { url, role, expiresAt, workspaceName, logo, invitedBy }: InvitationMail): AccountMailContent {
  return letter({
    subject: `${invitedBy} invited you to ${workspaceName} on Neander Project & Issue Tracking`.replace(/\s+/g, " "),
    preview: `Join ${workspaceName} to plan and track work together.`,
    title: `Join ${workspaceName}`,
    intro: `${invitedBy} invited you to work in ${workspaceName} on Neander Project & Issue Tracking as ${role === "Admin" ? "an Admin" : "a Member"}.`,
    recipientLabel: "Invited email", recipient, action: "Accept invitation", actionUrl: url,
    safety: `This private link works for this email address until ${expiresAt.toISOString().slice(0, 10)} (UTC). After that, ask ${invitedBy} to send it again.`,
    ignore: "If you did not expect this invitation, you can ignore it. Do not forward this private link.",
    footer: "Neander Project & Issue Tracking · Workspace invitation", company: { name: workspaceName, logo },
  });
}

/** One email about everything that waits for a person: one issue or several. */
export function renderNoticesMail(recipient: string, { workspaceName, logo, inboxUrl, settingsUrl, issues }: NoticesMail): AccountMailContent {
  const [first] = issues;
  const count = issues.reduce((sum, issue) => sum + issue.notices.length, 0);
  const name = `${first.identifier}: ${first.title}`;
  const single = issues.length === 1;
  const subject = count === 1 ? `${first.notices[0].text} · ${name}` : single ? `${count} updates on ${name}` : `${count} updates on ${issues.length} issues in ${workspaceName}`;
  return letter({
    subject: subject.replace(/\s+/g, " "), preview: first.notices[0].quote ?? first.notices[0].text, title: single ? name : `${count} updates on ${issues.length} issues`,
    intro: "", issues, recipientLabel: "", recipient, settingsUrl, action: single ? `Open ${first.identifier}` : "Open your Inbox", actionUrl: single ? first.url : inboxUrl,
    safety: "To answer, open the issue. Replies to this email are not read.", ignore: "", footer: `Neander Project & Issue Tracking · ${workspaceName} · Sent to ${recipient}`, company: { name: workspaceName, logo },
  });
}

// Conservative email HTML. No scripts, external fonts or CSS. The only picture is the company's logo; its name stands
// beside it, so nothing is missing where pictures are blocked. Emails about an account never have one.
function letter({ subject, preview, title, intro, recipientLabel, recipient, action, actionUrl, safety, ignore, footer, issues, settingsUrl, company }: Letter): AccountMailContent {
  const several = (issues?.length ?? 0) > 1;
  const list = (issues ?? []).map(({ identifier, title: name, url, notices }) => (several ? `${identifier}: ${name}\n${url}\n` : "") + notices.map(({ text: line, quote }) => `- ${line}${quote ? `\n  “${quote}”` : ""}`).join("\n"));
  const listHtml = (issues ?? []).map(({ identifier, title: name, url, notices }) => (several ? `<p style="margin:0 0 8px;font-weight:bold;overflow-wrap:anywhere"><a href="${escape(url)}" style="color:#24242b;text-decoration:underline">${escape(`${identifier}: ${name}`)}</a></p>` : "")
    + notices.map(({ text: line, quote }) => `<p style="margin:0 0 ${quote ? 4 : 12}px;overflow-wrap:anywhere">${escape(line)}</p>${quote ? `<p style="margin:0 0 16px;padding-left:12px;border-left:3px solid #dedee3;color:#52525d;overflow-wrap:anywhere">${escape(quote)}</p>` : ""}`).join("")).join(`<p style="margin:0 0 12px"></p>`);
  const text = ["Neander Project & Issue Tracking", title, ...(intro ? [intro] : []), ...list, recipientLabel && `${recipientLabel}: ${recipient}`, `${action}: ${actionUrl}`, safety, ignore, settingsUrl && `Choose which emails you get: ${settingsUrl}`, footer].filter(Boolean).join("\n\n");
  const head = company?.logo
    ? `<p style="margin:0 0 24px;font-size:16px;line-height:40px;font-weight:bold;overflow-wrap:anywhere"><img src="${escape(company.logo)}" alt="" height="40" style="display:inline-block;height:40px;width:auto;max-width:160px;margin:0 12px 0 0;border:0;vertical-align:middle">${escape(company.name)}</p>`
    : `<p style="margin:0 0 24px;font-size:16px;font-weight:bold">Neander Project &amp; Issue Tracking</p>`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(subject)}</title></head><body style="margin:0;padding:0;background:#f5f5f6;color:#24242b;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5"><div style="display:none;max-height:0;overflow:hidden;mso-hide:all">${escape(preview)}</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse"><tr><td style="padding:24px 16px"><table role="presentation" align="center" width="100%" cellspacing="0" cellpadding="0" style="max-width:608px;border-collapse:collapse;background:#ffffff;border:1px solid #dedee3;border-radius:8px"><tr><td style="padding:24px">${head}<h1 style="margin:0 0 16px;font-size:24px;line-height:32px">${escape(title)}</h1>${intro ? `<p style="margin:0 0 16px">${escape(intro)}</p>` : ""}${listHtml}${recipientLabel ? `<p style="margin:0 0 24px;overflow-wrap:anywhere;word-break:break-word">${escape(recipientLabel)}: <strong>${escape(recipient)}</strong></p>` : ""}<p style="margin:${issues ? 24 : 0}px 0 24px"><a href="${escape(actionUrl)}" style="display:inline-block;box-sizing:border-box;min-height:48px;max-width:100%;padding:12px 20px;border-radius:6px;background:#24242b;color:#ffffff;font-weight:bold;text-align:center;text-decoration:underline">${escape(action)}</a></p><p style="margin:0 0 16px">${escape(safety)}</p><p style="margin:0 0 16px">${settingsUrl ? `<a href="${escape(settingsUrl)}" style="color:#24242b;text-decoration:underline">Choose which emails you get</a>` : escape(ignore)}</p><p style="margin:0 0 8px;font-size:14px;line-height:22px">If the button does not open, copy this address into your browser:</p><p style="margin:0;font-size:14px;line-height:22px;overflow-wrap:anywhere;word-break:break-all"><a href="${escape(actionUrl)}" style="color:#24242b;text-decoration:underline">${escape(actionUrl)}</a></p><p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #dedee3;color:#52525d;font-size:14px;line-height:22px">${escape(footer)}</p></td></tr></table></td></tr></table></body></html>`;
  return { subject, html, text };
}

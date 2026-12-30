import assert from "node:assert/strict";
import test from "node:test";
import { mentionedMembers } from "../lib/mentions";
import { noticeText } from "../lib/notice-text";
import { excerpt, plainText } from "../lib/plain-text";
import { renderNoticesMail } from "../server/account-mail-template";

test("a mention is @ and a full name, the longest one that fits", () => {
  const members = [{ userId: "ann", name: "Ann" }, { userId: "lee", name: "Ann Lee" }, { userId: "zoe", name: "Zoë (QA)" }, { userId: "none", name: null }, { userId: "twin", name: "ann lee" }];
  const found = (text: string) => mentionedMembers(text, members).sort();
  assert.deepEqual(found("@Ann please"), ["ann"]);
  assert.deepEqual(found("ask @ann lee, then @ANN."), ["ann", "lee", "twin"]);
  assert.deepEqual(found("(@Zoë (QA)) and @Zoë"), ["zoe"]);
  assert.deepEqual(found("mail@Ann @Anna @ Ann"), []);
});

test("a notice says who did what, also an older one", () => {
  const text = (type: string, payload: Parameters<typeof noticeText>[0]["payload"], actorName: string | null = "Maya") => noticeText({ type, payload, actorName });
  assert.equal(text("activity", { kinds: ["activity"], action: "updated", field: "status", status: { from: "Todo", to: "Done" }, assignee: null }), "Maya changed the status from Todo to Done and removed the assignee");
  assert.equal(text("activity", { kinds: ["activity"], action: "archived" }), "Maya archived the issue");
  assert.equal(text("assigned", { issueNumber: 3 } as never), "Maya assigned you");
  assert.equal(text("mentioned", { source: "comment" }), "Maya mentioned you in a comment");
  assert.equal(text("activity", { action: "updated", field: "assigneeId", source: "activity" }, null), "A former member changed the assignee");
});

test("formatted text becomes one plain line around the word", () => {
  assert.equal(plainText("## Plan\n- **Bold** and _soft_ in [the guide](https://example.test), keep snake_case and 2 * 3"), "Plan Bold and soft in the guide, keep snake_case and 2 * 3");
  assert.equal(plainText("See ![Floor plan](/api/attachments/11111111-2222-4333-8444-555555555555)\n\n- [x] 1986\\. ~~A~~ year\n\n| a | b |\n|-|-|\n| 1<br>2 | 3 |"), "See Floor plan 1986. A year a b 1 2 3");
  const long = `${"before ".repeat(30)}needle ${"after ".repeat(40)}`;
  assert.match(excerpt(long, "needle"), /^….*needle.*…$/);
  assert.ok(excerpt(long, "needle").length <= 142);
});

test("an email about one notice names it, and several are counted", () => {
  const issue = { identifier: "ID-1", title: "Pier", url: "https://issuedesk.example.test/issue/ID-1", notices: [{ text: "Maya commented", quote: "<b>Hi</b>" }] };
  const facts = { workspaceName: "Harbour", inboxUrl: "https://issuedesk.example.test/inbox", settingsUrl: "https://issuedesk.example.test/inbox/emails" };
  const one = renderNoticesMail("sam@example.test", { ...facts, issues: [issue] });
  assert.equal(one.subject, "Maya commented · ID-1: Pier");
  assert.ok(one.html.includes("&lt;b&gt;Hi&lt;/b&gt;") && !one.html.includes("<b>Hi"));
  const two = renderNoticesMail("sam@example.test", { ...facts, issues: [issue, { ...issue, identifier: "ID-2" }] });
  assert.equal(two.subject, "2 updates on 2 issues in Harbour");
  assert.ok(two.text.includes("Open your Inbox: https://issuedesk.example.test/inbox"));
  assert.ok(!two.html.includes("<img"));
  const logo = "https://issuedesk.example.test/api/logo/1?v=2";
  assert.match(renderNoticesMail("sam@example.test", { ...facts, logo, issues: [issue] }).html, /<img src="https:\/\/issuedesk\.example\.test\/api\/logo\/1\?v=2" alt=""[^>]*>Harbour</);
});

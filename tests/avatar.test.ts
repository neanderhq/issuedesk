import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AVATAR_PALETTE, avatarInitials, avatarStyle, InitialsAvatar } from "../components/initials-avatar";

const markup = (props: Parameters<typeof InitialsAvatar>[0]) => renderToStaticMarkup(createElement(InitialsAvatar, props));

test("initials are the first and last name, and one letter for a single name", () => {
  for (const [name, letters] of [["Maya Chen", "MC"], [" ana  de la  cruz ", "AC"], ["Maya", "M"], ["Élodie", "É"], ["", ""], [undefined, ""]] as const)
    assert.equal(avatarInitials(name), letters);
});

test("a small circle holds one letter and nobody in particular gets the person icon", () => {
  assert.match(markup({ id: "u1", name: "Maya Chen", size: "small" }), />MC<\/span>$/);
  assert.match(markup({ id: "u1", name: "Maya Chen", size: "tiny" }), />M<\/span>$/);
  assert.match(markup({ id: "u1", name: null }), /#cbccd1.*<svg/);
});

test("a person keeps one color by id, and the letters stay readable on it", () => {
  assert.deepEqual(avatarStyle("u1", "Maya Chen"), avatarStyle(" U1 ", "Renamed"));
  assert.ok(new Set(Array.from({ length: 64 }, (_, index) => JSON.stringify(avatarStyle(`user-${index}`)))).size >= 6);
  const light = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
    .reduce((sum, c, index) => sum + c * [0.2126, 0.7152, 0.0722][index], 0);
  for (const [top, bottom, ink] of AVATAR_PALETTE) for (const back of [top, bottom])
    assert.ok((light(back) + 0.05) / (light(ink) + 0.05) >= 4.5, `${ink} on ${back}`);
});

test("every avatar in the app is the shared one", () => {
  const styles = ["family.css", "globals.css"].map((file) => readFileSync(new URL(`../app/${file}`, import.meta.url), "utf8")).join("\n");
  assert.doesNotMatch(styles, /\.avatar\b/);
  assert.match(readFileSync(new URL("../components/app-shell.tsx", import.meta.url), "utf8"), /avatarStyle\(account\.id, person\)/);
});

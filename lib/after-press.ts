let pressed = false;
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", () => { pressed = true; }, true);
  for (const end of ["pointerup", "pointercancel", "dragend"]) window.addEventListener(end, () => { pressed = false; }, true);
}

/**
 * Runs when the press that is going on has ended, and its click with it. What closes on losing the focus moves the
 * page, and a button that moves away between press and release is never clicked.
 */
export function afterPress(run: () => void) {
  if (!pressed) { setTimeout(run); return; }
  const ends = ["pointerup", "pointercancel", "dragend"];
  const end = () => { for (const name of ends) window.removeEventListener(name, end, true); setTimeout(run); };
  for (const name of ends) window.addEventListener(name, end, true);
}

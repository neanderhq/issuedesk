/** A saved value reached an open form. Fields the person did not touch take it; touched fields keep their text and what they started from. */
export function refreshUntouched<T extends object>(draft: T, base: T, latest: T) {
  const next = { draft: { ...draft }, base: { ...base } };
  for (const key of Object.keys(latest) as Array<keyof T>) {
    if (Object.is(draft[key], base[key])) { next.draft[key] = latest[key]; next.base[key] = latest[key]; }
  }
  return next;
}

/** Of the fields a person changed, those somebody else saved meanwhile with another value. */
export function changedByBoth<T extends object>(mine: Partial<T>, base: T, latest: T) {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  return (Object.keys(mine) as Array<keyof T & string>).filter((key) => !same(latest[key], base[key]) && !same(latest[key], mine[key]));
}

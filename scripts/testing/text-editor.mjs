import { expect } from '@playwright/test';

/** Writes into a long text. The editor arrives when somebody starts, so this waits until it is there. */
export async function write(field, text) {
  await field.click();
  await expect(field).toHaveClass(/\bwriting\b/);
  await field.fill(text);
}
export const says = (field, text) => expect(field).toHaveText(text, { useInnerText: true });
/** For a check that goes through both kinds of field. */
export const holds = async (field, text) => await field.getAttribute('contenteditable') ? says(field, text) : expect(field).toHaveValue(text);

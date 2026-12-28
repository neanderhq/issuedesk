import { z } from "zod";

const controlCharacters = /[\u0000-\u001f\u007f-\u009f]/;
const multilineControlCharacters = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/;

export function textInput(maxLength: number, maxLengthMessage = `Must be ${maxLength} characters or fewer`) {
  return z.string()
    .refine((value) => !controlCharacters.test(value), "Control characters are not allowed")
    .trim()
    .max(maxLength, maxLengthMessage);
}

export function multilineTextInput(maxLength: number, maxLengthMessage = `Must be ${maxLength} characters or fewer`) {
  return z.string()
    .refine((value) => !multilineControlCharacters.test(value), "Control characters are not allowed")
    .trim()
    .max(maxLength, maxLengthMessage);
}

export function passwordInput(minimumLength = 12) {
  return z.string()
    .min(minimumLength, minimumLength === 12 ? "Password must be at least 12 characters" : "Current password is required")
    .max(128, "Password must be 128 characters or fewer")
    .refine((value) => !controlCharacters.test(value), "Password must not contain control characters");
}

/** The number in an issue identifier such as ID-12. The prefix can have changed since a link was made. */
export function issueNumberOf(identifier: string) {
  return /^[A-Z][A-Z0-9]{1,7}-([1-9]\d{0,8})$/i.exec(identifier)?.[1];
}

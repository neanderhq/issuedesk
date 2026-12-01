"use client";
import { getApps, initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, inMemoryPersistence, reload, sendEmailVerification, sendPasswordResetEmail, setPersistence, signInWithEmailAndPassword, signOut, updatePassword, confirmPasswordReset } from "firebase/auth";

export async function nativeAuth() {
  const response = await fetch("/api/auth/managed", { cache: "no-store" });
  const config = await response.json();
  if (!response.ok) throw new Error(config.error || "Neander sign-in is not ready yet.");
  const name = "issuedesk-" + config.tenantId;
  const app = getApps().find(app => app.name === name) ?? initializeApp(config, name);
  const auth = getAuth(app); auth.tenantId = config.tenantId;
  await setPersistence(auth, inMemoryPersistence);
  if (config.emulatorUrl && !auth.emulatorConfig) connectAuthEmulator(auth, config.emulatorUrl, { disableWarnings: true });
  return auth;
}
export function nativeError(error: unknown) {
  const code = (error as { code?: string }).code;
  if (!code) return error instanceof Error ? error.message : "This request could not complete. Try again.";
  if (code === "auth/email-already-in-use") return "An identity already exists for this email. Choose Sign in with an existing account to continue.";
  if (["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found"].includes(code)) return "Check your email and password. For an existing company profile, create and verify a managed account using the same email.";
  if (code === "auth/too-many-requests") return "Too many attempts. Wait a moment and try again.";
  if (code === "auth/weak-password") return "Choose a stronger password with at least 12 characters.";
  if (["auth/expired-action-code", "auth/invalid-action-code"].includes(code)) return "This link has expired or was already used. Request a new password reset link.";
  if (code === "auth/network-request-failed") return "Could not reach sign-in. Check your connection and try again.";
  if (code === "auth/user-disabled") return "This identity is disabled. Ask your workspace Admin for help.";
  return "Managed sign-in could not complete. Check your details and try again.";
}
export async function authenticateNative(email: string, password: string, create: boolean) {
  const auth = await nativeAuth();
  const result = await (create ? createUserWithEmailAndPassword : signInWithEmailAndPassword)(auth, email, password);
  if (!result.user.emailVerified) { await sendEmailVerification(result.user, { url: window.location.origin + "/login" }); return false; }
  return true;
}
export async function resendVerification() {
  const auth = await nativeAuth(); if (!auth.currentUser) throw new Error("Sign in again to resend verification.");
  await sendEmailVerification(auth.currentUser, { url: window.location.origin + "/login" });
}
export async function completeNativeSession(input: { name?: string; workspaceName?: string; issueKeyPrefix?: string; invitationToken?: string }) {
  const auth = await nativeAuth(); if (!auth.currentUser) throw new Error("Sign in again to continue.");
  await reload(auth.currentUser);
  if (!auth.currentUser.emailVerified) throw new Error("Your email is not verified yet. Open the verification email, then try again.");
  const response = await fetch("/api/auth/managed", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...input, idToken: await auth.currentUser.getIdToken(true) }) });
  const result = await response.json(); if (!response.ok) throw new Error(result.error || "Could not open your workspace.");
  await signOut(auth);
  return result;
}
export async function requestNativeReset(email: string) {
  await sendPasswordResetEmail(await nativeAuth(), email, { url: window.location.origin + "/login" });
}
export async function confirmNativeReset(code: string, password: string) { await confirmPasswordReset(await nativeAuth(), code, password); }
export async function changeNativePassword(email: string, currentPassword: string, newPassword: string) {
  const auth = await nativeAuth(); const signed = await signInWithEmailAndPassword(auth, email, currentPassword);
  try {
    await updatePassword(signed.user, newPassword);
    const response = await fetch("/api/account/password", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ idToken: await signed.user.getIdToken(true) }) });
    if (!response.ok) throw new Error((await response.json()).error || "Password changed, but session revocation needs attention. Sign out and try again.");
  } finally { await signOut(auth); }
}
export const authClient = { signOut: async () => {
  const response = await fetch("/api/auth/managed", { method: "DELETE", headers: { "content-type": "application/json" }, body: "{}" });
  if (!response.ok) return { error: { message: "Sign-out could not complete. Try again." } };
  return { error: null };
} };

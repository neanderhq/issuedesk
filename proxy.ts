import { NextResponse, type NextRequest } from "next/server";
import { authConfiguration } from "./server/auth-configuration";
export function proxy(request: NextRequest) {
  const connections = ["'self'", "https://identitytoolkit.googleapis.com", "https://securetoken.googleapis.com"];
  // Runtime-only local fixtures use the same build. Never add a loopback exemption to a deployed app.
  try { const config = authConfiguration(); if (config.emulatorUrl) connections.push(config.emulatorUrl); } catch { /* unconfigured identity stays unavailable */ }
  // Pages use this to come back here after sign-in.
  const headers = new Headers(request.headers);
  headers.set("x-page-path", request.nextUrl.pathname + request.nextUrl.search);
  const response = NextResponse.next({ request: { headers } });
  // Next's development runtime evaluates its debug bundles; production never needs eval.
  const developmentScripts = process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";
  response.headers.set("Content-Security-Policy", `default-src 'self'; script-src 'self' 'unsafe-inline'${developmentScripts}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src ${connections.join(" ")}; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`);
  return response;
}
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };

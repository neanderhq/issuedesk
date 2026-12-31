import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "./globals.css";
import "./family-controls.css";
import "./motion.css";
import "./standard.css";
import "./auth.css";
import "./family.css";
import "./focus.css";
import type { ReactNode } from "react";
import { IconHints } from "@/components/icon-hints";
import { LeaveGuard } from "@/components/session/unsaved";
import { themeScript } from "@/components/theme";
export const metadata = { title: { default: "Neander Project & Issue Tracking", template: "%s · Neander Project & Issue Tracking" }, description: "A shared workspace for your team.", icons: { icon: "/product-mark.svg" } };
export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head><body>{children}<LeaveGuard /><IconHints /></body></html>;
}

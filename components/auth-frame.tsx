"use client";
import { Eye, EyeOff, ListChecks as ProductIcon } from "lucide-react";
import { useState, type ComponentProps, type ReactNode } from "react";
import { useTabTitle } from "@/components/tab-title";

/** One frame for every signed-out screen, the same in every Neander app. Layout and styles live in app/auth.css.
 * The browser tab says the title too, or `tab` where the title is a greeting. */
export function AuthFrame({ title, tab = title, description, options, children }: { title: string; tab?: string; description: string; options?: ReactNode; children: ReactNode }) {
  useTabTitle(tab, true);
  return <main data-auth-page="">
    <div data-auth-column="">
      <div data-ui="auth-brand"><span data-ui="brand-mark" data-auth="" aria-hidden="true"><ProductIcon /></span><span data-ui="brand-name">Neander Project & Issue Tracking</span></div>
      <section data-auth-card="">
        <header data-auth-heading=""><h1>{title}</h1><p>{description}</p></header>
        {children}
        {options && <div data-auth-options="">{options}</div>}
      </section>
      <p data-auth-footer="">Issues, projects and cycles for your whole team.</p>
    </div>
  </main>;
}

export function AuthField({ label, hint, ...input }: ComponentProps<"input"> & { label: string; hint?: string }) {
  return <div data-auth-field=""><label htmlFor={input.id}>{label}</label><input {...input} />{hint && <p data-auth-hint="">{hint}</p>}</div>;
}

/** Starts hidden and keeps the typed value when it switches. A helper goes after the input, so Tab moves from field to field. */
export function PasswordField({ label = "Password", children, ...input }: Omit<ComponentProps<"input">, "id" | "type"> & { label?: string }) {
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOff : Eye;
  return <div data-auth-field="">
    <label htmlFor="password">{label}</label>
    <input {...input} id="password" type={shown ? "text" : "password"} autoCapitalize="none" spellCheck={false} />
    <button type="button" data-auth-reveal="" aria-controls="password" aria-label={shown ? "Hide password" : "Show password"} onClick={() => setShown(!shown)}><Icon aria-hidden="true" /></button>
    {children}
  </div>;
}

/** One plain sentence. When it names the right address of the app, that address is a link to the same page there. */
export function AuthMessage({ kind = "error", children, ...props }: Omit<ComponentProps<"p">, "children"> & { kind?: "error" | "notice"; children: string }) {
  const [before, address, after] = children.split(/(https?:\/\/\S*[^\s.,])/);
  return <p data-auth-message={kind} role={kind === "error" ? "alert" : "status"} {...props}>
    {before}{address && <a href={address + window.location.pathname + window.location.search}>{address}</a>}{after}
  </p>;
}

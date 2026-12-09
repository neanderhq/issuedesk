import * as React from "react";
import { cn, phoneTarget } from "@/lib/utils";
import { Label } from "./label";

// Keep the existing native picker, label and disclosure behavior; share phone sizing.
export function NativeSelect({ className, ...props }: React.ComponentProps<"select">) {
  return <select data-slot="native-select" className={cn(phoneTarget, className)} {...props} />;
}
export function ControlLabel({ className, ...props }: React.ComponentProps<"label">) {
  return <Label className={cn("font-normal leading-5", phoneTarget, className)} {...props} />;
}
export function DisclosureSummary({ className, ...props }: React.ComponentProps<"summary">) {
  return <summary className={cn(phoneTarget, "max-sm:py-3", className)} {...props} />;
}

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type Shown = { name: string; color: string };

export function LabelDot({ color, className }: { color: string; className?: string }) {
  return <span data-label-dot="" aria-hidden="true" className={cn("inline-block size-2 shrink-0 rounded-full", className)} style={{ backgroundColor: color }} />;
}

/** A label within a line of text or a menu: its color, then its name. */
export function LabelName({ label }: { label: Shown }) {
  return <span className="label-name"><LabelDot color={label.color} />{label.name}</span>;
}

/** A label that stands on its own. */
export function LabelChip({ label }: { label: Shown }) {
  return <Badge variant="secondary" className="max-w-full justify-start gap-1.5 whitespace-normal break-words text-start [overflow-wrap:anywhere]"><LabelDot color={label.color} />{label.name}</Badge>;
}

import { ListChecks as ProductIcon } from "lucide-react";
import { AppLoader, PageLoader, PartSkeleton } from "./motion";
import { Skeleton } from "./ui/skeleton";

const mark = <ProductIcon />;

/** A page, a list or a whole record loads. Whoever shows it has already waited a moment, so quick answers never flash. */
export function ContentLoader({ label = "Loading page content", size }: { label?: string; size?: "small" }) {
  return <PageLoader mark={mark} label={label} size={size} />;
}
/** Nothing of the app is there yet. */
export function StartLoader({ label }: { label: string }) {
  return <AppLoader mark={mark} label={label} />;
}
/** A part of a page or a record that is already there. */
export function PartLoader({ label }: { label: string }) {
  return <PartSkeleton label={label}><div className="part-loading"><Skeleton className="h-5 w-48" /><Skeleton className="h-4 w-3/4" /></div></PartSkeleton>;
}

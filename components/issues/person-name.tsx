import { InitialsAvatar } from "@/components/initials-avatar";

export function PersonName({ id, name }: { id?: string | null; name: string }) {
  return <span className="inline-flex min-w-0 items-center gap-2"><InitialsAvatar id={id} name={name} size="tiny" /><span className="truncate">{name}</span></span>;
}

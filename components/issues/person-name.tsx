export function PersonName({ name }: { name: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase();
  return <span className="inline-flex min-w-0 items-center gap-1.5">
    <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center rounded-full bg-teal-100 text-xs font-medium text-teal-900">{initials}</span>
    <span className="truncate">{name}</span>
  </span>;
}

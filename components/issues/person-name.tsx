export function PersonName({ name }: { name: string }) {
  // Two letters touch the edge of a circle this small, so it shows one.
  const initial = Array.from(name.trim())[0]?.toUpperCase();
  return <span className="inline-flex min-w-0 items-center gap-1.5">
    <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center rounded-full bg-teal-100 text-xs font-medium text-teal-900">{initial}</span>
    <span className="truncate">{name}</span>
  </span>;
}

/** The colors offered for a label. The first ones are used first. */
export const labelColors = [
  { name: "Blue", value: "#60a5fa" },
  { name: "Green", value: "#34d399" },
  { name: "Yellow", value: "#fbbf24" },
  { name: "Red", value: "#d97777" },
  { name: "Purple", value: "#a78bfa" },
  { name: "Orange", value: "#fb923c" },
  { name: "Pink", value: "#f472b6" },
  { name: "Cyan", value: "#22d3ee" },
  { name: "Grey", value: "#71717a" },
] as const;

/** The color that the fewest labels have, so that new labels are easy to tell apart. */
export function nextLabelColor(labels: ReadonlyArray<{ color: string }>): string {
  const uses = (value: string) => labels.filter((label) => label.color.toLowerCase() === value).length;
  return labelColors.reduce((best, color) => uses(color.value) < uses(best.value) ? color : best).value;
}

/** Joins two people's choice of labels: what this person added and removed, on top of what is saved now. */
export function joinLabelIds(before: readonly string[], mine: readonly string[], saved: readonly string[]) {
  const kept = saved.filter((id) => mine.includes(id) || !before.includes(id));
  return [...kept, ...mine.filter((id) => !before.includes(id) && !kept.includes(id))];
}

/** What a new workspace starts with. */
export const starterLabels = [
  { name: "Bug", color: "#d97777" },
  { name: "Feature", color: "#60a5fa" },
  { name: "Improvement", color: "#34d399" },
];

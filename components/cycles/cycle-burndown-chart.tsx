import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DisclosureSummary } from "@/components/ui/native-controls";
import type { BurndownPoint } from "@/lib/cycle-burndown";
import { formatCycleDate, formatCycleTimestamp } from "./cycle-api";

export function CycleBurndownChart({ points }: { points: BurndownPoint[] }) {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last) return <p className="text-sm text-muted-foreground">Burndown becomes available when the cycle starts.</p>;

  const left = 48;
  const right = 480;
  const top = 16;
  const bottom = 144;
  const start = Date.parse(first.at);
  const duration = Date.parse(last.at) - start;
  const peak = points.reduce((max, point) => Math.max(max, point.remainingPoints), 1);
  const plot = points.map((point, index) => ({
    x: left + (right - left) * (duration ? (Date.parse(point.at) - start) / duration : index / Math.max(1, points.length - 1)),
    y: bottom - (bottom - top) * point.remainingPoints / peak,
  }));
  const path = plot.map(({ x, y }, index) => index ? `H ${x} V ${y}` : `M ${x} ${y}`).join(" ");

  return (
    <div className="min-w-0">
      <svg viewBox="0 0 500 176" className="w-full max-w-lg text-muted-foreground" aria-hidden="true">
        <path d={`M ${left} ${top} V ${bottom} H ${right} M ${left} ${top} H ${right}`} className="fill-none stroke-border" />
        <text x={left - 8} y={top + 4} textAnchor="end" className="fill-current text-xs">{peak}</text>
        <text x={left - 8} y={bottom + 4} textAnchor="end" className="fill-current text-xs">0</text>
        <path d={path} className="fill-none stroke-primary stroke-2" />
        {plot.map(({ x, y }, index) => <circle key={points[index].at} cx={x} cy={y} r="3" className="fill-primary" />)}
        <text x={left} y={166} className="fill-current text-xs">{formatCycleDate(first.at)}</text>
        {first.at.slice(0, 10) !== last.at.slice(0, 10) && (
          <text x={right} y={166} textAnchor="end" className="fill-current text-xs">{formatCycleDate(last.at)}</text>
        )}
      </svg>
      {first.inferredStart && <p className="chart-note">The start time is estimated from the cycle schedule and recorded scope changes.</p>}
      <details className="as-table"><DisclosureSummary>Show the numbers</DisclosureSummary><Table>
        <TableCaption className="sr-only">Cycle burndown history</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col" className="whitespace-normal">Date (UTC)</TableHead>
            <TableHead scope="col" className="text-right whitespace-normal">Remaining points</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {points.map((point, index) => (
            <TableRow key={point.at}>
              <TableCell className="whitespace-normal">
                <time dateTime={point.at}>{formatCycleTimestamp(point.at)}</time>{index === 0 && " (starting balance)"}
              </TableCell>
              <TableCell className="text-right tabular-nums">{point.remainingPoints}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table></details>
    </div>
  );
}

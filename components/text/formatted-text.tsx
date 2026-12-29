"use client";

import React, { Fragment, memo, useMemo, type ReactNode } from "react";
import { cellBreak, definitionsOf, parseMarkdown, pictureId, safeLink, tasksIn, type Definitions, type FoundTask, type Nodes, type Task } from "@/lib/markdown";
import { plainText } from "@/lib/plain-text";
import { Picture } from "./picture";

type Reading = { source: string; definitions: Definitions; tasks: Map<number, FoundTask>; onTick?: (task: Task, checked: boolean) => void };

const at = (node: Nodes) => node.position!.start.offset!;
const typed = (node: Nodes, { source }: Reading) => source.slice(at(node), node.position!.end.offset!);

function inside(node: Nodes, reading: Reading): ReactNode {
  return "children" in node ? node.children.map((child, index) => <Fragment key={index}>{show(child, reading)}</Fragment>) : null;
}

function linked(address: string, node: Nodes, reading: Reading, words = inside(node, reading)) {
  const href = safeLink(address);
  return href ? <a href={href} target="_blank" rel="noreferrer">{words}</a> : typed(node, reading);
}

function pictured(address: string, alt: string, node: Nodes, reading: Reading) {
  const id = pictureId(address);
  // A picture from another website would tell that site who reads this. Its address is a link instead.
  return id ? <Picture id={id} alt={alt} /> : linked(address, node, reading, alt || address);
}

function show(node: Nodes, reading: Reading): ReactNode {
  switch (node.type) {
    case "text": return node.value;
    case "break": return "\n";
    case "strong": return <strong>{inside(node, reading)}</strong>;
    case "emphasis": return <em>{inside(node, reading)}</em>;
    case "delete": return <del>{inside(node, reading)}</del>;
    case "inlineCode": return <code>{node.value}</code>;
    case "link": return linked(node.url, node, reading);
    case "image": return pictured(node.url, node.alt ?? "", node, reading);
    case "linkReference": { const to = reading.definitions.get(node.identifier); return to ? linked(to.url, node, reading) : typed(node, reading); }
    case "imageReference": { const to = reading.definitions.get(node.identifier); return to ? pictured(to.url, node.alt ?? "", node, reading) : typed(node, reading); }
    case "footnoteReference": return <sup>[{node.label ?? node.identifier}]</sup>;
    case "footnoteDefinition": return <div className="text-note"><sup>[{node.label ?? node.identifier}]</sup>{inside(node, reading)}</div>;
    case "definition": return null;
    case "paragraph": return <p>{inside(node, reading)}</p>;
    // The page and its sections have the first three levels.
    case "heading": { const Heading = `h${Math.min(node.depth + 3, 6)}` as "h4"; return <Heading data-level={Math.min(node.depth, 4)}>{inside(node, reading)}</Heading>; }
    case "thematicBreak": return <hr />;
    case "blockquote": return <blockquote>{inside(node, reading)}</blockquote>;
    case "code": return <pre tabIndex={0}><code>{node.value}</code></pre>;
    case "list": return node.ordered ? <ol start={node.start ?? 1}>{inside(node, reading)}</ol> : <ul>{inside(node, reading)}</ul>;
    case "listItem": {
      const task = reading.tasks.get(at(node));
      if (!task) return <li>{inside(node, reading)}</li>;
      return <li data-task={task.checked ? "done" : "open"}>
        <button type="button" role="checkbox" className="task-box" aria-checked={task.checked} aria-label={plainText(task.text) || "Checklist item"} disabled={!reading.onTick} onClick={() => reading.onTick?.(task, !task.checked)} />
        <div>{inside(node, reading)}</div>
      </li>;
    }
    case "table": return <div className="text-table" tabIndex={0} role="group" aria-label="Table"><table>
      <thead>{node.children.slice(0, 1).map((row) => <tr key="head">{row.children.map((cell, index) => <th key={index} style={{ textAlign: node.align?.[index] ?? undefined }}>{inCell(cell, reading)}</th>)}</tr>)}</thead>
      <tbody>{node.children.slice(1).map((row, line) => <tr key={line}>{row.children.map((cell, index) => <td key={index} style={{ textAlign: node.align?.[index] ?? undefined }}>{inCell(cell, reading)}</td>)}</tr>)}</tbody>
    </table></div>;
    default: return typed(node, reading);
  }
}

function inCell(cell: Nodes & { children: Nodes[] }, reading: Reading) {
  return cell.children.map((child, index) => <Fragment key={index}>{child.type === "text" && cellBreak.test(child.value) ? child.value.split(new RegExp(cellBreak, "gi")).join("\n") : show(child, reading)}</Fragment>);
}

/** A long text as it is meant to look. With `onTick` its checklist can be ticked right here. */
export const FormattedText = memo(function FormattedText({ value, onTick }: { value: string; onTick?: (task: Task, checked: boolean) => void }) {
  const text = useMemo(() => {
    const root = parseMarkdown(value);
    const tasks = new Map(tasksIn(value, root).map((task) => [task.start, task]));
    return { root, definitions: definitionsOf(root), tasks };
  }, [value]);
  return <div className="formatted">{inside(text.root, { source: value, definitions: text.definitions, tasks: text.tasks, onTick })}</div>;
});

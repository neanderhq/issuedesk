"use client";

import type { CSSProperties, ReactNode, Ref } from "react";
import type { DraggableAttributes, DraggableSyntheticListeners } from "@dnd-kit/core";

export function DropSlot({ ready, target }: { ready: boolean; target: boolean }) {
  return <div aria-hidden="true" data-drop-slot={ready ? "ready" : "idle"} data-target={target} />;
}

export function KanbanCard({ nodeRef, dragging, style, attributes, listeners, children }: {
  nodeRef: Ref<HTMLElement>;
  dragging: boolean;
  style: CSSProperties;
  attributes: DraggableAttributes;
  listeners: DraggableSyntheticListeners;
  children: ReactNode;
}) {
  return <article {...attributes} {...listeners} ref={nodeRef} style={style} data-carry-slot={dragging ? "" : undefined}
    className={`min-w-0 touch-pan-y cursor-grab ${dragging ? "rounded-lg" : ""}`}
    onKeyDown={event => {
      if (event.target !== event.currentTarget) return;
      if (event.key === "Enter" && !dragging) {
        event.preventDefault();
        event.currentTarget.querySelector("a")?.click();
      } else listeners?.onKeyDown?.(event);
    }}
    onClick={event => {
      if (dragging || event.defaultPrevented || !event.currentTarget.contains(event.target as Node)) return;
      if (!(event.target as HTMLElement).closest("a,button,input,[role=menu]")) event.currentTarget.querySelector("a")?.click();
    }}>
    {children}
  </article>;
}

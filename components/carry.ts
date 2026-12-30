type Point = { x: number; y: number }

// Lifts a whole row or card so that it travels with the pointer, held where it was grabbed. Its place stays behind as a
// quiet empty slot of the same size. Use it for every list that is put in order by hand:
//   pointerdown on the row, card or handle, then after 4 px of movement:  const held = carry(item, start)
//   pointermove:  held.move({ x: event.clientX, y: event.clientY }), and show a line or a gap where it will land
//   pointerup, pointercancel, Escape or unmount:  held.end()
// The copy is only a picture: no ids, no names, no focus. It lies above dialogs and is not cut by a scrolling list.
export function carry(item: HTMLElement, grabbed: Point) {
  const box = item.getBoundingClientRect(), copy = item.cloneNode(true) as HTMLElement
  let shown = copy
  if (item instanceof HTMLTableRowElement) {
    // Outside its table a row loses the widths of its columns.
    ;[...copy.children].forEach((cell, index) => { (cell as HTMLElement).style.width = `${item.children[index].getBoundingClientRect().width}px` })
    const table = item.closest("table")!.cloneNode() as HTMLElement, body = item.parentElement!.cloneNode() as HTMLElement
    Object.assign(table.style, { width: `${box.width}px`, minWidth: "0", margin: "0", tableLayout: "fixed" })
    body.append(copy); table.append(body)
    shown = document.createElement("div")
    shown.append(table)
  }
  for (const part of [shown, ...shown.querySelectorAll("*")]) for (const name of ["id", "name", "for", "autofocus"]) part.removeAttribute(name)
  shown.inert = true
  shown.setAttribute("aria-hidden", "true")
  shown.setAttribute("data-carried", "")
  shown.setAttribute("popover", "manual")
  // A tall card is cut. The pointer stays on what is left of it.
  const height = Math.min(box.height, 240), top = grabbed.y - Math.min(grabbed.y - box.top, height - 16)
  Object.assign(shown.style, { left: `${box.left}px`, top: `${top}px`, width: `${box.width}px`, height: `${height}px`, transform: "none" })
  ;(item.closest("table") ?? item).parentElement!.append(shown)
  shown.showPopover?.()
  item.setAttribute("data-carry-slot", "")
  return {
    move: ({ x, y }: Point) => { shown.style.transform = `translate(${x - grabbed.x}px, ${y - grabbed.y}px)` },
    end: () => { shown.remove(); item.removeAttribute("data-carry-slot") },
  }
}

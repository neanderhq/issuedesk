"use client"

import { useId, type ReactNode, type RefObject } from "react"
import { X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover"

type Props = {
  open: boolean
  /** Asked with false by Escape, a press outside and the close button. Keep it open while something saves, and ask before typed text is lost. */
  onOpenChange: (open: boolean) => void
  /** The button it belongs to. Something chosen in a menu belongs to the button of that menu. */
  button: RefObject<HTMLElement | null>
  title: string
  description?: string
  busy?: boolean
  children: ReactNode
}

// A few choices that belong to one button, such as Share, open at that button, so the page they are about stays in
// view. On a phone they come up from the bottom. Longer forms, creating something and questions before something is
// lost keep their window. Menus and questions that open from inside go into `children`: then it stays open under them.
export function ButtonPopover({ open, onOpenChange, button, title, description, busy, children }: Props) {
  const id = useId()
  return (
    <Popover modal open={open} onOpenChange={next => { if (!busy) onOpenChange(next) }}>
      <PopoverAnchor virtualRef={button as RefObject<HTMLElement>} />
      <PopoverContent align="end" sideOffset={8} collisionPadding={16} data-button-popover="" aria-labelledby={`${id}-title`} aria-describedby={description ? `${id}-text` : undefined}
        onOpenAutoFocus={event => {
          // The first choice, not the close button. On a phone no keyboard comes up before somebody asks for it.
          event.preventDefault()
          const popover = event.currentTarget as HTMLElement
          const first = matchMedia("(pointer: fine)").matches ? popover.querySelector<HTMLElement>("[data-popover-head] ~ * :is(input, textarea, button):not(:disabled)") : null
          ;(first ?? popover).focus({ preventScroll: true })
        }}
        onCloseAutoFocus={event => { event.preventDefault(); button.current?.focus({ preventScroll: true }) }}>
        <div data-popover-head="">
          <h2 id={`${id}-title`}>{title}</h2>
          <Button type="button" variant="ghost" size="icon" aria-label="Close" disabled={busy} onClick={() => onOpenChange(false)}><X aria-hidden="true" /></Button>
          {description && <p id={`${id}-text`}>{description}</p>}
        </div>
        {children}
      </PopoverContent>
    </Popover>
  )
}

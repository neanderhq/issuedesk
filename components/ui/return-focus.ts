"use client"

import * as React from "react"

type Focus = {
  onOpenAutoFocus?: (event: Event) => void
  onCloseAutoFocus?: (event: Event) => void
}

/** A window that opens without a trigger of its own gives the focus back to where it was. */
export function useReturnFocus({ onOpenAutoFocus, onCloseAutoFocus }: Focus) {
  const opener = React.useRef<HTMLElement | null>(null)
  return {
    onOpenAutoFocus(event: Event) {
      const active = document.activeElement as HTMLElement | null
      // An entry of a menu is gone by then, so its button takes over.
      const menu = active?.closest('[role="menu"]')
      opener.current = menu ? document.getElementById(menu.getAttribute("aria-labelledby") ?? "") : active
      onOpenAutoFocus?.(event)
    },
    onCloseAutoFocus(event: Event) {
      onCloseAutoFocus?.(event)
      if (event.defaultPrevented || !opener.current?.isConnected || opener.current === document.body) return
      event.preventDefault()
      opener.current.focus()
    },
  }
}

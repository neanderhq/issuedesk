import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// Phone-sized controls share one minimum; desktop variants retain their density.
export const phoneTarget = "max-sm:min-h-11 max-sm:min-w-11"

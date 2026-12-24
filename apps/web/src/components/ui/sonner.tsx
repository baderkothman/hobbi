"use client"

import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from "lucide-react"
import { useTheme } from "@/lib/theme"
import { useI18n } from "@/lib/i18n-context"

/** Toasts sit on regular glass, follow the Hobbi theme, and mirror in right-to-left layouts. */
const Toaster = ({ ...props }: ToasterProps) => {
  const { resolvedTheme } = useTheme()
  const { dir } = useI18n()

  return (
    <Sonner
      theme={resolvedTheme}
      dir={dir}
      position={dir === "rtl" ? "bottom-left" : "bottom-right"}
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4 text-accent-strong" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4 text-yellow-ink" />,
        error: <OctagonXIcon className="size-4 text-coral-ink" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          "--normal-bg": "var(--hb-glass-regular)",
          "--normal-text": "var(--hb-ink)",
          "--normal-border": "var(--hb-glass-rim)",
          "--border-radius": "var(--hb-radius-l)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "cn-toast backdrop-blur-[var(--hb-blur-regular)] shadow-hb-2",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }

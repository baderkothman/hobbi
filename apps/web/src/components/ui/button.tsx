import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { Slot } from "radix-ui"

/**
 * Hobbi buttons (Stitch, FD-15): 12 px radius, flat (no shadow), 44 px minimum touch target (UX law 1),
 * one teal primary per screen or card (UX law 7). `secondary` and `outline` are white with a hairline;
 * destructive actions use the coral tint and never take the primary position.
 */
const buttonVariantClasses = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-[var(--hb-radius-m)] border border-transparent bg-clip-padding font-semibold whitespace-nowrap transition-[background-color,transform,box-shadow] duration-[var(--hb-duration-fast)] ease-hobbi outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/40 active:not-aria-[haspopup]:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-[1.1em]",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground hover:bg-[var(--hb-primary-hover)]",
        surface:
          "surface text-foreground hover:bg-[color-mix(in_oklab,var(--hb-surface),var(--hb-ink)_6%)]",
        outline:
          "border-border bg-surface text-foreground hover:bg-muted aria-expanded:bg-muted",
        secondary:
          "border-border bg-surface text-foreground hover:bg-muted aria-expanded:bg-muted",
        ghost:
          "text-foreground hover:bg-muted aria-expanded:bg-muted",
        destructive:
          "bg-coral-soft text-coral-ink hover:bg-[color-mix(in_oklab,var(--hb-coral-soft),var(--hb-coral-ink)_10%)] focus-visible:ring-destructive/30",
        link: "text-accent-text underline-offset-4 hover:underline",
      },
      size: {
        default: "h-11 gap-2 px-5 text-base has-data-[icon=inline-end]:pe-4 has-data-[icon=inline-start]:ps-4",
        sm: "h-9 gap-1.5 px-3.5 text-sm has-data-[icon=inline-end]:pe-3 has-data-[icon=inline-start]:ps-3",
        lg: "h-12 gap-2 px-6 text-base",
        xs: "h-8 gap-1 px-3 text-xs",
        icon: "size-11",
        "icon-sm": "size-9",
        "icon-xs": "size-8",
        "icon-lg": "size-13",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

/**
 * Merged with `cn`, so a link styled as a button resolves conflicts the same way `Button` does
 * (`outline` and `secondary` replace the base's transparent border with the hairline).
 */
const buttonVariants = (props?: Parameters<typeof buttonVariantClasses>[0]) => cn(buttonVariantClasses(props))

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariantClasses> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={buttonVariants({ variant, size, className })}
      {...props}
    />
  )
}

export { Button, buttonVariants }

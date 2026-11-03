import { cx } from "@/components/ui";

/** The "work" W mark: two rounded strokes that interlock in the middle. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 80" aria-hidden className={className}>
      <g fill="none" strokeLinecap="round" strokeLinejoin="round" strokeWidth={18}>
        <path d="M14 13 L33 61 Q38 71 44 61 L54 43" stroke="#5f52c2" />
        <path d="M86 13 L67 61 Q62 71 56 61 L46 43" stroke="var(--bg, #fff)" strokeWidth={26} />
        <path d="M86 13 L67 61 Q62 71 56 61 L46 43" stroke="#5f52c2" />
      </g>
    </svg>
  );
}

/** Mark plus the "work" wordmark. */
export function Logo({ size = "md", textClassName }: { size?: "sm" | "md"; textClassName?: string }) {
  return (
    <span className="flex items-center gap-2 font-display font-extrabold tracking-tight text-ink">
      <LogoMark className={size === "sm" ? "h-7 w-9" : "h-8 w-10"} />
      <span className={cx(size === "sm" ? "text-[21px]" : "text-[23px]", textClassName)}>work</span>
    </span>
  );
}

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  pressed?: boolean;
  testId?: string;
  children: ReactNode;
};

export function ChromeBtn({ label, pressed, testId, className, children, type = "button", ...rest }: Props) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      data-testid={testId}
      className={cn(
        "flex size-11 shrink-0 items-center justify-center rounded-md text-muted outline-none transition-colors",
        "hover:bg-elevated hover:text-fg",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        "disabled:pointer-events-none disabled:opacity-40",
        pressed && "bg-elevated text-fg",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

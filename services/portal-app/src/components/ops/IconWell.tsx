import type { ReactNode } from "react";

type Props = {
  children: ReactNode;
  tone?: "steel" | "signal" | "ok" | "wait" | "bad" | "muted";
  size?: "sm" | "md" | "lg";
  className?: string;
};

export function IconWell({ children, tone = "steel", size = "md", className = "" }: Props) {
  return (
    <span className={`ugv-icon-well is-${tone} is-${size} ${className}`.trim()} aria-hidden>
      {children}
    </span>
  );
}

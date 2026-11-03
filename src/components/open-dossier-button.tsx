"use client";

import type { ReactNode } from "react";
import { openDossier } from "@/components/dossier/open";
import { cx } from "@/components/ui";

export function OpenDossierButton({ id, children, className, stretch }: { id: string; children: ReactNode; className?: string; stretch?: boolean }) {
  return (
    <button
      onClick={() => openDossier(id)}
      className={cx(
        "text-left",
        stretch && "after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-accent",
        className,
      )}
    >
      {children}
    </button>
  );
}

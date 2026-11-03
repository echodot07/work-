"use client";

import { useTransition } from "react";
import { X } from "lucide-react";
import { dismissGettingStartedAction } from "@/app/actions";

export function DismissGettingStarted() {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => start(() => dismissGettingStartedAction())}
      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[13px] text-muted hover:bg-surface-2 hover:text-ink"
    >
      <X aria-hidden className="size-4" /> Hide this
    </button>
  );
}

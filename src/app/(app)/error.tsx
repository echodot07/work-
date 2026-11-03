"use client";

import { useEffect } from "react";
import { CloudOff } from "lucide-react";
import { Button, EmptyState } from "@/components/ui";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <EmptyState icon={CloudOff} title="This page couldn't load" action={<Button variant="primary" onClick={reset}>Try again</Button>}>
      Something went wrong on our side. Your data and pending actions are unchanged.
      {error.digest && <span className="mt-2 block text-[12px]">Reference: {error.digest}</span>}
    </EmptyState>
  );
}

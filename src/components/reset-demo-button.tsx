"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { RotateCcw } from "lucide-react";
import { resetDemoAction } from "@/app/actions";
import { Button } from "@/components/ui";
import { useToast } from "@/components/toast";

export function ResetDemoButton() {
  const [pending, start] = useTransition();
  const router = useRouter();
  const toast = useToast();
  return (
    <Button
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await resetDemoAction();
          if (!res.ok) return toast(res.error, "error");
          toast("Demo reset to its original state.");
          router.refresh();
        })
      }
    >
      <RotateCcw className="size-4" /> Reset demo
    </Button>
  );
}

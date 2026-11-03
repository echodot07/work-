"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Database } from "lucide-react";
import { importSampleAction, removeSampleAction } from "@/app/connection-actions";
import { Button } from "@/components/ui";
import { useToast } from "@/components/toast";

export function ImportSampleButton({ remove }: { remove?: boolean }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const toast = useToast();
  return (
    <Button
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = remove ? await removeSampleAction() : await importSampleAction();
          if (!res.ok) return toast(res.error, "error");
          toast(remove ? "Sample records removed." : `Imported ${res.data} sample records. They're labelled “Sample”.`);
          router.refresh();
        })
      }
    >
      <Database className="size-4" /> {pending ? "Working…" : remove ? "Remove sample data" : "Load sample data"}
    </Button>
  );
}

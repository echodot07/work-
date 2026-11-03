"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { RefreshCw, Unplug, ShieldOff } from "lucide-react";
import { disableWriteAction, disconnectAction, syncNowAction } from "@/app/connection-actions";
import { Button } from "@/components/ui";
import { useToast } from "@/components/toast";

export function ConnectionControls({ id, sendEnabled, name }: { id: string; sendEnabled: boolean; name: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const toast = useToast();
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, msg: string) =>
    start(async () => {
      const res = await fn();
      if (!res.ok) return toast(res.error ?? "Failed", "error");
      toast(msg);
      router.refresh();
    });
  return (
    <>
      <Button size="sm" disabled={pending} onClick={() => run(() => syncNowAction(id), `Syncing ${name}… refresh in a moment.`)}>
        <RefreshCw className="size-3.5" /> Sync now
      </Button>
      {sendEnabled && (
        <Button size="sm" disabled={pending} onClick={() => run(() => disableWriteAction(id), "work will no longer perform actions here.")}>
          <ShieldOff className="size-3.5" /> Turn off {name === "Gmail" ? "sending" : "editing"}
        </Button>
      )}
      <Button
        size="sm"
        variant="danger"
        disabled={pending}
        onClick={() => {
          if (confirm(`Disconnect ${name}? work deletes everything it synced from it and revokes its access.`)) run(() => disconnectAction(id), `${name} disconnected and its data deleted.`);
        }}
      >
        <Unplug className="size-3.5" /> Disconnect
      </Button>
    </>
  );
}

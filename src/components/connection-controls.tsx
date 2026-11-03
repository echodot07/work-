"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { RefreshCw, Unplug, ShieldOff } from "lucide-react";
import { disableWriteAction, disconnectAction, syncNowAction } from "@/app/connection-actions";
import { Button } from "@/components/ui";
import { useToast } from "@/components/toast";

export function ConnectionControls({ id, sendEnabled, name, account, verb }: { id: string; sendEnabled: boolean; name: string; account: string; verb: "sending" | "editing" }) {
  const label = `${name} (${account})`;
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
      <Button size="sm" disabled={pending} onClick={() => run(() => syncNowAction(id), `Syncing ${label}… refresh in a moment.`)}>
        <RefreshCw className="size-3.5" /> Sync now
      </Button>
      {sendEnabled && (
        <Button size="sm" disabled={pending} onClick={() => run(() => disableWriteAction(id), `work will no longer perform actions through ${account}.`)}>
          <ShieldOff className="size-3.5" /> Turn off {verb}
        </Button>
      )}
      <Button
        size="sm"
        variant="danger"
        disabled={pending}
        onClick={() => {
          if (confirm(`Disconnect ${label}? work deletes everything it synced from this account and revokes its access.`)) run(() => disconnectAction(id), `${label} disconnected and its data deleted.`);
        }}
      >
        <Unplug className="size-3.5" /> Disconnect
      </Button>
    </>
  );
}

import type { Metadata } from "next";
import { requireCtx } from "@/lib/context";
import { AssistantChat } from "@/components/assistant-chat";

export const metadata: Metadata = { title: "Ask work" };

export default async function AssistantPage() {
  const ctx = await requireCtx();
  const clients = await ctx.repo.listClients();
  const scoped = clients.find((c) => c.id === ctx.scope);
  const scopeLabel = scoped ? scoped.name : "all client workspaces";
  const suggestions = scoped
    ? [`Catch me up on ${scoped.name}`, `What does ${scoped.name} need from me?`, "What's due this week?"]
    : ["What needs me today?", "What can wait until tomorrow?", "Is anything suspicious in my inbox?"];
  // key forces a fresh conversation when the client scope changes.
  return <AssistantChat key={ctx.scope ?? "all"} scopeLabel={scopeLabel} aiLabel={ctx.ai.label} external={ctx.ai.external} suggestions={suggestions} />;
}

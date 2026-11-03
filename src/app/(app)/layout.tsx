import { isAdmin, requireCtx } from "@/lib/context";
import { loadBoard } from "@/lib/services/workspace";
import { AppShell } from "@/components/shell/app-shell";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireCtx();
  const [board, actions] = await Promise.all([loadBoard(ctx), ctx.repo.listActions()]);
  return (
    <AppShell
      mode={ctx.mode}
      viewer={ctx.viewer}
      clients={board.clients}
      scope={ctx.scope}
      counts={{ now: board.now.length, approvals: actions.filter((a) => a.status === "staged").length }}
      aiLabel={ctx.ai.external ? `AI: ${ctx.ai.label}` : "AI summaries: off"}
      isAdmin={isAdmin(ctx)}
    >
      {children}
    </AppShell>
  );
}

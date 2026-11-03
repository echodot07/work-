import type { Client, Dossier, WorkRecord } from "@/lib/domain/types";

export type DossierResponse = Dossier & {
  related: WorkRecord[];
  clients: Client[];
  mode: "demo" | "live";
  tz: string;
  now: string;
  ai: { label: string; external: boolean };
};

import type { AiEngine } from "@/lib/ai/engine";
import type { Mode, Repository, Viewer } from "@/lib/data/repository";

/** Everything a request needs, already bound to one tenant. */
export interface Ctx {
  mode: Mode;
  repo: Repository;
  viewer: Viewer;
  tz: string;
  now: Date;
  /** Active client workspace, or null for "All clients". */
  scope: string | null;
  ai: AiEngine;
  selfEmails: string[];
}

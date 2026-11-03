import "server-only";
import { env } from "@/lib/env";
import { anthropicEngine } from "./anthropic";
import { localEngine, type AiEngine } from "./engine";

let cached: AiEngine | null = null;

export function getAiEngine(): AiEngine {
  if (cached) return cached;
  cached = env.anthropicApiKey ? anthropicEngine(env.anthropicApiKey, env.anthropicModel) : localEngine;
  return cached;
}

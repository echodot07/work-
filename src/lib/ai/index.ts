import "server-only";
import { env } from "@/lib/env";
import { anthropicEngine } from "./anthropic";
import { geminiEngine } from "./gemini";
import { localEngine, type AiEngine } from "./engine";

let cached: AiEngine | null = null;

export function getAiEngine(): AiEngine {
  if (cached) return cached;
  cached = env.geminiApiKey
    ? geminiEngine(env.geminiApiKey, env.geminiModel)
    : env.anthropicApiKey
      ? anthropicEngine(env.anthropicApiKey, env.anthropicModel)
      : localEngine;
  return cached;
}

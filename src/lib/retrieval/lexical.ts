import type { WorkRecord } from "@/lib/domain/types";

/** Small BM25 implementation used for in-memory (demo) search and tests. */

export function terms(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1)
    .map(stem);
}

function stem(t: string): string {
  if (t.length > 5 && t.endsWith("ing")) return t.slice(0, -3);
  if (t.length > 4 && t.endsWith("es")) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith("s") && !t.endsWith("ss")) return t.slice(0, -1);
  return t;
}

export function recordText(r: WorkRecord, clientName = ""): string {
  return [r.title, r.body, r.author.name, r.author.email ?? "", r.externalId, clientName, r.location ?? ""].join(" ");
}

export function bm25(query: string, docs: { id: string; text: string }[], k1 = 1.4, b = 0.75): Map<string, number> {
  const q = [...new Set(terms(query))];
  const scores = new Map<string, number>();
  if (!q.length || !docs.length) return scores;
  const tokenized = docs.map((d) => ({ id: d.id, toks: terms(d.text) }));
  const avg = tokenized.reduce((s, d) => s + d.toks.length, 0) / tokenized.length;
  const df = new Map<string, number>();
  for (const d of tokenized) for (const t of new Set(d.toks)) df.set(t, (df.get(t) ?? 0) + 1);
  for (const d of tokenized) {
    const tf = new Map<string, number>();
    for (const t of d.toks) tf.set(t, (tf.get(t) ?? 0) + 1);
    let s = 0;
    for (const t of q) {
      const f = tf.get(t) ?? 0;
      // Prefix match helps the command palette while typing ("prop" → "proposal").
      const prefix = f ? 0 : [...tf.keys()].filter((k) => t.length >= 3 && k.startsWith(t)).reduce((n, k) => n + (tf.get(k) ?? 0), 0) * 0.6;
      const freq = f + prefix;
      if (!freq) continue;
      const n = df.get(t) ?? 1;
      const idf = Math.log(1 + (tokenized.length - n + 0.5) / (n + 0.5));
      s += (idf * (freq * (k1 + 1))) / (freq + k1 * (1 - b + (b * d.toks.length) / avg));
    }
    if (s > 0) scores.set(d.id, s);
  }
  return scores;
}

/** Reciprocal-rank fusion of several ranked id lists. */
export function rrf(lists: string[][], k = 60): Map<string, number> {
  const out = new Map<string, number>();
  for (const list of lists) list.forEach((id, i) => out.set(id, (out.get(id) ?? 0) + 1 / (k + i + 1)));
  return out;
}

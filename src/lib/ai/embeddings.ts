import { terms } from "@/lib/retrieval/lexical";

/**
 * Embeddings. Anthropic does not offer an embeddings endpoint; when
 * VOYAGE_API_KEY is set we use Voyage AI (voyage-3.5, 1024 dims). Otherwise we
 * fall back to a local feature-hashing vector so semantic-ish search still
 * works offline. Vectors from different models are never compared: each row
 * stores `embedding_model` and queries filter on it.
 */

export const EMBEDDING_DIMS = 1024;
export const LOCAL_EMBEDDING_MODEL = "folio-hash-v1";
export const VOYAGE_MODEL = "voyage-3.5";

export interface Embedder {
  model: string;
  /** "document" for stored content, "query" for search text. */
  embed(texts: string[], kind: "document" | "query"): Promise<number[][]>;
}

function fnv32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Signed feature hashing over unigrams, bigrams and character trigrams. */
export function hashEmbed(text: string): number[] {
  const v = new Array<number>(EMBEDDING_DIMS).fill(0);
  const toks = terms(text);
  const add = (feature: string, weight: number) => {
    const h = fnv32(feature);
    v[h % EMBEDDING_DIMS] += (h & 0x80000000 ? -1 : 1) * weight;
  };
  toks.forEach((t, i) => {
    add(`u:${t}`, 1);
    if (i > 0) add(`b:${toks[i - 1]}_${t}`, 0.5);
    for (let j = 0; j + 3 <= t.length; j++) add(`c:${t.slice(j, j + 3)}`, 0.25);
  });
  const norm = Math.hypot(...v) || 1;
  return v.map((x) => x / norm);
}

export const localEmbedder: Embedder = {
  model: LOCAL_EMBEDDING_MODEL,
  async embed(texts) {
    return texts.map(hashEmbed);
  },
};

export function voyageEmbedder(apiKey: string): Embedder {
  return {
    model: VOYAGE_MODEL,
    async embed(texts, kind) {
      const res = await fetch("https://api.voyageai.com/v1/embeddings", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ input: texts, model: VOYAGE_MODEL, input_type: kind, output_dimension: EMBEDDING_DIMS }),
      });
      if (!res.ok) throw new Error(`Voyage embeddings failed: ${res.status}`);
      const json = (await res.json()) as { data: { embedding: number[]; index: number }[] };
      return json.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
    },
  };
}

export function getEmbedder(): Embedder {
  const key = process.env.VOYAGE_API_KEY;
  return key ? voyageEmbedder(key) : localEmbedder;
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}

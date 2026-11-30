import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { env } from '../config/env.js';
import { EMBEDDING_DIMENSIONS } from '../models/DocumentChunk.js';

const EMBEDDING_MODEL = 'gemini-embedding-001';
const EMBEDDING_BATCH_SIZE = 50;

let genAiClient: GoogleGenAI | null = null;
let loggedPlaceholderWarning = false;

function isPlaceholderKey(value: string | undefined): boolean {
  if (!value) {
    return true;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 || trimmed.startsWith('your-');
}

export function isGeminiConfigured(): boolean {
  return !isPlaceholderKey(env.GEMINI_API_KEY);
}

function getGenAiClient(): GoogleGenAI | null {
  if (isPlaceholderKey(env.GEMINI_API_KEY)) {
    if (env.NODE_ENV === 'production') {
      throw new Error('GEMINI_API_KEY is required in production for embeddings');
    }
    if (!loggedPlaceholderWarning) {
      loggedPlaceholderWarning = true;
      console.warn(
        '[embeddings] Placeholder or missing GEMINI_API_KEY detected; using deterministic dev fallback vectors (768d). Set a real GEMINI_API_KEY for Gemini gemini-embedding-001.',
      );
    }
    return null;
  }

  if (!genAiClient) {
    genAiClient = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY! });
  }
  return genAiClient;
}

/**
 * Deterministic L2-normalized 768-dim fallback vector for local dev when no
 * real GEMINI_API_KEY is configured yet.
 */
function buildDevFallbackEmbedding(text: string): number[] {
  const vector = new Array<number>(EMBEDDING_DIMENSIONS);
  let blockIndex = 0;
  let offset = 0;

  while (offset < EMBEDDING_DIMENSIONS) {
    const digest = crypto
      .createHash('sha256')
      .update(`${blockIndex}:${text}`)
      .digest();

    for (let i = 0; i + 4 <= digest.length && offset < EMBEDDING_DIMENSIONS; i += 4) {
      const intVal = digest.readInt32BE(i);
      vector[offset++] = intVal / 0x80000000;
    }
    blockIndex++;
  }

  const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0)) || 1;
  return vector.map((v) => v / norm);
}

export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) {
    return [];
  }

  const client = getGenAiClient();
  if (!client) {
    return texts.map((text) => buildDevFallbackEmbedding(text));
  }

  const allEmbeddings: number[][] = [];

  for (let i = 0; i < texts.length; i += EMBEDDING_BATCH_SIZE) {
    const batch = texts.slice(i, i + EMBEDDING_BATCH_SIZE);
    const response = await client.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: batch,
      config: {
        outputDimensionality: EMBEDDING_DIMENSIONS,
      },
    });

    const embeddings = response.embeddings ?? [];
    if (embeddings.length !== batch.length) {
      throw new Error(
        `Gemini embedding count mismatch: expected ${batch.length}, received ${embeddings.length}`,
      );
    }

    for (const item of embeddings) {
      const values = item.values;
      if (!values || values.length !== EMBEDDING_DIMENSIONS) {
        throw new Error(
          `Invalid Gemini embedding dimensions: expected ${EMBEDDING_DIMENSIONS}, got ${values?.length ?? 0}`,
        );
      }
      allEmbeddings.push(values);
    }
  }

  return allEmbeddings;
}

import crypto from 'node:crypto';
import mongoose from 'mongoose';
import type {
  Citation,
  RetrieveDocumentsResponse,
  RetrievedChunkDto,
} from '@kora/shared';
import { redis } from '../config/redis.js';
import { VECTOR_INDEX_NAME } from '../config/vectorIndexes.js';
import { DocumentChunkModel } from '../models/DocumentChunk.js';
import { AppError } from '../utils/errors.js';
import { embedTexts, isGeminiConfigured } from './embedding.service.js';

const RAG_CACHE_TTL_SECONDS = 300;
const RRF_K = 60;
const MAX_SNIPPET_LENGTH = 240;
const MIN_REAL_VECTOR_SCORE = 0.2;

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'what',
  'when',
  'where',
  'which',
  'who',
  'whom',
  'whose',
  'why',
  'how',
  'are',
  'was',
  'were',
  'been',
  'being',
  'have',
  'has',
  'had',
  'does',
  'did',
  'can',
  'could',
  'should',
  'would',
  'will',
  'shall',
  'may',
  'might',
  'must',
  'about',
  'into',
  'onto',
  'upon',
  'over',
  'under',
  'between',
  'through',
  'during',
  'before',
  'after',
  'above',
  'below',
  'than',
  'then',
  'there',
  'their',
  'them',
  'they',
  'these',
  'those',
  'your',
  'yours',
  'our',
  'ours',
  'you',
]);

export interface RetrieveRelevantChunksParams {
  userId: string;
  query: string;
  documentIds?: string[];
  topK?: number;
}

export interface RawChunkCandidate {
  chunkId: string;
  documentId: string;
  fileName: string;
  pageNumber?: number;
  chunkIndex: number;
  content: string;
  score: number;
}

interface CachedSearchPayload {
  chunks: RetrievedChunkDto[];
  citations: Citation[];
}

function buildCacheKey(
  userId: string,
  query: string,
  sortedDocIds: string[],
  topK: number,
): string {
  const normalizedQuery = query.trim().toLowerCase().replace(/\s+/g, ' ');
  const digest = crypto
    .createHash('sha256')
    .update(JSON.stringify({ q: normalizedQuery, d: sortedDocIds, k: topK }))
    .digest('hex');
  return `rag:search:${userId}:${digest}`;
}

function isSearchNotReadyError(err: unknown): boolean {
  if (!(err instanceof Error)) {
    return false;
  }
  const msg = err.message.toLowerCase();
  const codeName = (err as { codeName?: string }).codeName?.toLowerCase() ?? '';
  return (
    codeName.includes('searchnotenabled') ||
    codeName.includes('atlassearch') ||
    codeName.includes('indexnotfound') ||
    msg.includes('mongot') ||
    msg.includes('vectorsearch') ||
    msg.includes('search index') ||
    msg.includes('not ready') ||
    msg.includes('connection refused')
  );
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function tokenizeQuery(query: string): string[] {
  const rawTokens = query.toLowerCase().match(/[a-z0-9_.-]{2,}/g) ?? [];
  const uniqueTokens = [...new Set(rawTokens)];
  const meaningful = uniqueTokens.filter((token) => !STOP_WORDS.has(token));
  const selected = meaningful.length > 0 ? meaningful : uniqueTokens;
  return selected.slice(0, 12);
}

function buildSnippet(content: string): string {
  const collapsed = content.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= MAX_SNIPPET_LENGTH) {
    return collapsed;
  }
  return `${collapsed.slice(0, MAX_SNIPPET_LENGTH - 3).trimEnd()}...`;
}

async function runVectorSearch(
  userObjectId: mongoose.Types.ObjectId,
  docObjectIds: mongoose.Types.ObjectId[] | null,
  queryVector: number[],
  topK: number,
): Promise<RawChunkCandidate[]> {
  const filter: Record<string, unknown> = { userId: userObjectId };
  if (docObjectIds) {
    filter.documentId = { $in: docObjectIds };
  }

  const limit = topK * 2;
  const numCandidates = Math.max(topK * 10, 50);

  try {
    const docs = await DocumentChunkModel.aggregate<{
      _id: mongoose.Types.ObjectId;
      documentId: mongoose.Types.ObjectId;
      fileName: string;
      pageNumber?: number | null;
      chunkIndex: number;
      content: string;
      score: number;
    }>([
      {
        $vectorSearch: {
          index: VECTOR_INDEX_NAME,
          path: 'embedding',
          queryVector,
          numCandidates,
          limit,
          filter,
        },
      },
      {
        $project: {
          _id: 1,
          documentId: 1,
          fileName: 1,
          pageNumber: 1,
          chunkIndex: 1,
          content: 1,
          score: { $meta: 'vectorSearchScore' },
        },
      },
    ]);

    return docs.map((d) => ({
      chunkId: d._id.toString(),
      documentId: d.documentId.toString(),
      fileName: d.fileName,
      ...(typeof d.pageNumber === 'number' && d.pageNumber > 0
        ? { pageNumber: d.pageNumber }
        : {}),
      chunkIndex: d.chunkIndex,
      content: d.content,
      score: d.score ?? 0,
    }));
  } catch (err) {
    if (!isSearchNotReadyError(err)) {
      throw err;
    }

    console.warn(
      `[retrieval] $vectorSearch unavailable ("${
        err instanceof Error ? err.message : String(err)
      }"); using scoped cosine fallback`,
    );

    const candidates = await DocumentChunkModel.find(filter)
      .select('_id documentId fileName pageNumber chunkIndex content embedding')
      .lean();

    return candidates
      .map((c) => ({
        chunkId: c._id.toString(),
        documentId: c.documentId.toString(),
        fileName: c.fileName,
        ...(typeof c.pageNumber === 'number' && c.pageNumber > 0
          ? { pageNumber: c.pageNumber }
          : {}),
        chunkIndex: c.chunkIndex,
        content: c.content,
        score: cosineSimilarity(queryVector, c.embedding),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }
}

async function runKeywordSearch(
  userObjectId: mongoose.Types.ObjectId,
  docObjectIds: mongoose.Types.ObjectId[] | null,
  query: string,
  topK: number,
): Promise<RawChunkCandidate[]> {
  const tokens = tokenizeQuery(query);
  if (tokens.length === 0) {
    return [];
  }

  const filter: Record<string, unknown> = {
    userId: userObjectId,
    $or: tokens.map((token) => ({
      content: { $regex: escapeRegex(token), $options: 'i' },
    })),
  };

  if (docObjectIds) {
    filter.documentId = { $in: docObjectIds };
  }

  const docs = await DocumentChunkModel.find(filter)
    .select('_id documentId fileName pageNumber chunkIndex content')
    .limit(Math.max(topK * 4, 20))
    .lean();

  const tokenRegexes = tokens.map((t) => new RegExp(escapeRegex(t), 'gi'));

  return docs
    .map((d) => {
      let uniqueHits = 0;
      let totalHits = 0;

      for (const regex of tokenRegexes) {
        const matches = d.content.match(regex);
        if (matches && matches.length > 0) {
          uniqueHits++;
          totalHits += matches.length;
        }
      }

      const lexicalScore =
        uniqueHits / tokens.length + Math.min(totalHits, 10) * 0.01;

      return {
        chunkId: d._id.toString(),
        documentId: d.documentId.toString(),
        fileName: d.fileName,
        ...(typeof d.pageNumber === 'number' && d.pageNumber > 0
          ? { pageNumber: d.pageNumber }
          : {}),
        chunkIndex: d.chunkIndex,
        content: d.content,
        score: lexicalScore,
      };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK * 2);
}

export function fuseWithRrf(
  vectorResults: RawChunkCandidate[],
  keywordResults: RawChunkCandidate[],
  topK: number,
): RetrievedChunkDto[] {
  const fused = new Map<
    string,
    {
      chunk: RawChunkCandidate;
      rrfScore: number;
      vectorScore?: number;
      hasKeywordMatch: boolean;
    }
  >();

  vectorResults.forEach((item, index) => {
    const rankContribution = 1 / (RRF_K + index + 1);
    fused.set(item.chunkId, {
      chunk: item,
      rrfScore: rankContribution,
      vectorScore: item.score,
      hasKeywordMatch: false,
    });
  });

  keywordResults.forEach((item, index) => {
    const rankContribution = 1 / (RRF_K + index + 1);
    const existing = fused.get(item.chunkId);
    if (existing) {
      existing.rrfScore += rankContribution;
      existing.hasKeywordMatch = true;
    } else {
      fused.set(item.chunkId, {
        chunk: item,
        rrfScore: rankContribution,
        hasKeywordMatch: true,
      });
    }
  });

  const minVectorThreshold = isGeminiConfigured() ? MIN_REAL_VECTOR_SCORE : 0;

  return Array.from(fused.values())
    .filter(
      (entry) =>
        entry.hasKeywordMatch ||
        (entry.vectorScore !== undefined && entry.vectorScore >= minVectorThreshold),
    )
    .sort((a, b) => {
      if (b.rrfScore !== a.rrfScore) {
        return b.rrfScore - a.rrfScore;
      }
      return a.chunk.chunkIndex - b.chunk.chunkIndex;
    })
    .slice(0, topK)
    .map((entry) => ({
      chunkId: entry.chunk.chunkId,
      documentId: entry.chunk.documentId,
      fileName: entry.chunk.fileName,
      ...(entry.chunk.pageNumber !== undefined
        ? { pageNumber: entry.chunk.pageNumber }
        : {}),
      chunkIndex: entry.chunk.chunkIndex,
      content: entry.chunk.content,
      score: Number(entry.rrfScore.toFixed(6)),
    }));
}

function buildCitations(chunks: RetrievedChunkDto[]): Citation[] {
  return chunks.map((chunk, index) => ({
    citationIndex: index + 1,
    documentId: chunk.documentId,
    fileName: chunk.fileName,
    ...(chunk.pageNumber !== undefined ? { pageNumber: chunk.pageNumber } : {}),
    snippet: buildSnippet(chunk.content),
  }));
}

export async function retrieveRelevantChunks({
  userId,
  query,
  documentIds,
  topK = 5,
}: RetrieveRelevantChunksParams): Promise<RetrieveDocumentsResponse> {
  if (!mongoose.isValidObjectId(userId)) {
    throw AppError.badRequest('Invalid user ID');
  }

  const sortedDocIds = [...new Set(documentIds ?? [])].sort();
  for (const docId of sortedDocIds) {
    if (!mongoose.isValidObjectId(docId)) {
      throw AppError.badRequest(`Invalid document ID "${docId}"`);
    }
  }

  const cacheKey = buildCacheKey(userId, query, sortedDocIds, topK);

  if (redis.status === 'ready') {
    try {
      const cachedRaw = await redis.get(cacheKey);
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw) as CachedSearchPayload;
        return {
          chunks: parsed.chunks,
          citations: parsed.citations,
          cached: true,
        };
      }
    } catch (err) {
      console.warn(
        '[retrieval] Redis cache read failed:',
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  const userObjectId = new mongoose.Types.ObjectId(userId);
  const docObjectIds =
    sortedDocIds.length > 0
      ? sortedDocIds.map((id) => new mongoose.Types.ObjectId(id))
      : null;

  const [queryVector] = await embedTexts([query]);
  if (!queryVector) {
    throw new Error('Failed to generate query embedding');
  }

  const [vectorResults, keywordResults] = await Promise.all([
    runVectorSearch(userObjectId, docObjectIds, queryVector, topK),
    runKeywordSearch(userObjectId, docObjectIds, query, topK),
  ]);

  const chunks = fuseWithRrf(vectorResults, keywordResults, topK);
  const citations = buildCitations(chunks);

  if (redis.status === 'ready') {
    try {
      const payload: CachedSearchPayload = { chunks, citations };
      await redis.set(
        cacheKey,
        JSON.stringify(payload),
        'EX',
        RAG_CACHE_TTL_SECONDS,
      );
    } catch (err) {
      console.warn(
        '[retrieval] Redis cache write failed:',
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  return {
    chunks,
    citations,
    cached: false,
  };
}

export async function invalidateUserRagCache(userId: string): Promise<void> {
  if (redis.status !== 'ready') {
    return;
  }

  try {
    const pattern = `rag:search:${userId}:*`;
    const keysToDelete: string[] = [];

    await new Promise<void>((resolve, reject) => {
      const stream = redis.scanStream({ match: pattern, count: 100 });
      stream.on('data', (keys: string[]) => {
        for (const key of keys) {
          keysToDelete.push(key);
        }
      });
      stream.on('end', () => resolve());
      stream.on('error', (err) => reject(err));
    });

    if (keysToDelete.length > 0) {
      await redis.del(...keysToDelete);
    }
  } catch (err) {
    console.warn(
      `[retrieval] Failed to invalidate RAG cache for user "${userId}":`,
      err instanceof Error ? err.message : String(err),
    );
  }
}

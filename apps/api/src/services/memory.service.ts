import crypto from 'node:crypto';
import mongoose from 'mongoose';
import type { MemoryItemDto } from '@kora/shared';
import { VECTOR_INDEX_NAME } from '../config/vectorIndexes.js';
import {
  ChatMemoryModel,
  toMemoryItemDto,
  type MemoryKind,
} from '../models/ChatMemory.js';
import { AppError } from '../utils/errors.js';
import {
  cosineSimilarity,
  escapeRegex,
  isSearchNotReadyError,
  tokenizeQuery,
} from '../utils/search.js';
import { embedTexts, isGeminiConfigured } from './embedding.service.js';

const RRF_K = 60;
const MIN_MEMORY_VECTOR_SCORE = 0.25;
const MAX_USER_MESSAGE_LENGTH = 600;
const MAX_ASSISTANT_MESSAGE_LENGTH = 1000;
const MAX_FACT_LENGTH = 280;
const MAX_FACTS_PER_TURN = 3;

const DURABLE_FACT_PATTERNS: readonly RegExp[] = [
  /\bmy\s+[a-z0-9 _-]{2,40}\s+(?:is|are)\b/i,
  /\bi\s+(?:prefer|use|work\s+(?:on|at|with)|live\s+in|am\s+using)\b/i,
  /\bwe\s+(?:use|prefer|deploy|run|host)\b/i,
  /\bour\s+[a-z0-9 _-]{2,40}\s+(?:is|are)\b/i,
  /\bremember\s+that\b/i,
];

export interface RecalledMemory {
  id: string;
  threadId?: string;
  kind: MemoryKind;
  content: string;
  score: number;
  createdAt: Date;
}

export interface RecallCrossChatMemoriesParams {
  userId: string;
  currentThreadId?: string;
  query: string;
  topK?: number;
}

export interface IndexTurnMemoryParams {
  userId: string;
  threadId: string;
  userMessage: string;
  assistantMessage: string;
}

interface RawMemoryCandidate {
  id: string;
  threadId?: string;
  kind: MemoryKind;
  content: string;
  score: number;
  createdAt: Date;
}

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function clipText(value: string, maxLength: number): string {
  const collapsed = collapseWhitespace(value);
  if (collapsed.length <= maxLength) {
    return collapsed;
  }
  return `${collapsed.slice(0, maxLength - 3).trimEnd()}...`;
}

function sha256Prefix(input: string, length = 24): string {
  return crypto.createHash('sha256').update(input).digest('hex').slice(0, length);
}

function extractDurableUserFacts(userMessage: string): string[] {
  const sentences = userMessage
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => collapseWhitespace(s))
    .filter((s) => s.length >= 12 && s.length <= MAX_FACT_LENGTH && !s.endsWith('?'));

  const facts: string[] = [];
  const seen = new Set<string>();

  for (const sentence of sentences) {
    const matchesPattern = DURABLE_FACT_PATTERNS.some((pattern) =>
      pattern.test(sentence),
    );
    if (!matchesPattern) {
      continue;
    }

    const normalized = sentence.toLowerCase();
    if (seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    facts.push(sentence);

    if (facts.length >= MAX_FACTS_PER_TURN) {
      break;
    }
  }

  return facts;
}

async function runMemoryVectorSearch(
  userObjectId: mongoose.Types.ObjectId,
  currentThreadObjectId: mongoose.Types.ObjectId | null,
  queryVector: number[],
  topK: number,
): Promise<RawMemoryCandidate[]> {
  const limit = Math.max(topK * 2, 10);
  const vectorLimit = Math.max(topK * 3, 15);
  const numCandidates = Math.max(topK * 10, 50);

  const pipeline: mongoose.PipelineStage[] = [
    {
      $vectorSearch: {
        index: VECTOR_INDEX_NAME,
        path: 'embedding',
        queryVector,
        numCandidates,
        limit: vectorLimit,
        filter: { userId: userObjectId },
      },
    },
  ];

  if (currentThreadObjectId) {
    pipeline.push({
      $match: { threadId: { $ne: currentThreadObjectId } },
    });
  }

  pipeline.push(
    {
      $project: {
        _id: 1,
        threadId: 1,
        kind: 1,
        content: 1,
        createdAt: 1,
        score: { $meta: 'vectorSearchScore' },
      },
    },
    { $limit: limit },
  );

  try {
    const docs = await ChatMemoryModel.aggregate<{
      _id: mongoose.Types.ObjectId;
      threadId?: mongoose.Types.ObjectId | null;
      kind: MemoryKind;
      content: string;
      createdAt: Date;
      score: number;
    }>(pipeline);

    return docs.map((d) => ({
      id: d._id.toString(),
      ...(d.threadId ? { threadId: d.threadId.toString() } : {}),
      kind: d.kind,
      content: d.content,
      createdAt: d.createdAt,
      score: d.score ?? 0,
    }));
  } catch (err) {
    if (!isSearchNotReadyError(err)) {
      throw err;
    }

    console.warn(
      `[memory] $vectorSearch unavailable ("${
        err instanceof Error ? err.message : String(err)
      }"); using scoped cosine fallback`,
    );

    const filter: Record<string, unknown> = { userId: userObjectId };
    if (currentThreadObjectId) {
      filter.threadId = { $ne: currentThreadObjectId };
    }

    const candidates = await ChatMemoryModel.find(filter)
      .select('_id threadId kind content embedding createdAt')
      .lean();

    return candidates
      .map((m) => ({
        id: m._id.toString(),
        ...(m.threadId ? { threadId: m.threadId.toString() } : {}),
        kind: m.kind,
        content: m.content,
        createdAt: m.createdAt,
        score: cosineSimilarity(queryVector, m.embedding),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }
}

async function runMemoryKeywordSearch(
  userObjectId: mongoose.Types.ObjectId,
  currentThreadObjectId: mongoose.Types.ObjectId | null,
  query: string,
  topK: number,
): Promise<RawMemoryCandidate[]> {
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

  if (currentThreadObjectId) {
    filter.threadId = { $ne: currentThreadObjectId };
  }

  const docs = await ChatMemoryModel.find(filter)
    .select('_id threadId kind content createdAt')
    .sort({ createdAt: -1 })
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
        id: d._id.toString(),
        ...(d.threadId ? { threadId: d.threadId.toString() } : {}),
        kind: d.kind,
        content: d.content,
        createdAt: d.createdAt,
        score: lexicalScore,
      };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK * 2);
}

function fuseMemoriesWithRrf(
  vectorResults: RawMemoryCandidate[],
  keywordResults: RawMemoryCandidate[],
  topK: number,
): RecalledMemory[] {
  const fused = new Map<
    string,
    {
      memory: RawMemoryCandidate;
      rrfScore: number;
      vectorScore?: number;
      hasKeywordMatch: boolean;
    }
  >();

  vectorResults.forEach((item, index) => {
    fused.set(item.id, {
      memory: item,
      rrfScore: 1 / (RRF_K + index + 1),
      vectorScore: item.score,
      hasKeywordMatch: false,
    });
  });

  keywordResults.forEach((item, index) => {
    const rankContribution = 1 / (RRF_K + index + 1);
    const existing = fused.get(item.id);
    if (existing) {
      existing.rrfScore += rankContribution;
      existing.hasKeywordMatch = true;
    } else {
      fused.set(item.id, {
        memory: item,
        rrfScore: rankContribution,
        hasKeywordMatch: true,
      });
    }
  });

  // In local dev without GEMINI_API_KEY, deterministic SHA-256 vectors have ~0
  // cosine similarity across paraphrased strings, so requiring keyword overlap
  // OR high vector score avoids recalling unrelated threads.
  const minVectorThreshold = isGeminiConfigured() ? MIN_MEMORY_VECTOR_SCORE : 0.25;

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
      if (a.memory.kind !== b.memory.kind) {
        return a.memory.kind === 'user_fact' ? -1 : 1;
      }
      return b.memory.createdAt.getTime() - a.memory.createdAt.getTime();
    })
    .slice(0, topK)
    .map((entry) => ({
      id: entry.memory.id,
      ...(entry.memory.threadId ? { threadId: entry.memory.threadId } : {}),
      kind: entry.memory.kind,
      content: entry.memory.content,
      score: Number(entry.rrfScore.toFixed(6)),
      createdAt: entry.memory.createdAt,
    }));
}

export async function recallCrossChatMemories({
  userId,
  currentThreadId,
  query,
  topK = 5,
}: RecallCrossChatMemoriesParams): Promise<RecalledMemory[]> {
  if (!mongoose.isValidObjectId(userId)) {
    throw AppError.badRequest('Invalid user ID');
  }
  if (currentThreadId && !mongoose.isValidObjectId(currentThreadId)) {
    throw AppError.badRequest('Invalid thread ID');
  }

  const trimmedQuery = collapseWhitespace(query);
  if (!trimmedQuery) {
    return [];
  }

  const userObjectId = new mongoose.Types.ObjectId(userId);
  const currentThreadObjectId = currentThreadId
    ? new mongoose.Types.ObjectId(currentThreadId)
    : null;

  const [queryVector] = await embedTexts([trimmedQuery]);
  if (!queryVector) {
    throw new Error('Failed to generate query embedding for memory recall');
  }

  const [vectorResults, keywordResults] = await Promise.all([
    runMemoryVectorSearch(userObjectId, currentThreadObjectId, queryVector, topK),
    runMemoryKeywordSearch(userObjectId, currentThreadObjectId, trimmedQuery, topK),
  ]);

  return fuseMemoriesWithRrf(vectorResults, keywordResults, topK);
}

export async function indexTurnMemory({
  userId,
  threadId,
  userMessage,
  assistantMessage,
}: IndexTurnMemoryParams): Promise<void> {
  if (!mongoose.isValidObjectId(userId) || !mongoose.isValidObjectId(threadId)) {
    return;
  }

  const clippedUser = clipText(userMessage, MAX_USER_MESSAGE_LENGTH);
  const clippedAssistant = clipText(assistantMessage, MAX_ASSISTANT_MESSAGE_LENGTH);
  if (!clippedUser || !clippedAssistant) {
    return;
  }

  const userObjectId = new mongoose.Types.ObjectId(userId);
  const threadObjectId = new mongoose.Types.ObjectId(threadId);

  const turnContent = `User asked/stated: ${clippedUser} | Assistant answered: ${clippedAssistant}`;
  const turnDedupeKey = `turn:${threadId}:${sha256Prefix(`${clippedUser}\n${clippedAssistant}`)}`;

  const records: Array<{
    kind: MemoryKind;
    content: string;
    dedupeKey: string;
  }> = [
    {
      kind: 'turn_summary',
      content: turnContent,
      dedupeKey: turnDedupeKey,
    },
  ];

  const extractedFacts = extractDurableUserFacts(userMessage);
  for (const fact of extractedFacts) {
    records.push({
      kind: 'user_fact',
      content: fact,
      dedupeKey: `fact:${sha256Prefix(fact.toLowerCase())}`,
    });
  }

  const embeddings = await embedTexts(records.map((r) => r.content));

  await Promise.all(
    records.map(async (record, index) => {
      const embedding = embeddings[index];
      if (!embedding) {
        return;
      }

      try {
        await ChatMemoryModel.updateOne(
          { userId: userObjectId, dedupeKey: record.dedupeKey },
          {
            $setOnInsert: {
              userId: userObjectId,
              threadId: threadObjectId,
              kind: record.kind,
              content: record.content,
              embedding,
              dedupeKey: record.dedupeKey,
            },
          },
          { upsert: true },
        );
      } catch (err) {
        // Ignore duplicate key races on dedupeKey
        if (
          typeof err === 'object' &&
          err !== null &&
          'code' in err &&
          (err as { code?: unknown }).code === 11000
        ) {
          return;
        }
        throw err;
      }
    }),
  );
}

export async function listUserMemories(userId: string): Promise<MemoryItemDto[]> {
  if (!mongoose.isValidObjectId(userId)) {
    throw AppError.badRequest('Invalid user ID');
  }

  const docs = await ChatMemoryModel.find({
    userId: new mongoose.Types.ObjectId(userId),
  })
    .sort({ createdAt: -1 })
    .limit(100);

  return docs.map(toMemoryItemDto);
}

export async function deleteUserMemory(
  userId: string,
  memoryId: string,
): Promise<void> {
  if (!mongoose.isValidObjectId(userId)) {
    throw AppError.badRequest('Invalid user ID');
  }
  if (!mongoose.isValidObjectId(memoryId)) {
    throw AppError.badRequest('Invalid memory ID');
  }

  const deleted = await ChatMemoryModel.findOneAndDelete({
    _id: new mongoose.Types.ObjectId(memoryId),
    userId: new mongoose.Types.ObjectId(userId),
  });

  if (!deleted) {
    throw AppError.notFound('Memory not found');
  }
}

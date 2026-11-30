import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { streamText, type ModelMessage } from 'ai';
import mongoose from 'mongoose';
import type {
  Citation,
  MessageDto,
  RetrieveDocumentsResponse,
  RetrievedChunkDto,
  ThreadDto,
} from '@kora/shared';
import { env } from '../config/env.js';
import { ChatMemoryModel } from '../models/ChatMemory.js';
import { DocumentModel } from '../models/Document.js';
import { MessageModel, toMessageDto } from '../models/Message.js';
import { ThreadModel, toThreadDto, type ThreadDocument } from '../models/Thread.js';
import { AppError } from '../utils/errors.js';
import { tokenizeQuery } from '../utils/search.js';
import { isGeminiConfigured } from './embedding.service.js';
import { recallCrossChatMemories, type RecalledMemory } from './memory.service.js';
import { retrieveRelevantChunks } from './retrieval.service.js';

const GEMINI_CHAT_MODEL = 'gemini-2.5-flash';
const RECENT_MESSAGE_LIMIT = 12;
const THREAD_TITLE_MAX_LENGTH = 50;

export interface PreparedChatContext {
  thread: ThreadDocument;
  userMessage: MessageDto;
  citations: Citation[];
  chunks: RetrievedChunkDto[];
  recalledMemories: RecalledMemory[];
  recentMessages: ModelMessage[];
  hasAttachedDocuments: boolean;
}

function buildThreadTitle(prompt: string): string {
  const collapsed = prompt.replace(/\s+/g, ' ').trim();
  if (!collapsed) {
    return 'New Chat';
  }
  if (collapsed.length <= THREAD_TITLE_MAX_LENGTH) {
    return collapsed;
  }
  return `${collapsed.slice(0, THREAD_TITLE_MAX_LENGTH - 3).trimEnd()}...`;
}

function buildSnippet(content: string): string {
  const collapsed = content.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= 240) {
    return collapsed;
  }
  return `${collapsed.slice(0, 237).trimEnd()}...`;
}

function filterAutoRetrievedResult(
  result: RetrieveDocumentsResponse,
  query: string,
): RetrieveDocumentsResponse {
  if (isGeminiConfigured() || result.chunks.length === 0) {
    return result;
  }

  const tokens = tokenizeQuery(query);
  if (tokens.length === 0) {
    return { chunks: [], citations: [], cached: result.cached };
  }

  const matchedChunks = result.chunks.filter((chunk) => {
    const haystack = `${chunk.fileName} ${chunk.content}`.toLowerCase();
    return tokens.some((token) => haystack.includes(token));
  });

  const citations: Citation[] = matchedChunks.map((chunk, index) => ({
    citationIndex: index + 1,
    documentId: chunk.documentId,
    fileName: chunk.fileName,
    ...(chunk.pageNumber !== undefined ? { pageNumber: chunk.pageNumber } : {}),
    snippet: buildSnippet(chunk.content),
  }));

  return {
    chunks: matchedChunks,
    citations,
    cached: result.cached,
  };
}

function buildSystemPrompt(params: {
  chunks: RetrievedChunkDto[];
  recalledMemories: RecalledMemory[];
  hasAttachedDocuments: boolean;
}): string {
  const { chunks, recalledMemories, hasAttachedDocuments } = params;
  const sections: string[] = [
    'You are Kora AI, an accurate, concise, and helpful assistant.',
    'Follow these grounding rules strictly:',
    '1. When using facts from Retrieved Document Context, cite the corresponding source inline as [1], [2], etc.',
    '2. Never invent citation numbers or claim facts from documents that are not present in the Retrieved Document Context.',
    '3. When Recalled Cross-Chat Memories are provided and relevant to the user question, use them naturally and accurately.',
  ];

  if (hasAttachedDocuments && chunks.length === 0) {
    sections.push(
      'CRITICAL: The user explicitly attached document(s) to this message, but no relevant excerpts matched their query. Refuse to fabricate or guess facts from the attached documents, and clearly inform the user that the attached documents do not contain relevant information to answer this question.',
    );
  }

  if (recalledMemories.length > 0) {
    const memoryLines = recalledMemories.map(
      (m, idx) => `- Memory ${idx + 1} (${m.kind}): ${m.content}`,
    );
    sections.push(
      `[Recalled Cross-Chat Memories]\n${memoryLines.join('\n')}`,
    );
  }

  if (chunks.length > 0) {
    const chunkLines = chunks.map((chunk, idx) => {
      const pageLabel =
        chunk.pageNumber !== undefined ? ` (page ${chunk.pageNumber})` : '';
      return `[${idx + 1}] ${chunk.fileName}${pageLabel}\n${chunk.content}`;
    });
    sections.push(
      `[Retrieved Document Context]\n${chunkLines.join('\n\n')}`,
    );
  }

  return sections.join('\n\n');
}

function extractReadableMemoryText(memory: RecalledMemory): string {
  if (memory.kind === 'user_fact') {
    return memory.content;
  }
  const prefix = 'User asked/stated: ';
  const sep = ' | Assistant answered: ';
  const withoutPrefix = memory.content.startsWith(prefix)
    ? memory.content.slice(prefix.length)
    : memory.content;
  const sepIdx = withoutPrefix.indexOf(sep);
  return sepIdx >= 0 ? withoutPrefix.slice(0, sepIdx) : withoutPrefix;
}

function buildDevFallbackReply(params: {
  prompt: string;
  chunks: RetrievedChunkDto[];
  citations: Citation[];
  recalledMemories: RecalledMemory[];
  hasAttachedDocuments: boolean;
}): string {
  const { prompt, chunks, citations, recalledMemories, hasAttachedDocuments } =
    params;

  if (hasAttachedDocuments && citations.length === 0) {
    return 'I checked the attached document(s), but no relevant excerpts matched your query. I cannot fabricate details that are not present in the attached documents.';
  }

  const parts: string[] = [];

  if (recalledMemories.length > 0) {
    const memoryNotes = recalledMemories
      .slice(0, 3)
      .map((m) => `- ${extractReadableMemoryText(m)}`);
    parts.push(
      `From our earlier conversations, here is what I recall:\n${memoryNotes.join('\n')}`,
    );
  }

  if (citations.length > 0) {
    const citationNotes = citations.map((citation, idx) => {
      const chunk = chunks[idx];
      const pageLabel =
        citation.pageNumber !== undefined ? ` (page ${citation.pageNumber})` : '';
      const excerpt = chunk ? chunk.content.replace(/\s+/g, ' ').trim() : citation.snippet;
      const clippedExcerpt =
        excerpt.length > 260 ? `${excerpt.slice(0, 257).trimEnd()}...` : excerpt;
      return `- **${citation.fileName}**${pageLabel}: ${clippedExcerpt} [${citation.citationIndex}]`;
    });
    parts.push(
      `Based on your documents, here are the relevant details:\n${citationNotes.join('\n')}`,
    );
  }

  if (parts.length === 0) {
    const clippedPrompt =
      prompt.length > 160 ? `${prompt.slice(0, 157).trimEnd()}...` : prompt;
    parts.push(
      `Received: "${clippedPrompt}". (Local dev fallback stream active — configure GEMINI_API_KEY for live Gemini 2.5 Flash responses.)`,
    );
  }

  return parts.join('\n\n');
}

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function* streamDevFallbackTokens(params: {
  prompt: string;
  chunks: RetrievedChunkDto[];
  citations: Citation[];
  recalledMemories: RecalledMemory[];
  hasAttachedDocuments: boolean;
  signal: AbortSignal;
}): AsyncGenerator<string> {
  const fullText = buildDevFallbackReply(params);
  const tokens = fullText.match(/\S+\s*/g) ?? [fullText];
  const chunkSize = 3;

  for (let i = 0; i < tokens.length; i += chunkSize) {
    if (params.signal.aborted) {
      return;
    }
    yield tokens.slice(i, i + chunkSize).join('');
    await sleepWithAbort(8, params.signal);
  }
}

export async function listUserThreads(userId: string): Promise<ThreadDto[]> {
  if (!mongoose.isValidObjectId(userId)) {
    throw AppError.badRequest('Invalid user ID');
  }

  const threads = await ThreadModel.find({
    userId: new mongoose.Types.ObjectId(userId),
  }).sort({ updatedAt: -1 });

  return threads.map(toThreadDto);
}

export async function getUserThreadMessages(
  userId: string,
  threadId: string,
): Promise<{ thread: ThreadDto; messages: MessageDto[] }> {
  if (!mongoose.isValidObjectId(userId)) {
    throw AppError.badRequest('Invalid user ID');
  }
  if (!mongoose.isValidObjectId(threadId)) {
    throw AppError.badRequest('Invalid thread ID');
  }

  const userObjectId = new mongoose.Types.ObjectId(userId);
  const threadObjectId = new mongoose.Types.ObjectId(threadId);

  const thread = await ThreadModel.findOne({
    _id: threadObjectId,
    userId: userObjectId,
  });
  if (!thread) {
    throw AppError.notFound('Thread not found');
  }

  const messages = await MessageModel.find({
    threadId: threadObjectId,
    userId: userObjectId,
  }).sort({ createdAt: 1, _id: 1 });

  return {
    thread: toThreadDto(thread),
    messages: messages.map(toMessageDto),
  };
}

export async function renameUserThread(
  userId: string,
  threadId: string,
  title: string,
): Promise<ThreadDto> {
  if (!mongoose.isValidObjectId(userId)) {
    throw AppError.badRequest('Invalid user ID');
  }
  if (!mongoose.isValidObjectId(threadId)) {
    throw AppError.badRequest('Invalid thread ID');
  }

  const thread = await ThreadModel.findOneAndUpdate(
    {
      _id: new mongoose.Types.ObjectId(threadId),
      userId: new mongoose.Types.ObjectId(userId),
    },
    { $set: { title } },
    { new: true },
  );

  if (!thread) {
    throw AppError.notFound('Thread not found');
  }

  return toThreadDto(thread);
}

export async function deleteUserThread(
  userId: string,
  threadId: string,
): Promise<void> {
  if (!mongoose.isValidObjectId(userId)) {
    throw AppError.badRequest('Invalid user ID');
  }
  if (!mongoose.isValidObjectId(threadId)) {
    throw AppError.badRequest('Invalid thread ID');
  }

  const userObjectId = new mongoose.Types.ObjectId(userId);
  const threadObjectId = new mongoose.Types.ObjectId(threadId);

  const thread = await ThreadModel.findOne({
    _id: threadObjectId,
    userId: userObjectId,
  });

  if (!thread) {
    throw AppError.notFound('Thread not found');
  }

  await Promise.all([
    MessageModel.deleteMany({ threadId: threadObjectId, userId: userObjectId }),
    ChatMemoryModel.deleteMany({ threadId: threadObjectId, userId: userObjectId }),
  ]);

  await thread.deleteOne();
}

export async function prepareChatTurn(params: {
  userId: string;
  threadId?: string;
  content: string;
  documentIds?: string[];
}): Promise<PreparedChatContext> {
  const { userId, threadId, content, documentIds } = params;

  if (!mongoose.isValidObjectId(userId)) {
    throw AppError.badRequest('Invalid user ID');
  }
  if (threadId && !mongoose.isValidObjectId(threadId)) {
    throw AppError.badRequest('Invalid thread ID');
  }

  const userObjectId = new mongoose.Types.ObjectId(userId);
  const hasAttachedDocuments = Boolean(documentIds && documentIds.length > 0);

  if (documentIds && documentIds.length > 0) {
    for (const docId of documentIds) {
      if (!mongoose.isValidObjectId(docId)) {
        throw AppError.badRequest(`Invalid document ID "${docId}"`);
      }
    }
  }

  let thread: ThreadDocument | null;
  if (threadId) {
    thread = await ThreadModel.findOne({
      _id: new mongoose.Types.ObjectId(threadId),
      userId: userObjectId,
    });
    if (!thread) {
      throw AppError.notFound('Thread not found');
    }
  } else {
    thread = await ThreadModel.create({
      userId: userObjectId,
      title: buildThreadTitle(content),
    });
  }

  const userMessageDoc = await MessageModel.create({
    threadId: thread._id,
    userId: userObjectId,
    role: 'user',
    content,
    citations: [],
  });

  const [retrievalResult, recalledMemories, recentMessageDocs] = await Promise.all([
    (async (): Promise<RetrieveDocumentsResponse> => {
      if (hasAttachedDocuments) {
        return retrieveRelevantChunks({
          userId,
          query: content,
          documentIds,
          topK: 5,
        });
      }

      const hasReadyDocs = await DocumentModel.exists({
        userId: userObjectId,
        status: 'ready',
      });
      if (!hasReadyDocs) {
        return { chunks: [], citations: [], cached: false };
      }

      const rawResult = await retrieveRelevantChunks({
        userId,
        query: content,
        topK: 5,
      });
      return filterAutoRetrievedResult(rawResult, content);
    })(),
    recallCrossChatMemories({
      userId,
      currentThreadId: thread._id.toString(),
      query: content,
      topK: 5,
    }),
    MessageModel.find({
      threadId: thread._id,
      userId: userObjectId,
    })
      .sort({ createdAt: -1, _id: -1 })
      .limit(RECENT_MESSAGE_LIMIT)
      .lean(),
  ]);

  const chronologicalMessages = recentMessageDocs
    .reverse()
    .map<ModelMessage>((m) => ({
      role: m.role,
      content: m.content,
    }));

  return {
    thread,
    userMessage: toMessageDto(userMessageDoc),
    citations: retrievalResult.citations,
    chunks: retrievalResult.chunks,
    recalledMemories,
    recentMessages: chronologicalMessages,
    hasAttachedDocuments,
  };
}

export async function* streamAssistantTokens(params: {
  prompt: string;
  context: PreparedChatContext;
  signal: AbortSignal;
}): AsyncGenerator<string> {
  const { prompt, context, signal } = params;

  if (!isGeminiConfigured()) {
    yield* streamDevFallbackTokens({
      prompt,
      chunks: context.chunks,
      citations: context.citations,
      recalledMemories: context.recalledMemories,
      hasAttachedDocuments: context.hasAttachedDocuments,
      signal,
    });
    return;
  }

  const google = createGoogleGenerativeAI({ apiKey: env.GEMINI_API_KEY! });
  const systemPrompt = buildSystemPrompt({
    chunks: context.chunks,
    recalledMemories: context.recalledMemories,
    hasAttachedDocuments: context.hasAttachedDocuments,
  });

  const result = streamText({
    model: google(GEMINI_CHAT_MODEL),
    system: systemPrompt,
    messages: context.recentMessages,
    abortSignal: signal,
  });

  for await (const part of result.stream) {
    if (signal.aborted) {
      break;
    }
    if (part.type === 'text-delta' && part.text.length > 0) {
      yield part.text;
    } else if (part.type === 'error') {
      const errMsg =
        part.error instanceof Error
          ? part.error.message
          : typeof part.error === 'string'
            ? part.error
            : 'Model streaming failed';
      throw new Error(errMsg);
    }
  }
}

export async function persistAssistantMessage(params: {
  userId: string;
  thread: ThreadDocument;
  content: string;
  citations: Citation[];
}): Promise<{ message: MessageDto; thread: ThreadDto }> {
  const { userId, thread, content, citations } = params;

  const messageDoc = await MessageModel.create({
    threadId: thread._id,
    userId: new mongoose.Types.ObjectId(userId),
    role: 'assistant',
    content,
    citations,
  });

  const updatedThread = await ThreadModel.findByIdAndUpdate(
    thread._id,
    { $set: { updatedAt: new Date() } },
    { new: true },
  );

  return {
    message: toMessageDto(messageDoc),
    thread: toThreadDto(updatedThread ?? thread),
  };
}

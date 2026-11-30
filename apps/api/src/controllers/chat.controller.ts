import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import type {
  RenameThreadInput,
  SendMessageInput,
  SseEvent,
} from '@kora/shared';
import {
  deleteUserThread,
  getUserThreadMessages,
  listUserThreads,
  persistAssistantMessage,
  prepareChatTurn,
  renameUserThread,
  streamAssistantTokens,
} from '../services/chat.service.js';
import {
  deleteUserMemory,
  indexTurnMemory,
  listUserMemories,
} from '../services/memory.service.js';
import { AppError } from '../utils/errors.js';

function getValidatedObjectId(
  rawId: string | string[] | undefined,
  label: string,
): string {
  const id = Array.isArray(rawId) ? rawId[0] : rawId;
  if (!id || !mongoose.isValidObjectId(id)) {
    throw AppError.badRequest(`Invalid ${label}`);
  }
  return id;
}

export async function listThreads(req: Request, res: Response): Promise<void> {
  if (!req.userId) {
    throw AppError.unauthorized();
  }

  const threads = await listUserThreads(req.userId);
  res.status(200).json({ threads });
}

export async function getThreadMessages(
  req: Request,
  res: Response,
): Promise<void> {
  if (!req.userId) {
    throw AppError.unauthorized();
  }

  const threadId = getValidatedObjectId(req.params.threadId, 'thread ID');
  const result = await getUserThreadMessages(req.userId, threadId);
  res.status(200).json(result);
}

export async function renameThread(req: Request, res: Response): Promise<void> {
  if (!req.userId) {
    throw AppError.unauthorized();
  }

  const threadId = getValidatedObjectId(req.params.threadId, 'thread ID');
  const { title } = req.body as RenameThreadInput;
  const thread = await renameUserThread(req.userId, threadId, title);
  res.status(200).json({ thread });
}

export async function deleteThread(req: Request, res: Response): Promise<void> {
  if (!req.userId) {
    throw AppError.unauthorized();
  }

  const threadId = getValidatedObjectId(req.params.threadId, 'thread ID');
  await deleteUserThread(req.userId, threadId);
  res.status(200).json({ message: 'Thread deleted successfully' });
}

export async function listMemories(req: Request, res: Response): Promise<void> {
  if (!req.userId) {
    throw AppError.unauthorized();
  }

  const memories = await listUserMemories(req.userId);
  res.status(200).json({ memories });
}

export async function deleteMemory(req: Request, res: Response): Promise<void> {
  if (!req.userId) {
    throw AppError.unauthorized();
  }

  const memoryId = getValidatedObjectId(req.params.memoryId, 'memory ID');
  await deleteUserMemory(req.userId, memoryId);
  res.status(200).json({ message: 'Memory deleted successfully' });
}

export async function streamChat(req: Request, res: Response): Promise<void> {
  if (!req.userId) {
    throw AppError.unauthorized();
  }

  const userId = req.userId;
  const { threadId, content, documentIds } = req.body as SendMessageInput;

  const context = await prepareChatTurn({
    userId,
    threadId,
    content,
    documentIds,
  });

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  const abortController = new AbortController();
  let clientDisconnected = false;

  const handleDisconnect = () => {
    if (!res.writableEnded) {
      clientDisconnected = true;
      abortController.abort();
    }
  };

  // In Node 16+, req 'close' fires after body consumption; only treat it as
  // an abort if the request itself had not finished reading.
  req.on('close', () => {
    if (!req.complete) {
      handleDisconnect();
    }
  });
  res.on('close', handleDisconnect);

  const sendSseEvent = (event: SseEvent): void => {
    if (!res.writableEnded && !res.destroyed) {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    }
  };

  sendSseEvent({
    type: 'meta',
    threadId: context.thread._id.toString(),
    userMessageId: context.userMessage.id,
    citations: context.citations,
    recalledMemoriesCount: context.recalledMemories.length,
  });

  let assistantContent = '';

  try {
    for await (const delta of streamAssistantTokens({
      prompt: content,
      context,
      signal: abortController.signal,
    })) {
      if (abortController.signal.aborted || clientDisconnected) {
        break;
      }
      assistantContent += delta;
      sendSseEvent({ type: 'token', delta });
    }

    if (assistantContent.trim().length > 0) {
      const persisted = await persistAssistantMessage({
        userId,
        thread: context.thread,
        content: assistantContent,
        citations: context.citations,
      });

      void indexTurnMemory({
        userId,
        threadId: context.thread._id.toString(),
        userMessage: content,
        assistantMessage: assistantContent,
      }).catch((err) => {
        console.error('[memory] Failed to index turn memory:', err);
      });

      if (!abortController.signal.aborted && !clientDisconnected) {
        sendSseEvent({
          type: 'done',
          message: persisted.message,
          thread: persisted.thread,
        });
      }
    } else if (!abortController.signal.aborted && !clientDisconnected) {
      sendSseEvent({
        type: 'error',
        message: 'Assistant returned an empty response',
      });
    }
  } catch (err) {
    const isAbortError =
      abortController.signal.aborted ||
      (err instanceof Error && err.name === 'AbortError');

    if (isAbortError) {
      if (assistantContent.trim().length > 0) {
        await persistAssistantMessage({
          userId,
          thread: context.thread,
          content: assistantContent,
          citations: context.citations,
        }).catch((persistErr) => {
          console.error('[chat] Failed to persist partial aborted message:', persistErr);
        });

        void indexTurnMemory({
          userId,
          threadId: context.thread._id.toString(),
          userMessage: content,
          assistantMessage: assistantContent,
        }).catch((memErr) => {
          console.error('[memory] Failed to index partial turn memory:', memErr);
        });
      }
    } else {
      console.error('[chat] SSE stream error:', err);
      sendSseEvent({
        type: 'error',
        message: err instanceof Error ? err.message : 'Streaming failed',
      });
    }
  } finally {
    req.removeListener('close', handleDisconnect);
    res.removeListener('close', handleDisconnect);
    if (!res.writableEnded) {
      res.end();
    }
  }
}

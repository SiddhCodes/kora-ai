import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  SseEventSchema,
  type Citation,
  type MessageDto,
  type SendMessageInput,
} from '@kora/shared';
import { useAppDispatch, useAppSelector } from '../store';
import { apiSlice, performTokenRefresh } from '../store/apiSlice';

const API_BASE = `${import.meta.env.VITE_API_URL ?? ''}/api`;

export interface StreamDisplayMessage {
  id: string;
  threadId: string;
  role: 'user' | 'assistant';
  content: string;
  citations: Citation[];
  createdAt: string;
  isStreaming?: boolean;
  recalledMemoriesCount?: number;
}

export function useChatStream(activeThreadId?: string) {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const accessToken = useAppSelector((state) => state.auth.accessToken);
  const newChatNonce = useAppSelector((state) => state.ui.newChatNonce);

  const [isStreaming, setIsStreaming] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [optimisticState, setOptimisticState] = useState<{
    scopeKey: string;
    messages: StreamDisplayMessage[];
  }>({
    scopeKey: activeThreadId ?? 'home',
    messages: [],
  });
  const [recalledCountByMsgId, setRecalledCountByMsgId] = useState<
    Record<string, number>
  >({});

  const abortControllerRef = useRef<AbortController | null>(null);
  const cancelledByResetRef = useRef(false);
  const prevNewChatNonceRef = useRef(newChatNonce);
  const currentScopeKey = activeThreadId ?? 'home';

  // Abort and clear local stream state whenever user clicks "New chat" or deletes active chat
  useEffect(() => {
    if (prevNewChatNonceRef.current !== newChatNonce) {
      prevNewChatNonceRef.current = newChatNonce;
      if (abortControllerRef.current) {
        cancelledByResetRef.current = true;
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      setIsStreaming(false);
      setOptimisticState({ scopeKey: currentScopeKey, messages: [] });
      setStreamError(null);
    }
  }, [newChatNonce, currentScopeKey]);

  // Clear pending optimistic state immediately whenever activeThreadId changes
  const prevThreadIdRef = useRef<string | undefined>(activeThreadId);
  useEffect(() => {
    if (prevThreadIdRef.current !== activeThreadId) {
      prevThreadIdRef.current = activeThreadId;
      if (abortControllerRef.current) {
        cancelledByResetRef.current = true;
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      setIsStreaming(false);
      setOptimisticState({ scopeKey: activeThreadId ?? 'home', messages: [] });
      setStreamError(null);
    }
  }, [activeThreadId]);

  const stopStreaming = useCallback(() => {
    if (abortControllerRef.current) {
      cancelledByResetRef.current = false;
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  }, []);

  const clearError = useCallback(() => {
    setStreamError(null);
  }, []);

  const sendMessage = useCallback(
    async (
      input: SendMessageInput,
      existingPersistedMessages: MessageDto[] = [],
    ) => {
      if (isStreaming) {
        return;
      }

      const trimmedContent = input.content.trim();
      if (!trimmedContent) {
        return;
      }

      const scopeKey = input.threadId ?? activeThreadId ?? 'home';
      cancelledByResetRef.current = false;
      setStreamError(null);
      setIsStreaming(true);

      const tempUserId = `temp-user-${Date.now()}`;
      const tempAssistantId = `temp-assistant-${Date.now()}`;
      const nowIso = new Date().toISOString();
      const initialThreadId = input.threadId ?? activeThreadId ?? 'pending';

      const optimisticUser: StreamDisplayMessage = {
        id: tempUserId,
        threadId: initialThreadId,
        role: 'user',
        content: trimmedContent,
        citations: [],
        createdAt: nowIso,
      };

      const optimisticAssistant: StreamDisplayMessage = {
        id: tempAssistantId,
        threadId: initialThreadId,
        role: 'assistant',
        content: '',
        citations: [],
        createdAt: nowIso,
        isStreaming: true,
        recalledMemoriesCount: 0,
      };

      setOptimisticState({
        scopeKey,
        messages: [optimisticUser, optimisticAssistant],
      });

      const controller = new AbortController();
      abortControllerRef.current = controller;

      let resolvedThreadId = input.threadId ?? activeThreadId;
      let resolvedUserMessage: MessageDto | null = null;
      let resolvedCitations: Citation[] = [];
      let resolvedRecalledCount = 0;
      let accumulatedText = '';
      let completedCleanly = false;

      try {
        const executeStreamRequest = async (token: string | null) =>
          fetch(`${API_BASE}/chat/stream`, {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({
              ...(input.threadId ? { threadId: input.threadId } : {}),
              content: trimmedContent,
              ...(input.documentIds && input.documentIds.length > 0
                ? { documentIds: input.documentIds }
                : {}),
            }),
            signal: controller.signal,
          });

        let response = await executeStreamRequest(accessToken);

        if (response.status === 401) {
          const refreshed = await performTokenRefresh(dispatch);
          if (refreshed?.accessToken) {
            response = await executeStreamRequest(refreshed.accessToken);
          }
        }

        if (!response.ok) {
          let errorMessage = `Request failed (${response.status})`;
          try {
            const errJson = (await response.json()) as {
              error?: { message?: string };
              message?: string;
            };
            errorMessage =
              errJson.error?.message ?? errJson.message ?? errorMessage;
          } catch {
            // ignore JSON parse error
          }
          throw new Error(errorMessage);
        }

        if (!response.body) {
          throw new Error('Streaming response body is unavailable');
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) {
            break;
          }

          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            const lines = frame.split('\n');
            for (const line of lines) {
              if (!line.startsWith('data: ')) {
                continue;
              }

              const rawJson = line.slice(6).trim();
              if (!rawJson) {
                continue;
              }

              const parsed = SseEventSchema.safeParse(JSON.parse(rawJson));
              if (!parsed.success) {
                continue;
              }

              const event = parsed.data;

              if (event.type === 'meta') {
                resolvedThreadId = event.threadId;
                resolvedCitations = event.citations;
                resolvedRecalledCount = event.recalledMemoriesCount;
                resolvedUserMessage = {
                  id: event.userMessageId,
                  threadId: event.threadId,
                  role: 'user',
                  content: trimmedContent,
                  citations: [],
                  createdAt: nowIso,
                };

                setOptimisticState({
                  scopeKey,
                  messages: [
                    {
                      ...optimisticUser,
                      id: event.userMessageId,
                      threadId: event.threadId,
                    },
                    {
                      ...optimisticAssistant,
                      threadId: event.threadId,
                      citations: event.citations,
                      recalledMemoriesCount: event.recalledMemoriesCount,
                    },
                  ],
                });
              } else if (event.type === 'token') {
                accumulatedText += event.delta;
                setOptimisticState((prev) => ({
                  ...prev,
                  messages: prev.messages.map((msg) =>
                    msg.id === tempAssistantId
                      ? { ...msg, content: accumulatedText }
                      : msg,
                  ),
                }));
              } else if (event.type === 'done') {
                completedCleanly = true;
                resolvedThreadId = event.thread.id;

                if (resolvedRecalledCount > 0) {
                  setRecalledCountByMsgId((prev) => ({
                    ...prev,
                    [event.message.id]: resolvedRecalledCount,
                  }));
                }

                const userMsgToStore: MessageDto = resolvedUserMessage ?? {
                  id: tempUserId,
                  threadId: event.thread.id,
                  role: 'user',
                  content: trimmedContent,
                  citations: [],
                  createdAt: nowIso,
                };

                dispatch(
                  apiSlice.util.upsertQueryData(
                    'getThreadMessages',
                    event.thread.id,
                    {
                      thread: event.thread,
                      messages: [
                        ...existingPersistedMessages,
                        userMsgToStore,
                        event.message,
                      ],
                    },
                  ),
                );

                dispatch(
                  apiSlice.util.invalidateTags(['Threads', 'Memories']),
                );

                setOptimisticState({ scopeKey, messages: [] });

                if (!input.threadId || input.threadId !== event.thread.id) {
                  navigate(`/c/${event.thread.id}`, { replace: true });
                }
              } else if (event.type === 'error') {
                throw new Error(event.message);
              }
            }
          }
        }

        if (!completedCleanly && resolvedThreadId && !cancelledByResetRef.current) {
          dispatch(
            apiSlice.util.invalidateTags([
              'Threads',
              'Memories',
              { type: 'ThreadMessages', id: resolvedThreadId },
            ]),
          );
          setOptimisticState({ scopeKey, messages: [] });
          if (!input.threadId) {
            navigate(`/c/${resolvedThreadId}`, { replace: true });
          }
        }
      } catch (err) {
        const isAbort =
          controller.signal.aborted ||
          (err instanceof Error && err.name === 'AbortError');

        if (isAbort) {
          if (cancelledByResetRef.current) {
            setOptimisticState({ scopeKey, messages: [] });
            return;
          }

          if (resolvedThreadId) {
            window.setTimeout(() => {
              dispatch(
                apiSlice.util.invalidateTags([
                  'Threads',
                  'Memories',
                  { type: 'ThreadMessages', id: resolvedThreadId! },
                ]),
              );
            }, 250);

            if (!input.threadId) {
              navigate(`/c/${resolvedThreadId}`, { replace: true });
            }
          }
          setOptimisticState((prev) => ({
            ...prev,
            messages:
              accumulatedText.trim().length > 0
                ? prev.messages.map((m) =>
                    m.id === tempAssistantId
                      ? { ...m, isStreaming: false, citations: resolvedCitations }
                      : m,
                  )
                : [],
          }));
        } else {
          setStreamError(
            err instanceof Error ? err.message : 'Failed to stream response',
          );
          setOptimisticState((prev) => ({
            ...prev,
            messages: prev.messages.map((m) =>
              m.id === tempAssistantId ? { ...m, isStreaming: false } : m,
            ),
          }));
        }
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        setIsStreaming(false);
      }
    },
    [accessToken, activeThreadId, dispatch, isStreaming, navigate],
  );

  const optimisticMessages =
    optimisticState.scopeKey === currentScopeKey
      ? optimisticState.messages
      : [];

  return {
    isStreaming,
    streamError,
    optimisticMessages,
    recalledCountByMsgId,
    sendMessage,
    stopStreaming,
    clearError,
    resetOptimistic: () =>
      setOptimisticState({ scopeKey: currentScopeKey, messages: [] }),
  };
}

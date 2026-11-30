import { useEffect, useMemo } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { Moon, PanelLeftOpen, Sun } from 'lucide-react';
import { Composer } from '../components/Composer';
import { MessageList } from '../components/MessageList';
import { useChatStream, type StreamDisplayMessage } from '../hooks/useChatStream';
import { AppShell } from '../layout/AppShell';
import { useAppDispatch, useAppSelector } from '../store';
import { useGetThreadMessagesQuery } from '../store/apiSlice';
import {
  setMobileSidebarOpen,
  toggleSidebar,
  toggleTheme,
} from '../store/uiSlice';

export function ChatPage() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { threadId } = useParams<{ threadId: string }>();
  const { theme, sidebarOpen, attachedDocumentIds } = useAppSelector(
    (state) => state.ui,
  );

  const {
    currentData: currentThreadData,
    data: fallbackThreadData,
    isLoading: isThreadLoading,
    isError: isThreadError,
  } = useGetThreadMessagesQuery(threadId ?? '', {
    skip: !threadId,
  });

  // Never render messages from a previously visited thread while a new threadId loads
  const matchedThreadData =
    currentThreadData?.thread.id === threadId
      ? currentThreadData
      : fallbackThreadData?.thread.id === threadId
        ? fallbackThreadData
        : undefined;

  const {
    isStreaming,
    streamError,
    optimisticMessages,
    recalledCountByMsgId,
    sendMessage,
    stopStreaming,
    clearError,
  } = useChatStream(threadId);

  useEffect(() => {
    if (
      threadId &&
      !isThreadLoading &&
      !isStreaming &&
      (isThreadError || (!matchedThreadData && currentThreadData === undefined && fallbackThreadData !== undefined && fallbackThreadData.thread.id !== threadId))
    ) {
      navigate('/', { replace: true });
    }
  }, [
    threadId,
    isThreadError,
    isThreadLoading,
    isStreaming,
    matchedThreadData,
    currentThreadData,
    fallbackThreadData,
    navigate,
  ]);

  const persistedMessages = matchedThreadData?.messages ?? [];

  const displayMessages = useMemo<StreamDisplayMessage[]>(() => {
    const base: StreamDisplayMessage[] = persistedMessages.map((msg) => ({
      ...msg,
      recalledMemoriesCount: recalledCountByMsgId[msg.id],
    }));

    if (optimisticMessages.length === 0) {
      return base;
    }

    const existingIds = new Set(base.map((m) => m.id));
    const extras = optimisticMessages.filter((m) => !existingIds.has(m.id));
    return [...base, ...extras];
  }, [persistedMessages, optimisticMessages, recalledCountByMsgId]);

  if (!threadId) {
    return <Navigate to="/" replace />;
  }

  const handleSend = (content: string) => {
    void sendMessage(
      {
        threadId,
        content,
        ...(attachedDocumentIds.length > 0
          ? { documentIds: attachedDocumentIds }
          : {}),
      },
      persistedMessages,
    );
  };

  return (
    <AppShell>
      <div className="relative flex h-full flex-col">
        {/* Active conversation header */}
        <header className="flex h-[56px] shrink-0 items-center justify-between border-b border-[var(--border)]/60 px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => dispatch(toggleSidebar())}
                title="Open sidebar"
                aria-label="Open sidebar"
                className="hidden lg:flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <PanelLeftOpen size={18} />
              </button>
            )}
            <button
              type="button"
              onClick={() => dispatch(setMobileSidebarOpen(true))}
              title="Open sidebar"
              aria-label="Open sidebar"
              className="flex lg:hidden h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <PanelLeftOpen size={18} />
            </button>

            <h1 className="truncate text-[14px] font-medium text-[var(--text-primary)]">
              {matchedThreadData?.thread.title ?? 'New chat'}
            </h1>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => dispatch(toggleTheme())}
              title={
                theme === 'light'
                  ? 'Switch to dark theme'
                  : 'Switch to light theme'
              }
              aria-label="Toggle theme"
              className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
            </button>
          </div>
        </header>

        {/* Messages scroll region */}
        <div className="flex-1 overflow-y-auto main-scroll">
          {isThreadLoading && displayMessages.length === 0 ? (
            <div className="mx-auto max-w-[720px] px-6 py-12 text-[14px] text-[var(--text-tertiary)]">
              Loading conversation...
            </div>
          ) : (
            <MessageList messages={displayMessages} />
          )}
        </div>

        {/* Bottom pinned composer with subtle fade mask */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[var(--bg-main)] via-[var(--bg-main)]/95 to-transparent pt-8 pb-5">
          <div className="pointer-events-auto">
            {streamError && (
              <div className="mx-auto mb-2.5 flex w-[min(656px,calc(100%-32px))] md:w-[min(656px,calc(100%-48px))] items-center justify-between rounded-[12px] border border-[var(--accent)]/40 bg-[var(--bg-surface)] px-3.5 py-2 text-[13px] text-[var(--accent)]">
                <span>{streamError}</span>
                <button
                  type="button"
                  onClick={clearError}
                  className="ml-3 text-[12px] underline cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            <Composer
              isStreaming={isStreaming}
              onSend={handleSend}
              onStop={stopStreaming}
            />
          </div>
        </div>
      </div>
    </AppShell>
  );
}

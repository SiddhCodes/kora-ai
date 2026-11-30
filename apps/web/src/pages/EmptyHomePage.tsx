import { Composer } from '../components/Composer';
import { EmptyHome } from '../components/EmptyHome';
import { MessageList } from '../components/MessageList';
import { useChatStream } from '../hooks/useChatStream';
import { AppShell } from '../layout/AppShell';
import { useAppSelector } from '../store';

export function EmptyHomePage() {
  const attachedDocumentIds = useAppSelector(
    (state) => state.ui.attachedDocumentIds,
  );

  const {
    isStreaming,
    streamError,
    optimisticMessages,
    sendMessage,
    stopStreaming,
    clearError,
  } = useChatStream(undefined);

  const handleSend = (content: string) => {
    void sendMessage(
      {
        content,
        ...(attachedDocumentIds.length > 0
          ? { documentIds: attachedDocumentIds }
          : {}),
      },
      [],
    );
  };

  const showEmptyHome = optimisticMessages.length === 0 && !isStreaming;

  return (
    <AppShell>
      {showEmptyHome ? (
        <EmptyHome
          isStreaming={isStreaming}
          onSend={handleSend}
          onStop={stopStreaming}
        />
      ) : (
        <div className="relative flex h-full flex-col">
          <div className="flex-1 overflow-y-auto main-scroll">
            <MessageList messages={optimisticMessages} />
          </div>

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
      )}
    </AppShell>
  );
}

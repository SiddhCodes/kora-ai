import { Brain, Trash2, X } from 'lucide-react';
import { useAppDispatch } from '../store';
import {
  useDeleteMemoryMutation,
  useGetMemoriesQuery,
} from '../store/apiSlice';
import { closeDrawer } from '../store/uiSlice';

function formatRelativeDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

export function MemoriesDrawer() {
  const dispatch = useAppDispatch();
  const { data, isLoading } = useGetMemoriesQuery();
  const [deleteMemory] = useDeleteMemoryMutation();

  const memories = data?.memories ?? [];

  return (
    <aside className="flex h-full w-full sm:w-[380px] shrink-0 flex-col border-l border-[var(--border)] bg-[var(--bg-surface)]">
      <div className="flex h-[56px] shrink-0 items-center justify-between border-b border-[var(--border)] px-5">
        <div className="flex items-center gap-2">
          <Brain size={16} className="text-[var(--accent)]" />
          <h2 className="text-[15px] font-medium text-[var(--text-primary)]">
            Cross-chat memories
          </h2>
        </div>
        <button
          type="button"
          onClick={() => dispatch(closeDrawer())}
          aria-label="Close memories drawer"
          className="flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <X size={17} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto sidebar-scroll p-4 space-y-3">
        <p className="text-[12px] leading-relaxed text-[var(--text-secondary)]">
          Kora automatically indexes summaries and key facts across your chats
          so relevant context carries into new conversations.
        </p>

        {isLoading ? (
          <p className="py-4 text-[13px] text-[var(--text-tertiary)]">
            Loading memories...
          </p>
        ) : memories.length === 0 ? (
          <div className="rounded-[12px] border border-[var(--border)] bg-[var(--bg-main)] px-3.5 py-4 text-[13px] text-[var(--text-secondary)]">
            No cross-chat memories stored yet. Start a conversation and Kora
            will remember key facts and summaries.
          </div>
        ) : (
          <div className="space-y-2">
            {memories.map((memory) => (
              <div
                key={memory.id}
                className="rounded-[12px] border border-[var(--border)] bg-[var(--bg-main)] p-3"
              >
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        memory.kind === 'user_fact'
                          ? 'bg-[var(--accent)]/15 text-[var(--accent)]'
                          : 'bg-[var(--bg-active)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {memory.kind === 'user_fact' ? 'Fact' : 'Chat summary'}
                    </span>
                    <span className="text-[11px] text-[var(--text-tertiary)]">
                      {formatRelativeDate(memory.createdAt)}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => void deleteMemory(memory.id)}
                    title="Delete memory"
                    aria-label="Delete memory"
                    className="flex h-6 w-6 items-center justify-center rounded-[6px] text-[var(--text-tertiary)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>

                <p className="text-[13px] leading-relaxed text-[var(--text-primary)] break-words">
                  {memory.content}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}

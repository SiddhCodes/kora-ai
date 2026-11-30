import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';
import {
  ArrowUp,
  Check,
  FileText,
  FolderOpen,
  Plus,
  Square,
  Upload,
  X,
} from 'lucide-react';
import { useAppDispatch, useAppSelector } from '../store';
import {
  useGetDocumentsQuery,
  useUploadDocumentMutation,
} from '../store/apiSlice';
import {
  clearAttachedDocuments,
  openDrawer,
  removeAttachedDocument,
  toggleAttachedDocument,
} from '../store/uiSlice';

interface ComposerProps {
  isStreaming: boolean;
  onSend: (content: string) => void;
  onStop: () => void;
}

export function Composer({ isStreaming, onSend, onStop }: ComposerProps) {
  const dispatch = useAppDispatch();
  const { attachedDocumentIds, composerFocusedNonce } = useAppSelector(
    (state) => state.ui,
  );
  const [shouldPollDocs, setShouldPollDocs] = useState(false);
  const { data: docsData } = useGetDocumentsQuery(undefined, {
    pollingInterval: shouldPollDocs ? 3000 : 0,
  });
  const [uploadDocument, { isLoading: isUploading }] =
    useUploadDocumentMutation();

  const [value, setValue] = useState('');
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const documents = docsData?.documents ?? [];

  useEffect(() => {
    setShouldPollDocs(documents.some((d) => d.status === 'processing'));
  }, [documents]);
  const readyDocs = documents.filter((d) => d.status === 'ready');
  const attachedDocs = documents.filter((d) =>
    attachedDocumentIds.includes(d.id),
  );

  // Auto-resize textarea from ~48px up to 240px
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(Math.max(el.scrollHeight, 48), 240);
    el.style.height = `${nextHeight}px`;
  }, [value]);

  useEffect(() => {
    if (composerFocusedNonce > 0) {
      textareaRef.current?.focus();
    }
  }, [composerFocusedNonce]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node)
      ) {
        setPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleSubmit = () => {
    const trimmed = value.trim();
    if (!trimmed || isStreaming) {
      return;
    }
    setValue('');
    setUploadError(null);
    onSend(trimmed);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadError(null);
    setPopoverOpen(false);
    try {
      const result = await uploadDocument(file).unwrap();
      if (!attachedDocumentIds.includes(result.document.id)) {
        dispatch(toggleAttachedDocument(result.document.id));
      }
    } catch (err) {
      const msg =
        typeof err === 'object' &&
        err !== null &&
        'data' in err &&
        typeof (err as { data?: { error?: { message?: string } } }).data?.error
          ?.message === 'string'
          ? (err as { data: { error: { message: string } } }).data.error.message
          : 'Failed to upload file';
      setUploadError(msg);
    }
  };

  const canSend = value.trim().length > 0 && !isStreaming;

  return (
    <div className="w-[min(656px,calc(100%-32px))] md:w-[min(656px,calc(100%-48px))] mx-auto">
      <div className="composer-card relative rounded-[24px] px-4 pt-3.5 pb-3">
        {/* Attached document chips */}
        {attachedDocs.length > 0 && (
          <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
            {attachedDocs.map((doc) => (
              <span
                key={doc.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg-sidebar)] px-2.5 py-1 text-[12px] text-[var(--text-primary)]"
              >
                <FileText size={12} className="text-[var(--accent)] shrink-0" />
                <span className="max-w-[160px] truncate">{doc.fileName}</span>
                {doc.status === 'processing' && (
                  <span className="text-[11px] text-[var(--text-tertiary)]">
                    (indexing)
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => dispatch(removeAttachedDocument(doc.id))}
                  aria-label={`Detach ${doc.fileName}`}
                  className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        )}

        {uploadError && (
          <div className="mb-2 text-[12px] text-[var(--accent)]">
            {uploadError}
          </div>
        )}

        <textarea
          ref={textareaRef}
          rows={2}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Ask Kora anything or query your documents..."
          className="block w-full min-h-[48px] max-h-[240px] resize-none bg-transparent text-[15px] leading-[1.5] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
        />

        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown"
          onChange={(e) => void handleFileChange(e)}
          className="hidden"
        />

        {/* Bottom toolbar */}
        <div className="mt-3 flex items-center justify-between gap-3">
          <div ref={popoverRef} className="relative flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPopoverOpen((prev) => !prev)}
              disabled={isUploading}
              title="Attach or upload documents"
              aria-label="Attach or upload documents"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--border)] bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer disabled:opacity-50"
            >
              <Plus size={16} />
            </button>

            <button
              type="button"
              onClick={() => setPopoverOpen((prev) => !prev)}
              className="inline-flex h-7 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg-sidebar)]/60 px-2.5 text-[12px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <span>
                {attachedDocs.length > 0
                  ? `${attachedDocs.length} doc${attachedDocs.length > 1 ? 's' : ''} scoped`
                  : readyDocs.length > 0
                    ? `All ready docs (${readyDocs.length})`
                    : 'No docs yet'}
              </span>
            </button>

            {popoverOpen && (
              <div className="absolute bottom-10 left-0 z-30 w-72 rounded-[16px] border border-[var(--border)] bg-[var(--bg-surface)] p-2 shadow-[0_8px_24px_rgba(0,0,0,0.1)] transition-all duration-150">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                >
                  <Upload size={15} className="text-[var(--accent)]" />
                  <span>Upload file (PDF, DOCX, TXT, MD)</span>
                </button>

                <div className="my-1.5 border-t border-[var(--border)]" />

                <div className="flex items-center justify-between px-2.5 py-1">
                  <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                    Select from Knowledge Base
                  </span>
                  {attachedDocumentIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => dispatch(clearAttachedDocuments())}
                      className="text-[11px] text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      Reset to all
                    </button>
                  )}
                </div>

                {readyDocs.length === 0 ? (
                  <p className="px-2.5 py-2 text-[12px] text-[var(--text-tertiary)]">
                    No ready documents yet. Upload one above.
                  </p>
                ) : (
                  <div className="max-h-44 overflow-y-auto sidebar-scroll space-y-0.5">
                    {readyDocs.map((doc) => {
                      const selected = attachedDocumentIds.includes(doc.id);
                      return (
                        <button
                          key={doc.id}
                          type="button"
                          onClick={() => dispatch(toggleAttachedDocument(doc.id))}
                          className="flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[13px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <span className="truncate">{doc.fileName}</span>
                          {selected && (
                            <Check
                              size={14}
                              className="shrink-0 text-[var(--accent)]"
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="mt-1.5 border-t border-[var(--border)] pt-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setPopoverOpen(false);
                      dispatch(openDrawer('documents'));
                    }}
                    className="flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[12px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <FolderOpen size={14} />
                    <span>Manage Knowledge Base</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden sm:inline text-[13px] text-[var(--text-secondary)]">
              Gemini 2.5 Flash
            </span>

            {isStreaming ? (
              <button
                type="button"
                onClick={onStop}
                title="Stop generating"
                aria-label="Stop generating"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--text-primary)] text-[var(--bg-surface)] hover:opacity-90 transition-opacity cursor-pointer"
              >
                <Square size={12} fill="currentColor" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={!canSend}
                title="Send message"
                aria-label="Send message"
                className={`flex h-8 w-8 items-center justify-center rounded-full bg-[var(--accent)] text-white transition-opacity ${
                  canSend
                    ? 'opacity-100 hover:opacity-90 cursor-pointer'
                    : 'opacity-40 cursor-not-allowed'
                }`}
              >
                <ArrowUp size={16} strokeWidth={2.2} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

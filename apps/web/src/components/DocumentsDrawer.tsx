import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Loader2,
  Pin,
  PinOff,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { DocumentDto } from '@kora/shared';
import { useAppDispatch, useAppSelector } from '../store';
import {
  useDeleteDocumentMutation,
  useGetDocumentsQuery,
  useUploadDocumentMutation,
} from '../store/apiSlice';
import {
  closeDrawer,
  removeAttachedDocument,
  toggleAttachedDocument,
} from '../store/uiSlice';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function DocumentStatusBadge({ doc }: { doc: DocumentDto }) {
  if (doc.status === 'processing') {
    return (
      <span className="inline-flex items-center gap-1 text-[12px] text-[var(--text-secondary)]">
        <Loader2 size={12} className="animate-spin text-[var(--accent)]" />
        <span>Processing...</span>
      </span>
    );
  }
  if (doc.status === 'failed') {
    return (
      <span className="inline-flex items-center gap-1 text-[12px] text-[var(--accent)]">
        <AlertCircle size={12} />
        <span>Failed</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[12px] text-[var(--text-secondary)]">
      <CheckCircle2 size={12} className="text-[var(--accent)]" />
      <span>
        Ready
        {typeof doc.pageCount === 'number' && doc.pageCount > 0
          ? ` · ${doc.pageCount} ${doc.pageCount === 1 ? 'page' : 'pages'}`
          : doc.chunkCount > 0
            ? ` · ${doc.chunkCount} chunks`
            : ''}
      </span>
    </span>
  );
}

export function DocumentsDrawer() {
  const dispatch = useAppDispatch();
  const { attachedDocumentIds } = useAppSelector((state) => state.ui);
  const [shouldPoll, setShouldPoll] = useState(false);

  const { data, isLoading } = useGetDocumentsQuery(undefined, {
    pollingInterval: shouldPoll ? 3000 : 0,
  });
  const [uploadDocument, { isLoading: isUploading }] =
    useUploadDocumentMutation();
  const [deleteDocument] = useDeleteDocumentMutation();

  const [isDragging, setIsDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const documents = data?.documents ?? [];

  useEffect(() => {
    setShouldPoll(documents.some((doc) => doc.status === 'processing'));
  }, [documents]);

  const handleUploadFile = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    try {
      await uploadDocument(file).unwrap();
    } catch (err) {
      const msg =
        typeof err === 'object' &&
        err !== null &&
        'data' in err &&
        typeof (err as { data?: { error?: { message?: string } } }).data?.error
          ?.message === 'string'
          ? (err as { data: { error: { message: string } } }).data.error.message
          : 'Failed to upload document';
      setErrorMsg(msg);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    void handleUploadFile(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    void handleUploadFile(file);
  };

  const handleDelete = async (id: string) => {
    dispatch(removeAttachedDocument(id));
    await deleteDocument(id);
  };

  return (
    <aside className="flex h-full w-full sm:w-[380px] shrink-0 flex-col border-l border-[var(--border)] bg-[var(--bg-surface)]">
      <div className="flex h-[56px] shrink-0 items-center justify-between border-b border-[var(--border)] px-5">
        <div>
          <h2 className="text-[15px] font-medium text-[var(--text-primary)]">
            Knowledge Base
          </h2>
        </div>
        <button
          type="button"
          onClick={() => dispatch(closeDrawer())}
          aria-label="Close documents drawer"
          className="flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <X size={17} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto sidebar-scroll p-4 space-y-4">
        {/* Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          className={`flex flex-col items-center justify-center rounded-[16px] border border-dashed px-4 py-5 text-center transition-colors cursor-pointer ${
            isDragging
              ? 'border-[var(--accent)] bg-[var(--accent)]/5'
              : 'border-[var(--border-focus)] bg-[var(--bg-main)] hover:bg-[var(--bg-hover)]/60'
          }`}
        >
          <Upload size={18} className="mb-2 text-[var(--accent)]" />
          <p className="text-[13px] font-medium text-[var(--text-primary)]">
            {isUploading ? 'Uploading document...' : 'Upload or drop a file'}
          </p>
          <p className="mt-0.5 text-[12px] text-[var(--text-tertiary)]">
            PDF, DOCX, TXT, Markdown · up to 15 MB
          </p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>

        {errorMsg && (
          <div className="rounded-[12px] border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3 py-2 text-[12px] text-[var(--text-primary)]">
            {errorMsg}
          </div>
        )}

        {/* Document list */}
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-[13px] font-medium text-[var(--text-secondary)]">
              Uploaded files ({documents.length})
            </span>
          </div>

          {isLoading ? (
            <p className="px-1 py-4 text-[13px] text-[var(--text-tertiary)]">
              Loading documents...
            </p>
          ) : documents.length === 0 ? (
            <p className="rounded-[12px] border border-[var(--border)] bg-[var(--bg-main)] px-3.5 py-4 text-[13px] text-[var(--text-secondary)]">
              No documents uploaded yet. Upload a file to ask grounded questions
              with citations.
            </p>
          ) : (
            <div className="space-y-2">
              {documents.map((doc) => {
                const isPinned = attachedDocumentIds.includes(doc.id);

                return (
                  <div
                    key={doc.id}
                    className="rounded-[12px] border border-[var(--border)] bg-[var(--bg-main)] p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <FileText
                          size={16}
                          className="mt-0.5 shrink-0 text-[var(--text-secondary)]"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                            {doc.fileName}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <DocumentStatusBadge doc={doc} />
                            <span className="text-[11px] text-[var(--text-tertiary)]">
                              {formatBytes(doc.sizeBytes)}
                            </span>
                          </div>
                          {doc.status === 'failed' && doc.errorMessage && (
                            <p className="mt-1 text-[11px] text-[var(--accent)]">
                              {doc.errorMessage}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={doc.status !== 'ready'}
                          onClick={() => dispatch(toggleAttachedDocument(doc.id))}
                          title={
                            isPinned
                              ? 'Unpin from current chat'
                              : 'Pin to current chat'
                          }
                          aria-label={
                            isPinned
                              ? `Unpin ${doc.fileName}`
                              : `Pin ${doc.fileName}`
                          }
                          className={`flex h-7 w-7 items-center justify-center rounded-[8px] transition-colors ${
                            doc.status !== 'ready'
                              ? 'opacity-30 cursor-not-allowed text-[var(--text-tertiary)]'
                              : isPinned
                                ? 'bg-[var(--accent)]/15 text-[var(--accent)] cursor-pointer'
                                : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer'
                          }`}
                        >
                          {isPinned ? <PinOff size={14} /> : <Pin size={14} />}
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleDelete(doc.id)}
                          title="Delete document"
                          aria-label={`Delete ${doc.fileName}`}
                          className="flex h-7 w-7 items-center justify-center rounded-[8px] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--accent)] transition-colors cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}

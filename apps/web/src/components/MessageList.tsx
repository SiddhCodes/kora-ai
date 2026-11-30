import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Copy, FileText } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Citation } from '@kora/shared';
import type { StreamDisplayMessage } from '../hooks/useChatStream';

interface MessageListProps {
  messages: StreamDisplayMessage[];
}

function CodeBlock({
  className,
  children,
}: {
  className?: string;
  children?: ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const match = /language-(\w+)/.exec(className ?? '');
  const language = match?.[1] ?? 'text';
  const rawCode = String(children ?? '').replace(/\n$/, '');
  const isInline = !className && !rawCode.includes('\n');

  if (isInline) {
    return (
      <code className="font-mono-code rounded bg-[var(--bg-hover)] px-1.5 py-0.5 text-[13px] text-[var(--text-primary)]">
        {children}
      </code>
    );
  }

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(rawCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="my-3 overflow-hidden rounded-[12px] border border-[var(--border)] bg-[var(--bg-sidebar)]">
      <div className="flex items-center justify-between border-b border-[var(--border)] px-3.5 py-1.5 text-[12px] text-[var(--text-secondary)]">
        <span className="font-mono-code">{language}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 text-[13px] leading-relaxed">
        <code className="font-mono-code text-[var(--text-primary)]">
          {rawCode}
        </code>
      </pre>
    </div>
  );
}

function CitationsBar({ citations }: { citations: Citation[] }) {
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);

  if (citations.length === 0) {
    return null;
  }

  const activeCitation =
    expandedIndex !== null
      ? citations.find((c) => c.citationIndex === expandedIndex) ?? null
      : null;

  return (
    <div className="mt-3.5 space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {citations.map((citation) => {
          const isOpen = expandedIndex === citation.citationIndex;
          return (
            <button
              key={`${citation.documentId}-${citation.citationIndex}`}
              type="button"
              onClick={() =>
                setExpandedIndex(isOpen ? null : citation.citationIndex)
              }
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] transition-colors cursor-pointer ${
                isOpen
                  ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--text-primary)]'
                  : 'border-[var(--border)] bg-[var(--bg-sidebar)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span className="font-mono-code font-medium text-[var(--accent)]">
                [{citation.citationIndex}]
              </span>
              <span className="max-w-[180px] truncate">{citation.fileName}</span>
              {typeof citation.pageNumber === 'number' && (
                <span className="text-[var(--text-tertiary)]">
                  · p.{citation.pageNumber}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {activeCitation && (
        <div className="rounded-[12px] border border-[var(--border)] bg-[var(--bg-sidebar)] p-3.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
          <div className="mb-1 flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
            <FileText size={13} className="text-[var(--accent)]" />
            <span>
              [{activeCitation.citationIndex}] {activeCitation.fileName}
              {typeof activeCitation.pageNumber === 'number'
                ? ` · Page ${activeCitation.pageNumber}`
                : ''}
            </span>
          </div>
          <p className="text-[var(--text-secondary)]">{activeCitation.snippet}</p>
        </div>
      )}
    </div>
  );
}

export function MessageList({ messages }: MessageListProps) {
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, messages[messages.length - 1]?.content]);

  return (
    <div className="mx-auto w-full max-w-[720px] px-4 sm:px-6 pt-8 pb-40 space-y-6">
      {messages.map((message) => {
        if (message.role === 'user') {
          return (
            <div key={message.id} className="flex justify-end">
              <div className="max-w-[82%] rounded-[20px] bg-[var(--bg-active)] px-4 py-2.5 text-[15px] leading-[1.55] text-[var(--text-primary)] whitespace-pre-wrap break-words">
                {message.content}
              </div>
            </div>
          );
        }

        return (
          <div key={message.id} className="flex flex-col items-start">
            <div className="kora-prose w-full break-words">
              {message.content ? (
                <ReactMarkdown
                  remarkPlugins={[remarkGfm]}
                  components={{
                    code: ({ className, children }) => (
                      <CodeBlock className={className}>{children}</CodeBlock>
                    ),
                  }}
                >
                  {message.content}
                </ReactMarkdown>
              ) : message.isStreaming ? (
                <span className="text-[14px] text-[var(--text-tertiary)]">
                  Thinking...
                </span>
              ) : null}
            </div>

            <CitationsBar citations={message.citations} />
          </div>
        );
      })}
      <div ref={bottomRef} />
    </div>
  );
}

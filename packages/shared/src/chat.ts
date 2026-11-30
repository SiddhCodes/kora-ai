import { z } from 'zod';

export const CitationSchema = z.object({
  citationIndex: z.number().int().positive(),
  documentId: z.string(),
  fileName: z.string(),
  pageNumber: z.number().int().positive().optional(),
  snippet: z.string(),
});

export type Citation = z.infer<typeof CitationSchema>;

export const SendMessageSchema = z.object({
  threadId: z.string().trim().min(1).optional(),
  content: z
    .string()
    .trim()
    .min(1, 'Message content cannot be empty')
    .max(32000, 'Message content is too long'),
  documentIds: z.array(z.string().trim().min(1)).max(20).optional(),
  attachmentIds: z.array(z.string().trim().min(1)).max(10).optional(),
  useWebSearch: z.boolean().optional(),
});

export type SendMessageInput = z.infer<typeof SendMessageSchema>;

export const RenameThreadSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Thread title cannot be empty')
    .max(200, 'Thread title must be at most 200 characters'),
});

export type RenameThreadInput = z.infer<typeof RenameThreadSchema>;

export const RetrieveDocumentsRequestSchema = z.object({
  query: z.string().trim().min(1, 'Query cannot be empty').max(2000),
  documentIds: z.array(z.string().trim().min(1)).optional(),
  topK: z.number().int().min(1).max(15).default(5),
});

export type RetrieveDocumentsRequest = z.infer<
  typeof RetrieveDocumentsRequestSchema
>;

export const RetrievedChunkDtoSchema = z.object({
  chunkId: z.string(),
  documentId: z.string(),
  fileName: z.string(),
  pageNumber: z.number().int().positive().optional(),
  chunkIndex: z.number().int().nonnegative(),
  content: z.string(),
  score: z.number(),
});

export type RetrievedChunkDto = z.infer<typeof RetrievedChunkDtoSchema>;

export const RetrieveDocumentsResponseSchema = z.object({
  chunks: z.array(RetrievedChunkDtoSchema),
  citations: z.array(CitationSchema),
  cached: z.boolean(),
});

export type RetrieveDocumentsResponse = z.infer<
  typeof RetrieveDocumentsResponseSchema
>;

export const ThreadDtoSchema = z.object({
  id: z.string(),
  title: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type ThreadDto = z.infer<typeof ThreadDtoSchema>;

export const MessageDtoSchema = z.object({
  id: z.string(),
  threadId: z.string(),
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  citations: z.array(CitationSchema),
  createdAt: z.string(),
});

export type MessageDto = z.infer<typeof MessageDtoSchema>;

export const MemoryItemDtoSchema = z.object({
  id: z.string(),
  threadId: z.string().optional(),
  kind: z.enum(['turn_summary', 'user_fact']),
  content: z.string(),
  createdAt: z.string(),
});

export type MemoryItemDto = z.infer<typeof MemoryItemDtoSchema>;

export const SseMetaEventSchema = z.object({
  type: z.literal('meta'),
  threadId: z.string(),
  userMessageId: z.string(),
  citations: z.array(CitationSchema),
  recalledMemoriesCount: z.number().int().nonnegative(),
});

export const SseTokenEventSchema = z.object({
  type: z.literal('token'),
  delta: z.string(),
});

export const SseDoneEventSchema = z.object({
  type: z.literal('done'),
  message: MessageDtoSchema,
  thread: ThreadDtoSchema,
});

export const SseErrorEventSchema = z.object({
  type: z.literal('error'),
  message: z.string(),
});

export const SseEventSchema = z.discriminatedUnion('type', [
  SseMetaEventSchema,
  SseTokenEventSchema,
  SseDoneEventSchema,
  SseErrorEventSchema,
]);

export type SseMetaEvent = z.infer<typeof SseMetaEventSchema>;
export type SseTokenEvent = z.infer<typeof SseTokenEventSchema>;
export type SseDoneEvent = z.infer<typeof SseDoneEventSchema>;
export type SseErrorEvent = z.infer<typeof SseErrorEventSchema>;
export type SseEvent = z.infer<typeof SseEventSchema>;

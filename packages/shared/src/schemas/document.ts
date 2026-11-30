import { z } from 'zod';

export const DocumentStatusSchema = z.enum(['processing', 'ready', 'failed']);

export type DocumentStatus = z.infer<typeof DocumentStatusSchema>;

export const DocumentDtoSchema = z.object({
  id: z.string(),
  fileName: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  status: DocumentStatusSchema,
  pageCount: z.number().int().nonnegative().nullable().optional(),
  chunkCount: z.number().int().nonnegative(),
  errorMessage: z.string().nullable().optional(),
  createdAt: z.string(),
});

export type DocumentDto = z.infer<typeof DocumentDtoSchema>;

export const DocumentListResponseSchema = z.object({
  documents: z.array(DocumentDtoSchema),
});

export type DocumentListResponse = z.infer<typeof DocumentListResponseSchema>;

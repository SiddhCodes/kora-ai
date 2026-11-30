import { describe, expect, it } from 'vitest';
import {
  CitationSchema,
  LoginSchema,
  RegisterSchema,
  SendMessageSchema,
  SseEventSchema,
} from '../src/index.js';

describe('@kora/shared schemas', () => {
  describe('RegisterSchema', () => {
    it('accepts valid input and normalizes email', () => {
      const parsed = RegisterSchema.parse({
        name: '  Maya Lin  ',
        email: '  MAYA@EXAMPLE.COM  ',
        password: 'Password123!',
      });
      expect(parsed.name).toBe('Maya Lin');
      expect(parsed.email).toBe('maya@example.com');
    });

    it('rejects short name, invalid email, and short password', () => {
      expect(
        RegisterSchema.safeParse({
          name: 'A',
          email: 'bad-email',
          password: 'short',
        }).success,
      ).toBe(false);
    });
  });

  describe('LoginSchema', () => {
    it('normalizes email and requires non-empty password', () => {
      const parsed = LoginSchema.parse({
        email: ' USER@Example.com ',
        password: 'secret',
      });
      expect(parsed.email).toBe('user@example.com');
      expect(
        LoginSchema.safeParse({ email: 'user@example.com', password: '' })
          .success,
      ).toBe(false);
    });
  });

  describe('SendMessageSchema', () => {
    it('validates prompt and optional attachments', () => {
      const parsed = SendMessageSchema.parse({
        content: '  Summarize my notes  ',
        documentIds: ['6748f3d2e894c51234567890'],
      });
      expect(parsed.content).toBe('Summarize my notes');
      expect(parsed.threadId).toBeUndefined();
    });

    it('rejects whitespace-only content or too many documentIds', () => {
      expect(SendMessageSchema.safeParse({ content: '   ' }).success).toBe(
        false,
      );
      expect(
        SendMessageSchema.safeParse({
          content: 'Hello',
          documentIds: Array.from({ length: 21 }, (_, i) => `doc-${i}`),
        }).success,
      ).toBe(false);
    });
  });

  describe('CitationSchema', () => {
    it('validates positive citationIndex and optional pageNumber', () => {
      expect(
        CitationSchema.safeParse({
          citationIndex: 1,
          documentId: 'doc-1',
          fileName: 'spec.pdf',
          pageNumber: 3,
          snippet: 'Excerpt text',
        }).success,
      ).toBe(true);

      expect(
        CitationSchema.safeParse({
          citationIndex: 0,
          documentId: 'doc-1',
          fileName: 'spec.pdf',
          snippet: 'Excerpt text',
        }).success,
      ).toBe(false);
    });
  });

  describe('SseEventSchema', () => {
    it('parses all valid SSE union variants and rejects unknown types', () => {
      expect(
        SseEventSchema.parse({
          type: 'meta',
          threadId: 't1',
          userMessageId: 'm1',
          citations: [],
          recalledMemoriesCount: 2,
        }).type,
      ).toBe('meta');

      expect(
        SseEventSchema.parse({ type: 'token', delta: 'hello ' }).type,
      ).toBe('token');

      expect(
        SseEventSchema.parse({
          type: 'done',
          message: {
            id: 'm2',
            threadId: 't1',
            role: 'assistant',
            content: 'hello',
            citations: [],
            createdAt: new Date().toISOString(),
          },
          thread: {
            id: 't1',
            title: 'Greeting',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        }).type,
      ).toBe('done');

      expect(
        SseEventSchema.parse({ type: 'error', message: 'Oops' }).type,
      ).toBe('error');

      expect(
        SseEventSchema.safeParse({ type: 'unknown', data: 123 }).success,
      ).toBe(false);
    });
  });
});

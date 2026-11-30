import { describe, expect, it } from 'vitest';
import {
  buildChunksFromPages,
  splitTextIntoChunks,
} from '../../src/services/ingestion.service.js';

describe('ingestion.service chunking', () => {
  it('returns empty array for blank input', () => {
    expect(splitTextIntoChunks('   \n\n  ')).toEqual([]);
  });

  it('splits long text recursively with overlapping context', () => {
    const paragraphs = Array.from({ length: 10 }, (_, idx) =>
      `Paragraph ${idx + 1}: Kora AI indexes knowledge documents using overlapping recursive text segments for reliable retrieval.`,
    ).join('\n\n');

    const chunks = splitTextIntoChunks(paragraphs, 240, 60);
    expect(chunks.length).toBeGreaterThan(3);

    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(300);
      expect(chunk.length).toBeGreaterThan(0);
    }

    // Verify overlap: ending words of chunk 0 appear at the start of chunk 1
    const firstWords = chunks[0]!.split(/\s+/);
    const tailWord = firstWords[firstWords.length - 1]!;
    expect(chunks[1]).toContain(tailWord);
  });

  it('preserves pageNumber and sequential chunkIndex across multi-page documents', () => {
    const page1Text = Array.from(
      { length: 6 },
      (_, i) => `Page one sentence ${i + 1} describing vector indexing.`,
    ).join('\n\n');
    const page2Text = 'Page two concise summary about cross-chat memory.';

    const chunks = buildChunksFromPages(
      [
        { pageNumber: 1, text: page1Text },
        { pageNumber: 2, text: page2Text },
      ],
      140,
      30,
    );

    expect(chunks.length).toBeGreaterThan(2);
    chunks.forEach((chunk, index) => {
      expect(chunk.chunkIndex).toBe(index);
    });

    const page1Chunks = chunks.filter((c) => c.pageNumber === 1);
    const page2Chunks = chunks.filter((c) => c.pageNumber === 2);
    expect(page1Chunks.length).toBeGreaterThan(1);
    expect(page2Chunks.length).toBe(1);
    expect(page2Chunks[0]!.content).toContain('cross-chat memory');
  });
});

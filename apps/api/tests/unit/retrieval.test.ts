import { describe, expect, it } from 'vitest';
import {
  fuseWithRrf,
  type RawChunkCandidate,
} from '../../src/services/retrieval.service.js';

function makeCandidate(
  id: string,
  score: number,
  chunkIndex = 0,
): RawChunkCandidate {
  return {
    chunkId: id,
    documentId: 'doc-1',
    fileName: 'guide.md',
    pageNumber: 1,
    chunkIndex,
    content: `Content for ${id}`,
    score,
  };
}

describe('retrieval.service fuseWithRrf', () => {
  it('ranks candidates present in both vector and keyword lists highest', () => {
    const vectorResults = [
      makeCandidate('chunk-a', 0.91, 0),
      makeCandidate('chunk-b', 0.85, 1),
      makeCandidate('chunk-c', 0.72, 2),
    ];
    const keywordResults = [
      makeCandidate('chunk-b', 1.2, 1),
      makeCandidate('chunk-d', 0.9, 3),
    ];

    const fused = fuseWithRrf(vectorResults, keywordResults, 5);
    expect(fused[0]?.chunkId).toBe('chunk-b');
    expect(fused.map((c) => c.chunkId)).toContain('chunk-d');
  });

  it('respects topK limit and filters low-score vector-only noise', () => {
    const vectorResults = [
      makeCandidate('chunk-1', 0.8, 0),
      makeCandidate('chunk-2', 0.05, 1),
      makeCandidate('chunk-3', 0.6, 2),
    ];
    const keywordResults = [makeCandidate('chunk-4', 0.9, 3)];

    const fused = fuseWithRrf(vectorResults, keywordResults, 2);
    expect(fused).toHaveLength(2);
    expect(fused.every((c) => c.score > 0)).toBe(true);
  });
});

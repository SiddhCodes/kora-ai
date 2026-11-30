const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'what',
  'when',
  'where',
  'which',
  'who',
  'whom',
  'whose',
  'why',
  'how',
  'are',
  'was',
  'were',
  'been',
  'being',
  'have',
  'has',
  'had',
  'does',
  'did',
  'can',
  'could',
  'should',
  'would',
  'will',
  'shall',
  'may',
  'might',
  'must',
  'about',
  'into',
  'onto',
  'upon',
  'over',
  'under',
  'between',
  'through',
  'during',
  'before',
  'after',
  'above',
  'below',
  'than',
  'then',
  'there',
  'their',
  'them',
  'they',
  'these',
  'those',
  'your',
  'yours',
  'our',
  'ours',
  'you',
  'earlier',
  'mentioned',
  'mention',
  'remember',
  'said',
  'told',
]);

export function isSearchNotReadyError(err: unknown): boolean {
  if (!(err instanceof Error)) {
    return false;
  }
  const msg = err.message.toLowerCase();
  const code = (err as { code?: number }).code;
  const codeName = (err as { codeName?: string }).codeName?.toLowerCase() ?? '';
  return (
    code === 40324 ||
    codeName.includes('searchnotenabled') ||
    codeName.includes('atlassearch') ||
    codeName.includes('indexnotfound') ||
    msg.includes('mongot') ||
    msg.includes('vectorsearch') ||
    msg.includes('$vectorsearch') ||
    msg.includes('search index') ||
    msg.includes('not ready') ||
    msg.includes('connection refused')
  );
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function tokenizeQuery(query: string): string[] {
  const rawTokens = query.toLowerCase().match(/[a-z0-9_.-]{2,}/g) ?? [];
  const uniqueTokens = [...new Set(rawTokens)];
  const meaningful = uniqueTokens.filter((token) => !STOP_WORDS.has(token));
  const selected = meaningful.length > 0 ? meaningful : uniqueTokens;
  return selected.slice(0, 12);
}

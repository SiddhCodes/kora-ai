import mongoose from 'mongoose';

export const VECTOR_INDEX_NAME = 'vector_index';

interface VectorIndexConfig {
  collectionName: string;
  filterPaths: string[];
}

const VECTOR_INDEX_CONFIGS: readonly VectorIndexConfig[] = [
  {
    collectionName: 'document_chunks',
    filterPaths: ['userId', 'documentId'],
  },
  {
    collectionName: 'chat_memories',
    filterPaths: ['userId'],
  },
];

interface SearchIndexRecord {
  name?: string;
  type?: string;
  status?: string;
  latestDefinition?: {
    fields?: Array<{
      type?: string;
      path?: string;
      numDimensions?: number;
      similarity?: string;
    }>;
  };
}

function buildVectorIndexDefinition(filterPaths: string[]) {
  return {
    fields: [
      {
        type: 'vector',
        path: 'embedding',
        numDimensions: 768,
        similarity: 'cosine',
      },
      ...filterPaths.map((path) => ({
        type: 'filter',
        path,
      })),
    ],
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientSearchNotReadyError(err: unknown): boolean {
  if (!(err instanceof Error)) {
    return false;
  }
  const msg = err.message.toLowerCase();
  const codeName = (err as { codeName?: string }).codeName?.toLowerCase() ?? '';
  return (
    codeName.includes('searchnotenabled') ||
    codeName.includes('atlassearch') ||
    msg.includes('mongot') ||
    msg.includes('search index') ||
    msg.includes('not ready') ||
    msg.includes('connection refused') ||
    msg.includes('temporarily unavailable')
  );
}

function matchesExpectedDefinition(
  index: SearchIndexRecord,
  expectedFilterPaths: string[],
): boolean {
  const fields = index.latestDefinition?.fields;
  if (!Array.isArray(fields)) {
    return false;
  }

  const hasVectorField = fields.some(
    (f) =>
      f.type === 'vector' &&
      f.path === 'embedding' &&
      f.numDimensions === 768 &&
      f.similarity === 'cosine',
  );

  if (!hasVectorField) {
    return false;
  }

  return expectedFilterPaths.every((path) =>
    fields.some((f) => f.type === 'filter' && f.path === path),
  );
}

async function ensureCollectionExists(
  db: mongoose.mongo.Db,
  collectionName: string,
): Promise<void> {
  const existing = await db.listCollections({ name: collectionName }).toArray();
  if (existing.length === 0) {
    await db.createCollection(collectionName);
    console.log(`[vectorIndexes] Created collection "${collectionName}"`);
  }
}

async function ensureCollectionVectorIndex(
  db: mongoose.mongo.Db,
  config: VectorIndexConfig,
): Promise<void> {
  const { collectionName, filterPaths } = config;
  await ensureCollectionExists(db, collectionName);
  const collection = db.collection(collectionName);
  const definition = buildVectorIndexDefinition(filterPaths);

  const existingIndexes = (await collection
    .listSearchIndexes(VECTOR_INDEX_NAME)
    .toArray()) as SearchIndexRecord[];

  const existing = existingIndexes.find((idx) => idx.name === VECTOR_INDEX_NAME);

  if (!existing) {
    await collection.createSearchIndex({
      name: VECTOR_INDEX_NAME,
      type: 'vectorSearch',
      definition,
    });
    console.log(
      `[vectorIndexes] Created "$vectorSearch" index "${VECTOR_INDEX_NAME}" on "${collectionName}" (768d, cosine, filters: ${filterPaths.join(', ')})`,
    );
    return;
  }

  if (!matchesExpectedDefinition(existing, filterPaths)) {
    await collection.updateSearchIndex(VECTOR_INDEX_NAME, definition);
    console.log(
      `[vectorIndexes] Updated "$vectorSearch" index "${VECTOR_INDEX_NAME}" on "${collectionName}" (filters: ${filterPaths.join(', ')})`,
    );
    return;
  }

  console.log(
    `[vectorIndexes] Verified "$vectorSearch" index "${VECTOR_INDEX_NAME}" on "${collectionName}" (status=${existing.status ?? 'unknown'})`,
  );
}

export async function ensureVectorIndexes(options?: {
  maxAttempts?: number;
  retryDelayMs?: number;
}): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) {
    console.warn('[vectorIndexes] Skipping bootstrap: MongoDB connection not initialized');
    return;
  }

  const maxAttempts = options?.maxAttempts ?? 5;
  const retryDelayMs = options?.retryDelayMs ?? 2000;

  for (const config of VECTOR_INDEX_CONFIGS) {
    let completed = false;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        await ensureCollectionVectorIndex(db, config);
        completed = true;
        break;
      } catch (err) {
        if (isTransientSearchNotReadyError(err) && attempt < maxAttempts) {
          console.warn(
            `[vectorIndexes] Local Atlas Search not ready for "${config.collectionName}" (attempt ${attempt}/${maxAttempts}); retrying in ${retryDelayMs}ms...`,
          );
          await sleep(retryDelayMs);
          continue;
        }

        console.warn(
          `[vectorIndexes] Could not ensure "$vectorSearch" index on "${config.collectionName}": ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
        break;
      }
    }

    if (!completed) {
      console.warn(
        `[vectorIndexes] Continuing startup without verified vector index on "${config.collectionName}"`,
      );
    }
  }
}

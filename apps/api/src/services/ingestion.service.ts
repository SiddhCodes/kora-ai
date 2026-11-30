import mammoth from 'mammoth';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { DocumentModel } from '../models/Document.js';
import { DocumentChunkModel } from '../models/DocumentChunk.js';
import { embedTexts } from './embedding.service.js';
import { getFileBufferFromStorage } from './storage.service.js';

const CHUNK_SIZE = 600;
const CHUNK_OVERLAP = 120;
const SEPARATORS = ['\n\n', '\n', '. ', ' ', ''] as const;

export interface ExtractedPage {
  pageNumber: number | null;
  text: string;
}

interface ExtractionResult {
  pages: ExtractedPage[];
  pageCount: number | null;
}

export interface TextChunk {
  chunkIndex: number;
  pageNumber: number | null;
  content: string;
}

function normalizeText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function extractPdfPages(buffer: Buffer): Promise<ExtractionResult> {
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    verbosity: 0,
  });

  const pdf = await loadingTask.promise;
  try {
    const pages: ExtractedPage[] = [];

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();

      let pageText = '';
      for (const item of textContent.items) {
        if ('str' in item && typeof item.str === 'string') {
          pageText += item.str;
          pageText += item.hasEOL ? '\n' : ' ';
        }
      }

      const cleaned = normalizeText(pageText);
      if (cleaned.length > 0) {
        pages.push({ pageNumber: pageNum, text: cleaned });
      }
    }

    return { pages, pageCount: pdf.numPages };
  } finally {
    await pdf.cleanup();
    await loadingTask.destroy();
  }
}

async function extractDocx(buffer: Buffer): Promise<ExtractionResult> {
  const result = await mammoth.extractRawText({ buffer });
  const cleaned = normalizeText(result.value);
  return {
    pages: cleaned ? [{ pageNumber: null, text: cleaned }] : [],
    pageCount: null,
  };
}

function extractPlainText(buffer: Buffer): ExtractionResult {
  const cleaned = normalizeText(buffer.toString('utf8'));
  return {
    pages: cleaned ? [{ pageNumber: null, text: cleaned }] : [],
    pageCount: null,
  };
}

async function extractDocumentText(
  buffer: Buffer,
  mimeType: string,
): Promise<ExtractionResult> {
  switch (mimeType) {
    case 'application/pdf':
      return extractPdfPages(buffer);
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
      return extractDocx(buffer);
    case 'text/plain':
    case 'text/markdown':
      return extractPlainText(buffer);
    default:
      throw new Error(`Unsupported document MIME type: ${mimeType}`);
  }
}

function recursiveSplit(text: string, sepIndex: number, maxSize: number): string[] {
  if (text.length <= maxSize) {
    return text ? [text] : [];
  }

  const separator = SEPARATORS[sepIndex];
  if (separator === undefined || separator === '') {
    const slices: string[] = [];
    for (let i = 0; i < text.length; i += maxSize) {
      slices.push(text.slice(i, i + maxSize));
    }
    return slices;
  }

  const parts = text.split(separator);
  if (parts.length === 1) {
    return recursiveSplit(text, sepIndex + 1, maxSize);
  }

  const segments: string[] = [];
  let current = '';

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i] ?? '';
    const piece = i < parts.length - 1 ? `${part}${separator}` : part;
    if (!piece) {
      continue;
    }

    if (piece.length > maxSize) {
      if (current.trim()) {
        segments.push(current.trim());
        current = '';
      }
      segments.push(...recursiveSplit(piece, sepIndex + 1, maxSize));
      continue;
    }

    if (current.length + piece.length <= maxSize) {
      current += piece;
    } else {
      if (current.trim()) {
        segments.push(current.trim());
      }
      current = piece;
    }
  }

  if (current.trim()) {
    segments.push(current.trim());
  }

  return segments;
}

function extractOverlapPrefix(chunk: string, overlapSize: number): string {
  if (chunk.length <= overlapSize) {
    return chunk;
  }
  const tail = chunk.slice(-overlapSize);
  const firstSpace = tail.indexOf(' ');
  if (firstSpace > 0 && firstSpace < tail.length - 1) {
    return tail.slice(firstSpace + 1);
  }
  return tail;
}

export function splitTextIntoChunks(
  text: string,
  chunkSize = CHUNK_SIZE,
  overlap = CHUNK_OVERLAP,
): string[] {
  const cleaned = normalizeText(text);
  if (!cleaned) {
    return [];
  }

  const baseSegments = recursiveSplit(cleaned, 0, chunkSize);
  if (baseSegments.length <= 1) {
    return baseSegments;
  }

  const overlappedChunks: string[] = [];
  for (let i = 0; i < baseSegments.length; i++) {
    const segment = baseSegments[i]!;
    if (i === 0 || overlap <= 0) {
      overlappedChunks.push(segment);
      continue;
    }

    const prefix = extractOverlapPrefix(baseSegments[i - 1]!, overlap);
    const combined = `${prefix} ${segment}`.trim();

    if (combined.length <= chunkSize + overlap) {
      overlappedChunks.push(combined);
    } else {
      overlappedChunks.push(segment);
    }
  }

  return overlappedChunks;
}

export function buildChunksFromPages(
  pages: ExtractedPage[],
  chunkSize = CHUNK_SIZE,
  overlap = CHUNK_OVERLAP,
): TextChunk[] {
  const chunks: TextChunk[] = [];
  let chunkIndex = 0;

  for (const page of pages) {
    const pageChunks = splitTextIntoChunks(page.text, chunkSize, overlap);
    for (const content of pageChunks) {
      chunks.push({
        chunkIndex: chunkIndex++,
        pageNumber: page.pageNumber,
        content,
      });
    }
  }

  return chunks;
}

export async function ingestDocument(documentId: string): Promise<void> {
  const doc = await DocumentModel.findById(documentId);
  if (!doc) {
    console.warn(`[ingestion] Document "${documentId}" no longer exists; skipping`);
    return;
  }

  try {
    const storageKey = doc.storageKey ?? doc.r2Key;
    if (!storageKey) {
      throw new Error('Document is missing storageKey');
    }
    const buffer = await getFileBufferFromStorage(storageKey);
    const { pages, pageCount } = await extractDocumentText(buffer, doc.mimeType);

    const chunks = buildChunksFromPages(pages);

    if (chunks.length === 0) {
      throw new Error('No extractable text content found in document');
    }

    const embeddings = await embedTexts(chunks.map((c) => c.content));

    await DocumentChunkModel.deleteMany({ documentId: doc._id });

    await DocumentChunkModel.insertMany(
      chunks.map((chunk, idx) => ({
        userId: doc.userId,
        documentId: doc._id,
        fileName: doc.fileName,
        chunkIndex: chunk.chunkIndex,
        pageNumber: chunk.pageNumber,
        content: chunk.content,
        embedding: embeddings[idx]!,
      })),
      { ordered: true },
    );

    await DocumentModel.updateOne(
      { _id: doc._id },
      {
        $set: {
          status: 'ready',
          pageCount,
          chunkCount: chunks.length,
          errorMessage: null,
        },
      },
    );

    console.log(
      `[ingestion] Document "${doc.fileName}" (${doc._id.toString()}) ready: ${chunks.length} chunks`,
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unexpected document ingestion error';

    console.error(
      `[ingestion] Failed document "${doc.fileName}" (${documentId}):`,
      message,
    );

    await DocumentChunkModel.deleteMany({ documentId: doc._id }).catch(() => {});
    await DocumentModel.updateOne(
      { _id: doc._id },
      {
        $set: {
          status: 'failed',
          errorMessage: message.slice(0, 1000),
        },
      },
    ).catch((updateErr) => {
      console.error('[ingestion] Failed to update failed status:', updateErr);
    });
  }
}

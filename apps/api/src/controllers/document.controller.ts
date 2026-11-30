import crypto from 'node:crypto';
import path from 'node:path';
import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import type { RetrieveDocumentsRequest } from '@kora/shared';
import { DocumentModel, toDocumentDto } from '../models/Document.js';
import { DocumentChunkModel } from '../models/DocumentChunk.js';
import { ingestDocument } from '../services/ingestion.service.js';
import {
  deleteFileFromStorage,
  uploadFileToStorage,
} from '../services/storage.service.js';
import {
  invalidateUserRagCache,
  retrieveRelevantChunks,
} from '../services/retrieval.service.js';
import { AppError } from '../utils/errors.js';

export const ALLOWED_DOCUMENT_MIME_TYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'text/markdown',
  'text/x-markdown',
]);

function normalizeMimeType(mimeType: string): string {
  return mimeType === 'text/x-markdown' ? 'text/markdown' : mimeType;
}

function getValidatedDocumentId(rawId: string | string[] | undefined): string {
  const id = Array.isArray(rawId) ? rawId[0] : rawId;
  if (!id || !mongoose.isValidObjectId(id)) {
    throw AppError.badRequest('Invalid document ID');
  }
  return id;
}

export async function uploadDocument(req: Request, res: Response): Promise<void> {
  if (!req.userId) {
    throw AppError.unauthorized();
  }

  const file = req.file;
  if (!file) {
    throw AppError.badRequest('A file is required under form field "file"');
  }

  const mimeType = normalizeMimeType(file.mimetype);
  if (!ALLOWED_DOCUMENT_MIME_TYPES.has(mimeType)) {
    throw AppError.badRequest(
      `Unsupported file type "${file.mimetype}". Allowed types: PDF, DOCX, TXT, Markdown.`,
    );
  }

  const displayFileName = path.basename(file.originalname) || 'document';
  const safeKeyName = displayFileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storageKey = `documents/${req.userId}/${crypto.randomUUID()}-${safeKeyName}`;

  await uploadFileToStorage(storageKey, file.buffer, mimeType);

  let doc;
  try {
    doc = await DocumentModel.create({
      userId: new mongoose.Types.ObjectId(req.userId),
      fileName: displayFileName,
      storageKey,
      mimeType,
      sizeBytes: file.size,
      status: 'processing',
      chunkCount: 0,
    });
  } catch (err) {
    await deleteFileFromStorage(storageKey).catch(() => {});
    throw err;
  }

  const userId = req.userId;
  void ingestDocument(doc._id.toString()).finally(() => {
    void invalidateUserRagCache(userId);
  });

  res.status(202).json({
    document: toDocumentDto(doc),
  });
}

export async function listDocuments(req: Request, res: Response): Promise<void> {
  if (!req.userId) {
    throw AppError.unauthorized();
  }

  const docs = await DocumentModel.find({
    userId: new mongoose.Types.ObjectId(req.userId),
  }).sort({ createdAt: -1 });

  res.status(200).json({
    documents: docs.map(toDocumentDto),
  });
}

export async function getDocument(req: Request, res: Response): Promise<void> {
  if (!req.userId) {
    throw AppError.unauthorized();
  }

  const id = getValidatedDocumentId(req.params.id);
  const doc = await DocumentModel.findOne({
    _id: id,
    userId: new mongoose.Types.ObjectId(req.userId),
  });

  if (!doc) {
    throw AppError.notFound('Document not found');
  }

  res.status(200).json({
    document: toDocumentDto(doc),
  });
}

export async function deleteDocument(req: Request, res: Response): Promise<void> {
  if (!req.userId) {
    throw AppError.unauthorized();
  }

  const id = getValidatedDocumentId(req.params.id);
  const userObjectId = new mongoose.Types.ObjectId(req.userId);

  const doc = await DocumentModel.findOne({
    _id: id,
    userId: userObjectId,
  });

  if (!doc) {
    throw AppError.notFound('Document not found');
  }

  await DocumentChunkModel.deleteMany({
    documentId: doc._id,
    userId: userObjectId,
  });

  const storageKey = doc.storageKey ?? doc.r2Key;
  if (storageKey) {
    await deleteFileFromStorage(storageKey);
  }
  await doc.deleteOne();
  await invalidateUserRagCache(req.userId);

  res.status(200).json({
    message: 'Document deleted successfully',
  });
}

export async function searchDocuments(
  req: Request,
  res: Response,
): Promise<void> {
  if (!req.userId) {
    throw AppError.unauthorized();
  }

  const { query, documentIds, topK } = req.body as RetrieveDocumentsRequest;
  const result = await retrieveRelevantChunks({
    userId: req.userId,
    query,
    documentIds,
    topK,
  });

  res.status(200).json(result);
}

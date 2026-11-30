import mongoose, {
  Schema,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';
import type { DocumentDto, DocumentStatus } from '@kora/shared';

export interface IDocument {
  userId: Types.ObjectId;
  fileName: string;
  storageKey: string;
  r2Key?: string;
  mimeType: string;
  sizeBytes: number;
  status: DocumentStatus;
  pageCount?: number | null;
  chunkCount: number;
  errorMessage?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type DocumentRecord = HydratedDocument<IDocument>;

const documentSchema = new Schema<IDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    fileName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    storageKey: {
      type: String,
      required: true,
      unique: true,
    },
    r2Key: {
      type: String,
      required: false,
    },
    mimeType: {
      type: String,
      required: true,
    },
    sizeBytes: {
      type: Number,
      required: true,
      min: 0,
    },
    status: {
      type: String,
      enum: ['processing', 'ready', 'failed'],
      default: 'processing',
      required: true,
      index: true,
    },
    pageCount: {
      type: Number,
      default: null,
    },
    chunkCount: {
      type: Number,
      default: 0,
      required: true,
      min: 0,
    },
    errorMessage: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'documents',
  },
);

documentSchema.index({ userId: 1, createdAt: -1 });

export function toDocumentDto(doc: DocumentRecord): DocumentDto {
  return {
    id: doc._id.toString(),
    fileName: doc.fileName,
    mimeType: doc.mimeType,
    sizeBytes: doc.sizeBytes,
    status: doc.status,
    pageCount: doc.pageCount ?? null,
    chunkCount: doc.chunkCount,
    errorMessage: doc.errorMessage ?? null,
    createdAt: doc.createdAt.toISOString(),
  };
}

export const DocumentModel: Model<IDocument> =
  mongoose.models.Document ?? mongoose.model<IDocument>('Document', documentSchema);

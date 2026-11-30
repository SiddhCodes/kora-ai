import mongoose, {
  Schema,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';

export const EMBEDDING_DIMENSIONS = 768;

export interface IDocumentChunk {
  userId: Types.ObjectId;
  documentId: Types.ObjectId;
  fileName: string;
  chunkIndex: number;
  pageNumber?: number | null;
  content: string;
  embedding: number[];
  createdAt: Date;
  updatedAt: Date;
}

export type DocumentChunkRecord = HydratedDocument<IDocumentChunk>;

const documentChunkSchema = new Schema<IDocumentChunk>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    documentId: {
      type: Schema.Types.ObjectId,
      ref: 'Document',
      required: true,
      index: true,
    },
    fileName: {
      type: String,
      required: true,
      trim: true,
    },
    chunkIndex: {
      type: Number,
      required: true,
      min: 0,
    },
    pageNumber: {
      type: Number,
      default: null,
    },
    content: {
      type: String,
      required: true,
    },
    embedding: {
      type: [Number],
      required: true,
      validate: {
        validator: (value: number[]) =>
          Array.isArray(value) && value.length === EMBEDDING_DIMENSIONS,
        message: `Embedding vector must contain exactly ${EMBEDDING_DIMENSIONS} dimensions`,
      },
    },
  },
  {
    timestamps: true,
    collection: 'document_chunks',
  },
);

documentChunkSchema.index({ documentId: 1, chunkIndex: 1 });

export const DocumentChunkModel: Model<IDocumentChunk> =
  mongoose.models.DocumentChunk ??
  mongoose.model<IDocumentChunk>('DocumentChunk', documentChunkSchema);

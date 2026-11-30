import mongoose, {
  Schema,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';
import type { MemoryItemDto } from '@kora/shared';
import { EMBEDDING_DIMENSIONS } from './DocumentChunk.js';

export type MemoryKind = 'turn_summary' | 'user_fact';

export interface IChatMemory {
  userId: Types.ObjectId;
  threadId?: Types.ObjectId | null;
  kind: MemoryKind;
  content: string;
  embedding: number[];
  dedupeKey?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ChatMemoryDocument = HydratedDocument<IChatMemory>;

const chatMemorySchema = new Schema<IChatMemory>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    threadId: {
      type: Schema.Types.ObjectId,
      ref: 'Thread',
      default: null,
      index: true,
    },
    kind: {
      type: String,
      enum: ['turn_summary', 'user_fact'],
      required: true,
    },
    content: {
      type: String,
      required: true,
      trim: true,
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
    dedupeKey: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'chat_memories',
  },
);

chatMemorySchema.index({ userId: 1, createdAt: -1 });
chatMemorySchema.index(
  { userId: 1, dedupeKey: 1 },
  {
    unique: true,
    partialFilterExpression: { dedupeKey: { $type: 'string' } },
  },
);

export function toMemoryItemDto(memory: ChatMemoryDocument): MemoryItemDto {
  return {
    id: memory._id.toString(),
    ...(memory.threadId ? { threadId: memory.threadId.toString() } : {}),
    kind: memory.kind,
    content: memory.content,
    createdAt: memory.createdAt.toISOString(),
  };
}

export const ChatMemoryModel: Model<IChatMemory> =
  mongoose.models.ChatMemory ??
  mongoose.model<IChatMemory>('ChatMemory', chatMemorySchema);

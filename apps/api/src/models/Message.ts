import mongoose, {
  Schema,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';
import type { Citation, MessageDto } from '@kora/shared';

export type MessageRole = 'user' | 'assistant';

export interface IMessage {
  threadId: Types.ObjectId;
  userId: Types.ObjectId;
  role: MessageRole;
  content: string;
  citations: Citation[];
  createdAt: Date;
  updatedAt: Date;
}

export type MessageDocument = HydratedDocument<IMessage>;

const citationSubSchema = new Schema<Citation>(
  {
    citationIndex: { type: Number, required: true, min: 1 },
    documentId: { type: String, required: true, trim: true },
    fileName: { type: String, required: true, trim: true },
    pageNumber: { type: Number },
    snippet: { type: String, required: true, trim: true },
  },
  { _id: false },
);

const messageSchema = new Schema<IMessage>(
  {
    threadId: {
      type: Schema.Types.ObjectId,
      ref: 'Thread',
      required: true,
      index: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    role: {
      type: String,
      enum: ['user', 'assistant'],
      required: true,
    },
    content: {
      type: String,
      required: true,
    },
    citations: {
      type: [citationSubSchema],
      default: [],
    },
  },
  {
    timestamps: true,
    collection: 'messages',
  },
);

messageSchema.index({ threadId: 1, createdAt: 1 });

export function toMessageDto(message: MessageDocument): MessageDto {
  return {
    id: message._id.toString(),
    threadId: message.threadId.toString(),
    role: message.role,
    content: message.content,
    citations: message.citations.map((c) => ({
      citationIndex: c.citationIndex,
      documentId: c.documentId,
      fileName: c.fileName,
      ...(typeof c.pageNumber === 'number' && c.pageNumber > 0
        ? { pageNumber: c.pageNumber }
        : {}),
      snippet: c.snippet,
    })),
    createdAt: message.createdAt.toISOString(),
  };
}

export const MessageModel: Model<IMessage> =
  mongoose.models.Message ?? mongoose.model<IMessage>('Message', messageSchema);

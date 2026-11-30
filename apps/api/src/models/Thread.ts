import mongoose, {
  Schema,
  type HydratedDocument,
  type Model,
  type Types,
} from 'mongoose';
import type { ThreadDto } from '@kora/shared';

export interface IThread {
  userId: Types.ObjectId;
  title: string;
  createdAt: Date;
  updatedAt: Date;
}

export type ThreadDocument = HydratedDocument<IThread>;

const threadSchema = new Schema<IThread>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      default: 'New Chat',
      maxlength: 200,
    },
  },
  {
    timestamps: true,
    collection: 'threads',
  },
);

threadSchema.index({ userId: 1, updatedAt: -1 });

export function toThreadDto(thread: ThreadDocument): ThreadDto {
  return {
    id: thread._id.toString(),
    title: thread.title,
    createdAt: thread.createdAt.toISOString(),
    updatedAt: thread.updatedAt.toISOString(),
  };
}

export const ThreadModel: Model<IThread> =
  mongoose.models.Thread ?? mongoose.model<IThread>('Thread', threadSchema);

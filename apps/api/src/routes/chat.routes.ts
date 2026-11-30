import { Router } from 'express';
import { RenameThreadSchema, SendMessageSchema } from '@kora/shared';
import * as chatController from '../controllers/chat.controller.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { validateBody } from '../middleware/validate.js';

export const chatRouter = Router();

chatRouter.use(requireAuth);

chatRouter.get('/threads', chatController.listThreads);
chatRouter.get('/threads/:threadId/messages', chatController.getThreadMessages);
chatRouter.patch(
  '/threads/:threadId',
  validateBody(RenameThreadSchema),
  chatController.renameThread,
);
chatRouter.delete('/threads/:threadId', chatController.deleteThread);

chatRouter.get('/memories', chatController.listMemories);
chatRouter.delete('/memories/:memoryId', chatController.deleteMemory);

chatRouter.post(
  '/stream',
  validateBody(SendMessageSchema),
  chatController.streamChat,
);

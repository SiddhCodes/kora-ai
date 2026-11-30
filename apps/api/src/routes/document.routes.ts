import { Router } from 'express';
import multer from 'multer';
import { RetrieveDocumentsRequestSchema } from '@kora/shared';
import * as documentController from '../controllers/document.controller.js';
import { ALLOWED_DOCUMENT_MIME_TYPES } from '../controllers/document.controller.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { validateBody } from '../middleware/validate.js';
import { AppError } from '../utils/errors.js';

const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024; // 15MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_DOCUMENT_MIME_TYPES.has(file.mimetype)) {
      cb(
        AppError.badRequest(
          `Unsupported file type "${file.mimetype}". Allowed types: PDF, DOCX, TXT, Markdown.`,
        ),
      );
      return;
    }
    cb(null, true);
  },
});

export const documentRouter = Router();

documentRouter.use(requireAuth);

documentRouter.post(
  '/upload',
  upload.single('file'),
  documentController.uploadDocument,
);
documentRouter.post(
  '/search',
  validateBody(RetrieveDocumentsRequestSchema),
  documentController.searchDocuments,
);
documentRouter.get('/', documentController.listDocuments);
documentRouter.get('/:id', documentController.getDocument);
documentRouter.delete('/:id', documentController.deleteDocument);

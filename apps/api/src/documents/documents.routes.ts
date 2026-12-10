import { Router, type NextFunction, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import multer, { MulterError } from "multer";

import { requireUser } from "../auth/sessions";
import { deleteDocument, downloadFile, listDocuments, replaceDocument, uploadDocument } from "./documents.controller";

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 0 },
  defParamCharset: "utf8",
}).single("file");

const uploadLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  keyGenerator: (req) => req.userId!,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many uploads, try again later" },
});

function receiveFile(req: Request, res: Response, next: NextFunction) {
  upload(req, res, (err) => {
    if (err instanceof MulterError) {
      const tooBig = err.code === "LIMIT_FILE_SIZE";

      res.status(tooBig ? 413 : 400).json({ error: tooBig ? "File is larger than 20MB" : "Upload one file in the file field" });

      return;
    }

    next(err);
  });
}

export const documentsRouter = Router();

documentsRouter.use(requireUser);

documentsRouter.get("/", listDocuments);
documentsRouter.post("/", uploadLimit, receiveFile, uploadDocument);
documentsRouter.post("/:id/versions", uploadLimit, receiveFile, replaceDocument);
documentsRouter.get("/:id/file", downloadFile);
documentsRouter.delete("/:id", deleteDocument);

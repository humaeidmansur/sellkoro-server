import multer from "multer";
import type { NextFunction, Request, Response } from "express";
import { fileTypeFromBuffer } from "file-type";

const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function isValidImageBuffer(buffer: Buffer, mimetype: string): Promise<boolean> {
  const detected = await fileTypeFromBuffer(buffer);
  return Boolean(detected && allowedTypes.has(detected.mime) && detected.mime === mimetype);
}

export function imageUpload(maxBytes: number, field: string, multiple = false) {
  const parser = multiple
    ? multer({ storage: multer.memoryStorage(), limits: { fileSize: maxBytes, files: 12, fields: 0 } }).array(field, 12)
    : multer({ storage: multer.memoryStorage(), limits: { fileSize: maxBytes, files: 1, fields: 0 } }).single(field);
  return (req: Request, res: Response, next: NextFunction): void => {
    parser(req, res, (error: unknown) => {
      if (error) {
        const status = error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
        res.status(status).json({ success: false, message: status === 413 ? "Image exceeds the allowed size" : "Image upload is invalid" });
        return;
      }
      const files = Array.isArray(req.files) ? req.files : req.file ? [req.file] : [];
      if (!files.length) {
        res.status(400).json({ success: false, message: "Choose an image to upload" });
        return;
      }
      void Promise.all(files.map((file) => isValidImageBuffer(file.buffer, file.mimetype))).then((valid) => {
        if (valid.some((item) => !item)) {
          res.status(400).json({ success: false, message: "Only valid JPEG, PNG, or WebP images are supported" });
          return;
        }
        next();
      }).catch(() => {
        res.status(400).json({ success: false, message: "Could not validate image file" });
      });
    });
  };
}

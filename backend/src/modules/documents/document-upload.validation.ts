import path from 'path';
import PizZip from 'pizzip';
import { AppError } from '../../errors/AppError.js';

/** Matches the extensions accepted by the existing Document Repository upload control. */
export const MAX_DOCUMENT_UPLOAD_BYTES = 25 * 1024 * 1024;
export const MAX_DOCUMENT_BASE64_CHARS = Math.ceil(MAX_DOCUMENT_UPLOAD_BYTES / 3) * 4 + 512;

export interface ValidatedDocumentUpload {
  buffer: Buffer;
  fileName: string;
  fileType: string;
}

const FILE_TYPES: Record<string, { mime: string; acceptedMimes: string[] }> = {
  '.pdf': { mime: 'application/pdf', acceptedMimes: ['application/pdf'] },
  '.doc': { mime: 'application/msword', acceptedMimes: ['application/msword'] },
  '.docx': {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    acceptedMimes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  },
  '.txt': { mime: 'text/plain', acceptedMimes: ['text/plain'] },
  '.png': { mime: 'image/png', acceptedMimes: ['image/png'] },
  '.jpg': { mime: 'image/jpeg', acceptedMimes: ['image/jpeg', 'image/jpg'] },
  '.jpeg': { mime: 'image/jpeg', acceptedMimes: ['image/jpeg', 'image/jpg'] },
  '.tif': { mime: 'image/tiff', acceptedMimes: ['image/tiff', 'image/x-tiff'] },
  '.tiff': { mime: 'image/tiff', acceptedMimes: ['image/tiff', 'image/x-tiff'] },
};

export function decodeBase64Document(content: string): Buffer {
  if (typeof content !== 'string' || !content.trim()) {
    throw AppError.badRequest('A non-empty file payload is required.', 'FILE_REQUIRED');
  }

  const trimmed = content.trim();
  const comma = trimmed.indexOf(',');
  const payload = trimmed.startsWith('data:') && comma >= 0 ? trimmed.slice(comma + 1) : trimmed;
  const normalized = payload.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');

  if (normalized.length > MAX_DOCUMENT_BASE64_CHARS) {
    throw new AppError('Document exceeds the 25 MiB upload limit.', 413, 'FILE_TOO_LARGE');
  }
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized) || normalized.length % 4 === 1) {
    throw AppError.badRequest('File payload is not valid base64.', 'INVALID_FILE_ENCODING');
  }

  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  const buffer = Buffer.from(padded, 'base64');
  if (!buffer.length) throw AppError.badRequest('The uploaded file is empty.', 'EMPTY_FILE');
  if (buffer.length > MAX_DOCUMENT_UPLOAD_BYTES) {
    throw new AppError('Document exceeds the 25 MiB upload limit.', 413, 'FILE_TOO_LARGE');
  }

  return buffer;
}

function hasSignature(buffer: Buffer, signature: number[], offset = 0): boolean {
  return buffer.length >= offset + signature.length && signature.every((byte, i) => buffer[offset + i] === byte);
}

function validateTextFile(buffer: Buffer): void {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    if (text.includes('\u0000')) throw new Error('NUL byte in text file');
  } catch {
    throw AppError.badRequest('TXT files must contain valid UTF-8 text.', 'INVALID_FILE_CONTENT');
  }
}

function validateDocx(buffer: Buffer): void {
  try {
    const zip = new PizZip(buffer);
    if (!zip.file('[Content_Types].xml') || !zip.file('word/document.xml')) {
      throw new Error('Required DOCX entries are missing.');
    }
  } catch {
    throw AppError.badRequest('The DOCX file is invalid or incomplete.', 'INVALID_FILE_CONTENT');
  }
}

/** Validates actual bytes, extension and MIME before any document/database/storage write. */
export function validateDocumentFile(fileName: string, fileType: string, buffer: Buffer): ValidatedDocumentUpload {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw AppError.badRequest('The uploaded file is empty or missing.', 'FILE_REQUIRED');
  }
  if (buffer.length > MAX_DOCUMENT_UPLOAD_BYTES) {
    throw new AppError('Document exceeds the 25 MiB upload limit.', 413, 'FILE_TOO_LARGE');
  }

  const safeName = path.basename(String(fileName || '')).replace(/[^a-zA-Z0-9._-]/g, '_');
  const extension = path.extname(safeName).toLowerCase();
  const policy = FILE_TYPES[extension];
  if (!policy) {
    throw new AppError('This file type is not supported. Upload PDF, DOC, DOCX, TXT, PNG, JPG, or TIFF.', 415, 'UNSUPPORTED_FILE_TYPE');
  }

  const suppliedMime = String(fileType || '').split(';', 1)[0].trim().toLowerCase();
  // Some browsers report application/octet-stream; actual byte signatures still must prove the type.
  if (suppliedMime && suppliedMime !== 'application/octet-stream' && !policy.acceptedMimes.includes(suppliedMime)) {
    throw new AppError('File extension and content type do not match.', 415, 'FILE_TYPE_MISMATCH');
  }

  let valid = false;
  switch (extension) {
    case '.pdf':
      valid = buffer.subarray(0, 5).toString('ascii') === '%PDF-';
      break;
    case '.doc':
      valid = hasSignature(buffer, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
      break;
    case '.docx':
      valid = hasSignature(buffer, [0x50, 0x4b]) && (() => { validateDocx(buffer); return true; })();
      break;
    case '.txt':
      validateTextFile(buffer);
      valid = true;
      break;
    case '.png':
      valid = hasSignature(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      break;
    case '.jpg':
    case '.jpeg':
      valid = hasSignature(buffer, [0xff, 0xd8, 0xff]);
      break;
    case '.tif':
    case '.tiff':
      valid = hasSignature(buffer, [0x49, 0x49, 0x2a, 0x00]) || hasSignature(buffer, [0x4d, 0x4d, 0x00, 0x2a]);
      break;
  }

  if (!valid) throw AppError.badRequest('File contents do not match the supported file type.', 'INVALID_FILE_CONTENT');
  return { buffer, fileName: safeName, fileType: policy.mime };
}

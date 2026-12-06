import type { ChatMessageContentPart } from '../types';

export interface AttachedImageItem {
  id: string;
  name: string;
  dataUrl: string;
}

export interface AttachedFileItem {
  id: string;
  name: string;
  size: number;
  content: string;
  language: string;
}

const EXTENSION_TO_LANGUAGE: Record<string, string> = {
  ts: 'typescript',
  tsx: 'tsx',
  js: 'javascript',
  jsx: 'jsx',
  mjs: 'javascript',
  cjs: 'javascript',
  py: 'python',
  json: 'json',
  md: 'markdown',
  markdown: 'markdown',
  txt: 'text',
  csv: 'csv',
  tsv: 'text',
  html: 'html',
  htm: 'html',
  css: 'css',
  scss: 'scss',
  xml: 'xml',
  svg: 'svg',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'toml',
  ini: 'ini',
  env: 'text',
  sql: 'sql',
  sh: 'bash',
  bash: 'bash',
  ps1: 'powershell',
  java: 'java',
  pas: 'pascal',
  dpr: 'pascal',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  go: 'go',
  rs: 'rust',
  rb: 'ruby',
  php: 'php',
  log: 'text',
  pdf: 'text',
};

export const MAX_TEXT_ATTACHMENT_CHARS = 120_000;

export const getFileExtension = (filename: string): string => {
  const idx = filename.lastIndexOf('.');
  if (idx <= 0 || idx === filename.length - 1) return '';
  return filename.slice(idx + 1).toLowerCase();
};

export const isImageFile = (file: { type?: string; name: string }): boolean => {
  if (file.type && file.type.startsWith('image/')) return true;
  const ext = getFileExtension(file.name);
  return ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'avif'].includes(ext);
};

export const isSupportedDocumentFile = (file: { type?: string; name: string }): boolean => {
  if (isImageFile(file)) return false;
  if (file.type && (file.type.startsWith('text/') || file.type === 'application/json' || file.type === 'application/pdf' || file.type === 'application/xml')) {
    return true;
  }
  const ext = getFileExtension(file.name);
  return Boolean(ext && EXTENSION_TO_LANGUAGE[ext]);
};

export const inferFileLanguage = (filename: string): string => {
  const ext = getFileExtension(filename);
  return EXTENSION_TO_LANGUAGE[ext] || 'text';
};

/**
 * Lightweight client-side text extraction fallback for uncompressed PDF text streams
 * when no external PDF worker is loaded.
 */
export const extractBasicPdfText = (buffer: ArrayBuffer): string => {
  const bytes = new Uint8Array(buffer);
  let latin1 = '';
  const limit = Math.min(bytes.length, 2 * 1024 * 1024);
  for (let i = 0; i < limit; i++) {
    latin1 += String.fromCharCode(bytes[i]);
  }
  const matches: string[] = [];
  const textRunRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g;
  let m: RegExpExecArray | null;
  while ((m = textRunRegex.exec(latin1)) !== null) {
    const cleaned = m[1]
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '\r')
      .replace(/\\t/g, '\t')
      .replace(/\\\(/g, '(')
      .replace(/\\\)/g, ')')
      .replace(/\\\\/g, '\\');
    if (cleaned.trim()) matches.push(cleaned);
  }
  if (matches.length > 0) {
    return matches.join(' ').slice(0, MAX_TEXT_ATTACHMENT_CHARS);
  }
  // Fallback: extract printable ASCII segments
  const printable = latin1
    .replace(/[^\x20-\x7E\n\r\t]/g, ' ')
    .replace(/\s{3,}/g, '\n')
    .trim();
  return printable.slice(0, Math.min(20_000, MAX_TEXT_ATTACHMENT_CHARS));
};

export const buildMessagePayloadWithAttachments = (
  text: string,
  images: AttachedImageItem[],
  files: AttachedFileItem[],
): string | ChatMessageContentPart[] => {
  const fileBlocks = files.map(f => {
    const truncated =
      f.content.length > MAX_TEXT_ATTACHMENT_CHARS
        ? `${f.content.slice(0, MAX_TEXT_ATTACHMENT_CHARS)}\n... [truncated]`
        : f.content;
    return `[Attached file: ${f.name}]\n\`\`\`${f.language}\n${truncated}\n\`\`\``;
  });

  const combinedText = [text.trim(), ...fileBlocks].filter(Boolean).join('\n\n');

  if (images.length === 0) {
    return combinedText;
  }

  const parts: ChatMessageContentPart[] = [];
  if (combinedText) {
    parts.push({ type: 'text', text: combinedText });
  }
  for (const img of images) {
    parts.push({
      type: 'image_url',
      image_url: { url: img.dataUrl, detail: 'auto' },
    });
  }
  return parts;
};

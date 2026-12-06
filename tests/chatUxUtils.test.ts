import { describe, expect, it } from 'vitest';
import type { ChatSession } from '../types';
import {
  buildSessionSearchPreview,
  exportSessionToHtml,
  exportSessionToJson,
  exportSessionToMarkdown,
  sanitizeExportFilename,
} from '../utils/chatExport';
import {
  isMermaidLanguage,
  isPreviewableArtifactLanguage,
  isRunnableSnippetLanguage,
  normalizeCodeLanguage,
} from '../utils/codeRunnerUtils';
import {
  buildMessagePayloadWithAttachments,
  extractBasicPdfText,
  inferFileLanguage,
  isImageFile,
  isSupportedDocumentFile,
} from '../utils/attachmentUtils';

const sampleSession: ChatSession = {
  id: 'session_123',
  name: 'Architecture <Review> & Notes',
  modelId: 'qwen3:32b',
  providerId: 'ollama',
  systemPromptId: null,
  projectId: null,
  pinned: true,
  tags: ['architecture', 'review'],
  createdAt: 1700000000000,
  updatedAt: 1700000060000,
  messages: [
    { id: 's1', role: 'system', content: 'You are helpful.' },
    { id: 'u1', role: 'user', content: 'Explain <script>alert(1)</script> escaping.' },
    { id: 'a1', role: 'assistant', content: '<think>Consider XSS risks</think>\nAlways escape HTML entities.' },
  ],
};

describe('chatExport utilities', () => {
  it('sanitizes filenames safely across platforms', () => {
    expect(sanitizeExportFilename('My: Bad / File*Name?', 'md')).toBe('My-_Bad_-_File-Name-.md');
    expect(sanitizeExportFilename('   ', 'json')).toBe('conversation.json');
  });

  it('builds a searchable preview excluding system messages and think blocks', () => {
    const preview = buildSessionSearchPreview(sampleSession.messages);
    expect(preview).toContain('Explain <script>alert(1)</script> escaping.');
    expect(preview).toContain('Always escape HTML entities.');
    expect(preview).not.toContain('Consider XSS risks');
    expect(preview).not.toContain('You are helpful.');
  });

  it('exports Markdown, JSON, and safely escaped HTML', () => {
    const md = exportSessionToMarkdown(sampleSession);
    expect(md).toContain('# Architecture <Review> & Notes');
    expect(md).toContain('`architecture`, `review`');
    expect(md).toContain('<summary>Thought Process</summary>');
    expect(md).toContain('Always escape HTML entities.');

    const parsedJson = JSON.parse(exportSessionToJson(sampleSession));
    expect(parsedJson.name).toBe(sampleSession.name);
    expect(parsedJson.pinned).toBe(true);
    expect(parsedJson.tags).toEqual(['architecture', 'review']);

    const html = exportSessionToHtml(sampleSession);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('#architecture');
  });
});

describe('codeRunnerUtils', () => {
  it('normalizes short language aliases and classifies runner/preview capabilities', () => {
    expect(normalizeCodeLanguage('py')).toBe('python');
    expect(normalizeCodeLanguage('python3')).toBe('python');
    expect(normalizeCodeLanguage('js')).toBe('javascript');
    expect(normalizeCodeLanguage('mjs')).toBe('javascript');
    expect(normalizeCodeLanguage('ts')).toBe('typescript');
    expect(normalizeCodeLanguage('sh')).toBe('shell');
    expect(normalizeCodeLanguage('bash')).toBe('shell');
    expect(normalizeCodeLanguage('htm')).toBe('html');

    expect(isRunnableSnippetLanguage('py')).toBe(true);
    expect(isRunnableSnippetLanguage('js')).toBe(true);
    expect(isRunnableSnippetLanguage('htm')).toBe(true);
    expect(isRunnableSnippetLanguage('rust')).toBe(false);

    expect(isPreviewableArtifactLanguage('html')).toBe(true);
    expect(isPreviewableArtifactLanguage('svg')).toBe(true);
    expect(isPreviewableArtifactLanguage('py')).toBe(false);

    expect(isMermaidLanguage('mermaid')).toBe(true);
    expect(isMermaidLanguage('MERMAID')).toBe(true);
  });
});

describe('attachmentUtils', () => {
  it('classifies images and document/code files accurately', () => {
    expect(isImageFile({ name: 'photo.png', type: 'image/png' })).toBe(true);
    expect(isImageFile({ name: 'chart.webp', type: '' })).toBe(true);
    expect(isImageFile({ name: 'script.py', type: 'text/x-python' })).toBe(false);

    expect(isSupportedDocumentFile({ name: 'notes.md', type: 'text/markdown' })).toBe(true);
    expect(isSupportedDocumentFile({ name: 'report.pdf', type: 'application/pdf' })).toBe(true);
    expect(isSupportedDocumentFile({ name: 'data.csv', type: '' })).toBe(true);
    expect(isSupportedDocumentFile({ name: 'photo.png', type: 'image/png' })).toBe(false);
    expect(inferFileLanguage('main.tsx')).toBe('tsx');
    expect(inferFileLanguage('script.py')).toBe('python');
  });

  it('extracts basic text streams from PDF buffers and builds multi-attachment payloads', () => {
    const fakePdf = '%PDF-1.4\nBT (Hello PDF World) Tj ET';
    const buffer = new TextEncoder().encode(fakePdf).buffer;
    expect(extractBasicPdfText(buffer)).toContain('Hello PDF World');

    const textWithFile = buildMessagePayloadWithAttachments(
      'Review this file',
      [],
      [{ id: 'f1', name: 'app.py', size: 20, content: 'print(42)', language: 'python' }],
    );
    expect(typeof textWithFile).toBe('string');
    expect(textWithFile as string).toContain('[Attached file: app.py]');
    expect(textWithFile as string).toContain('```python\nprint(42)\n```');

    const multiModal = buildMessagePayloadWithAttachments(
      'Compare these two screenshots',
      [
        { id: 'i1', name: 'a.png', dataUrl: 'data:image/png;base64,AAA' },
        { id: 'i2', name: 'b.png', dataUrl: 'data:image/png;base64,BBB' },
      ],
      [{ id: 'f1', name: 'notes.txt', size: 10, content: 'context', language: 'text' }],
    );
    expect(Array.isArray(multiModal)).toBe(true);
    expect(multiModal).toHaveLength(3);
  });
});

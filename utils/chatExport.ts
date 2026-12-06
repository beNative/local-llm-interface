import type { ChatMessage, ChatSession } from '../types';
import { parseThoughtAndContent } from './thoughtParser';

const extractText = (msg: ChatMessage): string => {
  if (typeof msg.content === 'string') return msg.content;
  if (Array.isArray(msg.content)) {
    return msg.content
      .map(p => (p.type === 'text' ? p.text : '[Image Attachment]'))
      .join('\n');
  }
  return '';
};

const escapeHtml = (str: string): string =>
  str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const sanitizeExportFilename = (name: string, ext: string): string => {
  const safe = name
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '-')
    .replace(/\s+/g, '_')
    .replace(/-+/g, '-')
    .slice(0, 80) || 'conversation';
  return `${safe}.${ext}`;
};

/**
 * Builds a compact searchable plain-text excerpt of a session's messages for fast
 * full-text search in the sidebar index without loading every JSON transcript from disk.
 */
export const buildSessionSearchPreview = (messages: ChatMessage[], maxChars = 2000): string => {
  if (!Array.isArray(messages) || messages.length === 0) return '';
  const chunks: string[] = [];
  let total = 0;

  for (const msg of messages) {
    if (msg.role === 'system' || msg.role === 'tool') continue;
    const raw = extractText(msg)
      .replace(/<think>[\s\S]*?<\/think>/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!raw) continue;
    const remaining = maxChars - total;
    if (remaining <= 0) break;
    const slice = raw.slice(0, remaining);
    chunks.push(slice);
    total += slice.length + 1;
  }

  return chunks.join(' ');
};

export const exportSessionToMarkdown = (session: ChatSession): string => {
  const lines: string[] = [
    `# ${session.name}`,
    '',
    `- **Model**: \`${session.modelId}\``,
    `- **Created**: ${new Date(session.createdAt).toISOString()}`,
    `- **Updated**: ${new Date(session.updatedAt).toISOString()}`,
  ];
  if (session.tags && session.tags.length > 0) {
    lines.push(`- **Tags**: ${session.tags.map(t => `\`${t}\``).join(', ')}`);
  }
  lines.push('', '---', '');

  for (const msg of session.messages) {
    if (msg.role === 'system') continue;
    if (msg.role === 'tool') {
      lines.push(`### Tool Result: \`${msg.name}\``, '', '```text', msg.content, '```', '');
      continue;
    }

    const heading = msg.role === 'user' ? '## User' : '## Assistant';
    lines.push(heading, '');
    const text = extractText(msg);

    if (msg.role === 'assistant') {
      const parsed = parseThoughtAndContent(text);
      if (parsed.thought) {
        lines.push('<details>', '<summary>Thought Process</summary>', '', parsed.thought, '', '</details>', '');
      }
      if (parsed.content) {
        lines.push(parsed.content, '');
      }
      if ('tool_calls' in msg && msg.tool_calls && msg.tool_calls.length > 0) {
        for (const tc of msg.tool_calls) {
          lines.push(`> Tool call: \`${tc.function.name}(${tc.function.arguments})\``, '');
        }
      }
    } else {
      lines.push(text, '');
    }
  }

  return lines.join('\n').trim() + '\n';
};

export const exportSessionToJson = (session: ChatSession): string => {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      id: session.id,
      name: session.name,
      modelId: session.modelId,
      providerId: session.providerId,
      pinned: Boolean(session.pinned),
      tags: session.tags || [],
      generationConfig: session.generationConfig,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      messages: session.messages,
    },
    null,
    2,
  );
};

export const exportSessionToHtml = (session: ChatSession): string => {
  const renderedMessages = session.messages
    .filter(m => m.role !== 'system' && m.role !== 'tool')
    .map(msg => {
      const isUser = msg.role === 'user';
      const rawText = extractText(msg);
      const parsed = !isUser ? parseThoughtAndContent(rawText) : { thought: null, content: rawText };
      const thoughtHtml = parsed.thought
        ? `<details class="thought"><summary>Thought Process</summary><pre>${escapeHtml(parsed.thought)}</pre></details>`
        : '';
      const bodyHtml = `<div class="body">${escapeHtml(parsed.content).replace(/\n/g, '<br/>')}</div>`;
      return `<article class="msg ${isUser ? 'user' : 'assistant'}"><header>${isUser ? 'User' : 'Assistant'}</header>${thoughtHtml}${bodyHtml}</article>`;
    })
    .join('\n');

  const tagsHtml =
    session.tags && session.tags.length > 0
      ? `<div class="tags">${session.tags.map(t => `<span class="tag">#${escapeHtml(t)}</span>`).join('')}</div>`
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(session.name)} — Local LLM Interface</title>
  <style>
    :root { color-scheme: dark light; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; max-width: 860px; margin: 2rem auto; padding: 0 1.25rem; background: #0f172a; color: #e2e8f0; line-height: 1.6; }
    header.doc-header { border-bottom: 1px solid #334155; padding-bottom: 1rem; margin-bottom: 1.5rem; }
    h1 { margin: 0 0 0.5rem 0; font-size: 1.5rem; }
    .meta { color: #94a3b8; font-size: 0.85rem; }
    .tags { margin-top: 0.5rem; display: flex; gap: 0.4rem; flex-wrap: wrap; }
    .tag { background: #1e293b; border: 1px solid #334155; padding: 0.15rem 0.5rem; border-radius: 999px; font-size: 0.75rem; color: #93c5fd; }
    .msg { padding: 1rem 1.25rem; border-radius: 12px; margin-bottom: 1rem; border: 1px solid #334155; }
    .msg.user { background: #1e3a5f; border-color: #2563eb55; }
    .msg.assistant { background: #1e293b; }
    .msg header { font-size: 0.75rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #94a3b8; margin-bottom: 0.5rem; }
    .thought { margin-bottom: 0.75rem; padding: 0.5rem 0.75rem; background: #0f172a; border-radius: 8px; border: 1px solid #334155; }
    .thought summary { cursor: pointer; font-size: 0.8rem; color: #a5b4fc; font-weight: 600; }
    .thought pre { white-space: pre-wrap; font-size: 0.8rem; color: #cbd5e1; margin: 0.5rem 0 0 0; }
    .body { white-space: pre-wrap; word-break: break-word; }
  </style>
</head>
<body>
  <header class="doc-header">
    <h1>${escapeHtml(session.name)}</h1>
    <div class="meta">Model: <code>${escapeHtml(session.modelId)}</code> · Exported ${escapeHtml(new Date().toLocaleString())}</div>
    ${tagsHtml}
  </header>
  <main>
    ${renderedMessages}
  </main>
</body>
</html>
`;
};

export const triggerFileDownload = (filename: string, content: string, mimeType: string) => {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

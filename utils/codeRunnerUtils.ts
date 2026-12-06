export type NormalizedRunnerLanguage =
  | 'python'
  | 'javascript'
  | 'typescript'
  | 'html'
  | 'svg'
  | 'shell'
  | 'mermaid'
  | string;

const LANGUAGE_ALIASES: Record<string, string> = {
  py: 'python',
  py3: 'python',
  python3: 'python',
  python: 'python',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  node: 'javascript',
  nodejs: 'javascript',
  javascript: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  typescript: 'typescript',
  htm: 'html',
  html: 'html',
  svg: 'svg',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  shell: 'shell',
  console: 'shell',
  mermaid: 'mermaid',
};

export const normalizeCodeLanguage = (rawLanguage?: string): NormalizedRunnerLanguage => {
  const cleaned = (rawLanguage || '').trim().toLowerCase();
  if (!cleaned) return 'text';
  return LANGUAGE_ALIASES[cleaned] || cleaned;
};

export const isRunnableSnippetLanguage = (rawLanguage?: string): boolean => {
  const normalized = normalizeCodeLanguage(rawLanguage);
  return normalized === 'python' || normalized === 'javascript' || normalized === 'html';
};

export const isPreviewableArtifactLanguage = (rawLanguage?: string): boolean => {
  const normalized = normalizeCodeLanguage(rawLanguage);
  return normalized === 'html' || normalized === 'svg';
};

export const isMermaidLanguage = (rawLanguage?: string): boolean => {
  return normalizeCodeLanguage(rawLanguage) === 'mermaid';
};

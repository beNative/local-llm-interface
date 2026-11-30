import { describe, expect, it } from 'vitest';
import { parseThoughtAndContent } from '../utils/thoughtParser';

describe('parseThoughtAndContent', () => {
  it('returns empty state for empty text', () => {
    expect(parseThoughtAndContent('')).toEqual({
      thought: null,
      content: '',
      isThinkingActive: false,
    });
  });

  it('returns plain text untouched when no thinking markers exist', () => {
    expect(parseThoughtAndContent('Hello world!')).toEqual({
      thought: null,
      content: 'Hello world!',
      isThinkingActive: false,
    });
  });

  it('extracts completed <think>...</think> blocks cleanly', () => {
    const raw = '<think>\nStep 1: analyze\nStep 2: verify\n</think>\nFinal answer here.';
    expect(parseThoughtAndContent(raw)).toEqual({
      thought: 'Step 1: analyze\nStep 2: verify',
      content: 'Final answer here.',
      isThinkingActive: false,
    });
  });

  it('handles models that omit the opening <think> tag (e.g. Qwen 3.6)', () => {
    const raw = 'First I should check the formula.\n</think>\nThe answer is 42.';
    expect(parseThoughtAndContent(raw)).toEqual({
      thought: 'First I should check the formula.',
      content: 'The answer is 42.',
      isThinkingActive: false,
    });
  });

  it('supports <thought> and <reasoning> tag variants case-insensitively', () => {
    const raw = '<REASONING>Evaluating options</REASONING>Done.';
    expect(parseThoughtAndContent(raw)).toEqual({
      thought: 'Evaluating options',
      content: 'Done.',
      isThinkingActive: false,
    });
  });

  it('marks unclosed <think> blocks as actively streaming', () => {
    const raw = '<think>\nStill thinking about edge cases...';
    expect(parseThoughtAndContent(raw)).toEqual({
      thought: 'Still thinking about edge cases...',
      content: '',
      isThinkingActive: true,
    });
  });

  it('shows placeholder text when <think> just opened without content yet', () => {
    expect(parseThoughtAndContent('<think>')).toEqual({
      thought: 'Analyzing prompt and reasoning...',
      content: '',
      isThinkingActive: true,
    });
  });

  it('detects implicit thinking headers during active streaming', () => {
    const raw = "Here's a thinking process:\n1. Inspect inputs";
    expect(parseThoughtAndContent(raw)).toEqual({
      thought: raw,
      content: '',
      isThinkingActive: true,
    });
  });
});

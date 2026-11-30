import React, { useState } from 'react';
import ModalContainer from '../Modal';

export interface PromptEditorModalProps {
  modalTitle: string;
  initialTitle?: string;
  initialContent?: string;
  onClose: () => void;
  onSave: (title: string, content: string) => void;
}

export const PromptEditorModal: React.FC<PromptEditorModalProps> = ({
  modalTitle,
  initialTitle = '',
  initialContent = '',
  onClose,
  onSave,
}) => {
  const [title, setTitle] = useState(initialTitle);
  const [content, setContent] = useState(initialContent);

  const handleSave = () => {
    if (!title.trim() || !content.trim()) {
      alert('Please fill in both title and content.');
      return;
    }
    onSave(title.trim(), content.trim());
  };

  return (
    <ModalContainer
      onClose={onClose}
      title={modalTitle}
      size="md"
      panelClassName="max-w-lg"
      bodyClassName="space-y-[var(--space-4)]"
      footer={
        <>
          <button
            onClick={onClose}
            className="rounded-[--border-radius] bg-[--bg-tertiary] px-[var(--space-4)] py-[var(--space-2)] text-[length:var(--font-size-sm)] font-medium text-[--text-secondary] hover:bg-[--bg-hover]"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            className="rounded-[--border-radius] bg-green-600 px-[var(--space-4)] py-[var(--space-2)] text-[length:var(--font-size-sm)] font-medium text-white hover:bg-green-700"
          >
            Save Prompt
          </button>
        </>
      }
    >
      <div className="space-y-[var(--space-4)]">
        <div className="space-y-[var(--space-2)]">
          <label className="block text-[length:var(--font-size-sm)] font-medium text-[--text-muted]">Title</label>
          <input
            type="text"
            value={title}
            onChange={e => setTitle(e.target.value)}
            className="w-full rounded-[--border-radius] border border-[--border-secondary] bg-[--bg-tertiary] px-[var(--space-3)] py-[var(--space-2)] text-[--text-primary]"
            placeholder="e.g., Python Refactor Assistant"
          />
        </div>
        <div className="space-y-[var(--space-2)]">
          <label className="block text-[length:var(--font-size-sm)] font-medium text-[--text-muted]">Content</label>
          <textarea
            value={content}
            onChange={e => setContent(e.target.value)}
            rows={6}
            className="w-full rounded-[--border-radius] border border-[--border-secondary] bg-[--bg-tertiary] px-[var(--space-3)] py-[var(--space-2)] text-[--text-primary] font-mono text-sm"
            placeholder="Enter the prompt content..."
          />
        </div>
      </div>
    </ModalContainer>
  );
};

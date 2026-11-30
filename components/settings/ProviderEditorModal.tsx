import React, { useState } from 'react';
import type { LLMProviderConfig, LLMProviderEngine, LLMProviderType } from '../../types';
import { resolveProviderEngine } from '../../utils/providerEngine';
import ModalContainer from '../Modal';

export interface ProviderEditorModalProps {
  provider: LLMProviderConfig | null;
  isDuplicate?: boolean;
  onClose: () => void;
  onSave: (provider: LLMProviderConfig) => void;
}

export const ProviderEditorModal: React.FC<ProviderEditorModalProps> = ({
  provider,
  isDuplicate,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState(isDuplicate ? `${provider?.name || ''} (Copy)` : provider?.name || '');
  const [baseUrl, setBaseUrl] = useState(provider?.baseUrl || '');
  const [engine, setEngine] = useState<LLMProviderEngine>(() =>
    provider ? resolveProviderEngine(provider) : 'custom'
  );
  const [requiresApiKey, setRequiresApiKey] = useState(!!provider?.apiKeyName);
  const [apiKeyName, setApiKeyName] = useState(
    provider?.apiKeyName ? (isDuplicate ? `${provider.apiKeyName}_COPY` : provider.apiKeyName) : ''
  );

  const handleSave = () => {
    if (!name.trim() || !baseUrl.trim() || (requiresApiKey && !apiKeyName.trim())) {
      alert('Please fill in all required fields.');
      return;
    }
    const resolvedType: LLMProviderType = engine === 'google-gemini' ? 'google-gemini' : 'openai-compatible';
    onSave({
      id: !isDuplicate && provider?.id ? provider.id : `custom_${Date.now()}`,
      name: name.trim(),
      baseUrl: baseUrl.trim(),
      type: resolvedType,
      engine,
      apiKeyName: requiresApiKey ? apiKeyName.trim() : undefined,
      isCustom: true,
    });
  };

  return (
    <ModalContainer
      onClose={onClose}
      title={`${isDuplicate ? 'Duplicate' : provider ? 'Edit' : 'Add'} Custom Provider`}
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
            Save Provider
          </button>
        </>
      }
    >
      <div className="space-y-[var(--space-4)]">
        <div className="space-y-[var(--space-2)]">
          <label className="block text-[length:var(--font-size-sm)] font-medium text-[--text-muted]">Provider Name</label>
          <input
            type="text"
            value={name}
            onChange={e => setName(e.target.value)}
            className="w-full rounded-[--border-radius] border border-[--border-secondary] bg-[--bg-tertiary] px-[var(--space-3)] py-[var(--space-2)] text-[--text-primary]"
            placeholder="e.g., My GLM Server"
          />
        </div>
        <div className="space-y-[var(--space-2)]">
          <label className="block text-[length:var(--font-size-sm)] font-medium text-[--text-muted]">Base URL (v1 compatible)</label>
          <input
            type="text"
            value={baseUrl}
            onChange={e => setBaseUrl(e.target.value)}
            className="w-full rounded-[--border-radius] border border-[--border-secondary] bg-[--bg-tertiary] px-[var(--space-3)] py-[var(--space-2)] text-[--text-primary]"
            placeholder="http://localhost:8000/v1"
          />
        </div>
        <div className="space-y-[var(--space-2)]">
          <label className="block text-[length:var(--font-size-sm)] font-medium text-[--text-muted]">Backend Engine / API Flavor</label>
          <select
            value={engine}
            onChange={e => setEngine(e.target.value as LLMProviderEngine)}
            className="w-full rounded-[--border-radius] border border-[--border-secondary] bg-[--bg-tertiary] px-[var(--space-3)] py-[var(--space-2)] text-[--text-primary]"
          >
            <option value="custom">Generic OpenAI-Compatible</option>
            <option value="ollama">Ollama (enables /api/show metadata &amp; num_ctx)</option>
            <option value="lmstudio">LM Studio (enables /api/v0/models rich metadata)</option>
            <option value="openai">OpenAI</option>
            <option value="google-gemini">Google Gemini</option>
          </select>
        </div>
        <label className="mt-[var(--space-1)] flex items-center gap-[var(--space-3)] text-[length:var(--font-size-sm)] font-medium text-[--text-muted]">
          <input
            type="checkbox"
            checked={requiresApiKey}
            onChange={e => setRequiresApiKey(e.target.checked)}
            className="h-4 w-4 rounded border-[--border-secondary] bg-[--bg-tertiary] text-[--accent-chat]"
          />
          Requires API Key
        </label>
        {requiresApiKey && (
          <div className="space-y-[var(--space-2)]">
            <label className="block text-[length:var(--font-size-sm)] font-medium text-[--text-muted]">API Key Field Name</label>
            <input
              type="text"
              value={apiKeyName}
              onChange={e => setApiKeyName(e.target.value)}
              className="w-full rounded-[--border-radius] border border-[--border-secondary] bg-[--bg-tertiary] px-[var(--space-3)] py-[var(--space-2)] text-[--text-primary]"
              placeholder="e.g., MY_GLM_API_KEY"
            />
            <p className="px-[var(--space-1)] text-xs text-[--text-muted]">
              This is the internal name used to store the key. The actual key is entered in the API Keys section.
            </p>
          </div>
        )}
      </div>
    </ModalContainer>
  );
};

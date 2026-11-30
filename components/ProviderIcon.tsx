import React from 'react';
import OllamaIcon from './icons/OllamaIcon';
import LMStudioIcon from './icons/LMStudioIcon';
import OpenAIIcon from './icons/OpenAIIcon';
import GoogleGeminiIcon from './icons/GoogleGeminiIcon';
import Icon from './Icon';
import type { LLMProviderConfig } from '../types';
import { resolveProviderEngine } from '../utils/providerEngine';

const ProviderIconsMap: Record<string, React.FC<{ className?: string }>> = {
  ollama: OllamaIcon,
  lmstudio: LMStudioIcon,
  openai: OpenAIIcon,
  'google-gemini': GoogleGeminiIcon,
};

const ProviderIcon: React.FC<{ provider: LLMProviderConfig | null; className?: string }> = ({ provider, className }) => {
  const engine = resolveProviderEngine(provider);
  const IconComponent = ProviderIconsMap[engine];
  if (!provider || !IconComponent) {
    return <Icon name="server" className={className} />;
  }
  return <IconComponent className={className} />;
};

export default ProviderIcon;

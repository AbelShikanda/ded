import type { AIProviderType } from '@ded/shared';
import type { AIProviderAdapter } from './types.js';
import { OpenAICompatibleAdapter } from './openai.js';
import { AnthropicAdapter } from './anthropic.js';
import { GoogleAdapter } from './google.js';
import { OpenCodeAdapter } from './opencode.js';

export * from './types.js';

export function getAdapter(provider: AIProviderType | string): AIProviderAdapter {
  switch (provider) {
    case 'openai': return new OpenAICompatibleAdapter('openai', true);
    case 'deepseek': return new OpenAICompatibleAdapter('deepseek', true);
    case 'custom': return new OpenAICompatibleAdapter('custom', false);
    case 'anthropic': return new AnthropicAdapter();
    case 'google': return new GoogleAdapter();
    case 'opencode': return new OpenCodeAdapter();
    default: throw new Error(`Unsupported AI provider: ${provider}`);
  }
}

export type AIProviderType = 'openai' | 'anthropic' | 'opencode' | 'google' | 'deepseek' | 'custom';

export interface AIProviderCatalogEntry {
  id: AIProviderType;
  label: string;
  description: string;
  defaultBaseUrl: string;
  defaultModel: string;
  suggestedModels: string[];
  requiresKey: boolean;
  docsHint: string;
}

export const AI_PROVIDER_CATALOG: AIProviderCatalogEntry[] = [
  {
    id: 'openai', label: 'OpenAI', description: 'GPT models via the OpenAI Responses/Chat Completions API.',
    defaultBaseUrl: 'https://api.openai.com/v1', defaultModel: 'gpt-4.1-mini',
    suggestedModels: ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o-mini', 'o4-mini'], requiresKey: true,
    docsHint: 'Create an API key at platform.openai.com. Requests are made server-side only.',
  },
  {
    id: 'anthropic', label: 'Anthropic', description: 'Claude models via the Anthropic Messages API.',
    defaultBaseUrl: 'https://api.anthropic.com', defaultModel: 'claude-sonnet-4-5',
    suggestedModels: ['claude-sonnet-4-5', 'claude-haiku-4-5', 'claude-opus-4-1'], requiresKey: true,
    docsHint: 'Create an API key at console.anthropic.com. Requests use the /v1/messages endpoint.',
  },
  {
    id: 'opencode', label: 'OpenCode', description: 'A running OpenCode server (opencode serve), using its native session API.',
    defaultBaseUrl: 'http://127.0.0.1:4096', defaultModel: '',
    suggestedModels: [], requiresKey: false,
    docsHint: 'Start a server with "opencode serve". The optional credential is sent as the Basic auth password (OPENCODE_SERVER_PASSWORD). Provider/model are the OpenCode providerID/modelID.',
  },
  {
    id: 'google', label: 'Google Gemini', description: 'Gemini models via the Google Generative Language API.',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta', defaultModel: 'gemini-2.0-flash',
    suggestedModels: ['gemini-2.0-flash', 'gemini-2.5-flash', 'gemini-2.5-pro'], requiresKey: true,
    docsHint: 'Create an API key in Google AI Studio. Requests use the generateContent endpoint.',
  },
  {
    id: 'deepseek', label: 'DeepSeek', description: 'DeepSeek models via their OpenAI-compatible API.',
    defaultBaseUrl: 'https://api.deepseek.com', defaultModel: 'deepseek-chat',
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner'], requiresKey: true,
    docsHint: 'Create an API key at platform.deepseek.com.',
  },
  {
    id: 'custom', label: 'Custom (OpenAI-compatible)', description: 'Any local or hosted OpenAI-compatible chat completions endpoint (Ollama, vLLM, LM Studio, etc.).',
    defaultBaseUrl: 'http://127.0.0.1:11434/v1', defaultModel: '',
    suggestedModels: [], requiresKey: false,
    docsHint: 'Provide a base URL that exposes /chat/completions. The API key is optional for local servers.',
  },
];

export const AI_CAPABILITIES: { id: string; label: string; description: string }[] = [
  { id: 'personalAssistant', label: 'Personal assistant', description: 'Conversational answers about your authorized records.' },
  { id: 'diaryAssist', label: 'Diary assistance', description: 'Reflection prompts and help while writing.' },
  { id: 'dailyBriefing', label: 'Daily briefings', description: 'AI-generated briefing on My Day.' },
  { id: 'historicalAnalysis', label: 'Historical analysis', description: 'Themes, patterns and progress over time.' },
  { id: 'knowledgeRetrieval', label: 'Knowledgebase retrieval', description: 'Use approved documents and knowledge items.' },
  { id: 'research', label: 'Research', description: 'Research workspace analysis over your approved sources.' },
  { id: 'recommendations', label: 'Recommendations', description: 'Reasoned suggestions with source references.' },
  { id: 'reportGeneration', label: 'Report generation', description: 'Narrative sections for reports and retrospectives.' },
];

export const AI_CAPABILITY_KEYS = [
  'diaryAssist', 'personalAssistant', 'historicalAnalysis', 'knowledgeRetrieval',
  'research', 'recommendations', 'reportGeneration', 'dailyBriefing',
] as const;

export interface AIProviderPublic {
  id: string;
  provider: AIProviderType;
  label: string;
  baseUrl: string | null;
  model: string;
  enabled: boolean;
  hasKey: boolean;
  maskedKey: string;
  settings: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

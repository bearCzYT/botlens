/**
 * LLM vendor presets. Everything except Anthropic and Azure speaks the OpenAI
 * `/chat/completions` protocol, so adding a vendor is usually one line here.
 */
export interface Vendor {
  id: string;
  label: string;
  protocol: 'anthropic' | 'openai' | 'azure';
  endpoint: string;
  model: string;
  needsKey: boolean;
  note?: string;
}

export const LLM_VENDORS: Vendor[] = [
  { id: 'anthropic', label: 'Anthropic (Claude)', protocol: 'anthropic', endpoint: 'https://api.anthropic.com', model: 'claude-sonnet-5-5', needsKey: true },
  { id: 'openai', label: 'OpenAI', protocol: 'openai', endpoint: 'https://api.openai.com/v1', model: 'gpt-5', needsKey: true },
  { id: 'gemini', label: 'Google Gemini', protocol: 'openai', endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-pro', needsKey: true },
  { id: 'deepseek', label: 'DeepSeek', protocol: 'openai', endpoint: 'https://api.deepseek.com/v1', model: 'deepseek-chat', needsKey: true },
  { id: 'azure', label: 'Microsoft Azure OpenAI / Copilot stack', protocol: 'azure', endpoint: 'https://<resource>.openai.azure.com/openai/deployments/<deployment>', model: '<deployment>', needsKey: true,
    note: 'Microsoft Copilot itself has no public API; Azure OpenAI is the Microsoft option. Endpoint must include the deployment.' },
  { id: 'xai', label: 'xAI (Grok)', protocol: 'openai', endpoint: 'https://api.x.ai/v1', model: 'grok-4', needsKey: true },
  { id: 'mistral', label: 'Mistral AI', protocol: 'openai', endpoint: 'https://api.mistral.ai/v1', model: 'mistral-large-latest', needsKey: true },
  { id: 'groq', label: 'Groq', protocol: 'openai', endpoint: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile', needsKey: true },
  { id: 'openrouter', label: 'OpenRouter (many models)', protocol: 'openai', endpoint: 'https://openrouter.ai/api/v1', model: 'anthropic/claude-sonnet-5-5', needsKey: true },
  { id: 'together', label: 'Together AI', protocol: 'openai', endpoint: 'https://api.together.xyz/v1', model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', needsKey: true },
  { id: 'perplexity', label: 'Perplexity', protocol: 'openai', endpoint: 'https://api.perplexity.ai', model: 'sonar-pro', needsKey: true },
  { id: 'cohere', label: 'Cohere', protocol: 'openai', endpoint: 'https://api.cohere.ai/compatibility/v1', model: 'command-a-03-2025', needsKey: true },
  { id: 'ollama', label: 'Ollama (local)', protocol: 'openai', endpoint: 'http://localhost:11434/v1', model: 'llama3.1', needsKey: false },
  { id: 'lmstudio', label: 'LM Studio (local)', protocol: 'openai', endpoint: 'http://localhost:1234/v1', model: 'local-model', needsKey: false },
  { id: 'vllm', label: 'vLLM / other OpenAI-compatible', protocol: 'openai', endpoint: 'http://localhost:8000/v1', model: 'model-name', needsKey: false },
];

export function vendorById(id: string): Vendor | undefined {
  return LLM_VENDORS.find(v => v.id === id);
}

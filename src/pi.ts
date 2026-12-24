import { createModels, type AssistantMessage, type Models } from '@earendil-works/pi-ai';
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai';

const models = createModels();
models.setProvider(openaiProvider());
type Complete = (...args: Parameters<Models['completeSimple']>) =>
  Promise<Pick<AssistantMessage, 'stopReason' | 'content'>>;

export function createPiModel(complete: Complete, getKey: () => string | undefined) {
  return async (prompt: string, maxTokens: number, signal: AbortSignal): Promise<string> => {
    signal.throwIfAborted();
    const apiKey = getKey()?.trim();
    if (!apiKey) throw new Error('请设置 OPENAI_API_KEY');
    const model = models.getModel('openai', 'gpt-4.1-mini');
    if (!model) throw new Error('找不到 OpenAI gpt-4.1-mini');
    let reply;
    try {
      reply = await complete(model, {
        messages: [{ role: 'user', content: prompt, timestamp: Date.now() }],
      }, { apiKey, maxTokens, signal, maxRetries: 0 });
    } catch {
      signal.throwIfAborted();
      // Provider errors may contain credentials or meeting text.
      throw new Error('OpenAI 请求失败');
    }
    signal.throwIfAborted();
    if (reply.stopReason === 'aborted') throw new DOMException('请求已取消', 'AbortError');
    if (reply.stopReason === 'length') throw new Error('OpenAI 输出超出长度限制');
    if (reply.stopReason !== 'stop') throw new Error('OpenAI 请求失败');
    const text = reply.content.filter(part => part.type === 'text').map(part => part.text).join('').trim();
    if (!text) throw new Error('OpenAI 未返回文本');
    return text;
  };
}

const run = createPiModel(models.completeSimple.bind(models), () => process.env.OPENAI_API_KEY);
export function piModel(prompt: string, maxTokens: number, signal: AbortSignal): Promise<string> {
  return run(prompt, maxTokens, signal);
}

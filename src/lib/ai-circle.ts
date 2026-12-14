import type { AiEntityTag, TopicCategory } from '../contracts/glassnews'

export const AI_TAG_LABELS: Record<AiEntityTag, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Google·DeepMind',
  xai: 'xAI',
  deepseek: 'DeepSeek',
  kimi: 'Kimi·月之暗面',
  'cn-labs': '国产大模型',
  compute: '算力与芯片',
  science: '科研与数学',
  voices: '人物与观点',
}

export const AI_SUBFILTER_ITEMS: Array<{ id: 'all' | AiEntityTag; label: string }> = [
  { id: 'all', label: '全部 AI' },
  { id: 'openai', label: AI_TAG_LABELS.openai },
  { id: 'anthropic', label: AI_TAG_LABELS.anthropic },
  { id: 'google', label: AI_TAG_LABELS.google },
  { id: 'xai', label: AI_TAG_LABELS.xai },
  { id: 'deepseek', label: AI_TAG_LABELS.deepseek },
  { id: 'kimi', label: AI_TAG_LABELS.kimi },
  { id: 'cn-labs', label: AI_TAG_LABELS['cn-labs'] },
  { id: 'compute', label: AI_TAG_LABELS.compute },
  { id: 'science', label: AI_TAG_LABELS.science },
  { id: 'voices', label: AI_TAG_LABELS.voices },
]

const TAG_RULES: Array<{ tag: Exclude<AiEntityTag, 'science' | 'voices'>; pattern: RegExp }> = [
  {
    tag: 'openai',
    pattern:
      /\b(?:openai|chatgpt|gpt(?:-[0-9a-z.]+)?|o1|o3|o4|sora|whisper|dall-?e|sam altman)\b|(?:奥特曼|奥尔特曼)/i,
  },
  {
    tag: 'anthropic',
    pattern: /\b(?:anthropic|claude(?:\s*[0-9.]+)?|dario amodei)\b/i,
  },
  {
    tag: 'google',
    pattern:
      /\b(?:deepmind|google\s+ai|gemini(?:\s*[0-9.]+)?|gemma(?:\s*[0-9.]+)?|alphafold|alphaproof|alphazero|synthid|veo|demis hassabis)\b|(?:谷歌\s*ai|深度思维)/i,
  },
  {
    tag: 'xai',
    pattern: /\b(?:xai|x\.ai|grok(?:\s*[0-9.]+)?|colossus)\b/i,
  },
  {
    tag: 'deepseek',
    pattern: /\bdeepseek(?:-[a-z0-9.]+)?\b|(?:深度求索|梁文锋)/i,
  },
  {
    tag: 'kimi',
    pattern: /\b(?:kimi|moonshot(?:\s*ai)?)\b|(?:月之暗面|杨植麟)/i,
  },
  {
    tag: 'cn-labs',
    pattern:
      /\b(?:qwen|glm|chatglm|zhipu|doubao|hunyuan|ernie|minimax|baichuan|stepfun|internlm|yi)\b|(?:通义千问|千问|智谱|豆包|混元|文心一言|文心大模型|百川智能|阶跃星辰|零一万物|国产大模型|昆仑万维|天工大模型|可灵|即梦)/i,
  },
  {
    tag: 'compute',
    pattern:
      /\b(?:nvidia|blackwell|rubin|hbm|b200|gb200|h100|h200|cuda|tpu|npu|ai\s+chip|ai\s+chips|ai\s+server|inference\s+cluster)\b|(?:英伟达|算力芯片|ai\s*芯片|ai\s*服务器|昇腾|算力集群|推理芯片|大模型算力)/i,
  },
]

const GENERAL_AI_SIGNAL_PATTERN =
  /\b(?:ai|aigc|agi|llm|llms|vlm|mllm|multimodal|generative\s+ai|foundation\s+model|frontier\s+model|reasoning\s+model|open-?weight|ai\s+agent|agentic|transformer|diffusion|hugging\s*face|huggingface|midjourney|perplexity|cursor|devin|mistral|cohere|vllm|ollama|llama)\b|(?:人工智能|大模型|生成式\s*ai|智能体|具身智能|多模态|推理模型|算力|开源模型|机器学习|深度学习|神经网络|语料|提示词|微调|强化学习|机器人大模型)/i

const SCIENCE_SIGNAL_PATTERN =
  /\b(?:math|mathematician|mathematics|conjecture|theorem|proof|scientific|science|protein|biology|chemistry|physics|nobel|arxiv|benchmark|riemann)\b|(?:数学家|数学猜想|数学证明|定理|黎曼|几何|物理|化学|生物|蛋白质|科研|论文|基准测试|诺贝尔|前沿科学)/i

const VOICES_SIGNAL_PATTERN =
  /\b(?:warn|warning|warns|predict|prediction|remarks|interview|regulation|safety|alignment|copyright|ethics|jobs|replace|replaced|hinton|lecun|fei-?fei\s+li|ilya|sutskever|altman|jensen\s+huang|bill\s+gates|musk)\b|(?:警告|预言|表态|观点|言论|发文|采访|访谈|演讲|呼吁|监管|安全风险|伦理|版权|取代|失业|辛顿|杨立昆|李飞飞|黄仁勋|奥特曼|奥尔特曼|马斯克|比尔·盖茨|莫言|刘震云)/i

/**
 * 零 AI 宽口径 AI 圈识别器：
 * - 命中任意核心 AI 实验室/模型/算力实体，或命中通用 AI 信号即返回 `isAiRelated = true`；
 * - 若来源本身属于 `ai` 频道，直接视为 AI 圈内容；
 * - 仅在文本具备 AI 语境（实体/通用 AI 词或 `ai` 来源）时才附加 `science` / `voices` 子标签，避免纯娱乐或纯宏观新闻误入。
 */
export function detectAiCircleMetadata(
  text: string,
  defaultCategory?: Exclude<TopicCategory, 'all'>,
): { isAiRelated: boolean; aiTags: AiEntityTag[] } {
  const tags: AiEntityTag[] = []
  for (const rule of TAG_RULES) {
    if (rule.pattern.test(text)) {
      tags.push(rule.tag)
    }
  }

  const hasGeneralAiSignal = GENERAL_AI_SIGNAL_PATTERN.test(text)
  const isAiRelated = defaultCategory === 'ai' || tags.length > 0 || hasGeneralAiSignal

  if (!isAiRelated) {
    return { isAiRelated: false, aiTags: [] }
  }

  if (SCIENCE_SIGNAL_PATTERN.test(text)) {
    tags.push('science')
  }
  if (VOICES_SIGNAL_PATTERN.test(text)) {
    tags.push('voices')
  }

  return {
    isAiRelated: true,
    aiTags: Array.from(new Set(tags)),
  }
}

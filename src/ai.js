'use strict';

const { CATEGORIES, EFFORTS, sanitizeCategory, sanitizeEffort, sanitizeStringArray } = require('./db');

const PROVIDER_PRESETS = [
  {
    id: 'zhipu',
    label: '智谱 BigModel（GLM-4V-Flash 免费）',
    provider: 'openai-compatible',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4v-flash',
    note: '注册即有免费视觉模型额度，国内直连速度快',
  },
  {
    id: 'dashscope',
    label: '阿里云百炼（通义千问 Qwen-VL）',
    provider: 'openai-compatible',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-vl-plus',
    note: '中文家常菜识别准确率高，新用户有免费额度',
  },
  {
    id: 'siliconflow',
    label: '硅基流动 SiliconFlow',
    provider: 'openai-compatible',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-VL-72B-Instruct',
    note: '聚合开源视觉大模型，标准 OpenAI 兼容格式',
  },
  {
    id: 'gemini',
    label: 'Google Gemini 原生接口',
    provider: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    model: 'gemini-2.5-flash',
    note: '原生多模态识别能力强，支持免费层级',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter（多模型聚合）',
    provider: 'openai-compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'google/gemini-2.0-flash-001',
    note: '一个 Key 切换多家模型',
  },
  {
    id: 'openai',
    label: 'OpenAI 官方接口',
    provider: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    note: '标准 OpenAI Vision 接口',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude 原生接口',
    provider: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    model: 'claude-3-5-sonnet-latest',
    note: '原生 Claude 视觉接口',
  },
  {
    id: 'ollama',
    label: '本地 Ollama / OneAPI / 自定义兼容接口',
    provider: 'openai-compatible',
    baseUrl: 'http://host.docker.internal:11434/v1',
    model: 'qwen2.5vl',
    note: '可接飞牛/局域网本地模型，完全离线免 Key',
  },
];

function maskApiKey(key) {
  if (!key || typeof key !== 'string') return '';
  const k = key.trim();
  if (k.length <= 8) return '****';
  return `${k.slice(0, 4)}****${k.slice(-4)}`;
}

function getEffectiveAiConfig(store) {
  // UI settings override env defaults if saved; env vars work out-of-the-box for Docker deployments.
  const provider =
    store.getSetting('ai_provider') ||
    process.env.AI_PROVIDER ||
    'openai-compatible';
  const baseUrl = (
    store.getSetting('ai_base_url') ||
    process.env.AI_BASE_URL ||
    'https://open.bigmodel.cn/api/paas/v4'
  ).replace(/\/+$/, '');
  const apiKey =
    store.getSetting('ai_api_key') ||
    process.env.AI_API_KEY ||
    '';
  const model =
    store.getSetting('ai_model') ||
    process.env.AI_MODEL ||
    'glm-4v-flash';

  return {
    provider: ['openai-compatible', 'gemini', 'anthropic'].includes(provider)
      ? provider
      : 'openai-compatible',
    baseUrl,
    apiKey,
    model,
    hasApiKey: Boolean(apiKey && apiKey.trim()),
    maskedApiKey: maskApiKey(apiKey),
    source: store.getSetting('ai_api_key')
      ? 'database'
      : process.env.AI_API_KEY
        ? 'env'
        : 'none',
  };
}

function parseDataUrl(dataUrl) {
  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(
    String(dataUrl || '').trim()
  );
  if (!match) {
    throw new Error('图片格式无效，请上传 JPG / PNG / WebP 图片');
  }
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const base64 = match[2];
  return { mimeType, base64 };
}

function extractJsonPayload(text) {
  if (!text || typeof text !== 'string') {
    throw new Error('AI 未返回有效文本内容');
  }
  const trimmed = text.trim();
  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  try {
    return JSON.parse(candidate);
  } catch {
    const firstObj = candidate.indexOf('{');
    const firstArr = candidate.indexOf('[');
    let start = -1;
    let end = -1;
    if (firstObj !== -1 && (firstArr === -1 || firstObj < firstArr)) {
      start = firstObj;
      end = candidate.lastIndexOf('}');
    } else if (firstArr !== -1) {
      start = firstArr;
      end = candidate.lastIndexOf(']');
    }
    if (start !== -1 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error('AI 返回内容无法解析为 JSON，请重试或更换更强的视觉模型');
  }
}

async function callUniversalAi(config, { systemPrompt, userText, imageDataUrl, maxTokens = 2048 }) {
  if (!config.baseUrl) {
    throw new Error('尚未配置 AI 接口地址（Base URL）');
  }
  const isLocalHost = /^https?:\/\/(localhost|127\.0\.0\.1|host\.docker\.internal|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(
    config.baseUrl
  );
  if (!config.apiKey && !isLocalHost) {
    throw new Error('尚未配置 AI API Key，请先在「设置」中填写或通过环境变量配置');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90000);

  try {
    if (config.provider === 'gemini') {
      const endpoint = `${config.baseUrl}/models/${encodeURIComponent(config.model)}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
      const parts = [{ text: userText }];
      if (imageDataUrl) {
        const { mimeType, base64 } = parseDataUrl(imageDataUrl);
        parts.push({ inline_data: { mime_type: mimeType, data: base64 } });
      }
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: systemPrompt ? { parts: [{ text: systemPrompt }] } : undefined,
          contents: [{ role: 'user', parts }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: maxTokens,
          },
        }),
        signal: controller.signal,
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data?.error?.message || `HTTP ${res.status}`;
        throw new Error(`Gemini 接口调用失败：${msg}`);
      }
      const text = (data?.candidates?.[0]?.content?.parts || [])
        .map((p) => p.text || '')
        .join('\n')
        .trim();
      return text;
    }

    if (config.provider === 'anthropic') {
      const endpoint = `${config.baseUrl}/messages`;
      const content = [];
      if (imageDataUrl) {
        const { mimeType, base64 } = parseDataUrl(imageDataUrl);
        content.push({
          type: 'image',
          source: { type: 'base64', media_type: mimeType, data: base64 },
        });
      }
      content.push({ type: 'text', text: userText });

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': config.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: config.model,
          max_tokens: maxTokens,
          temperature: 0.2,
          system: systemPrompt || undefined,
          messages: [{ role: 'user', content }],
        }),
        signal: controller.signal,
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data?.error?.message || `HTTP ${res.status}`;
        throw new Error(`Anthropic 接口调用失败：${msg}`);
      }
      return (data?.content || [])
        .filter((b) => b.type === 'text')
        .map((b) => b.text)
        .join('\n')
        .trim();
    }

    // Default: OpenAI-compatible Chat Completions (supports OpenAI, Zhipu, DashScope, SiliconFlow, OpenRouter, Ollama, OneAPI)
    const endpoint = config.baseUrl.endsWith('/chat/completions')
      ? config.baseUrl
      : `${config.baseUrl}/chat/completions`;

    const userContent = imageDataUrl
      ? [
          { type: 'text', text: userText },
          { type: 'image_url', image_url: { url: imageDataUrl } },
        ]
      : userText;

    const headers = { 'Content-Type': 'application/json' };
    if (config.apiKey) {
      headers.Authorization = `Bearer ${config.apiKey}`;
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: config.model,
        temperature: 0.2,
        max_tokens: maxTokens,
        messages: [
          ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
          { role: 'user', content: userContent },
        ],
      }),
      signal: controller.signal,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || data?.message || `HTTP ${res.status}`;
      throw new Error(`AI 接口调用失败：${msg}`);
    }
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content === 'string') return content.trim();
    if (Array.isArray(content)) {
      return content.map((c) => c.text || '').join('\n').trim();
    }
    throw new Error('AI 接口返回格式异常');
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('AI 识别超时（90秒），请检查网络或更换更快的模型');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

async function recognizeMealPhoto(store, imageDataUrl, existingDishes) {
  const config = getEffectiveAiConfig(store);
  const existingSummary = existingDishes
    .slice(0, 200)
    .map((d) => (d.aliases.length ? `${d.name}(别名:${d.aliases.join('/')})` : d.name))
    .join('、');

  const systemPrompt = `你是一位精通中国家常菜的家庭厨师助手。用户会发给你一张家里餐桌的照片（通常包含 1 到 6 道家常菜）。
请识别照片中的每一道菜（忽略白米饭碗、筷子、茶杯、空碗等非菜品，除非是炒饭/面条/饺子等特色主食），并严格只输出 JSON，不要输出任何额外解释文字。`;

  const userText = `请识别这张餐桌照片中的所有菜品，为每道菜分析中文菜名、分类、所需主料和常用调料。

【家里已有菜谱名单（用于去重对齐）】：
${existingSummary || '（暂无已有菜谱）'}

规则：
1. 如果照片里某道菜和“已有菜谱名单”中的某道菜本质上是同一道菜（例如“西红柿炒鸡蛋”与“番茄炒蛋”），请把 "matchedExistingName" 填为已有菜谱中的原名，并尽量保持菜名一致。
2. "category" 必须从以下 6 个中选一个：${CATEGORIES.join(' / ')}。
   - 大荤：排骨、红烧肉、鱼、鸡鸭牛羊肉等硬菜
   - 小荤：番茄炒蛋、青椒肉丝、木耳炒肉、虾仁炒蛋等半荤/蛋肉搭配
   - 素菜：清炒时蔬、土豆丝、豆腐、菌菇等纯素菜
   - 汤羹：各类汤、粥羹
   - 主食：炒饭、面条、饺子、包子、饼等
   - 凉菜：拍黄瓜、凉拌木耳、口水鸡等凉拌菜
3. "effort" 必须从以下 3 个中选一个：${EFFORTS.join(' / ')}。
4. "mainIngredients" 列出买菜需要准备的核心主料和配菜（2~6项，不含油盐酱醋）。
5. "seasonings" 列出常用调料（如葱姜蒜、生抽、盐等）。

请严格按如下 JSON 结构返回：
{
  "dishes": [
    {
      "name": "标准家常菜名",
      "matchedExistingName": "",
      "aliases": ["常见别名1"],
      "category": "小荤",
      "mainIngredients": ["主料1", "主料2"],
      "seasonings": ["调料1", "调料2"],
      "effort": "快手",
      "tags": ["下饭", "不辣"],
      "notes": "一句话家常做法或特点"
    }
  ]
}`;

  const rawText = await callUniversalAi(config, {
    systemPrompt,
    userText,
    imageDataUrl,
    maxTokens: 2500,
  });

  const parsed = extractJsonPayload(rawText);
  const rawList = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.dishes) ? parsed.dishes : [];

  return rawList
    .filter((item) => item && typeof item.name === 'string' && item.name.trim())
    .map((item) => {
      const name = item.name.trim();
      const aliases = sanitizeStringArray(item.aliases);
      const matched = store.findMatchingDish(name, aliases, item.matchedExistingName);

      return {
        name,
        aliases,
        category: sanitizeCategory(item.category),
        mainIngredients: sanitizeStringArray(item.mainIngredients),
        seasonings: sanitizeStringArray(item.seasonings),
        effort: sanitizeEffort(item.effort),
        tags: sanitizeStringArray(item.tags),
        notes: String(item.notes || '').trim(),
        duplicateMatch: matched
          ? {
              dishId: matched.dish.id,
              dishName: matched.dish.name,
              category: matched.dish.category,
              reason: matched.reason,
              timesCooked: matched.dish.timesCooked,
              lastCookedAt: matched.dish.lastCookedAt,
            }
          : null,
      };
    });
}

async function analyzeDishIngredients(store, dishName) {
  const config = getEffectiveAiConfig(store);
  const systemPrompt = '你是精通中国家常菜的助手，请严格只输出 JSON，不要输出任何额外说明。';
  const userText = `请分析家常菜「${dishName}」的分类、主料、调料、耗时和简短家常要点。
"category" 必须从 ${CATEGORIES.join(' / ')} 中选择；
"effort" 必须从 ${EFFORTS.join(' / ')} 中选择。
严格返回 JSON：
{
  "category": "小荤",
  "aliases": [],
  "mainIngredients": ["主料1", "主料2"],
  "seasonings": ["调料1", "调料2"],
  "effort": "快手",
  "tags": ["下饭"],
  "notes": "一句话家常做法要点"
}`;

  const rawText = await callUniversalAi(config, {
    systemPrompt,
    userText,
    maxTokens: 900,
  });

  const item = extractJsonPayload(rawText);
  return {
    category: sanitizeCategory(item.category),
    aliases: sanitizeStringArray(item.aliases),
    mainIngredients: sanitizeStringArray(item.mainIngredients),
    seasonings: sanitizeStringArray(item.seasonings),
    effort: sanitizeEffort(item.effort),
    tags: sanitizeStringArray(item.tags),
    notes: String(item.notes || '').trim(),
  };
}

async function testAiConnection(config) {
  const started = Date.now();
  const reply = await callUniversalAi(config, {
    systemPrompt: '只回复 OK 两个字母。',
    userText: '请回复 OK',
    maxTokens: 20,
  });
  return {
    ok: true,
    latencyMs: Date.now() - started,
    reply: reply.slice(0, 60),
  };
}

module.exports = {
  PROVIDER_PRESETS,
  getEffectiveAiConfig,
  parseDataUrl,
  recognizeMealPhoto,
  analyzeDishIngredients,
  testAiConnection,
};

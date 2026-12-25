'use strict';

const { CATEGORIES, EFFORTS, sanitizeCategory, sanitizeEffort, sanitizeStringArray } = require('./db');

const PROVIDER_PRESETS = [
  {
    id: 'modelscope-internvl',
    label: '魔搭 ModelScope（书生 InternVL3.5-241B 免费推荐）',
    provider: 'openai-compatible',
    baseUrl: 'https://api-inference.modelscope.cn/v1',
    model: 'OpenGVLab/InternVL3_5-241B-A28B',
    note: '241B 旗舰视觉模型，识菜与盘子定位框极准，自动复用魔搭 Token',
  },
  {
    id: 'modelscope-ernie',
    label: '魔搭 ModelScope（文心 ERNIE-4.5-VL 免费极速）',
    provider: 'openai-compatible',
    baseUrl: 'https://api-inference.modelscope.cn/v1',
    model: 'PaddlePaddle/ERNIE-4.5-VL-28B-A3B-PT',
    note: '中文家常菜识别快、响应稳，自动复用魔搭 Token',
  },
  {
    id: 'zhipu',
    label: '智谱 BigModel（GLM-4V-Flash 免费）',
    provider: 'openai-compatible',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4v-flash',
    note: '注册即有免费视觉额度（也可改填 glm-4.6v-flash），国内直连快',
  },
  {
    id: 'zhipu-46v',
    label: '智谱 BigModel（GLM-4.6V-Flash 免费新版）',
    provider: 'openai-compatible',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4.6v-flash',
    note: '智谱新一代免费视觉模型，定位与中文识菜更强',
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

const IMAGE_EDIT_PRESETS = [
  {
    id: 'modelscope-qwen',
    label: '魔搭 ModelScope（Qwen-Image-Edit 免费推荐）',
    provider: 'modelscope',
    baseUrl: 'https://api-inference.modelscope.cn/v1',
    model: 'Qwen/Qwen-Image-Edit',
    note: '绑定实名阿里云即享每日免费额度，国内直连，保真净桌精修效果好',
  },
  {
    id: 'modelscope-muse',
    label: '魔搭 ModelScope（MusePublic 备用）',
    provider: 'modelscope',
    baseUrl: 'https://api-inference.modelscope.cn/v1',
    model: 'MusePublic/Qwen-Image-Edit',
    note: '同属魔搭免费队列，主模型拥挤时可一键切换',
  },
  {
    id: 'dashscope-qwen-plus',
    label: '阿里云百炼（qwen-image-edit-plus）',
    provider: 'dashscope',
    baseUrl: 'https://dashscope.aliyuncs.com/api/v1',
    model: 'qwen-image-edit-plus',
    note: '阿里云官方商用稳定通道（约 ¥0.20/张，新用户有免费额度）',
  },
  {
    id: 'dashscope-wanx',
    label: '阿里云百炼（wanx2.1-imageedit）',
    provider: 'dashscope',
    baseUrl: 'https://dashscope.aliyuncs.com/api/v1',
    model: 'wanx2.1-imageedit',
    note: '万相 2.1 图像编辑（约 ¥0.14/张，新用户常送 500 张额度）',
  },
  {
    id: 'openai-compatible',
    label: '自定义 OpenAI 兼容修图接口',
    provider: 'openai-compatible',
    baseUrl: 'https://api-inference.modelscope.cn/v1',
    model: 'Qwen/Qwen-Image-Edit',
    note: '支持 OneAPI / 中转站等兼容 /images/generations 接口',
  },
];

const IMAGE_EDIT_BG_STYLES = {
  'warm-table': {
    label: '暖米色简约餐桌（与家味配色统一）',
    promptDesc: '浅暖米色哑光餐桌桌面',
  },
  'wood-table': {
    label: '浅原木餐桌',
    promptDesc: '干净柔和的日式浅原木木纹餐桌桌面',
  },
  'marble-table': {
    label: '浅白大理石餐桌',
    promptDesc: '简洁干净的浅白色细纹大理石餐桌桌面',
  },
};

function cleanApiKey(key) {
  if (!key || typeof key !== 'string') return '';
  return key
    .trim()
    .replace(/^bearer\s+/i, '')
    .replace(/[\r\n\t\s]+/g, '');
}

function maskApiKey(key) {
  const k = cleanApiKey(key);
  if (!k) return '';
  if (k.length <= 8) return '****';
  return `${k.slice(0, 4)}****${k.slice(-4)}`;
}

function isModelScopeUrl(url) {
  return /modelscope\.cn/i.test(String(url || ''));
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
  const savedAiKey = cleanApiKey(store.getSetting('ai_api_key') || process.env.AI_API_KEY || '');
  const savedImageEditKey = cleanApiKey(
    store.getSetting('image_edit_api_key') || process.env.IMAGE_EDIT_API_KEY || ''
  );
  const savedImageEditBase = (
    store.getSetting('image_edit_base_url') ||
    process.env.IMAGE_EDIT_BASE_URL ||
    'https://api-inference.modelscope.cn/v1'
  ).replace(/\/+$/, '');
  let apiKey = savedAiKey;
  let source = store.getSetting('ai_api_key')
    ? 'database'
    : process.env.AI_API_KEY
      ? 'env'
      : 'none';

  // Auto-share ModelScope token from Image Edit settings when Vision AI uses ModelScope
  if (isModelScopeUrl(baseUrl) && isModelScopeUrl(savedImageEditBase) && savedImageEditKey) {
    const aiLooksZhipu = /^[0-9a-f]{16,}\.[A-Za-z0-9]+$/i.test(apiKey);
    if (!apiKey || aiLooksZhipu) {
      apiKey = savedImageEditKey;
      source = 'shared-modelscope';
    }
  }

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
    hasApiKey: Boolean(apiKey),
    maskedApiKey: maskApiKey(apiKey),
    source,
  };
}

function getEffectiveImageEditConfig(store) {
  const provider =
    store.getSetting('image_edit_provider') ||
    process.env.IMAGE_EDIT_PROVIDER ||
    'modelscope';
  const baseUrl = (
    store.getSetting('image_edit_base_url') ||
    process.env.IMAGE_EDIT_BASE_URL ||
    'https://api-inference.modelscope.cn/v1'
  ).replace(/\/+$/, '');
  const savedEditKey = cleanApiKey(
    store.getSetting('image_edit_api_key') || process.env.IMAGE_EDIT_API_KEY || ''
  );
  const savedAiKey = cleanApiKey(store.getSetting('ai_api_key') || process.env.AI_API_KEY || '');
  const savedAiBase = (store.getSetting('ai_base_url') || process.env.AI_BASE_URL || '').replace(/\/+$/, '');
  let apiKey = savedEditKey;
  let source = store.getSetting('image_edit_api_key')
    ? 'database'
    : process.env.IMAGE_EDIT_API_KEY
      ? 'env'
      : 'none';

  if (isModelScopeUrl(baseUrl) && !apiKey && isModelScopeUrl(savedAiBase) && savedAiKey) {
    apiKey = savedAiKey;
    source = 'shared-modelscope';
  }

  const model =
    store.getSetting('image_edit_model') ||
    process.env.IMAGE_EDIT_MODEL ||
    'Qwen/Qwen-Image-Edit';
  const autoSetting = store.getSetting('image_edit_auto');
  const autoRefine =
    autoSetting !== null
      ? autoSetting !== '0'
      : process.env.IMAGE_EDIT_AUTO !== '0';
  const bgStyleRaw =
    store.getSetting('image_edit_bg_style') ||
    process.env.IMAGE_EDIT_BG_STYLE ||
    'warm-table';
  const bgStyle = IMAGE_EDIT_BG_STYLES[bgStyleRaw] ? bgStyleRaw : 'warm-table';

  return {
    provider: ['modelscope', 'dashscope', 'openai-compatible'].includes(provider)
      ? provider
      : 'modelscope',
    baseUrl,
    apiKey,
    model,
    autoRefine,
    bgStyle,
    hasApiKey: Boolean(apiKey && apiKey.trim()),
    maskedApiKey: maskApiKey(apiKey),
    source,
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

function sanitizeBbox(raw) {
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  let nums = raw.map((v) => Number(v));
  if (nums.some((n) => !Number.isFinite(n))) return null;
  // Handle normalized 0..1 coordinates automatically
  if (nums.every((n) => n >= 0 && n <= 1.01) && Math.max(...nums) <= 1.01) {
    nums = nums.map((n) => Math.round(n * 1000));
  } else {
    nums = nums.map((n) => Math.round(n));
  }
  let [x1, y1, x2, y2] = nums;
  if (x1 > x2) [x1, x2] = [x2, x1];
  if (y1 > y2) [y1, y2] = [y2, y1];
  x1 = Math.max(0, Math.min(1000, x1));
  y1 = Math.max(0, Math.min(1000, y1));
  x2 = Math.max(0, Math.min(1000, x2));
  y2 = Math.max(0, Math.min(1000, y2));
  if (x2 - x1 < 50 || y2 - y1 < 50) return null;
  return [x1, y1, x2, y2];
}

function clampMaxTokensForModel(model, requested) {
  const m = String(model || '').trim().toLowerCase();
  // Zhipu glm-4v-flash enforces max_tokens in [1, 1024]
  if (m === 'glm-4v-flash' || m.startsWith('glm-4v-flash-')) {
    return Math.min(requested, 1024);
  }
  return requested;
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

  const effectiveMaxTokens = clampMaxTokensForModel(config.model, maxTokens);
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
            maxOutputTokens: effectiveMaxTokens,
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
          max_tokens: effectiveMaxTokens,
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

    const doRequest = async (tokLimit) => {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: config.model,
          temperature: 0.2,
          max_tokens: tokLimit,
          messages: [
            ...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []),
            { role: 'user', content: userContent },
          ],
        }),
        signal: controller.signal,
      });
      const rawBody = await res.text().catch(() => '');
      let data = {};
      try {
        data = rawBody ? JSON.parse(rawBody) : {};
      } catch {
        data = {};
      }
      return { res, data, rawBody };
    };

    let { res, data, rawBody } = await doRequest(effectiveMaxTokens);
    // Automatic retry if any other OpenAI-compatible provider rejects max_tokens > 1024
    if (!res.ok && effectiveMaxTokens > 1024) {
      const errMsg = extractApiErrorMessage(data, res.status, rawBody);
      if (/max_tokens/i.test(errMsg) && /1024/.test(errMsg)) {
        ({ res, data, rawBody } = await doRequest(1024));
      }
    }

    if (!res.ok) {
      const msg = extractApiErrorMessage(data, res.status, rawBody);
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
    .slice(0, 150)
    .map((d) => (d.aliases.length ? `${d.name}(别名:${d.aliases.join('/')})` : d.name))
    .join('、');

  const systemPrompt = `你是一位精通中国家常菜的家庭厨师助手。用户会发给你一张家里餐桌的照片（通常包含 1 到 6 道家常菜）。
请识别照片中的每一道菜（忽略白米饭碗、筷子、茶杯、空碗等非菜品，除非是炒饭/面条/饺子等特色主食），并定位每道菜所在盘子/碗在图中的位置，严格只输出紧凑 JSON，不要输出任何额外解释文字。`;

  const userText = `请识别这张餐桌照片中的所有菜品，为每道菜分析中文菜名、分类、所需主料、调料，以及这道菜（含整个盘子/碗）在图片中的坐标框 bbox。

【家里已有菜谱名单（用于去重对齐）】：
${existingSummary || '（暂无已有菜谱）'}

规则：
1. 若某道菜与已有菜谱本质相同（如“西红柿炒鸡蛋”与“番茄炒蛋”），将 "matchedExistingName" 填为已有菜谱原名。
2. "category" 必须为：${CATEGORIES.join(' / ')}。
3. "effort" 必须为：${EFFORTS.join(' / ')}。
4. "mainIngredients" 写核心主料（2~5项，不含油盐酱醋）；"seasonings" 写常用调料（2~4项）。
5. "bbox" 必填，格式为 [x1, y1, x2, y2]，使用 0~1000 归一化整数坐标（左上角 [0,0]，右下角 [1000,1000]），框住这道菜所在的完整盘子或碗，尽量不要把旁边别的盘子框进来。

严格返回如下 JSON：
{
  "dishes": [
    {
      "name": "番茄炒蛋",
      "matchedExistingName": "",
      "aliases": ["西红柿炒鸡蛋"],
      "category": "小荤",
      "mainIngredients": ["番茄", "鸡蛋"],
      "seasonings": ["葱花", "盐", "白糖"],
      "effort": "快手",
      "tags": ["下饭"],
      "notes": "家常酸甜口",
      "bbox": [120, 260, 520, 650]
    }
  ]
}`;

  const rawText = await callUniversalAi(config, {
    systemPrompt,
    userText,
    imageDataUrl,
    maxTokens: 2048,
  });

  const parsed = extractJsonPayload(rawText);
  const rawList = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.dishes) ? parsed.dishes : [];

  return rawList
    .filter((item) => item && typeof item.name === 'string' && item.name.trim())
    .map((item) => {
      const name = item.name.trim();
      const aliases = sanitizeStringArray(item.aliases);
      const matched = store.findMatchingDish(name, aliases, item.matchedExistingName);
      const bbox = sanitizeBbox(item.bbox || item.box || item.box_2d);

      return {
        name,
        aliases,
        category: sanitizeCategory(item.category),
        mainIngredients: sanitizeStringArray(item.mainIngredients),
        seasonings: sanitizeStringArray(item.seasonings),
        effort: sanitizeEffort(item.effort),
        tags: sanitizeStringArray(item.tags),
        notes: String(item.notes || '').trim(),
        bbox,
        duplicateMatch: matched
          ? {
              dishId: matched.dish.id,
              dishName: matched.dish.name,
              category: matched.dish.category,
              reason: matched.reason,
              timesCooked: matched.dish.timesCooked,
              lastCookedAt: matched.dish.lastCookedAt,
              coverImage: matched.dish.coverImage || '',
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

// ===== Image Editing (ModelScope Qwen-Image-Edit / DashScope / OpenAI-compatible) =====
function buildDishCoverEditPrompt(dishName, bgStyle) {
  const bgInfo = IMAGE_EDIT_BG_STYLES[bgStyle] || IMAGE_EDIT_BG_STYLES['warm-table'];
  const dishLabel = dishName ? `「${dishName}」` : '家常菜';
  return [
    `请对这张真实家庭餐桌单菜照片做保真净桌精修：`,
    `1. 严格保持画面正中央这道${dishLabel}原本的食材形态、色泽、刀工、油润质感、摆盘以及所盛放的碗盘样式完全不变，绝对不要替换成其他菜或改变食材样子；`,
    `2. 仅彻底清除画面边缘露出的其他菜盘、米饭碗、筷子、勺子和杂乱背景；若当前主菜盘沿因拍摄角度被边缘切掉或遮挡，请沿原盘子的材质和花纹自然完整补全盘沿；`,
    `3. 将背景替换为干净柔和的${bgInfo.promptDesc}，保持顶部俯拍视角，主菜盘居中且占比约 75%，柔和自然室内光与真实盘底微弱阴影，画面清爽有食欲，不要添加任何文字、标签或水印。`,
  ].join('');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function downloadImageResult(urlOrB64) {
  if (!urlOrB64 || typeof urlOrB64 !== 'string') {
    throw new Error('修图接口未返回有效图片数据');
  }
  const trimmed = urlOrB64.trim();
  if (trimmed.startsWith('data:image/')) {
    const { mimeType, base64 } = parseDataUrl(trimmed);
    return { buffer: Buffer.from(base64, 'base64'), mimeType };
  }
  if (/^https?:\/\//i.test(trimmed)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
      const res = await fetch(trimmed, { signal: controller.signal });
      if (!res.ok) {
        throw new Error(`下载精修图片失败 (HTTP ${res.status})`);
      }
      const arrayBuf = await res.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      if (!buffer.length) throw new Error('下载到的精修图片为空');
      const ct = String(res.headers.get('content-type') || 'image/jpeg').toLowerCase();
      let mimeType = 'image/jpeg';
      if (ct.includes('png')) mimeType = 'image/png';
      else if (ct.includes('webp')) mimeType = 'image/webp';
      return { buffer, mimeType };
    } finally {
      clearTimeout(timer);
    }
  }
  // Raw base64 fallback
  return { buffer: Buffer.from(trimmed, 'base64'), mimeType: 'image/png' };
}

function extractImageFromPayload(data) {
  if (!data || typeof data !== 'object') return null;
  if (Array.isArray(data.output_images) && data.output_images[0]) return data.output_images[0];
  if (Array.isArray(data.images) && data.images[0]) {
    const first = data.images[0];
    return typeof first === 'string' ? first : first.url || first.b64_json || null;
  }
  if (Array.isArray(data.data) && data.data[0]) {
    const first = data.data[0];
    return typeof first === 'string' ? first : first.url || first.b64_json || null;
  }
  // DashScope multimodal-generation response shape
  const choices = data?.output?.choices;
  if (Array.isArray(choices) && choices[0]?.message?.content) {
    const content = choices[0].message.content;
    if (Array.isArray(content)) {
      const imgBlock = content.find((c) => c && (c.image || c.image_url));
      if (imgBlock) return imgBlock.image || imgBlock.image_url;
    }
  }
  // DashScope async task results shape
  const results = data?.output?.results;
  if (Array.isArray(results) && results[0]?.url) {
    return results[0].url;
  }
  return null;
}

function extractApiErrorMessage(data, status, rawText = '') {
  const fromJson =
    data?.errors?.message ||
    (typeof data?.errors === 'string' ? data.errors : '') ||
    data?.error?.message ||
    (typeof data?.error === 'string' ? data.error : '') ||
    data?.message ||
    data?.Message ||
    data?.detail ||
    data?.msg ||
    data?.output?.message;
  if (fromJson) return String(fromJson).trim();
  const snippet = String(rawText || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (snippet) return `HTTP ${status} (${snippet.slice(0, 180)})`;
  return `HTTP ${status}`;
}

async function refineDishCoverWithModelScope(config, { imageDataUrl, prompt }) {
  const endpoint = config.baseUrl.endsWith('/images/generations')
    ? config.baseUrl
    : `${config.baseUrl}/images/generations`;
  const tasksBase = config.baseUrl.endsWith('/images/generations')
    ? config.baseUrl.replace(/\/images\/generations$/, '/tasks')
    : `${config.baseUrl}/tasks`;

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${config.apiKey}`,
    'X-ModelScope-Async-Mode': 'true',
  };

  const submitOnce = async (imageUrlField) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: config.model,
          prompt,
          image_url: imageUrlField,
        }),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      return { res, data };
    } finally {
      clearTimeout(timer);
    }
  };

  // Qwen/Qwen-Image-Edit on ModelScope accepts image_url as array [dataUrl] (or string in older variants)
  let { res, data } = await submitOnce([imageDataUrl]);
  if (!res.ok && (res.status === 400 || res.status === 422)) {
    const errText = extractApiErrorMessage(data, res.status);
    if (/image_url|string|list|array|type|schema/i.test(String(errText))) {
      ({ res, data } = await submitOnce(imageDataUrl));
    }
  }

  if (!res.ok) {
    throw new Error(`魔搭修图接口调用失败：${extractApiErrorMessage(data, res.status)}`);
  }

  // Some endpoints may return immediately without async task_id
  const directImg = extractImageFromPayload(data);
  if (directImg) {
    return await downloadImageResult(directImg);
  }

  const taskId = data?.task_id;
  if (!taskId) {
    throw new Error('魔搭修图接口未返回任务 ID 或图片结果');
  }

  // Poll async task up to 120 seconds
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    await sleep(3000);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    let pollRes;
    let pollData;
    try {
      pollRes = await fetch(`${tasksBase}/${encodeURIComponent(taskId)}`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          'X-ModelScope-Task-Type': 'image_generation',
        },
        signal: controller.signal,
      });
      pollData = await pollRes.json().catch(() => ({}));
    } finally {
      clearTimeout(timer);
    }

    if (!pollRes.ok) {
      throw new Error(`查询魔搭修图任务失败：${extractApiErrorMessage(pollData, pollRes.status)}`);
    }

    const status = String(pollData?.task_status || '').toUpperCase();
    if (status === 'SUCCEED' || status === 'SUCCEEDED') {
      const imgRef = extractImageFromPayload(pollData);
      if (!imgRef) {
        throw new Error('魔搭修图任务已完成，但未返回图片地址');
      }
      return await downloadImageResult(imgRef);
    }
    if (status === 'FAILED' || status === 'CANCELED') {
      throw new Error(`魔搭修图任务失败：${extractApiErrorMessage(pollData, pollRes.status)}`);
    }
  }

  throw new Error('魔搭修图排队超时（超过 120 秒），免费队列可能较忙，请稍后重试');
}

async function refineDishCoverWithDashScope(config, { imageDataUrl, prompt }) {
  const isWanx = /^wanx/i.test(config.model);
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${config.apiKey}`,
  };

  if (!isWanx) {
    // qwen-image-edit / qwen-image-edit-plus synchronous multimodal-generation endpoint
    const endpoint = `${config.baseUrl}/services/aigc/multimodal-generation/generation`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90000);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: config.model,
          input: {
            messages: [
              {
                role: 'user',
                content: [{ image: imageDataUrl }, { text: prompt }],
              },
            ],
          },
          parameters: {
            n: 1,
            watermark: false,
          },
        }),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(`阿里云百炼修图失败：${extractApiErrorMessage(data, res.status)}`);
      }
      const imgRef = extractImageFromPayload(data);
      if (!imgRef) throw new Error('阿里云百炼未返回精修图片');
      return await downloadImageResult(imgRef);
    } finally {
      clearTimeout(timer);
    }
  }

  // wanx2.1-imageedit async image-synthesis endpoint
  const endpoint = `${config.baseUrl}/services/aigc/image2image/image-synthesis`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { ...headers, 'X-DashScope-Async': 'enable' },
    body: JSON.stringify({
      model: config.model,
      input: {
        function: 'description_edit',
        prompt,
        base_image_url: imageDataUrl,
      },
      parameters: { n: 1 },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`阿里云万相修图失败：${extractApiErrorMessage(data, res.status)}`);
  }
  const taskId = data?.output?.task_id;
  if (!taskId) {
    const directImg = extractImageFromPayload(data);
    if (directImg) return await downloadImageResult(directImg);
    throw new Error('阿里云万相未返回任务 ID');
  }

  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    await sleep(3000);
    const pollRes = await fetch(`${config.baseUrl}/tasks/${encodeURIComponent(taskId)}`, {
      headers: { Authorization: `Bearer ${config.apiKey}` },
    });
    const pollData = await pollRes.json().catch(() => ({}));
    if (!pollRes.ok) {
      throw new Error(`查询阿里云修图任务失败：${extractApiErrorMessage(pollData, pollRes.status)}`);
    }
    const status = String(pollData?.output?.task_status || '').toUpperCase();
    if (status === 'SUCCEEDED') {
      const imgRef = extractImageFromPayload(pollData);
      if (!imgRef) throw new Error('阿里云修图完成但未返回图片');
      return await downloadImageResult(imgRef);
    }
    if (status === 'FAILED' || status === 'CANCELED') {
      throw new Error(`阿里云修图任务失败：${extractApiErrorMessage(pollData, pollRes.status)}`);
    }
  }
  throw new Error('阿里云修图任务超时（120秒）');
}

async function refineDishCoverWithOpenAiCompat(config, { imageDataUrl, prompt }) {
  const endpoint = config.baseUrl.endsWith('/images/generations')
    ? config.baseUrl
    : `${config.baseUrl}/images/generations`;
  const headers = { 'Content-Type': 'application/json' };
  if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: config.model,
        prompt,
        image_url: [imageDataUrl],
        n: 1,
      }),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(`修图接口调用失败：${extractApiErrorMessage(data, res.status)}`);
    }
    const imgRef = extractImageFromPayload(data);
    if (!imgRef) throw new Error('修图接口未返回有效图片');
    return await downloadImageResult(imgRef);
  } finally {
    clearTimeout(timer);
  }
}

async function refineDishCover(store, { imageDataUrl, dishName, bgStyle }) {
  const config = getEffectiveImageEditConfig(store);
  if (!config.baseUrl) {
    throw new Error('尚未配置单菜封面修图接口地址');
  }
  if (!config.apiKey) {
    throw new Error('尚未配置魔搭 / 修图 API Token，请先前往「设置与安全」填写');
  }
  // Validate dataUrl format
  parseDataUrl(imageDataUrl);
  const effectiveBg = bgStyle && IMAGE_EDIT_BG_STYLES[bgStyle] ? bgStyle : config.bgStyle;
  const prompt = buildDishCoverEditPrompt(dishName, effectiveBg);

  if (config.provider === 'dashscope') {
    return await refineDishCoverWithDashScope(config, { imageDataUrl, prompt });
  }
  if (config.provider === 'openai-compatible') {
    return await refineDishCoverWithOpenAiCompat(config, { imageDataUrl, prompt });
  }
  return await refineDishCoverWithModelScope(config, { imageDataUrl, prompt });
}

async function testImageEditConnection(config) {
  const started = Date.now();
  if (!config.baseUrl) throw new Error('请填写接口地址（Base URL）');
  if (!config.apiKey) throw new Error('请先填写魔搭 Token 或 API Key');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    if (config.provider === 'modelscope') {
      // 1. Check /models reachability & whether requested model exists
      let modelFound = false;
      try {
        const mRes = await fetch(`${config.baseUrl}/models`, {
          headers: { Authorization: `Bearer ${config.apiKey}` },
          signal: controller.signal,
        });
        if (mRes.ok) {
          const mData = await mRes.json().catch(() => ({}));
          if (Array.isArray(mData?.data)) {
            modelFound = mData.data.some((m) => m.id === config.model);
          }
        }
      } catch {
        // Ignore model list probe failure, rely on auth check below
      }

      // 2. Verify token auth on /images/generations without consuming generation quota
      const endpoint = config.baseUrl.endsWith('/images/generations')
        ? config.baseUrl
        : `${config.baseUrl}/images/generations`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
          'X-ModelScope-Async-Mode': 'true',
        },
        body: JSON.stringify({ model: config.model }),
        signal: controller.signal,
      });
      const rawBody = await res.text().catch(() => '');
      let data = {};
      try {
        data = rawBody ? JSON.parse(rawBody) : {};
      } catch {
        data = {};
      }
      if (res.status === 401 || res.status === 403) {
        throw new Error(`Token 鉴权失败：${extractApiErrorMessage(data, res.status, rawBody)}`);
      }
      return {
        ok: true,
        latencyMs: Date.now() - started,
        detail: modelFound
          ? `魔搭 Token 验证通过，已确认在线模型「${config.model}」可用`
          : `魔搭 Token 鉴权通过（模型：${config.model}）`,
      };
    }

    // For DashScope or OpenAI-compatible, verify endpoint reachability and auth
    const probeUrl =
      config.provider === 'dashscope'
        ? `${config.baseUrl}/tasks/invalid-auth-probe`
        : `${config.baseUrl}/models`;
    const res = await fetch(probeUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${config.apiKey}` },
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403) {
      throw new Error(`API Key 鉴权失败：${extractApiErrorMessage(data, res.status)}`);
    }
    return {
      ok: true,
      latencyMs: Date.now() - started,
      detail: `接口连通且鉴权通过（${config.model}）`,
    };
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('连接超时（20秒），请检查网络');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  PROVIDER_PRESETS,
  IMAGE_EDIT_PRESETS,
  IMAGE_EDIT_BG_STYLES,
  getEffectiveAiConfig,
  getEffectiveImageEditConfig,
  parseDataUrl,
  sanitizeBbox,
  recognizeMealPhoto,
  analyzeDishIngredients,
  testAiConnection,
  refineDishCover,
  testImageEditConnection,
};

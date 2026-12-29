'use strict';

const { execFileSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { URL } = require('node:url');

const { createDatabase, CATEGORIES, EFFORTS } = require('./src/db');
const { createAuth } = require('./src/auth');
const {
  PROVIDER_PRESETS,
  IMAGE_EDIT_PRESETS,
  IMAGE_EDIT_BG_STYLES,
  getEffectiveAiConfig,
  getEffectiveImageEditConfig,
  parseDataUrl,
  recognizeMealPhoto,
  analyzeDishIngredients,
  testAiConnection,
  refineDishCover,
  testImageEditConnection,
} = require('./src/ai');

// Load .env file if present (without overriding real environment variables)
function loadDotEnv() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key && process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadDotEnv();

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const PUBLIC_DIR = path.join(__dirname, 'public');

const store = createDatabase(DATA_DIR);
const auth = createAuth(store, DATA_DIR);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.ico': 'image/x-icon',
};

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
}

function sendJson(res, status, data, extraHeaders = {}) {
  setSecurityHeaders(res);
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        const err = new Error('请求内容过大');
        err.status = 413;
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        const err = new Error('JSON 格式无效');
        err.status = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function serveStaticFile(res, filePath, cacheControl = 'no-cache') {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  setSecurityHeaders(res);
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': cacheControl,
  });
  fs.createReadStream(filePath).pipe(res);
}

function isHeicBuffer(buf, mimeType = '', originalName = '') {
  if (/heic|heif/i.test(mimeType) || /\.(heic|heif)$/i.test(originalName || '')) return true;
  if (Buffer.isBuffer(buf) && buf.length >= 12 && buf.slice(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.slice(8, 24).toString('ascii').toLowerCase();
    if (/heic|heix|hevc|hevx|mif1|msf1|heif/.test(brand)) return true;
  }
  return false;
}

function extractExifDateFromBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 32) return '';
  try {
    // Scan first 512KB for ASCII EXIF timestamp "YYYY:MM:DD HH:MM:SS"
    const head = buf.slice(0, Math.min(buf.length, 524288)).toString('latin1');
    const rx = /(20\d{2}):(0[1-9]|1[0-2]):(0[1-9]|[12]\d|3[01]) [0-2]\d:[0-5]\d:[0-5]\d/g;
    const matches = [];
    let m;
    while ((m = rx.exec(head)) !== null) {
      matches.push(`${m[1]}-${m[2]}-${m[3]}`);
      if (matches.length >= 6) break;
    }
    if (matches.length) return matches[0];
  } catch (_) {}
  return '';
}

function convertHeicBufferToJpeg(buf) {
  const tmpId = `heic-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const tmpIn = path.join(os.tmpdir(), `${tmpId}.heic`);
  const tmpOut = path.join(os.tmpdir(), `${tmpId}.jpg`);
  try {
    fs.writeFileSync(tmpIn, buf);
    try {
      // Alpine Linux Docker (libheif-tools)
      execFileSync('heif-convert', ['-q', '90', tmpIn, tmpOut], { timeout: 25000, stdio: 'ignore' });
    } catch (_) {
      // macOS native fallback
      execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '90', tmpIn, '--out', tmpOut], {
        timeout: 25000,
        stdio: 'ignore',
      });
    }
    // heif-convert may write tmpOut or tmpId-1.jpg for burst/depth HEIC
    const outPath = fs.existsSync(tmpOut)
      ? tmpOut
      : path.join(os.tmpdir(), `${tmpId}-1.jpg`);
    if (fs.existsSync(outPath)) {
      const jpgBuf = fs.readFileSync(outPath);
      try { fs.unlinkSync(outPath); } catch (_) {}
      if (jpgBuf.length > 0) return jpgBuf;
    }
  } catch (_) {
    // Fallback gracefully to storing raw HEIC if no converter binary exists
  } finally {
    try { if (fs.existsSync(tmpIn)) fs.unlinkSync(tmpIn); } catch (_) {}
    try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch (_) {}
  }
  return null;
}

function saveInboxDataUrl(dataUrl, originalName = '') {
  const match = /^data:([^;,]*);base64,([A-Za-z0-9+/=\s]+)$/i.exec(String(dataUrl || '').trim());
  if (!match) {
    throw new Error('图片数据格式无效，请重新选择照片');
  }
  const mimeType = (match[1] || '').toLowerCase().trim();
  const buf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (!buf.length) throw new Error('图片内容为空');
  if (buf.length > 22 * 1024 * 1024) {
    throw new Error('单张照片不能超过 22MB');
  }
  const exifDate = extractExifDateFromBuffer(buf);

  if (isHeicBuffer(buf, mimeType, originalName)) {
    const converted = convertHeicBufferToJpeg(buf);
    if (converted) {
      const filename = saveImageBuffer(converted, 'image/jpeg', 'inbox');
      return { filename, exifDate, convertedFromHeic: true };
    }
    const filename = `inbox-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.heic`;
    fs.writeFileSync(path.join(UPLOADS_DIR, filename), buf);
    return { filename, exifDate, convertedFromHeic: false };
  }

  const safeMime = mimeType === 'image/png' ? 'image/png' : mimeType === 'image/webp' ? 'image/webp' : 'image/jpeg';
  const filename = saveImageBuffer(buf, safeMime, 'inbox');
  return { filename, exifDate, convertedFromHeic: false };
}

function saveImageBuffer(buf, mimeType, prefix = '') {
  if (!Buffer.isBuffer(buf) || !buf.length) {
    throw new Error('图片内容为空');
  }
  if (buf.length > 20 * 1024 * 1024) {
    throw new Error('单张图片压缩后不能超过 20MB');
  }
  const ext = mimeType === 'image/png' ? '.png' : mimeType === 'image/webp' ? '.webp' : '.jpg';
  const tag = prefix ? `${prefix}-` : '';
  const filename = `${tag}${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
  const fullPath = path.join(UPLOADS_DIR, filename);
  fs.writeFileSync(fullPath, buf);
  return filename;
}

function saveUploadedDataUrl(dataUrl, prefix = '') {
  const { mimeType, base64 } = parseDataUrl(dataUrl);
  const buf = Buffer.from(base64, 'base64');
  return saveImageBuffer(buf, mimeType, prefix);
}

function readUploadAsDataUrl(filename) {
  const safeName = path.basename(String(filename || ''));
  if (!safeName || safeName.includes('..')) {
    throw new Error('图片文件名无效');
  }
  const target = path.join(UPLOADS_DIR, safeName);
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
    throw new Error('原始图片文件不存在');
  }
  const ext = path.extname(safeName).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  const buf = fs.readFileSync(target);
  return `data:${mime};base64,${buf.toString('base64')}`;
}

function pickRandomDish(pool) {
  if (!pool.length) return null;
  const idx = crypto.randomInt(0, pool.length);
  return pool[idx];
}

function matchesGroup(dish, group) {
  if (!group || group === '任意') return true;
  if (group === '荤菜') return dish.category === '大荤' || dish.category === '小荤';
  return dish.category === group;
}

function isWithinRecentDays(dateStr, days, referenceDate = null) {
  if (!dateStr || !days || days <= 0) return false;
  const parsed = Date.parse(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(parsed)) return false;
  const refParsed = referenceDate && /^\d{4}-\d{2}-\d{2}$/.test(String(referenceDate).trim())
    ? Date.parse(`${String(referenceDate).trim()}T00:00:00Z`)
    : Date.now();
  const refMs = Number.isNaN(refParsed) ? Date.now() : refParsed;
  const diffDays = (refMs - parsed) / (24 * 60 * 60 * 1000);
  // Avoid dishes eaten or pre-planned within `days` around the target meal date!
  return Math.abs(diffDays) < days;
}

function matchesEffortFilter(dish, effort, group) {
  if (!effort || effort === '全部') return true;
  if (effort === '硬菜') {
    // Only require centerpiece/hearty dishes on meat or 'any' slots; veggies/soups stay natural
    if (group === '素菜' || group === '汤羹' || group === '凉菜' || group === '主食') {
      return true;
    }
    return dish.effort === '耗时' || (Array.isArray(dish.tags) && dish.tags.includes('硬菜'));
  }
  return dish.effort === effort;
}

const publicCookHits = new Map();
function checkPublicCookRateLimit(req) {
  const ip =
    String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
    req.socket?.remoteAddress ||
    'unknown';
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  const recent = (publicCookHits.get(ip) || []).filter((ts) => now - ts < windowMs);
  if (recent.length >= 12) {
    return { allowed: false, message: '打卡太频繁啦，稍后再试' };
  }
  recent.push(now);
  publicCookHits.set(ip, recent);
  return { allowed: true };
}

const HERO_FAMILIES = [
  ['五花肉', /五花肉|扣肉|烧肉|红烧肉|猪颈肉|松板肉|白切.*肉/],
  ['排骨', /排骨|子骨|肋排/],
  ['鸡蛋', /鸡蛋|炒蛋|煎蛋|蒸蛋|蛋饼/],
  ['酸菜', /酸菜|雪菜|咸菜/],
  ['腊肠', /腊肠|腊肉|火腿肠/],
  ['莲藕', /莲藕|藕片/],
  ['萝卜干', /萝卜干|菜脯/],
  ['豆制品', /豆腐|腐竹|豆干|千张/],
  ['菌菇', /香菇|杏鲍菇|木耳|金针菇/],
  ['鱼', /鱼(?!露)|草鱼|带鱼|鲈鱼/],
  ['鸡', /鸡(?!蛋|精)|三黄鸡/],
  ['鸭', /鸭(?!蛋)/],
  ['虾', /虾/],
  ['土豆', /土豆|马铃薯/],
  ['茄子', /茄子/],
  ['包菜', /包菜|圆白菜|卷心菜/],
  ['豆芽', /豆芽/],
  ['海藻', /紫菜|裙带菜|海带/],
  ['肉丸', /肉丸|丸子/],
];

function getDishHeroFamilies(dish) {
  const text = `${dish.name || ''} ${(dish.mainIngredients || []).join(' ')}`;
  const fams = [];
  for (const [key, rx] of HERO_FAMILIES) {
    if (rx.test(text)) fams.push(key);
  }
  return fams;
}

function runRandomMeal(body) {
  const allDishes = store.listDishes();
  const slots = Array.isArray(body.slots) && body.slots.length
    ? body.slots
    : [
        { group: '荤菜', count: 2 },
        { group: '素菜', count: 1 },
      ];
  const avoidDays = Math.max(0, Number(body.avoidDays) || 0);
  const targetDate = typeof body.targetDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.targetDate.trim())
    ? body.targetDate.trim()
    : null;
  const effort = body.effort && body.effort !== '全部' ? body.effort : null;
  const ingredient = typeof body.ingredient === 'string' ? body.ingredient.trim().toLowerCase() : '';
  const usedIds = new Set(Array.isArray(body.excludeIds) ? body.excludeIds.map(Number) : []);

  // Seed anti-clash families from already-locked/hand-picked dishes on the table
  const usedFamilies = new Set();
  for (const d of allDishes) {
    if (usedIds.has(d.id)) {
      for (const f of getDishHeroFamilies(d)) usedFamilies.add(f);
    }
  }

  const selected = [];
  const notices = new Set();

  function filterCandidates(group, { useAvoid, useEffort, useIngredient, useAntiClash }) {
    return allDishes.filter((d) => {
      if (usedIds.has(d.id)) return false;
      if (!matchesGroup(d, group)) return false;
      if (useAvoid && isWithinRecentDays(d.lastCookedAt, avoidDays, targetDate)) return false;
      if (useEffort && effort && !matchesEffortFilter(d, effort, group)) return false;
      if (useIngredient && ingredient) {
        const hay = [...d.mainIngredients, ...d.seasonings, d.name, ...d.aliases].join(' ').toLowerCase();
        if (!hay.includes(ingredient)) return false;
      }
      if (useAntiClash && usedFamilies.size > 0) {
        const fams = getDishHeroFamilies(d);
        if (fams.some((f) => usedFamilies.has(f))) return false;
      }
      return true;
    });
  }

  for (const slot of slots) {
    const group = slot.group || '任意';
    const count = Math.min(8, Math.max(0, Number(slot.count) || 0));
    for (let i = 0; i < count; i++) {
      // Progressive relaxation: try anti-clash first, silently relax if pool is tight
      let pool = filterCandidates(group, { useAvoid: true, useEffort: true, useIngredient: Boolean(ingredient), useAntiClash: true });
      if (!pool.length) {
        pool = filterCandidates(group, { useAvoid: true, useEffort: true, useIngredient: Boolean(ingredient), useAntiClash: false });
      }
      if (!pool.length && ingredient) {
        pool = filterCandidates(group, { useAvoid: true, useEffort: true, useIngredient: false, useAntiClash: true });
        if (!pool.length) {
          pool = filterCandidates(group, { useAvoid: true, useEffort: true, useIngredient: false, useAntiClash: false });
        }
        if (pool.length && selected.length === 0) {
          notices.add(`未找到含「${body.ingredient}」的${group}，已从同分类中补充`);
        }
      }
      if (!pool.length && avoidDays > 0) {
        pool = filterCandidates(group, { useAvoid: false, useEffort: true, useIngredient: false, useAntiClash: true });
        if (!pool.length) {
          pool = filterCandidates(group, { useAvoid: false, useEffort: true, useIngredient: false, useAntiClash: false });
        }
        if (pool.length) notices.add(`「${group}」菜品数量有限，已放宽最近 ${avoidDays} 天避重限制`);
      }
      if (!pool.length && effort) {
        pool = filterCandidates(group, { useAvoid: false, useEffort: false, useIngredient: false, useAntiClash: true });
        if (!pool.length) {
          pool = filterCandidates(group, { useAvoid: false, useEffort: false, useIngredient: false, useAntiClash: false });
        }
        if (pool.length) notices.add(`「${group}」中暂无${effort}菜，已放宽耗时筛选`);
      }
      if (!pool.length && group !== '任意') {
        pool = filterCandidates('任意', { useAvoid: true, useEffort: false, useIngredient: false, useAntiClash: true });
        if (!pool.length) {
          pool = filterCandidates('任意', { useAvoid: false, useEffort: false, useIngredient: false, useAntiClash: false });
        }
        if (pool.length) notices.add(`菜谱中「${group}」不足，已用其他家常菜补位`);
      }

      const chosen = pickRandomDish(pool);
      if (chosen) {
        usedIds.add(chosen.id);
        for (const f of getDishHeroFamilies(chosen)) usedFamilies.add(f);
        selected.push({ slotGroup: group, dish: chosen });
      }
    }
  }

  return {
    items: selected,
    notices: Array.from(notices),
  };
}

async function handleApi(req, res, pathname, urlObj) {
  // Public endpoints
  if (req.method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, time: new Date().toISOString() });
  }

  if (req.method === 'GET' && pathname === '/api/auth/status') {
    return sendJson(res, 200, {
      authenticated: auth.isAuthenticated(req),
      passwordConfigured: auth.isPasswordConfigured(),
      passwordManagedByEnv: auth.isPasswordManagedByEnv(),
    });
  }

  if (req.method === 'POST' && pathname === '/api/auth/setup') {
    const body = await readJsonBody(req, 64 * 1024);
    auth.setupInitialPassword(body.password);
    return sendJson(
      res,
      200,
      { ok: true, authenticated: true },
      { 'Set-Cookie': auth.buildSessionCookieHeader(req, false) }
    );
  }

  if (req.method === 'POST' && pathname === '/api/auth/login') {
    const rate = auth.checkLoginRateLimit(req);
    if (!rate.allowed) {
      return sendJson(res, 429, { error: rate.message });
    }
    const body = await readJsonBody(req, 64 * 1024);
    if (!auth.isPasswordConfigured()) {
      return sendJson(res, 400, { error: '尚未初始化家庭访问密码' });
    }
    if (!auth.verifyPassword(body.password)) {
      auth.recordLoginFailure(req);
      return sendJson(res, 401, { error: '密码不正确，请重试' });
    }
    auth.clearLoginFailures(req);
    return sendJson(
      res,
      200,
      { ok: true, authenticated: true },
      { 'Set-Cookie': auth.buildSessionCookieHeader(req, false) }
    );
  }

  if (req.method === 'POST' && pathname === '/api/auth/logout') {
    return sendJson(
      res,
      200,
      { ok: true },
      { 'Set-Cookie': auth.buildSessionCookieHeader(req, true) }
    );
  }

  // Public meal-picker APIs (password-free frontend; admin/settings/uploads remain protected)
  if (req.method === 'GET' && pathname === '/api/public/dishes') {
    const allDishes = store.listDishes();
    const categoryCounts = {};
    for (const c of CATEGORIES) categoryCounts[c] = 0;
    for (const d of allDishes) {
      categoryCounts[d.category] = (categoryCounts[d.category] || 0) + 1;
    }
    return sendJson(res, 200, {
      dishes: allDishes.map((d) => ({
        id: d.id,
        name: d.name,
        category: d.category,
        effort: d.effort,
        mainIngredients: d.mainIngredients,
        seasonings: d.seasonings,
        tags: d.tags,
        notes: d.notes,
        coverImage: d.coverImage,
        timesCooked: d.timesCooked,
        lastCookedAt: d.lastCookedAt,
      })),
      totalCount: allDishes.length,
      categoryCounts,
      categories: CATEGORIES,
      efforts: EFFORTS,
    });
  }

  if (req.method === 'POST' && pathname === '/api/public/random') {
    const body = await readJsonBody(req, 128 * 1024);
    const result = runRandomMeal(body);
    return sendJson(res, 200, result);
  }

  if (req.method === 'POST' && pathname === '/api/public/cook') {
    const rate = checkPublicCookRateLimit(req);
    if (!rate.allowed) return sendJson(res, 429, { error: rate.message });
    const body = await readJsonBody(req, 128 * 1024);
    const result = store.recordCookedMeal(body.dishIds, body.mealDate, body.mealSlot, body.note);
    return sendJson(res, 201, result);
  }

  // All remaining API routes require valid family session
  if (!auth.isAuthenticated(req)) {
    return sendJson(res, 401, { error: '请先输入家庭密码登录' });
  }

  if (req.method === 'POST' && pathname === '/api/auth/change-password') {
    const body = await readJsonBody(req, 64 * 1024);
    auth.changePassword(body.currentPassword, body.newPassword);
    return sendJson(res, 200, { ok: true });
  }

  // Dishes CRUD
  if (req.method === 'GET' && pathname === '/api/dishes') {
    const dishes = store.listDishes({
      category: urlObj.searchParams.get('category') || undefined,
      search: urlObj.searchParams.get('search') || undefined,
      effort: urlObj.searchParams.get('effort') || undefined,
      sort: urlObj.searchParams.get('sort') || undefined,
    });
    const allDishes = store.listDishes();
    const categoryCounts = {};
    for (const c of CATEGORIES) categoryCounts[c] = 0;
    let demoCount = 0;
    for (const d of allDishes) {
      categoryCounts[d.category] = (categoryCounts[d.category] || 0) + 1;
      if (d.isDemo) demoCount++;
    }
    return sendJson(res, 200, {
      dishes,
      totalCount: allDishes.length,
      demoCount,
      categoryCounts,
      categories: CATEGORIES,
      efforts: EFFORTS,
    });
  }

  if (req.method === 'POST' && pathname === '/api/dishes') {
    const body = await readJsonBody(req);
    const dish = store.createDish(body);
    return sendJson(res, 201, { dish });
  }

  if (req.method === 'POST' && pathname === '/api/dishes/clear-demo') {
    const cleared = store.clearDemoDishes();
    return sendJson(res, 200, { ok: true, cleared });
  }

  if (req.method === 'POST' && pathname === '/api/dishes/check-duplicate') {
    const body = await readJsonBody(req, 64 * 1024);
    const match = store.findMatchingDish(body.name, body.aliases);
    return sendJson(res, 200, {
      duplicateMatch: match
        ? {
            dishId: match.dish.id,
            dishName: match.dish.name,
            category: match.dish.category,
            reason: match.reason,
          }
        : null,
    });
  }

  const dishMatch = /^\/api\/dishes\/(\d+)$/.exec(pathname);
  if (dishMatch) {
    const id = Number(dishMatch[1]);
    if (req.method === 'GET') {
      const dish = store.getDishById(id);
      if (!dish) return sendJson(res, 404, { error: '菜品不存在' });
      return sendJson(res, 200, { dish });
    }
    if (req.method === 'PUT') {
      const body = await readJsonBody(req);
      const updated = store.updateDish(id, body);
      if (!updated) return sendJson(res, 404, { error: '菜品不存在' });
      return sendJson(res, 200, { dish: updated });
    }
    if (req.method === 'DELETE') {
      const deleted = store.deleteDish(id);
      if (!deleted) return sendJson(res, 404, { error: '菜品不存在' });
      return sendJson(res, 200, { ok: true });
    }
  }

  // Random meal planner
  if (req.method === 'POST' && pathname === '/api/random') {
    const body = await readJsonBody(req, 128 * 1024);
    const result = runRandomMeal(body);
    return sendJson(res, 200, result);
  }

  // Meal recognition (upload photo + universal AI vision recognition + dedup annotation)
  if (req.method === 'POST' && pathname === '/api/meals/recognize') {
    const rate = auth.checkAiRateLimit(req);
    if (!rate.allowed) return sendJson(res, 429, { error: rate.message });

    const body = await readJsonBody(req, 15 * 1024 * 1024);
    if (!body.imageDataUrl) {
      return sendJson(res, 400, { error: '请先选择餐桌照片' });
    }
    const imagePath = saveUploadedDataUrl(body.imageDataUrl);
    try {
      const existingDishes = store.listDishes();
      const recognized = await recognizeMealPhoto(store, body.imageDataUrl, existingDishes);
      return sendJson(res, 200, {
        imagePath,
        dishes: recognized,
      });
    } catch (err) {
      // Still return imagePath so user can manually enter dishes against the saved photo if AI fails
      return sendJson(res, 502, {
        error: err.message || 'AI 识别失败',
        imagePath,
      });
    }
  }

  if (req.method === 'POST' && pathname === '/api/meals/commit') {
    const body = await readJsonBody(req);
    const result = store.commitMealWithDishes({
      mealDate: body.mealDate,
      mealSlot: body.mealSlot,
      imagePath: body.imagePath,
      notes: body.notes,
      items: body.items,
    });
    return sendJson(res, 201, result);
  }

  if (req.method === 'POST' && pathname === '/api/meals/cook') {
    const body = await readJsonBody(req, 128 * 1024);
    const result = store.recordCookedMeal(body.dishIds, body.mealDate, body.mealSlot);
    return sendJson(res, 201, result);
  }

  if (req.method === 'GET' && pathname === '/api/meals') {
    const limit = Number(urlObj.searchParams.get('limit')) || 50;
    return sendJson(res, 200, { meals: store.listMeals(limit) });
  }

  const mealMatch = /^\/api\/meals\/(\d+)$/.exec(pathname);
  if (mealMatch && req.method === 'DELETE') {
    const result = store.deleteMeal(Number(mealMatch[1]));
    if (!result.deleted) return sendJson(res, 404, { error: '记录不存在' });
    return sendJson(res, 200, { ok: true });
  }

  // Dedup audit overview & one-click split/restore
  if (req.method === 'GET' && pathname === '/api/dedup-records') {
    return sendJson(res, 200, store.listDedupOverview());
  }

  if (req.method === 'POST' && pathname === '/api/dedup-records/split') {
    const body = await readJsonBody(req, 256 * 1024);
    const result = store.splitMergedOccurrence(body);
    return sendJson(res, 201, { ok: true, ...result });
  }

  // Raw photo staging inbox (upload silently now, let AI crop/classify/import later!)
  if (req.method === 'GET' && pathname === '/api/inbox') {
    const status = urlObj.searchParams.get('status') || 'all';
    return sendJson(res, 200, store.listInboxPhotos(status));
  }

  if (req.method === 'POST' && pathname === '/api/inbox') {
    const body = await readJsonBody(req, 32 * 1024 * 1024);
    if (!body.imageDataUrl) {
      return sendJson(res, 400, { error: '请先选择要上传的照片' });
    }
    const saved = saveInboxDataUrl(body.imageDataUrl, body.originalName || '');
    const bestDate =
      saved.exifDate ||
      (/^\d{4}-\d{2}-\d{2}$/.test(String(body.takenDate || '').trim()) ? String(body.takenDate).trim() : '');
    const item = store.addInboxPhoto({
      filename: saved.filename,
      originalName: body.originalName || '',
      takenDate: bestDate,
      note: body.note || '',
    });
    return sendJson(res, 201, { item, convertedFromHeic: saved.convertedFromHeic });
  }

  const inboxMatch = /^\/api\/inbox\/(\d+)$/.exec(pathname);
  if (inboxMatch) {
    const id = Number(inboxMatch[1]);
    if (req.method === 'PATCH') {
      const body = await readJsonBody(req, 64 * 1024);
      const item = store.updateInboxPhoto(id, body);
      if (!item) return sendJson(res, 404, { error: '暂存照片不存在' });
      return sendJson(res, 200, { item });
    }
    if (req.method === 'DELETE') {
      const result = store.deleteInboxPhoto(id);
      if (!result.deleted) return sendJson(res, 404, { error: '暂存照片不存在' });
      if (result.filename) {
        const target = path.join(UPLOADS_DIR, path.basename(result.filename));
        try {
          if (fs.existsSync(target)) fs.unlinkSync(target);
        } catch (_) {}
      }
      return sendJson(res, 200, { ok: true });
    }
  }

  // Upload a cropped dish cover or standalone dish image
  if (req.method === 'POST' && pathname === '/api/uploads/data-url') {
    const body = await readJsonBody(req, 12 * 1024 * 1024);
    if (!body.imageDataUrl) {
      return sendJson(res, 400, { error: '缺少图片数据' });
    }
    const prefix = body.prefix === 'crop' ? 'crop' : 'dish';
    const filename = saveUploadedDataUrl(body.imageDataUrl, prefix);
    return sendJson(res, 200, {
      filename,
      url: `/uploads/${encodeURIComponent(filename)}`,
    });
  }

  // AI fidelity single-dish cover editing (ModelScope Qwen-Image-Edit / DashScope)
  if (req.method === 'POST' && pathname === '/api/ai/refine-dish-cover') {
    const rate = auth.checkAiRateLimit(req);
    if (!rate.allowed) return sendJson(res, 429, { error: rate.message });

    const body = await readJsonBody(req, 12 * 1024 * 1024);
    let imageDataUrl = typeof body.imageDataUrl === 'string' ? body.imageDataUrl.trim() : '';
    if (!imageDataUrl && body.sourceImagePath) {
      imageDataUrl = readUploadAsDataUrl(body.sourceImagePath);
    }
    if (!imageDataUrl) {
      return sendJson(res, 400, { error: '请先提供单菜裁剪图或菜品照片' });
    }
    const result = await refineDishCover(store, {
      imageDataUrl,
      dishName: String(body.dishName || '').trim(),
      bgStyle: typeof body.bgStyle === 'string' ? body.bgStyle.trim() : undefined,
    });
    const filename = saveImageBuffer(result.buffer, result.mimeType, 'cover');
    return sendJson(res, 200, {
      ok: true,
      filename,
      url: `/uploads/${encodeURIComponent(filename)}`,
    });
  }

  // Single dish AI ingredient analysis
  if (req.method === 'POST' && pathname === '/api/ai/analyze-dish') {
    const rate = auth.checkAiRateLimit(req);
    if (!rate.allowed) return sendJson(res, 429, { error: rate.message });

    const body = await readJsonBody(req, 64 * 1024);
    const dishName = String(body.name || '').trim();
    if (!dishName) return sendJson(res, 400, { error: '请先填写菜名' });
    const analysis = await analyzeDishIngredients(store, dishName);
    return sendJson(res, 200, { analysis });
  }

  // Image Edit (Dish Cover Refinement) settings
  if (req.method === 'GET' && pathname === '/api/settings/image-edit') {
    const cfg = getEffectiveImageEditConfig(store);
    return sendJson(res, 200, {
      provider: cfg.provider,
      baseUrl: cfg.baseUrl,
      model: cfg.model,
      autoRefine: cfg.autoRefine,
      bgStyle: cfg.bgStyle,
      hasApiKey: cfg.hasApiKey,
      maskedApiKey: cfg.maskedApiKey,
      source: cfg.source,
      presets: IMAGE_EDIT_PRESETS,
      bgStyles: IMAGE_EDIT_BG_STYLES,
    });
  }

  if (req.method === 'PUT' && pathname === '/api/settings/image-edit') {
    const body = await readJsonBody(req, 64 * 1024);
    if (body.provider) store.setSetting('image_edit_provider', String(body.provider).trim());
    if (body.baseUrl !== undefined) {
      store.setSetting('image_edit_base_url', String(body.baseUrl).trim().replace(/\/+$/, ''));
    }
    if (body.model !== undefined) store.setSetting('image_edit_model', String(body.model).trim());
    if (body.autoRefine !== undefined) store.setSetting('image_edit_auto', body.autoRefine ? '1' : '0');
    if (body.bgStyle && IMAGE_EDIT_BG_STYLES[body.bgStyle]) {
      store.setSetting('image_edit_bg_style', body.bgStyle);
    }
    if (body.clearApiKey) {
      store.deleteSetting('image_edit_api_key');
    } else if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
      store.setSetting(
        'image_edit_api_key',
        body.apiKey.trim().replace(/^bearer\s+/i, '').replace(/\s+/g, '')
      );
    }
    const cfg = getEffectiveImageEditConfig(store);
    return sendJson(res, 200, {
      ok: true,
      provider: cfg.provider,
      baseUrl: cfg.baseUrl,
      model: cfg.model,
      autoRefine: cfg.autoRefine,
      bgStyle: cfg.bgStyle,
      hasApiKey: cfg.hasApiKey,
      maskedApiKey: cfg.maskedApiKey,
      source: cfg.source,
    });
  }

  if (req.method === 'POST' && pathname === '/api/settings/image-edit/test') {
    const body = await readJsonBody(req, 64 * 1024);
    const saved = getEffectiveImageEditConfig(store);
    const testConfig = {
      provider: body.provider || saved.provider,
      baseUrl: String(body.baseUrl || saved.baseUrl || '').trim().replace(/\/+$/, ''),
      model: String(body.model || saved.model || '').trim(),
      apiKey:
        typeof body.apiKey === 'string' && body.apiKey.trim()
          ? body.apiKey.trim().replace(/^bearer\s+/i, '').replace(/\s+/g, '')
          : saved.apiKey,
    };
    const result = await testImageEditConnection(testConfig);
    return sendJson(res, 200, result);
  }

  // AI settings (NEVER returns raw API key to client!)
  if (req.method === 'GET' && pathname === '/api/settings/ai') {
    const cfg = getEffectiveAiConfig(store);
    return sendJson(res, 200, {
      provider: cfg.provider,
      baseUrl: cfg.baseUrl,
      model: cfg.model,
      hasApiKey: cfg.hasApiKey,
      maskedApiKey: cfg.maskedApiKey,
      source: cfg.source,
      presets: PROVIDER_PRESETS,
    });
  }

  if (req.method === 'PUT' && pathname === '/api/settings/ai') {
    const body = await readJsonBody(req, 64 * 1024);
    const nextBaseUrl =
      body.baseUrl !== undefined ? String(body.baseUrl).trim().replace(/\/+$/, '') : undefined;
    if (body.provider) store.setSetting('ai_provider', String(body.provider).trim());
    if (nextBaseUrl !== undefined) store.setSetting('ai_base_url', nextBaseUrl);
    if (body.model !== undefined) store.setSetting('ai_model', String(body.model).trim());
    if (body.clearApiKey) {
      store.deleteSetting('ai_api_key');
    } else if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
      store.setSetting('ai_api_key', body.apiKey.trim().replace(/^bearer\s+/i, '').replace(/\s+/g, ''));
    } else if (nextBaseUrl && /modelscope\.cn/i.test(nextBaseUrl)) {
      // Automatically reuse saved ModelScope token from image_edit_api_key if ai_api_key is empty or looks like a Zhipu key
      const curAiKey = (store.getSetting('ai_api_key') || '').trim();
      const editKey = (store.getSetting('image_edit_api_key') || '').trim();
      const looksZhipu = /^[0-9a-f]{16,}\.[A-Za-z0-9]+$/i.test(curAiKey);
      if ((!curAiKey || looksZhipu) && editKey) {
        store.setSetting('ai_api_key', editKey);
      }
    }
    const cfg = getEffectiveAiConfig(store);
    return sendJson(res, 200, {
      ok: true,
      provider: cfg.provider,
      baseUrl: cfg.baseUrl,
      model: cfg.model,
      hasApiKey: cfg.hasApiKey,
      maskedApiKey: cfg.maskedApiKey,
      source: cfg.source,
    });
  }

  if (req.method === 'POST' && pathname === '/api/settings/ai/use-modelscope') {
    const body = await readJsonBody(req, 64 * 1024);
    const model = String(body.model || 'OpenGVLab/InternVL3_5-241B-A28B').trim();
    const editKey = (store.getSetting('image_edit_api_key') || process.env.IMAGE_EDIT_API_KEY || '').trim();
    const curAiKey = (store.getSetting('ai_api_key') || process.env.AI_API_KEY || '').trim();
    const msKey = editKey || curAiKey;
    if (!msKey) {
      return sendJson(res, 400, { error: '尚未保存魔搭 Token，请先在「设置与安全」填入魔搭访问令牌' });
    }
    store.setSetting('ai_provider', 'openai-compatible');
    store.setSetting('ai_base_url', 'https://api-inference.modelscope.cn/v1');
    store.setSetting('ai_model', model);
    store.setSetting('ai_api_key', msKey.replace(/^bearer\s+/i, '').replace(/\s+/g, ''));
    const cfg = getEffectiveAiConfig(store);
    return sendJson(res, 200, {
      ok: true,
      provider: cfg.provider,
      baseUrl: cfg.baseUrl,
      model: cfg.model,
      hasApiKey: cfg.hasApiKey,
      maskedApiKey: cfg.maskedApiKey,
      source: cfg.source,
    });
  }

  if (req.method === 'POST' && pathname === '/api/settings/ai/test') {
    const body = await readJsonBody(req, 64 * 1024);
    const saved = getEffectiveAiConfig(store);
    const savedEdit = getEffectiveImageEditConfig(store);
    const targetBaseUrl = String(body.baseUrl || saved.baseUrl || '').trim().replace(/\/+$/, '');
    let effectiveKey =
      typeof body.apiKey === 'string' && body.apiKey.trim()
        ? body.apiKey.trim().replace(/^bearer\s+/i, '').replace(/\s+/g, '')
        : saved.apiKey;
    const looksZhipu = /^[0-9a-f]{16,}\.[A-Za-z0-9]+$/i.test(String(effectiveKey || '').trim());
    if (/modelscope\.cn/i.test(targetBaseUrl) && (!effectiveKey || looksZhipu) && savedEdit.apiKey) {
      effectiveKey = savedEdit.apiKey;
    }
    const testConfig = {
      provider: body.provider || saved.provider,
      baseUrl: targetBaseUrl,
      model: String(body.model || saved.model || '').trim(),
      apiKey: effectiveKey,
    };
    const result = await testAiConnection(testConfig);
    return sendJson(res, 200, result);
  }

  // Backup export & import
  if (req.method === 'GET' && pathname === '/api/backup/export') {
    const payload = store.exportAllData();
    return sendJson(res, 200, payload, {
      'Content-Disposition': `attachment; filename="home-menu-backup-${new Date().toISOString().slice(0, 10)}.json"`,
    });
  }

  if (req.method === 'POST' && pathname === '/api/backup/import') {
    const body = await readJsonBody(req, 5 * 1024 * 1024);
    const result = store.importDishesData(body);
    return sendJson(res, 200, { ok: true, ...result });
  }

  return sendJson(res, 404, { error: '接口不存在' });
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = decodeURIComponent(urlObj.pathname);

    if (pathname.startsWith('/api/')) {
      return await handleApi(req, res, pathname, urlObj);
    }

    // Upload serving: full table photos require auth; active dish covers are public for the password-free frontend
    if (pathname.startsWith('/uploads/')) {
      const basename = path.basename(pathname.slice('/uploads/'.length));
      if (!basename || basename.includes('..')) {
        res.writeHead(400);
        res.end('Bad Request');
        return;
      }
      const isAuthed = auth.isAuthenticated(req);
      if (!isAuthed) {
        const isPublicDishCover = store.listDishes().some((d) => d.coverImage === basename);
        if (!isPublicDishCover) {
          res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Unauthorized');
          return;
        }
      }
      const target = path.join(UPLOADS_DIR, basename);
      return serveStaticFile(res, target, isAuthed ? 'private, max-age=86400' : 'public, max-age=86400');
    }

    // Admin dashboard route (/admin -> public/admin.html)
    if (pathname === '/admin' || pathname === '/admin/') {
      return serveStaticFile(res, path.join(PUBLIC_DIR, 'admin.html'));
    }

    // Public static frontend assets
    const requestedPath = pathname === '/' ? '/index.html' : pathname;
    const safeRel = path.normalize(requestedPath).replace(/^(\.\.(\/|\\|$))+/, '');
    const filePath = path.join(PUBLIC_DIR, safeRel);

    if (filePath.startsWith(PUBLIC_DIR) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      return serveStaticFile(res, filePath);
    }

    // Fallback to SPA shell
    return serveStaticFile(res, path.join(PUBLIC_DIR, 'index.html'));
  } catch (err) {
    const status = err.status || (err.code === 'DUPLICATE_DISH' ? 409 : 400);
    return sendJson(res, status, {
      error: err.message || '服务器内部错误',
      code: err.code || undefined,
      existingDish: err.existingDish || undefined,
    });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[家味 · 今天吃啥] 服务已启动: http://${HOST}:${PORT}`);
  console.log(`[数据目录] ${DATA_DIR}`);
});

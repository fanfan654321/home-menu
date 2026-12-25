'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const SESSION_COOKIE = 'hm_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days for family devices

function getOrCreateSessionSecret(dataDir) {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return process.env.SESSION_SECRET.trim();
  }
  const secretFile = path.join(dataDir, '.session_secret');
  if (fs.existsSync(secretFile)) {
    const existing = fs.readFileSync(secretFile, 'utf8').trim();
    if (existing.length >= 32) return existing;
  }
  const generated = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(secretFile, generated, { mode: 0o600 });
  return generated;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPasswordHash(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, keyHex] = stored.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function createAuth(store, dataDir) {
  const sessionSecret = getOrCreateSessionSecret(dataDir);
  const loginAttempts = new Map();
  const aiRateLimits = new Map();

  function getEnvPassword() {
    const p = process.env.APP_PASSWORD;
    return p && p.trim() ? p.trim() : null;
  }

  function isPasswordConfigured() {
    return Boolean(getEnvPassword() || store.getSetting('password_hash'));
  }

  function isPasswordManagedByEnv() {
    return Boolean(getEnvPassword());
  }

  function setupInitialPassword(password) {
    if (isPasswordConfigured()) {
      throw new Error('密码已设置，请直接登录');
    }
    const trimmed = String(password || '').trim();
    if (trimmed.length < 4) {
      throw new Error('密码长度至少需要 4 位');
    }
    store.setSetting('password_hash', hashPassword(trimmed));
  }

  function changePassword(currentPassword, newPassword) {
    if (isPasswordManagedByEnv()) {
      throw new Error('当前密码由环境变量 APP_PASSWORD 接管，请在 docker-compose.yml 中修改');
    }
    if (!verifyPassword(currentPassword)) {
      throw new Error('当前密码不正确');
    }
    const trimmed = String(newPassword || '').trim();
    if (trimmed.length < 4) {
      throw new Error('新密码长度至少需要 4 位');
    }
    store.setSetting('password_hash', hashPassword(trimmed));
  }

  function verifyPassword(password) {
    const candidate = String(password || '');
    const envPass = getEnvPassword();
    if (envPass) {
      const a = Buffer.from(candidate);
      const b = Buffer.from(envPass);
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    }
    const storedHash = store.getSetting('password_hash');
    if (!storedHash) return false;
    return verifyPasswordHash(candidate, storedHash);
  }

  function signSessionToken() {
    const payload = JSON.stringify({
      iat: Date.now(),
      exp: Date.now() + SESSION_TTL_MS,
      nonce: crypto.randomBytes(8).toString('hex'),
    });
    const encoded = Buffer.from(payload).toString('base64url');
    const sig = crypto.createHmac('sha256', sessionSecret).update(encoded).digest('base64url');
    return `${encoded}.${sig}`;
  }

  function verifySessionToken(token) {
    if (!token || typeof token !== 'string' || !token.includes('.')) return false;
    const [encoded, sig] = token.split('.');
    if (!encoded || !sig) return false;
    const expectedSig = crypto.createHmac('sha256', sessionSecret).update(encoded).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
    try {
      const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
      return typeof payload.exp === 'number' && payload.exp > Date.now();
    } catch {
      return false;
    }
  }

  function parseCookies(req) {
    const header = req.headers.cookie || '';
    const cookies = {};
    for (const part of header.split(';')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (k) cookies[k] = decodeURIComponent(v);
    }
    return cookies;
  }

  function getAgentApiToken() {
    if (process.env.AGENT_API_TOKEN && process.env.AGENT_API_TOKEN.trim().length >= 16) {
      return process.env.AGENT_API_TOKEN.trim();
    }
    const tokenFile = path.join(dataDir, '.agent_token');
    try {
      if (fs.existsSync(tokenFile)) {
        const val = fs.readFileSync(tokenFile, 'utf8').trim();
        if (val.length >= 16) return val;
      }
    } catch {
      // ignore read errors
    }
    return '';
  }

  function verifyBearerToken(req) {
    const authHeader = String(req.headers.authorization || '').trim();
    if (!/^bearer\s+/i.test(authHeader)) return false;
    const provided = authHeader.replace(/^bearer\s+/i, '').trim();
    const expected = getAgentApiToken();
    if (!provided || !expected) return false;
    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  function isAuthenticated(req) {
    if (verifyBearerToken(req)) return true;
    const cookies = parseCookies(req);
    return verifySessionToken(cookies[SESSION_COOKIE]);
  }

  function buildSessionCookieHeader(req, clear = false) {
    const isHttps =
      req.headers['x-forwarded-proto'] === 'https' ||
      Boolean(req.socket && req.socket.encrypted);
    const parts = [
      `${SESSION_COOKIE}=${clear ? '' : encodeURIComponent(signSessionToken())}`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      clear ? 'Max-Age=0' : `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    ];
    if (isHttps) parts.push('Secure');
    return parts.join('; ');
  }

  function getClientIp(req) {
    return (
      (req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
      req.socket?.remoteAddress ||
      'local'
    );
  }

  function checkLoginRateLimit(req) {
    const ip = getClientIp(req);
    const now = Date.now();
    const windowMs = 10 * 60 * 1000;
    const entry = loginAttempts.get(ip) || { count: 0, resetAt: now + windowMs };
    if (now > entry.resetAt) {
      entry.count = 0;
      entry.resetAt = now + windowMs;
    }
    if (entry.count >= 15) {
      const mins = Math.ceil((entry.resetAt - now) / 60000);
      return { allowed: false, message: `密码尝试过于频繁，请 ${mins} 分钟后再试` };
    }
    return { allowed: true };
  }

  function recordLoginFailure(req) {
    const ip = getClientIp(req);
    const now = Date.now();
    const windowMs = 10 * 60 * 1000;
    const entry = loginAttempts.get(ip) || { count: 0, resetAt: now + windowMs };
    if (now > entry.resetAt) {
      entry.count = 1;
      entry.resetAt = now + windowMs;
    } else {
      entry.count += 1;
    }
    loginAttempts.set(ip, entry);
  }

  function clearLoginFailures(req) {
    loginAttempts.delete(getClientIp(req));
  }

  function checkAiRateLimit(req) {
    const ip = getClientIp(req);
    const now = Date.now();
    const windowMs = 60 * 1000;
    const entry = aiRateLimits.get(ip) || { count: 0, resetAt: now + windowMs };
    if (now > entry.resetAt) {
      entry.count = 0;
      entry.resetAt = now + windowMs;
    }
    if (entry.count >= 25) {
      return { allowed: false, message: 'AI 识别请求过于频繁，请稍等一分钟再试' };
    }
    entry.count += 1;
    aiRateLimits.set(ip, entry);
    return { allowed: true };
  }

  return {
    isPasswordConfigured,
    isPasswordManagedByEnv,
    setupInitialPassword,
    changePassword,
    verifyPassword,
    isAuthenticated,
    buildSessionCookieHeader,
    checkLoginRateLimit,
    recordLoginFailure,
    clearLoginFailures,
    checkAiRateLimit,
  };
}

module.exports = { createAuth };

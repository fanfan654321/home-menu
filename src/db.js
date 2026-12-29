'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { STARTER_DISHES } = require('./seed');

const CATEGORIES = ['大荤', '小荤', '素菜', '汤羹', '主食', '凉菜'];
const EFFORTS = ['快手', '常规', '耗时'];

// Common Chinese home-cooking synonym normalization rules for reliable deduplication.
const SYNONYM_REPLACEMENTS = [
  [/西红柿/g, '番茄'],
  [/马铃薯|洋芋/g, '土豆'],
  [/炒鸡蛋/g, '炒蛋'],
  [/黑木耳/g, '木耳'],
  [/有机花菜|菜花/g, '花菜'],
  [/圆白菜|卷心菜|莲花白/g, '包菜'],
  [/大白菜/g, '白菜'],
  [/四季豆|芸豆/g, '豆角'],
  [/尖椒|甜椒|柿子椒/g, '青椒'],
  [/瘦肉丝|猪肉丝/g, '肉丝'],
  [/瘦肉片|猪肉片/g, '肉片'],
  [/家常/g, ''],
];

function normalizeDishName(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let s = raw
    .trim()
    .toLowerCase()
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/[\s·\-_/\\,，。、!！?？'"“”‘’]/g, '');
  for (const [pattern, replacement] of SYNONYM_REPLACEMENTS) {
    s = s.replace(pattern, replacement);
  }
  return s || raw.trim().toLowerCase();
}

function sanitizeStringArray(arr) {
  if (!Array.isArray(arr)) return [];
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function sanitizeCategory(cat) {
  if (typeof cat === 'string' && CATEGORIES.includes(cat.trim())) {
    return cat.trim();
  }
  if (typeof cat === 'string') {
    const c = cat.trim();
    if (c.includes('汤') || c.includes('羹')) return '汤羹';
    if (c.includes('主食') || c.includes('饭') || c.includes('面') || c.includes('饺')) return '主食';
    if (c.includes('凉') || c.includes('拌')) return '凉菜';
    if (c.includes('素') || c.includes('蔬')) return '素菜';
    if (c.includes('小荤') || c.includes('半荤')) return '小荤';
    if (c.includes('荤') || c.includes('肉') || c.includes('鱼') || c.includes('虾')) return '大荤';
  }
  return '素菜';
}

function sanitizeEffort(effort) {
  if (typeof effort === 'string' && EFFORTS.includes(effort.trim())) {
    return effort.trim();
  }
  return '常规';
}

function formatDateOffset(daysAgo = 0) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

function parseJsonArray(str) {
  try {
    const parsed = JSON.parse(str || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function hydrateDish(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    normalizedName: row.normalized_name,
    aliases: parseJsonArray(row.aliases),
    category: row.category,
    mainIngredients: parseJsonArray(row.main_ingredients),
    seasonings: parseJsonArray(row.seasonings),
    effort: row.effort,
    tags: parseJsonArray(row.tags),
    notes: row.notes || '',
    coverImage: row.cover_image || '',
    timesCooked: row.times_cooked || 0,
    lastCookedAt: row.last_cooked_at || null,
    isDemo: Boolean(row.is_demo),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function createDatabase(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(path.join(dataDir, 'uploads'), { recursive: true });

  const dbPath = path.join(dataDir, 'home-menu.db');
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dishes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      normalized_name TEXT NOT NULL UNIQUE,
      aliases TEXT NOT NULL DEFAULT '[]',
      category TEXT NOT NULL DEFAULT '素菜',
      main_ingredients TEXT NOT NULL DEFAULT '[]',
      seasonings TEXT NOT NULL DEFAULT '[]',
      effort TEXT NOT NULL DEFAULT '常规',
      tags TEXT NOT NULL DEFAULT '[]',
      notes TEXT NOT NULL DEFAULT '',
      cover_image TEXT NOT NULL DEFAULT '',
      times_cooked INTEGER NOT NULL DEFAULT 1,
      last_cooked_at TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS meals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      meal_date TEXT NOT NULL,
      meal_slot TEXT NOT NULL DEFAULT '晚餐',
      image_path TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS meal_dishes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      meal_id INTEGER NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
      dish_id INTEGER NOT NULL REFERENCES dishes(id) ON DELETE CASCADE,
      UNIQUE(meal_id, dish_id)
    );

    CREATE TABLE IF NOT EXISTS photo_inbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      original_name TEXT NOT NULL DEFAULT '',
      taken_date TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      meal_id INTEGER,
      created_at TEXT NOT NULL,
      processed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS dedup_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_name TEXT NOT NULL,
      target_dish_id INTEGER REFERENCES dishes(id) ON DELETE CASCADE,
      target_dish_name TEXT NOT NULL DEFAULT '',
      meal_id INTEGER REFERENCES meals(id) ON DELETE SET NULL,
      meal_date TEXT NOT NULL DEFAULT '',
      meal_photo TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'merged',
      restored_dish_id INTEGER REFERENCES dishes(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL
    );
  `);

  function getSetting(key) {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return row ? row.value : null;
  }

  function setSetting(key, value) {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO settings (key, value, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(key, String(value ?? ''), now);
  }

  function deleteSetting(key) {
    db.prepare('DELETE FROM settings WHERE key = ?').run(key);
  }

  // Seed starter dishes once on brand-new database so first visit feels immediately usable
  function ensureInitialSeed() {
    const seeded = getSetting('initial_seed_done');
    if (seeded) return;
    const countRow = db.prepare('SELECT COUNT(*) AS count FROM dishes').get();
    if (countRow.count === 0) {
      const now = new Date().toISOString();
      const insert = db.prepare(`
        INSERT OR IGNORE INTO dishes (
          name, normalized_name, aliases, category, main_ingredients, seasonings,
          effort, tags, notes, cover_image, times_cooked, last_cooked_at, is_demo, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, 1, ?, ?)
      `);
      for (const dish of STARTER_DISHES) {
        insert.run(
          dish.name,
          normalizeDishName(dish.name),
          JSON.stringify(dish.aliases || []),
          dish.category,
          JSON.stringify(dish.mainIngredients || []),
          JSON.stringify(dish.seasonings || []),
          dish.effort || '常规',
          JSON.stringify(dish.tags || []),
          dish.notes || '',
          dish.timesCooked || 1,
          formatDateOffset(dish.daysAgo || 0),
          now,
          now
        );
      }
    }
    setSetting('initial_seed_done', '1');
  }

  ensureInitialSeed();

  function listDishes({ category, search, effort, sort } = {}) {
    const rows = db.prepare('SELECT * FROM dishes').all();
    let dishes = rows.map(hydrateDish);

    if (category && category !== '全部') {
      dishes = dishes.filter((d) => d.category === category);
    }
    if (effort && effort !== '全部') {
      dishes = dishes.filter((d) => d.effort === effort);
    }
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      const qNorm = normalizeDishName(q);
      dishes = dishes.filter((d) => {
        if (d.name.toLowerCase().includes(q)) return true;
        if (qNorm && d.normalizedName.includes(qNorm)) return true;
        if (d.aliases.some((a) => a.toLowerCase().includes(q))) return true;
        if (d.mainIngredients.some((ing) => ing.toLowerCase().includes(q))) return true;
        if (d.seasonings.some((ing) => ing.toLowerCase().includes(q))) return true;
        if (d.tags.some((t) => t.toLowerCase().includes(q))) return true;
        if (d.notes.toLowerCase().includes(q)) return true;
        return false;
      });
    }

    if (sort === 'most_cooked') {
      dishes.sort((a, b) => b.timesCooked - a.timesCooked || b.id - a.id);
    } else if (sort === 'least_recent') {
      dishes.sort((a, b) => (a.lastCookedAt || '0000-00-00').localeCompare(b.lastCookedAt || '0000-00-00'));
    } else if (sort === 'name') {
      dishes.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    } else {
      dishes.sort((a, b) => (b.lastCookedAt || '').localeCompare(a.lastCookedAt || '') || b.id - a.id);
    }

    return dishes;
  }

  function getDishById(id) {
    const row = db.prepare('SELECT * FROM dishes WHERE id = ?').get(Number(id));
    return hydrateDish(row);
  }

  function findMatchingDish(candidateName, candidateAliases = [], aiMatchedName = '') {
    const allDishes = listDishes();
    const candidates = [aiMatchedName, candidateName, ...(Array.isArray(candidateAliases) ? candidateAliases : [])]
      .filter((s) => typeof s === 'string' && s.trim())
      .map((s) => s.trim());

    const candidateNorms = new Set(candidates.map(normalizeDishName).filter(Boolean));

    // 1. Exact name or normalized name match
    for (const dish of allDishes) {
      if (candidates.includes(dish.name) || candidateNorms.has(dish.normalizedName)) {
        return { dish, reason: 'exact' };
      }
      // 2. Match against existing aliases
      for (const alias of dish.aliases) {
        if (candidates.includes(alias) || candidateNorms.has(normalizeDishName(alias))) {
          return { dish, reason: 'alias' };
        }
      }
    }

    // 3. Conservative substring / high-similarity match (length >= 3 to avoid false positives)
    const primaryNorm = normalizeDishName(candidateName);
    if (primaryNorm.length >= 3) {
      for (const dish of allDishes) {
        const dn = dish.normalizedName;
        if (dn.length >= 3 && (dn.includes(primaryNorm) || primaryNorm.includes(dn))) {
          const ratio = Math.min(dn.length, primaryNorm.length) / Math.max(dn.length, primaryNorm.length);
          if (ratio >= 0.72) {
            return { dish, reason: 'similar' };
          }
        }
      }
    }

    return null;
  }

  function createDish(input) {
    const name = String(input.name || '').trim();
    if (!name) {
      throw new Error('菜名不能为空');
    }
    const normalized = normalizeDishName(name);
    const existing = db.prepare('SELECT * FROM dishes WHERE normalized_name = ?').get(normalized);
    if (existing) {
      const err = new Error(`菜谱中已存在相似菜品「${existing.name}」`);
      err.code = 'DUPLICATE_DISH';
      err.existingDish = hydrateDish(existing);
      throw err;
    }

    const now = new Date().toISOString();
    const lastCookedAt = input.lastCookedAt || formatDateOffset(0);
    const result = db.prepare(`
      INSERT INTO dishes (
        name, normalized_name, aliases, category, main_ingredients, seasonings,
        effort, tags, notes, cover_image, times_cooked, last_cooked_at, is_demo, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
    `).run(
      name,
      normalized,
      JSON.stringify(sanitizeStringArray(input.aliases)),
      sanitizeCategory(input.category),
      JSON.stringify(sanitizeStringArray(input.mainIngredients)),
      JSON.stringify(sanitizeStringArray(input.seasonings)),
      sanitizeEffort(input.effort),
      JSON.stringify(sanitizeStringArray(input.tags)),
      String(input.notes || '').trim(),
      String(input.coverImage || '').trim(),
      Math.max(1, Number(input.timesCooked) || 1),
      lastCookedAt,
      now,
      now
    );

    return getDishById(result.lastInsertRowid);
  }

  function updateDish(id, input) {
    const existing = getDishById(id);
    if (!existing) return null;

    const name = input.name !== undefined ? String(input.name).trim() : existing.name;
    if (!name) throw new Error('菜名不能为空');
    const normalized = normalizeDishName(name);

    const conflict = db
      .prepare('SELECT id, name FROM dishes WHERE normalized_name = ? AND id != ?')
      .get(normalized, existing.id);
    if (conflict) {
      throw new Error(`菜名与已有菜品「${conflict.name}」重复`);
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE dishes SET
        name = ?,
        normalized_name = ?,
        aliases = ?,
        category = ?,
        main_ingredients = ?,
        seasonings = ?,
        effort = ?,
        tags = ?,
        notes = ?,
        cover_image = ?,
        times_cooked = ?,
        last_cooked_at = ?,
        is_demo = 0,
        updated_at = ?
      WHERE id = ?
    `).run(
      name,
      normalized,
      JSON.stringify(input.aliases !== undefined ? sanitizeStringArray(input.aliases) : existing.aliases),
      input.category !== undefined ? sanitizeCategory(input.category) : existing.category,
      JSON.stringify(input.mainIngredients !== undefined ? sanitizeStringArray(input.mainIngredients) : existing.mainIngredients),
      JSON.stringify(input.seasonings !== undefined ? sanitizeStringArray(input.seasonings) : existing.seasonings),
      input.effort !== undefined ? sanitizeEffort(input.effort) : existing.effort,
      JSON.stringify(input.tags !== undefined ? sanitizeStringArray(input.tags) : existing.tags),
      input.notes !== undefined ? String(input.notes).trim() : existing.notes,
      input.coverImage !== undefined ? String(input.coverImage).trim() : existing.coverImage,
      input.timesCooked !== undefined ? Math.max(0, Number(input.timesCooked) || 0) : existing.timesCooked,
      input.lastCookedAt !== undefined ? (input.lastCookedAt || null) : existing.lastCookedAt,
      now,
      existing.id
    );

    return getDishById(existing.id);
  }

  function deleteDish(id) {
    const info = db.prepare('DELETE FROM dishes WHERE id = ?').run(Number(id));
    return info.changes > 0;
  }

  function clearDemoDishes() {
    const info = db.prepare('DELETE FROM dishes WHERE is_demo = 1').run();
    return info.changes;
  }

  function commitMealWithDishes({ mealDate, mealSlot, imagePath, notes, items }) {
    const effectiveDate = mealDate || formatDateOffset(0);
    const effectiveSlot = ['早餐', '午餐', '晚餐', '加餐', '正餐'].includes(mealSlot) ? mealSlot : '正餐';
    const now = new Date().toISOString();

    const mealRes = db.prepare(`
      INSERT INTO meals (meal_date, meal_slot, image_path, notes, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(effectiveDate, effectiveSlot, imagePath || '', String(notes || '').trim(), now);
    const mealId = Number(mealRes.lastInsertRowid);

    const createdDishes = [];
    const mergedDishes = [];

    for (const item of items || []) {
      const action = item.action || 'auto'; // 'merge' | 'create' | 'auto'
      let targetDish = null;

      if (action === 'merge' && item.mergeTargetId) {
        targetDish = getDishById(item.mergeTargetId);
      } else if (action === 'auto') {
        const matched = findMatchingDish(item.name, item.aliases, item.matchedExistingName);
        if (matched) targetDish = matched.dish;
      }

      if (targetDish) {
        // Merge metadata smoothly into existing dish without duplicating
        const nextAliases = sanitizeStringArray([
          ...targetDish.aliases,
          ...(item.name && item.name.trim() !== targetDish.name ? [item.name.trim()] : []),
          ...(item.aliases || []),
        ]);
        const nextMain = sanitizeStringArray([...targetDish.mainIngredients, ...(item.mainIngredients || [])]);
        const nextSeasonings = sanitizeStringArray([...targetDish.seasonings, ...(item.seasonings || [])]);
        const nextTags = sanitizeStringArray([...targetDish.tags, ...(item.tags || [])]);
        const nextLastDate =
          !targetDish.lastCookedAt || effectiveDate >= targetDish.lastCookedAt
            ? effectiveDate
            : targetDish.lastCookedAt;

        const itemCover = String(item.coverImage || '').trim();
        const nextCover =
          itemCover && (item.replaceCover || !targetDish.coverImage)
            ? itemCover
            : targetDish.coverImage || itemCover || imagePath || '';

        const updated = updateDish(targetDish.id, {
          aliases: nextAliases,
          mainIngredients: nextMain,
          seasonings: nextSeasonings,
          tags: nextTags,
          coverImage: nextCover,
          timesCooked: targetDish.timesCooked + 1,
          lastCookedAt: nextLastDate,
        });
        mergedDishes.push(updated);
        db.prepare('INSERT OR IGNORE INTO meal_dishes (meal_id, dish_id) VALUES (?, ?)').run(mealId, updated.id);
        db.prepare(`
          INSERT INTO dedup_logs (
            source_name, target_dish_id, target_dish_name, meal_id, meal_date, meal_photo, reason, status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'merged', ?)
        `).run(
          String(item.name || updated.name).trim(),
          updated.id,
          updated.name,
          mealId,
          effectiveDate,
          imagePath || '',
          action === 'merge' ? '手动合并到已有菜' : '自动识别为同一道菜并去重合并',
          now
        );
      } else {
        // Create brand new dish (handle rare concurrent duplicate gracefully)
        let dish;
        const itemCover = String(item.coverImage || '').trim();
        try {
          dish = createDish({
            name: item.name,
            aliases: item.aliases,
            category: item.category,
            mainIngredients: item.mainIngredients,
            seasonings: item.seasonings,
            effort: item.effort,
            tags: item.tags,
            notes: item.notes,
            coverImage: itemCover || imagePath || '',
            timesCooked: 1,
            lastCookedAt: effectiveDate,
          });
          createdDishes.push(dish);
        } catch (err) {
          if (err.code === 'DUPLICATE_DISH' && err.existingDish) {
            dish = updateDish(err.existingDish.id, {
              timesCooked: err.existingDish.timesCooked + 1,
              lastCookedAt: effectiveDate,
              coverImage:
                itemCover && (item.replaceCover || !err.existingDish.coverImage)
                  ? itemCover
                  : err.existingDish.coverImage || itemCover || imagePath || '',
            });
            mergedDishes.push(dish);
          } else {
            throw err;
          }
        }
        db.prepare('INSERT OR IGNORE INTO meal_dishes (meal_id, dish_id) VALUES (?, ?)').run(mealId, dish.id);
      }
    }

    return {
      mealId,
      mealDate: effectiveDate,
      mealSlot: effectiveSlot,
      imagePath: imagePath || '',
      createdDishes,
      mergedDishes,
    };
  }

  function recordCookedMeal(dishIds, mealDate, mealSlot, note = '随机菜单打卡') {
    const effectiveDate = mealDate || formatDateOffset(0);
    const effectiveSlot = ['早餐', '午餐', '晚餐', '加餐', '正餐', '全天'].includes(mealSlot) ? mealSlot : '正餐';
    const now = new Date().toISOString();

    const validDishes = (dishIds || []).map((id) => getDishById(id)).filter(Boolean);
    if (validDishes.length === 0) throw new Error('请选择至少一道菜');

    // Idempotent check: if the exact same dish set was already recorded for this date & slot, avoid double-counting!
    const targetKey = validDishes.map((d) => d.id).sort((a, b) => a - b).join(',');
    const sameDayMeals = db
      .prepare('SELECT id FROM meals WHERE meal_date = ? AND meal_slot = ? ORDER BY id DESC LIMIT 10')
      .all(effectiveDate, effectiveSlot);
    const dishIdStmt = db.prepare('SELECT dish_id FROM meal_dishes WHERE meal_id = ? ORDER BY dish_id ASC');
    for (const m of sameDayMeals) {
      const existingKey = dishIdStmt.all(m.id).map((r) => r.dish_id).join(',');
      if (existingKey === targetKey) {
        return { mealId: m.id, mealDate: effectiveDate, count: validDishes.length, deduplicated: true };
      }
    }

    const mealRes = db.prepare(`
      INSERT INTO meals (meal_date, meal_slot, image_path, notes, created_at)
      VALUES (?, ?, '', ?, ?)
    `).run(effectiveDate, effectiveSlot, String(note || '菜单打卡').slice(0, 120), now);
    const mealId = Number(mealRes.lastInsertRowid);

    for (const d of validDishes) {
      const nextDate = !d.lastCookedAt || effectiveDate >= d.lastCookedAt ? effectiveDate : d.lastCookedAt;
      updateDish(d.id, {
        timesCooked: d.timesCooked + 1,
        lastCookedAt: nextDate,
      });
      db.prepare('INSERT OR IGNORE INTO meal_dishes (meal_id, dish_id) VALUES (?, ?)').run(mealId, d.id);
    }

    return { mealId, mealDate: effectiveDate, count: validDishes.length, deduplicated: false };
  }

  function hydrateInboxRow(r) {
    if (!r) return null;
    return {
      id: r.id,
      filename: r.filename,
      url: `/uploads/${encodeURIComponent(r.filename)}`,
      originalName: r.original_name || '',
      takenDate: r.taken_date || '',
      note: r.note || '',
      status: r.status || 'pending',
      mealId: r.meal_id || null,
      createdAt: r.created_at,
      processedAt: r.processed_at || null,
    };
  }

  function addInboxPhoto({ filename, originalName = '', takenDate = '', note = '' }) {
    const cleanFile = path.basename(String(filename || ''));
    if (!cleanFile) throw new Error('图片文件名无效');
    const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(String(takenDate || '').trim())
      ? String(takenDate).trim()
      : formatDateOffset(0);
    const now = new Date().toISOString();
    const res = db
      .prepare(`
        INSERT INTO photo_inbox (filename, original_name, taken_date, note, status, created_at)
        VALUES (?, ?, ?, ?, 'pending', ?)
      `)
      .run(cleanFile, String(originalName || '').slice(0, 180), cleanDate, String(note || '').slice(0, 300), now);
    return getInboxPhotoById(Number(res.lastInsertRowid));
  }

  function getInboxPhotoById(id) {
    const row = db.prepare('SELECT * FROM photo_inbox WHERE id = ?').get(Number(id));
    return hydrateInboxRow(row);
  }

  function listInboxPhotos(status = 'all') {
    const validStatus = ['pending', 'processed'].includes(status) ? status : 'all';
    const rows =
      validStatus === 'all'
        ? db
            .prepare(`
              SELECT * FROM photo_inbox
              ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, taken_date DESC, id DESC
            `)
            .all()
        : db
            .prepare('SELECT * FROM photo_inbox WHERE status = ? ORDER BY taken_date DESC, id DESC')
            .all(validStatus);
    const counts = db
      .prepare("SELECT status, COUNT(*) AS cnt FROM photo_inbox GROUP BY status")
      .all();
    let pendingCount = 0;
    let processedCount = 0;
    for (const c of counts) {
      if (c.status === 'pending') pendingCount = c.cnt;
      if (c.status === 'processed') processedCount = c.cnt;
    }
    return {
      items: rows.map(hydrateInboxRow),
      pendingCount,
      processedCount,
    };
  }

  function updateInboxPhoto(id, patch = {}) {
    const existing = getInboxPhotoById(id);
    if (!existing) return null;
    const nextDate =
      patch.takenDate !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(String(patch.takenDate).trim())
        ? String(patch.takenDate).trim()
        : existing.takenDate;
    const nextNote = patch.note !== undefined ? String(patch.note || '').slice(0, 300) : existing.note;
    const nextStatus =
      patch.status && ['pending', 'processed'].includes(patch.status) ? patch.status : existing.status;
    const nextMealId = patch.mealId !== undefined ? (patch.mealId ? Number(patch.mealId) : null) : existing.mealId;
    const nextProcessedAt =
      nextStatus === 'processed'
        ? existing.processedAt || new Date().toISOString()
        : null;

    db.prepare(`
      UPDATE photo_inbox
      SET taken_date = ?, note = ?, status = ?, meal_id = ?, processed_at = ?
      WHERE id = ?
    `).run(nextDate, nextNote, nextStatus, nextMealId, nextProcessedAt, existing.id);
    return getInboxPhotoById(existing.id);
  }

  function deleteInboxPhoto(id) {
    const existing = getInboxPhotoById(id);
    if (!existing) return { deleted: false, filename: '' };
    db.prepare('DELETE FROM photo_inbox WHERE id = ?').run(existing.id);
    return { deleted: true, filename: existing.filename };
  }

  function listMeals(limit = 50) {
    const meals = db
      .prepare('SELECT * FROM meals ORDER BY meal_date DESC, id DESC LIMIT ?')
      .all(Number(limit) || 50);

    const dishStmt = db.prepare(`
      SELECT d.* FROM dishes d
      INNER JOIN meal_dishes md ON md.dish_id = d.id
      WHERE md.meal_id = ?
      ORDER BY d.id ASC
    `);

    return meals.map((m) => ({
      id: m.id,
      mealDate: m.meal_date,
      mealSlot: m.meal_slot,
      imagePath: m.image_path || '',
      notes: m.notes || '',
      createdAt: m.created_at,
      dishes: dishStmt.all(m.id).map(hydrateDish),
    }));
  }

  function deleteMeal(id) {
    const row = db.prepare('SELECT image_path FROM meals WHERE id = ?').get(Number(id));
    const info = db.prepare('DELETE FROM meals WHERE id = ?').run(Number(id));
    return { deleted: info.changes > 0, imagePath: row ? row.image_path : '' };
  }

  function listDedupOverview() {
    const allDishes = listDishes({ sort: 'most_cooked' });
    const mealStmt = db.prepare(`
      SELECT m.id, m.meal_date, m.meal_slot, m.image_path, m.notes
      FROM meals m
      INNER JOIN meal_dishes md ON md.meal_id = m.id
      WHERE md.dish_id = ?
      ORDER BY m.meal_date DESC, m.id DESC
    `);

    const mergedGroups = [];
    for (const d of allDishes) {
      const occ = mealStmt.all(d.id).map((m) => ({
        mealId: m.id,
        mealDate: m.meal_date,
        mealSlot: m.meal_slot,
        imagePath: m.image_path || '',
        notes: m.notes || '',
      }));
      if (occ.length >= 2 || d.timesCooked >= 2) {
        mergedGroups.push({
          dish: d,
          occurrenceCount: Math.max(occ.length, d.timesCooked),
          occurrences: occ,
        });
      }
    }

    const logs = db
      .prepare('SELECT * FROM dedup_logs ORDER BY id DESC LIMIT 100')
      .all()
      .map((r) => ({
        id: r.id,
        sourceName: r.source_name,
        targetDishId: r.target_dish_id,
        targetDishName: r.target_dish_name,
        mealId: r.meal_id,
        mealDate: r.meal_date,
        mealPhoto: r.meal_photo,
        reason: r.reason,
        status: r.status,
        restoredDishId: r.restored_dish_id,
        createdAt: r.created_at,
      }));

    const totalDedupSaves = mergedGroups.reduce((sum, g) => sum + Math.max(0, g.occurrenceCount - 1), 0);
    return {
      totalGroups: mergedGroups.length,
      totalDedupSaves,
      mergedGroups,
      logs,
    };
  }

  function splitMergedOccurrence(input) {
    const sourceDishId = Number(input.sourceDishId);
    const mealId = input.mealId ? Number(input.mealId) : null;
    const newName = String(input.newName || '').trim();
    if (!sourceDishId || !newName) {
      throw new Error('请填写要拆分恢复的新菜名');
    }
    const source = getDishById(sourceDishId);
    if (!source) throw new Error('原菜品不存在');

    const mealRow = mealId ? db.prepare('SELECT * FROM meals WHERE id = ?').get(mealId) : null;
    const effectiveDate = mealRow ? mealRow.meal_date : formatDateOffset(0);
    const effectiveCover = String(input.coverImage || '').trim() || (mealRow ? mealRow.image_path || '' : '');

    const newDish = createDish({
      name: newName,
      category: input.category || source.category,
      effort: input.effort || source.effort,
      mainIngredients: Array.isArray(input.mainIngredients) ? input.mainIngredients : [],
      seasonings: Array.isArray(input.seasonings) ? input.seasonings : [],
      tags: Array.isArray(input.tags) ? input.tags : [],
      notes: String(input.notes || `从「${source.name}」的去重记录中拆分恢复`).trim(),
      coverImage: effectiveCover,
      timesCooked: 1,
      lastCookedAt: effectiveDate,
    });

    if (mealId) {
      db.prepare('DELETE FROM meal_dishes WHERE meal_id = ? AND dish_id = ?').run(mealId, sourceDishId);
      db.prepare('INSERT OR IGNORE INTO meal_dishes (meal_id, dish_id) VALUES (?, ?)').run(mealId, newDish.id);
    }

    // Recompute times_cooked & last_cooked_at for source dish cleanly
    const remainingMeals = db
      .prepare(`
        SELECT m.meal_date FROM meals m
        INNER JOIN meal_dishes md ON md.meal_id = m.id
        WHERE md.dish_id = ?
        ORDER BY m.meal_date DESC
      `)
      .all(sourceDishId);
    const nextCount = Math.max(1, remainingMeals.length || source.timesCooked - 1);
    const nextLast = remainingMeals[0] ? remainingMeals[0].meal_date : source.lastCookedAt;
    const updatedSource = updateDish(sourceDishId, {
      timesCooked: nextCount,
      lastCookedAt: nextLast,
    });

    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO dedup_logs (
        source_name, target_dish_id, target_dish_name, meal_id, meal_date, meal_photo, reason, status, restored_dish_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'restored', ?, ?)
    `).run(
      newDish.name,
      sourceDishId,
      source.name,
      mealId,
      effectiveDate,
      mealRow ? mealRow.image_path || '' : '',
      `已从「${source.name}」拆出恢复为独立菜品`,
      newDish.id,
      now
    );

    return { newDish, updatedSource };
  }

  function exportAllData() {
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      dishes: listDishes(),
      meals: listMeals(500),
    };
  }

  function importDishesData(payload) {
    const list = Array.isArray(payload?.dishes) ? payload.dishes : [];
    let created = 0;
    let updated = 0;
    for (const d of list) {
      if (!d || !d.name) continue;
      const match = findMatchingDish(d.name, d.aliases);
      if (match) {
        updateDish(match.dish.id, {
          aliases: sanitizeStringArray([...match.dish.aliases, ...(d.aliases || [])]),
          mainIngredients: sanitizeStringArray([...match.dish.mainIngredients, ...(d.mainIngredients || [])]),
          seasonings: sanitizeStringArray([...match.dish.seasonings, ...(d.seasonings || [])]),
          tags: sanitizeStringArray([...match.dish.tags, ...(d.tags || [])]),
          notes: d.notes || match.dish.notes,
        });
        updated++;
      } else {
        createDish(d);
        created++;
      }
    }
    return { created, updated };
  }

  return {
    db,
    CATEGORIES,
    EFFORTS,
    normalizeDishName,
    getSetting,
    setSetting,
    deleteSetting,
    listDishes,
    getDishById,
    findMatchingDish,
    createDish,
    updateDish,
    deleteDish,
    clearDemoDishes,
    commitMealWithDishes,
    recordCookedMeal,
    listMeals,
    deleteMeal,
    listDedupOverview,
    splitMergedOccurrence,
    addInboxPhoto,
    getInboxPhotoById,
    listInboxPhotos,
    updateInboxPhoto,
    deleteInboxPhoto,
    exportAllData,
    importDishesData,
  };
}

module.exports = {
  CATEGORIES,
  EFFORTS,
  normalizeDishName,
  sanitizeCategory,
  sanitizeEffort,
  sanitizeStringArray,
  createDatabase,
};

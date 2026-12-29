(() => {
  // Independent smart presets & defaults for Single Meal vs Full Day (grocery-friendly!)
  const MODE_CONFIG = {
    meal: {
      title: '随机一餐',
      rollLabel: '随机配一桌',
      cookLabel: '就吃这顿',
      cookedLabel: '已打卡',
      customSectionLabel: '自定义本餐荤素道数',
      defaultPreset: '2m1v',
      defaultCustom: { 大荤: 1, 小荤: 1, 素菜: 1, 汤羹: 0, 凉菜: 0, 主食: 0 },
      headlines: ['这一桌，怎么样？', '这顿就吃这几道', '自家厨房，开饭啦', '荤素刚刚好'],
      presets: {
        '2m1v': {
          btn: '2荤1素',
          label: '本餐 · 2荤 1素',
          slots: [{ group: '荤菜', count: 2 }, { group: '素菜', count: 1 }],
        },
        '1m1v1s': {
          btn: '1荤1素1汤',
          label: '本餐 · 1荤 1素 1汤',
          slots: [{ group: '荤菜', count: 1 }, { group: '素菜', count: 1 }, { group: '汤羹', count: 1 }],
        },
        feast6: {
          btn: '🎉大餐',
          label: '本餐大餐 · 3荤 2素 1汤',
          slots: [{ group: '大荤', count: 2 }, { group: '小荤', count: 1 }, { group: '素菜', count: 2 }, { group: '汤羹', count: 1 }],
        },
      },
    },
    day: {
      title: '随机全天',
      rollLabel: '随机配全天',
      cookLabel: '打卡全天',
      cookedLabel: '今日已打卡',
      customSectionLabel: '自定义全天荤素总道数（全天不重样）',
      defaultPreset: '4m2v',
      defaultCustom: { 大荤: 2, 小荤: 2, 素菜: 2, 汤羹: 0, 凉菜: 0, 主食: 0 },
      headlines: ['全天菜单，一次买齐', '今天两餐不重样', '一整天吃这几道', '买菜省心全天搭配'],
      presets: {
        '4m2v': {
          btn: '每餐2荤1素',
          label: '全天 · 午2荤1素 + 晚2荤1素',
          lunchSlots: [{ group: '荤菜', count: 2 }, { group: '素菜', count: 1 }],
          dinnerSlots: [{ group: '荤菜', count: 2 }, { group: '素菜', count: 1 }],
        },
        '2m2v2s': {
          btn: '各1荤1素1汤',
          label: '全天 · 午1荤1素1汤 + 晚1荤1素1汤',
          lunchSlots: [{ group: '荤菜', count: 1 }, { group: '素菜', count: 1 }, { group: '汤羹', count: 1 }],
          dinnerSlots: [{ group: '荤菜', count: 1 }, { group: '素菜', count: 1 }, { group: '汤羹', count: 1 }],
        },
        dayfeast: {
          btn: '🎉全天大餐',
          label: '全天大餐 · 午2荤1素1汤 + 晚2荤1素1汤',
          lunchSlots: [{ group: '荤菜', count: 2 }, { group: '素菜', count: 1 }, { group: '汤羹', count: 1 }],
          dinnerSlots: [{ group: '荤菜', count: 2 }, { group: '素菜', count: 1 }, { group: '汤羹', count: 1 }],
        },
      },
    },
  };

  function getDateOffsetIso(daysOffset = 0) {
    const d = new Date();
    d.setDate(d.getDate() + daysOffset);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function loadSavedPage() {
    try {
      const p = localStorage.getItem('home_menu_last_page');
      if (p === 'random' || p === 'pick') return p;
    } catch (_) {}
    return 'random';
  }

  const state = {
    page: loadSavedPage(), // 'random' (left) | 'pick' (right) — remembers user's preference!
    mode: 'meal', // 'meal' (一餐) | 'day' (全天)
    planDate: getDateOffsetIso(1), // Default to TOMORROW (plan today, eat tomorrow!)
    dragEnabled: false, // Default OFF so zero accidental drag!
    dishes: [],
    modeSettings: {
      meal: {
        preset: '2m1v',
        customCounts: { 大荤: 1, 小荤: 1, 素菜: 1, 汤羹: 0, 凉菜: 0, 主食: 0 },
      },
      day: {
        preset: '4m2v',
        customCounts: { 大荤: 2, 小荤: 2, 素菜: 2, 汤羹: 0, 凉菜: 0, 主食: 0 },
      },
    },
    effort: '全部',
    avoidDays: 0,
    menusByMode: { meal: [], day: [] },
    cookedByMode: { meal: false, day: false },
    savedMenuKey: '',
    isRolling: false,
    detailTargetIdx: null,
    pickerTargetIdx: null, // number for replace, 'append' for quick-add, 'multi' legacy
    pickerMealTab: 'lunch',
    pickerDraft: { meal: [], lunch: [], dinner: [] },
    pickerCat: '全部',
    pickerQuery: '',
    wallCat: '全部',
    wallQuery: '',
    wallMealTarget: 'lunch',
    quickAddMeal: 'dinner',
    suppressClickUntil: 0,
    lastPosterBlob: null,
    lastPosterDataUrl: '',
  };

  const $ = (id) => document.getElementById(id);

  function curCfg() {
    return MODE_CONFIG[state.mode];
  }

  function curSet() {
    return state.modeSettings[state.mode];
  }

  function curMenu() {
    return state.menusByMode[state.mode];
  }

  function setCurMenu(list) {
    state.menusByMode[state.mode] = list;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(msg) {
    const root = $('toast-root');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, 2200);
  }

  function getTodayIso() {
    return getDateOffsetIso(0);
  }

  function formatDateHuman(iso) {
    if (!iso) return '';
    const d = new Date(`${iso}T00:00:00`);
    if (Number.isNaN(d.getTime())) return iso;
    const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    return `${d.getMonth() + 1}月${d.getDate()}日 ${weekdays[d.getDay()]}`;
  }

  function getPlanDateTag(iso = state.planDate) {
    if (iso === getDateOffsetIso(0)) return '今天';
    if (iso === getDateOffsetIso(1)) return '明天';
    if (iso === getDateOffsetIso(2)) return '后天';
    return '';
  }

  function formatPlanDatePill(iso = state.planDate) {
    const tag = getPlanDateTag(iso);
    const human = formatDateHuman(iso);
    return tag ? `${tag} · ${human}` : human;
  }

  function formatPlanDatePrefix(iso = state.planDate) {
    if (iso === getDateOffsetIso(0)) return '今日';
    if (iso === getDateOffsetIso(1)) return '明日';
    if (iso === getDateOffsetIso(2)) return '后天';
    const d = new Date(`${iso}T00:00:00`);
    return Number.isNaN(d.getTime()) ? iso : `${d.getMonth() + 1}月${d.getDate()}日`;
  }

  function formatRelativeDate(dateStr) {
    if (!dateStr) return '尚未打卡';
    const todayIso = getTodayIso();
    if (dateStr === todayIso) return '今天吃过';
    if (dateStr === getDateOffsetIso(1)) return '已排明天吃';
    const d1 = new Date(`${todayIso}T00:00:00`);
    const d2 = new Date(`${dateStr}T00:00:00`);
    const diff = Math.round((d1 - d2) / (24 * 60 * 60 * 1000));
    if (Number.isNaN(diff)) return dateStr;
    if (diff < 0) return `已排 ${dateStr.slice(5)} 吃`;
    if (diff === 1) return '昨天吃过';
    if (diff > 1 && diff <= 30) return `${diff}天前吃过`;
    if (diff > 30) return '很久没吃';
    return dateStr;
  }

  function isHeartyDish(dish) {
    return dish.effort === '耗时' || (Array.isArray(dish.tags) && dish.tags.includes('硬菜'));
  }

  function coverSrc(dish) {
    return dish && dish.coverImage ? `/uploads/${encodeURIComponent(dish.coverImage)}` : '';
  }

  function preDecodeUrl(url) {
    if (!url) return Promise.resolve();
    const im = new Image();
    im.src = url;
    if (typeof im.decode === 'function') {
      return im.decode().catch(() => {});
    }
    return new Promise((resolve) => {
      im.onload = resolve;
      im.onerror = resolve;
    });
  }

  // Returns [{ group, mealPart: 'lunch'|'dinner'|null }]
  function getActiveSlotPlan() {
    const cfg = curCfg();
    const set = curSet();
    if (state.mode === 'meal') {
      const slots =
        set.preset !== 'custom' && cfg.presets[set.preset]
          ? cfg.presets[set.preset].slots
          : Object.entries(set.customCounts)
              .filter(([, c]) => c > 0)
              .map(([group, count]) => ({ group, count }));
      const finalSlots = slots.length ? slots : cfg.presets[cfg.defaultPreset].slots;
      const plan = [];
      for (const s of finalSlots) {
        for (let i = 0; i < s.count; i++) plan.push({ group: s.group, mealPart: null });
      }
      return plan;
    }

    // Full-day mode: explicitly balanced into 'lunch' & 'dinner'
    if (set.preset !== 'custom' && cfg.presets[set.preset]) {
      const p = cfg.presets[set.preset];
      const plan = [];
      for (const s of p.lunchSlots) {
        for (let i = 0; i < s.count; i++) plan.push({ group: s.group, mealPart: 'lunch' });
      }
      for (const s of p.dinnerSlots) {
        for (let i = 0; i < s.count; i++) plan.push({ group: s.group, mealPart: 'dinner' });
      }
      return plan;
    }

    // Custom full-day counts: distribute each category evenly round-robin between lunch & dinner
    const lunch = [];
    const dinner = [];
    let toggle = 0;
    for (const [group, count] of Object.entries(set.customCounts)) {
      for (let i = 0; i < count; i++) {
        if (toggle % 2 === 0) lunch.push({ group, mealPart: 'lunch' });
        else dinner.push({ group, mealPart: 'dinner' });
        toggle++;
      }
    }
    if (!lunch.length && !dinner.length) {
      const p = cfg.presets[cfg.defaultPreset];
      return [
        ...p.lunchSlots.flatMap((s) => Array.from({ length: s.count }, () => ({ group: s.group, mealPart: 'lunch' }))),
        ...p.dinnerSlots.flatMap((s) => Array.from({ length: s.count }, () => ({ group: s.group, mealPart: 'dinner' }))),
      ];
    }
    return [...lunch, ...dinner];
  }

  function getComboLabel() {
    const cfg = curCfg();
    const set = curSet();
    if (set.preset !== 'custom' && cfg.presets[set.preset]) {
      return cfg.presets[set.preset].label;
    }
    const parts = [];
    for (const [cat, count] of Object.entries(set.customCounts)) {
      if (count > 0) parts.push(`${count}${cat}`);
    }
    const prefix = state.mode === 'day' ? '全天 · ' : '本餐 · ';
    return prefix + (parts.length ? parts.join(' ') : '自定义');
  }

  function renderDockPresets() {
    const cfg = curCfg();
    const set = curSet();
    const container = $('preset-pills');
    const html = [
      ...Object.entries(cfg.presets).map(
        ([k, v]) =>
          `<button type="button" class="dock-pill ${set.preset === k ? 'active' : ''}" data-preset="${k}">${escapeHtml(v.btn)}</button>`
      ),
      `<button type="button" class="dock-pill ${set.preset === 'custom' ? 'active' : ''}" data-preset="custom">参数⚙️</button>`,
    ].join('');
    container.innerHTML = html;
  }

  function renderActiveFilterChips() {
    const box = $('active-filter-inline');
    if (!box) return;
    const chips = [];
    if (state.effort === '快手') chips.push('⚡快手');
    if (state.effort === '硬菜') chips.push('🔥硬菜');
    if (state.avoidDays > 0) chips.push(`避${state.avoidDays}天`);
    box.textContent = chips.length ? ` · ${chips.join(' ')}` : '';
  }

  function getCurrentMenuSignature() {
    const ids = curMenu()
      .map((x) => x.dish.id)
      .sort((a, b) => a - b)
      .join(',');
    return `${state.planDate}|${state.mode}|${ids}`;
  }

  function setCookedUi(isCooked) {
    state.cookedByMode[state.mode] = isCooked;
    const isSaved = isCooked && state.savedMenuKey === getCurrentMenuSignature();
    const btn = $('btn-poster');
    const lbl = $('btn-poster-label');
    if (btn) btn.classList.toggle('is-saved', isSaved);
    if (lbl) lbl.textContent = isSaved ? '已存海报 ✓' : '出海报';
    const pickLbl = $('btn-pick-poster-label');
    if (pickLbl) pickLbl.textContent = isSaved ? '已存海报 ✓' : '直接出海报';
  }

  function syncDragToggleUi() {
    const btn = $('btn-drag-toggle');
    const lbl = $('drag-toggle-label');
    const stage = $('menu-stage');
    if (btn) {
      btn.classList.toggle('is-active', state.dragEnabled);
      btn.setAttribute('aria-pressed', state.dragEnabled ? 'true' : 'false');
    }
    if (lbl) lbl.textContent = state.dragEnabled ? '拖动中' : '拖动:关';
    if (stage) stage.classList.toggle('drag-enabled', state.dragEnabled);
  }

  function syncPlanDateUi() {
    const lbl = $('plan-date-label');
    if (lbl) lbl.textContent = formatPlanDatePill(state.planDate);
    const inp = $('plan-date-input');
    if (inp) inp.value = state.planDate;
    document.querySelectorAll('[data-date-offset]').forEach((b) => {
      const target = getDateOffsetIso(Number(b.dataset.dateOffset));
      b.classList.toggle('active-date-chip', target === state.planDate);
    });
  }

  function syncPageVisibility() {
    const isPick = state.page === 'pick';
    document.querySelectorAll('#page-switch .mode-switch-btn').forEach((b) => {
      const active = b.dataset.page === state.page;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    $('page-random').classList.toggle('hidden', isPick);
    $('dock-random').classList.toggle('hidden', isPick);
    $('page-pick').classList.toggle('hidden', !isPick);
    $('dock-pick').classList.toggle('hidden', !isPick);

    if (isPick) {
      $('viewport-shell').classList.remove('allow-scroll');
      renderPickWall();
    } else {
      updateScrollAllowance();
    }
  }

  function syncUiState() {
    const cfg = curCfg();
    const set = curSet();

    // Sync both compact [一餐 | 全天] scope switches across Random & Self-Pick pages
    document.querySelectorAll('[data-scope-switch] .scope-pill').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === state.mode);
    });

    // Dock presets & hero button label
    renderDockPresets();
    document.querySelector('.hero-roll-label').textContent = cfg.rollLabel;

    // Prefs sheet steppers & labels
    $('custom-section-label').textContent = cfg.customSectionLabel;
    document.querySelectorAll('#custom-panel .glass-stepper').forEach((el) => {
      const cat = el.dataset.cat;
      el.querySelector('.step-num').textContent = String(set.customCounts[cat] || 0);
    });
    const total = Object.values(set.customCounts).reduce((a, b) => a + b, 0);
    $('custom-total-badge').textContent = `共 ${total} 道`;

    document.querySelectorAll('#effort-segs .apple-seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.effort === state.effort);
    });
    document.querySelectorAll('#avoid-segs .apple-seg-btn').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.avoid) === state.avoidDays);
    });

    $('combo-label').textContent = getComboLabel();
    syncPlanDateUi();
    syncDragToggleUi();
    setCookedUi(state.cookedByMode[state.mode]);
    renderActiveFilterChips();
    syncPageVisibility();

    // Show "⇅ 午晚对调" button ONLY in full-day mode when both meals exist
    const swapBtn = $('btn-swap-meals');
    if (swapBtn) {
      const list = curMenu();
      const hasLunch = list.some((x) => x.mealPart !== 'dinner');
      const hasDinner = list.some((x) => x.mealPart === 'dinner');
      swapBtn.classList.toggle('hidden', state.mode !== 'day' || !hasLunch || !hasDinner);
    }
  }

  function renderNotices(notices) {
    const box = $('roll-notices');
    if (!notices || !notices.length) {
      box.classList.add('hidden');
      box.textContent = '';
      return;
    }
    box.textContent = notices.join(' · ');
    box.classList.remove('hidden');
  }

  async function api(path, options = {}) {
    const res = await fetch(path, {
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
    return data;
  }

  function buildCardHtml(entry, idx, totalCount = curMenu().length) {
    const d = entry.dish;
    const src = coverSrc(d);
    const hearty = isHeartyDish(d);
    const rel = formatRelativeDate(d.lastCookedAt);
    const canRemove = totalCount > 1;
    return `
      <div class="plate-frame" data-action="detail" data-idx="${idx}" role="button" tabindex="0" aria-label="查看${escapeHtml(d.name)}详情">
        ${
          src
            ? `<img class="plate-img" src="${src}" alt="${escapeHtml(d.name)}" decoding="async" draggable="false" />`
            : `<div class="plate-fallback">${escapeHtml(d.name.slice(0, 2))}</div>`
        }
        <span class="float-tag tag-${escapeHtml(d.category)}">${escapeHtml(d.category)}${hearty ? ' · 硬菜' : ''}</span>
        ${entry.locked ? '<span class="float-lock-pill">已锁</span>' : ''}
        ${
          canRemove
            ? `<button type="button" class="card-remove-btn" data-action="remove" data-idx="${idx}" aria-label="移除${escapeHtml(d.name)}" title="去掉这道菜">✕</button>`
            : ''
        }
      </div>

      <div class="card-meta-wrap">
        <div class="card-body">
          <h2 class="card-dish-name" data-action="detail" data-idx="${idx}">${escapeHtml(d.name)}</h2>
          <p class="card-sub">
            <span>${escapeHtml(rel)}</span>
            <span>·</span>
            <span>做过 ${d.timesCooked || 1} 次</span>
          </p>
        </div>

        <div class="card-controls">
          <button type="button" class="glass-mini-btn ${entry.locked ? 'active-lock' : ''}" data-action="lock" data-idx="${idx}" title="${entry.locked ? '取消锁定' : '锁住这道菜'}">
            <span>${entry.locked ? '🔒' : '🔓'}</span><span class="btn-txt">${entry.locked ? '已锁' : '锁住'}</span>
          </button>
          <button type="button" class="glass-mini-btn" data-action="reroll" data-idx="${idx}" title="单换这道菜">
            <span>🔄</span><span class="btn-txt">换菜</span>
          </button>
        </div>
      </div>
    `;
  }

  function summarizePart(entries) {
    let meat = 0;
    let veg = 0;
    let soup = 0;
    let other = 0;
    entries.forEach((e) => {
      const c = e.dish.category;
      if (c === '大荤' || c === '小荤') meat++;
      else if (c === '素菜') veg++;
      else if (c === '汤羹') soup++;
      else other++;
    });
    const parts = [];
    if (meat) parts.push(`${meat}荤`);
    if (veg) parts.push(`${veg}素`);
    if (soup) parts.push(`${soup}汤`);
    if (other) parts.push(`${other}其他`);
    return parts.join(' ');
  }

  function updateScrollAllowance() {
    const shell = $('viewport-shell');
    if (state.page === 'pick') {
      shell.classList.remove('allow-scroll');
      return;
    }
    const items = curMenu();
    const len = items.length;
    const isDayGrouped = state.mode === 'day' && items.some((x) => x.mealPart === 'lunch' || x.mealPart === 'dinner');
    const vw = window.innerWidth;
    let needsScroll = false;
    if (isDayGrouped) {
      const lunchCount = items.filter((x) => x.mealPart !== 'dinner').length;
      const dinnerCount = items.filter((x) => x.mealPart === 'dinner').length;
      if (vw <= 640) needsScroll = lunchCount > 3 || dinnerCount > 3 || len > 6;
      else needsScroll = lunchCount > 4 || dinnerCount > 4 || len > 8;
    } else {
      if (vw <= 640) needsScroll = len > 6;
      else if (vw <= 960) needsScroll = len > 6;
      else needsScroll = len > 8;
    }
    shell.classList.toggle('allow-scroll', needsScroll);
  }

  function captureCardRects() {
    const map = new Map();
    document.querySelectorAll('#menu-stage .glass-card[data-dish-id]').forEach((el) => {
      map.set(el.dataset.dishId, el.getBoundingClientRect());
    });
    return map;
  }

  function playFlip(beforeRects, { duration = 280, stagger = 0, skipDishId = null } = {}) {
    if (!beforeRects || !beforeRects.size) return;
    const cards = [...document.querySelectorAll('#menu-stage .glass-card[data-dish-id]')];
    const moving = [];
    cards.forEach((el, i) => {
      const id = el.dataset.dishId;
      if (skipDishId && String(skipDishId) === id) return;
      const before = beforeRects.get(id);
      if (!before) return;
      const after = el.getBoundingClientRect();
      const dx = before.left - after.left;
      const dy = before.top - after.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      el.style.transition = 'none';
      el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      moving.push({ el, delay: i * stagger });
    });
    if (!moving.length) return;
    // Force single layout flush
    void document.body.offsetHeight;
    moving.forEach(({ el, delay }) => {
      el.style.transition = `transform ${duration}ms cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms`;
      el.style.transform = 'translate3d(0, 0, 0)';
      const clear = () => {
        el.style.transition = '';
        el.style.transform = '';
      };
      el.addEventListener('transitionend', clear, { once: true });
      setTimeout(clear, duration + delay + 80);
    });
  }

  function renderMenuStage({ animateIndices = null, dragPlaceholderId = null } = {}) {
    const stage = $('menu-stage');
    const items = curMenu();

    if (!items.length) {
      stage.className = 'plate-gallery';
      updateScrollAllowance();
      stage.innerHTML = '<div class="stage-placeholder">菜谱库暂时还没有菜品，去右上角「后台」录入吧。</div>';
      return;
    }

    const len = items.length;
    const isDayGrouped = state.mode === 'day' && items.some((x) => x.mealPart === 'lunch' || x.mealPart === 'dinner');
    updateScrollAllowance();

    if (isDayGrouped) {
      stage.className = `plate-gallery day-gallery${state.dragEnabled ? ' drag-enabled' : ''}`;
      const lunchPairs = items.map((entry, idx) => ({ entry, idx })).filter((x) => x.entry.mealPart !== 'dinner');
      const dinnerPairs = items.map((entry, idx) => ({ entry, idx })).filter((x) => x.entry.mealPart === 'dinner');

      const buildBand = (icon, title, tone, mealKey, pairs) => {
        if (!pairs.length) return '';
        const colCls =
          pairs.length === 1 ? 'cols-1' : pairs.length === 2 ? 'cols-2' : pairs.length >= 4 ? 'cols-4' : 'cols-3';
        const summary = summarizePart(pairs.map((p) => p.entry));
        const cardsHtml = pairs
          .map(({ entry, idx }) => {
            const shouldAnim = animateIndices ? animateIndices.includes(idx) : false;
            const animCls = shouldAnim && !entry.locked ? ' roll-in' : '';
            const phCls = dragPlaceholderId && String(entry.dish.id) === String(dragPlaceholderId) ? ' is-drag-placeholder' : '';
            const delay = shouldAnim && !entry.locked ? ` style="animation-delay:${idx * 34}ms"` : '';
            return `<article class="glass-card${entry.locked ? ' is-locked' : ''}${animCls}${phCls}" data-idx="${idx}" data-dish-id="${entry.dish.id}"${delay}>${buildCardHtml(entry, idx, len)}</article>`;
          })
          .join('');
        return `
          <div class="day-meal-band tone-${tone}" data-meal-part="${mealKey}">
            <div class="day-band-rail">
              <span class="day-rail-icon" aria-hidden="true">${icon}</span>
              <span class="day-rail-title">${title}</span>
              <span class="day-rail-sub">${escapeHtml(summary)}</span>
            </div>
            <div class="day-band-cards ${colCls}">${cardsHtml}</div>
          </div>
        `;
      };

      stage.innerHTML =
        buildBand('☀️', '午餐', 'lunch', 'lunch', lunchPairs) +
        buildBand('🌙', '晚餐', 'dinner', 'dinner', dinnerPairs);

      const swapBtn = $('btn-swap-meals');
      if (swapBtn) swapBtn.classList.toggle('hidden', !lunchPairs.length || !dinnerPairs.length);
      return;
    }

    const swapBtn = $('btn-swap-meals');
    if (swapBtn) swapBtn.classList.add('hidden');

    const countClass =
      len === 1
        ? 'count-1'
        : len === 2
        ? 'count-2'
        : len === 3
        ? 'count-3'
        : len === 4
        ? 'count-4'
        : len === 5
        ? 'feast-gallery feast-5'
        : len === 6
        ? 'feast-gallery feast-6'
        : len === 7
        ? 'feast-gallery feast-7'
        : len === 8
        ? 'feast-gallery feast-8'
        : 'feast-gallery feast-more';
    stage.className = `plate-gallery ${countClass}${state.dragEnabled ? ' drag-enabled' : ''}`;

    const existingCards = stage.querySelectorAll(':scope > .glass-card');
    const canReuse = existingCards.length === len;
    if (!canReuse) stage.innerHTML = '';

    items.forEach((entry, idx) => {
      const shouldAnim = animateIndices ? animateIndices.includes(idx) : false;
      const isPh = dragPlaceholderId && String(entry.dish.id) === String(dragPlaceholderId);
      let card;
      if (canReuse) {
        card = existingCards[idx];
        card.className = 'glass-card' + (entry.locked ? ' is-locked' : '') + (isPh ? ' is-drag-placeholder' : '');
        card.dataset.idx = String(idx);
        card.dataset.dishId = String(entry.dish.id);
        card.innerHTML = buildCardHtml(entry, idx, len);
      } else {
        card = document.createElement('article');
        card.className = 'glass-card' + (entry.locked ? ' is-locked' : '') + (isPh ? ' is-drag-placeholder' : '');
        card.dataset.idx = String(idx);
        card.dataset.dishId = String(entry.dish.id);
        card.innerHTML = buildCardHtml(entry, idx, len);
        stage.appendChild(card);
      }

      if (shouldAnim && !entry.locked) {
        card.style.animationDelay = `${idx * 36}ms`;
        void card.offsetWidth;
        card.classList.add('roll-in');
      } else {
        card.style.animationDelay = '0ms';
      }
    });
  }

  async function rollMenu(preserveLocked = true, withAnim = true) {
    if (state.isRolling) return;
    state.isRolling = true;

    const rollBtn = $('btn-roll');
    rollBtn.classList.remove('spinning');
    void rollBtn.offsetWidth;
    rollBtn.classList.add('spinning');

    const plan = getActiveSlotPlan();
    const lockedEntries = preserveLocked ? curMenu().filter((x) => x.locked) : [];

    // Match locked entries to exact plan slots (preserving lunch/dinner assignment!)
    const filled = new Array(plan.length).fill(null);
    const usedLocked = new Set();

    // Pass 1: match same mealPart + compatible category
    lockedEntries.forEach((entry, li) => {
      const idx = plan.findIndex(
        (slot, si) =>
          !filled[si] &&
          (slot.mealPart === entry.mealPart || !slot.mealPart) &&
          (slot.group === '任意' ||
            slot.group === entry.slotGroup ||
            slot.group === entry.dish.category ||
            (slot.group === '荤菜' && (entry.dish.category === '大荤' || entry.dish.category === '小荤')))
      );
      if (idx >= 0) {
        filled[idx] = { ...entry, mealPart: plan[idx].mealPart };
        usedLocked.add(li);
      }
    });
    // Pass 2: place any remaining locked entry in an open slot
    lockedEntries.forEach((entry, li) => {
      if (usedLocked.has(li)) return;
      const idx = plan.findIndex((_, si) => !filled[si]);
      if (idx >= 0) {
        filled[idx] = { ...entry, mealPart: plan[idx].mealPart };
        usedLocked.add(li);
      }
    });

    const openIndices = [];
    const reqSlots = [];
    plan.forEach((slot, si) => {
      if (!filled[si]) {
        openIndices.push(si);
        reqSlots.push({ group: slot.group, count: 1 });
      }
    });
    if (preserveLocked && openIndices.length === 0 && filled.length === plan.length) {
      state.isRolling = false;
      showToast('当前菜品已全部锁定，先解锁想换的菜吧');
      return;
    }
    const excludeIds = filled.filter(Boolean).map((x) => x.dish.id);

    const unlockedEls = withAnim
      ? [...document.querySelectorAll('#menu-stage .glass-card:not(.is-locked)')]
      : [];
    unlockedEls.forEach((c) => {
      c.classList.remove('roll-in');
      c.classList.add('roll-out');
    });

    const minExit = withAnim && unlockedEls.length ? new Promise((r) => setTimeout(r, 140)) : Promise.resolve();

    try {
      const fetchPromise =
        reqSlots.length > 0
          ? api('/api/public/random', {
              method: 'POST',
              body: JSON.stringify({
                slots: reqSlots,
                avoidDays: state.avoidDays,
                targetDate: state.planDate,
                effort: state.effort,
                excludeIds,
              }),
            })
          : Promise.resolve({ items: [], notices: [] });

      const [res] = await Promise.all([fetchPromise, minExit]);
      const returned = res.items || [];
      await Promise.all(returned.map((it) => preDecodeUrl(coverSrc(it.dish))));

      openIndices.forEach((slotIdx, k) => {
        if (returned[k]) {
          filled[slotIdx] = {
            slotGroup: returned[k].slotGroup,
            dish: returned[k].dish,
            mealPart: plan[slotIdx].mealPart,
            locked: false,
          };
        }
      });

      const nextList = filled.filter(Boolean);
      setCurMenu(nextList);
      setCookedUi(false);
      renderNotices(res.notices || []);

      const animIndices = nextList.map((e, i) => (!e.locked ? i : -1)).filter((i) => i >= 0);
      renderMenuStage({ animateIndices: withAnim ? animIndices : null });
      saveSession();
    } catch (err) {
      unlockedEls.forEach((c) => c.classList.remove('roll-out'));
      showToast(err.message || '随机配菜失败');
    } finally {
      state.isRolling = false;
    }
  }

  async function rerollSingle(idx) {
    if (state.isRolling) return;
    const list = curMenu();
    const target = list[idx];
    if (!target) return;
    state.isRolling = true;

    const cardEl = document.querySelector(`#menu-stage .glass-card[data-idx="${idx}"]`);
    if (cardEl) {
      cardEl.classList.remove('roll-in');
      cardEl.classList.add('roll-out');
    }

    const minExit = new Promise((r) => setTimeout(r, 130));
    const excludeIds = list.map((x) => x.dish.id);
    try {
      const [res] = await Promise.all([
        api('/api/public/random', {
          method: 'POST',
          body: JSON.stringify({
            slots: [{ group: target.slotGroup || target.dish.category, count: 1 }],
            avoidDays: state.avoidDays,
            targetDate: state.planDate,
            effort: state.effort,
            excludeIds,
          }),
        }),
        minExit,
      ]);

      if (res.items && res.items[0]) {
        const nextDish = res.items[0].dish;
        await preDecodeUrl(coverSrc(nextDish));
        list[idx] = {
          slotGroup: res.items[0].slotGroup,
          dish: nextDish,
          mealPart: target.mealPart || null,
          locked: false,
        };
        setCookedUi(false);
        renderMenuStage({ animateIndices: [idx] });
        saveSession();
      } else {
        if (cardEl) cardEl.classList.remove('roll-out');
        showToast('同分类里没有其他备选菜了');
      }
    } catch (err) {
      if (cardEl) cardEl.classList.remove('roll-out');
      showToast(err.message || '换菜失败');
    } finally {
      state.isRolling = false;
    }
  }

  async function switchMode(nextMode) {
    if (nextMode !== 'day' && nextMode !== 'meal') return;
    if (nextMode === state.mode) return;
    state.mode = nextMode;
    syncUiState();
    renderNotices([]);

    if (state.page === 'pick') {
      renderPickWall();
      saveSession();
      return;
    }

    if (curMenu().length > 0) {
      const allIdx = curMenu().map((_, i) => i);
      renderMenuStage({ animateIndices: allIdx });
      saveSession();
    } else {
      await rollMenu(false, true);
    }
  }

  async function switchPage(nextPage) {
    if (nextPage !== 'random' && nextPage !== 'pick') return;
    state.page = nextPage;
    try {
      localStorage.setItem('home_menu_last_page', nextPage);
    } catch (_) {}
    syncUiState();

    if (nextPage === 'random') {
      if (curMenu().length > 0) {
        renderMenuStage({ animateIndices: curMenu().map((_, i) => i) });
      } else {
        await rollMenu(false, true);
      }
    } else {
      renderPickWall();
    }
  }

  // ================= Page 2 (Right): Full-Screen Self-Pick Dish Wall =================
  function renderPickWall() {
    const isDay = state.mode === 'day';
    const mealSeg = $('wall-meal-seg');
    if (mealSeg) {
      mealSeg.classList.toggle('hidden', !isDay);
      if (isDay) {
        const list = curMenu();
        const ln = list.filter((x) => x.mealPart !== 'dinner').length;
        const dn = list.filter((x) => x.mealPart === 'dinner').length;
        $('wall-lunch-num').textContent = String(ln);
        $('wall-dinner-num').textContent = String(dn);
        mealSeg.querySelectorAll('.wall-meal-btn').forEach((b) => {
          b.classList.toggle('active', b.dataset.wallMeal === state.wallMealTarget);
        });
      }
    }

    // Category filter pills with live counts
    const cats = ['全部', '荤菜', '大荤', '小荤', '素菜', '汤羹', '主食', '凉菜'];
    const catCount = (c) => {
      if (c === '全部') return state.dishes.length;
      if (c === '荤菜') return state.dishes.filter((d) => d.category === '大荤' || d.category === '小荤').length;
      return state.dishes.filter((d) => d.category === c).length;
    };
    $('wall-cat-pills').innerHTML = cats
      .filter((c) => c === '全部' || catCount(c) > 0)
      .map(
        (c) =>
          `<button type="button" class="wall-cat-btn ${state.wallCat === c ? 'active' : ''}" data-wcat="${c}">${c} (${catCount(c)})</button>`
      )
      .join('');

    const q = state.wallQuery.trim().toLowerCase();
    const filtered = state.dishes.filter((d) => {
      if (state.wallCat === '荤菜') {
        if (d.category !== '大荤' && d.category !== '小荤') return false;
      } else if (state.wallCat !== '全部' && d.category !== state.wallCat) {
        return false;
      }
      if (!q) return true;
      const hay = [d.name, ...(d.mainIngredients || []), ...(d.tags || []), ...(d.aliases || [])]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });

    const cur = curMenu();
    const pickedById = new Map(cur.map((e) => [e.dish.id, e]));
    const grid = $('pick-wall-grid');

    if (!filtered.length) {
      grid.innerHTML =
        '<div style="grid-column:1/-1;text-align:center;padding:48px 20px;color:#8F8378;font-size:14px;">没有找到匹配的菜品</div>';
    } else {
      grid.innerHTML = filtered
        .map((d) => {
          const picked = pickedById.get(d.id);
          const src = coverSrc(d);
          let badge = '';
          if (picked) {
            if (isDay) {
              badge =
                picked.mealPart === 'dinner'
                  ? '<span class="wall-picked-badge badge-dinner">🌙 晚餐</span>'
                  : '<span class="wall-picked-badge badge-lunch">☀️ 午餐</span>';
            } else {
              badge = '<span class="wall-picked-badge">✓ 已选</span>';
            }
          }
          return `
            <button type="button" class="wall-card ${picked ? 'is-selected' : ''}" data-wall-id="${d.id}">
              <div class="wall-photo">
                ${src ? `<img src="${src}" alt="${escapeHtml(d.name)}" loading="lazy" decoding="async" />` : ''}
                <span class="wall-cat-badge">${escapeHtml(d.category)}</span>
                ${badge}
              </div>
              <div class="wall-card-meta">
                <span class="wall-card-name">${escapeHtml(d.name)}</span>
                <span class="wall-card-sub">${escapeHtml(formatRelativeDate(d.lastCookedAt))} · ${d.timesCooked || 1}次</span>
              </div>
            </button>
          `;
        })
        .join('');
    }

    renderPickTrayDock();
  }

  function renderPickTrayDock() {
    const list = curMenu();
    const n = list.length;
    const isDay = state.mode === 'day';

    const thumbs = $('pick-tray-thumbs');
    const shown = list.slice(0, 6);
    thumbs.innerHTML =
      shown
        .map((e) => {
          const src = coverSrc(e.dish);
          return src ? `<img src="${src}" alt="${escapeHtml(e.dish.name)}" />` : '';
        })
        .join('') + (n > 6 ? `<span class="pick-tray-more">+${n - 6}</span>` : '');

    $('pick-tray-count').textContent = `已选 ${n} 道`;
    if (n === 0) {
      $('pick-tray-summary').textContent = isDay
        ? '先选午餐/晚餐，点击上方菜图直接勾选'
        : '点击上方任意菜图，直接勾选明天想吃的菜';
    } else if (isDay) {
      const lunch = list.filter((x) => x.mealPart !== 'dinner');
      const dinner = list.filter((x) => x.mealPart === 'dinner');
      $('pick-tray-summary').textContent = `☀️午 ${lunch.length} 道 · 🌙晚 ${dinner.length} 道（${summarizePart(list)}）`;
    } else {
      $('pick-tray-summary').textContent = summarizePart(list) || `共 ${n} 道`;
    }

    $('btn-pick-clear').classList.toggle('hidden', n === 0);
    $('btn-pick-poster').disabled = n === 0;
  }

  function toggleWallDish(dishId) {
    const idNum = Number(dishId);
    const dish = state.dishes.find((d) => d.id === idNum);
    if (!dish) return;
    const list = curMenu();
    const isDay = state.mode === 'day';
    const existingIdx = list.findIndex((x) => x.dish.id === idNum);

    if (existingIdx >= 0) {
      if (isDay && list[existingIdx].mealPart !== state.wallMealTarget) {
        // Move cleanly between lunch <-> dinner when tapping while targeting the other meal!
        list[existingIdx].mealPart = state.wallMealTarget;
        list[existingIdx].locked = true;
        const lunch = list.filter((x) => x.mealPart !== 'dinner');
        const dinner = list.filter((x) => x.mealPart === 'dinner');
        setCurMenu([...lunch, ...dinner]);
      } else {
        list.splice(existingIdx, 1);
      }
    } else {
      if (list.length >= 16) {
        showToast('最多可选 16 道菜哦');
        return;
      }
      const newEntry = {
        slotGroup: dish.category,
        dish,
        mealPart: isDay ? state.wallMealTarget : null,
        locked: true,
      };
      if (isDay && state.wallMealTarget === 'lunch') {
        const firstDinner = list.findIndex((x) => x.mealPart === 'dinner');
        list.splice(firstDinner >= 0 ? firstDinner : list.length, 0, newEntry);
      } else {
        list.push(newEntry);
      }
    }

    setCookedUi(false);
    renderPickWall();
    saveSession();
  }

  // ================= Sync Custom Counts, Quick Add (+1), Remove (×), & Swap Meals =================
  function syncCustomCountsFromMenu() {
    const counts = { 大荤: 0, 小荤: 0, 素菜: 0, 汤羹: 0, 凉菜: 0, 主食: 0 };
    for (const entry of curMenu()) {
      const cat = entry.dish.category;
      if (Object.prototype.hasOwnProperty.call(counts, cat)) counts[cat]++;
      else counts['小荤']++;
    }
    curSet().customCounts = counts;
    curSet().preset = 'custom';
    syncUiState();
  }

  function closeQuickAddPopover() {
    const pop = $('quick-add-popover');
    const btn = $('btn-quick-add');
    if (pop) pop.classList.add('hidden');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  function toggleQuickAddPopover() {
    const pop = $('quick-add-popover');
    const btn = $('btn-quick-add');
    const isHidden = pop.classList.contains('hidden');
    if (!isHidden) {
      closeQuickAddPopover();
      return;
    }
    // Auto-default target meal to whichever meal has fewer dishes in Full-Day mode
    const seg = $('quick-add-meal-seg');
    if (state.mode === 'day') {
      const lunchN = curMenu().filter((x) => x.mealPart !== 'dinner').length;
      const dinnerN = curMenu().filter((x) => x.mealPart === 'dinner').length;
      state.quickAddMeal = lunchCountLess(lunchN, dinnerN) ? 'lunch' : 'dinner';
      seg.classList.remove('hidden');
      seg.querySelectorAll('.qa-seg-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.targetMeal === state.quickAddMeal);
      });
    } else {
      seg.classList.add('hidden');
    }
    pop.classList.remove('hidden');
    btn.setAttribute('aria-expanded', 'true');
  }

  function lunchCountLess(lunchN, dinnerN) {
    return lunchN < dinnerN;
  }

  async function quickAddDish(group) {
    closeQuickAddPopover();
    if (state.isRolling) return;
    const list = curMenu();
    if (list.length >= 16) {
      showToast('桌子上已经很丰盛啦（最多 16 道）');
      return;
    }
    if (group === '__pick__') {
      openDishPicker('append');
      return;
    }

    state.isRolling = true;
    try {
      const excludeIds = list.map((x) => x.dish.id);
      const res = await api('/api/public/random', {
        method: 'POST',
        body: JSON.stringify({
          slots: [{ group, count: 1 }],
          avoidDays: state.avoidDays,
          targetDate: state.planDate,
          effort: state.effort,
          excludeIds,
        }),
      });
      if (!res.items || !res.items[0]) {
        showToast('菜库里没有更多不重样的菜啦');
        return;
      }
      const nextDish = res.items[0].dish;
      await preDecodeUrl(coverSrc(nextDish));
      const beforeRects = captureCardRects();
      const targetMeal = state.mode === 'day' ? state.quickAddMeal : null;
      const newEntry = {
        slotGroup: res.items[0].slotGroup || nextDish.category,
        dish: nextDish,
        mealPart: targetMeal,
        locked: false,
      };
      let insertIdx = list.length;
      if (targetMeal === 'lunch') {
        const firstDinner = list.findIndex((x) => x.mealPart === 'dinner');
        insertIdx = firstDinner >= 0 ? firstDinner : list.length;
      }
      list.splice(insertIdx, 0, newEntry);
      setCookedUi(false);
      syncCustomCountsFromMenu();
      renderMenuStage({ animateIndices: [insertIdx] });
      playFlip(beforeRects, { duration: 280 });
      saveSession();
      const mealTag = targetMeal === 'lunch' ? '午餐' : targetMeal === 'dinner' ? '晚餐' : '本桌';
      showToast(`已为${mealTag}加一道「${nextDish.name}」`);
    } catch (err) {
      showToast(err.message || '加菜失败');
    } finally {
      state.isRolling = false;
    }
  }

  function removeDishAt(idx) {
    const list = curMenu();
    if (list.length <= 1 || !list[idx]) {
      showToast('至少保留一道菜哦');
      return;
    }
    const target = list[idx];
    if (state.mode === 'day') {
      const sameMealCount = list.filter((x) => x.mealPart === target.mealPart).length;
      if (sameMealCount <= 1) {
        showToast(`${target.mealPart === 'dinner' ? '晚餐' : '午餐'}至少保留一道菜哦`);
        return;
      }
    }
    const beforeRects = captureCardRects();
    list.splice(idx, 1);
    setCookedUi(false);
    syncCustomCountsFromMenu();
    renderMenuStage();
    playFlip(beforeRects, { duration: 280 });
    saveSession();
    showToast(`已移除「${target.dish.name}」`);
  }

  function swapLunchAndDinner() {
    if (state.mode !== 'day' || state.isRolling) return;
    const list = curMenu();
    const lunch = list.filter((x) => x.mealPart !== 'dinner');
    const dinner = list.filter((x) => x.mealPart === 'dinner');
    if (!lunch.length || !dinner.length) return;

    const beforeRects = captureCardRects();
    const swapped = [
      ...dinner.map((e) => ({ ...e, mealPart: 'lunch' })),
      ...lunch.map((e) => ({ ...e, mealPart: 'dinner' })),
    ];
    setCurMenu(swapped);
    renderMenuStage();
    playFlip(beforeRects, { duration: 480, stagger: 26 });
    saveSession();
    showToast('已将午餐与晚餐整排对调 ⇅');
  }

  // ================= Touch + Mouse Pointer Drag-to-Swap with Live 120fps FLIP 让位! =================
  function setupDragReorder() {
    const stage = $('menu-stage');
    let drag = null;

    function clearHoverBands() {
      stage.querySelectorAll('.day-meal-band.is-drop-hover').forEach((b) => b.classList.remove('is-drop-hover'));
    }

    function onPointerMove(e) {
      if (!drag || e.pointerId !== drag.pointerId) return;
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;

      if (!drag.active) {
        if (Math.hypot(dx, dy) < 11) return;
        drag.active = true;
        state.suppressClickUntil = Date.now() + 450;

        // Build GPU-accelerated lifted ghost clone
        const rect = drag.originRect;
        const ghost = drag.originCard.cloneNode(true);
        ghost.classList.remove('roll-in', 'roll-out', 'is-drag-placeholder');
        ghost.classList.add('drag-ghost-card');
        ghost.style.width = `${rect.width}px`;
        ghost.style.height = `${rect.height}px`;
        ghost.style.transform = `translate3d(${rect.left}px, ${rect.top}px, 0) scale(1.04)`;
        document.body.appendChild(ghost);
        drag.ghost = ghost;
        drag.originCard.classList.add('is-drag-placeholder');
      }

      if (e.cancelable) e.preventDefault();
      drag.curX = e.clientX;
      drag.curY = e.clientY;

      if (!drag.rafId) {
        drag.rafId = requestAnimationFrame(() => {
          if (!drag || !drag.ghost) return;
          drag.rafId = 0;
          const x = drag.curX - drag.offsetX;
          const y = drag.curY - drag.offsetY;
          drag.ghost.style.transform = `translate3d(${x}px, ${y}px, 0) scale(1.045)`;
        });
      }

      // Live hit-test for real-time FLIP 让位 (displacement)!
      const now = performance.now();
      if (now - drag.lastSwapAt < 130) return;

      const hit = document.elementFromPoint(e.clientX, e.clientY);
      const targetCard = hit ? hit.closest('#menu-stage .glass-card') : null;
      clearHoverBands();

      if (targetCard && targetCard.dataset.dishId !== String(drag.dishId)) {
        const targetIdx = Number(targetCard.dataset.idx);
        const list = curMenu();
        if (!Number.isNaN(targetIdx) && list[targetIdx] && list[drag.curIdx]) {
          const beforeRects = captureCardRects();
          const a = list[drag.curIdx];
          const b = list[targetIdx];
          // Swap positions AND mealPart so cross-meal swap exchanges cleanly!
          const mealA = a.mealPart;
          const mealB = b.mealPart;
          list[drag.curIdx] = { ...b, mealPart: mealA };
          list[targetIdx] = { ...a, mealPart: mealB };
          drag.curIdx = targetIdx;
          drag.lastSwapAt = now;
          renderMenuStage({ dragPlaceholderId: drag.dishId });
          playFlip(beforeRects, { duration: 250, skipDishId: drag.dishId });
        }
        return;
      }

      // Highlight opposite meal band when hovering its empty area in Full-Day mode
      const hoverBand = hit ? hit.closest('.day-meal-band') : null;
      const list = curMenu();
      const curEntry = list[drag.curIdx];
      if (hoverBand && curEntry && hoverBand.dataset.mealPart && hoverBand.dataset.mealPart !== curEntry.mealPart) {
        hoverBand.classList.add('is-drop-hover');
        drag.pendingBandMove = hoverBand.dataset.mealPart;
      } else {
        drag.pendingBandMove = null;
      }
    }

    function finishDrag(e) {
      if (!drag || (e && e.pointerId !== drag.pointerId)) return;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);

      const d = drag;
      drag = null;
      if (d.rafId) cancelAnimationFrame(d.rafId);
      clearHoverBands();

      if (!d.active) return;
      state.suppressClickUntil = Date.now() + 350;

      // If dropped over opposite meal band empty space, move card to that meal (if source keeps >=1)
      if (d.pendingBandMove && state.mode === 'day') {
        const list = curMenu();
        const entry = list[d.curIdx];
        if (entry && entry.mealPart !== d.pendingBandMove) {
          const srcCount = list.filter((x) => x.mealPart === entry.mealPart).length;
          if (srcCount > 1) {
            const beforeRects = captureCardRects();
            entry.mealPart = d.pendingBandMove;
            // Keep lunch items grouped before dinner items
            const lunch = list.filter((x) => x.mealPart !== 'dinner');
            const dinner = list.filter((x) => x.mealPart === 'dinner');
            setCurMenu([...lunch, ...dinner]);
            renderMenuStage({ dragPlaceholderId: d.dishId });
            playFlip(beforeRects, { duration: 260, skipDishId: d.dishId });
          }
        }
      }

      const placeholder = stage.querySelector(`.glass-card[data-dish-id="${d.dishId}"]`);
      if (d.ghost && placeholder) {
        const dest = placeholder.getBoundingClientRect();
        d.ghost.style.transition = 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 200ms ease';
        d.ghost.style.transform = `translate3d(${dest.left}px, ${dest.top}px, 0) scale(1)`;
        d.ghost.style.boxShadow = '0 12px 28px rgba(24, 16, 10, 0.14)';
        const cleanup = () => {
          if (d.ghost) d.ghost.remove();
          const ph = stage.querySelector(`.glass-card[data-dish-id="${d.dishId}"]`);
          if (ph) ph.classList.remove('is-drag-placeholder');
        };
        setTimeout(cleanup, 210);
      } else {
        if (d.ghost) d.ghost.remove();
        if (placeholder) placeholder.classList.remove('is-drag-placeholder');
      }

      saveSession();
    }

    stage.addEventListener('pointerdown', (e) => {
      if (!state.dragEnabled) return; // Drag toggle is OFF by default -> ZERO accidental drags!
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (state.isRolling || curMenu().length <= 1) return;
      // Ignore interactive micro-buttons so tap-to-lock/reroll/pick/remove stays instant
      if (e.target.closest('button')) return;
      const card = e.target.closest('#menu-stage .glass-card');
      if (!card) return;
      const idx = Number(card.dataset.idx);
      const entry = curMenu()[idx];
      if (!entry) return;

      const rect = card.getBoundingClientRect();
      drag = {
        pointerId: e.pointerId,
        originCard: card,
        originRect: rect,
        dishId: entry.dish.id,
        curIdx: idx,
        startX: e.clientX,
        startY: e.clientY,
        curX: e.clientX,
        curY: e.clientY,
        offsetX: e.clientX - rect.left,
        offsetY: e.clientY - rect.top,
        active: false,
        ghost: null,
        rafId: 0,
        lastSwapAt: 0,
        pendingBandMove: null,
      };
      window.addEventListener('pointermove', onPointerMove, { passive: false });
      window.addEventListener('pointerup', finishDrag);
      window.addEventListener('pointercancel', finishDrag);
    });
  }

  // ================= Visual Self-Picker Modal (Multi-Select Menu Builder + Single Replace/Append) =================
  function openMultiPicker() {
    state.pickerTargetIdx = 'multi';
    state.pickerCat = '全部';
    state.pickerQuery = '';
    $('picker-search').value = '';

    const list = curMenu();
    if (state.mode === 'day') {
      state.pickerDraft = {
        meal: [],
        lunch: list.filter((x) => x.mealPart !== 'dinner').map((x) => x.dish.id),
        dinner: list.filter((x) => x.mealPart === 'dinner').map((x) => x.dish.id),
      };
      state.pickerMealTab = 'lunch';
      $('picker-title').textContent = '自选全天菜单（午 / 晚餐）';
      $('picker-sub').textContent = '直接勾选午餐与晚餐想吃的菜，不需要随机，选好一键上桌';
      $('picker-meal-tabs').classList.remove('hidden');
    } else {
      state.pickerDraft = {
        meal: list.map((x) => x.dish.id),
        lunch: [],
        dinner: [],
      };
      $('picker-title').textContent = '自选本餐菜单';
      $('picker-sub').textContent = '点选任意几道想吃的菜（已选菜品再次点击可取消），选好直接上桌';
      $('picker-meal-tabs').classList.add('hidden');
    }
    $('picker-multi-footer').classList.remove('hidden');
    renderPickerContent();
    $('picker-modal').classList.remove('hidden');
  }

  function openDishPicker(idx) {
    state.pickerTargetIdx = idx;
    state.pickerQuery = '';
    $('picker-search').value = '';
    $('picker-meal-tabs').classList.add('hidden');
    $('picker-multi-footer').classList.add('hidden');

    if (idx === 'append') {
      state.pickerCat = '全部';
      const mealTag = state.mode === 'day' ? (state.quickAddMeal === 'lunch' ? '☀️ 午餐' : '🌙 晚餐') : '当前餐桌';
      $('picker-title').textContent = `为${mealTag}再挑一道菜`;
      $('picker-sub').textContent = '选好后会直接加到桌上并自动锁定';
    } else {
      const entry = curMenu()[idx];
      if (!entry) return;
      const slotG = entry.slotGroup || entry.dish.category;
      state.pickerCat = ['大荤', '小荤', '素菜', '汤羹', '主食', '凉菜'].includes(slotG)
        ? slotG
        : slotG === '荤菜'
        ? '荤菜'
        : '全部';
      const mealTag = entry.mealPart === 'lunch' ? '☀️ 午餐 · ' : entry.mealPart === 'dinner' ? '🌙 晚餐 · ' : '';
      $('picker-title').textContent = '自己挑一道想吃的菜';
      $('picker-sub').textContent = `替换「${mealTag}${entry.dish.name}」——选好后自动锁定，其余菜位可继续随机`;
    }
    renderPickerContent();
    $('picker-modal').classList.remove('hidden');
  }

  function syncMultiPickerFooter() {
    if (state.pickerTargetIdx !== 'multi') return;
    if (state.mode === 'day') {
      const ln = state.pickerDraft.lunch.length;
      const dn = state.pickerDraft.dinner.length;
      $('picker-lunch-count').textContent = String(ln);
      $('picker-dinner-count').textContent = String(dn);
      document.querySelectorAll('#picker-meal-tabs .picker-meal-tab').forEach((b) => {
        b.classList.toggle('active', b.dataset.pickerMeal === state.pickerMealTab);
      });
      $('btn-picker-confirm').textContent = `确认上桌（午 ${ln} + 晚 ${dn}）`;
      $('btn-picker-confirm').disabled = ln + dn === 0;
    } else {
      const n = state.pickerDraft.meal.length;
      $('btn-picker-confirm').textContent = `确认上桌（共 ${n} 道）`;
      $('btn-picker-confirm').disabled = n === 0;
    }
  }

  function renderPickerContent() {
    const cats = ['全部', '荤菜', '大荤', '小荤', '素菜', '汤羹', '主食', '凉菜'];
    $('picker-cat-pills').innerHTML = cats
      .map(
        (c) =>
          `<button type="button" class="picker-cat-btn ${state.pickerCat === c ? 'active' : ''}" data-pcat="${c}">${c}</button>`
      )
      .join('');

    const isMulti = state.pickerTargetIdx === 'multi';
    const onTableIds = new Set(curMenu().map((x) => x.dish.id));
    const lunchSet = new Set(state.pickerDraft.lunch);
    const dinnerSet = new Set(state.pickerDraft.dinner);
    const mealSet = new Set(state.pickerDraft.meal);

    const q = state.pickerQuery.trim().toLowerCase();
    const list = state.dishes.filter((d) => {
      if (state.pickerCat === '荤菜') {
        if (d.category !== '大荤' && d.category !== '小荤') return false;
      } else if (state.pickerCat !== '全部' && d.category !== state.pickerCat) {
        return false;
      }
      if (!q) return true;
      const hay = [d.name, ...(d.mainIngredients || []), ...(d.tags || [])].join(' ').toLowerCase();
      return hay.includes(q);
    });

    const grid = $('picker-grid');
    if (!list.length) {
      grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:30px;color:#8F8378;font-size:13px;">没有匹配的菜品</div>';
      syncMultiPickerFooter();
      return;
    }

    grid.innerHTML = list
      .map((d) => {
        const src = coverSrc(d);
        let tileCls = '';
        let badge = '';
        if (isMulti) {
          if (state.mode === 'day') {
            if (lunchSet.has(d.id)) {
              tileCls = 'is-picked';
              badge = '<span class="picker-on-badge">☀️ 午餐</span>';
            } else if (dinnerSet.has(d.id)) {
              tileCls = 'is-picked';
              badge = '<span class="picker-on-badge">🌙 晚餐</span>';
            }
          } else if (mealSet.has(d.id)) {
            tileCls = 'is-picked';
            badge = '<span class="picker-on-badge">✓ 已选</span>';
          }
        } else if (onTableIds.has(d.id)) {
          tileCls = 'on-table';
          badge = '<span class="picker-on-badge">已在桌上</span>';
        }
        return `
          <button type="button" class="picker-tile ${tileCls}" data-choose-id="${d.id}">
            ${src ? `<img src="${src}" alt="${escapeHtml(d.name)}" loading="lazy" decoding="async" />` : ''}
            ${badge}
            <span class="picker-tile-name">${escapeHtml(d.name)}</span>
            <span class="picker-tile-sub">${escapeHtml(d.category)} · ${d.timesCooked || 1}次</span>
          </button>
        `;
      })
      .join('');
    syncMultiPickerFooter();
  }

  async function confirmMultiPicker() {
    const byId = new Map(state.dishes.map((d) => [d.id, d]));
    let nextEntries = [];
    if (state.mode === 'day') {
      const lunch = state.pickerDraft.lunch
        .map((id) => byId.get(id))
        .filter(Boolean)
        .map((dish) => ({ slotGroup: dish.category, dish, mealPart: 'lunch', locked: true }));
      const dinner = state.pickerDraft.dinner
        .map((id) => byId.get(id))
        .filter(Boolean)
        .map((dish) => ({ slotGroup: dish.category, dish, mealPart: 'dinner', locked: true }));
      nextEntries = [...lunch, ...dinner];
    } else {
      nextEntries = state.pickerDraft.meal
        .map((id) => byId.get(id))
        .filter(Boolean)
        .map((dish) => ({ slotGroup: dish.category, dish, mealPart: null, locked: true }));
    }
    if (!nextEntries.length) {
      showToast('请至少选一道菜哦');
      return;
    }
    $('picker-modal').classList.add('hidden');
    await Promise.all(nextEntries.map((e) => preDecodeUrl(coverSrc(e.dish))));
    setCurMenu(nextEntries);
    setCookedUi(false);
    syncCustomCountsFromMenu();
    renderMenuStage({ animateIndices: nextEntries.map((_, i) => i) });
    saveSession();
    showToast(`已自选 ${nextEntries.length} 道菜上桌（均已自动锁定）`);
  }

  async function applyPickedDish(dishId) {
    const idx = state.pickerTargetIdx;
    const idNum = Number(dishId);
    if (idx === 'multi') {
      if (state.mode === 'day') {
        const curKey = state.pickerMealTab === 'dinner' ? 'dinner' : 'lunch';
        const otherKey = curKey === 'lunch' ? 'dinner' : 'lunch';
        const curArr = state.pickerDraft[curKey];
        const pos = curArr.indexOf(idNum);
        if (pos >= 0) {
          curArr.splice(pos, 1);
        } else {
          if (state.pickerDraft.lunch.length + state.pickerDraft.dinner.length >= 16) {
            showToast('全天最多选 16 道菜哦');
            return;
          }
          // Move cleanly if it was in the other meal
          const otherPos = state.pickerDraft[otherKey].indexOf(idNum);
          if (otherPos >= 0) state.pickerDraft[otherKey].splice(otherPos, 1);
          curArr.push(idNum);
        }
      } else {
        const arr = state.pickerDraft.meal;
        const pos = arr.indexOf(idNum);
        if (pos >= 0) {
          arr.splice(pos, 1);
        } else {
          if (arr.length >= 16) {
            showToast('一桌最多选 16 道菜哦');
            return;
          }
          arr.push(idNum);
        }
      }
      renderPickerContent();
      return;
    }

    const list = curMenu();
    const chosen = state.dishes.find((d) => d.id === idNum);
    if (idx === null || !chosen) return;

    if (idx === 'append') {
      if (list.some((x) => x.dish.id === chosen.id)) {
        showToast(`「${chosen.name}」已经在当前桌上了`);
        return;
      }
      $('picker-modal').classList.add('hidden');
      await preDecodeUrl(coverSrc(chosen));
      const beforeRects = captureCardRects();
      const targetMeal = state.mode === 'day' ? state.quickAddMeal : null;
      const newEntry = {
        slotGroup: chosen.category,
        dish: chosen,
        mealPart: targetMeal,
        locked: true,
      };
      let insertIdx = list.length;
      if (targetMeal === 'lunch') {
        const firstDinner = list.findIndex((x) => x.mealPart === 'dinner');
        insertIdx = firstDinner >= 0 ? firstDinner : list.length;
      }
      list.splice(insertIdx, 0, newEntry);
      setCookedUi(false);
      syncCustomCountsFromMenu();
      renderMenuStage({ animateIndices: [insertIdx] });
      playFlip(beforeRects, { duration: 280 });
      saveSession();
      showToast(`已加「${chosen.name}」并自动锁定`);
      return;
    }

    if (!list[idx]) return;
    const alreadyIdx = list.findIndex((x, i) => i !== idx && x.dish.id === chosen.id);
    if (alreadyIdx >= 0) {
      showToast(`「${chosen.name}」已经在当前桌上了`);
      return;
    }

    $('picker-modal').classList.add('hidden');
    await preDecodeUrl(coverSrc(chosen));
    list[idx] = {
      slotGroup: chosen.category,
      dish: chosen,
      mealPart: list[idx].mealPart || null,
      locked: true, // Auto-lock hand-picked dish!
    };
    setCookedUi(false);
    renderMenuStage({ animateIndices: [idx] });
    saveSession();
    showToast(`已选「${chosen.name}」并自动锁定`);
  }

  function openDishDetail(idx) {
    const entry = curMenu()[idx];
    if (!entry) return;
    state.detailTargetIdx = idx;
    const d = entry.dish;
    const img = $('detail-img');
    img.src = coverSrc(d);
    img.alt = d.name;
    $('detail-name').textContent = d.name;

    const hearty = isHeartyDish(d);
    $('detail-badges').innerHTML = `
      <span class="glass-tag">${escapeHtml(d.category)}</span>
      <span class="glass-tag">${escapeHtml(hearty ? '🔥 硬菜' : d.effort || '家常')}</span>
    `;
    $('detail-meta').textContent = `${formatRelativeDate(d.lastCookedAt)} · 累计做过 ${d.timesCooked || 1} 次`;

    const mains = Array.isArray(d.mainIngredients) ? d.mainIngredients : [];
    $('detail-ingredients-block').classList.toggle('hidden', !mains.length);
    $('detail-main-tags').innerHTML = mains.map((m) => `<span class="glass-tag">${escapeHtml(m)}</span>`).join('');

    const seas = Array.isArray(d.seasonings) ? d.seasonings : [];
    $('detail-seasonings-block').classList.toggle('hidden', !seas.length);
    $('detail-seas-tags').innerHTML = seas.map((s) => `<span class="glass-tag">${escapeHtml(s)}</span>`).join('');

    const notesEl = $('detail-notes');
    notesEl.textContent = d.notes || '';
    notesEl.classList.toggle('hidden', !d.notes);

    const remBtn = $('btn-detail-remove');
    if (remBtn) remBtn.classList.toggle('hidden', curMenu().length <= 1);

    $('detail-modal').classList.remove('hidden');
  }

  async function commitMenuForPlanDate() {
    const list = curMenu();
    if (!list.length) return false;
    const sig = getCurrentMenuSignature();
    if (state.savedMenuKey === sig) {
      return true; // Already recorded for this exact date + menu
    }
    const dishIds = list.map((x) => x.dish.id);
    const mealDate = state.planDate || getDateOffsetIso(1);
    const mealSlot = state.mode === 'day' ? '全天' : '正餐';
    try {
      const res = await api('/api/public/cook', {
        method: 'POST',
        body: JSON.stringify({
          dishIds,
          mealDate,
          mealSlot,
          note: '保存海报自动确认菜单',
        }),
      });
      if (!res.deduplicated) {
        const byId = new Map(state.dishes.map((d) => [d.id, d]));
        list.forEach((entry) => {
          const nextLast = !entry.dish.lastCookedAt || mealDate >= entry.dish.lastCookedAt ? mealDate : entry.dish.lastCookedAt;
          entry.dish.lastCookedAt = nextLast;
          entry.dish.timesCooked = (entry.dish.timesCooked || 0) + 1;
          const master = byId.get(entry.dish.id);
          if (master) {
            master.lastCookedAt = nextLast;
            master.timesCooked = entry.dish.timesCooked;
          }
        });
      }
      state.savedMenuKey = sig;
      setCookedUi(true);
      const badge = $('poster-checkin-badge');
      if (badge) {
        badge.textContent = `✓ 已记入「${formatPlanDatePill(mealDate)}」菜单，后续随机 3/7 天将自动避重`;
        badge.classList.remove('hidden');
      }
      renderMenuStage();
      saveSession();
      return true;
    } catch (err) {
      showToast(err.message || '记入用餐日期失败');
      return false;
    }
  }

  function collectMergedGroceries(items) {
    const seen = new Set();
    const out = [];
    for (const it of items) {
      for (const m of it.dish.mainIngredients || []) {
        const clean = String(m || '').trim();
        if (clean && !seen.has(clean)) {
          seen.add(clean);
          out.push(clean);
        }
      }
    }
    return out;
  }

  // ================= High-Res Apple Liquid Glass Menu Poster =================
  function loadImage(url) {
    return new Promise((resolve) => {
      if (!url) return resolve(null);
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => resolve(im);
      im.onerror = () => resolve(null);
      im.src = url;
    });
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function wrapLines(ctx, text, maxWidth) {
    const lines = [];
    let cur = '';
    for (const ch of text) {
      if (ctx.measureText(cur + ch).width > maxWidth && cur) {
        lines.push(cur);
        cur = ch;
      } else {
        cur += ch;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  function fitFont(ctx, text, maxW, maxPx, minPx, fontTpl) {
    for (let px = maxPx; px >= minPx; px -= 2) {
      ctx.font = fontTpl(px);
      if (ctx.measureText(text).width <= maxW) return px;
    }
    ctx.font = fontTpl(minPx);
    return minPx;
  }

  function truncateCanvasText(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    let s = text;
    while (s.length > 1 && ctx.measureText(`${s}…`).width > maxW) s = s.slice(0, -1);
    return `${s}…`;
  }

  async function generateMenuPoster() {
    const items = curMenu();
    if (!items.length) return;
    const planLabel = formatPlanDatePill(state.planDate);
    const datePrefix = formatPlanDatePrefix(state.planDate);
    const isDay = state.mode === 'day';
    $('poster-title').textContent = `${datePrefix}${isDay ? '全天菜单' : '菜单海报'}`;
    $('poster-sub').textContent = `保存图片后将自动记入「${planLabel}」，供后续 3/7 天避重`;
    const badge = $('poster-checkin-badge');
    if (badge) {
      const alreadySaved = state.savedMenuKey === getCurrentMenuSignature();
      badge.textContent = `✓ 已记入「${planLabel}」菜单，后续随机 3/7 天将自动避重`;
      badge.classList.toggle('hidden', !alreadySaved);
    }

    $('poster-modal').classList.remove('hidden');
    $('poster-loading').classList.remove('hidden');
    $('poster-img').classList.add('hidden');

    const count = items.length;
    const hasMealParts = isDay && items.some((x) => x.mealPart === 'lunch' || x.mealPart === 'dinner');
    const groceries = isDay ? collectMergedGroceries(items) : [];
    const W = 1080;
    const padX = 56;
    const headerH = 236;
    const groceryBoxH = groceries.length ? 156 : 0;
    const footerH = 106 + groceryBoxH;

    let contentH = 0;
    let daySections = [];
    const useGrid = !hasMealParts && count >= 4;
    const gridCols = count >= 5 ? 3 : 2;
    const gridGap = gridCols === 3 ? 20 : 24;
    const rowH = 248;
    const rowGap = 22;
    const gridCardW = (W - padX * 2 - gridGap * (gridCols - 1)) / gridCols;
    const gridCardH = gridCardW + (gridCols === 3 ? 96 : 108);

    if (hasMealParts) {
      const lunch = items.map((entry, idx) => ({ entry, idx })).filter((x) => x.entry.mealPart !== 'dinner');
      const dinner = items.map((entry, idx) => ({ entry, idx })).filter((x) => x.entry.mealPart === 'dinner');
      daySections = [
        lunch.length ? { label: '☀️ 午餐', summary: summarizePart(lunch.map((x) => x.entry)), pairs: lunch } : null,
        dinner.length ? { label: '🌙 晚餐', summary: summarizePart(dinner.map((x) => x.entry)), pairs: dinner } : null,
      ].filter(Boolean);

      daySections.forEach((sec, si) => {
        const cols = sec.pairs.length <= 2 ? 2 : sec.pairs.length >= 4 ? 4 : 3;
        const gap = cols === 4 ? 16 : 20;
        const cw = Math.min(cols === 2 ? 410 : 320, (W - padX * 2 - gap * (cols - 1)) / cols);
        const ch = cw + 96;
        const rows = Math.ceil(sec.pairs.length / cols);
        sec.cols = cols;
        sec.gap = gap;
        sec.cw = cw;
        sec.ch = ch;
        sec.secHeadH = 54;
        sec.height = sec.secHeadH + rows * ch + (rows - 1) * gap;
        contentH += sec.height + (si > 0 ? 32 : 0);
      });
    } else if (useGrid) {
      const gridRows = Math.ceil(count / gridCols);
      contentH = gridRows * gridCardH + (gridRows - 1) * gridGap;
    } else {
      contentH = count * rowH + (count - 1) * rowGap;
    }

    const H = headerH + contentH + footerH;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#F8F4ED');
    bg.addColorStop(0.5, '#F1EAE0');
    bg.addColorStop(1, '#F6F1E9');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const g1 = ctx.createRadialGradient(180, 140, 20, 180, 140, 460);
    g1.addColorStop(0, 'rgba(255, 198, 150, 0.36)');
    g1.addColorStop(1, 'rgba(255, 198, 150, 0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, W, H);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const pillText = `家味 · ${formatPlanDatePill(state.planDate)}`;
    ctx.font = '500 22px -apple-system, "Noto Sans SC", sans-serif';
    const pw = ctx.measureText(pillText).width + 44;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    roundRectPath(ctx, (W - pw) / 2, 54, pw, 42, 21);
    ctx.fill();
    ctx.fillStyle = '#5F544A';
    ctx.fillText(pillText, W / 2, 76);

    ctx.fillStyle = '#1C1815';
    ctx.font = '700 46px "Noto Serif SC", "Songti SC", serif';
    ctx.fillText(isDay ? `${datePrefix}全天菜单` : `${datePrefix}推荐菜单`, W / 2, 144);

    ctx.fillStyle = '#7C7064';
    ctx.font = '500 22px -apple-system, "Noto Sans SC", sans-serif';
    ctx.fillText(`${getComboLabel()}  ·  共 ${count} 道`, W / 2, 194);

    const loadedImgs = await Promise.all(items.map((x) => loadImage(coverSrc(x.dish))));

    if (hasMealParts) {
      let curY = headerH;
      daySections.forEach((sec, si) => {
        if (si > 0) curY += 32;

        // Section header pill: ☀️ 午餐 / 🌙 晚餐
        ctx.textAlign = 'left';
        ctx.font = '700 24px -apple-system, "Noto Sans SC", sans-serif';
        const bw = ctx.measureText(sec.label).width + 34;
        ctx.fillStyle = 'rgba(255, 253, 249, 0.90)';
        roundRectPath(ctx, padX, curY, bw, 40, 20);
        ctx.fill();
        ctx.fillStyle = '#1C1815';
        ctx.fillText(sec.label, padX + 17, curY + 21);

        ctx.fillStyle = '#7C7064';
        ctx.font = '500 20px -apple-system, "Noto Sans SC", sans-serif';
        ctx.fillText(`${sec.summary} · 共 ${sec.pairs.length} 道`, padX + bw + 14, curY + 21);

        const rowTop = curY + sec.secHeadH;
        const rowTotalW = sec.cols * sec.cw + (sec.cols - 1) * sec.gap;
        const startX = (W - rowTotalW) / 2;

        sec.pairs.forEach(({ entry, idx }, pi) => {
          const d = entry.dish;
          const r = Math.floor(pi / sec.cols);
          const c = pi % sec.cols;
          const x = startX + c * (sec.cw + sec.gap);
          const y = rowTop + r * (sec.ch + sec.gap);

          ctx.save();
          ctx.fillStyle = 'rgba(255, 253, 250, 0.90)';
          ctx.shadowColor = 'rgba(34, 24, 14, 0.08)';
          ctx.shadowBlur = 22;
          ctx.shadowOffsetY = 8;
          roundRectPath(ctx, x, y, sec.cw, sec.ch, 24);
          ctx.fill();
          ctx.restore();

          const imgPad = 14;
          const imgSide = sec.cw - imgPad * 2;
          const im = loadedImgs[idx];
          if (im) {
            ctx.save();
            roundRectPath(ctx, x + imgPad, y + imgPad, imgSide, imgSide, 18);
            ctx.clip();
            const scale = Math.max(imgSide / im.width, imgSide / im.height);
            const sw = im.width * scale;
            const sh = im.height * scale;
            ctx.drawImage(im, x + imgPad + (imgSide - sw) / 2, y + imgPad + (imgSide - sh) / 2, sw, sh);
            ctx.restore();
          }

          ctx.textAlign = 'center';
          ctx.fillStyle = '#1C1815';
          fitFont(ctx, d.name, sec.cw - 24, sec.cols >= 4 ? 23 : 27, 18, (px) => `700 ${px}px "Noto Serif SC", serif`);
          ctx.fillText(truncateCanvasText(ctx, d.name, sec.cw - 24), x + sec.cw / 2, y + imgPad + imgSide + 34);

          ctx.fillStyle = '#7C7064';
          ctx.font = '400 17px -apple-system, "Noto Sans SC", sans-serif';
          const subLine = `${d.category} · ${(d.mainIngredients || []).slice(0, 2).join('/') || '家常风味'}`;
          ctx.fillText(truncateCanvasText(ctx, subLine, sec.cw - 24), x + sec.cw / 2, y + imgPad + imgSide + 68);
        });

        curY += sec.height;
      });
    } else if (useGrid) {
      const totalRows = Math.ceil(count / gridCols);
      items.forEach((entry, i) => {
        const d = entry.dish;
        const r = Math.floor(i / gridCols);
        const c = i % gridCols;
        const itemsInRow = r === totalRows - 1 ? count - r * gridCols : gridCols;
        const rowW = itemsInRow * gridCardW + (itemsInRow - 1) * gridGap;
        const rowStartX = (W - rowW) / 2;
        const x = rowStartX + c * (gridCardW + gridGap);
        const y = headerH + r * (gridCardH + gridGap);

        ctx.save();
        ctx.fillStyle = 'rgba(255, 253, 250, 0.88)';
        ctx.shadowColor = 'rgba(34, 24, 14, 0.08)';
        ctx.shadowBlur = 24;
        ctx.shadowOffsetY = 9;
        roundRectPath(ctx, x, y, gridCardW, gridCardH, gridCols === 3 ? 24 : 28);
        ctx.fill();
        ctx.restore();

        const imgPad = gridCols === 3 ? 14 : 18;
        const imgSide = gridCardW - imgPad * 2;
        const im = loadedImgs[i];
        if (im) {
          ctx.save();
          roundRectPath(ctx, x + imgPad, y + imgPad, imgSide, imgSide, gridCols === 3 ? 18 : 20);
          ctx.clip();
          const scale = Math.max(imgSide / im.width, imgSide / im.height);
          const sw = im.width * scale;
          const sh = im.height * scale;
          ctx.drawImage(im, x + imgPad + (imgSide - sw) / 2, y + imgPad + (imgSide - sh) / 2, sw, sh);
          ctx.restore();
        }

        ctx.textAlign = 'center';
        ctx.fillStyle = '#1C1815';
        fitFont(ctx, d.name, gridCardW - 24, gridCols === 3 ? 26 : 30, 19, (px) => `700 ${px}px "Noto Serif SC", serif`);
        ctx.fillText(truncateCanvasText(ctx, d.name, gridCardW - 24), x + gridCardW / 2, y + imgPad + imgSide + (gridCols === 3 ? 34 : 40));

        ctx.fillStyle = '#7C7064';
        ctx.font = `400 ${gridCols === 3 ? 17 : 19}px -apple-system, "Noto Sans SC", sans-serif`;
        const subLine = `${d.category} · ${(d.mainIngredients || []).slice(0, 2).join(' / ') || '家常风味'}`;
        ctx.fillText(truncateCanvasText(ctx, subLine, gridCardW - 24), x + gridCardW / 2, y + imgPad + imgSide + (gridCols === 3 ? 68 : 76));
      });
    } else {
      items.forEach((entry, i) => {
        const d = entry.dish;
        const x = padX;
        const y = headerH + i * (rowH + rowGap);
        const w = W - padX * 2;

        ctx.save();
        ctx.fillStyle = 'rgba(255, 253, 250, 0.88)';
        ctx.shadowColor = 'rgba(34, 24, 14, 0.08)';
        ctx.shadowBlur = 24;
        ctx.shadowOffsetY = 9;
        roundRectPath(ctx, x, y, w, rowH, 28);
        ctx.fill();
        ctx.restore();

        const imgSide = rowH - 34;
        const im = loadedImgs[i];
        if (im) {
          ctx.save();
          roundRectPath(ctx, x + 17, y + 17, imgSide, imgSide, 20);
          ctx.clip();
          const scale = Math.max(imgSide / im.width, imgSide / im.height);
          const sw = im.width * scale;
          const sh = im.height * scale;
          ctx.drawImage(im, x + 17 + (imgSide - sw) / 2, y + 17 + (imgSide - sh) / 2, sw, sh);
          ctx.restore();
        }

        const tx = x + 17 + imgSide + 32;
        const maxTextW = x + w - tx - 26;
        ctx.textAlign = 'left';

        const badgeText = isHeartyDish(d) ? `${d.category} · 硬菜` : d.category;
        ctx.font = '600 19px -apple-system, "Noto Sans SC", sans-serif';
        const bw = ctx.measureText(badgeText).width + 26;
        ctx.fillStyle = d.category === '素菜' ? 'rgba(47, 122, 77, 0.12)' : 'rgba(200, 75, 49, 0.11)';
        roundRectPath(ctx, tx, y + 42, bw, 34, 17);
        ctx.fill();
        ctx.fillStyle = d.category === '素菜' ? '#24633D' : '#9F321B';
        ctx.fillText(badgeText, tx + 13, y + 60);

        ctx.fillStyle = '#1C1815';
        fitFont(ctx, d.name, maxTextW, 38, 26, (px) => `700 ${px}px "Noto Serif SC", serif`);
        ctx.fillText(truncateCanvasText(ctx, d.name, maxTextW), tx, y + 124);

        const mains = (d.mainIngredients || []).slice(0, 4).join('、');
        ctx.fillStyle = '#5F544A';
        ctx.font = '400 21px -apple-system, "Noto Sans SC", sans-serif';
        ctx.fillText(truncateCanvasText(ctx, mains ? `主料：${mains}` : '自家私房拿手菜', maxTextW), tx, y + 172);

        ctx.fillStyle = '#8F8378';
        ctx.font = '400 19px -apple-system, "Noto Sans SC", sans-serif';
        ctx.fillText(`做过 ${d.timesCooked || 1} 次 · ${formatRelativeDate(d.lastCookedAt)}`, tx, y + 208);
      });
    }

    // Full-day merged grocery strip!
    if (groceries.length) {
      const gy = headerH + contentH + 24;
      ctx.fillStyle = 'rgba(255, 253, 250, 0.88)';
      roundRectPath(ctx, padX, gy, W - padX * 2, 128, 22);
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#C84B31';
      ctx.font = '700 21px -apple-system, "Noto Sans SC", sans-serif';
      ctx.fillText(`🛒 ${datePrefix}买菜主料汇总（已自动去重）`, padX + 24, gy + 34);

      ctx.fillStyle = '#4A4038';
      ctx.font = '400 20px -apple-system, "Noto Sans SC", sans-serif';
      const lines = wrapLines(ctx, groceries.join('、'), W - padX * 2 - 48).slice(0, 2);
      lines.forEach((ln, li) => ctx.fillText(ln, padX + 24, gy + 70 + li * 30));
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = '#8A7E72';
    ctx.font = '500 21px -apple-system, "Noto Sans SC", sans-serif';
    ctx.fillText(
      isDay ? `家味私有厨房  ·  ${datePrefix}全天就买这些菜行不行？` : `家味私有厨房  ·  ${datePrefix}吃这桌行不行？`,
      W / 2,
      H - 56
    );

    const dataUrl = canvas.toDataURL('image/png');
    state.lastPosterDataUrl = dataUrl;
    canvas.toBlob((blob) => {
      state.lastPosterBlob = blob;
      const shareBtn = $('btn-share-poster');
      if (navigator.canShare && blob) {
        const testFile = new File([blob], `home-menu-${state.planDate}.png`, { type: 'image/png' });
        shareBtn.classList.toggle('hidden', !navigator.canShare({ files: [testFile] }));
      }
    }, 'image/png');

    const preview = $('poster-img');
    preview.src = dataUrl;
    $('poster-loading').classList.add('hidden');
    preview.classList.remove('hidden');
  }

  function buildTextMenu() {
    const items = curMenu();
    const isDay = state.mode === 'day';
    const datePrefix = formatPlanDatePrefix(state.planDate);
    const lines = [
      `🍽️ ${datePrefix}${isDay ? '全天菜单' : '推荐菜单'}（${formatPlanDatePill(state.planDate)}）`,
      '',
    ];
    if (isDay) {
      const lunch = items.filter((x) => x.mealPart !== 'dinner');
      const dinner = items.filter((x) => x.mealPart === 'dinner');
      if (lunch.length) {
        lines.push('☀️ 午餐：');
        lunch.forEach((e, i) => lines.push(`  ${i + 1}. ${e.dish.name}（${e.dish.category}）`));
      }
      if (dinner.length) {
        lines.push('', '🌙 晚餐：');
        dinner.forEach((e, i) => lines.push(`  ${i + 1}. ${e.dish.name}（${e.dish.category}）`));
      }
      const groceries = collectMergedGroceries(items);
      if (groceries.length) {
        lines.push('', `🛒 买菜主料汇总：${groceries.join('、')}`);
      }
      lines.push('', `${datePrefix}全天吃这几道、一起去买菜行不行？`);
    } else {
      items.forEach((entry, i) => {
        lines.push(`${i + 1}. ${entry.dish.name}（${entry.dish.category}）`);
      });
      lines.push('', `${datePrefix}吃这几道行不行？`);
    }
    return lines.join('\n');
  }

  function saveSession() {
    try {
      sessionStorage.setItem(
        'home_menu_glass_v5',
        JSON.stringify({
          mode: state.mode,
          planDate: state.planDate,
          modeSettings: state.modeSettings,
          effort: state.effort,
          avoidDays: state.avoidDays,
          menusByMode: state.menusByMode,
          savedMenuKey: state.savedMenuKey,
        })
      );
    } catch (_) {}
  }

  function restoreSession() {
    try {
      const raw = sessionStorage.getItem('home_menu_glass_v5');
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (parsed.mode === 'day' || parsed.mode === 'meal') state.mode = parsed.mode;
      if (typeof parsed.planDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.planDate)) {
        state.planDate = parsed.planDate;
      }
      if (parsed.savedMenuKey) state.savedMenuKey = parsed.savedMenuKey;
      if (parsed.modeSettings) {
        ['meal', 'day'].forEach((m) => {
          const saved = parsed.modeSettings[m];
          if (!saved) return;
          const validPreset =
            saved.preset === 'custom' || Boolean(MODE_CONFIG[m].presets[saved.preset])
              ? saved.preset
              : MODE_CONFIG[m].defaultPreset;
          state.modeSettings[m] = {
            preset: validPreset,
            customCounts: { ...MODE_CONFIG[m].defaultCustom, ...(saved.customCounts || {}) },
          };
        });
      }
      if (parsed.effort) state.effort = parsed.effort;
      if (typeof parsed.avoidDays === 'number') state.avoidDays = parsed.avoidDays;
      if (parsed.menusByMode) {
        state.menusByMode = parsed.menusByMode;
        return curMenu().length > 0;
      }
    } catch (_) {}
    return false;
  }

  function openPrefs() {
    syncUiState();
    $('prefs-modal').classList.remove('hidden');
  }

  function bindEvents() {
    // Centerpiece Top-Level Page Switch (Left = 🎲 随机点菜, Right = 👆 自选点菜)
    $('page-switch').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-page]');
      if (!btn) return;
      switchPage(btn.dataset.page);
    });

    // Compact [一餐 | 全天] scope switches on both Random & Self-Pick pages
    document.querySelectorAll('[data-scope-switch]').forEach((sw) => {
      sw.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-mode]');
        if (!btn) return;
        switchMode(btn.dataset.mode);
      });
    });

    // Full-screen Self-Pick Wall events
    $('wall-meal-seg').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-wall-meal]');
      if (!btn) return;
      state.wallMealTarget = btn.dataset.wallMeal;
      renderPickWall();
    });
    $('wall-cat-pills').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-wcat]');
      if (!btn) return;
      state.wallCat = btn.dataset.wcat;
      renderPickWall();
    });
    $('wall-search').addEventListener('input', (e) => {
      state.wallQuery = e.target.value;
      renderPickWall();
    });
    $('pick-wall-grid').addEventListener('click', (e) => {
      const card = e.target.closest('[data-wall-id]');
      if (!card) return;
      toggleWallDish(card.dataset.wallId);
    });
    $('btn-pick-clear').addEventListener('click', () => {
      setCurMenu([]);
      setCookedUi(false);
      renderPickWall();
      saveSession();
      showToast('已清空当前所选菜品');
    });
    $('btn-pick-to-random').addEventListener('click', () => {
      if (curMenu().length > 0) syncCustomCountsFromMenu();
      switchPage('random');
    });
    $('btn-pick-poster').addEventListener('click', () => {
      if (!curMenu().length) {
        showToast('先点选几道想吃的菜吧～');
        return;
      }
      generateMenuPoster();
    });

    // Dock presets (3 top presets + "参数⚙️")
    $('preset-pills').addEventListener('click', (e) => {
      const btn = e.target.closest('.dock-pill');
      if (!btn) return;
      const p = btn.dataset.preset;
      const set = curSet();
      if (p === 'custom') {
        openPrefs();
        return;
      }
      set.preset = p;
      syncUiState();
      rollMenu(true, true);
    });

    $('btn-combo-status').addEventListener('click', openPrefs);

    // Date picker popover (defaults to Tomorrow)
    const closeDatePopover = () => {
      $('date-popover').classList.add('hidden');
      $('btn-date-picker').setAttribute('aria-expanded', 'false');
    };
    $('btn-date-picker').addEventListener('click', (e) => {
      e.stopPropagation();
      closeQuickAddPopover();
      const pop = $('date-popover');
      const open = pop.classList.contains('hidden');
      pop.classList.toggle('hidden', !open);
      $('btn-date-picker').setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    $('date-popover').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-date-offset]');
      if (!btn) return;
      state.planDate = getDateOffsetIso(Number(btn.dataset.dateOffset));
      syncUiState();
      closeDatePopover();
      saveSession();
      showToast(`已切换到「${formatPlanDatePill(state.planDate)}」`);
    });
    $('plan-date-input').addEventListener('change', (e) => {
      if (!e.target.value) return;
      state.planDate = e.target.value;
      syncUiState();
      closeDatePopover();
      saveSession();
      showToast(`已切换到「${formatPlanDatePill(state.planDate)}」`);
    });

    // Drag-to-reorder toggle (OFF by default to prevent accidental touches!)
    $('btn-drag-toggle').addEventListener('click', () => {
      state.dragEnabled = !state.dragEnabled;
      syncDragToggleUi();
      showToast(state.dragEnabled ? '已开启拖动换位（也可点卡片右上角 ✕ 移除）' : '已关闭拖动，卡片防误触锁定');
    });

    // Dish Detail Modal Actions (Replace with specific dish / Remove from table)
    $('btn-detail-replace').addEventListener('click', () => {
      const idx = state.detailTargetIdx;
      $('detail-modal').classList.add('hidden');
      if (idx !== null && curMenu()[idx]) openDishPicker(idx);
    });
    $('btn-detail-remove').addEventListener('click', () => {
      const idx = state.detailTargetIdx;
      $('detail-modal').classList.add('hidden');
      if (idx !== null && curMenu()[idx]) removeDishAt(idx);
    });

    $('custom-panel').addEventListener('click', (e) => {
      const btn = e.target.closest('.step-circle');
      if (!btn) return;
      const item = btn.closest('.glass-stepper');
      const cat = item.dataset.cat;
      const dir = Number(btn.dataset.dir);
      const set = curSet();
      const maxPerCat = state.mode === 'day' ? 8 : 6;
      set.customCounts[cat] = Math.max(0, Math.min(maxPerCat, (set.customCounts[cat] || 0) + dir));
      set.preset = 'custom';
      syncUiState();
    });

    $('effort-segs').addEventListener('click', (e) => {
      const btn = e.target.closest('.apple-seg-btn');
      if (!btn) return;
      state.effort = btn.dataset.effort;
      syncUiState();
    });

    $('avoid-segs').addEventListener('click', (e) => {
      const btn = e.target.closest('.apple-seg-btn');
      if (!btn) return;
      state.avoidDays = Number(btn.dataset.avoid);
      syncUiState();
    });

    $('btn-prefs-reset').addEventListener('click', () => {
      const cfg = curCfg();
      state.modeSettings[state.mode] = {
        preset: cfg.defaultPreset,
        customCounts: { ...cfg.defaultCustom },
      };
      state.effort = '全部';
      state.avoidDays = 0;
      syncUiState();
      showToast(`已恢复「${cfg.title}」默认设置`);
    });

    $('btn-prefs-apply').addEventListener('click', () => {
      $('prefs-modal').classList.add('hidden');
      syncUiState();
      rollMenu(true, true);
    });

    $('btn-roll').addEventListener('click', () => rollMenu(true, true));

    window.addEventListener('keydown', (e) => {
      if (e.code !== 'Space' || state.page !== 'random') return;
      if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(document.activeElement?.tagName)) return;
      const anyOpen = [...document.querySelectorAll('.glass-modal-backdrop')].some(
        (m) => !m.classList.contains('hidden')
      );
      if (anyOpen) return;
      e.preventDefault();
      rollMenu(true, true);
    });

    $('menu-stage').addEventListener('click', (e) => {
      if (Date.now() < state.suppressClickUntil) return;
      const target = e.target.closest('[data-action]');
      if (!target) return;
      const idx = Number(target.dataset.idx);
      const action = target.dataset.action;
      if (action === 'lock') {
        curMenu()[idx].locked = !curMenu()[idx].locked;
        renderMenuStage();
        saveSession();
      } else if (action === 'reroll') {
        rerollSingle(idx);
      } else if (action === 'pick') {
        openDishPicker(idx);
      } else if (action === 'remove') {
        e.stopPropagation();
        removeDishAt(idx);
      } else if (action === 'detail') {
        openDishDetail(idx);
      }
    });

    // Quick Swap Lunch <-> Dinner & Quick Add (+1 Dish) popover
    $('btn-swap-meals').addEventListener('click', swapLunchAndDinner);
    $('btn-quick-add').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleQuickAddPopover();
    });
    $('quick-add-meal-seg').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-target-meal]');
      if (!btn) return;
      state.quickAddMeal = btn.dataset.targetMeal;
      $('quick-add-meal-seg').querySelectorAll('.qa-seg-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.targetMeal === state.quickAddMeal);
      });
    });
    $('quick-add-popover').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-add-group]');
      if (!chip) return;
      quickAddDish(chip.dataset.addGroup);
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.add-dish-wrap')) closeQuickAddPopover();
      if (!e.target.closest('.date-picker-wrap')) {
        $('date-popover').classList.add('hidden');
        $('btn-date-picker').setAttribute('aria-expanded', 'false');
      }
    });
    window.addEventListener('resize', updateScrollAllowance);

    // Enable silky touch & mouse drag-to-swap with live FLIP 让位 (only when state.dragEnabled = true!)
    setupDragReorder();

    // Self-picker modal events (Multi-select + Single replace/append)
    $('picker-meal-tabs').addEventListener('click', (e) => {
      const tab = e.target.closest('[data-picker-meal]');
      if (!tab) return;
      state.pickerMealTab = tab.dataset.pickerMeal;
      renderPickerContent();
    });
    $('btn-picker-clear').addEventListener('click', () => {
      state.pickerDraft = { meal: [], lunch: [], dinner: [] };
      renderPickerContent();
    });
    $('btn-picker-confirm').addEventListener('click', confirmMultiPicker);
    $('picker-search').addEventListener('input', (e) => {
      state.pickerQuery = e.target.value;
      renderPickerContent();
    });
    $('picker-cat-pills').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pcat]');
      if (!btn) return;
      state.pickerCat = btn.dataset.pcat;
      renderPickerContent();
    });
    $('picker-grid').addEventListener('click', (e) => {
      const tile = e.target.closest('[data-choose-id]');
      if (!tile) return;
      applyPickedDish(tile.dataset.chooseId);
    });

    $('btn-poster').addEventListener('click', generateMenuPoster);

    // Saving or Sharing the poster automatically records the dishes on state.planDate for 3/7-day anti-repeat!
    $('btn-download-poster').addEventListener('click', async () => {
      if (!state.lastPosterDataUrl) return;
      const a = document.createElement('a');
      a.href = state.lastPosterDataUrl;
      a.download = `家味-${state.planDate}-${state.mode === 'day' ? '全天菜单' : '菜单'}.png`;
      a.click();
      const recorded = await commitMenuForPlanDate();
      showToast(
        recorded
          ? `已保存海报，并记入「${formatPlanDatePill(state.planDate)}」供后续避重`
          : '已保存高清菜单海报'
      );
    });

    $('btn-share-poster').addEventListener('click', async () => {
      if (!state.lastPosterBlob) return;
      try {
        const file = new File([state.lastPosterBlob], `家味-${state.planDate}.png`, { type: 'image/png' });
        await navigator.share({ title: curCfg().title, text: buildTextMenu(), files: [file] });
        await commitMenuForPlanDate();
        showToast(`已分享海报，并记入「${formatPlanDatePill(state.planDate)}」`);
      } catch (_) {}
    });

    $('btn-copy-text-menu').addEventListener('click', async () => {
      const text = buildTextMenu();
      try {
        await navigator.clipboard.writeText(text);
        showToast('已复制文字菜单，去微信粘贴即可');
      } catch (_) {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        showToast('已复制文字菜单');
      }
    });

    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => $(btn.dataset.close).classList.add('hidden'));
    });
    document.querySelectorAll('.glass-modal-backdrop').forEach((bg) => {
      bg.addEventListener('click', (e) => {
        if (e.target === bg) bg.classList.add('hidden');
      });
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeQuickAddPopover();
        $('date-popover').classList.add('hidden');
        document.querySelectorAll('.glass-modal-backdrop').forEach((m) => m.classList.add('hidden'));
      }
    });
  }

  async function init() {
    bindEvents();

    const restored = restoreSession();
    syncUiState();

    try {
      const data = await api('/api/public/dishes');
      state.dishes = data.dishes || [];
      $('dish-total-pill').textContent = `${data.totalCount || state.dishes.length} 道拿手菜`;

      if (restored) {
        const byId = new Map(state.dishes.map((d) => [d.id, d]));
        ['meal', 'day'].forEach((m) => {
          state.menusByMode[m] = (state.menusByMode[m] || [])
            .map((e) => (byId.has(e.dish.id) ? { ...e, dish: byId.get(e.dish.id) } : null))
            .filter(Boolean);
        });
        if (curMenu().length) {
          renderMenuStage();
          if (state.page === 'pick') renderPickWall();
          return;
        }
      }
      if (state.page === 'pick') {
        renderPickWall();
      } else {
        await rollMenu(false, false);
      }
    } catch (err) {
      $('dish-total-pill').textContent = '连接失败';
      $('menu-stage').innerHTML = `<div class="stage-placeholder">${escapeHtml(err.message || '暂时连不上厨房服务')}</div>`;
    }
  }

  init();
})();

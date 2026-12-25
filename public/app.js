'use strict';

(() => {
  const CATEGORIES = ['大荤', '小荤', '素菜', '汤羹', '主食', '凉菜'];
  const EFFORTS = ['快手', '常规', '耗时'];

  const COMBO_PRESETS = {
    '1m1v1s': [
      { group: '荤菜', count: 1 },
      { group: '素菜', count: 1 },
      { group: '汤羹', count: 1 },
    ],
    '2m1v': [
      { group: '荤菜', count: 2 },
      { group: '素菜', count: 1 },
    ],
    '2m1v1s': [
      { group: '荤菜', count: 2 },
      { group: '素菜', count: 1 },
      { group: '汤羹', count: 1 },
    ],
    '1b1s1v': [
      { group: '大荤', count: 1 },
      { group: '小荤', count: 1 },
      { group: '素菜', count: 1 },
    ],
    any3: [{ group: '任意', count: 3 }],
  };

  const state = {
    auth: { authenticated: false, passwordConfigured: false, passwordManagedByEnv: false },
    activeTab: 'today',
    cookbookSubtab: 'dishes',
    dishes: [],
    categoryCounts: {},
    demoCount: 0,
    meals: [],
    aiConfig: null,
    imageEditConfig: null,
    cropSession: null,

    // Randomizer state
    activePreset: '1m1v1s',
    customCounts: { 大荤: 1, 小荤: 0, 素菜: 1, 汤羹: 1, 凉菜: 0, 主食: 0 },
    drawnMenu: [], // [{ slotGroup, dish, locked }]
    shoppingVisible: false,
    checkedIngredients: new Set(),

    // Cookbook filter state
    cookbookCategory: '全部',
    cookbookSearch: '',
    cookbookSort: 'recent',

    // Photo recognition queue
    uploadJobs: [],
    queueProcessing: false,
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function splitTags(str) {
    return String(str || '')
      .split(/[,，、;；\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function formatRelativeDate(dateStr) {
    if (!dateStr) return '尚未记录日期';
    const parsed = Date.parse(`${dateStr}T00:00:00`);
    if (Number.isNaN(parsed)) return dateStr;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diff = Math.round((today.getTime() - parsed) / (24 * 60 * 60 * 1000));
    if (diff === 0) return '今天吃过';
    if (diff === 1) return '昨天吃过';
    if (diff > 1 && diff <= 30) return `${diff} 天前吃过`;
    return `${dateStr} 吃过`;
  }

  function toast(message, type = 'info') {
    const container = $('#toast-container');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(-4px)';
      el.style.transition = 'all 0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, 3200);
  }

  async function api(url, options = {}) {
    const init = {
      method: options.method || 'GET',
      headers: { ...(options.headers || {}) },
      credentials: 'same-origin',
    };
    if (options.body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }
    const res = await fetch(url, init);
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && !url.startsWith('/api/auth/')) {
      showAuthGate(true);
      throw new Error(data.error || '登录已过期，请重新输入家庭密码');
    }
    if (!res.ok) {
      const err = new Error(data.error || `请求失败 (${res.status})`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  // ===== Auth & Bootstrap =====
  function showAuthGate(isExistingPassword) {
    $('#app-shell').classList.add('hidden');
    $('#auth-overlay').classList.remove('hidden');
    $('#auth-error').classList.add('hidden');
    $('#auth-password').value = '';
    $('#auth-password-confirm').value = '';

    if (isExistingPassword) {
      $('#auth-subtitle').textContent = '家庭私有厨房食谱，请输入口令进入';
      $('#auth-confirm-wrap').classList.add('hidden');
      $('#auth-password-confirm').required = false;
      $('#auth-submit-btn').textContent = '进入厨房';
    } else {
      $('#auth-subtitle').textContent = '首次使用，请先设置一个家庭访问密码（至少 4 位）';
      $('#auth-confirm-wrap').classList.remove('hidden');
      $('#auth-password-confirm').required = true;
      $('#auth-submit-btn').textContent = '设置密码并进入';
    }
    setTimeout(() => $('#auth-password').focus(), 50);
  }

  async function bootstrap() {
    try {
      const status = await api('/api/auth/status');
      state.auth = status;
      if (!status.authenticated) {
        showAuthGate(status.passwordConfigured);
        return;
      }
      await enterApp();
    } catch (err) {
      toast(err.message || '初始化失败', 'error');
    }
  }

  async function enterApp() {
    $('#auth-overlay').classList.add('hidden');
    $('#app-shell').classList.remove('hidden');
    await Promise.all([loadDishes(), loadAiSettings(), loadImageEditSettings(), loadMeals()]);
    updatePasswordSettingsUI();
    if (state.dishes.length > 0 && state.drawnMenu.length === 0) {
      await rollMenu();
    }
  }

  $('#auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pwd = $('#auth-password').value;
    const errEl = $('#auth-error');
    errEl.classList.add('hidden');

    try {
      if (!state.auth.passwordConfigured) {
        const confirmPwd = $('#auth-password-confirm').value;
        if (pwd !== confirmPwd) {
          errEl.textContent = '两次输入的密码不一致';
          errEl.classList.remove('hidden');
          return;
        }
        await api('/api/auth/setup', { method: 'POST', body: { password: pwd } });
        state.auth.passwordConfigured = true;
        state.auth.authenticated = true;
        toast('家庭密码设置成功', 'success');
      } else {
        await api('/api/auth/login', { method: 'POST', body: { password: pwd } });
        state.auth.authenticated = true;
      }
      await enterApp();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });

  // ===== Navigation =====
  function switchTab(tab) {
    state.activeTab = tab;
    $$('.nav-tab, .mobile-nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });
    $$('.view-section').forEach((sec) => {
      sec.classList.toggle('active', sec.id === `view-${tab}`);
    });
    if (tab === 'cookbook') {
      loadDishes();
      if (state.cookbookSubtab === 'meals') loadMeals();
    }
    if (tab === 'settings') {
      loadAiSettings();
      loadImageEditSettings();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  $$('.nav-tab, .mobile-nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  $('#brand-home').addEventListener('click', (e) => {
    e.preventDefault();
    switchTab('today');
  });
  $('#btn-goto-ai-settings').addEventListener('click', () => switchTab('settings'));

  // ===== Data Loaders =====
  async function loadDishes() {
    const params = new URLSearchParams();
    if (state.cookbookCategory && state.cookbookCategory !== '全部') {
      params.set('category', state.cookbookCategory);
    }
    if (state.cookbookSearch.trim()) {
      params.set('search', state.cookbookSearch.trim());
    }
    if (state.cookbookSort) {
      params.set('sort', state.cookbookSort);
    }
    const data = await api(`/api/dishes?${params.toString()}`);
    state.dishes = data.dishes;
    state.categoryCounts = data.categoryCounts || {};
    state.demoCount = data.demoCount || 0;

    $('#dish-count-pill').textContent = `${data.totalCount} 道拿手菜`;

    if (state.demoCount > 0) {
      $('#demo-count-num').textContent = state.demoCount;
      $('#demo-banner').classList.remove('hidden');
    } else {
      $('#demo-banner').classList.add('hidden');
    }

    renderCategoryPills(data.totalCount);
    renderCookbookGrid();
  }

  async function loadMeals() {
    const data = await api('/api/meals?limit=60');
    state.meals = data.meals || [];
    renderMealsList();
  }

  async function loadAiSettings() {
    const cfg = await api('/api/settings/ai');
    state.aiConfig = cfg;

    $('#ai-provider').value = cfg.provider;
    $('#ai-base-url').value = cfg.baseUrl || '';
    $('#ai-model').value = cfg.model || '';
    $('#ai-api-key').value = '';

    const badge = $('#ai-key-status-badge');
    const hint = $('#ai-key-hint');
    const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|host\.docker\.internal|192\.168\.|10\.)/i.test(
      cfg.baseUrl || ''
    );

    if (cfg.hasApiKey) {
      badge.textContent = `已配置 Key (${cfg.maskedApiKey})`;
      badge.className = 'status-badge ok';
      hint.textContent =
        cfg.source === 'shared-modelscope'
          ? `已自动复用魔搭修图保存的 Token：${cfg.maskedApiKey}（无需重复粘贴）`
          : cfg.source === 'env'
            ? `当前读取自环境变量：${cfg.maskedApiKey}（在此填写新 Key 可覆盖保存）`
            : `后端已安全保管：${cfg.maskedApiKey}（留空保存将保留现有 Key）`;
      $('#ai-missing-banner').classList.add('hidden');
    } else if (isLocal) {
      badge.textContent = '本地接口（免 Key）';
      badge.className = 'status-badge ok';
      hint.textContent = '检测到局域网/本地模型地址，无需 API Key 也可尝试调用。';
      $('#ai-missing-banner').classList.add('hidden');
    } else {
      badge.textContent = '未配置 Key';
      badge.className = 'status-badge warn';
      hint.textContent = '尚未填写 API Key，配置后即可自动识图与分析食材。';
      $('#ai-missing-banner').classList.remove('hidden');
    }

    renderAiPresets(cfg.presets || []);
  }

  function renderAiPresets(presets) {
    const container = $('#ai-preset-buttons');
    if (container.childElementCount > 0) return;
    container.innerHTML = presets
      .map(
        (p) => `
        <button type="button" class="preset-card-btn" data-preset-id="${escapeHtml(p.id)}">
          <strong>${escapeHtml(p.label)}</strong>
          <span>${escapeHtml(p.note)}</span>
        </button>`
      )
      .join('');

    container.addEventListener('click', (e) => {
      const btn = e.target.closest('.preset-card-btn');
      if (!btn) return;
      const preset = presets.find((p) => p.id === btn.dataset.presetId);
      if (!preset) return;
      $('#ai-provider').value = preset.provider;
      $('#ai-base-url').value = preset.baseUrl;
      $('#ai-model').value = preset.model;
      if (/modelscope\.cn/i.test(preset.baseUrl) && state.imageEditConfig?.hasApiKey) {
        toast(`已填入「${preset.label}」，直接点「保存接口配置」即可自动复用魔搭 Token`, 'info');
      } else {
        toast(`已填入「${preset.label}」参数，填上 Key 后记得保存`, 'info');
      }
    });
  }

  async function loadImageEditSettings() {
    const cfg = await api('/api/settings/image-edit');
    state.imageEditConfig = cfg;

    $('#ie-provider').value = cfg.provider || 'modelscope';
    $('#ie-base-url').value = cfg.baseUrl || 'https://api-inference.modelscope.cn/v1';
    $('#ie-model').value = cfg.model || 'Qwen/Qwen-Image-Edit';
    $('#ie-bg-style').value = cfg.bgStyle || 'warm-table';
    $('#ie-auto-refine').checked = Boolean(cfg.autoRefine);
    $('#ie-api-key').value = '';

    const badge = $('#ie-key-status-badge');
    const hint = $('#ie-key-hint');
    if (cfg.hasApiKey) {
      badge.textContent = `已配置 Token (${cfg.maskedApiKey})`;
      badge.className = 'status-badge ok';
      hint.textContent =
        cfg.source === 'env'
          ? `当前读取自环境变量：${cfg.maskedApiKey}（在此填写新密钥可覆盖保存）`
          : `后端已安全保管：${cfg.maskedApiKey}（留空保存将保留现有密钥）`;
    } else {
      badge.textContent = '未配置 Token';
      badge.className = 'status-badge warn';
      hint.textContent = '尚未填写魔搭 Token（ms-xxxx），填写保存后即可开启单菜封面保真精修。';
    }

    renderImageEditPresets(cfg.presets || []);
  }

  function renderImageEditPresets(presets) {
    const container = $('#ie-preset-buttons');
    if (!container || container.childElementCount > 0) return;
    container.innerHTML = presets
      .map(
        (p) => `
        <button type="button" class="preset-card-btn" data-ie-preset-id="${escapeHtml(p.id)}">
          <strong>${escapeHtml(p.label)}</strong>
          <span>${escapeHtml(p.note)}</span>
        </button>`
      )
      .join('');

    container.addEventListener('click', (e) => {
      const btn = e.target.closest('.preset-card-btn');
      if (!btn) return;
      const preset = presets.find((p) => p.id === btn.dataset.iePresetId);
      if (!preset) return;
      $('#ie-provider').value = preset.provider;
      $('#ie-base-url').value = preset.baseUrl;
      $('#ie-model').value = preset.model;
      toast(`已填入「${preset.label}」参数，填上 Token 后记得保存`, 'info');
    });
  }

  // Clear demo dishes
  $('#btn-clear-demo').addEventListener('click', async () => {
    if (!confirm('确定要清空所有内置示例家常菜吗？（你自己上传或添加的菜会完整保留）')) return;
    const res = await api('/api/dishes/clear-demo', { method: 'POST' });
    state.drawnMenu = [];
    state.shoppingVisible = false;
    renderMenuStage();
    await loadDishes();
    toast(`已清空 ${res.cleared} 道示例菜`, 'success');
  });

  // ===== TAB 1: RANDOMIZER =====
  function getActiveSlots() {
    if (state.activePreset !== 'custom') {
      return COMBO_PRESETS[state.activePreset] || COMBO_PRESETS['1m1v1s'];
    }
    const slots = [];
    for (const [cat, count] of Object.entries(state.customCounts)) {
      if (count > 0) slots.push({ group: cat, count });
    }
    return slots.length ? slots : [{ group: '任意', count: 3 }];
  }

  $('#preset-pills').addEventListener('click', (e) => {
    const btn = e.target.closest('.pill');
    if (!btn) return;
    state.activePreset = btn.dataset.preset;
    $$('#preset-pills .pill').forEach((p) => p.classList.toggle('active', p === btn));
    $('#custom-slots-box').classList.toggle('hidden', state.activePreset !== 'custom');
  });

  $('#custom-slots-box').addEventListener('click', (e) => {
    const btn = e.target.closest('.step-btn');
    if (!btn) return;
    const row = btn.closest('.slot-stepper');
    const cat = row.dataset.cat;
    const dir = Number(btn.dataset.dir);
    const next = Math.max(0, Math.min(5, (state.customCounts[cat] || 0) + dir));
    state.customCounts[cat] = next;
    $('.step-val', row).textContent = next;
  });

  async function rollMenu() {
    const lockedItems = state.drawnMenu.filter((item) => item.locked);
    const desiredSlots = getActiveSlots();

    // Expand slots into individual slot requests, preserving locked items if same preset count matches
    const remainingSlots = [];
    const lockedCopy = [...lockedItems];

    for (const slot of desiredSlots) {
      let need = slot.count;
      for (let i = lockedCopy.length - 1; i >= 0 && need > 0; i--) {
        if (lockedCopy[i].slotGroup === slot.group) {
          lockedCopy.splice(i, 1);
          need--;
        }
      }
      if (need > 0) remainingSlots.push({ group: slot.group, count: need });
    }

    const excludeIds = lockedItems.map((item) => item.dish.id);
    let newlyDrawn = [];
    let notices = [];

    if (remainingSlots.length > 0) {
      const res = await api('/api/random', {
        method: 'POST',
        body: {
          slots: remainingSlots,
          avoidDays: Number($('#filter-avoid-days').value) || 0,
          effort: $('#filter-effort').value,
          ingredient: $('#filter-ingredient').value.trim(),
          excludeIds,
        },
      });
      newlyDrawn = (res.items || []).map((it) => ({
        slotGroup: it.slotGroup,
        dish: it.dish,
        locked: false,
      }));
      notices = res.notices || [];
    }

    state.drawnMenu = [...lockedItems, ...newlyDrawn];
    state.checkedIngredients.clear();
    renderRandomNotices(notices);
    renderMenuStage();
    if (state.shoppingVisible) renderShoppingList();
  }

  async function swapSingleDish(index) {
    const target = state.drawnMenu[index];
    if (!target) return;
    const excludeIds = state.drawnMenu.map((item) => item.dish.id);
    const res = await api('/api/random', {
      method: 'POST',
      body: {
        slots: [{ group: target.slotGroup, count: 1 }],
        avoidDays: Number($('#filter-avoid-days').value) || 0,
        effort: $('#filter-effort').value,
        ingredient: $('#filter-ingredient').value.trim(),
        excludeIds,
      },
    });
    if (!res.items || !res.items.length) {
      toast('这个分类下暂时没有其他可替换的菜啦，快去拍桌加新菜吧', 'info');
      return;
    }
    state.drawnMenu[index] = {
      slotGroup: target.slotGroup,
      dish: res.items[0].dish,
      locked: false,
    };
    renderRandomNotices(res.notices || []);
    renderMenuStage();
    if (state.shoppingVisible) renderShoppingList();
  }

  function renderRandomNotices(notices) {
    const el = $('#random-notices');
    if (!notices.length) {
      el.classList.add('hidden');
      el.textContent = '';
      return;
    }
    el.textContent = `提示：${notices.join('；')}`;
    el.classList.remove('hidden');
  }

  function renderMenuStage() {
    const stage = $('#menu-stage');
    const actionBar = $('#menu-action-bar');

    if (!state.drawnMenu.length) {
      stage.innerHTML = `
        <div class="empty-stage">
          <p class="empty-title">${state.dishes.length ? '点一下「随机配一桌」，看看今天做什么菜' : '菜谱库还是空的，先去「拍桌录菜」或手动加几道拿手菜吧'}</p>
          <p class="empty-sub">满意的菜可以点锁定，不合胃口的可以单独换一道。</p>
        </div>`;
      actionBar.classList.add('hidden');
      $('#shopping-panel').classList.add('hidden');
      return;
    }

    stage.innerHTML = state.drawnMenu
      .map((item, idx) => {
        const d = item.dish;
        const mainHtml = d.mainIngredients.length
          ? d.mainIngredients.map((ing) => `<span class="ing-chip">${escapeHtml(ing)}</span>`).join('')
          : '<span class="card-stat-line">暂未填写主料，可点编辑补充</span>';
        const photoHtml = d.coverImage
          ? `<img class="card-thumb" src="/uploads/${encodeURIComponent(d.coverImage)}" alt="${escapeHtml(d.name)}" data-lightbox="/uploads/${encodeURIComponent(d.coverImage)}" />`
          : '';
        return `
          <article class="menu-dish-card ${item.locked ? 'locked' : ''}" data-index="${idx}">
            <div class="card-top-row">
              <div class="card-badges">
                <span class="cat-badge cat-${escapeHtml(d.category)}">${escapeHtml(d.category)}</span>
                <span class="meta-chip">${escapeHtml(d.effort)}</span>
              </div>
              <span class="card-stat-line">${formatRelativeDate(d.lastCookedAt)} · ${d.timesCooked}次</span>
            </div>
            <h3 class="card-dish-title">${escapeHtml(d.name)}</h3>
            ${photoHtml}
            <div class="ingredient-chips">${mainHtml}</div>
            ${d.notes ? `<p class="card-note">${escapeHtml(d.notes)}</p>` : ''}
            <div class="card-actions">
              <button type="button" class="btn btn-ghost btn-sm lock-btn ${item.locked ? 'active' : ''}" data-action="lock" data-index="${idx}">
                ${item.locked ? '已锁定' : '锁定此菜'}
              </button>
              <div>
                <button type="button" class="btn btn-ghost btn-sm" data-action="edit" data-dish-id="${d.id}">编辑</button>
                <button type="button" class="btn btn-secondary btn-sm" data-action="swap" data-index="${idx}">换一道</button>
              </div>
            </div>
          </article>`;
      })
      .join('');

    actionBar.classList.remove('hidden');
  }

  $('#btn-roll-menu').addEventListener('click', () => {
    rollMenu().catch((err) => toast(err.message, 'error'));
  });

  $('#menu-stage').addEventListener('click', (e) => {
    const img = e.target.closest('[data-lightbox]');
    if (img) {
      openLightbox(img.dataset.lightbox);
      return;
    }
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'lock') {
      const idx = Number(btn.dataset.index);
      state.drawnMenu[idx].locked = !state.drawnMenu[idx].locked;
      renderMenuStage();
    } else if (action === 'swap') {
      swapSingleDish(Number(btn.dataset.index)).catch((err) => toast(err.message, 'error'));
    } else if (action === 'edit') {
      const dish = state.dishes.find((d) => d.id === Number(btn.dataset.dishId)) ||
        state.drawnMenu.find((m) => m.dish.id === Number(btn.dataset.dishId))?.dish;
      if (dish) openDishModal(dish);
    }
  });

  // Shopping list
  function buildShoppingData() {
    const mainMap = new Map();
    const seasoningSet = new Set();
    for (const { dish } of state.drawnMenu) {
      for (const ing of dish.mainIngredients || []) {
        if (!mainMap.has(ing)) mainMap.set(ing, []);
        mainMap.get(ing).push(dish.name);
      }
      for (const s of dish.seasonings || []) {
        seasoningSet.add(s);
      }
    }
    return {
      mainList: Array.from(mainMap.entries()).map(([name, dishes]) => ({ name, dishes })),
      seasonings: Array.from(seasoningSet),
    };
  }

  function renderShoppingList() {
    const panel = $('#shopping-panel');
    if (!state.drawnMenu.length) {
      panel.classList.add('hidden');
      return;
    }
    const { mainList, seasonings } = buildShoppingData();
    panel.classList.remove('hidden');

    $('#shopping-main-list').innerHTML = mainList.length
      ? mainList
          .map((item) => {
            const checked = state.checkedIngredients.has(item.name);
            return `
              <label class="shop-item ${checked ? 'checked' : ''}">
                <input type="checkbox" data-ing="${escapeHtml(item.name)}" ${checked ? 'checked' : ''} />
                <span>
                  <span class="shop-ing-name">${escapeHtml(item.name)}</span>
                  <span class="shop-ing-dishes">用于：${escapeHtml(item.dishes.join('、'))}</span>
                </span>
              </label>`;
          })
          .join('')
      : '<p class="panel-sub">这几道菜暂未录入主料，点卡片「编辑」可一键 AI 补全食材。</p>';

    $('#shopping-seasoning-list').innerHTML = seasonings.length
      ? seasonings.map((s) => `<span class="ing-chip seasoning">${escapeHtml(s)}</span>`).join('')
      : '<span class="panel-sub">无额外调料</span>';
  }

  $('#btn-toggle-shopping').addEventListener('click', () => {
    state.shoppingVisible = !state.shoppingVisible;
    $('#btn-toggle-shopping').textContent = state.shoppingVisible ? '收起买菜清单' : '生成今日买菜清单';
    if (state.shoppingVisible) {
      renderShoppingList();
      $('#shopping-panel').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else {
      $('#shopping-panel').classList.add('hidden');
    }
  });

  $('#shopping-main-list').addEventListener('change', (e) => {
    const cb = e.target.closest('input[type="checkbox"]');
    if (!cb) return;
    const ing = cb.dataset.ing;
    if (cb.checked) state.checkedIngredients.add(ing);
    else state.checkedIngredients.delete(ing);
    cb.closest('.shop-item').classList.toggle('checked', cb.checked);
  });

  $('#btn-copy-shopping').addEventListener('click', async () => {
    const { mainList, seasonings } = buildShoppingData();
    const dishNames = state.drawnMenu.map((m) => m.dish.name).join('、');
    const unchecked = mainList.filter((i) => !state.checkedIngredients.has(i.name));
    const lines = [
      `【今日菜单】${dishNames}`,
      '',
      '【待买主料】',
      ...(unchecked.length
        ? unchecked.map((i) => `- ${i.name}（${i.dishes.join('/')}）`)
        : ['- 已全部备齐']),
    ];
    if (seasonings.length) {
      lines.push('', `【调料核对】${seasonings.join('、')}`);
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      toast('买菜清单已复制，可直接粘贴发给家人', 'success');
    } catch {
      toast('复制失败，请手动选中复制', 'error');
    }
  });

  $('#btn-log-cooked').addEventListener('click', async () => {
    if (!state.drawnMenu.length) return;
    try {
      const dishIds = state.drawnMenu.map((m) => m.dish.id);
      await api('/api/meals/cook', {
        method: 'POST',
        body: { dishIds, mealDate: new Date().toISOString().slice(0, 10), mealSlot: '晚餐' },
      });
      toast('已打卡记录！这些菜的“最近吃过”日期已更新', 'success');
      await Promise.all([loadDishes(), loadMeals()]);
      // Refresh dish stats in current stage
      state.drawnMenu = state.drawnMenu.map((m) => ({
        ...m,
        dish: state.dishes.find((d) => d.id === m.dish.id) || m.dish,
      }));
      renderMenuStage();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  // ===== TAB 2: BATCH PHOTO UPLOAD & AI RECOGNITION =====
  function compressImageToDataUrl(file, maxDim = 1280, quality = 0.82) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('读取照片失败'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('无法解析图片格式'));
        img.onload = () => {
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            if (width >= height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function cropDataUrlByBbox(sourceDataUrl, bbox, outMaxDim = 768) {
    if (!sourceDataUrl || !Array.isArray(bbox) || bbox.length !== 4) {
      return Promise.resolve('');
    }
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onerror = () => resolve('');
      img.onload = () => {
        const iw = img.naturalWidth || img.width;
        const ih = img.naturalHeight || img.height;
        if (!iw || !ih) return resolve('');

        let [x1, y1, x2, y2] = bbox.map(Number);
        const bw = Math.max(1, x2 - x1);
        const bh = Math.max(1, y2 - y1);
        // Add subtle 8% margin around detected plate so rim is not tightly clipped
        const padX = Math.round(bw * 0.08);
        const padY = Math.round(bh * 0.08);
        const sx = Math.max(0, Math.floor(((x1 - padX) / 1000) * iw));
        const sy = Math.max(0, Math.floor(((y1 - padY) / 1000) * ih));
        const ex = Math.min(iw, Math.ceil(((x2 + padX) / 1000) * iw));
        const ey = Math.min(ih, Math.ceil(((y2 + padY) / 1000) * ih));
        const sw = Math.max(16, ex - sx);
        const sh = Math.max(16, ey - sy);

        let dw = sw;
        let dh = sh;
        if (dw > outMaxDim || dh > outMaxDim) {
          if (dw >= dh) {
            dh = Math.round((dh * outMaxDim) / dw);
            dw = outMaxDim;
          } else {
            dw = Math.round((dw * outMaxDim) / dh);
            dh = outMaxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = dw;
        canvas.height = dh;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
        try {
          resolve(canvas.toDataURL('image/jpeg', 0.88));
        } catch {
          resolve('');
        }
      };
      img.src = sourceDataUrl;
    });
  }

  function guessMealDate(file) {
    if (file.lastModified) {
      const d = new Date(file.lastModified);
      if (!Number.isNaN(d.getTime())) {
        return d.toISOString().slice(0, 10);
      }
    }
    return new Date().toISOString().slice(0, 10);
  }

  async function enqueuePhotoFiles(fileList) {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;

    for (const file of files) {
      const id = `job-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const previewUrl = URL.createObjectURL(file);
      state.uploadJobs.push({
        id,
        file,
        fileName: file.name,
        previewUrl,
        mealDate: guessMealDate(file),
        mealSlot: '晚餐',
        imagePath: '',
        status: 'queued', // queued | recognizing | ready | error | saved
        errorMsg: '',
        dishes: [],
      });
    }
    renderUploadQueue();
    processUploadQueue();
  }

  async function processUploadQueue() {
    if (state.queueProcessing) return;
    state.queueProcessing = true;
    try {
      while (true) {
        const nextJob = state.uploadJobs.find((j) => j.status === 'queued');
        if (!nextJob) break;
        nextJob.status = 'recognizing';
        nextJob.errorMsg = '';
        renderUploadQueue();

        try {
          const dataUrl = await compressImageToDataUrl(nextJob.file);
          nextJob.dataUrl = dataUrl;
          const res = await api('/api/meals/recognize', {
            method: 'POST',
            body: { imageDataUrl: dataUrl },
          });
          nextJob.imagePath = res.imagePath || '';
          const rawDishes = res.dishes || [];
          const prepared = [];
          for (const d of rawDishes) {
            const cropDataUrl = d.bbox ? await cropDataUrlByBbox(dataUrl, d.bbox) : '';
            prepared.push({
              ...d,
              bbox: d.bbox || null,
              cropDataUrl,
              refinedCoverPath: '',
              coverMode: 'crop',
              refining: false,
              refineError: '',
              action: d.duplicateMatch ? 'merge' : 'create',
              mergeTargetId: d.duplicateMatch ? d.duplicateMatch.dishId : null,
            });
          }
          nextJob.dishes = prepared;
          if (nextJob.dishes.length === 0) {
            nextJob.dishes.push(makeBlankRecognizedDish());
            nextJob.errorMsg = '未自动识别出明确菜品，你可以直接手动填写';
          }
          nextJob.status = 'ready';
          renderUploadQueue();

          // If ModelScope / Image-Edit is configured with autoRefine, refine sequentially in background
          if (state.imageEditConfig?.hasApiKey && state.imageEditConfig?.autoRefine) {
            autoRefineJobDishes(nextJob);
          }
        } catch (err) {
          nextJob.status = 'error';
          nextJob.errorMsg = err.message || '识别失败';
          if (err.data?.imagePath) nextJob.imagePath = err.data.imagePath;
          if (!nextJob.dishes.length) {
            nextJob.dishes.push(makeBlankRecognizedDish());
          }
        }
        renderUploadQueue();
      }
    } finally {
      state.queueProcessing = false;
      renderUploadQueue();
    }
  }

  async function autoRefineJobDishes(job) {
    for (let i = 0; i < job.dishes.length; i++) {
      if (job.status === 'saved' || !state.uploadJobs.includes(job)) return;
      const dish = job.dishes[i];
      if (!dish || !dish.cropDataUrl || dish.refinedCoverPath || dish.refining) continue;
      // Skip auto-refining if merging into an existing dish that already has a cover
      if (dish.duplicateMatch && dish.action === 'merge' && dish.duplicateMatch.coverImage) continue;
      await refineSingleRecognizedDish(job, i, { silent: true });
    }
  }

  async function refineSingleRecognizedDish(job, dIdx, { silent = false } = {}) {
    const dish = job?.dishes?.[dIdx];
    if (!dish || dish.refining) return;

    if (!state.imageEditConfig?.hasApiKey) {
      if (!silent) {
        toast('请先在「设置与安全」填写魔搭 Token 后再使用 AI 精修封面', 'error');
      }
      return;
    }

    const sourceDataUrl = dish.cropDataUrl || (job.dishes.length === 1 ? job.dataUrl : '');
    if (!sourceDataUrl) {
      if (!silent) {
        toast('请先点「✂️ 框选裁剪」框出这道菜，再进行 AI 精修', 'info');
      }
      return;
    }

    dish.refining = true;
    dish.refineError = '';
    renderUploadQueue();
    try {
      const res = await api('/api/ai/refine-dish-cover', {
        method: 'POST',
        body: {
          imageDataUrl: sourceDataUrl,
          dishName: dish.name || '',
        },
      });
      dish.refinedCoverPath = res.filename;
      dish.coverMode = 'refined';
      if (!silent) {
        toast(`「${dish.name || '菜品'}」保真封面精修完成`, 'success');
      }
    } catch (err) {
      dish.refineError = err.message || 'AI 精修失败';
      if (!silent) {
        toast(dish.refineError, 'error');
      }
    } finally {
      dish.refining = false;
      renderUploadQueue();
    }
  }

  function makeBlankRecognizedDish() {
    return {
      name: '',
      aliases: [],
      category: '素菜',
      mainIngredients: [],
      seasonings: [],
      effort: '常规',
      tags: [],
      notes: '',
      bbox: null,
      cropDataUrl: '',
      refinedCoverPath: '',
      coverMode: 'crop',
      refining: false,
      refineError: '',
      duplicateMatch: null,
      action: 'create',
      mergeTargetId: null,
    };
  }

  function renderUploadQueue() {
    const header = $('#upload-queue-header');
    const queueEl = $('#upload-queue');

    if (!state.uploadJobs.length) {
      header.classList.add('hidden');
      queueEl.innerHTML = '';
      return;
    }

    header.classList.remove('hidden');
    const readyJobs = state.uploadJobs.filter((j) => j.status === 'ready');
    const savedJobs = state.uploadJobs.filter((j) => j.status === 'saved');
    const workingJobs = state.uploadJobs.filter((j) => j.status === 'queued' || j.status === 'recognizing');

    $('#upload-queue-summary').textContent =
      `共 ${state.uploadJobs.length} 张餐桌照 · 待确认 ${readyJobs.length} 张 · 已入库 ${savedJobs.length} 张` +
      (workingJobs.length ? ` · 识别中 ${workingJobs.length} 张` : '');

    $('#btn-commit-all').classList.toggle('hidden', readyJobs.length < 2);

    queueEl.innerHTML = state.uploadJobs
      .map((job) => {
        const statusMap = {
          queued: { text: '排队等待识别', cls: '' },
          recognizing: { text: 'AI 识图分析中…', cls: 'warn' },
          ready: { text: `识别出 ${job.dishes.length} 道菜 · 待核对`, cls: 'ok' },
          error: { text: 'AI 未完成 · 可手动录入', cls: 'error' },
          saved: { text: '已保存入库', cls: 'ok' },
        };
        const badge = statusMap[job.status] || { text: job.status, cls: '' };
        const imgSrc = job.imagePath ? `/uploads/${encodeURIComponent(job.imagePath)}` : job.previewUrl;

        let bodyHtml = '';
        if (job.status === 'queued' || job.status === 'recognizing') {
          bodyHtml = `<div class="job-body"><p class="panel-sub">正在识别这一桌菜的名称、分类、主料与调料，并与现有菜谱自动去重比对…</p></div>`;
        } else if (job.status === 'saved') {
          bodyHtml = `<div class="job-body"><p class="panel-sub">已成功保存到「家庭菜谱库」与「餐桌日记」。</p></div>`;
        } else {
          const rowsHtml = job.dishes
            .map((dish, dIdx) => {
              const dup = dish.duplicateMatch;
              const isMerge = dup && dish.action === 'merge';
              const activeCoverSrc =
                dish.coverMode === 'refined' && dish.refinedCoverPath
                  ? `/uploads/${encodeURIComponent(dish.refinedCoverPath)}`
                  : dish.cropDataUrl || '';
              const coverTagText = dish.refining
                ? '✨ AI 保真精修中…'
                : dish.coverMode === 'refined' && dish.refinedCoverPath
                  ? '✨ AI 保真封面'
                  : dish.cropDataUrl
                    ? '单菜裁切图'
                    : '未框选单菜';
              const coverTagCls = dish.refining
                ? 'working'
                : dish.coverMode === 'refined' && dish.refinedCoverPath
                  ? 'refined'
                  : '';
              const hasRefineKey = Boolean(state.imageEditConfig?.hasApiKey);
              return `
                <div class="rec-dish-row ${isMerge ? 'is-dup' : ''}" data-job-id="${job.id}" data-didx="${dIdx}">
                  <div class="rec-dish-head">
                    <div>
                      ${
                        dup
                          ? `<span class="dup-pill merged-dish">已匹配菜谱「${escapeHtml(dup.dishName)}」${isMerge ? '（将去重合并）' : '（改为另建新菜）'}</span>`
                          : '<span class="dup-pill new-dish">新菜入库</span>'
                      }
                    </div>
                    <div class="queue-actions">
                      ${
                        dup
                          ? `<button type="button" class="btn btn-ghost btn-sm" data-job-action="toggle-dup" data-job-id="${job.id}" data-didx="${dIdx}">
                              ${isMerge ? '仍存为新菜' : '合并到已有菜'}
                            </button>`
                          : ''
                      }
                      <button type="button" class="btn btn-danger-ghost btn-sm" data-job-action="remove-dish" data-job-id="${job.id}" data-didx="${dIdx}">移除</button>
                    </div>
                  </div>
                  <div class="rec-cover-strip">
                    <div class="rec-cover-thumb-wrap">
                      ${
                        activeCoverSrc
                          ? `<img class="rec-cover-thumb" src="${activeCoverSrc}" alt="${escapeHtml(dish.name || '单菜封面')}" data-lightbox="${activeCoverSrc}" />`
                          : '<span class="rec-cover-placeholder">待框选单菜</span>'
                      }
                      ${dish.refining ? '<div class="rec-cover-spinner">AI 精修中…</div>' : ''}
                    </div>
                    <div class="rec-cover-meta">
                      <div class="rec-cover-status-row">
                        <span class="cover-tag ${coverTagCls}">${coverTagText}</span>
                        ${
                          !hasRefineKey
                            ? '<span class="card-stat-line">去「设置」填魔搭 Token 可一键去杂物</span>'
                            : ''
                        }
                      </div>
                      <div class="rec-cover-btns">
                        <button type="button" class="btn btn-ghost btn-sm" data-job-action="crop-dish" data-job-id="${job.id}" data-didx="${dIdx}" ${dish.refining ? 'disabled' : ''}>
                          ✂️ ${dish.cropDataUrl ? '微调裁剪' : '框选裁剪'}
                        </button>
                        <button type="button" class="btn btn-secondary btn-sm" data-job-action="refine-dish" data-job-id="${job.id}" data-didx="${dIdx}" ${dish.refining ? 'disabled' : ''}>
                          ✨ ${dish.refinedCoverPath ? '重新精修' : 'AI 精修封面'}
                        </button>
                        ${
                          dish.refinedCoverPath && dish.cropDataUrl
                            ? `<button type="button" class="btn btn-ghost btn-sm" data-job-action="toggle-cover-mode" data-job-id="${job.id}" data-didx="${dIdx}" ${dish.refining ? 'disabled' : ''}>
                                ${dish.coverMode === 'refined' ? '切回原裁切' : '用精修版'}
                              </button>`
                            : ''
                        }
                      </div>
                      ${dish.refineError ? `<p class="form-error">${escapeHtml(dish.refineError)}</p>` : ''}
                    </div>
                  </div>
                  <div class="rec-grid">
                    <input type="text" class="input" data-field="name" value="${escapeHtml(dish.name)}" placeholder="菜名（如：番茄炒蛋）" />
                    <select class="select" data-field="category">
                      ${CATEGORIES.map((c) => `<option value="${c}" ${dish.category === c ? 'selected' : ''}>${c}</option>`).join('')}
                    </select>
                    <select class="select" data-field="effort">
                      ${EFFORTS.map((ef) => `<option value="${ef}" ${dish.effort === ef ? 'selected' : ''}>${ef}</option>`).join('')}
                    </select>
                  </div>
                  <div class="rec-grid-2">
                    <input type="text" class="input" data-field="mainIngredients" value="${escapeHtml((dish.mainIngredients || []).join('、'))}" placeholder="主料（顿号分隔，如：番茄、鸡蛋）" />
                    <input type="text" class="input" data-field="seasonings" value="${escapeHtml((dish.seasonings || []).join('、'))}" placeholder="调料（如：葱花、盐、白糖）" />
                  </div>
                  <input type="text" class="input" data-field="notes" value="${escapeHtml(dish.notes || '')}" placeholder="一句话家常备注（可选）" />
                </div>`;
            })
            .join('');

          bodyHtml = `
            <div class="job-body">
              ${job.errorMsg ? `<p class="form-error">${escapeHtml(job.errorMsg)}</p>` : ''}
              ${rowsHtml}
              <div class="job-footer">
                <div class="queue-actions">
                  <button type="button" class="btn btn-ghost btn-sm" data-job-action="add-dish" data-job-id="${job.id}">+ 补录一道菜</button>
                  ${job.status === 'error' ? `<button type="button" class="btn btn-secondary btn-sm" data-job-action="retry" data-job-id="${job.id}">重新 AI 识别</button>` : ''}
                  ${
                    job.status === 'error' &&
                    state.imageEditConfig?.hasApiKey &&
                    !/modelscope\.cn/i.test(state.aiConfig?.baseUrl || '')
                      ? `<button type="button" class="btn btn-primary btn-sm" data-job-action="switch-modelscope-retry" data-job-id="${job.id}">一键改用魔搭识菜并重试</button>`
                      : ''
                  }
                </div>
                <button type="button" class="btn btn-primary" data-job-action="commit" data-job-id="${job.id}">确认入库本餐</button>
              </div>
            </div>`;
        }

        return `
          <article class="job-card" data-job-id="${job.id}">
            <div class="job-head">
              <div class="job-head-left">
                <img class="job-thumb" src="${imgSrc}" alt="${escapeHtml(job.fileName)}" data-lightbox="${imgSrc}" />
                <div class="job-meta-inputs">
                  <input type="date" class="input" data-job-meta="mealDate" data-job-id="${job.id}" value="${escapeHtml(job.mealDate)}" ${job.status === 'saved' ? 'disabled' : ''} />
                  <select class="select" data-job-meta="mealSlot" data-job-id="${job.id}" ${job.status === 'saved' ? 'disabled' : ''}>
                    ${['早餐', '午餐', '晚餐', '加餐'].map((s) => `<option value="${s}" ${job.mealSlot === s ? 'selected' : ''}>${s}</option>`).join('')}
                  </select>
                </div>
              </div>
              <div class="queue-actions">
                <span class="status-badge ${badge.cls}">${escapeHtml(badge.text)}</span>
                <button type="button" class="icon-btn" title="从队列移除" data-job-action="remove-job" data-job-id="${job.id}">✕</button>
              </div>
            </div>
            ${bodyHtml}
          </article>`;
      })
      .join('');
  }

  async function commitUploadJob(job) {
    if (job.dishes.some((d) => d.refining)) {
      toast('还有菜品封面正在 AI 精修中，请稍等几秒完成后再入库', 'info');
      return false;
    }

    const rawValid = job.dishes.filter((d) => String(d.name || '').trim());
    if (!rawValid.length) {
      toast('请至少保留一道填好菜名的菜品', 'error');
      return false;
    }

    const validItems = [];
    for (const d of rawValid) {
      let coverImage = '';
      let replaceCover = false;

      if (d.coverMode === 'refined' && d.refinedCoverPath) {
        coverImage = d.refinedCoverPath;
        replaceCover = true;
      } else if (d.cropDataUrl) {
        if (!d.uploadedCropPath) {
          const up = await api('/api/uploads/data-url', {
            method: 'POST',
            body: { imageDataUrl: d.cropDataUrl, prefix: 'crop' },
          });
          d.uploadedCropPath = up.filename;
        }
        coverImage = d.uploadedCropPath;
        replaceCover = !d.duplicateMatch?.coverImage;
      }

      validItems.push({
        name: String(d.name || '').trim(),
        aliases: d.aliases || [],
        category: d.category,
        mainIngredients: d.mainIngredients || [],
        seasonings: d.seasonings || [],
        effort: d.effort,
        tags: d.tags || [],
        notes: d.notes || '',
        coverImage,
        replaceCover,
        action: d.duplicateMatch && d.action === 'merge' ? 'merge' : 'create',
        mergeTargetId: d.duplicateMatch && d.action === 'merge' ? d.duplicateMatch.dishId : null,
      });
    }

    const res = await api('/api/meals/commit', {
      method: 'POST',
      body: {
        mealDate: job.mealDate,
        mealSlot: job.mealSlot,
        imagePath: job.imagePath,
        items: validItems,
      },
    });
    job.status = 'saved';
    const createdN = res.createdDishes?.length || 0;
    const mergedN = res.mergedDishes?.length || 0;
    toast(`本餐已入库：新增 ${createdN} 道，去重合并 ${mergedN} 道`, 'success');
    await Promise.all([loadDishes(), loadMeals()]);
    renderUploadQueue();
    return true;
  }

  // Dropzone events
  const dropzone = $('#dropzone');
  $('#meal-photo-input').addEventListener('change', (e) => {
    enqueuePhotoFiles(e.target.files);
    e.target.value = '';
  });
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    enqueuePhotoFiles(e.dataTransfer.files);
  });

  // Delegated queue events
  $('#upload-queue').addEventListener('input', (e) => {
    const row = e.target.closest('.rec-dish-row');
    if (row) {
      const job = state.uploadJobs.find((j) => j.id === row.dataset.jobId);
      const dish = job?.dishes[Number(row.dataset.didx)];
      if (!dish) return;
      const field = e.target.dataset.field;
      if (field === 'mainIngredients' || field === 'seasonings') {
        dish[field] = splitTags(e.target.value);
      } else if (field) {
        dish[field] = e.target.value;
      }
      return;
    }
    const metaField = e.target.dataset.jobMeta;
    if (metaField) {
      const job = state.uploadJobs.find((j) => j.id === e.target.dataset.jobId);
      if (job) job[metaField] = e.target.value;
    }
  });

  // Live duplicate check when user edits a recognized dish name and blurs
  $('#upload-queue').addEventListener(
    'blur',
    async (e) => {
      if (e.target.dataset.field !== 'name') return;
      const row = e.target.closest('.rec-dish-row');
      if (!row) return;
      const job = state.uploadJobs.find((j) => j.id === row.dataset.jobId);
      const dish = job?.dishes[Number(row.dataset.didx)];
      if (!dish || !dish.name.trim()) return;
      try {
        const res = await api('/api/dishes/check-duplicate', {
          method: 'POST',
          body: { name: dish.name.trim(), aliases: dish.aliases || [] },
        });
        dish.duplicateMatch = res.duplicateMatch || null;
        if (dish.duplicateMatch) {
          dish.action = 'merge';
          dish.mergeTargetId = dish.duplicateMatch.dishId;
        } else {
          dish.action = 'create';
          dish.mergeTargetId = null;
        }
        renderUploadQueue();
      } catch {
        // Ignore transient blur check errors
      }
    },
    true
  );

  $('#upload-queue').addEventListener('click', async (e) => {
    const img = e.target.closest('[data-lightbox]');
    if (img) {
      openLightbox(img.dataset.lightbox);
      return;
    }
    const btn = e.target.closest('[data-job-action]');
    if (!btn) return;
    const action = btn.dataset.jobAction;
    const job = state.uploadJobs.find((j) => j.id === btn.dataset.jobId);
    if (!job) return;

    if (action === 'remove-job') {
      URL.revokeObjectURL(job.previewUrl);
      state.uploadJobs = state.uploadJobs.filter((j) => j.id !== job.id);
      renderUploadQueue();
    } else if (action === 'add-dish') {
      job.dishes.push(makeBlankRecognizedDish());
      renderUploadQueue();
    } else if (action === 'remove-dish') {
      job.dishes.splice(Number(btn.dataset.didx), 1);
      renderUploadQueue();
    } else if (action === 'toggle-dup') {
      const dish = job.dishes[Number(btn.dataset.didx)];
      if (dish) {
        dish.action = dish.action === 'merge' ? 'create' : 'merge';
        renderUploadQueue();
      }
    } else if (action === 'crop-dish') {
      openCropModal(job, Number(btn.dataset.didx));
    } else if (action === 'refine-dish') {
      refineSingleRecognizedDish(job, Number(btn.dataset.didx));
    } else if (action === 'toggle-cover-mode') {
      const dish = job.dishes[Number(btn.dataset.didx)];
      if (dish && dish.refinedCoverPath) {
        dish.coverMode = dish.coverMode === 'refined' ? 'crop' : 'refined';
        renderUploadQueue();
      }
    } else if (action === 'retry') {
      job.status = 'queued';
      job.dishes = [];
      renderUploadQueue();
      processUploadQueue();
    } else if (action === 'switch-modelscope-retry') {
      btn.disabled = true;
      try {
        await api('/api/settings/ai/use-modelscope', { method: 'POST', body: {} });
        await loadAiSettings();
        toast('已一键切换为魔搭免费视觉识菜（自动复用魔搭 Token），正在重新识别…', 'success');
        job.status = 'queued';
        job.dishes = [];
        renderUploadQueue();
        processUploadQueue();
      } catch (err) {
        toast(err.message || '切换失败', 'error');
        btn.disabled = false;
      }
    } else if (action === 'commit') {
      btn.disabled = true;
      try {
        await commitUploadJob(job);
      } catch (err) {
        toast(err.message, 'error');
        btn.disabled = false;
      }
    }
  });

  $('#btn-commit-all').addEventListener('click', async () => {
    const targets = state.uploadJobs.filter((j) => j.status === 'ready');
    for (const job of targets) {
      try {
        await commitUploadJob(job);
      } catch (err) {
        toast(`${job.fileName} 入库失败：${err.message}`, 'error');
      }
    }
  });

  $('#btn-clear-queue').addEventListener('click', () => {
    for (const j of state.uploadJobs) URL.revokeObjectURL(j.previewUrl);
    state.uploadJobs = [];
    renderUploadQueue();
  });

  // ===== TAB 3: COOKBOOK & MEAL DIARY =====
  $$('.subtab').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.cookbookSubtab = btn.dataset.subtab;
      $$('.subtab').forEach((b) => b.classList.toggle('active', b === btn));
      $('#cookbook-dishes-pane').classList.toggle('hidden', state.cookbookSubtab !== 'dishes');
      $('#cookbook-meals-pane').classList.toggle('hidden', state.cookbookSubtab !== 'meals');
      if (state.cookbookSubtab === 'meals') loadMeals();
    });
  });

  function renderCategoryPills(totalCount) {
    const container = $('#category-filter-pills');
    const items = [
      { key: '全部', label: `全部 (${totalCount})` },
      ...CATEGORIES.map((c) => ({ key: c, label: `${c} (${state.categoryCounts[c] || 0})` })),
    ];
    container.innerHTML = items
      .map(
        (it) =>
          `<button type="button" class="pill ${state.cookbookCategory === it.key ? 'active' : ''}" data-cat="${escapeHtml(it.key)}">${escapeHtml(it.label)}</button>`
      )
      .join('');
  }

  $('#category-filter-pills').addEventListener('click', (e) => {
    const btn = e.target.closest('.pill');
    if (!btn) return;
    state.cookbookCategory = btn.dataset.cat;
    loadDishes();
  });

  let searchTimer = null;
  $('#cookbook-search').addEventListener('input', (e) => {
    state.cookbookSearch = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadDishes(), 180);
  });

  $('#cookbook-sort').addEventListener('change', (e) => {
    state.cookbookSort = e.target.value;
    loadDishes();
  });

  function renderCookbookGrid() {
    const grid = $('#dish-grid');
    if (!state.dishes.length) {
      grid.innerHTML = `
        <div class="empty-stage">
          <p class="empty-title">没有找到匹配的菜品</p>
          <p class="empty-sub">换个关键词试试，或点击右上角「+ 手动加一道菜」</p>
        </div>`;
      return;
    }

    grid.innerHTML = state.dishes
      .map((d) => {
        const ings = d.mainIngredients.length
          ? d.mainIngredients.map((i) => `<span class="ing-chip">${escapeHtml(i)}</span>`).join('')
          : '<span class="card-stat-line">未填主料</span>';
        const seas = d.seasonings.length
          ? `<div class="card-stat-line">调料：${escapeHtml(d.seasonings.join('、'))}</div>`
          : '';
        const coverHtml = d.coverImage
          ? `<img class="cookbook-thumb" src="/uploads/${encodeURIComponent(d.coverImage)}" alt="${escapeHtml(d.name)}" data-lightbox="/uploads/${encodeURIComponent(d.coverImage)}" />`
          : '';
        return `
          <article class="cookbook-card">
            ${coverHtml}
            <div class="cookbook-card-head">
              <div>
                <h3 class="cookbook-card-title">${escapeHtml(d.name)}</h3>
                ${d.aliases.length ? `<div class="cookbook-aliases">又名：${escapeHtml(d.aliases.join(' / '))}</div>` : ''}
              </div>
              <div class="card-badges">
                <span class="cat-badge cat-${escapeHtml(d.category)}">${escapeHtml(d.category)}</span>
                <span class="meta-chip">${escapeHtml(d.effort)}</span>
              </div>
            </div>
            <div class="ingredient-chips">${ings}</div>
            ${seas}
            ${d.notes ? `<p class="card-note">${escapeHtml(d.notes)}</p>` : ''}
            <div class="cookbook-footer">
              <span>${formatRelativeDate(d.lastCookedAt)} · 共 ${d.timesCooked} 次</span>
              <button type="button" class="btn btn-ghost btn-sm" data-edit-dish="${d.id}">编辑</button>
            </div>
          </article>`;
      })
      .join('');
  }

  $('#dish-grid').addEventListener('click', (e) => {
    const img = e.target.closest('[data-lightbox]');
    if (img) {
      openLightbox(img.dataset.lightbox);
      return;
    }
    const btn = e.target.closest('[data-edit-dish]');
    if (!btn) return;
    const dish = state.dishes.find((d) => d.id === Number(btn.dataset.editDish));
    if (dish) openDishModal(dish);
  });

  function renderMealsList() {
    const list = $('#meals-list');
    if (!state.meals.length) {
      list.innerHTML = `
        <div class="empty-stage">
          <p class="empty-title">还没有餐桌日记</p>
          <p class="empty-sub">上传餐桌照片或打卡今日菜单后，这里会按日期留存回忆。</p>
        </div>`;
      return;
    }

    list.innerHTML = state.meals
      .map((m) => {
        const photoUrl = m.imagePath ? `/uploads/${encodeURIComponent(m.imagePath)}` : '';
        const dishBadges = m.dishes
          .map(
            (d) =>
              `<span class="cat-badge cat-${escapeHtml(d.category)}">${escapeHtml(d.name)}</span>`
          )
          .join('');
        return `
          <article class="meal-card ${photoUrl ? '' : 'no-photo'}">
            ${photoUrl ? `<img class="meal-photo" src="${photoUrl}" alt="${escapeHtml(m.mealDate)} 餐桌" data-lightbox="${photoUrl}" />` : ''}
            <div>
              <div class="meal-date-row">
                <span class="meal-date-title">${escapeHtml(m.mealDate)} · ${escapeHtml(m.mealSlot)}</span>
                <button type="button" class="btn btn-ghost btn-sm" data-delete-meal="${m.id}">删除记录</button>
              </div>
              <div class="tag-cloud">${dishBadges || '<span class="card-stat-line">未关联菜品</span>'}</div>
              ${m.notes ? `<p class="card-note" style="margin-top:10px">${escapeHtml(m.notes)}</p>` : ''}
            </div>
          </article>`;
      })
      .join('');
  }

  $('#meals-list').addEventListener('click', async (e) => {
    const img = e.target.closest('[data-lightbox]');
    if (img) {
      openLightbox(img.dataset.lightbox);
      return;
    }
    const btn = e.target.closest('[data-delete-meal]');
    if (!btn) return;
    if (!confirm('确定删除这条餐桌日记吗？（菜谱库里的菜不会被删除）')) return;
    await api(`/api/meals/${Number(btn.dataset.deleteMeal)}`, { method: 'DELETE' });
    toast('已删除该条餐桌日记', 'success');
    await loadMeals();
  });

  // ===== Dish Modal (Create / Edit / AI Analyze / Cover Edit) =====
  function syncDishModalCoverUI(coverFilename) {
    const clean = String(coverFilename || '').trim();
    $('#dish-cover-image').value = clean;
    const preview = $('#dish-cover-preview');
    const empty = $('#dish-cover-empty');
    const refineBtn = $('#btn-dish-modal-refine');
    const clearBtn = $('#btn-dish-modal-clear-cover');
    if (clean) {
      const url = `/uploads/${encodeURIComponent(clean)}`;
      preview.src = url;
      preview.dataset.lightbox = url;
      preview.classList.remove('hidden');
      empty.classList.add('hidden');
      refineBtn.classList.remove('hidden');
      clearBtn.classList.remove('hidden');
    } else {
      preview.src = '';
      delete preview.dataset.lightbox;
      preview.classList.add('hidden');
      empty.classList.remove('hidden');
      refineBtn.classList.add('hidden');
      clearBtn.classList.add('hidden');
    }
  }

  function openDishModal(dish = null) {
    $('#dish-edit-id').value = dish ? dish.id : '';
    $('#dish-modal-title').textContent = dish ? `编辑菜品 · ${dish.name}` : '手动添加一道拿手菜';
    $('#dish-name').value = dish ? dish.name : '';
    $('#dish-category').value = dish ? dish.category : '小荤';
    $('#dish-effort').value = dish ? dish.effort : '常规';
    $('#dish-main-ingredients').value = dish ? dish.mainIngredients.join('、') : '';
    $('#dish-seasonings').value = dish ? dish.seasonings.join('、') : '';
    $('#dish-aliases').value = dish ? dish.aliases.join('、') : '';
    $('#dish-tags').value = dish ? dish.tags.join('、') : '';
    $('#dish-notes').value = dish ? dish.notes : '';
    syncDishModalCoverUI(dish ? dish.coverImage : '');
    $('#btn-delete-dish').classList.toggle('hidden', !dish);
    $('#dish-modal').classList.remove('hidden');
    setTimeout(() => $('#dish-name').focus(), 40);
  }

  $('#dish-cover-preview').addEventListener('click', (e) => {
    if (e.target.dataset.lightbox) openLightbox(e.target.dataset.lightbox);
  });

  $('#dish-cover-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file, 960, 0.88);
      const res = await api('/api/uploads/data-url', {
        method: 'POST',
        body: { imageDataUrl: dataUrl, prefix: 'dish' },
      });
      syncDishModalCoverUI(res.filename);
      toast('已上传菜品封面图，点保存生效', 'success');
    } catch (err) {
      toast(err.message || '上传失败', 'error');
    }
  });

  $('#btn-dish-modal-refine').addEventListener('click', async () => {
    const sourceImagePath = $('#dish-cover-image').value.trim();
    if (!sourceImagePath) return;
    if (!state.imageEditConfig?.hasApiKey) {
      toast('请先在「设置与安全」配置魔搭 Token 后再使用 AI 精修封面', 'error');
      return;
    }
    const btn = $('#btn-dish-modal-refine');
    btn.disabled = true;
    btn.textContent = '✨ AI 精修中…';
    try {
      const res = await api('/api/ai/refine-dish-cover', {
        method: 'POST',
        body: {
          sourceImagePath,
          dishName: $('#dish-name').value.trim(),
        },
      });
      syncDishModalCoverUI(res.filename);
      toast('单菜封面 AI 保真精修完成，记得点「保存菜品」', 'success');
    } catch (err) {
      toast(err.message || 'AI 精修失败', 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '✨ AI 保真精修';
    }
  });

  $('#btn-dish-modal-clear-cover').addEventListener('click', () => {
    syncDishModalCoverUI('');
  });

  function closeDishModal() {
    $('#dish-modal').classList.add('hidden');
  }

  $('#btn-add-dish').addEventListener('click', () => openDishModal(null));
  $('#dish-modal-close').addEventListener('click', closeDishModal);
  $('#dish-modal-cancel').addEventListener('click', closeDishModal);
  $('#dish-modal').addEventListener('click', (e) => {
    if (e.target === $('#dish-modal')) closeDishModal();
  });

  $('#btn-ai-fill-dish').addEventListener('click', async () => {
    const name = $('#dish-name').value.trim();
    if (!name) {
      toast('请先填写菜名，再点 AI 补全食材', 'error');
      return;
    }
    const btn = $('#btn-ai-fill-dish');
    btn.disabled = true;
    btn.textContent = 'AI 分析中…';
    try {
      const { analysis } = await api('/api/ai/analyze-dish', {
        method: 'POST',
        body: { name },
      });
      if (analysis.category) $('#dish-category').value = analysis.category;
      if (analysis.effort) $('#dish-effort').value = analysis.effort;
      if (analysis.mainIngredients?.length) $('#dish-main-ingredients').value = analysis.mainIngredients.join('、');
      if (analysis.seasonings?.length) $('#dish-seasonings').value = analysis.seasonings.join('、');
      if (analysis.aliases?.length && !$('#dish-aliases').value.trim()) {
        $('#dish-aliases').value = analysis.aliases.join('、');
      }
      if (analysis.tags?.length && !$('#dish-tags').value.trim()) {
        $('#dish-tags').value = analysis.tags.join('、');
      }
      if (analysis.notes && !$('#dish-notes').value.trim()) {
        $('#dish-notes').value = analysis.notes;
      }
      toast('已通过 AI 自动补全食材与分类', 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'AI 补全食材';
    }
  });

  $('#dish-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('#dish-edit-id').value;
    const payload = {
      name: $('#dish-name').value.trim(),
      category: $('#dish-category').value,
      effort: $('#dish-effort').value,
      mainIngredients: splitTags($('#dish-main-ingredients').value),
      seasonings: splitTags($('#dish-seasonings').value),
      aliases: splitTags($('#dish-aliases').value),
      tags: splitTags($('#dish-tags').value),
      notes: $('#dish-notes').value.trim(),
      coverImage: $('#dish-cover-image').value.trim(),
    };

    try {
      let saved;
      if (id) {
        const res = await api(`/api/dishes/${id}`, { method: 'PUT', body: payload });
        saved = res.dish;
        toast(`已更新「${saved.name}」`, 'success');
      } else {
        const res = await api('/api/dishes', { method: 'POST', body: payload });
        saved = res.dish;
        toast(`已添加「${saved.name}」到家庭菜谱`, 'success');
      }
      closeDishModal();
      await loadDishes();
      // Sync edited dish if currently displayed on Today stage
      state.drawnMenu = state.drawnMenu.map((m) =>
        m.dish.id === saved.id ? { ...m, dish: saved } : m
      );
      renderMenuStage();
      if (state.shoppingVisible) renderShoppingList();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  $('#btn-delete-dish').addEventListener('click', async () => {
    const id = $('#dish-edit-id').value;
    if (!id) return;
    if (!confirm('确定要从菜谱库删除这道菜吗？')) return;
    try {
      await api(`/api/dishes/${id}`, { method: 'DELETE' });
      closeDishModal();
      state.drawnMenu = state.drawnMenu.filter((m) => m.dish.id !== Number(id));
      renderMenuStage();
      await loadDishes();
      toast('已删除菜品', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  // ===== TAB 4: SETTINGS & SECURITY =====
  $('#ai-settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#btn-save-ai');
    btn.disabled = true;
    try {
      await api('/api/settings/ai', {
        method: 'PUT',
        body: {
          provider: $('#ai-provider').value,
          baseUrl: $('#ai-base-url').value.trim(),
          model: $('#ai-model').value.trim(),
          apiKey: $('#ai-api-key').value.trim(),
        },
      });
      toast('AI 接口配置已安全保存到后端', 'success');
      await loadAiSettings();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  $('#btn-test-ai').addEventListener('click', async () => {
    const btn = $('#btn-test-ai');
    const resultEl = $('#ai-test-result');
    btn.disabled = true;
    btn.textContent = '正在测试连接…';
    resultEl.classList.add('hidden');
    try {
      const res = await api('/api/settings/ai/test', {
        method: 'POST',
        body: {
          provider: $('#ai-provider').value,
          baseUrl: $('#ai-base-url').value.trim(),
          model: $('#ai-model').value.trim(),
          apiKey: $('#ai-api-key').value.trim(),
        },
      });
      resultEl.className = 'test-result ok form-field-wide';
      resultEl.textContent = `连接成功！响应耗时 ${res.latencyMs}ms，模型回复：${res.reply || 'OK'}`;
    } catch (err) {
      resultEl.className = 'test-result error form-field-wide';
      resultEl.textContent = `连接失败：${err.message}`;
    } finally {
      resultEl.classList.remove('hidden');
      btn.disabled = false;
      btn.textContent = '测试连通性';
    }
  });

  $('#ie-settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#btn-save-ie');
    btn.disabled = true;
    try {
      await api('/api/settings/image-edit', {
        method: 'PUT',
        body: {
          provider: $('#ie-provider').value,
          baseUrl: $('#ie-base-url').value.trim(),
          model: $('#ie-model').value.trim(),
          bgStyle: $('#ie-bg-style').value,
          autoRefine: $('#ie-auto-refine').checked,
          apiKey: $('#ie-api-key').value.trim(),
        },
      });
      toast('单菜封面精修配置已安全保存到后端', 'success');
      await loadImageEditSettings();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  $('#btn-test-ie').addEventListener('click', async () => {
    const btn = $('#btn-test-ie');
    const resultEl = $('#ie-test-result');
    btn.disabled = true;
    btn.textContent = '正在测试修图连接…';
    resultEl.classList.add('hidden');
    try {
      const res = await api('/api/settings/image-edit/test', {
        method: 'POST',
        body: {
          provider: $('#ie-provider').value,
          baseUrl: $('#ie-base-url').value.trim(),
          model: $('#ie-model').value.trim(),
          apiKey: $('#ie-api-key').value.trim(),
        },
      });
      resultEl.className = 'test-result ok form-field-wide';
      resultEl.textContent = `连接成功（${res.latencyMs}ms）：${res.detail || '鉴权通过'}`;
    } catch (err) {
      resultEl.className = 'test-result error form-field-wide';
      resultEl.textContent = `连接失败：${err.message}`;
    } finally {
      resultEl.classList.remove('hidden');
      btn.disabled = false;
      btn.textContent = '测试修图连通性';
    }
  });

  function updatePasswordSettingsUI() {
    const form = $('#password-change-form');
    if (state.auth.passwordManagedByEnv) {
      $('#password-policy-desc').textContent =
        '当前密码由环境变量 APP_PASSWORD 统一管理，如需修改请更新 docker-compose.yml 后重启容器。';
      form.classList.add('hidden');
    } else {
      form.classList.remove('hidden');
    }
  }

  $('#password-change-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/auth/change-password', {
        method: 'POST',
        body: {
          currentPassword: $('#cur-password').value,
          newPassword: $('#new-password').value,
        },
      });
      $('#cur-password').value = '';
      $('#new-password').value = '';
      toast('家庭访问密码已更新', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  $('#btn-logout').addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST' });
    state.auth.authenticated = false;
    showAuthGate(true);
    toast('已安全退出登录', 'info');
  });

  $('#backup-import-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await api('/api/backup/import', { method: 'POST', body: parsed });
      await loadDishes();
      toast(`导入完成：新增 ${res.created} 道，合并更新 ${res.updated} 道`, 'success');
    } catch (err) {
      toast(`导入失败：${err.message}`, 'error');
    }
  });

  // ===== Interactive Crop Modal =====
  function getCropImgMetrics() {
    const stage = $('#crop-stage');
    const img = $('#crop-stage-img');
    const sRect = stage.getBoundingClientRect();
    const iRect = img.getBoundingClientRect();
    return {
      offsetX: iRect.left - sRect.left,
      offsetY: iRect.top - sRect.top,
      width: iRect.width,
      height: iRect.height,
      left: iRect.left,
      top: iRect.top,
    };
  }

  function renderCropBoxUI() {
    const boxEl = $('#crop-box');
    const sess = state.cropSession;
    if (!sess || !sess.bbox) {
      boxEl.classList.add('hidden');
      return;
    }
    const m = getCropImgMetrics();
    if (!m.width || !m.height) return;
    const [x1, y1, x2, y2] = sess.bbox;
    boxEl.style.left = `${m.offsetX + (x1 / 1000) * m.width}px`;
    boxEl.style.top = `${m.offsetY + (y1 / 1000) * m.height}px`;
    boxEl.style.width = `${((x2 - x1) / 1000) * m.width}px`;
    boxEl.style.height = `${((y2 - y1) / 1000) * m.height}px`;
    boxEl.classList.remove('hidden');
  }

  function openCropModal(job, dIdx) {
    const dish = job?.dishes?.[dIdx];
    const src = job?.dataUrl || (job?.imagePath ? `/uploads/${encodeURIComponent(job.imagePath)}` : job?.previewUrl);
    if (!dish || !src) return;
    state.cropSession = {
      jobId: job.id,
      dIdx,
      src,
      bbox: dish.bbox ? [...dish.bbox] : [180, 180, 820, 820],
      dragMode: null,
      startNorm: null,
      origBbox: null,
    };
    $('#crop-modal-title').textContent = `框选单菜 · ${dish.name || '当前菜品'}`;
    const img = $('#crop-stage-img');
    img.onload = () => renderCropBoxUI();
    img.src = src;
    $('#crop-modal').classList.remove('hidden');
    if (img.complete) setTimeout(renderCropBoxUI, 30);
  }

  function closeCropModal() {
    $('#crop-modal').classList.add('hidden');
    state.cropSession = null;
  }

  function clientToNorm(clientX, clientY) {
    const m = getCropImgMetrics();
    const nx = Math.max(0, Math.min(1000, Math.round(((clientX - m.left) / Math.max(1, m.width)) * 1000)));
    const ny = Math.max(0, Math.min(1000, Math.round(((clientY - m.top) / Math.max(1, m.height)) * 1000)));
    return [nx, ny];
  }

  const cropStage = $('#crop-stage');
  cropStage.addEventListener('pointerdown', (e) => {
    const sess = state.cropSession;
    if (!sess) return;
    e.preventDefault();
    cropStage.setPointerCapture(e.pointerId);
    const [nx, ny] = clientToNorm(e.clientX, e.clientY);
    const b = sess.bbox;
    if (b && nx >= b[0] && nx <= b[2] && ny >= b[1] && ny <= b[3]) {
      sess.dragMode = 'move';
      sess.startNorm = [nx, ny];
      sess.origBbox = [...b];
    } else {
      sess.dragMode = 'draw';
      sess.startNorm = [nx, ny];
      sess.bbox = [nx, ny, nx, ny];
      renderCropBoxUI();
    }
  });

  cropStage.addEventListener('pointermove', (e) => {
    const sess = state.cropSession;
    if (!sess || !sess.dragMode) return;
    const [nx, ny] = clientToNorm(e.clientX, e.clientY);
    if (sess.dragMode === 'move' && sess.origBbox) {
      const [ox1, oy1, ox2, oy2] = sess.origBbox;
      const bw = ox2 - ox1;
      const bh = oy2 - oy1;
      let dx = nx - sess.startNorm[0];
      let dy = ny - sess.startNorm[1];
      let x1 = Math.max(0, Math.min(1000 - bw, ox1 + dx));
      let y1 = Math.max(0, Math.min(1000 - bh, oy1 + dy));
      sess.bbox = [x1, y1, x1 + bw, y1 + bh];
      renderCropBoxUI();
    } else if (sess.dragMode === 'draw') {
      const [sx, sy] = sess.startNorm;
      sess.bbox = [Math.min(sx, nx), Math.min(sy, ny), Math.max(sx, nx), Math.max(sy, ny)];
      renderCropBoxUI();
    }
  });

  cropStage.addEventListener('pointerup', () => {
    if (state.cropSession) state.cropSession.dragMode = null;
  });

  window.addEventListener('resize', () => {
    if (state.cropSession) renderCropBoxUI();
  });

  $('#crop-reset-btn').addEventListener('click', () => {
    if (!state.cropSession) return;
    state.cropSession.bbox = [0, 0, 1000, 1000];
    renderCropBoxUI();
  });

  $('#crop-modal-close').addEventListener('click', closeCropModal);
  $('#crop-modal-cancel').addEventListener('click', closeCropModal);
  $('#crop-modal').addEventListener('click', (e) => {
    if (e.target === $('#crop-modal')) closeCropModal();
  });

  $('#crop-modal-confirm').addEventListener('click', async () => {
    const sess = state.cropSession;
    if (!sess || !sess.bbox) return;
    const [x1, y1, x2, y2] = sess.bbox;
    if (x2 - x1 < 40 || y2 - y1 < 40) {
      toast('框选区域太小啦，请把整个盘子框进去', 'error');
      return;
    }
    const job = state.uploadJobs.find((j) => j.id === sess.jobId);
    const dish = job?.dishes?.[sess.dIdx];
    if (!job || !dish) return closeCropModal();
    dish.bbox = [x1, y1, x2, y2];
    dish.cropDataUrl = await cropDataUrlByBbox(sess.src, dish.bbox);
    dish.uploadedCropPath = '';
    dish.coverMode = 'crop';
    closeCropModal();
    renderUploadQueue();
    toast('已更新单菜裁剪区域，可点「✨ AI 精修封面」生成净桌封面', 'success');
  });

  // ===== Lightbox =====
  function openLightbox(src) {
    $('#lightbox-img').src = src;
    $('#lightbox').classList.remove('hidden');
  }
  function closeLightbox() {
    $('#lightbox').classList.add('hidden');
    $('#lightbox-img').src = '';
  }
  $('#lightbox-close').addEventListener('click', closeLightbox);
  $('#lightbox').addEventListener('click', (e) => {
    if (e.target === $('#lightbox')) closeLightbox();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeLightbox();
      closeDishModal();
      closeCropModal();
    }
  });

  bootstrap();
})();

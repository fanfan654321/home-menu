(() => {
  const PRESETS = {
    '2m1v': {
      label: '2荤 1素',
      slots: [
        { group: '荤菜', count: 2 },
        { group: '素菜', count: 1 },
      ],
    },
    '1m1v1s': {
      label: '1荤 1素 1汤',
      slots: [
        { group: '荤菜', count: 1 },
        { group: '素菜', count: 1 },
        { group: '汤羹', count: 1 },
      ],
    },
    '2m1v1s': {
      label: '2荤 1素 1汤',
      slots: [
        { group: '荤菜', count: 2 },
        { group: '素菜', count: 1 },
        { group: '汤羹', count: 1 },
      ],
    },
    '3m1v': {
      label: '3荤 1素',
      slots: [
        { group: '荤菜', count: 3 },
        { group: '素菜', count: 1 },
      ],
    },
  };

  const HEADLINES = [
    '这一桌，怎么样？',
    '今天就吃这几道',
    '自家厨房，开饭啦',
    '荤素刚刚好',
    '这桌下饭安排上',
  ];

  const state = {
    dishes: [],
    preset: '2m1v',
    customCounts: { 大荤: 1, 小荤: 1, 素菜: 1, 汤羹: 0, 凉菜: 0, 主食: 0 },
    effort: '全部', // '全部' | '快手' | '硬菜'
    avoidDays: 0, // Default 0: pure 荤素 random across all dishes!
    currentMenu: [], // [{ slotGroup, dish, locked }]
    cookedThisRoll: false,
    isRolling: false,
    lastPosterBlob: null,
    lastPosterDataUrl: '',
  };

  const $ = (id) => document.getElementById(id);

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
      el.style.transition = 'opacity 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 2400);
  }

  function formatTodayDate() {
    const d = new Date();
    const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    return `${d.getMonth() + 1}月${d.getDate()}日 ${weekdays[d.getDay()]}`;
  }

  function getTodayIso() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function formatRelativeDate(dateStr) {
    if (!dateStr) return '尚未打卡';
    const todayIso = getTodayIso();
    if (dateStr === todayIso) return '今天吃过';
    const d1 = new Date(`${todayIso}T00:00:00`);
    const d2 = new Date(`${dateStr}T00:00:00`);
    const diff = Math.round((d1 - d2) / (24 * 60 * 60 * 1000));
    if (Number.isNaN(diff)) return dateStr;
    if (diff === 1) return '昨天吃过';
    if (diff > 1 && diff <= 30) return `${diff}天前吃过`;
    if (diff > 30) return '很久没吃';
    return dateStr;
  }

  function isHeartyDish(dish) {
    return dish.effort === '耗时' || (Array.isArray(dish.tags) && dish.tags.includes('硬菜'));
  }

  function getActiveSlots() {
    if (state.preset !== 'custom' && PRESETS[state.preset]) {
      return PRESETS[state.preset].slots;
    }
    const out = [];
    for (const [group, count] of Object.entries(state.customCounts)) {
      if (count > 0) out.push({ group, count });
    }
    return out.length ? out : [{ group: '荤菜', count: 2 }, { group: '素菜', count: 1 }];
  }

  function getComboLabel() {
    if (state.preset !== 'custom' && PRESETS[state.preset]) {
      return PRESETS[state.preset].label;
    }
    const parts = [];
    for (const [cat, count] of Object.entries(state.customCounts)) {
      if (count > 0) parts.push(`${count}${cat}`);
    }
    return parts.length ? parts.join(' ') : '2荤 1素';
  }

  function updateCustomTotalBadge() {
    const total = Object.values(state.customCounts).reduce((a, b) => a + b, 0);
    $('custom-total-badge').textContent = `共 ${total} 道`;
  }

  function renderActiveFilterChips() {
    const box = $('active-filter-chips');
    const chips = [];
    if (state.effort === '快手') chips.push('⚡ 快手');
    if (state.effort === '硬菜') chips.push('🔥 硬菜');
    if (state.avoidDays > 0) chips.push(`避开近${state.avoidDays}天`);
    box.innerHTML = chips
      .map((c) => `<button type="button" class="active-chip" data-open-prefs="1">${escapeHtml(c)}</button>`)
      .join('');
  }

  function syncUiState() {
    document.querySelectorAll('#preset-pills .dock-pill').forEach((p) => {
      p.classList.toggle('active', p.dataset.preset === state.preset);
    });
    document.querySelectorAll('#custom-panel .glass-stepper').forEach((el) => {
      const cat = el.dataset.cat;
      el.querySelector('.step-num').textContent = String(state.customCounts[cat] || 0);
    });
    document.querySelectorAll('#effort-segs .apple-seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.effort === state.effort);
    });
    document.querySelectorAll('#avoid-segs .apple-seg-btn').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.avoid) === state.avoidDays);
    });
    $('combo-label').textContent = getComboLabel();
    updateCustomTotalBadge();
    renderActiveFilterChips();
  }

  function setCookedUi(isCooked) {
    state.cookedThisRoll = isCooked;
    const btn = $('btn-cook');
    const lbl = $('btn-cook-label');
    btn.classList.toggle('is-cooked', isCooked);
    btn.disabled = isCooked;
    lbl.textContent = isCooked ? '已打卡' : '就吃这顿';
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

  function coverSrc(dish) {
    return dish && dish.coverImage ? `/uploads/${encodeURIComponent(dish.coverImage)}` : '';
  }

  function preloadDishCovers(dishes) {
    dishes.slice(0, 36).forEach((d) => {
      if (!d.coverImage) return;
      const im = new Image();
      im.src = coverSrc(d);
    });
  }

  function attachCardTilt(card) {
    if (window.matchMedia('(hover: none)').matches) return;
    card.addEventListener('pointermove', (e) => {
      if (card.classList.contains('is-rolling')) return;
      const rect = card.getBoundingClientRect();
      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;
      card.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
      card.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
      const rx = (0.5 - py) * 7;
      const ry = (px - 0.5) * 7;
      card.style.transform = `translateY(-4px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
    });
    card.addEventListener('pointerleave', () => {
      card.style.transform = '';
    });
  }

  function renderMenuStage({ animateSettle = false, settledIndices = null } = {}) {
    const stage = $('menu-stage');
    const items = state.currentMenu;

    if (!items.length) {
      stage.className = 'plate-gallery';
      stage.innerHTML = '<div class="stage-placeholder">菜谱库暂时还没有菜品，去右上角「后台」录入吧。</div>';
      return;
    }

    const len = items.length;
    const countClass =
      len === 1 ? 'count-1' : len === 2 ? 'count-2' : len === 3 ? 'count-3' : len === 4 ? 'count-4' : 'count-many';
    stage.className = `plate-gallery ${countClass}`;
    stage.innerHTML = '';

    items.forEach((entry, idx) => {
      const d = entry.dish;
      const card = document.createElement('article');
      const shouldSweep = animateSettle && (!settledIndices || settledIndices.includes(idx)) && !entry.locked;
      card.className =
        'glass-card' + (entry.locked ? ' is-locked' : '') + (shouldSweep ? ' just-settled' : '');
      card.dataset.idx = String(idx);
      card.style.animationDelay = `${idx * 65}ms`;

      const src = coverSrc(d);
      const hearty = isHeartyDish(d);
      const rel = formatRelativeDate(d.lastCookedAt);

      card.innerHTML = `
        <button type="button" class="plate-frame" data-action="detail" data-idx="${idx}" aria-label="查看${escapeHtml(d.name)}详情">
          ${
            src
              ? `<img class="plate-img" src="${src}" alt="${escapeHtml(d.name)}" />`
              : `<div class="plate-fallback">${escapeHtml(d.name.slice(0, 2))}</div>`
          }
          <span class="float-tag tag-${escapeHtml(d.category)}">${escapeHtml(d.category)}${hearty ? ' · 硬菜' : ''}</span>
          ${entry.locked ? '<span class="float-lock-pill">已锁定</span>' : ''}
        </button>

        <div class="card-body">
          <div class="card-title-row">
            <h2 class="card-dish-name" data-action="detail" data-idx="${idx}">${escapeHtml(d.name)}</h2>
          </div>
          <p class="card-sub">
            <span>${escapeHtml(rel)}</span>
            <span>·</span>
            <span>做过 ${d.timesCooked || 1} 次</span>
          </p>
        </div>

        <div class="card-controls">
          <button type="button" class="glass-mini-btn ${entry.locked ? 'active-lock' : ''}" data-action="lock" data-idx="${idx}">
            ${entry.locked ? '🔒 已锁' : '🔓 锁住'}
          </button>
          <button type="button" class="glass-mini-btn" data-action="reroll" data-idx="${idx}">
            🔄 换一道
          </button>
        </div>
      `;

      attachCardTilt(card);
      stage.appendChild(card);
    });
  }

  // Smooth real-photo roulette shuffle animation while fetching new roll
  function startRouletteVisual(unlockedCardEls) {
    const pool = state.dishes.filter((d) => d.coverImage);
    if (!pool.length || !unlockedCardEls.length) return () => {};

    unlockedCardEls.forEach((c) => {
      c.style.transform = '';
      c.classList.add('is-rolling');
    });

    const timer = setInterval(() => {
      unlockedCardEls.forEach((c) => {
        const randDish = pool[Math.floor(Math.random() * pool.length)];
        const img = c.querySelector('.plate-img');
        const title = c.querySelector('.card-dish-name');
        if (img && randDish.coverImage) img.src = coverSrc(randDish);
        if (title) title.textContent = randDish.name;
      });
    }, 78);

    return () => {
      clearInterval(timer);
      unlockedCardEls.forEach((c) => c.classList.remove('is-rolling'));
    };
  }

  async function rollMenu(preserveLocked = true, withRoulette = true) {
    if (state.isRolling) return;
    state.isRolling = true;

    const rollBtn = $('btn-roll');
    rollBtn.classList.remove('spinning');
    void rollBtn.offsetWidth;
    rollBtn.classList.add('spinning');

    const targetSlots = getActiveSlots();
    const lockedEntries = preserveLocked ? state.currentMenu.filter((x) => x.locked) : [];

    const neededGroups = [];
    for (const s of targetSlots) {
      for (let i = 0; i < s.count; i++) neededGroups.push(s.group);
    }

    const keptLocked = [];
    const remainingGroups = [...neededGroups];
    for (const entry of lockedEntries) {
      const matchIdx = remainingGroups.findIndex(
        (g) =>
          g === '任意' ||
          g === entry.slotGroup ||
          g === entry.dish.category ||
          (g === '荤菜' && (entry.dish.category === '大荤' || entry.dish.category === '小荤'))
      );
      if (matchIdx >= 0) {
        keptLocked.push(entry);
        remainingGroups.splice(matchIdx, 1);
      } else if (remainingGroups.length > 0) {
        keptLocked.push(entry);
        remainingGroups.pop();
      }
    }

    const slotMap = new Map();
    for (const g of remainingGroups) {
      slotMap.set(g, (slotMap.get(g) || 0) + 1);
    }
    const reqSlots = [...slotMap.entries()].map(([group, count]) => ({ group, count }));
    const excludeIds = keptLocked.map((x) => x.dish.id);

    // Trigger roulette animation on currently displayed unlocked cards
    const unlockedEls = withRoulette
      ? [...document.querySelectorAll('#menu-stage .glass-card:not(.is-locked)')]
      : [];
    const stopRoulette = withRoulette ? startRouletteVisual(unlockedEls) : () => {};
    const minSpinDelay = withRoulette && unlockedEls.length ? new Promise((r) => setTimeout(r, 480)) : Promise.resolve();

    try {
      const fetchPromise =
        reqSlots.length > 0
          ? api('/api/public/random', {
              method: 'POST',
              body: JSON.stringify({
                slots: reqSlots,
                avoidDays: state.avoidDays,
                effort: state.effort,
                excludeIds,
              }),
            })
          : Promise.resolve({ items: [], notices: [] });

      const [res] = await Promise.all([fetchPromise, minSpinDelay]);
      stopRoulette();

      const newlyPicked = (res.items || []).map((it) => ({
        slotGroup: it.slotGroup,
        dish: it.dish,
        locked: false,
      }));

      state.currentMenu = [...keptLocked, ...newlyPicked];
      setCookedUi(false);
      renderNotices(res.notices || []);

      // Rotate tasteful headline subtly
      const curTitle = $('stage-headline').textContent;
      const nextTitles = HEADLINES.filter((h) => h !== curTitle);
      $('stage-headline').textContent = nextTitles[Math.floor(Math.random() * nextTitles.length)];

      renderMenuStage({ animateSettle: withRoulette });
      saveSession();
    } catch (err) {
      stopRoulette();
      showToast(err.message || '随机配菜失败');
    } finally {
      state.isRolling = false;
    }
  }

  async function rerollSingle(idx) {
    if (state.isRolling) return;
    const target = state.currentMenu[idx];
    if (!target) return;
    state.isRolling = true;

    const cardEl = document.querySelector(`#menu-stage .glass-card[data-idx="${idx}"]`);
    const stopRoulette = cardEl ? startRouletteVisual([cardEl]) : () => {};
    const minDelay = new Promise((r) => setTimeout(r, 340));

    const excludeIds = state.currentMenu.map((x) => x.dish.id);
    try {
      const [res] = await Promise.all([
        api('/api/public/random', {
          method: 'POST',
          body: JSON.stringify({
            slots: [{ group: target.slotGroup || target.dish.category, count: 1 }],
            avoidDays: state.avoidDays,
            effort: state.effort,
            excludeIds,
          }),
        }),
        minDelay,
      ]);
      stopRoulette();

      if (res.items && res.items[0]) {
        state.currentMenu[idx] = {
          slotGroup: res.items[0].slotGroup,
          dish: res.items[0].dish,
          locked: false,
        };
        setCookedUi(false);
        renderMenuStage({ animateSettle: true, settledIndices: [idx] });
        saveSession();
      } else {
        showToast('同分类里没有其他备选菜了');
        renderMenuStage();
      }
    } catch (err) {
      stopRoulette();
      showToast(err.message || '换菜失败');
    } finally {
      state.isRolling = false;
    }
  }

  function openDishDetail(idx) {
    const entry = state.currentMenu[idx];
    if (!entry) return;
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

    $('detail-modal').classList.remove('hidden');
  }

  async function handleCookCheckIn() {
    if (!state.currentMenu.length || state.cookedThisRoll) return;
    const dishIds = state.currentMenu.map((x) => x.dish.id);
    const mealDate = getTodayIso();
    try {
      await api('/api/public/cook', {
        method: 'POST',
        body: JSON.stringify({ dishIds, mealDate, mealSlot: '正餐' }),
      });
      state.currentMenu.forEach((entry) => {
        entry.dish.lastCookedAt = mealDate;
        entry.dish.timesCooked = (entry.dish.timesCooked || 0) + 1;
      });
      setCookedUi(true);
      renderMenuStage();
      saveSession();
      showToast('已记录今天这桌，祝用餐愉快！');
    } catch (err) {
      showToast(err.message || '打卡失败');
    }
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

  async function generateMenuPoster() {
    if (!state.currentMenu.length) return;
    $('poster-modal').classList.remove('hidden');
    $('poster-loading').classList.remove('hidden');
    $('poster-img').classList.add('hidden');

    const items = state.currentMenu;
    const count = items.length;
    const W = 1080;
    const padX = 68;
    const headerH = 264;
    const footerH = 128;

    const useGrid = count >= 4;
    const rowH = 264;
    const rowGap = 24;
    const cardW = (W - padX * 2 - 24) / 2;
    const cardH = cardW + 116;
    const gridRows = Math.ceil(count / 2);

    const contentH = useGrid
      ? gridRows * cardH + (gridRows - 1) * 24
      : count * rowH + (count - 1) * rowGap;
    const H = headerH + contentH + footerH;

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    // Luminous pearl-champagne Apple Glass gradient background
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#F8F4ED');
    bg.addColorStop(0.5, '#F1EAE0');
    bg.addColorStop(1, '#F6F1E9');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Soft ambient aurora glows
    const g1 = ctx.createRadialGradient(180, 140, 20, 180, 140, 460);
    g1.addColorStop(0, 'rgba(255, 198, 150, 0.36)');
    g1.addColorStop(1, 'rgba(255, 198, 150, 0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, W, H);

    const g2 = ctx.createRadialGradient(W - 140, H - 200, 20, W - 140, H - 200, 480);
    g2.addColorStop(0, 'rgba(170, 212, 186, 0.28)');
    g2.addColorStop(1, 'rgba(170, 212, 186, 0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, W, H);

    // Header badge pill
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const pillText = `家味 · ${formatTodayDate()}`;
    ctx.font = '500 22px -apple-system, "Noto Sans SC", sans-serif';
    const pw = ctx.measureText(pillText).width + 44;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
    roundRectPath(ctx, (W - pw) / 2, 66, pw, 44, 22);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#5F544A';
    ctx.fillText(pillText, W / 2, 89);

    // Big clean title (NO lunch/dinner!)
    ctx.fillStyle = '#1C1815';
    ctx.font = '700 48px "Noto Serif SC", "Songti SC", serif';
    ctx.fillText('今日推荐菜单', W / 2, 162);

    ctx.fillStyle = '#7C7064';
    ctx.font = '500 23px -apple-system, "Noto Sans SC", sans-serif';
    ctx.fillText(`${getComboLabel()}  ·  共 ${count} 道自家拿手菜`, W / 2, 214);

    const loadedImgs = await Promise.all(items.map((x) => loadImage(coverSrc(x.dish))));

    if (useGrid) {
      items.forEach((entry, i) => {
        const d = entry.dish;
        const r = Math.floor(i / 2);
        const c = i % 2;
        const isLastOdd = count % 2 === 1 && i === count - 1;
        const x = isLastOdd ? (W - cardW) / 2 : padX + c * (cardW + 24);
        const y = headerH + r * (cardH + 24);

        ctx.save();
        ctx.fillStyle = 'rgba(255, 253, 250, 0.78)';
        ctx.shadowColor = 'rgba(34, 24, 14, 0.09)';
        ctx.shadowBlur = 32;
        ctx.shadowOffsetY = 12;
        roundRectPath(ctx, x, y, cardW, cardH, 30);
        ctx.fill();
        ctx.restore();

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.lineWidth = 2;
        roundRectPath(ctx, x, y, cardW, cardH, 30);
        ctx.stroke();

        const imgPad = 18;
        const imgSide = cardW - imgPad * 2;
        const im = loadedImgs[i];
        if (im) {
          ctx.save();
          roundRectPath(ctx, x + imgPad, y + imgPad, imgSide, imgSide, 22);
          ctx.clip();
          const scale = Math.max(imgSide / im.width, imgSide / im.height);
          const sw = im.width * scale;
          const sh = im.height * scale;
          ctx.drawImage(im, x + imgPad + (imgSide - sw) / 2, y + imgPad + (imgSide - sh) / 2, sw, sh);
          ctx.restore();
        }

        ctx.textAlign = 'center';
        ctx.fillStyle = '#1C1815';
        ctx.font = '700 30px "Noto Serif SC", serif';
        ctx.fillText(d.name, x + cardW / 2, y + imgPad + imgSide + 42);

        ctx.fillStyle = '#7C7064';
        ctx.font = '400 19px -apple-system, "Noto Sans SC", sans-serif';
        ctx.fillText(
          `${d.category} · ${(d.mainIngredients || []).slice(0, 3).join(' / ') || '家常风味'}`,
          x + cardW / 2,
          y + imgPad + imgSide + 80
        );
      });
    } else {
      items.forEach((entry, i) => {
        const d = entry.dish;
        const x = padX;
        const y = headerH + i * (rowH + rowGap);
        const w = W - padX * 2;

        ctx.save();
        ctx.fillStyle = 'rgba(255, 253, 250, 0.78)';
        ctx.shadowColor = 'rgba(34, 24, 14, 0.09)';
        ctx.shadowBlur = 32;
        ctx.shadowOffsetY = 12;
        roundRectPath(ctx, x, y, w, rowH, 30);
        ctx.fill();
        ctx.restore();

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.lineWidth = 2;
        roundRectPath(ctx, x, y, w, rowH, 30);
        ctx.stroke();

        const imgSide = rowH - 36;
        const im = loadedImgs[i];
        if (im) {
          ctx.save();
          roundRectPath(ctx, x + 18, y + 18, imgSide, imgSide, 22);
          ctx.clip();
          const scale = Math.max(imgSide / im.width, imgSide / im.height);
          const sw = im.width * scale;
          const sh = im.height * scale;
          ctx.drawImage(im, x + 18 + (imgSide - sw) / 2, y + 18 + (imgSide - sh) / 2, sw, sh);
          ctx.restore();
        }

        const tx = x + 18 + imgSide + 34;
        ctx.textAlign = 'left';

        const badgeText = isHeartyDish(d) ? `${d.category} · 硬菜` : d.category;
        ctx.font = '600 19px -apple-system, "Noto Sans SC", sans-serif';
        const bw = ctx.measureText(badgeText).width + 26;
        ctx.fillStyle = d.category === '素菜' ? 'rgba(47, 122, 77, 0.12)' : 'rgba(200, 75, 49, 0.11)';
        roundRectPath(ctx, tx, y + 48, bw, 34, 17);
        ctx.fill();
        ctx.fillStyle = d.category === '素菜' ? '#24633D' : '#9F321B';
        ctx.fillText(badgeText, tx + 13, y + 66);

        ctx.fillStyle = '#1C1815';
        ctx.font = '700 38px "Noto Serif SC", serif';
        ctx.fillText(d.name, tx, y + 132);

        const mains = (d.mainIngredients || []).slice(0, 4).join('、');
        ctx.fillStyle = '#5F544A';
        ctx.font = '400 21px -apple-system, "Noto Sans SC", sans-serif';
        ctx.fillText(mains ? `主料：${mains}` : '自家私房拿手菜', tx, y + 182);

        ctx.fillStyle = '#8F8378';
        ctx.font = '400 19px -apple-system, "Noto Sans SC", sans-serif';
        ctx.fillText(`做过 ${d.timesCooked || 1} 次 · ${formatRelativeDate(d.lastCookedAt)}`, tx, y + 220);
      });
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = '#8A7E72';
    ctx.font = '500 21px -apple-system, "Noto Sans SC", sans-serif';
    ctx.fillText('家味私有厨房  ·  今天吃这桌行不行？', W / 2, H - 64);

    const dataUrl = canvas.toDataURL('image/png');
    state.lastPosterDataUrl = dataUrl;
    canvas.toBlob((blob) => {
      state.lastPosterBlob = blob;
      const shareBtn = $('btn-share-poster');
      if (navigator.canShare && blob) {
        const testFile = new File([blob], 'today-menu.png', { type: 'image/png' });
        shareBtn.classList.toggle('hidden', !navigator.canShare({ files: [testFile] }));
      }
    }, 'image/png');

    const preview = $('poster-img');
    preview.src = dataUrl;
    $('poster-loading').classList.add('hidden');
    preview.classList.remove('hidden');
  }

  function buildTextMenu() {
    const lines = [`🍽️ 今日推荐菜单（${formatTodayDate()}）`, ''];
    state.currentMenu.forEach((entry, i) => {
      lines.push(`${i + 1}. ${entry.dish.name}（${entry.dish.category}）`);
    });
    lines.push('', '今天吃这几道行不行？');
    return lines.join('\n');
  }

  function saveSession() {
    try {
      sessionStorage.setItem(
        'home_menu_glass_v2',
        JSON.stringify({
          preset: state.preset,
          customCounts: state.customCounts,
          effort: state.effort,
          avoidDays: state.avoidDays,
          currentMenu: state.currentMenu,
        })
      );
    } catch (_) {}
  }

  function restoreSession() {
    try {
      const raw = sessionStorage.getItem('home_menu_glass_v2');
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (parsed.preset) state.preset = parsed.preset;
      if (parsed.customCounts) state.customCounts = parsed.customCounts;
      if (parsed.effort) state.effort = parsed.effort;
      if (typeof parsed.avoidDays === 'number') state.avoidDays = parsed.avoidDays;
      if (Array.isArray(parsed.currentMenu) && parsed.currentMenu.length) {
        state.currentMenu = parsed.currentMenu;
        return true;
      }
    } catch (_) {}
    return false;
  }

  function openPrefs() {
    syncUiState();
    $('prefs-modal').classList.remove('hidden');
  }

  function bindEvents() {
    // Dock quick presets
    $('preset-pills').addEventListener('click', (e) => {
      const btn = e.target.closest('.dock-pill');
      if (!btn) return;
      const p = btn.dataset.preset;
      if (p === 'custom') {
        state.preset = 'custom';
        syncUiState();
        openPrefs();
        return;
      }
      state.preset = p;
      syncUiState();
      rollMenu(true, true);
    });

    // Open prefs sheet
    $('btn-open-prefs').addEventListener('click', openPrefs);
    $('active-filter-chips').addEventListener('click', (e) => {
      if (e.target.closest('[data-open-prefs]')) openPrefs();
    });

    // Custom steppers inside glass prefs sheet
    $('custom-panel').addEventListener('click', (e) => {
      const btn = e.target.closest('.step-circle');
      if (!btn) return;
      const item = btn.closest('.glass-stepper');
      const cat = item.dataset.cat;
      const dir = Number(btn.dataset.dir);
      state.customCounts[cat] = Math.max(0, Math.min(6, (state.customCounts[cat] || 0) + dir));
      state.preset = 'custom';
      syncUiState();
    });

    // Effort segments in prefs sheet
    $('effort-segs').addEventListener('click', (e) => {
      const btn = e.target.closest('.apple-seg-btn');
      if (!btn) return;
      state.effort = btn.dataset.effort;
      syncUiState();
    });

    // Avoid days segments in prefs sheet
    $('avoid-segs').addEventListener('click', (e) => {
      const btn = e.target.closest('.apple-seg-btn');
      if (!btn) return;
      state.avoidDays = Number(btn.dataset.avoid);
      syncUiState();
    });

    $('btn-prefs-reset').addEventListener('click', () => {
      state.preset = '2m1v';
      state.customCounts = { 大荤: 1, 小荤: 1, 素菜: 1, 汤羹: 0, 凉菜: 0, 主食: 0 };
      state.effort = '全部';
      state.avoidDays = 0;
      syncUiState();
      showToast('已恢复默认：纯按 2荤1素 随机');
    });

    $('btn-prefs-apply').addEventListener('click', () => {
      $('prefs-modal').classList.add('hidden');
      syncUiState();
      rollMenu(true, true);
    });

    // Hero roll trigger
    $('btn-roll').addEventListener('click', () => rollMenu(true, true));

    // Spacebar quick roll on desktop
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'Space') return;
      if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(document.activeElement?.tagName)) return;
      const anyOpen = [...document.querySelectorAll('.glass-modal-backdrop')].some(
        (m) => !m.classList.contains('hidden')
      );
      if (anyOpen) return;
      e.preventDefault();
      rollMenu(true, true);
    });

    // Card interactions
    $('menu-stage').addEventListener('click', (e) => {
      const target = e.target.closest('[data-action]');
      if (!target) return;
      const idx = Number(target.dataset.idx);
      const action = target.dataset.action;
      if (action === 'lock') {
        state.currentMenu[idx].locked = !state.currentMenu[idx].locked;
        renderMenuStage();
        saveSession();
      } else if (action === 'reroll') {
        rerollSingle(idx);
      } else if (action === 'detail') {
        openDishDetail(idx);
      }
    });

    // Dock tools
    $('btn-cook').addEventListener('click', handleCookCheckIn);
    $('btn-poster').addEventListener('click', generateMenuPoster);

    // Poster actions
    $('btn-download-poster').addEventListener('click', () => {
      if (!state.lastPosterDataUrl) return;
      const a = document.createElement('a');
      a.href = state.lastPosterDataUrl;
      a.download = `家味-${getTodayIso()}-今日菜单.png`;
      a.click();
      showToast('已保存高清菜单海报');
    });

    $('btn-share-poster').addEventListener('click', async () => {
      if (!state.lastPosterBlob) return;
      try {
        const file = new File([state.lastPosterBlob], `家味-${getTodayIso()}-今日菜单.png`, {
          type: 'image/png',
        });
        await navigator.share({ title: '今日推荐菜单', text: buildTextMenu(), files: [file] });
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

    // Close modals + Escape key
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
        document.querySelectorAll('.glass-modal-backdrop').forEach((m) => m.classList.add('hidden'));
      }
    });
  }

  async function init() {
    $('today-date-label').textContent = formatTodayDate();
    bindEvents();

    const restored = restoreSession();
    syncUiState();

    try {
      const data = await api('/api/public/dishes');
      state.dishes = data.dishes || [];
      $('dish-total-pill').textContent = `${data.totalCount || state.dishes.length} 道拿手菜`;
      preloadDishCovers(state.dishes);

      if (restored) {
        const byId = new Map(state.dishes.map((d) => [d.id, d]));
        state.currentMenu = state.currentMenu
          .map((e) => (byId.has(e.dish.id) ? { ...e, dish: byId.get(e.dish.id) } : null))
          .filter(Boolean);
        if (state.currentMenu.length) {
          renderMenuStage();
          return;
        }
      }
      await rollMenu(false, false);
    } catch (err) {
      $('dish-total-pill').textContent = '连接失败';
      $('menu-stage').innerHTML = `<div class="stage-placeholder">${escapeHtml(err.message || '暂时连不上厨房服务')}</div>`;
    }
  }

  init();
})();

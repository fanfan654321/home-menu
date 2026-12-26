(() => {
  const PRESETS = {
    '2m1v': [
      { group: '荤菜', count: 2 },
      { group: '素菜', count: 1 },
    ],
    '1m1v1s': [
      { group: '荤菜', count: 1 },
      { group: '素菜', count: 1 },
      { group: '汤羹', count: 1 },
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
    '3m1v': [
      { group: '荤菜', count: 3 },
      { group: '素菜', count: 1 },
    ],
  };

  const state = {
    dishes: [],
    preset: '2m1v',
    customCounts: { 大荤: 1, 小荤: 1, 素菜: 1, 汤羹: 0, 凉菜: 0, 主食: 0 },
    effort: '全部', // '全部' | '快手' | '硬菜'
    avoidDays: 3,
    mealSlot: new Date().getHours() < 15 ? '午餐' : '晚餐',
    currentMenu: [], // [{ slotGroup, dish, locked }]
    cookedThisRoll: false,
    lastPosterBlob: null,
    lastPosterDataUrl: '',
  };

  const $ = (id) => document.getElementById(id);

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

  function formatTodayHeader() {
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
    if (diff > 30) return '很久没吃了';
    return dateStr;
  }

  function getActiveSlots() {
    if (state.preset !== 'custom') {
      return PRESETS[state.preset] || PRESETS['2m1v'];
    }
    const out = [];
    for (const [group, count] of Object.entries(state.customCounts)) {
      if (count > 0) out.push({ group, count });
    }
    return out.length ? out : [{ group: '任意', count: 3 }];
  }

  function updatePresetSummary() {
    const slots = getActiveSlots();
    const total = slots.reduce((s, x) => s + x.count, 0);
    $('preset-summary').textContent = `共 ${total} 道菜`;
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

  function renderSlotSwitch() {
    document.querySelectorAll('.slot-switch-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.slot === state.mealSlot);
    });
    const cookLabel = $('btn-cook-label');
    if (cookLabel && !state.cookedThisRoll) {
      cookLabel.textContent = `就吃这顿 · 打卡今日${state.mealSlot}`;
    }
  }

  function setCookedUi(isCooked) {
    state.cookedThisRoll = isCooked;
    const btn = $('btn-cook');
    const lbl = $('btn-cook-label');
    btn.classList.toggle('cooked', isCooked);
    btn.disabled = isCooked;
    lbl.textContent = isCooked
      ? `已打卡今日${state.mealSlot}`
      : `就吃这顿 · 打卡今日${state.mealSlot}`;
  }

  function renderNotices(notices) {
    const box = $('roll-notices');
    if (!notices || !notices.length) {
      box.classList.add('hidden');
      box.textContent = '';
      return;
    }
    box.textContent = `💡 ${notices.join('；')}`;
    box.classList.remove('hidden');
  }

  function isHeartyDish(dish) {
    return dish.effort === '耗时' || (Array.isArray(dish.tags) && dish.tags.includes('硬菜'));
  }

  function renderMenuStage() {
    const stage = $('menu-stage');
    const dock = $('action-dock');

    if (!state.currentMenu.length) {
      stage.className = 'menu-stage';
      stage.innerHTML = '<div class="stage-empty">菜谱库暂时还没有菜品，去右上角「后台」录入吧。</div>';
      dock.classList.add('hidden');
      return;
    }

    const len = state.currentMenu.length;
    stage.className = 'menu-stage' + (len <= 2 ? ' cols-2' : len === 4 ? ' cols-4' : '');
    stage.innerHTML = '';

    state.currentMenu.forEach((entry, idx) => {
      const d = entry.dish;
      const card = document.createElement('article');
      card.className = 'dish-card' + (entry.locked ? ' locked' : '');
      card.style.animationDelay = `${idx * 55}ms`;

      const coverUrl = d.coverImage ? `/uploads/${encodeURIComponent(d.coverImage)}` : '';
      const hearty = isHeartyDish(d);
      const effortText = hearty ? '硬菜' : d.effort || '家常';
      const rel = formatRelativeDate(d.lastCookedAt);

      card.innerHTML = `
        <button type="button" class="dish-photo-btn" data-action="detail" data-idx="${idx}" aria-label="查看${escapeHtml(d.name)}详情">
          ${
            coverUrl
              ? `<img src="${coverUrl}" alt="${escapeHtml(d.name)}" loading="eager" />`
              : `<div class="dish-photo-fallback">${escapeHtml(d.name.slice(0, 2))}</div>`
          }
          <span class="cat-pill cat-${escapeHtml(d.category)}">${escapeHtml(d.category)}</span>
          ${entry.locked ? '<span class="lock-badge">已锁定</span>' : ''}
        </button>
        <div class="dish-info">
          <h2 class="dish-name" data-action="detail" data-idx="${idx}">${escapeHtml(d.name)}</h2>
          <p class="dish-meta">
            <span class="effort-chip ${hearty ? 'hearty' : ''}">${escapeHtml(effortText)}</span>
            <span>${escapeHtml(rel)} · ${d.timesCooked || 1}次</span>
          </p>
        </div>
        <div class="dish-actions">
          <button type="button" class="card-btn ${entry.locked ? 'is-locked' : ''}" data-action="lock" data-idx="${idx}">
            ${entry.locked ? '🔒 已锁' : '🔓 锁住'}
          </button>
          <button type="button" class="card-btn" data-action="reroll" data-idx="${idx}">
            🔄 换一道
          </button>
        </div>
      `;
      stage.appendChild(card);
    });

    dock.classList.remove('hidden');
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function rollMenu(preserveLocked = true) {
    const rollBtn = $('btn-roll');
    rollBtn.classList.remove('spinning');
    void rollBtn.offsetWidth;
    rollBtn.classList.add('spinning');

    const targetSlots = getActiveSlots();
    const lockedEntries = preserveLocked ? state.currentMenu.filter((x) => x.locked) : [];

    // Expand target slots into individual group requests
    const neededGroups = [];
    for (const s of targetSlots) {
      for (let i = 0; i < s.count; i++) neededGroups.push(s.group);
    }

    // Keep locked entries that fit within remaining slots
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

    // Group remaining slot demands
    const slotMap = new Map();
    for (const g of remainingGroups) {
      slotMap.set(g, (slotMap.get(g) || 0) + 1);
    }
    const reqSlots = [...slotMap.entries()].map(([group, count]) => ({ group, count }));
    const excludeIds = keptLocked.map((x) => x.dish.id);

    try {
      let newlyPicked = [];
      let notices = [];
      if (reqSlots.length > 0) {
        const res = await api('/api/public/random', {
          method: 'POST',
          body: JSON.stringify({
            slots: reqSlots,
            avoidDays: state.avoidDays,
            effort: state.effort,
            excludeIds,
          }),
        });
        newlyPicked = (res.items || []).map((it) => ({
          slotGroup: it.slotGroup,
          dish: it.dish,
          locked: false,
        }));
        notices = res.notices || [];
      }

      state.currentMenu = [...keptLocked, ...newlyPicked];
      setCookedUi(false);
      renderNotices(notices);
      renderMenuStage();
      saveSessionMenu();
    } catch (err) {
      showToast(err.message || '随机配菜失败');
    }
  }

  async function rerollSingle(idx) {
    const target = state.currentMenu[idx];
    if (!target) return;
    const excludeIds = state.currentMenu.map((x) => x.dish.id);
    try {
      const res = await api('/api/public/random', {
        method: 'POST',
        body: JSON.stringify({
          slots: [{ group: target.slotGroup || target.dish.category, count: 1 }],
          avoidDays: state.avoidDays,
          effort: state.effort,
          excludeIds,
        }),
      });
      if (res.items && res.items[0]) {
        state.currentMenu[idx] = {
          slotGroup: res.items[0].slotGroup,
          dish: res.items[0].dish,
          locked: false,
        };
        setCookedUi(false);
        renderMenuStage();
        saveSessionMenu();
      } else {
        showToast('同分类里没有其他备选菜了');
      }
    } catch (err) {
      showToast(err.message || '换菜失败');
    }
  }

  function openDishDetail(idx) {
    const entry = state.currentMenu[idx];
    if (!entry) return;
    const d = entry.dish;
    const img = $('detail-img');
    img.src = d.coverImage ? `/uploads/${encodeURIComponent(d.coverImage)}` : '';
    img.alt = d.name;
    $('detail-name').textContent = d.name;

    const hearty = isHeartyDish(d);
    $('detail-badges').innerHTML = `
      <span class="mini-tag">${escapeHtml(d.category)}</span>
      <span class="mini-tag">${escapeHtml(hearty ? '🔥 硬菜' : d.effort || '家常')}</span>
    `;
    $('detail-meta').textContent = `${formatRelativeDate(d.lastCookedAt)} · 累计做过 ${d.timesCooked || 1} 次`;

    const mainWrap = $('detail-main-tags');
    const mains = Array.isArray(d.mainIngredients) ? d.mainIngredients : [];
    $('detail-ingredients-block').classList.toggle('hidden', !mains.length);
    mainWrap.innerHTML = mains.map((m) => `<span class="mini-tag">${escapeHtml(m)}</span>`).join('');

    const seasWrap = $('detail-seas-tags');
    const seas = Array.isArray(d.seasonings) ? d.seasonings : [];
    $('detail-seasonings-block').classList.toggle('hidden', !seas.length);
    seasWrap.innerHTML = seas.map((s) => `<span class="mini-tag">${escapeHtml(s)}</span>`).join('');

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
        body: JSON.stringify({
          dishIds,
          mealDate,
          mealSlot: state.mealSlot,
        }),
      });
      // Update local state immediately so "今天吃过" shows up
      state.currentMenu.forEach((entry) => {
        entry.dish.lastCookedAt = mealDate;
        entry.dish.timesCooked = (entry.dish.timesCooked || 0) + 1;
      });
      setCookedUi(true);
      renderMenuStage();
      saveSessionMenu();
      showToast(`已打卡今日${state.mealSlot}，近几天抽菜会自动避开这几道！`);
    } catch (err) {
      showToast(err.message || '打卡失败');
    }
  }

  // ============== High-Res Editorial Menu Poster Generator ==============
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

  function drawRoundRect(ctx, x, y, w, h, r) {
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
    const padX = 72;
    const headerH = 290;
    const footerH = 140;

    // 2-column layout for 2 or 4+ dishes; 1+2 hero layout or crisp vertical rows for 3 dishes -> use clean editorial row layout for 1-3, 2-col grid for 4+
    const useGrid = count >= 4;
    const rowH = 270;
    const rowGap = 28;
    const cardW = (W - padX * 2 - 28) / 2;
    const cardH = cardW + 130;
    const gridRows = Math.ceil(count / 2);

    const contentH = useGrid
      ? gridRows * cardH + (gridRows - 1) * 28
      : count * rowH + (count - 1) * rowGap;
    const H = headerH + contentH + footerH;

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    // Warm paper base
    ctx.fillStyle = '#F6F0E6';
    ctx.fillRect(0, 0, W, H);

    // Subtle radial warmth
    const grad = ctx.createRadialGradient(W * 0.5, 160, 40, W * 0.5, 220, 640);
    grad.addColorStop(0, 'rgba(255, 251, 244, 0.72)');
    grad.addColorStop(1, 'rgba(246, 240, 230, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Delicate double editorial frame
    ctx.strokeStyle = 'rgba(184, 74, 50, 0.24)';
    ctx.lineWidth = 2;
    drawRoundRect(ctx, 28, 28, W - 56, H - 56, 26);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(54, 41, 31, 0.08)';
    ctx.lineWidth = 1;
    drawRoundRect(ctx, 38, 38, W - 76, H - 76, 20);
    ctx.stroke();

    // Red seal stamp "家味"
    const sealW = 84;
    const sealH = 44;
    ctx.fillStyle = '#B84A32';
    drawRoundRect(ctx, (W - sealW) / 2, 66, sealW, sealH, 10);
    ctx.fill();
    ctx.fillStyle = '#FFF9F2';
    ctx.font = '700 24px "Noto Serif SC", "Songti SC", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('家味', W / 2, 66 + sealH / 2 + 1);

    // Title
    ctx.fillStyle = '#261E18';
    ctx.font = '700 46px "Noto Serif SC", "Songti SC", serif';
    ctx.fillText(`今日${state.mealSlot}菜单`, W / 2, 162);

    // Subtitle (date + breakdown)
    const cats = {};
    items.forEach((x) => {
      const k = x.dish.category === '大荤' || x.dish.category === '小荤' ? '荤' : x.dish.category.slice(0, 1);
      cats[k] = (cats[k] || 0) + 1;
    });
    const ratioText = Object.entries(cats)
      .map(([k, v]) => `${v}${k}`)
      .join(' ');
    ctx.fillStyle = '#78695B';
    ctx.font = '500 24px "Noto Sans SC", -apple-system, sans-serif';
    ctx.fillText(`${formatTodayHeader()}  ·  ${ratioText}  ·  共 ${count} 道`, W / 2, 218);

    // Divider line
    ctx.strokeStyle = 'rgba(54, 41, 31, 0.12)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padX + 120, 254);
    ctx.lineTo(W - padX - 120, 254);
    ctx.stroke();

    // Load all dish cover images
    const loadedImgs = await Promise.all(
      items.map((x) => loadImage(x.dish.coverImage ? `/uploads/${encodeURIComponent(x.dish.coverImage)}` : ''))
    );

    if (useGrid) {
      items.forEach((entry, i) => {
        const d = entry.dish;
        const r = Math.floor(i / 2);
        const c = i % 2;
        const isLastOdd = count % 2 === 1 && i === count - 1;
        const x = isLastOdd ? (W - cardW) / 2 : padX + c * (cardW + 28);
        const y = headerH + r * (cardH + 28);

        // Card container
        ctx.save();
        ctx.fillStyle = '#FCF9F3';
        ctx.shadowColor = 'rgba(45, 31, 20, 0.08)';
        ctx.shadowBlur = 22;
        ctx.shadowOffsetY = 8;
        drawRoundRect(ctx, x, y, cardW, cardH, 24);
        ctx.fill();
        ctx.restore();

        ctx.strokeStyle = 'rgba(54, 41, 31, 0.08)';
        ctx.lineWidth = 1.5;
        drawRoundRect(ctx, x, y, cardW, cardH, 24);
        ctx.stroke();

        // Dish square image
        const imgPad = 18;
        const imgSide = cardW - imgPad * 2;
        const im = loadedImgs[i];
        if (im) {
          ctx.save();
          drawRoundRect(ctx, x + imgPad, y + imgPad, imgSide, imgSide, 18);
          ctx.clip();
          const scale = Math.max(imgSide / im.width, imgSide / im.height);
          const sw = im.width * scale;
          const sh = im.height * scale;
          ctx.drawImage(im, x + imgPad + (imgSide - sw) / 2, y + imgPad + (imgSide - sh) / 2, sw, sh);
          ctx.restore();
        }

        // Text below photo
        ctx.textAlign = 'center';
        ctx.fillStyle = '#261E18';
        ctx.font = '700 32px "Noto Serif SC", "Songti SC", serif';
        ctx.fillText(d.name, x + cardW / 2, y + imgPad + imgSide + 46);

        const sub = `${d.category} · ${(d.mainIngredients || []).slice(0, 3).join(' / ') || '家常风味'}`;
        ctx.fillStyle = '#78695B';
        ctx.font = '400 20px "Noto Sans SC", -apple-system, sans-serif';
        ctx.fillText(sub, x + cardW / 2, y + imgPad + imgSide + 86);
      });
    } else {
      // Generous editorial horizontal cards for 1–3 dishes
      items.forEach((entry, i) => {
        const d = entry.dish;
        const x = padX;
        const y = headerH + i * (rowH + rowGap);
        const w = W - padX * 2;

        ctx.save();
        ctx.fillStyle = '#FCF9F3';
        ctx.shadowColor = 'rgba(45, 31, 20, 0.08)';
        ctx.shadowBlur = 22;
        ctx.shadowOffsetY = 8;
        drawRoundRect(ctx, x, y, w, rowH, 26);
        ctx.fill();
        ctx.restore();

        ctx.strokeStyle = 'rgba(54, 41, 31, 0.08)';
        ctx.lineWidth = 1.5;
        drawRoundRect(ctx, x, y, w, rowH, 26);
        ctx.stroke();

        const imgSide = rowH - 36;
        const im = loadedImgs[i];
        if (im) {
          ctx.save();
          drawRoundRect(ctx, x + 18, y + 18, imgSide, imgSide, 20);
          ctx.clip();
          const scale = Math.max(imgSide / im.width, imgSide / im.height);
          const sw = im.width * scale;
          const sh = im.height * scale;
          ctx.drawImage(im, x + 18 + (imgSide - sw) / 2, y + 18 + (imgSide - sh) / 2, sw, sh);
          ctx.restore();
        }

        const tx = x + 18 + imgSide + 34;
        ctx.textAlign = 'left';

        // Category pill
        const badgeText = isHeartyDish(d) ? `${d.category} · 硬菜` : `${d.category} · ${d.effort || '家常'}`;
        ctx.font = '600 20px "Noto Sans SC", sans-serif';
        const bw = ctx.measureText(badgeText).width + 28;
        ctx.fillStyle = d.category === '素菜' ? 'rgba(70, 110, 81, 0.13)' : 'rgba(184, 74, 50, 0.11)';
        drawRoundRect(ctx, tx, y + 48, bw, 36, 18);
        ctx.fill();
        ctx.fillStyle = d.category === '素菜' ? '#365E42' : '#A43E28';
        ctx.fillText(badgeText, tx + 14, y + 67);

        // Dish Name
        ctx.fillStyle = '#261E18';
        ctx.font = '700 40px "Noto Serif SC", "Songti SC", serif';
        ctx.fillText(d.name, tx, y + 132);

        // Ingredients
        const mains = (d.mainIngredients || []).slice(0, 4).join('、');
        ctx.fillStyle = '#6F6053';
        ctx.font = '400 22px "Noto Sans SC", sans-serif';
        ctx.fillText(mains ? `主料：${mains}` : '自家私房拿手菜', tx, y + 184);

        // Cooked history
        ctx.fillStyle = '#9C8E80';
        ctx.font = '400 20px "Noto Sans SC", sans-serif';
        ctx.fillText(`${formatRelativeDate(d.lastCookedAt)} · 已做过 ${d.timesCooked || 1} 次`, tx, y + 224);
      });
    }

    // Footer
    ctx.textAlign = 'center';
    ctx.fillStyle = '#8A7B6D';
    ctx.font = '500 22px "Noto Serif SC", "Songti SC", serif';
    ctx.fillText(`家味私有厨房  ·  今天${state.mealSlot}吃这桌行不行？`, W / 2, H - 72);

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
    const lines = [`🍽️ ${formatTodayHeader()} · 今日${state.mealSlot}菜单`, ''];
    state.currentMenu.forEach((entry, i) => {
      const d = entry.dish;
      lines.push(`${i + 1}. ${d.name}（${d.category}）`);
    });
    lines.push('', `今天${state.mealSlot}吃这几道行不行？`);
    return lines.join('\n');
  }

  function saveSessionMenu() {
    try {
      sessionStorage.setItem(
        'home_menu_front_state_v1',
        JSON.stringify({
          preset: state.preset,
          customCounts: state.customCounts,
          effort: state.effort,
          avoidDays: state.avoidDays,
          mealSlot: state.mealSlot,
          currentMenu: state.currentMenu,
        })
      );
    } catch (_) {}
  }

  function restoreSessionMenu() {
    try {
      const raw = sessionStorage.getItem('home_menu_front_state_v1');
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (parsed.preset) state.preset = parsed.preset;
      if (parsed.customCounts) state.customCounts = parsed.customCounts;
      if (parsed.effort) state.effort = parsed.effort;
      if (typeof parsed.avoidDays === 'number') state.avoidDays = parsed.avoidDays;
      if (parsed.mealSlot) state.mealSlot = parsed.mealSlot;
      if (Array.isArray(parsed.currentMenu) && parsed.currentMenu.length) {
        state.currentMenu = parsed.currentMenu;
        return true;
      }
    } catch (_) {}
    return false;
  }

  function syncControlUiFromState() {
    document.querySelectorAll('#preset-pills .pill').forEach((p) => {
      p.classList.toggle('active', p.dataset.preset === state.preset);
    });
    $('custom-panel').classList.toggle('hidden', state.preset !== 'custom');
    document.querySelectorAll('#custom-panel .stepper-item').forEach((item) => {
      const cat = item.dataset.cat;
      item.querySelector('.step-val').textContent = String(state.customCounts[cat] || 0);
    });
    document.querySelectorAll('#effort-segs .seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.effort === state.effort);
    });
    document.querySelectorAll('#avoid-segs .seg-btn').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.avoid) === state.avoidDays);
    });
    renderSlotSwitch();
    updatePresetSummary();
  }

  function bindEvents() {
    // Meal slot switch
    document.querySelectorAll('.slot-switch-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.mealSlot = btn.dataset.slot;
        setCookedUi(false);
        renderSlotSwitch();
        saveSessionMenu();
      });
    });

    // Preset pills
    $('preset-pills').addEventListener('click', (e) => {
      const btn = e.target.closest('.pill');
      if (!btn) return;
      state.preset = btn.dataset.preset;
      syncControlUiFromState();
      if (state.preset !== 'custom') {
        rollMenu(true);
      } else {
        saveSessionMenu();
      }
    });

    // Custom steppers
    $('custom-panel').addEventListener('click', (e) => {
      const btn = e.target.closest('.step-btn');
      if (!btn) return;
      const item = btn.closest('.stepper-item');
      const cat = item.dataset.cat;
      const dir = Number(btn.dataset.dir);
      const next = Math.max(0, Math.min(6, (state.customCounts[cat] || 0) + dir));
      state.customCounts[cat] = next;
      item.querySelector('.step-val').textContent = String(next);
      updatePresetSummary();
      saveSessionMenu();
    });

    // Effort segments
    $('effort-segs').addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      state.effort = btn.dataset.effort;
      syncControlUiFromState();
      rollMenu(true);
    });

    // Anti-repeat segments
    $('avoid-segs').addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      state.avoidDays = Number(btn.dataset.avoid);
      syncControlUiFromState();
      rollMenu(true);
    });

    // Hero roll button
    $('btn-roll').addEventListener('click', () => rollMenu(true));

    // Menu card interactions
    $('menu-stage').addEventListener('click', (e) => {
      const target = e.target.closest('[data-action]');
      if (!target) return;
      const idx = Number(target.dataset.idx);
      const action = target.dataset.action;
      if (action === 'lock') {
        state.currentMenu[idx].locked = !state.currentMenu[idx].locked;
        renderMenuStage();
        saveSessionMenu();
      } else if (action === 'reroll') {
        rerollSingle(idx);
      } else if (action === 'detail') {
        openDishDetail(idx);
      }
    });

    // Action dock
    $('btn-cook').addEventListener('click', handleCookCheckIn);
    $('btn-poster').addEventListener('click', generateMenuPoster);

    // Poster modal actions
    $('btn-download-poster').addEventListener('click', () => {
      if (!state.lastPosterDataUrl) return;
      const a = document.createElement('a');
      a.href = state.lastPosterDataUrl;
      a.download = `家味-${getTodayIso()}-${state.mealSlot}菜单.png`;
      a.click();
      showToast('已开始保存菜单图片');
    });

    $('btn-share-poster').addEventListener('click', async () => {
      if (!state.lastPosterBlob) return;
      try {
        const file = new File([state.lastPosterBlob], `家味-${getTodayIso()}-${state.mealSlot}.png`, {
          type: 'image/png',
        });
        await navigator.share({
          title: `今日${state.mealSlot}菜单`,
          text: buildTextMenu(),
          files: [file],
        });
      } catch (_) {}
    });

    $('btn-copy-text-menu').addEventListener('click', async () => {
      const text = buildTextMenu();
      try {
        await navigator.clipboard.writeText(text);
        showToast('已复制文字版菜单，去微信粘贴即可');
      } catch (_) {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        showToast('已复制文字版菜单');
      }
    });

    // Modal closing
    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => $(btn.dataset.close).classList.add('hidden'));
    });
    document.querySelectorAll('.modal-backdrop').forEach((bg) => {
      bg.addEventListener('click', (e) => {
        if (e.target === bg) bg.classList.add('hidden');
      });
    });
  }

  async function init() {
    $('today-date-label').textContent = formatTodayHeader();
    bindEvents();

    const restored = restoreSessionMenu();
    syncControlUiFromState();

    try {
      const data = await api('/api/public/dishes');
      state.dishes = data.dishes || [];
      $('dish-total-label').textContent = `${data.totalCount || state.dishes.length} 道自家拿手菜`;

      if (restored) {
        // Refresh dish stats from latest server data while keeping locked picks
        const byId = new Map(state.dishes.map((d) => [d.id, d]));
        state.currentMenu = state.currentMenu
          .map((e) => (byId.has(e.dish.id) ? { ...e, dish: byId.get(e.dish.id) } : null))
          .filter(Boolean);
        if (state.currentMenu.length) {
          renderMenuStage();
          return;
        }
      }
      await rollMenu(false);
    } catch (err) {
      $('dish-total-label').textContent = '加载失败';
      $('menu-stage').innerHTML = `<div class="stage-empty">${escapeHtml(err.message || '暂时连不上厨房服务')}</div>`;
    }
  }

  init();
})();

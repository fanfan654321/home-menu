(() => {
  const state = {
    view: 'cookbook',
    dishes: [],
    meals: [],
    dedup: { totalGroups: 0, totalDedupSaves: 0, mergedGroups: [], logs: [] },
    categoryFilter: '全部',
    searchQuery: '',
    sortBy: 'recent',
    uploadQueue: [],
    authMode: 'login',
  };

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function splitList(str) {
    return String(str || '')
      .split(/[,，、;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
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
    }, 2400);
  }

  async function api(path, options = {}) {
    const res = await fetch(path, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && path !== '/api/auth/login') {
      showAuthGate(true);
      throw new Error('登录已失效，请重新输入密码');
    }
    if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
    return data;
  }

  function compressImageFile(file, maxDim = 1080, quality = 0.86) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('读取图片失败'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('图片解码失败'));
        img.onload = () => {
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function openLightbox(url) {
    if (!url) return;
    $('lightbox-img').src = url;
    $('lightbox').classList.remove('hidden');
  }

  // ============== Auth ==============
  function showAuthGate(isLoginMode) {
    state.authMode = isLoginMode ? 'login' : 'setup';
    $('admin-shell').classList.add('hidden');
    $('auth-overlay').classList.remove('hidden');
    $('auth-confirm-wrap').classList.toggle('hidden', isLoginMode);
    $('auth-subtitle').textContent = isLoginMode
      ? '请输入家庭管理密码进入后台'
      : '首次使用请设置家庭管理密码（至少 4 位）';
    $('auth-submit-btn').textContent = isLoginMode ? '解锁管理台' : '设置密码并进入';
    $('auth-password').focus();
  }

  async function checkAuth() {
    const status = await fetch('/api/auth/status', { credentials: 'same-origin' }).then((r) => r.json());
    if (status.authenticated) {
      $('auth-overlay').classList.add('hidden');
      $('admin-shell').classList.remove('hidden');
      await loadAllData();
    } else {
      showAuthGate(status.passwordConfigured);
    }
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    const errEl = $('auth-error');
    errEl.classList.add('hidden');
    const password = $('auth-password').value;
    if (state.authMode === 'setup') {
      const confirm = $('auth-password-confirm').value;
      if (password !== confirm) {
        errEl.textContent = '两次输入的密码不一致';
        errEl.classList.remove('hidden');
        return;
      }
    }
    try {
      const endpoint = state.authMode === 'setup' ? '/api/auth/setup' : '/api/auth/login';
      await api(endpoint, { method: 'POST', body: JSON.stringify({ password }) });
      $('auth-password').value = '';
      $('auth-password-confirm').value = '';
      $('auth-overlay').classList.add('hidden');
      $('admin-shell').classList.remove('hidden');
      await loadAllData();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  }

  async function handleLogout() {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    showAuthGate(true);
  }

  // ============== Navigation ==============
  function switchView(view) {
    state.view = view;
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    document.querySelectorAll('.m-pill').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    document.querySelectorAll('.view-pane').forEach((p) => p.classList.toggle('active', p.id === `view-${view}`));
    if (view === 'dedup') loadDedup();
    if (view === 'meals') loadMeals();
    if (view === 'settings') loadSettings();
  }

  // ============== Data Loading ==============
  async function loadAllData() {
    await Promise.all([loadDishes(), loadDedup(), loadMeals()]);
  }

  async function loadDishes() {
    const data = await api('/api/dishes');
    state.dishes = data.dishes || [];
    $('badge-dishes').textContent = String(state.dishes.length);

    const meat = state.dishes.filter((d) => d.category === '大荤' || d.category === '小荤').length;
    const veg = state.dishes.filter((d) => d.category === '素菜').length;
    const other = state.dishes.length - meat - veg;
    $('kpi-total').textContent = String(state.dishes.length);
    $('kpi-meat').textContent = String(meat);
    $('kpi-veg').textContent = String(veg);
    $('kpi-other').textContent = String(other);

    renderCategoryPills(data.categoryCounts || {});
    renderDishGrid();
  }

  function renderCategoryPills(counts) {
    const cats = ['全部', '大荤', '小荤', '素菜', '汤羹', '主食', '凉菜'];
    $('category-filter-pills').innerHTML = cats
      .map((c) => {
        const num = c === '全部' ? state.dishes.length : counts[c] || 0;
        return `<button type="button" class="filter-pill ${state.categoryFilter === c ? 'active' : ''}" data-cat="${c}">${c} (${num})</button>`;
      })
      .join('');
  }

  function renderDishGrid() {
    const q = state.searchQuery.trim().toLowerCase();
    let list = state.dishes.filter((d) => {
      if (state.categoryFilter !== '全部' && d.category !== state.categoryFilter) return false;
      if (!q) return true;
      const hay = [d.name, ...(d.aliases || []), ...(d.mainIngredients || []), ...(d.tags || []), d.notes || '']
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });

    if (state.sortBy === 'most_cooked') {
      list = [...list].sort((a, b) => (b.timesCooked || 0) - (a.timesCooked || 0));
    } else if (state.sortBy === 'least_recent') {
      list = [...list].sort((a, b) => String(a.lastCookedAt || '').localeCompare(String(b.lastCookedAt || '')));
    } else if (state.sortBy === 'name') {
      list = [...list].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    } else {
      list = [...list].sort((a, b) => String(b.lastCookedAt || '').localeCompare(String(a.lastCookedAt || '')) || b.id - a.id);
    }

    const grid = $('dish-grid');
    if (!list.length) {
      grid.innerHTML = '<div class="empty-box" style="grid-column:1/-1">没有找到匹配的菜品</div>';
      return;
    }

    grid.innerHTML = list
      .map((d) => {
        const src = d.coverImage ? `/uploads/${encodeURIComponent(d.coverImage)}` : '';
        const mains = (d.mainIngredients || []).slice(0, 4).join('、') || '未填主料';
        return `
          <article class="admin-dish-card">
            <button type="button" class="dish-cover-btn" data-edit-dish="${d.id}" aria-label="编辑${escapeHtml(d.name)}">
              ${src ? `<img src="${src}" alt="${escapeHtml(d.name)}" loading="lazy" />` : ''}
              <span class="dish-cat-badge">${escapeHtml(d.category)}</span>
              <span class="dish-count-badge">${d.timesCooked || 1}次</span>
            </button>
            <div class="dish-card-meta">
              <h3 class="dish-card-name">${escapeHtml(d.name)}</h3>
              <p class="dish-card-sub">${escapeHtml(mains)}</p>
            </div>
            <div class="dish-card-foot">
              <span class="field-hint">${escapeHtml(d.lastCookedAt || '暂无日期')}</span>
              <button type="button" class="btn btn-glass btn-sm" data-edit-dish="${d.id}">编辑</button>
            </div>
          </article>
        `;
      })
      .join('');
  }

  // ============== Dedup Audit & Restore ==============
  async function loadDedup() {
    const data = await api('/api/dedup-records');
    state.dedup = data;
    $('badge-dedup').textContent = String(data.totalGroups || 0);
    $('dedup-groups-count').textContent = `${data.totalGroups || 0} 道`;
    $('dedup-saves-count').textContent = `${data.totalDedupSaves || 0} 次`;
    renderDedupView();
  }

  function renderDedupView() {
    const listEl = $('dedup-groups-list');
    const groups = state.dedup.mergedGroups || [];

    if (!groups.length) {
      listEl.innerHTML = '<div class="empty-box">目前还没有重复合并过的菜品记录。</div>';
    } else {
      listEl.innerHTML = groups
        .map((g) => {
          const d = g.dish;
          const cover = d.coverImage ? `/uploads/${encodeURIComponent(d.coverImage)}` : '';
          const aliasesText = d.aliases && d.aliases.length ? `别名：${d.aliases.join(' / ')}` : `分类：${d.category}`;
          const occHtml = g.occurrences.length
            ? g.occurrences
                .map((occ) => {
                  const thumb = occ.imagePath ? `/uploads/${encodeURIComponent(occ.imagePath)}` : '';
                  return `
                    <div class="occ-item">
                      ${
                        thumb
                          ? `<img class="occ-thumb" src="${thumb}" alt="当餐原图" data-zoom="${thumb}" loading="lazy" />`
                          : `<div class="occ-thumb-empty">打卡记录</div>`
                      }
                      <div class="occ-meta">
                        <span class="occ-date">${escapeHtml(occ.mealDate)}</span>
                        <span class="occ-note">${escapeHtml(occ.notes || '同菜去重合并')}</span>
                        <button
                          type="button"
                          class="btn btn-glass btn-sm"
                          style="width:fit-content;margin-top:2px;"
                          data-split-dish="${d.id}"
                          data-split-meal="${occ.mealId}"
                          data-split-date="${escapeHtml(occ.mealDate)}"
                          data-split-photo="${escapeHtml(occ.imagePath || '')}"
                        >拆出为独立新菜</button>
                      </div>
                    </div>
                  `;
                })
                .join('')
            : `<div class="field-hint">仅统计了累计做过 ${g.occurrenceCount} 次，暂无关联餐桌原图</div>`;

          return `
            <article class="dedup-card">
              <div class="dedup-card-head">
                <div class="dedup-dish-info">
                  ${cover ? `<img class="dedup-cover" src="${cover}" alt="${escapeHtml(d.name)}" data-zoom="${cover}" />` : ''}
                  <div>
                    <h3 class="dedup-title">${escapeHtml(d.name)}</h3>
                    <p class="dedup-sub">${escapeHtml(aliasesText)} · 最近 ${escapeHtml(d.lastCookedAt || '-')}</p>
                  </div>
                </div>
                <span class="dedup-pill">合并了 ${g.occurrenceCount} 餐（去重 ${Math.max(1, g.occurrenceCount - 1)} 次）</span>
              </div>
              <div class="occ-grid">${occHtml}</div>
            </article>
          `;
        })
        .join('');
    }

    const logs = state.dedup.logs || [];
    const logsWrap = $('dedup-logs-wrap');
    if (logs.length) {
      logsWrap.classList.remove('hidden');
      $('dedup-logs-list').innerHTML = logs
        .slice(0, 30)
        .map(
          (l) => `
          <div class="log-row">
            <div>
              <strong>${escapeHtml(l.sourceName)}</strong>
              <span class="field-hint"> · ${escapeHtml(l.reason)}（${escapeHtml(l.mealDate || l.createdAt.slice(0, 10))}）</span>
            </div>
            <span class="log-status ${l.status === 'restored' ? 'restored' : 'merged'}">
              ${l.status === 'restored' ? '已拆出恢复' : '已去重合并'}
            </span>
          </div>
        `
        )
        .join('');
    } else {
      logsWrap.classList.add('hidden');
    }
  }

  function openSplitModal(dishId, mealId, mealDate, mealPhoto) {
    const dish = state.dishes.find((d) => d.id === Number(dishId));
    if (!dish) return;
    $('split-source-dish-id').value = String(dish.id);
    $('split-meal-id').value = String(mealId || '');
    $('split-cover-image').value = '';
    $('split-cover-status').textContent = '';
    $('split-new-name').value = '';
    $('split-category').value = dish.category || '大荤';
    $('split-effort').value = dish.effort || '常规';
    $('split-main').value = '';
    $('split-modal-sub').textContent = `从「${dish.name}」的 ${mealDate} 记录中拆出恢复为一道独立新菜`;

    const wrap = $('split-meal-photo-wrap');
    if (mealPhoto) {
      const url = `/uploads/${encodeURIComponent(mealPhoto)}`;
      $('split-meal-photo').src = url;
      $('split-meal-photo').dataset.zoom = url;
      wrap.classList.remove('hidden');
    } else {
      wrap.classList.add('hidden');
    }
    $('split-modal').classList.remove('hidden');
    $('split-new-name').focus();
  }

  // ============== Meals Diary ==============
  async function loadMeals() {
    const data = await api('/api/meals?limit=60');
    state.meals = data.meals || [];
    $('badge-meals').textContent = String(state.meals.length);
    const list = $('meals-list');
    if (!state.meals.length) {
      list.innerHTML = '<div class="empty-box" style="grid-column:1/-1">暂无餐桌记录</div>';
      return;
    }
    list.innerHTML = state.meals
      .map((m) => {
        const photo = m.imagePath ? `/uploads/${encodeURIComponent(m.imagePath)}` : '';
        const chips = (m.dishes || [])
          .map((d) => `<span class="meal-chip">${escapeHtml(d.name)}</span>`)
          .join('');
        return `
          <article class="meal-card">
            ${photo ? `<img class="meal-photo" src="${photo}" alt="餐桌原图" data-zoom="${photo}" loading="lazy" />` : ''}
            <div class="meal-info">
              <div class="meal-head">
                <span class="meal-date">${escapeHtml(m.mealDate)}</span>
                <button type="button" class="btn btn-ghost btn-sm" data-del-meal="${m.id}">删除</button>
              </div>
              <div class="meal-chips">${chips || '<span class="field-hint">无菜品</span>'}</div>
              ${m.notes ? `<span class="field-hint">${escapeHtml(m.notes)}</span>` : ''}
            </div>
          </article>
        `;
      })
      .join('');
  }

  // ============== Dish Modal ==============
  function openDishModal(dishId = null) {
    const d = dishId ? state.dishes.find((x) => x.id === Number(dishId)) : null;
    $('dish-modal-title').textContent = d ? `编辑：${d.name}` : '新增一道拿手菜';
    $('dish-edit-id').value = d ? String(d.id) : '';
    $('dish-name').value = d ? d.name : '';
    $('dish-category').value = d ? d.category : '大荤';
    $('dish-effort').value = d ? d.effort : '常规';
    $('dish-main-ingredients').value = d ? (d.mainIngredients || []).join('、') : '';
    $('dish-seasonings').value = d ? (d.seasonings || []).join('、') : '';
    $('dish-aliases').value = d ? (d.aliases || []).join('、') : '';
    $('dish-tags').value = d ? (d.tags || []).join('、') : '';
    $('dish-notes').value = d ? d.notes || '' : '';
    setDishCoverPreview(d ? d.coverImage || '' : '');
    $('btn-delete-dish').classList.toggle('hidden', !d);
    $('dish-modal').classList.remove('hidden');
  }

  function setDishCoverPreview(filename) {
    $('dish-cover-image').value = filename || '';
    const img = $('dish-cover-preview');
    const empty = $('dish-cover-empty');
    const clearBtn = $('btn-dish-clear-cover');
    if (filename) {
      img.src = `/uploads/${encodeURIComponent(filename)}`;
      img.classList.remove('hidden');
      empty.classList.add('hidden');
      clearBtn.classList.remove('hidden');
    } else {
      img.src = '';
      img.classList.add('hidden');
      empty.classList.remove('hidden');
      clearBtn.classList.add('hidden');
    }
  }

  // ============== Upload Queue (Simple Manual / AI Entry) ==============
  async function handleMealPhotos(files) {
    for (const file of files) {
      const dataUrl = await compressImageFile(file, 1280, 0.85);
      const id = `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
      const entry = {
        id,
        dataUrl,
        imagePath: '',
        mealDate: new Date().toISOString().slice(0, 10),
        status: 'uploading',
        items: [{ name: '', category: '大荤', effort: '常规', mainIngredients: '' }],
      };
      state.uploadQueue.unshift(entry);
      renderUploadQueue();
      try {
        const up = await api('/api/uploads/data-url', {
          method: 'POST',
          body: JSON.stringify({ imageDataUrl: dataUrl, prefix: 'meal' }),
        });
        entry.imagePath = up.filename;
        entry.status = 'ready';
      } catch (err) {
        entry.status = 'error';
        showToast(err.message);
      }
      renderUploadQueue();
    }
  }

  function renderUploadQueue() {
    const q = state.uploadQueue;
    $('upload-queue-header').classList.toggle('hidden', !q.length);
    $('upload-queue-summary').textContent = `待处理 ${q.length} 张照片`;
    $('upload-queue').innerHTML = q
      .map(
        (entry) => `
        <div class="panel-glass">
          <div class="meal-card" style="box-shadow:none;padding:0;border:none;background:transparent;">
            <img class="meal-photo" src="${entry.dataUrl}" alt="待录入" />
            <div class="meal-info">
              <div class="form-grid-2">
                <div class="field">
                  <label>日期</label>
                  <input type="date" class="input" value="${entry.mealDate}" data-q-date="${entry.id}" />
                </div>
                <div class="field">
                  <label>菜名（多道用逗号分隔）</label>
                  <input type="text" class="input" placeholder="如：番茄炒蛋、清炒菜心" data-q-names="${entry.id}" />
                </div>
              </div>
              <div class="form-row-btns" style="margin-top:8px;">
                <button type="button" class="btn btn-primary btn-sm" data-q-commit="${entry.id}">入库此餐</button>
                <button type="button" class="btn btn-ghost btn-sm" data-q-remove="${entry.id}">移除</button>
              </div>
            </div>
          </div>
        </div>
      `
      )
      .join('');
  }

  // ============== Settings ==============
  async function loadSettings() {
    try {
      const ai = await api('/api/settings/ai');
      $('ai-provider').value = ai.provider || 'openai-compatible';
      $('ai-model').value = ai.model || '';
      $('ai-base-url').value = ai.baseUrl || '';
      $('ai-key-hint').textContent = ai.hasApiKey ? `已配置密钥：${ai.maskedApiKey}` : '尚未配置 API Key';
      const badge = $('ai-key-status-badge');
      badge.textContent = ai.hasApiKey ? '已配置' : '未配置';
      badge.classList.toggle('ok', Boolean(ai.hasApiKey));
    } catch (_) {}
  }

  // ============== Event Wiring ==============
  function bindEvents() {
    $('auth-form').addEventListener('submit', handleAuthSubmit);
    $('btn-sidebar-logout').addEventListener('click', handleLogout);
    $('btn-logout').addEventListener('click', handleLogout);

    // Nav switching
    document.querySelectorAll('#side-nav .nav-item, #mobile-nav .m-pill').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    // Cookbook controls
    $('btn-add-dish').addEventListener('click', () => openDishModal(null));
    $('cookbook-search').addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      renderDishGrid();
    });
    $('cookbook-sort').addEventListener('change', (e) => {
      state.sortBy = e.target.value;
      renderDishGrid();
    });
    $('category-filter-pills').addEventListener('click', (e) => {
      const btn = e.target.closest('.filter-pill');
      if (!btn) return;
      state.categoryFilter = btn.dataset.cat;
      document.querySelectorAll('#category-filter-pills .filter-pill').forEach((p) =>
        p.classList.toggle('active', p.dataset.cat === state.categoryFilter)
      );
      renderDishGrid();
    });
    $('dish-grid').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-edit-dish]');
      if (btn) openDishModal(btn.dataset.editDish);
    });

    // Dedup view actions
    $('btn-refresh-dedup').addEventListener('click', loadDedup);
    $('dedup-groups-list').addEventListener('click', (e) => {
      const zoom = e.target.closest('[data-zoom]');
      if (zoom) {
        openLightbox(zoom.dataset.zoom);
        return;
      }
      const split = e.target.closest('[data-split-dish]');
      if (split) {
        openSplitModal(
          split.dataset.splitDish,
          split.dataset.splitMeal,
          split.dataset.splitDate,
          split.dataset.splitPhoto
        );
      }
    });

    // Split modal submit + optional cover upload
    $('split-cover-file').addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        const dataUrl = await compressImageFile(f, 960, 0.9);
        const up = await api('/api/uploads/data-url', {
          method: 'POST',
          body: JSON.stringify({ imageDataUrl: dataUrl, prefix: 'dish' }),
        });
        $('split-cover-image').value = up.filename;
        $('split-cover-status').textContent = '已上传新封面图 ✓';
      } catch (err) {
        showToast(err.message);
      }
    });

    $('split-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await api('/api/dedup-records/split', {
          method: 'POST',
          body: JSON.stringify({
            sourceDishId: Number($('split-source-dish-id').value),
            mealId: Number($('split-meal-id').value) || null,
            newName: $('split-new-name').value.trim(),
            category: $('split-category').value,
            effort: $('split-effort').value,
            mainIngredients: splitList($('split-main').value),
            coverImage: $('split-cover-image').value.trim(),
          }),
        });
        $('split-modal').classList.add('hidden');
        showToast(`已恢复独立新菜「${res.newDish.name}」`);
        await loadAllData();
      } catch (err) {
        showToast(err.message);
      }
    });

    // Meals view actions
    $('meals-list').addEventListener('click', async (e) => {
      const zoom = e.target.closest('[data-zoom]');
      if (zoom) {
        openLightbox(zoom.dataset.zoom);
        return;
      }
      const del = e.target.closest('[data-del-meal]');
      if (del) {
        if (!confirm('确定删除这条餐桌记录吗？（不会删除菜谱库里的菜品）')) return;
        try {
          await api(`/api/meals/${del.dataset.delMeal}`, { method: 'DELETE' });
          showToast('已删除餐桌记录');
          await loadAllData();
        } catch (err) {
          showToast(err.message);
        }
      }
    });

    // Dish modal form
    $('dish-cover-file').addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        const dataUrl = await compressImageFile(f, 960, 0.9);
        const up = await api('/api/uploads/data-url', {
          method: 'POST',
          body: JSON.stringify({ imageDataUrl: dataUrl, prefix: 'dish' }),
        });
        setDishCoverPreview(up.filename);
        showToast('封面上传成功');
      } catch (err) {
        showToast(err.message);
      }
    });

    $('btn-dish-clear-cover').addEventListener('click', () => setDishCoverPreview(''));

    $('dish-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = $('dish-edit-id').value;
      const payload = {
        name: $('dish-name').value.trim(),
        category: $('dish-category').value,
        effort: $('dish-effort').value,
        mainIngredients: splitList($('dish-main-ingredients').value),
        seasonings: splitList($('dish-seasonings').value),
        aliases: splitList($('dish-aliases').value),
        tags: splitList($('dish-tags').value),
        notes: $('dish-notes').value.trim(),
        coverImage: $('dish-cover-image').value.trim(),
      };
      try {
        if (id) {
          await api(`/api/dishes/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
          showToast('已保存菜品修改');
        } else {
          await api('/api/dishes', { method: 'POST', body: JSON.stringify(payload) });
          showToast('已新增拿手菜');
        }
        $('dish-modal').classList.add('hidden');
        await loadAllData();
      } catch (err) {
        showToast(err.message);
      }
    });

    $('btn-delete-dish').addEventListener('click', async () => {
      const id = $('dish-edit-id').value;
      if (!id || !confirm('确定从菜谱库删除这道菜吗？')) return;
      try {
        await api(`/api/dishes/${id}`, { method: 'DELETE' });
        $('dish-modal').classList.add('hidden');
        showToast('已删除菜品');
        await loadAllData();
      } catch (err) {
        showToast(err.message);
      }
    });

    // Upload queue events
    $('meal-photo-input').addEventListener('change', (e) => {
      if (e.target.files?.length) handleMealPhotos([...e.target.files]);
      e.target.value = '';
    });
    $('btn-clear-queue').addEventListener('click', () => {
      state.uploadQueue = [];
      renderUploadQueue();
    });
    $('upload-queue').addEventListener('click', async (e) => {
      const rem = e.target.closest('[data-q-remove]');
      if (rem) {
        state.uploadQueue = state.uploadQueue.filter((x) => x.id !== rem.dataset.qRemove);
        renderUploadQueue();
        return;
      }
      const commit = e.target.closest('[data-q-commit]');
      if (commit) {
        const id = commit.dataset.qCommit;
        const entry = state.uploadQueue.find((x) => x.id === id);
        if (!entry) return;
        const dateVal = document.querySelector(`[data-q-date="${id}"]`)?.value || entry.mealDate;
        const namesRaw = document.querySelector(`[data-q-names="${id}"]`)?.value || '';
        const names = splitList(namesRaw);
        if (!names.length) return showToast('请先填写菜名');
        try {
          await api('/api/meals/commit', {
            method: 'POST',
            body: JSON.stringify({
              mealDate: dateVal,
              mealSlot: '正餐',
              imagePath: entry.imagePath,
              notes: '后台手动录入',
              items: names.map((n) => ({ name: n, action: 'auto' })),
            }),
          });
          state.uploadQueue = state.uploadQueue.filter((x) => x.id !== id);
          renderUploadQueue();
          showToast(`已入库 ${names.length} 道菜`);
          await loadAllData();
        } catch (err) {
          showToast(err.message);
        }
      }
    });

    // Settings events
    $('password-change-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/api/auth/change-password', {
          method: 'POST',
          body: JSON.stringify({
            currentPassword: $('cur-password').value,
            newPassword: $('new-password').value,
          }),
        });
        $('cur-password').value = '';
        $('new-password').value = '';
        showToast('密码已更新');
      } catch (err) {
        showToast(err.message);
      }
    });

    $('backup-import-input').addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        const payload = JSON.parse(await f.text());
        const res = await api('/api/backup/import', { method: 'POST', body: JSON.stringify(payload) });
        showToast(`导入完成：新增 ${res.created} 道，更新 ${res.updated} 道`);
        await loadAllData();
      } catch (err) {
        showToast(err.message || '导入失败');
      }
      e.target.value = '';
    });

    $('ai-settings-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/api/settings/ai', {
          method: 'PUT',
          body: JSON.stringify({
            provider: $('ai-provider').value,
            model: $('ai-model').value.trim(),
            baseUrl: $('ai-base-url').value.trim(),
            apiKey: $('ai-api-key').value.trim() || undefined,
          }),
        });
        $('ai-api-key').value = '';
        showToast('AI 识图配置已保存');
        await loadSettings();
      } catch (err) {
        showToast(err.message);
      }
    });

    $('btn-test-ai').addEventListener('click', async () => {
      const box = $('ai-test-result');
      box.classList.remove('hidden');
      box.textContent = '正在测试连通性…';
      try {
        const res = await api('/api/settings/ai/test', {
          method: 'POST',
          body: JSON.stringify({
            provider: $('ai-provider').value,
            model: $('ai-model').value.trim(),
            baseUrl: $('ai-base-url').value.trim(),
            apiKey: $('ai-api-key').value.trim() || undefined,
          }),
        });
        box.textContent = res.ok ? `✅ 连通成功：${res.reply || '接口响应正常'}` : `❌ ${res.error || '连接失败'}`;
      } catch (err) {
        box.textContent = `❌ ${err.message}`;
      }
    });

    // Global modal closing + image zoom inside split modal
    $('split-meal-photo').addEventListener('click', () => {
      if ($('split-meal-photo').dataset.zoom) openLightbox($('split-meal-photo').dataset.zoom);
    });
    document.querySelectorAll('[data-close]').forEach((b) => {
      b.addEventListener('click', () => $(b.dataset.close).classList.add('hidden'));
    });
    document.querySelectorAll('.modal-backdrop').forEach((bg) => {
      bg.addEventListener('click', (e) => {
        if (e.target === bg) bg.classList.add('hidden');
      });
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-backdrop').forEach((m) => m.classList.add('hidden'));
      }
    });
  }

  bindEvents();
  checkAuth();
})();

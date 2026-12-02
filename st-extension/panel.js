import {
    DEFAULT_NAI_PARAMS,
    DEFAULT_PROMPT_ENTRIES,
    DEFAULT_STYLE_PRESETS,
    MODULE_ID,
} from './defaults.js';
import { buildNaiPayloadFromBlock, parseImageBlocksFromText } from './parser.js';

const BACKEND_DEFAULT = 'http://127.0.0.1:3210';

function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
}

export function getStContext() {
    try {
        const st = globalThis.SillyTavern;
        if (st && typeof st.getContext === 'function') return st.getContext();
    } catch (_e) {
        /* ignore */
    }
    return null;
}

export function ensureSettings(ctx) {
    const store = (ctx && (ctx.extensionSettings || ctx.extension_settings)) || globalThis.extension_settings || {};
    if (!store[MODULE_ID] || typeof store[MODULE_ID] !== 'object') {
        store[MODULE_ID] = {};
    }
    const cfg = store[MODULE_ID];
    if (typeof cfg.enabled !== 'boolean') cfg.enabled = true;
    if (typeof cfg.pureComicMode !== 'boolean') cfg.pureComicMode = false;
    if (typeof cfg.foldRawTags !== 'boolean') cfg.foldRawTags = true;
    if (typeof cfg.monochromeMode !== 'boolean') cfg.monochromeMode = false;
    if (typeof cfg.stripAntiComicNegative !== 'boolean') cfg.stripAntiComicNegative = true;
    if (typeof cfg.injectPromptsEnabled !== 'boolean') cfg.injectPromptsEnabled = true;
    if (!cfg.backendUrl) cfg.backendUrl = BACKEND_DEFAULT;
    if (!cfg.activeStyleId) cfg.activeStyleId = 'pokemon-doujin';
    if (!cfg.styles || typeof cfg.styles !== 'object') {
        cfg.styles = clone(DEFAULT_STYLE_PRESETS);
    }
    if (!cfg.naiParams || typeof cfg.naiParams !== 'object') {
        cfg.naiParams = clone(DEFAULT_NAI_PARAMS);
    }
    for (const style of Object.values(cfg.styles)) {
        if (!style.naiParams || typeof style.naiParams !== 'object') {
            style.naiParams = clone(cfg.naiParams);
        }
    }
    if (!Array.isArray(cfg.promptEntries) || cfg.promptEntries.length === 0) {
        cfg.promptEntries = clone(DEFAULT_PROMPT_ENTRIES);
    }
    return cfg;
}

function getActiveStyleParams(cfg) {
    const activeStyle = cfg.styles[cfg.activeStyleId] || Object.values(cfg.styles)[0];
    if (activeStyle && !activeStyle.naiParams) {
        activeStyle.naiParams = clone(cfg.naiParams || DEFAULT_NAI_PARAMS);
    }
    return activeStyle?.naiParams || cfg.naiParams;
}

function saveSettings(ctx) {
    try {
        ctx?.saveSettingsDebounced?.();
    } catch (_e) {
        /* ignore */
    }
}

export function syncExtensionPrompts(ctx, cfg) {
    if (!ctx || typeof ctx.setExtensionPrompt !== 'function') return;
    for (const entry of cfg.promptEntries) {
        const key = `nai_comic_${entry.id}`;
        const active = Boolean(cfg.injectPromptsEnabled && entry.enabled);
        const value = active ? (entry.content || '') : '';
        ctx.setExtensionPrompt(
            key,
            value,
            Number(entry.position ?? 1),
            Number(entry.depth ?? 0),
            false,
            Number(entry.role ?? 0),
        );
    }
}

export function clearExtensionPrompts(ctx, cfg) {
    if (!ctx || typeof ctx.setExtensionPrompt !== 'function' || !cfg?.promptEntries) return;
    for (const entry of cfg.promptEntries) {
        ctx.setExtensionPrompt(`nai_comic_${entry.id}`, '', 1, 0, false, 0);
    }
}

function foldRawTagsInElement(msgEl, blocks) {
    // 1. Fold actual <image> DOM elements if browser/marked parsed them as tags
    const imageNodes = Array.from(msgEl.querySelectorAll('image'));
    imageNodes.forEach((node, idx) => {
        const details = document.createElement('details');
        details.className = 'nai-comic-prompt-fold';
        const safeText = (node.textContent || '').replace(/</g, '&lt;');
        details.innerHTML = `<summary>展开第 ${idx + 1} 页生图提示词</summary><pre>${safeText}</pre>`;
        node.replaceWith(details);
    });

    // 2. Fold escaped &lt;image&gt;...&lt;/image&gt; or [img: ...] in HTML
    let html = msgEl.innerHTML;
    let foldIdx = imageNodes.length;
    html = html.replace(/&lt;image&gt;([\s\S]*?)&lt;\/image&gt;|\[img:\s*([\s\S]*?)\]/gi, (_m, xmlBody, imgBody) => {
        foldIdx += 1;
        const raw = (xmlBody || imgBody || '').replace(/<br\s*\/?>/gi, '\n').trim();
        const safeText = raw.replace(/</g, '&lt;');
        return `<details class="nai-comic-prompt-fold"><summary>展开第 ${foldIdx} 页生图提示词</summary><pre>${safeText}</pre></details>`;
    });
    if (foldIdx > imageNodes.length) {
        msgEl.innerHTML = html;
    }
}

export async function renderMessageComic(messageId, force = false) {
    const ctx = getStContext();
    const cfg = ensureSettings(ctx);
    if (!force && !cfg.enabled) return;

    const msgEl = document.querySelector(`.mes[mesid="${messageId}"] .mes_text`);
    if (!msgEl) return;
    if (!force && msgEl.dataset.naiComicDone === '1') return;

    const rawText = (ctx?.chat?.[messageId]?.mes) || msgEl.textContent || '';
    const blocks = parseImageBlocksFromText(rawText);
    if (blocks.length === 0) {
        if (force) globalThis.toastr?.info('当前楼层未检测到 <image> 或 [img:] 标记', 'NAI 漫画台');
        return;
    }

    msgEl.dataset.naiComicDone = '1';
    const existing = msgEl.querySelector('.nai-comic-strip');
    if (existing) existing.remove();

    if (cfg.pureComicMode) {
        msgEl.innerHTML = '';
    } else if (cfg.foldRawTags) {
        foldRawTagsInElement(msgEl, blocks);
    }

    const container = document.createElement('div');
    container.className = 'nai-comic-strip';
    msgEl.appendChild(container);

    const activeStyle = cfg.styles[cfg.activeStyleId] || cfg.styles['pokemon-doujin'];

    for (let i = 0; i < blocks.length; i++) {
        const card = document.createElement('div');
        card.className = 'nai-comic-card';
        card.textContent = `正在调用本地后端生成第 ${i + 1} / ${blocks.length} 页漫画...`;
        container.appendChild(card);

        try {
            const styleParams = activeStyle?.naiParams || cfg.naiParams;
            const payload = buildNaiPayloadFromBlock(blocks[i], activeStyle, styleParams, {
                monochromeMode: cfg.monochromeMode,
                stripAntiComicNegative: cfg.stripAntiComicNegative,
            });
            const res = await fetch(`${cfg.backendUrl}/api/nai/generate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ payload }),
            });
            const data = await res.json();
            if (!res.ok || !data.imageUrl) throw new Error(data.error || '生成失败');
            const img = document.createElement('img');
            img.src = `${cfg.backendUrl}${data.imageUrl}`;
            img.alt = `Manga Page ${i + 1}`;
            card.textContent = '';
            card.appendChild(img);
        } catch (err) {
            card.textContent = `第 ${i + 1} 页出图失败: ${err.message || err}`;
        }
    }
}

export function attachFloorButton() {
    // Floor button disabled per user preference
}

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function buildSettingsBodyHtml(cfg, activeStyle, p) {
    const styleOptions = Object.values(cfg.styles)
        .map((s) => `<option value="${escapeHtml(s.id)}" ${s.id === cfg.activeStyleId ? 'selected' : ''}>${escapeHtml(s.name)}</option>`)
        .join('');

    return `
        <div class="nai-comic-tabs">
            <button type="button" class="menu_button nai-tab-btn active" data-tab="style">画风与参数</button>
            <button type="button" class="menu_button nai-tab-btn" data-tab="prompts">生图提示词条目 (${cfg.promptEntries.length})</button>
        </div>

        <div class="nai-tab-pane" data-pane="style">
            <label class="checkbox_label">
                <input type="checkbox" id="nc_enabled" ${cfg.enabled ? 'checked' : ''} />
                <span>启用消息自动生图（拦截 &lt;image&gt; 与 [img:]）</span>
            </label>
            <label class="checkbox_label">
                <input type="checkbox" id="nc_pure" ${cfg.pureComicMode ? 'checked' : ''} />
                <span>纯漫画模式（隐藏正文，仅显示漫画页）</span>
            </label>
            <label class="checkbox_label">
                <input type="checkbox" id="nc_fold" ${cfg.foldRawTags ? 'checked' : ''} />
                <span>自动折叠聊天框里的 &lt;image&gt; / [img:] 原文</span>
            </label>
            <label class="checkbox_label">
                <input type="checkbox" id="nc_mono" ${cfg.monochromeMode ? 'checked' : ''} />
                <span>黑白网点脱色模式</span>
            </label>
            <label class="checkbox_label">
                <input type="checkbox" id="nc_strip_neg" ${cfg.stripAntiComicNegative ? 'checked' : ''} />
                <span>整页漫画自动剔除防分镜/防文字负面词</span>
            </label>

            <hr />
            <label>
                <span>画风预设切换</span>
                <select class="text_pole" id="nc_style_select">${styleOptions}</select>
            </label>
            <label>
                <span>正面画风 / 画师串（实时修改保存）</span>
                <textarea class="text_pole" rows="3" id="nc_style_pos">${escapeHtml(activeStyle?.positive)}</textarea>
            </label>
            <label>
                <span>负面提示词（实时修改保存）</span>
                <textarea class="text_pole" rows="2" id="nc_style_neg">${escapeHtml(activeStyle?.negative)}</textarea>
            </label>
            <div class="nai-comic-btn-row">
                <input type="text" class="text_pole" id="nc_new_style_name" placeholder="新画风名称..." style="flex:1;" />
                <button type="button" class="menu_button" id="nc_save_style_btn">另存为新画风</button>
                <button type="button" class="menu_button" id="nc_del_style_btn">删除当前</button>
            </div>

            <hr />
            <div style="font-size:12px;color:#93c5fd;">当前画风绑定的 NAI 官方参数（切换画风时自动切换）：</div>
            <div class="nai-comic-grid2">
                <label>
                    <span>模型</span>
                    <select class="text_pole" id="nc_model">
                        <option value="nai-diffusion-5-full" ${p.model === 'nai-diffusion-5-full' ? 'selected' : ''}>NAI V5 Full</option>
                        <option value="nai-diffusion-5-full-medium" ${p.model === 'nai-diffusion-5-full-medium' ? 'selected' : ''}>NAI V5 Full Medium (快速)</option>
                        <option value="nai-diffusion-5-curated" ${p.model === 'nai-diffusion-5-curated' ? 'selected' : ''}>NAI V5 Curated</option>
                        <option value="nai-diffusion-4-5-full" ${p.model === 'nai-diffusion-4-5-full' ? 'selected' : ''}>NAI V4.5 Full</option>
                        <option value="nai-diffusion-4-5-curated" ${p.model === 'nai-diffusion-4-5-curated' ? 'selected' : ''}>NAI V4.5 Curated</option>
                        <option value="nai-diffusion-4-full" ${p.model === 'nai-diffusion-4-full' ? 'selected' : ''}>NAI V4 Full</option>
                        <option value="nai-diffusion-3" ${p.model === 'nai-diffusion-3' ? 'selected' : ''}>NAI V3</option>
                    </select>
                </label>
                <label>
                    <span>采样器</span>
                    <select class="text_pole" id="nc_sampler">
                        <option value="k_dpmpp_2m_sde" ${p.sampler === 'k_dpmpp_2m_sde' ? 'selected' : ''}>k_dpmpp_2m_sde</option>
                        <option value="k_euler_ancestral" ${p.sampler === 'k_euler_ancestral' ? 'selected' : ''}>k_euler_ancestral</option>
                        <option value="k_euler" ${p.sampler === 'k_euler' ? 'selected' : ''}>k_euler</option>
                        <option value="k_dpmpp_2s_ancestral" ${p.sampler === 'k_dpmpp_2s_ancestral' ? 'selected' : ''}>k_dpmpp_2s_ancestral</option>
                        <option value="k_dpmpp_sde" ${p.sampler === 'k_dpmpp_sde' ? 'selected' : ''}>k_dpmpp_sde</option>
                        <option value="ddim_v3" ${p.sampler === 'ddim_v3' ? 'selected' : ''}>ddim_v3</option>
                    </select>
                </label>
                <label>
                    <span>调度器</span>
                    <select class="text_pole" id="nc_schedule">
                        <option value="karras" ${p.noiseSchedule === 'karras' ? 'selected' : ''}>Karras</option>
                        <option value="native" ${p.noiseSchedule === 'native' ? 'selected' : ''}>Native</option>
                        <option value="exponential" ${p.noiseSchedule === 'exponential' ? 'selected' : ''}>Exponential</option>
                        <option value="polyexponential" ${p.noiseSchedule === 'polyexponential' ? 'selected' : ''}>Polyexponential</option>
                    </select>
                </label>
                <label>
                    <span>尺寸预设</span>
                    <select class="text_pole" id="nc_size_preset">
                        <option value="portrait" ${p.sizePreset === 'portrait' ? 'selected' : ''}>竖版漫画 832×1216</option>
                        <option value="landscape" ${p.sizePreset === 'landscape' ? 'selected' : ''}>横版宽屏 1216×832</option>
                        <option value="square" ${p.sizePreset === 'square' ? 'selected' : ''}>正方 1024×1024</option>
                        <option value="large-portrait" ${p.sizePreset === 'large-portrait' ? 'selected' : ''}>大竖版 1024×1536</option>
                        <option value="custom" ${p.sizePreset === 'custom' ? 'selected' : ''}>自定义</option>
                    </select>
                </label>
            </div>
            <div class="nai-comic-grid3">
                <label><span>宽</span><input type="number" class="text_pole" id="nc_width" value="${p.width}" /></label>
                <label><span>高</span><input type="number" class="text_pole" id="nc_height" value="${p.height}" /></label>
                <label><span>Steps</span><input type="number" class="text_pole" id="nc_steps" value="${p.steps}" /></label>
                <label><span>CFG</span><input type="number" step="0.5" class="text_pole" id="nc_scale" value="${p.scale}" /></label>
                <label><span>CFG修正</span><input type="number" step="0.05" min="0" max="1" class="text_pole" id="nc_cfg_rescale" value="${p.cfgRescale ?? 0}" /></label>
                <label><span>Seed (-1随机)</span><input type="number" class="text_pole" id="nc_seed" value="${p.seed}" /></label>
            </div>
            <div class="nai-comic-grid2">
                <label>
                    <span>官方 UC 预设</span>
                    <select class="text_pole" id="nc_uc_preset">
                        <option value="0" ${Number(p.ucPreset ?? 0) === 0 ? 'selected' : ''}>Heavy</option>
                        <option value="1" ${Number(p.ucPreset ?? 0) === 1 ? 'selected' : ''}>Light</option>
                        <option value="2" ${Number(p.ucPreset ?? 0) === 2 ? 'selected' : ''}>Human Focus</option>
                        <option value="3" ${Number(p.ucPreset ?? 0) === 3 ? 'selected' : ''}>None</option>
                    </select>
                </label>
                <div style="display:flex;flex-direction:column;justify-content:flex-end;gap:4px;">
                    <label class="checkbox_label"><input type="checkbox" id="nc_variety" ${p.varietyBoost ? 'checked' : ''} /><span>Variety+</span></label>
                    <label class="checkbox_label"><input type="checkbox" id="nc_decrisper" ${p.decrisper ? 'checked' : ''} /><span>Decrisper</span></label>
                    <label class="checkbox_label"><input type="checkbox" id="nc_quality_toggle" ${p.qualityToggle !== false ? 'checked' : ''} /><span>Quality Tags</span></label>
                </div>
            </div>

            <label>
                <span>独立后端地址</span>
                <input type="text" class="text_pole" id="nc_backend" value="${escapeHtml(cfg.backendUrl)}" />
            </label>
            <div class="nai-comic-btn-row">
                <button type="button" class="menu_button" id="nc_check_btn">检测后端连接</button>
            </div>
            <div id="nc_status" class="nai-comic-status"></div>
        </div>

        <div class="nai-tab-pane" data-pane="prompts" style="display:none;">
            <label class="checkbox_label">
                <input type="checkbox" id="nc_inject_enabled" ${cfg.injectPromptsEnabled ? 'checked' : ''} />
                <span>向酒馆对话请求自动注入以下生图提示词条目</span>
            </label>
            <div id="nc_entries_list" class="nai-entries-list"></div>
            <div class="nai-comic-btn-row">
                <button type="button" class="menu_button" id="nc_add_entry_btn">+ 新增提示词条目</button>
                <button type="button" class="menu_button" id="nc_reset_entries_btn">恢复默认生图 1~8</button>
            </div>
        </div>
    `;
}

export function openFloatingModal() {
    let overlay = document.getElementById('qwqlang-modal-overlay');
    if (overlay) {
        overlay.remove();
        return;
    }

    const ctx = getStContext();
    const cfg = ensureSettings(ctx);
    const activeStyle = cfg.styles[cfg.activeStyleId] || Object.values(cfg.styles)[0];
    const p = getActiveStyleParams(cfg);

    overlay = document.createElement('div');
    overlay.id = 'qwqlang-modal-overlay';
    overlay.innerHTML = `
        <div id="qwqlang-modal-box">
            <div id="qwqlang-modal-header">
                <strong>qwqlang · NAI 漫画台控制台</strong>
                <button type="button" class="menu_button" id="qwqlang-modal-close">关闭</button>
            </div>
            <div id="qwqlang-modal-body" class="nai-comic-drawer-body">
                ${buildSettingsBodyHtml(cfg, activeStyle, p)}
            </div>
        </div>
    `;
    document.body.appendChild(overlay);

    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) overlay.remove();
    });
    overlay.querySelector('#qwqlang-modal-close')?.addEventListener('click', () => overlay.remove());

    bindSettingsEvents(overlay, ctx, cfg, () => {
        overlay.remove();
        openFloatingModal();
    });
}

export function mountFloatingLauncher() {
    if (!document.getElementById('qwqlang-fab')) {
        const fab = document.createElement('button');
        fab.id = 'qwqlang-fab';
        fab.type = 'button';
        fab.title = '打开 qwqlang 漫画台面板（可拖动）';
        fab.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i><span>qwqlang</span>';

        let dragging = false;
        let moved = false;
        let startX = 0;
        let startY = 0;
        let origRight = 22;
        let origBottom = 86;

        fab.addEventListener('pointerdown', (e) => {
            dragging = true;
            moved = false;
            startX = e.clientX;
            startY = e.clientY;
            origRight = parseFloat(fab.style.right || '22');
            origBottom = parseFloat(fab.style.bottom || '86');
            fab.setPointerCapture?.(e.pointerId);
        });
        fab.addEventListener('pointermove', (e) => {
            if (!dragging) return;
            const dx = startX - e.clientX;
            const dy = startY - e.clientY;
            if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
            fab.style.right = `${Math.max(8, Math.min(window.innerWidth - 90, origRight + dx))}px`;
            fab.style.bottom = `${Math.max(8, Math.min(window.innerHeight - 50, origBottom + dy))}px`;
        });
        fab.addEventListener('pointerup', () => {
            dragging = false;
            if (!moved) openFloatingModal();
        });

        document.body.appendChild(fab);
    }

    const menu = document.getElementById('extensionsMenu');
    if (menu && !document.getElementById('qwqlang-wand-item')) {
        const item = document.createElement('div');
        item.id = 'qwqlang-wand-item';
        item.className = 'list-group-item flex-container flexGap5 interactable';
        item.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i><span>qwqlang 漫画台</span>';
        item.addEventListener('click', () => {
            openFloatingModal();
        });
        menu.appendChild(item);
    }
}

export function renderSettingsDrawer() {
    mountFloatingLauncher();
    const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (!host) return;
    document.getElementById('nai-comic-studio-drawer')?.remove();

    const ctx = getStContext();
    const cfg = ensureSettings(ctx);
    const activeStyle = cfg.styles[cfg.activeStyleId] || Object.values(cfg.styles)[0];
    const p = getActiveStyleParams(cfg);

    const drawer = document.createElement('div');
    drawer.id = 'nai-comic-studio-drawer';
    drawer.className = 'inline-drawer';
    drawer.innerHTML = `
        <div class="qwqlang-drawer-toggle inline-drawer-header">
            <b>qwqlang</b>
            <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
        </div>
        <div class="inline-drawer-content nai-comic-drawer-body">
            <button type="button" class="menu_button" id="qwqlang_open_modal_btn">弹出独立大面板 (同悬浮球)</button>
            ${buildSettingsBodyHtml(cfg, activeStyle, p)}
        </div>
    `;

    host.appendChild(drawer);

    const header = drawer.querySelector('.qwqlang-drawer-toggle');
    const content = drawer.querySelector('.inline-drawer-content');
    const icon = drawer.querySelector('.inline-drawer-icon');
    content.style.display = 'none';
    header.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const isHidden = content.style.display === 'none';
        content.style.display = isHidden ? 'block' : 'none';
        icon.classList.toggle('down', !isHidden);
        icon.classList.toggle('up', isHidden);
    });
    drawer.querySelector('#qwqlang_open_modal_btn')?.addEventListener('click', openFloatingModal);

    bindSettingsEvents(drawer, ctx, cfg, () => {
        renderSettingsDrawer();
        const newDrawer = document.getElementById('nai-comic-studio-drawer');
        const newContent = newDrawer?.querySelector('.inline-drawer-content');
        const newIcon = newDrawer?.querySelector('.inline-drawer-icon');
        if (newContent && newIcon) {
            newContent.style.display = 'block';
            newIcon.classList.remove('down');
            newIcon.classList.add('up');
        }
    });
}

function bindSettingsEvents(rootEl, ctx, cfg, onRefresh) {
    const drawer = rootEl;

    // Tab switching
    const tabBtns = drawer.querySelectorAll('.nai-tab-btn');
    const tabPanes = drawer.querySelectorAll('.nai-tab-pane');
    tabBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
            const target = btn.dataset.tab;
            tabBtns.forEach((b) => b.classList.toggle('active', b === btn));
            tabPanes.forEach((p) => {
                p.style.display = p.dataset.pane === target ? 'flex' : 'none';
            });
        });
    });

    // Style & NAI param bindings
    const bindCheck = (id, key) => {
        const el = drawer.querySelector(id);
        el?.addEventListener('change', () => {
            cfg[key] = Boolean(el.checked);
            saveSettings(ctx);
        });
    };
    bindCheck('#nc_enabled', 'enabled');
    bindCheck('#nc_pure', 'pureComicMode');
    bindCheck('#nc_fold', 'foldRawTags');
    bindCheck('#nc_mono', 'monochromeMode');
    bindCheck('#nc_strip_neg', 'stripAntiComicNegative');

    const styleSelect = drawer.querySelector('#nc_style_select');
    const stylePos = drawer.querySelector('#nc_style_pos');
    const styleNeg = drawer.querySelector('#nc_style_neg');

    styleSelect.addEventListener('change', () => {
        cfg.activeStyleId = styleSelect.value;
        saveSettings(ctx);
        onRefresh();
    });
    stylePos.addEventListener('input', () => {
        if (cfg.styles[cfg.activeStyleId]) {
            cfg.styles[cfg.activeStyleId].positive = stylePos.value;
            saveSettings(ctx);
        }
    });
    styleNeg.addEventListener('input', () => {
        if (cfg.styles[cfg.activeStyleId]) {
            cfg.styles[cfg.activeStyleId].negative = styleNeg.value;
            saveSettings(ctx);
        }
    });

    drawer.querySelector('#nc_save_style_btn').addEventListener('click', () => {
        const nameInput = drawer.querySelector('#nc_new_style_name');
        const name = nameInput.value.trim();
        if (!name) {
            globalThis.toastr?.warning('请先输入新画风名称', 'qwqlang');
            return;
        }
        const newId = `custom-${Date.now()}`;
        cfg.styles[newId] = {
            id: newId,
            name,
            positive: stylePos.value,
            negative: styleNeg.value,
            naiParams: clone(getActiveStyleParams(cfg)),
        };
        cfg.activeStyleId = newId;
        saveSettings(ctx);
        onRefresh();
    });

    drawer.querySelector('#nc_del_style_btn').addEventListener('click', () => {
        const keys = Object.keys(cfg.styles);
        if (keys.length <= 1) {
            globalThis.toastr?.warning('至少保留一个画风预设', 'qwqlang');
            return;
        }
        delete cfg.styles[cfg.activeStyleId];
        cfg.activeStyleId = Object.keys(cfg.styles)[0];
        saveSettings(ctx);
        onRefresh();
    });

    const bindParam = (id, key, isNum = false) => {
        const el = drawer.querySelector(id);
        el?.addEventListener('change', () => {
            const targetParams = getActiveStyleParams(cfg);
            targetParams[key] = isNum ? Number(el.value) : el.value;
            saveSettings(ctx);
        });
    };
    const bindParamCheck = (id, key) => {
        const el = drawer.querySelector(id);
        el?.addEventListener('change', () => {
            const targetParams = getActiveStyleParams(cfg);
            targetParams[key] = Boolean(el.checked);
            saveSettings(ctx);
        });
    };
    bindParam('#nc_model', 'model');
    bindParam('#nc_sampler', 'sampler');
    bindParam('#nc_schedule', 'noiseSchedule');
    bindParam('#nc_width', 'width', true);
    bindParam('#nc_height', 'height', true);
    bindParam('#nc_steps', 'steps', true);
    bindParam('#nc_scale', 'scale', true);
    bindParam('#nc_cfg_rescale', 'cfgRescale', true);
    bindParam('#nc_seed', 'seed', true);
    bindParam('#nc_uc_preset', 'ucPreset', true);
    bindParamCheck('#nc_variety', 'varietyBoost');
    bindParamCheck('#nc_decrisper', 'decrisper');
    bindParamCheck('#nc_quality_toggle', 'qualityToggle');

    const sizePresetEl = drawer.querySelector('#nc_size_preset');
    const widthEl = drawer.querySelector('#nc_width');
    const heightEl = drawer.querySelector('#nc_height');
    sizePresetEl.addEventListener('change', () => {
        const preset = sizePresetEl.value;
        const targetParams = getActiveStyleParams(cfg);
        targetParams.sizePreset = preset;
        if (preset === 'portrait') { targetParams.width = 832; targetParams.height = 1216; }
        else if (preset === 'landscape') { targetParams.width = 1216; targetParams.height = 832; }
        else if (preset === 'square') { targetParams.width = 1024; targetParams.height = 1024; }
        else if (preset === 'large-portrait') { targetParams.width = 1024; targetParams.height = 1536; }
        widthEl.value = targetParams.width;
        heightEl.value = targetParams.height;
        saveSettings(ctx);
    });

    const backendEl = drawer.querySelector('#nc_backend');
    backendEl.addEventListener('input', () => {
        cfg.backendUrl = backendEl.value.trim() || BACKEND_DEFAULT;
        saveSettings(ctx);
    });

    drawer.querySelector('#nc_check_btn').addEventListener('click', async () => {
        const statusEl = drawer.querySelector('#nc_status');
        statusEl.textContent = '正在检测本地后端...';
        try {
            const res = await fetch(`${cfg.backendUrl}/api/health`);
            const data = await res.json();
            statusEl.textContent = data.ok
                ? `后端已连接（密钥状态: ${data.hasServerToken ? '已配置' : '未配置'}）`
                : '后端返回异常';
        } catch (e) {
            statusEl.textContent = `连接失败，请确认本地后端已启动 (${e.message || e})`;
        }
    });

    // Prompt entries rendering & binding
    const injectCheck = drawer.querySelector('#nc_inject_enabled');
    injectCheck.addEventListener('change', () => {
        cfg.injectPromptsEnabled = Boolean(injectCheck.checked);
        syncExtensionPrompts(ctx, cfg);
        saveSettings(ctx);
    });

    function renderEntriesList() {
        const listEl = drawer.querySelector('#nc_entries_list');
        listEl.innerHTML = '';
        cfg.promptEntries.forEach((entry, idx) => {
            const item = document.createElement('details');
            item.className = 'nai-entry-card';
            item.innerHTML = `
                <summary>
                    <input type="checkbox" class="nc-entry-enable" ${entry.enabled ? 'checked' : ''} />
                    <span class="nc-entry-title">${escapeHtml(entry.name)}</span>
                </summary>
                <div class="nai-entry-body">
                    <label><span>名称</span><input type="text" class="text_pole nc-entry-name" value="${escapeHtml(entry.name)}" /></label>
                    <div class="nai-comic-grid3">
                        <label>
                            <span>注入位置</span>
                            <select class="text_pole nc-entry-pos">
                                <option value="1" ${Number(entry.position) === 1 ? 'selected' : ''}>对话内深度</option>
                                <option value="2" ${Number(entry.position) === 2 ? 'selected' : ''}>主提示前</option>
                                <option value="0" ${Number(entry.position) === 0 ? 'selected' : ''}>主提示后</option>
                            </select>
                        </label>
                        <label><span>深度</span><input type="number" class="text_pole nc-entry-depth" value="${Number(entry.depth ?? 0)}" /></label>
                        <label>
                            <span>角色</span>
                            <select class="text_pole nc-entry-role">
                                <option value="0" ${Number(entry.role) === 0 ? 'selected' : ''}>System</option>
                                <option value="1" ${Number(entry.role) === 1 ? 'selected' : ''}>User</option>
                                <option value="2" ${Number(entry.role) === 2 ? 'selected' : ''}>Assistant</option>
                            </select>
                        </label>
                    </div>
                    <label><span>提示词内容</span><textarea class="text_pole nc-entry-content" rows="5">${escapeHtml(entry.content)}</textarea></label>
                    <button type="button" class="menu_button nc-entry-del">删除此条目</button>
                </div>
            `;

            const enableBox = item.querySelector('.nc-entry-enable');
            enableBox.addEventListener('click', (e) => e.stopPropagation());
            enableBox.addEventListener('change', () => {
                entry.enabled = Boolean(enableBox.checked);
                syncExtensionPrompts(ctx, cfg);
                saveSettings(ctx);
            });

            item.querySelector('.nc-entry-name').addEventListener('input', (e) => {
                entry.name = e.target.value;
                item.querySelector('.nc-entry-title').textContent = entry.name;
                saveSettings(ctx);
            });
            item.querySelector('.nc-entry-pos').addEventListener('change', (e) => {
                entry.position = Number(e.target.value);
                syncExtensionPrompts(ctx, cfg);
                saveSettings(ctx);
            });
            item.querySelector('.nc-entry-depth').addEventListener('change', (e) => {
                entry.depth = Number(e.target.value);
                syncExtensionPrompts(ctx, cfg);
                saveSettings(ctx);
            });
            item.querySelector('.nc-entry-role').addEventListener('change', (e) => {
                entry.role = Number(e.target.value);
                syncExtensionPrompts(ctx, cfg);
                saveSettings(ctx);
            });
            item.querySelector('.nc-entry-content').addEventListener('input', (e) => {
                entry.content = e.target.value;
                syncExtensionPrompts(ctx, cfg);
                saveSettings(ctx);
            });
            item.querySelector('.nc-entry-del').addEventListener('click', () => {
                clearExtensionPrompts(ctx, { promptEntries: [entry] });
                cfg.promptEntries.splice(idx, 1);
                syncExtensionPrompts(ctx, cfg);
                saveSettings(ctx);
                renderEntriesList();
            });

            listEl.appendChild(item);
        });
    }

    renderEntriesList();

    drawer.querySelector('#nc_add_entry_btn').addEventListener('click', () => {
        const num = cfg.promptEntries.length + 1;
        cfg.promptEntries.push({
            id: `gen_custom_${Date.now()}`,
            name: `生图 ${num} | 自定义条目`,
            enabled: true,
            position: 1,
            depth: 0,
            role: 0,
            content: '',
        });
        syncExtensionPrompts(ctx, cfg);
        saveSettings(ctx);
        renderEntriesList();
    });

    drawer.querySelector('#nc_reset_entries_btn').addEventListener('click', () => {
        clearExtensionPrompts(ctx, cfg);
        cfg.promptEntries = clone(DEFAULT_PROMPT_ENTRIES);
        syncExtensionPrompts(ctx, cfg);
        saveSettings(ctx);
        renderEntriesList();
        globalThis.toastr?.success('已恢复默认生图 1~8 条目', 'NAI 漫画台');
    });
}

import { DEFAULT_NAI_PARAMS, DEFAULT_PROMPT_ENTRIES } from './defaults.js';
import { backendRoot, fetchJson } from './requests.js';
import { cancelPendingGenerations, disposeMessageComics, generateLatestComic, restoreCachedComics } from './messages.js';
import { readPresetStyles } from './style-import.js';

import { BACKEND_DEFAULT, ensureSettings, getStContext, saveSettings, syncExtensionPrompts } from './settings.js';
export { ensureSettings, getStContext, syncExtensionPrompts, clearExtensionPrompts } from './settings.js';
export { renderMessageComic, restoreCachedComics, cancelPendingGenerations, disposeMessageComics } from './messages.js';

function clone(obj) { return JSON.parse(JSON.stringify(obj)); }
function getActiveStyleParams(cfg) { return cfg.styles[cfg.activeStyleId].naiParams; }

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
    const isMedium = p.model === 'nai-diffusion-5-full-medium';
    if (isMedium) p = { ...p, sampler: 'k_euler_ancestral', noiseSchedule: 'native', steps: 14, cfgRescale: 0, ucPreset: 0 };
    const styleOptions = Object.values(cfg.styles)
        .map((s) => `<option value="${escapeHtml(s.id)}" ${s.id === cfg.activeStyleId ? 'selected' : ''}>${escapeHtml(s.name)}</option>`)
        .join('');

    return `
        <div data-qwqlang-settings>
        <nav class="nai-comic-tabs" aria-label="漫画台设置">
            <button type="button" class="menu_button nai-tab-btn" data-tab="generation">漫画出图</button>
            <button type="button" class="menu_button nai-tab-btn active" data-tab="style">画风与参数</button>
            <button type="button" class="menu_button nai-tab-btn" data-tab="prompts">生图提示词</button>
        </nav>

        <div class="nai-tab-pane" data-pane="generation" style="display:none;">
            <h3 class="qwqlang-section-title">聊天漫画</h3>
            <label class="checkbox_label">
                <input type="checkbox" id="nc_enabled" ${cfg.enabled ? 'checked' : ''} />
                <span>启用漫画插件</span>
            </label>
            <label class="checkbox_label">
                <input type="checkbox" id="nc_auto_generate" ${cfg.autoGenerate ? 'checked' : ''} />
                <span>收到新回复后自动生图</span>
            </label>
            <label class="checkbox_label">
                <input type="checkbox" id="nc_pure" ${cfg.pureComicMode ? 'checked' : ''} />
                <span>纯漫画模式（隐藏正文，仅显示漫画页）</span>
            </label>
            <label class="checkbox_label">
                <input type="checkbox" id="nc_fold" ${cfg.foldRawTags ? 'checked' : ''} />
                <span>自动折叠聊天框里的 &lt;image&gt; / [img:] 原文</span>
            </label>
            <div class="nai-comic-btn-row">
                <button type="button" class="menu_button" id="nc_generate_latest">补画最新回复</button>
                <button type="button" class="menu_button" id="nc_stop_generation">停止出图</button>
            </div>
            <div id="nc_generation_status" class="nai-comic-status" role="status"></div>
            <label>
                <span>独立后端地址</span>
                <input type="text" class="text_pole" id="nc_backend" value="${escapeHtml(cfg.backendUrl)}" />
            </label>
            <div class="nai-comic-btn-row">
                <button type="button" class="menu_button" id="nc_check_btn">检测后端连接</button>
            </div>
            <div id="nc_status" class="nai-comic-status" role="status"></div>
        </div>

        <div class="nai-tab-pane" data-pane="style">
            <h3 class="qwqlang-section-title">画风预设</h3>
            <label class="checkbox_label">
                <input type="checkbox" id="nc_mono" ${activeStyle?.monochromeMode ? 'checked' : ''} />
                <span>当前画风使用黑白网点</span>
            </label>
            <label class="checkbox_label">
                <input type="checkbox" id="nc_strip_neg" ${activeStyle?.stripAntiComicNegative ? 'checked' : ''} />
                <span>当前画风移除抑制分镜和文字的负面词</span>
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
            <details id="nc_style_import">
                <summary>从酒馆预设导入画风</summary>
                <label><span>预设 JSON 文件</span><input type="file" id="nc_style_file" accept=".json,application/json" /></label>
                <div id="nc_style_candidates"></div>
                <button type="button" class="menu_button" id="nc_import_styles" disabled>导入所选画风</button>
                <div class="nai-comic-status" id="nc_style_import_status" role="status"></div>
            </details>

            <hr />
            <h3 class="qwqlang-section-title">当前画风的 NovelAI 参数</h3>
            ${isMedium ? '<div class="nai-comic-status">Medium 固定使用 14 步、Euler Ancestral、Heavy UC；自定义负面词与 CFG 修正不生效。原画风参数会保留，切回其他模型后恢复。</div>' : ''}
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

        </div>

        <div class="nai-tab-pane" data-pane="prompts" style="display:none;">
            <div class="qwqlang-prompt-control">
                <label class="checkbox_label">
                    <input type="checkbox" id="nc_inject_enabled" ${cfg.sendComicPromptEntries ? 'checked' : ''} />
                    <strong>对话使用插件提示词</strong>
                </label>
                <p>生图 1–8 和自定义条目存放在漫画台。开启后，启用的条目会随对话请求发送。同位置、深度和角色的条目按列表顺序发送。</p>
            </div>
            <div id="nc_entries_list" class="nai-entries-list"></div>
            <div class="nai-comic-btn-row">
                <button type="button" class="menu_button" id="nc_add_entry_btn">+ 新增提示词条目</button>
                <button type="button" class="menu_button" id="nc_reset_entries_btn">补回缺失的生图 1–8</button>
            </div>
        </div>
        </div>
    `;
}

function refreshSettingsRoot(root) {
    const form = root.querySelector('[data-qwqlang-settings]');
    if (!form) return;
    const tab = form.querySelector('.nai-tab-btn.active')?.dataset.tab;
    const cfg = ensureSettings(getStContext());
    form.outerHTML = buildSettingsBodyHtml(cfg, cfg.styles[cfg.activeStyleId], getActiveStyleParams(cfg));
    bindSettingsEvents(root, getStContext(), cfg, () => refreshSettingsRoot(root));
    if (tab) root.querySelector(`.nai-tab-btn[data-tab="${tab}"]`)?.click();
}

function refreshSettingsPeers(origin) {
    for (const id of ['nai-comic-studio-drawer', 'qwqlang-modal-overlay']) {
        const peer = document.getElementById(id);
        if (peer && peer !== origin) refreshSettingsRoot(peer);
    }
}

function bindStyleImport(root, cfg, persist) {
    const input = root.querySelector('#nc_style_file');
    const list = root.querySelector('#nc_style_candidates');
    const submit = root.querySelector('#nc_import_styles');
    const status = root.querySelector('#nc_style_import_status');
    const styleSelect = root.querySelector('#nc_style_select');
    let selection = [];
    let readSequence = 0;

    input.addEventListener('change', async () => {
        const sequence = ++readSequence;
        const file = input.files[0];
        list.replaceChildren();
        selection = [];
        status.textContent = '';
        submit.disabled = true;
        if (!file) return;
        try {
            if (file.size > 8 * 1024 * 1024) throw new Error('请选择小于 8 MB 的预设 JSON');
            const options = readPresetStyles(JSON.parse(await file.text()));
            if (sequence !== readSequence || !input.isConnected) return;
            if (!options.length) throw new Error('预设中没有以「画风-」或「画师串-」命名的条目');
            selection = options.map((style) => {
                const label = document.createElement('label');
                label.className = 'checkbox_label';
                const checkbox = document.createElement('input');
                checkbox.type = 'checkbox';
                checkbox.addEventListener('change', () => {
                    submit.disabled = !selection.some((entry) => entry.checkbox.checked);
                });
                label.append(checkbox, document.createTextNode(style.name));
                list.append(label);
                return { style, checkbox };
            });
            status.textContent = '勾选要加入画风列表的条目。';
        } catch (error) {
            if (sequence === readSequence) status.textContent = error.message;
        }
    });

    submit.addEventListener('click', () => {
        const chosen = selection.filter(({ checkbox }) => checkbox.checked);
        const knownNames = new Set(Object.values(cfg.styles).map(({ name }) => name));
        let count = 0;
        for (const { style, checkbox } of chosen) {
            checkbox.checked = false;
            if (knownNames.has(style.name)) continue;
            const id = `import-${Date.now()}-${Math.random().toString(36).slice(2)}`;
            cfg.styles[id] = {
                ...style, id, naiParams: clone(DEFAULT_NAI_PARAMS),
                monochromeMode: false, stripAntiComicNegative: false,
            };
            styleSelect.add(new Option(style.name, id));
            knownNames.add(style.name);
            count++;
        }
        submit.disabled = true;
        if (count) persist();
        const skipped = chosen.length - count;
        status.textContent = `已导入 ${count} 套${skipped ? `，跳过 ${skipped} 套同名画风` : ''}。`;
    });
}

let modalCleanup;

export function closeFloatingModal() {
    modalCleanup?.();
}

export function openFloatingModal() {
    if (modalCleanup) {
        closeFloatingModal();
        return;
    }

    const ctx = getStContext();
    const cfg = ensureSettings(ctx);
    const activeStyle = cfg.styles[cfg.activeStyleId] || Object.values(cfg.styles)[0];
    const p = getActiveStyleParams(cfg);

    const overlay = document.createElement('div');
    overlay.id = 'qwqlang-modal-overlay';
    overlay.innerHTML = `
        <div id="qwqlang-modal-box">
            <div id="qwqlang-modal-header">
                <div class="qwqlang-panel-heading"><strong>漫画台</strong><span>qwqlang · NovelAI</span></div>
                <button type="button" class="menu_button" id="qwqlang-modal-close">关闭</button>
            </div>
            <div id="qwqlang-modal-body" class="nai-comic-drawer-body">
                ${buildSettingsBodyHtml(cfg, activeStyle, p)}
            </div>
        </div>
    `;
    document.body.appendChild(overlay);

    const viewport = window.visualViewport;
    const listeners = new AbortController();
    const opener = document.activeElement;
    const fitViewport = () => {
        if (!viewport) return;
        overlay.style.top = `${viewport.offsetTop}px`;
        overlay.style.left = `${viewport.offsetLeft}px`;
        overlay.style.width = `${viewport.width}px`;
        overlay.style.height = `${viewport.height}px`;
    };
    const close = () => {
        listeners.abort();
        overlay.remove();
        modalCleanup = undefined;
        if (opener?.isConnected) opener.focus();
    };
    modalCleanup = close;
    fitViewport();
    for (const type of ['resize', 'scroll']) {
        viewport?.addEventListener(type, fitViewport, { signal: listeners.signal });
    }
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) close();
    });
    overlay.querySelector('#qwqlang-modal-close')?.addEventListener('click', close);
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-label', 'qwqlang 漫画台控制台');
    overlay.tabIndex = -1;
    overlay.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') { event.stopPropagation(); close(); }
    });
    overlay.focus();

    bindSettingsEvents(overlay, ctx, cfg, () => refreshSettingsRoot(overlay));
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
            if (e.button !== 0) return;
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
        });
        fab.addEventListener('pointercancel', () => { dragging = false; moved = true; });
        fab.addEventListener('lostpointercapture', () => { dragging = false; });
        fab.addEventListener('click', (event) => {
            if (event.detail === 0 || !moved) openFloatingModal();
            moved = false;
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
    const persist = () => {
        saveSettings(ctx);
        refreshSettingsPeers(drawer);
    };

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
            if (key === 'enabled') {
                syncExtensionPrompts(ctx, cfg);
                if (cfg.enabled) restoreCachedComics();
                else disposeMessageComics();
            }
            if (key === 'pureComicMode') {
                for (const original of document.querySelectorAll('.nai-comic-original')) original.hidden = cfg.pureComicMode;
            }
            persist();
        });
    };
    bindCheck('#nc_enabled', 'enabled');
    bindCheck('#nc_auto_generate', 'autoGenerate');
    bindCheck('#nc_pure', 'pureComicMode');
    bindCheck('#nc_fold', 'foldRawTags');
    for (const [id, key] of [['nc_mono', 'monochromeMode'], ['nc_strip_neg', 'stripAntiComicNegative']]) {
        const field = drawer.querySelector(`#${id}`);
        field.addEventListener('change', () => {
            cfg.styles[cfg.activeStyleId][key] = field.checked;
            persist();
        });
    }

    const latest = drawer.querySelector('#nc_generate_latest');
    const generationStatus = drawer.querySelector('#nc_generation_status');
    latest.addEventListener('click', async () => {
        latest.disabled = true;
        generationStatus.textContent = '正在处理最新回复的缺页…';
        try {
            await generateLatestComic();
            if (generationStatus.textContent !== '已停止出图') generationStatus.textContent = '处理结束，结果见聊天中的漫画页。';
        } catch (error) {
            generationStatus.textContent = error.message;
        } finally {
            latest.disabled = false;
        }
    });
    drawer.querySelector('#nc_stop_generation').addEventListener('click', () => {
        cancelPendingGenerations();
        restoreCachedComics();
        generationStatus.textContent = '已停止出图';
    });

    const styleSelect = drawer.querySelector('#nc_style_select');
    const stylePos = drawer.querySelector('#nc_style_pos');
    const styleNeg = drawer.querySelector('#nc_style_neg');

    styleSelect.addEventListener('change', () => {
        cfg.activeStyleId = styleSelect.value;
        persist();
        onRefresh();
    });
    stylePos.addEventListener('input', () => {
        if (cfg.styles[cfg.activeStyleId]) {
            cfg.styles[cfg.activeStyleId].positive = stylePos.value;
            persist();
        }
    });
    styleNeg.addEventListener('input', () => {
        if (cfg.styles[cfg.activeStyleId]) {
            cfg.styles[cfg.activeStyleId].negative = styleNeg.value;
            persist();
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
            monochromeMode: cfg.styles[cfg.activeStyleId].monochromeMode,
            stripAntiComicNegative: cfg.styles[cfg.activeStyleId].stripAntiComicNegative,
            naiParams: clone(getActiveStyleParams(cfg)),
        };
        cfg.activeStyleId = newId;
        persist();
        onRefresh();
    });

    bindStyleImport(drawer, cfg, persist);

    drawer.querySelector('#nc_del_style_btn').addEventListener('click', () => {
        const keys = Object.keys(cfg.styles);
        if (keys.length <= 1) {
            globalThis.toastr?.warning('至少保留一个画风预设', 'qwqlang');
            return;
        }
        delete cfg.styles[cfg.activeStyleId];
        cfg.activeStyleId = Object.keys(cfg.styles)[0];
        persist();
        onRefresh();
    });

    const bindParam = (id, key, isNum = false) => {
        const el = drawer.querySelector(id);
        el?.addEventListener('change', () => {
            const targetParams = getActiveStyleParams(cfg);
            targetParams[key] = isNum ? Number(el.value) : el.value;
            persist();
            if (key === 'model') onRefresh();
        });
    };
    const bindParamCheck = (id, key) => {
        const el = drawer.querySelector(id);
        el?.addEventListener('change', () => {
            const targetParams = getActiveStyleParams(cfg);
            targetParams[key] = Boolean(el.checked);
            persist();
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
    if (getActiveStyleParams(cfg).model === 'nai-diffusion-5-full-medium') {
        for (const id of ['nc_steps', 'nc_sampler', 'nc_schedule', 'nc_cfg_rescale', 'nc_uc_preset', 'nc_style_neg']) {
            drawer.querySelector(`#${id}`).disabled = true;
        }
    }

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
        persist();
    });

    const backendEl = drawer.querySelector('#nc_backend');
    backendEl.addEventListener('input', () => {
        cfg.backendUrl = backendEl.value.trim() || BACKEND_DEFAULT;
        persist();
    });

    drawer.querySelector('#nc_check_btn').addEventListener('click', async () => {
        const statusEl = drawer.querySelector('#nc_status');
        statusEl.textContent = '正在检测本地后端...';
        try {
            const data = await fetchJson(`${backendRoot(cfg.backendUrl)}/api/health`, {}, 8000);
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
        cfg.sendComicPromptEntries = injectCheck.checked;
        syncExtensionPrompts(ctx, cfg);
        persist();
    });

    function renderEntriesList(focusId) {
        const listEl = drawer.querySelector('#nc_entries_list');
        const openIds = new Set([...listEl.querySelectorAll('details[open]')].map((item) => item.dataset.entryId));
        listEl.innerHTML = '';
        cfg.promptEntries.forEach((entry, idx) => {
            const item = document.createElement('details');
            item.className = 'nai-entry-card';
            item.dataset.entryId = entry.id;
            item.open = openIds.has(entry.id) || focusId === entry.id;
            item.innerHTML = `
                <summary>
                    <input type="checkbox" class="nc-entry-enable" aria-label="启用此条目" ${entry.enabled ? 'checked' : ''} />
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
                                <option value="0" ${Number(entry.position) === 0 ? 'selected' : ''}>提示区</option>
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
                    <div class="nai-comic-btn-row">
                        <button type="button" class="menu_button nc-entry-up" ${idx === 0 ? 'disabled' : ''}>上移</button>
                        <button type="button" class="menu_button nc-entry-down" ${idx === cfg.promptEntries.length - 1 ? 'disabled' : ''}>下移</button>
                        <button type="button" class="menu_button nc-entry-del">删除此条目</button>
                    </div>
                </div>
            `;

            const enableBox = item.querySelector('.nc-entry-enable');
            enableBox.addEventListener('click', (e) => e.stopPropagation());
            enableBox.addEventListener('change', () => {
                entry.enabled = Boolean(enableBox.checked);
                syncExtensionPrompts(ctx, cfg);
                persist();
            });

            item.querySelector('.nc-entry-name').addEventListener('input', (e) => {
                entry.name = e.target.value;
                item.querySelector('.nc-entry-title').textContent = entry.name;
                persist();
            });
            item.querySelector('.nc-entry-pos').addEventListener('change', (e) => {
                entry.position = Number(e.target.value);
                syncExtensionPrompts(ctx, cfg);
                persist();
            });
            item.querySelector('.nc-entry-depth').addEventListener('change', (e) => {
                entry.depth = Number(e.target.value);
                syncExtensionPrompts(ctx, cfg);
                persist();
            });
            item.querySelector('.nc-entry-role').addEventListener('change', (e) => {
                entry.role = Number(e.target.value);
                syncExtensionPrompts(ctx, cfg);
                persist();
            });
            item.querySelector('.nc-entry-content').addEventListener('input', (e) => {
                entry.content = e.target.value;
                syncExtensionPrompts(ctx, cfg);
                persist();
            });
            for (const [control, delta] of [['.nc-entry-up', -1], ['.nc-entry-down', 1]]) {
                item.querySelector(control).addEventListener('click', () => {
                    cfg.promptEntries.splice(idx, 1);
                    cfg.promptEntries.splice(idx + delta, 0, entry);
                    syncExtensionPrompts(ctx, cfg);
                    persist();
                    renderEntriesList(entry.id);
                });
            }
            item.querySelector('.nc-entry-del').addEventListener('click', () => {
                cfg.promptEntries.splice(idx, 1);
                syncExtensionPrompts(ctx, cfg);
                persist();
                renderEntriesList();
            });

            listEl.appendChild(item);
            if (focusId === entry.id) item.querySelector('summary').focus();
        });
    }

    renderEntriesList();

    drawer.querySelector('#nc_add_entry_btn').addEventListener('click', () => {
        const num = cfg.promptEntries.length + 1;
        const id = `gen_custom_${Date.now()}_${Math.random().toString(36).slice(2)}`;
        cfg.promptEntries.push({
            id,
            name: `自定义生图条目 ${num}`,
            enabled: true,
            position: 1,
            depth: 0,
            role: 0,
            content: '',
        });
        syncExtensionPrompts(ctx, cfg);
        persist();
        renderEntriesList(id);
    });

    drawer.querySelector('#nc_reset_entries_btn').addEventListener('click', () => {
        const ids = new Set(cfg.promptEntries.map(({ id }) => id));
        const missing = DEFAULT_PROMPT_ENTRIES.filter(({ id }) => !ids.has(id));
        cfg.promptEntries.push(...clone(missing));
        syncExtensionPrompts(ctx, cfg);
        persist();
        renderEntriesList();
        globalThis.toastr?.info(missing.length ? `已补回 ${missing.length} 个默认条目` : '八个默认条目已齐全', 'NAI 漫画台');
    });
}

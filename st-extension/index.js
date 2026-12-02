/* ============================================================
 * NAI Comic Studio - SillyTavern 私人扩展入口
 * 借鉴 st-chatu8-dna 入口规范：保持零静态 import / export，
 * 同时向 #extensions_settings2 注入与「小白X / 酒馆助手」同级的折叠设置面板。
 * ============================================================ */
(function () {
    const MODULE = 'nai-comic-studio';
    const LOAD_FLAG = '__naiComicStudioLoaded';
    const BACKEND_URL = 'http://127.0.0.1:3210';
    const STUDIO_URL = 'http://127.0.0.1:5173';

    if (globalThis[LOAD_FLAG]) return;
    globalThis[LOAD_FLAG] = true;

    function getStContext() {
        try {
            const st = globalThis.SillyTavern;
            if (st && typeof st.getContext === 'function') return st.getContext();
        } catch (_e) {
            /* ignore */
        }
        return null;
    }

    function ensureSettings(ctx) {
        const store = (ctx && ctx.extension_settings) || globalThis.extension_settings || {};
        if (!store[MODULE]) {
            store[MODULE] = {
                enabled: true,
                pureComicMode: false,
                backendUrl: BACKEND_URL,
                studioUrl: STUDIO_URL,
            };
        }
        return store[MODULE];
    }

    function saveSettings(ctx) {
        try {
            if (ctx && typeof ctx.saveSettingsDebounced === 'function') {
                ctx.saveSettingsDebounced();
            }
        } catch (_e) {
            /* ignore */
        }
    }

    function parseImageBlocksFromText(raw) {
        const blocks = [];
        const regex = /<image>([\s\S]*?)<\/image>|\[img:\s*([\s\S]*?)\]/gi;
        let match;
        while ((match = regex.exec(raw)) !== null) {
            const inner = (match[1] || match[2] || '').trim();
            if (inner) blocks.push({ fullMatch: match[0], inner, isXml: Boolean(match[1]) });
        }
        return blocks;
    }

    async function renderMessageComic(messageId) {
        const ctx = getStContext();
        const cfg = ensureSettings(ctx);
        if (!cfg.enabled) return;

        const msgEl = document.querySelector(`.mes[mesid="${messageId}"] .mes_text`);
        if (!msgEl || msgEl.dataset.naiComicDone === '1') return;

        const rawText = (ctx && ctx.chat && ctx.chat[messageId] && ctx.chat[messageId].mes) || msgEl.textContent || '';
        const blocks = parseImageBlocksFromText(rawText);
        if (blocks.length === 0) return;

        msgEl.dataset.naiComicDone = '1';

        const container = document.createElement('div');
        container.className = 'nai-comic-strip';
        if (cfg.pureComicMode) {
            msgEl.innerHTML = '';
        }
        msgEl.appendChild(container);

        for (let i = 0; i < blocks.length; i++) {
            const card = document.createElement('div');
            card.className = 'nai-comic-card';
            card.textContent = `正在调用本地后端生成第 ${i + 1} / ${blocks.length} 页漫画...`;
            container.appendChild(card);

            try {
                const payload = {
                    input: blocks[i].inner,
                    model: 'nai-diffusion-5-full',
                    action: 'generate',
                    parameters: {
                        params_version: 3,
                        width: 832,
                        height: 1216,
                        scale: 8,
                        sampler: 'k_dpmpp_2m_sde',
                        noise_schedule: 'karras',
                        steps: 28,
                        n_samples: 1,
                        ucPreset: 0,
                        qualityToggle: true,
                        seed: Math.floor(Math.random() * 2147483647),
                    },
                };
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

    function renderSettingsDrawer() {
        const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
        if (!host || document.getElementById('nai-comic-studio-drawer')) return;

        const ctx = getStContext();
        const cfg = ensureSettings(ctx);

        const drawer = document.createElement('div');
        drawer.id = 'nai-comic-studio-drawer';
        drawer.className = 'inline-drawer';
        drawer.innerHTML = `
            <div class="inline-drawer-toggle inline-drawer-header">
                <b>NAI 漫画台私人插件</b>
                <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
            </div>
            <div class="inline-drawer-content nai-comic-drawer-body">
                <label class="checkbox_label">
                    <input type="checkbox" id="nai_comic_enabled" ${cfg.enabled ? 'checked' : ''} />
                    <span>启用消息自动生图（拦截 &lt;image&gt; 与 [img:]）</span>
                </label>
                <label class="checkbox_label">
                    <input type="checkbox" id="nai_comic_pure_mode" ${cfg.pureComicMode ? 'checked' : ''} />
                    <span>纯漫画模式（隐藏正文，仅显示漫画页）</span>
                </label>
                <label>
                    <span>独立后端地址</span>
                    <input type="text" class="text_pole" id="nai_comic_backend_url" value="${cfg.backendUrl}" />
                </label>
                <div class="nai-comic-btn-row">
                    <button type="button" class="menu_button" id="nai_comic_check_btn">检测后端连接</button>
                    <button type="button" class="menu_button" id="nai_comic_open_studio_btn">打开完整漫画工作台</button>
                </div>
                <div id="nai_comic_status_text" class="nai-comic-status"></div>
            </div>
        `;

        host.appendChild(drawer);

        const header = drawer.querySelector('.inline-drawer-toggle');
        const content = drawer.querySelector('.inline-drawer-content');
        const icon = drawer.querySelector('.inline-drawer-icon');
        if (header && content && icon) {
            content.style.display = 'none';
            header.addEventListener('click', () => {
                const isHidden = content.style.display === 'none';
                content.style.display = isHidden ? 'block' : 'none';
                icon.classList.toggle('down', !isHidden);
                icon.classList.toggle('up', isHidden);
            });
        }

        const enabledEl = drawer.querySelector('#nai_comic_enabled');
        const pureEl = drawer.querySelector('#nai_comic_pure_mode');
        const urlEl = drawer.querySelector('#nai_comic_backend_url');
        const checkBtn = drawer.querySelector('#nai_comic_check_btn');
        const openBtn = drawer.querySelector('#nai_comic_open_studio_btn');
        const statusEl = drawer.querySelector('#nai_comic_status_text');

        enabledEl?.addEventListener('change', () => {
            cfg.enabled = Boolean(enabledEl.checked);
            saveSettings(ctx);
        });
        pureEl?.addEventListener('change', () => {
            cfg.pureComicMode = Boolean(pureEl.checked);
            saveSettings(ctx);
        });
        urlEl?.addEventListener('input', () => {
            cfg.backendUrl = urlEl.value.trim() || BACKEND_URL;
            saveSettings(ctx);
        });
        checkBtn?.addEventListener('click', async () => {
            if (statusEl) statusEl.textContent = '正在检测本地后端...';
            try {
                const res = await fetch(`${cfg.backendUrl}/api/health`);
                const data = await res.json();
                if (statusEl) {
                    statusEl.textContent = data.ok
                        ? `后端已连接（密钥状态: ${data.hasServerToken ? '已配置' : '未配置'}）`
                        : '后端返回异常';
                }
            } catch (e) {
                if (statusEl) statusEl.textContent = `连接失败，请先在项目目录运行 npm.cmd run dev (${e.message || e})`;
            }
        });
        openBtn?.addEventListener('click', () => {
            window.open(cfg.studioUrl || STUDIO_URL, '_blank');
        });
    }

    function registerMenu() {
        const menu = document.getElementById('extensionsMenu');
        if (!menu || document.getElementById('nai-comic-menu-item')) return;
        const item = document.createElement('div');
        item.id = 'nai-comic-menu-item';
        item.className = 'list-group-item flex-container flexGap5';
        item.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i><span>NAI 漫画台工作台</span>';
        item.addEventListener('click', () => {
            const cfg = ensureSettings(getStContext());
            window.open(cfg.studioUrl || STUDIO_URL, '_blank');
        });
        menu.appendChild(item);
    }

    function init() {
        const ctx = getStContext();
        ensureSettings(ctx);
        renderSettingsDrawer();
        registerMenu();

        if (ctx && ctx.eventSource && ctx.event_types) {
            const evt = ctx.event_types.CHARACTER_MESSAGE_RENDERED || 'character_message_rendered';
            ctx.eventSource.on(evt, (messageId) => {
                renderMessageComic(messageId);
            });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => setTimeout(init, 500));
    } else {
        setTimeout(init, 500);
    }
})();

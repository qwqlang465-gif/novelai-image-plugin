/* ============================================================
 * NAI Comic Studio - SillyTavern 私人扩展入口
 * 借鉴 st-chatu8-dna 入口规范：保持零静态 import / export，
 * 避免在部分 SillyTavern 构建中被当普通脚本加载时报错。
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

    function registerMenu() {
        const menu = document.getElementById('extensionsMenu');
        if (!menu || document.getElementById('nai-comic-menu-item')) return;
        const item = document.createElement('div');
        item.id = 'nai-comic-menu-item';
        item.className = 'list-group-item flex-container flexGap5';
        item.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i><span>NAI 漫画台工作台</span>';
        item.addEventListener('click', () => {
            const cfg = ensureSettings(getStContext());
            window.open(cfg.studioUrl, '_blank');
        });
        menu.appendChild(item);
    }

    function init() {
        const ctx = getStContext();
        ensureSettings(ctx);
        registerMenu();

        if (ctx && ctx.eventSource && ctx.event_types) {
            const evt = ctx.event_types.CHARACTER_MESSAGE_RENDERED || 'character_message_rendered';
            ctx.eventSource.on(evt, (messageId) => {
                renderMessageComic(messageId);
            });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        setTimeout(init, 600);
    }
})();

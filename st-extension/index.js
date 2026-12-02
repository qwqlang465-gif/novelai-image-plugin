/* ============================================================
 * NAI Comic Studio - SillyTavern 私人扩展入口 v0.2.0
 * 借鉴 st-chatu8-dna 零静态导入 + 智库 (zhiku-tavern-helper) 楼层按钮/折叠/画风直选
 * ============================================================ */
(function () {
    const MODULE = 'nai-comic-studio';
    const LOAD_FLAG = '__naiComicStudioLoaded';
    const BACKEND_URL = 'http://127.0.0.1:3210';
    const STUDIO_URL = 'http://127.0.0.1:5173';

    if (globalThis[LOAD_FLAG]) return;
    globalThis[LOAD_FLAG] = true;

    const DOUJIN_POS =
        '0.1::misaka 12003-gou::, 0.3::houtengeki::, 0.4::toma::, 0.3::ebora::, 0.4::himemura saki::, typehatena, 0.5::artist:pumpkinspicelatte::, 0.8::wagashi (dagashiya)::, 0.8::utsusumi kio::, 0.6::modare::, mameojitan, 0.8::artist:shinjiro::, artist:imamura ryou, 0.5::artist:lunch (shin new)::, 0.5::healthyman::, 0.3::nyantcha::, 0.4::ie (raarami)::, 0.5::artist:hiro (dismaless)::, 0.4::nonco::, 0.3::freng::, 0.4::ohisashiburi::, 0.4::ixy::, year 2025, year 2026, very aesthetic, amazing quality, oekaki, crisp fine ink linework, hand-drawn manga illustration, flat color shapes with soft cel shading, delicate warm skin tones, lively character expression, full color';

    const DOUJIN_NEG =
        'lowres, worst quality, bad quality, blurry, jpeg artifacts, scan artifacts, film grain, chromatic aberration, dithering, halftone, screentone, logo, watermark, signature, artist name, duplicate, chibi, bad anatomy, bad proportions, malformed hands, extra fingers, missing fingers, extra limbs, missing limbs, distorted face, asymmetrical eyes, cross-eyed, messy details, unfinished, greyscale, 2.0::shiny skin::, 2.0::oiled::, 2.0::official style::, official art, photorealistic, 3d render, oil painting, nudity, sexual activity';

    const STYLE_PRESETS = {
        'pokemon-doujin': {
            label: '宝可梦适配画风',
            positive: `${DOUJIN_POS}, pokemon (series), pokemon (creature), doujinshi, fanart`,
            negative: DOUJIN_NEG,
        },
        'general-doujin': {
            label: '通用同人画风',
            positive: DOUJIN_POS,
            negative: DOUJIN_NEG,
        },
        none: {
            label: '不额外注入（仅用提示词原文）',
            positive: '',
            negative: '',
        },
    };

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
        const store = (ctx && (ctx.extensionSettings || ctx.extension_settings)) || globalThis.extension_settings || {};
        if (!store[MODULE]) {
            store[MODULE] = {
                enabled: true,
                pureComicMode: false,
                foldRawTags: true,
                styleId: 'pokemon-doujin',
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

    function parseXmlImageSegments(rawBlock) {
        const lines = rawBlock.split(/\r?\n/);
        let positionManual = false;
        let mode = 'none';
        const baseLines = [];
        const chars = [];

        for (const line of lines) {
            const trimmed = line.trim();
            if (/^@position\s+manual\b/i.test(trimmed)) { positionManual = true; continue; }
            if (/^@(page|panel|non_character)\b/i.test(trimmed)) { mode = 'base'; continue; }
            if (/^@character\b/i.test(trimmed)) {
                chars.push({ pos: [], neg: [], center: undefined });
                mode = 'char_pos';
                continue;
            }
            if (/^@negative\b/i.test(trimmed)) {
                if (chars.length > 0) mode = 'char_neg';
                continue;
            }
            const cm = trimmed.match(/^@center\s*([\d.]+)\s*,\s*([\d.]+)/i);
            if (cm && chars.length > 0) {
                chars[chars.length - 1].center = { x: Number(cm[1]), y: Number(cm[2]) };
                continue;
            }
            if (mode === 'base') baseLines.push(line);
            else if (mode === 'char_pos' && chars.length > 0) chars[chars.length - 1].pos.push(line);
            else if (mode === 'char_neg' && chars.length > 0) chars[chars.length - 1].neg.push(line);
        }

        return {
            positionManual,
            baseText: baseLines.join('\n').trim(),
            characters: chars.map((c) => ({
                caption: c.pos.join('\n').trim(),
                negative: c.neg.join('\n').trim(),
                center: c.center,
            })),
        };
    }

    function buildPayloadForBlock(block, stylePreset) {
        const parsed = block.isXml
            ? parseXmlImageSegments(block.inner)
            : { positionManual: false, baseText: block.inner, characters: [] };

        const baseCaption = [stylePreset.positive, parsed.baseText].filter(Boolean).join(', ');
        const negCaption = stylePreset.negative || 'lowres, bad anatomy';
        const useCoords = parsed.positionManual || parsed.characters.some((c) => c.center !== undefined);

        return {
            input: baseCaption,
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
                negative_prompt: negCaption,
                v4_prompt: {
                    caption: {
                        base_caption: baseCaption,
                        char_captions: parsed.characters.map((c) => ({
                            char_caption: c.caption,
                            centers: [c.center || { x: 0.5, y: 0.5 }],
                        })),
                    },
                    use_coords: useCoords,
                    use_order: true,
                },
                v4_negative_prompt: {
                    caption: {
                        base_caption: negCaption,
                        char_captions: parsed.characters.map((c) => ({
                            char_caption: c.negative,
                            centers: [c.center || { x: 0.5, y: 0.5 }],
                        })),
                    },
                    legacy_uc: false,
                },
            },
        };
    }

    function foldRawTagsInElement(msgEl, blocks) {
        let html = msgEl.innerHTML;
        blocks.forEach((b, idx) => {
            const escaped = b.fullMatch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const summary = `<details class="nai-comic-prompt-fold"><summary>展开第 ${idx + 1} 页生图提示词</summary><pre>${b.inner.replace(/</g, '&lt;')}</pre></details>`;
            html = html.replace(new RegExp(escaped, 'i'), summary);
        });
        msgEl.innerHTML = html;
    }

    async function renderMessageComic(messageId, force = false) {
        const ctx = getStContext();
        const cfg = ensureSettings(ctx);
        if (!force && !cfg.enabled) return;

        const msgEl = document.querySelector(`.mes[mesid="${messageId}"] .mes_text`);
        if (!msgEl) return;
        if (!force && msgEl.dataset.naiComicDone === '1') return;

        const rawText = (ctx && ctx.chat && ctx.chat[messageId] && ctx.chat[messageId].mes) || msgEl.textContent || '';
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

        const stylePreset = STYLE_PRESETS[cfg.styleId] || STYLE_PRESETS['pokemon-doujin'];

        for (let i = 0; i < blocks.length; i++) {
            const card = document.createElement('div');
            card.className = 'nai-comic-card';
            card.textContent = `正在调用本地后端生成第 ${i + 1} / ${blocks.length} 页漫画...`;
            container.appendChild(card);

            try {
                const payload = buildPayloadForBlock(blocks[i], stylePreset);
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

    function attachFloorButton(messageId) {
        const mes = document.querySelector(`.mes[mesid="${messageId}"]`);
        if (!mes) return;
        const buttons = mes.querySelector('.mes_buttons');
        if (!buttons || buttons.querySelector('.nai-comic-floor-btn')) return;

        const btn = document.createElement('div');
        btn.className = 'mes_button fa-solid fa-book-open nai-comic-floor-btn interactable';
        btn.title = '用 NAI 漫画台生成 / 重画本楼漫画';
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            void renderMessageComic(messageId, true);
        });
        buttons.prepend(btn);
    }

    function renderSettingsDrawer() {
        const host = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
        if (!host || document.getElementById('nai-comic-studio-drawer')) return;

        const ctx = getStContext();
        const cfg = ensureSettings(ctx);

        const styleOptions = Object.entries(STYLE_PRESETS)
            .map(([id, item]) => `<option value="${id}" ${cfg.styleId === id ? 'selected' : ''}>${item.label}</option>`)
            .join('');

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
                    <span>回复完成自动出漫画（关闭后仍可点楼层 📖 按钮手动画）</span>
                </label>
                <label class="checkbox_label">
                    <input type="checkbox" id="nai_comic_pure_mode" ${cfg.pureComicMode ? 'checked' : ''} />
                    <span>纯漫画模式（隐藏正文，仅保留漫画页）</span>
                </label>
                <label class="checkbox_label">
                    <input type="checkbox" id="nai_comic_fold_tags" ${cfg.foldRawTags ? 'checked' : ''} />
                    <span>自动折叠聊天框里的 &lt;image&gt; / [img:] 提示词原文</span>
                </label>
                <label>
                    <span>当前出图画风预设</span>
                    <select class="text_pole" id="nai_comic_style_select">${styleOptions}</select>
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
        const foldEl = drawer.querySelector('#nai_comic_fold_tags');
        const styleEl = drawer.querySelector('#nai_comic_style_select');
        const urlEl = drawer.querySelector('#nai_comic_backend_url');
        const checkBtn = drawer.querySelector('#nai_comic_check_btn');
        const openBtn = drawer.querySelector('#nai_comic_open_studio_btn');
        const statusEl = drawer.querySelector('#nai_comic_status_text');

        enabledEl?.addEventListener('change', () => { cfg.enabled = Boolean(enabledEl.checked); saveSettings(ctx); });
        pureEl?.addEventListener('change', () => { cfg.pureComicMode = Boolean(pureEl.checked); saveSettings(ctx); });
        foldEl?.addEventListener('change', () => { cfg.foldRawTags = Boolean(foldEl.checked); saveSettings(ctx); });
        styleEl?.addEventListener('change', () => { cfg.styleId = styleEl.value; saveSettings(ctx); });
        urlEl?.addEventListener('input', () => { cfg.backendUrl = urlEl.value.trim() || BACKEND_URL; saveSettings(ctx); });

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
                if (statusEl) statusEl.textContent = `连接失败，请先运行 npm.cmd run dev (${e.message || e})`;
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

        // Attach floor buttons to existing messages
        document.querySelectorAll('.mes[mesid]').forEach((el) => {
            const id = el.getAttribute('mesid');
            if (id !== null) attachFloorButton(id);
        });

        if (ctx && ctx.eventSource && ctx.event_types) {
            const evt = ctx.event_types.CHARACTER_MESSAGE_RENDERED || 'character_message_rendered';
            ctx.eventSource.on(evt, (messageId) => {
                attachFloorButton(messageId);
                void renderMessageComic(messageId, false);
            });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => setTimeout(init, 500));
    } else {
        setTimeout(init, 500);
    }
})();

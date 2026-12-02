/* ============================================================
 * NAI Comic Studio - SillyTavern 扩展入口 v0.3.0
 * 保持零静态 import，兼容普通脚本与 ES Module 两种加载方式。
 * ============================================================ */
const LOAD_FLAG = '__naiComicStudioBooted';
const VERSION = '0.3.0';

let panelModule = null;
let enabled = true;
let renderListener = null;

function resolvePanelUrl() {
    try {
        const cs = document.currentScript;
        if (cs && cs.src) {
            return new URL('panel.js?v=' + VERSION, cs.src).toString();
        }
    } catch (_e) {
        /* ignore */
    }
    for (const l of document.querySelectorAll('link[rel="stylesheet"][href]')) {
        if (/st-extension\/style\.css/i.test(l.href)) {
            return new URL('panel.js?v=' + VERSION, l.href).toString();
        }
    }
    for (const s of document.querySelectorAll('script[src]')) {
        if (/st-extension\/index\.js/i.test(s.src)) {
            return new URL('panel.js?v=' + VERSION, s.src).toString();
        }
    }
    return './st-extension/panel.js?v=' + VERSION;
}

function getStContext() {
    try {
        return globalThis.SillyTavern?.getContext?.() || null;
    } catch (_e) {
        return null;
    }
}

async function boot() {
    if (!enabled || globalThis[LOAD_FLAG]) return;
    globalThis[LOAD_FLAG] = true;

    try {
        const url = resolvePanelUrl();
        panelModule = await import(url);
        const ctx = getStContext();
        const cfg = panelModule.ensureSettings(ctx);

        panelModule.renderSettingsDrawer();
        panelModule.syncExtensionPrompts(ctx, cfg);

        document.querySelectorAll('.mes[mesid]').forEach((el) => {
            const id = el.getAttribute('mesid');
            if (id !== null) panelModule.attachFloorButton(id);
        });

        if (ctx?.eventSource && ctx?.eventTypes) {
            const evt = ctx.eventTypes.CHARACTER_MESSAGE_RENDERED || 'character_message_rendered';
            renderListener = (messageId) => {
                panelModule.attachFloorButton(messageId);
                void panelModule.renderMessageComic(messageId, false);
            };
            ctx.eventSource.on(evt, renderListener);

            const chatEvt = ctx.eventTypes.CHAT_CHANGED || 'chat_id_changed';
            ctx.eventSource.on(chatEvt, () => {
                setTimeout(() => {
                    document.querySelectorAll('.mes[mesid]').forEach((el) => {
                        const id = el.getAttribute('mesid');
                        if (id !== null) panelModule.attachFloorButton(id);
                    });
                }, 300);
            });
        }
    } catch (err) {
        globalThis[LOAD_FLAG] = false;
        console.error('[qwqlang] 启动失败:', err);
        globalThis.toastr?.error(err.message || String(err), 'qwqlang 启动失败');
    }
}

function shutdown() {
    enabled = false;
    globalThis[LOAD_FLAG] = false;
    const ctx = getStContext();
    if (renderListener && ctx?.eventSource && ctx?.eventTypes) {
        const evt = ctx.eventTypes.CHARACTER_MESSAGE_RENDERED || 'character_message_rendered';
        ctx.eventSource.removeListener?.(evt, renderListener);
        renderListener = null;
    }
    if (panelModule && ctx) {
        const cfg = panelModule.ensureSettings(ctx);
        panelModule.clearExtensionPrompts(ctx, cfg);
    }
    document.getElementById('nai-comic-studio-drawer')?.remove();
}

globalThis.__naiComicOnEnable = () => {
    enabled = true;
    void boot();
};
globalThis.__naiComicOnDisable = shutdown;
globalThis.__naiComicOnDelete = shutdown;

const stCtx = getStContext();
if (document.getElementById('extensions_settings2') || document.getElementById('extensions_settings')) {
    void boot();
} else if (stCtx?.eventSource && stCtx?.eventTypes?.APP_READY) {
    stCtx.eventSource.on(stCtx.eventTypes.APP_READY, () => void boot());
} else if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(() => void boot(), 500));
} else {
    setTimeout(() => void boot(), 500);
}

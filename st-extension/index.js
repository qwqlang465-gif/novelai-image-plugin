/* qwqlang SillyTavern extension, loaded as an ES module. */
const LOAD_FLAG = '__naiComicStudioBooted';
const VERSION = '0.5.0';
const panelUrl = new URL(`./panel.js?v=${VERSION}`, import.meta.url).href;
let panelModule;
let enabled = true;
let bootPromise;
let bootTimer;
let bootAttempts = 0;
const subscriptions = [];
const receivedMessages = new Set();

function context() {
    try { return globalThis.SillyTavern?.getContext?.(); } catch { return null; }
}

function subscribe(ctx, type, listener) {
    const event = ctx.eventTypes?.[type];
    if (!event || !ctx.eventSource) return;
    ctx.eventSource.on(event, listener);
    subscriptions.push(() => ctx.eventSource.removeListener?.(event, listener));
}

function render(id, allowGenerate = false) {
    document.dispatchEvent(new Event('qwqlang:comic-status'));
    void panelModule.renderMessageComic(id, false, { allowGenerate }).catch((error) => {
        console.error('[qwqlang] 消息渲染失败:', error);
    });
}

async function boot() {
    if (!enabled || globalThis[LOAD_FLAG]) return;
    if (bootPromise) return bootPromise;
    const ctx = context();
    if (!ctx || !document.querySelector('#extensions_settings2, #extensions_settings')) return;
    bootPromise = (async () => {
        try {
            panelModule = await import(panelUrl);
            if (!enabled) return;
            const cfg = panelModule.ensureSettings(ctx);
            panelModule.renderSettingsDrawer();
            panelModule.syncExtensionPrompts(ctx, cfg);
            subscribe(ctx, 'GENERATION_AFTER_COMMANDS', (type) => panelModule.setPromptGenerationType(context(), type));
            subscribe(ctx, 'MESSAGE_RECEIVED', (id, type) => {
                if (type !== 'first_message') receivedMessages.add(Number(id));
            });
            subscribe(ctx, 'CHARACTER_MESSAGE_RENDERED', (id) => {
                const generate = receivedMessages.delete(Number(id));
                render(id, generate);
            });
            subscribe(ctx, 'GENERATION_ENDED', () => {
                panelModule.setPromptGenerationType(context());
                for (const id of receivedMessages) render(id, true);
                receivedMessages.clear();
            });
            subscribe(ctx, 'GENERATION_STOPPED', () => panelModule.setPromptGenerationType(context()));
            for (const type of ['MESSAGE_UPDATED', 'MESSAGE_SWIPED']) {
                subscribe(ctx, type, (id) => render(id));
            }
            subscribe(ctx, 'CHAT_CHANGED', () => {
                receivedMessages.clear();
                panelModule.cancelPendingGenerations();
                panelModule.setPromptGenerationType(context());
                panelModule.restoreCachedComics();
            });
            subscribe(ctx, 'MORE_MESSAGES_LOADED', () => panelModule.restoreCachedComics());
            panelModule.restoreCachedComics();
            globalThis[LOAD_FLAG] = true;
            clearInterval(bootTimer);
        } catch (error) {
            console.error('[qwqlang] 启动失败:', error);
            globalThis.toastr?.error(error.message || String(error), 'qwqlang 启动失败');
            clearInterval(bootTimer);
        }
    })().finally(() => { bootPromise = null; });
    return bootPromise;
}

function scheduleBoot() {
    clearInterval(bootTimer);
    bootAttempts = 0;
    void boot();
    bootTimer = setInterval(() => {
        if (!enabled || globalThis[LOAD_FLAG] || ++bootAttempts >= 120) {
            clearInterval(bootTimer);
            return;
        }
        void boot();
    }, 250);
}

export function onEnable() {
    enabled = true;
    scheduleBoot();
}

export function onDisable() {
    enabled = false;
    clearInterval(bootTimer);
    receivedMessages.clear();
    for (const unsubscribe of subscriptions.splice(0)) unsubscribe();
    globalThis[LOAD_FLAG] = false;
    panelModule?.disposeMessageComics();
    panelModule?.closeFloatingModal();
    panelModule?.unmountFloatingLauncher();
    const ctx = context();
    if (panelModule && ctx) panelModule.clearExtensionPrompts(ctx);
    for (const id of ['nai-comic-studio-drawer', 'qwqlang-fab', 'qwqlang-wand-item', 'qwqlang-modal-overlay']) {
        document.getElementById(id)?.remove();
    }
}

export const onDelete = onDisable;
// Preserve compatibility with hosts that used the original global callbacks.
globalThis.__naiComicOnEnable = onEnable;
globalThis.__naiComicOnDisable = onDisable;
globalThis.__naiComicOnDelete = onDelete;
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scheduleBoot, { once: true });
else scheduleBoot();

import { DEFAULT_NAI_PARAMS, DEFAULT_PROMPT_ENTRIES, DEFAULT_STYLE_PRESETS, MODULE_ID } from './defaults.js';

const usedPromptKeys = new Set();
export const PROMPT_TRIGGERS = {
    '': '所有对话生成', normal: '正常回复', continue: '续写',
    regenerate: '重新生成', swipe: '切换回复', impersonate: '代写用户',
};
let generationType;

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
    if (!store[MODULE_ID] || typeof store[MODULE_ID] !== 'object' || Array.isArray(store[MODULE_ID])) {
        store[MODULE_ID] = {};
    }
    const cfg = store[MODULE_ID];
    if (!cfg.cacheNamespace) {
        // Stored in per-account extension settings, so different users do not share backups.
        cfg.cacheNamespace = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
        saveSettings(ctx);
    }
    if (typeof cfg.enabled !== 'boolean') cfg.enabled = true;
    if (typeof cfg.autoGenerate !== 'boolean') cfg.autoGenerate = true;
    if (typeof cfg.pureComicMode !== 'boolean') cfg.pureComicMode = false;
    if (typeof cfg.foldRawTags !== 'boolean') cfg.foldRawTags = true;
    if (typeof cfg.monochromeMode !== 'boolean') cfg.monochromeMode = false;
    if (typeof cfg.stripAntiComicNegative !== 'boolean') cfg.stripAntiComicNegative = true;
    if (typeof cfg.sendComicPromptEntries !== 'boolean') cfg.sendComicPromptEntries = false;
    const launcher = cfg.launcher;
    if (!launcher || typeof launcher !== 'object' || Array.isArray(launcher)) cfg.launcher = {};
    cfg.launcher.visible = cfg.launcher.visible !== false;
    if (!['small', 'normal', 'large'].includes(cfg.launcher.size)) cfg.launcher.size = 'normal';
    if (!Number.isFinite(cfg.launcher.x)) cfg.launcher.x = 1;
    if (!Number.isFinite(cfg.launcher.y)) cfg.launcher.y = 0.82;
    if (!['generation', 'style', 'prompts'].includes(cfg.launcher.tab)) cfg.launcher.tab = 'generation';
    if (!cfg.activeStyleId) cfg.activeStyleId = 'pokemon-doujin';
    if (!cfg.styles || typeof cfg.styles !== 'object' || Array.isArray(cfg.styles)) {
        cfg.styles = clone(DEFAULT_STYLE_PRESETS);
    }
    for (const [id, style] of Object.entries(cfg.styles)) {
        if (!style || typeof style !== 'object' || Array.isArray(style)) delete cfg.styles[id];
    }
    if (Object.keys(cfg.styles).length === 0) cfg.styles = clone(DEFAULT_STYLE_PRESETS);
    cfg.naiParams = { ...DEFAULT_NAI_PARAMS, ...cfg.naiParams };
    for (const [id, style] of Object.entries(cfg.styles)) {
        style.id = id;
        style.name ??= id;
        style.naiParams = { ...cfg.naiParams, ...style.naiParams };
        if (typeof style.monochromeMode !== 'boolean') style.monochromeMode = cfg.monochromeMode;
        if (typeof style.stripAntiComicNegative !== 'boolean') style.stripAntiComicNegative = cfg.stripAntiComicNegative;
    }
    if (!Object.hasOwn(cfg.styles, cfg.activeStyleId)) cfg.activeStyleId = Object.keys(cfg.styles)[0];
    if (!Array.isArray(cfg.promptEntries)) {
        cfg.promptEntries = clone(DEFAULT_PROMPT_ENTRIES);
    }
    return cfg;
}

export function saveSettings(ctx) {
    try {
        ctx?.saveSettingsDebounced?.();
    } catch (_e) {
        /* ignore */
    }
}

export function syncExtensionPrompts(ctx, cfg) {
    if (!ctx || typeof ctx.setExtensionPrompt !== 'function') return;
    const groups = new Map();
    if (cfg.enabled && cfg.sendComicPromptEntries) {
        for (const entry of cfg.promptEntries) {
            if (!entry?.enabled || typeof entry.content !== 'string' || !entry.content.trim()) continue;
            if (entry.trigger && entry.trigger !== generationType) continue;
            const position = Number(entry.position ?? 1);
            const depth = Number(entry.depth ?? 0);
            const role = Number(entry.role ?? 0);
            const key = `qwqlang_comic_${position}_${depth}_${role}`;
            if (!groups.has(key)) groups.set(key, { position, depth, role, contents: [] });
            groups.get(key).contents.push(entry.content.trim());
        }
    }
    for (const key of usedPromptKeys) {
        if (!groups.has(key)) {
            ctx.setExtensionPrompt(key, '', 1, 0, false, 0);
            usedPromptKeys.delete(key);
        }
    }
    for (const [key, { position, depth, role, contents }] of groups) {
        ctx.setExtensionPrompt(key, contents.join('\n\n'), position, depth, false, role);
        usedPromptKeys.add(key);
    }
}

export function setPromptGenerationType(ctx, type) {
    generationType = type;
    if (ctx) syncExtensionPrompts(ctx, ensureSettings(ctx));
}

export function clearExtensionPrompts(ctx) {
    if (!ctx || typeof ctx.setExtensionPrompt !== 'function') return;
    for (const key of usedPromptKeys) ctx.setExtensionPrompt(key, '', 1, 0, false, 0);
    usedPromptKeys.clear();
    generationType = undefined;
}

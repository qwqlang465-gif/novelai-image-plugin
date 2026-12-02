import { MODULE_ID } from './defaults.js';
import { ensureSettings, getStContext } from './settings.js';
import { buildNaiPayloadFromBlock, parseImageBlocksFromText } from './parser.js';
import { fetchJson } from './requests.js';
import { generateNovelAiImage, getNaiToken, imageDataUrl } from './novelai.js';
import { messageCacheKey, readImageCache, writeImageCache } from './cache.js';
import { appendRequestPreview, closeComicViewer, openComicViewer } from './reading-ui.js';

const jobs = new Map();
const pendingImages = new WeakMap();
let generationQueue = Promise.resolve();

function promptFold(text, index) {
    const details = document.createElement('details');
    details.className = 'nai-comic-prompt-fold';
    const summary = document.createElement('summary');
    summary.textContent = `展开第 ${index} 页生图提示词`;
    const pre = document.createElement('pre');
    pre.textContent = text;
    details.append(summary, pre);
    return details;
}

function foldRawTags(root) {
    let index = 0;
    for (const node of root.querySelectorAll('image')) {
        node.replaceWith(promptFold(node.textContent || '', ++index));
    }
    // Match visible text across Markdown spans without rewriting neighbouring DOM.
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
            return node.parentElement?.closest('.nai-comic-prompt-fold, pre, code')
                ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
        },
    });
    const nodes = [];
    let text = '';
    while (walker.nextNode()) {
        const node = walker.currentNode;
        nodes.push({ node, start: text.length, end: text.length + node.length });
        text += node.textContent;
    }
    const matches = [...text.matchAll(/<image>([\s\S]*?)<\/image>|\[img:\s*([\s\S]*?)\]/gi)];
    const numbered = matches.map((match) => ({ match, index: ++index }));
    for (const { match, index: page } of numbered.reverse()) {
        const start = nodes.find((item) => item.end > match.index);
        const endOffset = match.index + match[0].length;
        const end = nodes.find((item) => item.end >= endOffset);
        if (!start || !end) continue;
        const range = document.createRange();
        range.setStart(start.node, match.index - start.start);
        range.setEnd(end.node, endOffset - end.start);
        range.deleteContents();
        range.insertNode(promptFold((match[1] ?? match[2]).trim(), page));
    }
}

function showImage(card, url, index) {
    card.replaceChildren();
    const img = document.createElement('img');
    img.src = url;
    img.alt = `漫画第 ${index + 1} 页`;
    img.loading = 'lazy';
    img.addEventListener('error', () => {
        const notice = document.createElement('span');
        notice.textContent = '图片文件无法读取，请检查酒馆图片目录或后端是否可用。';
        card.appendChild(notice);
    }, { once: true });
    const zoom = document.createElement('button');
    zoom.type = 'button';
    zoom.className = 'qwqlang-image-zoom';
    zoom.setAttribute('aria-label', `放大漫画第 ${index + 1} 页`);
    img.dataset.comicPage = String(index + 1);
    zoom.appendChild(img);
    zoom.addEventListener('click', () => openComicViewer(zoom));
    card.appendChild(zoom);
}

function actionButton(card, text, action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'menu_button';
    button.textContent = text;
    button.disabled = true;
    button.dataset.naiRetry = '1';
    button.addEventListener('click', () => { button.disabled = true; void action(); });
    card.appendChild(button);
}

function imageId() {
    if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
    // HTTP LAN hosts may lack randomUUID. This value is only a local filename.
    return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
}

async function storeInTavern(ctx, page, imageData, signal) {
    let dataUrl = imageData || (page.url.startsWith('data:') ? page.url : '');
    if (!dataUrl) {
        const response = await fetch(page.url, { signal });
        if (!response.ok) throw new Error(`读取已生成图片失败 (${response.status})`);
        dataUrl = await imageDataUrl(await response.blob());
    }
    const match = String(dataUrl).match(/^data:image\/(png|webp|jpe?g);base64,([\s\S]+)$/i);
    if (!match) throw new Error('后端图片格式不支持保存');
    const result = await fetchJson('/api/images/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...ctx.getRequestHeaders?.() },
        body: JSON.stringify({
            image: match[2], format: match[1].toLowerCase().replace('jpeg', 'jpg'),
            ch_name: 'qwqlang', filename: `qwqlang_${imageId()}`,
        }),
        signal,
    }, 30000);
    if (typeof result.path !== 'string' || !result.path) throw new Error('酒馆未返回图片保存路径');
    page.url = result.path;
    page.stored = true;
}

export function cancelPendingGenerations() {
    closeComicViewer();
    for (const job of jobs.values()) job.controller.abort();
    jobs.clear();
}

export function disposeMessageComics() {
    cancelPendingGenerations();
    for (const source of document.querySelectorAll('.nai-comic-original')) {
        source.hidden = false;
        source.parentElement?.querySelector('.nai-comic-strip')?.remove();
        source.replaceWith(...source.childNodes);
    }
}

// Chat loading restores cached pages only. It must never silently spend credits.
export function restoreCachedComics() {
    for (const element of document.querySelectorAll('.mes[mesid]')) {
        const id = Number(element.getAttribute('mesid'));
        if (Number.isInteger(id)) void renderMessageComic(id, false, { allowGenerate: false });
    }
}

export function latestComicStatus(ctx) {
    const chat = ctx?.chat ?? [];
    const id = chat.findLastIndex((message) => message && !message.is_user && !message.is_system);
    if (id < 0) return { id, total: 0, ready: 0 };
    const blocks = parseImageBlocksFromText(chat[id].mes ?? '');
    const remaining = new Set((chat[id].extra?.[MODULE_ID]?.pages ?? []).filter((page) => page?.url));
    let ready = 0;
    for (const block of blocks) {
        const found = [...remaining].find((page) => page.block === block.fullMatch);
        if (found) { remaining.delete(found); ready++; }
    }
    return { id, total: blocks.length, ready };
}

export async function generateLatestComic() {
    const ctx = getStContext();
    const cfg = ensureSettings(ctx);
    if (!cfg.enabled) throw new Error('请先启用漫画插件');
    const { id, total } = latestComicStatus(ctx);
    if (!total) {
        throw new Error('最新一条角色回复里没有漫画页');
    }
    if (!document.querySelector(`.mes[mesid="${id}"] .mes_text`)) throw new Error('请先打开最新一条角色回复');
    await renderMessageComic(id, true);
}

export async function renderMessageComic(messageId, force = false, { allowGenerate = true, pageIndex = null } = {}) {
    const id = Number(messageId);
    if (!Number.isInteger(id) || id < 0) return;
    const ctx = getStContext();
    const cfg = ensureSettings(ctx);
    if (!cfg.enabled) return;
    const message = ctx?.chat?.[id];
    if (!message || message.is_user || message.is_system) return;
    const msgEl = document.querySelector(`.mes[mesid="${id}"] .mes_text`);
    if (!msgEl) return;
    const rawText = message.mes || '';
    const prior = jobs.get(msgEl);
    const token = getNaiToken(cfg);
    const canGenerate = allowGenerate && (force || (cfg.autoGenerate && Boolean(token)));
    if (prior?.source === rawText && prior.message === message && !prior.controller.signal.aborted) {
        if (!canGenerate || prior.canGenerate) return prior.promise;
    }
    prior?.controller.abort();

    const blocks = parseImageBlocksFromText(rawText);
    if (!blocks.length) return;
    const cacheKey = messageCacheKey(ctx, cfg, message, id);
    const cache = { source: rawText, pages: [] };

    const controller = new AbortController();
    const { signal } = controller;
    const isCurrent = () => !signal.aborted && cfg.enabled && getStContext()?.chat === ctx.chat
        && ctx.chat[id] === message && message.mes === rawText && msgEl.isConnected
        && document.querySelector(`.mes[mesid="${id}"] .mes_text`) === msgEl;
    const save = async () => {
        if (!isCurrent()) return;
        message.extra ??= {};
        const chatCache = { ...cache, pages: cache.pages.map((page) => page?.url?.startsWith('data:') ? null : page) };
        message.extra[MODULE_ID] = chatCache;
        const swipe = message.swipe_info?.[message.swipe_id ?? 0];
        if (swipe) swipe.extra = { ...message.extra, [MODULE_ID]: JSON.parse(JSON.stringify(chatCache)) };
        // Tavern saveChatConditional can swallow disk errors. Keep an acknowledged
        // browser backup so a successful await can never be our only association.
        let backupError;
        try { await writeImageCache(cacheKey, cache); }
        catch (error) { backupError = error; }
        if (!isCurrent()) return;
        if (typeof ctx.saveChat !== 'function') throw new Error('酒馆未提供聊天保存接口');
        await ctx.saveChat();
        if (backupError) console.warn('[qwqlang] 浏览器图片备份未写入', backupError);
    };

    msgEl.querySelector('.nai-comic-strip')?.remove();
    let original = msgEl.querySelector(':scope > .nai-comic-original');
    if (!original) {
        original = document.createElement('div');
        original.className = 'nai-comic-original';
        original.append(...msgEl.childNodes);
        msgEl.appendChild(original);
    }
    original.hidden = cfg.pureComicMode;
    if (cfg.foldRawTags) foldRawTags(original);
    const container = document.createElement('div');
    container.className = 'nai-comic-strip';
    msgEl.appendChild(container);
    // Capture one consistent style for all pages in this message.
    const style = JSON.parse(JSON.stringify(cfg.styles[cfg.activeStyleId]));
    const options = { monochromeMode: style.monochromeMode, stripAntiComicNegative: style.stripAntiComicNegative };
    const buildPayload = (index) => buildNaiPayloadFromBlock(blocks[index], style, style.naiParams, options);
    const job = { source: rawText, message, controller, canGenerate, promise: null };
    jobs.set(msgEl, job);
    job.promise = (async () => {
        let backup;
        try { backup = await readImageCache(cacheKey); }
        catch (error) { console.warn('[qwqlang] 图片关联备份不可读:', error); }
        if (!isCurrent()) return;
        const saved = message.extra?.[MODULE_ID];
        const candidates = [saved, backup, pendingImages.get(message)].flatMap((record) => Array.isArray(record?.pages)
            ? record.pages.map((page, index) => ({ page, index, source: record.source })) : []);
        candidates.sort((a, b) => Number(Boolean(b.page?.stored)) - Number(Boolean(a.page?.stored)));
        const used = new Set();
        cache.pages = blocks.map((block, index) => {
            const match = candidates.findIndex((candidate, i) => !used.has(i)
                && candidate.page?.url && (candidate.page.block === block.fullMatch
                    || (!candidate.page.block && candidate.source === rawText && candidate.index === index)));
            if (match < 0) return null;
            used.add(match);
            return { ...candidates[match].page, block: block.fullMatch };
        });
        for (let i = 0; i < blocks.length; i++) {
            if (!isCurrent()) break;
            const card = document.createElement('div');
            card.className = 'nai-comic-card';
            container.appendChild(card);
            let page = cache.pages[i];
            const selected = pageIndex === null || pageIndex === i;
            const shouldGenerate = canGenerate && selected;
            if (page?.url) {
                showImage(card, page.url, i);
                if (page.stored) continue;
                if (pageIndex !== null && !selected) {
                    actionButton(card, '重试保存（不重新生图）', () => renderMessageComic(id, true, { pageIndex: i }));
                    continue;
                }
            } else if (!shouldGenerate) {
                card.textContent = `第 ${i + 1} 页 · ${!token ? '请在漫画台保存密钥' : cfg.autoGenerate ? '尚未生成' : '待手动生成'}`;
                if (cfg.autoGenerate) actionButton(card, '生成未完成页', () => renderMessageComic(id, true));
                else actionButton(card, '生成此页', () => renderMessageComic(id, true, { pageIndex: i }));
                appendRequestPreview(card, () => buildPayload(i), Number(style.naiParams.seed) < 0);
                continue;
            }
            try {
                if (!page?.url) {
                    card.textContent = `正在排队生成第 ${i + 1} / ${blocks.length} 页漫画…`;
                    const payload = buildPayload(i);
                    const run = generationQueue.catch(() => {}).then(async () => {
                        if (!isCurrent()) throw new DOMException('已取消', 'AbortError');
                        return generateNovelAiImage(payload, token, signal);
                    });
                    generationQueue = run.then(() => {}, () => {});
                    const dataUrl = await run;
                    if (!isCurrent()) break;
                    page = { url: dataUrl, stored: false, block: blocks[i].fullMatch };
                    cache.pages[i] = page;
                    pendingImages.set(message, cache);
                    // Keep the paid result recoverable if the Tavern upload fails.
                    await writeImageCache(cacheKey, cache).catch(() => {});
                    if (!isCurrent()) break;
                    showImage(card, page.url, i);
                    await storeInTavern(ctx, page, dataUrl, signal);
                } else if (!page.stored) {
                    await storeInTavern(ctx, page, undefined, signal);
                }
                if (!isCurrent()) break;
                await save();
                document.dispatchEvent(new Event('qwqlang:comic-status'));
                showImage(card, page.url, i);
            } catch (error) {
                if (!isCurrent()) break;
                if (page?.url) showImage(card, page.url, i);
                else card.replaceChildren();
                const notice = document.createElement('div');
                notice.textContent = page?.url
                    ? `图片已生成，保存未完成：${error.message || error}`
                    : `第 ${i + 1} 页出图失败：${error.message || error}`;
                card.appendChild(notice);
                const retryLabel = page?.url ? '重试保存（不重新生图）'
                    : cfg.autoGenerate ? '重试未完成页' : '重试此页';
                const retryPage = page?.url || !cfg.autoGenerate ? i : null;
                actionButton(card, retryLabel, () => renderMessageComic(id, true, { pageIndex: retryPage }));
                if (!page?.url) appendRequestPreview(card, () => buildPayload(i), Number(style.naiParams.seed) < 0);
            }
        }
    })().finally(() => {
        if (jobs.get(msgEl) === job) {
            jobs.delete(msgEl);
            for (const button of container.querySelectorAll('[data-nai-retry]')) button.disabled = false;
        }
    });
    return job.promise;
}

import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Reuse an existing Playwright install: PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs.
const playwright = process.env.PLAYWRIGHT_MODULE
    ? await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href) : await import('playwright');
const root = fileURLToPath(new URL('..', import.meta.url));
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'qwqlang-browser-'));
const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
const state = { generations: 0, uploads: 0, failGenerate: 0, failUpload: 0, delay: 0, offline: false, failWorkspace: false, prompts: [] };
const prefix = '/scripts/extensions/third-party/qwqlang/st-extension/';
const fixture = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="${prefix}style.css"><style>body{background:#242730;color:white}button,input,select,textarea{font:14px sans-serif}#extensions_settings2{width:360px}#chat{max-width:600px}</style>
<div id="extensions_settings2"></div><div id="extensionsMenu"></div><div id="chat"></div>
<script>
const handlers = new Map();
window.promptValues = new Map();
window.ctx = {
 extensionSettings: JSON.parse(sessionStorage.getItem('settings') || '{}'),
 chatCompletionSettings: {prompts:[{identifier:'original', content:'host preset'}], prompt_order:[{character_id:100001,order:[{identifier:'original',enabled:true}]}]},
 chat: JSON.parse(sessionStorage.getItem('chat') || '[]'),
 chatId: 'fixture-main', characterId: 'fixture-character',
 saveSettingsDebounced(){sessionStorage.setItem('settings',JSON.stringify(this.extensionSettings));},
 async saveChat(){if(window.silentSaveFailure) return; if(window.failSave) throw Error('模拟存档失败'); sessionStorage.setItem('chat',JSON.stringify(this.chat));},
 getRequestHeaders(){return {'Content-Type':'application/json','X-CSRF-Token':'synthetic-test'}},
 setExtensionPrompt(key,value){promptValues.set(key,value)},
 eventTypes:Object.fromEntries(['MESSAGE_RECEIVED','CHARACTER_MESSAGE_RENDERED','GENERATION_AFTER_COMMANDS','GENERATION_ENDED','GENERATION_STOPPED','MESSAGE_UPDATED','MESSAGE_SWIPED','CHAT_CHANGED','MORE_MESSAGES_LOADED'].map(x=>[x,x])),
 eventSource:{on(type,fn){if(!handlers.has(type)) handlers.set(type,new Set());handlers.get(type).add(fn)},removeListener(type,fn){handlers.get(type)?.delete(fn)},async emit(type,...args){for(const fn of handlers.get(type)||[]) await fn(...args)}}
};
window.listenerCount=()=>[...handlers.values()].reduce((n,s)=>n+s.size,0);
window.mount=()=>{document.getElementById('chat').replaceChildren();ctx.chat.forEach((m,i)=>{const row=document.createElement('div');row.className='mes';row.setAttribute('mesid',i);const text=document.createElement('div');text.className='mes_text';text.textContent=m.mes;row.append(text);document.getElementById('chat').append(row);});};
window.addMessage=async(text)=>{const id=ctx.chat.length;ctx.chat.push({mes:text,is_user:false,extra:{},swipe_id:0,swipe_info:[{extra:{}}]});mount();await ctx.eventSource.emit('MESSAGE_RECEIVED',id,'normal');await ctx.eventSource.emit('CHARACTER_MESSAGE_RENDERED',id);return id;};
window.contextReady=!location.search.includes('late');
window.SillyTavern={getContext:()=>window.contextReady?ctx:undefined};
mount();
</script><script type="module" src="${prefix}index.js"></script>`;

const server = http.createServer(async (req, res) => {
    try {
        const url = new URL(req.url, 'http://127.0.0.1');
        const json = (value, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value)); };
        if (url.pathname === '/') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(fixture); return; }
        if (url.pathname === '/studio') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(await fs.readFile(path.join(root, 'dist', 'index.html'))); return; }
        if (/^\/assets\/[a-zA-Z0-9_-]+\.(js|css)$/.test(url.pathname)) {
            res.setHeader('Content-Type', url.pathname.endsWith('.js') ? 'text/javascript' : 'text/css');
            res.end(await fs.readFile(path.join(root, 'dist', url.pathname.slice(1)))); return;
        }
        if (url.pathname === '/api/health') { json({ ok: true }); return; }
        if (url.pathname === '/api/storage') {
            if (req.method === 'GET') json({ exists: false });
            else if (state.failWorkspace) json({ error: '模拟磁盘存档失败' }, 500);
            else json({ ok: true });
            return;
        }
        if (url.pathname === '/api/images/upload') {
            assert.equal(req.headers['x-csrf-token'], 'synthetic-test');
            state.uploads++;
            if (state.failUpload-- > 0) { json({ error: '模拟图片保存失败' }, 500); return; }
            let body = ''; for await (const chunk of req) body += chunk;
            const data = JSON.parse(body);
            const name = `${state.uploads}.png`;
            await fs.writeFile(path.join(temp, name), Buffer.from(data.image, 'base64'));
            json({ path: `/user/images/qwqlang/${name}` }); return;
        }
        if (url.pathname.startsWith('/user/images/qwqlang/')) {
            res.setHeader('Content-Type', 'image/png'); res.end(await fs.readFile(path.join(temp, path.basename(url.pathname)))); return;
        }
        if (url.pathname.startsWith(prefix)) {
            const relative = url.pathname.slice(prefix.length);
            if (!/^[a-z-]+\.(js|css)$/.test(relative)) { res.writeHead(404); res.end(); return; }
            res.setHeader('Content-Type', relative.endsWith('.js') ? 'text/javascript' : 'text/css');
            res.end(await fs.readFile(path.join(root, 'st-extension', relative))); return;
        }
        res.writeHead(404); res.end();
    } catch (error) { res.writeHead(500); res.end(String(error)); }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await playwright.chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
const zip = new JSZip();
zip.file('responses/data.json', '{}');
zip.file('responses/image_0.png', Buffer.from(pixel, 'base64'));
const naiResponse = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
await page.route('https://image.novelai.net/ai/generate-image', async (route) => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type',
        'access-control-allow-methods': 'POST' };
    if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers }); return; }
    assert.equal(route.request().headers().authorization, 'Bearer pst-browser-fixture');
    state.generations++;
    state.prompts.push(route.request().postDataJSON().input);
    if (state.delay) await new Promise((resolve) => setTimeout(resolve, state.delay));
    if (state.failGenerate-- > 0 || state.offline) {
        await route.fulfill({ status: 503, headers, json: { error: '模拟 NAI 失败' } }).catch(() => {});
    } else {
        await route.fulfill({ status: 200, headers, contentType: 'application/zip', body: naiResponse }).catch(() => {});
    }
});
let checks = 0;
const pass = (label) => { checks++; console.log(`PASS ${label}`); };
const imagesReady = async (count) => page.waitForFunction((n) => [...document.querySelectorAll('.nai-comic-card img')].filter((img) => img.complete && img.naturalWidth > 0).length === n, count);
const idle = () => page.waitForFunction(() => ![...document.querySelectorAll('.nai-comic-card')].some((card) => /正在排队/.test(card.textContent)));
try {
    await page.goto(origin);
    await page.waitForFunction(() => window.__naiComicStudioBooted === true);
    const drawer = page.locator('#nai-comic-studio-drawer');
    await drawer.locator('.qwqlang-drawer-toggle').click();
    assert.equal(await drawer.locator('.inline-drawer-content').isVisible(), true);
    assert.equal(await drawer.locator('[data-qwqlang-settings]').count(), 0);
    await drawer.locator('#qwqlang_show_ball').uncheck();
    assert.equal(await page.locator('#qwqlang-fab').isVisible(), false);
    await drawer.locator('#qwqlang_show_ball').check();
    await drawer.locator('#qwqlang_ball_size').selectOption('large');
    assert.equal((await page.locator('#qwqlang-fab').boundingBox()).width, 66);
    const ball = await page.locator('#qwqlang-fab').boundingBox();
    await page.mouse.move(ball.x + 30, ball.y + 30);
    await page.mouse.down();
    await page.mouse.move(ball.x - 80, ball.y - 60, { steps: 5 });
    await page.mouse.up();
    assert.equal(await page.locator('#qwqlang-modal-overlay').count(), 0);
    const moved = await page.locator('#qwqlang-fab').boundingBox();
    assert.ok(moved.x < ball.x);
    await page.reload();
    await page.locator('#qwqlang-fab').waitFor();
    assert.equal((await page.locator('#qwqlang-fab').boundingBox()).x, moved.x);
    pass('extension drawer manages only the round launcher and persists drag position');

    await page.evaluate(() => addMessage('<image>@page\nno-key-yet</image>'));
    await page.locator('.nai-comic-card').getByText('请在漫画台保存密钥', { exact: false }).waitFor();
    assert.equal(state.generations, 0);
    await page.evaluate(() => { ctx.chat = []; mount(); });
    pass('automatic mode waits for a saved key without attempting a paid request');

    await page.locator('#qwqlang-fab').focus(); await page.keyboard.press('Enter');
    await page.locator('#qwqlang-modal-overlay').waitFor();
    pass('floating launcher keyboard access');
    const modal = page.locator('#qwqlang-modal-overlay');
    await modal.locator('#nc_nai_token').fill('pst-browser-fixture');
    await modal.locator('#nc_save_key').click();
    await modal.getByText('此浏览器已保存密钥', { exact: false }).waitFor();
    assert.equal(await page.evaluate(() => JSON.stringify(ctx.extensionSettings).includes('pst-browser-fixture')), false);
    assert.equal(await modal.locator('#nc_backend').count(), 0);
    await modal.locator('[data-tab="style"]').click();
    await modal.locator('#nc_style_select').selectOption('none');
    await modal.locator('#nc_width').fill('960'); await modal.locator('#nc_width').dispatchEvent('change');
    await modal.locator('#nc_model').selectOption('nai-diffusion-5-full-medium');
    assert.equal(await modal.locator('#nc_steps').inputValue(), '14');
    assert.equal(await modal.locator('#nc_steps').isDisabled(), true);
    assert.equal(await modal.locator('#nc_style_neg').isDisabled(), true);
    await modal.locator('#nc_model').selectOption('nai-diffusion-5-full');
    assert.equal(await modal.locator('#nc_steps').inputValue(), '28');
    assert.equal(await modal.locator('#nc_steps').isDisabled(), false);
    await modal.locator('.nai-tab-btn[data-tab="prompts"]').click();
    await modal.locator('#nc_reset_entries_btn').click();
    assert.equal(await modal.locator('[data-pane="prompts"]').isVisible(), true);
    await page.keyboard.press('Escape');
    pass('key stays in browser storage, and style settings retain the selected tab');

    await page.evaluate(async () => { await addMessage('正文 <image>\n@page\nfirst-page\n</image>\n<image>\n@page\nsecond-page\n</image>'); });
    await imagesReady(2); await idle();
    await page.waitForFunction(() => ctx.chat[0].extra?.['nai-comic-studio']?.pages.filter((p) => p?.stored).length === 2);
    assert.equal(state.generations, 2); assert.equal(state.uploads, 2);
    const snapshot = await page.evaluate(() => JSON.parse(sessionStorage.getItem('chat')));
    assert.match(snapshot[0].extra['nai-comic-studio'].pages[0].url, /^\/user\/images\/qwqlang\//);
    assert.equal(snapshot[0].swipe_info[0].extra['nai-comic-studio'].pages.length, 2);
    pass('direct NovelAI ZIP is unpacked and saved in Tavern chat and swipe metadata');

    state.offline = true;
    await page.reload(); await imagesReady(2);
    assert.equal(state.generations, 2);
    await page.evaluate(() => ctx.eventSource.emit('CHAT_CHANGED'));
    await imagesReady(2); assert.equal(state.generations, 2);
    pass('refresh and chat switching restore disk cache with NovelAI offline');
    state.offline = false;

    const beforeContinue = state.generations;
    await page.evaluate(async () => {
        ctx.chat[0].mes += '\n续写正文 <image>@page\ncontinued-page</image>';
        mount(); await ctx.eventSource.emit('MESSAGE_RECEIVED',0,'continue');
        await ctx.eventSource.emit('CHARACTER_MESSAGE_RENDERED',0,'continue');
    });
    await imagesReady(3); await idle();
    assert.equal(state.generations, beforeContinue + 1);
    pass('continuing a message generates only the new page and reuses earlier cached blocks');

    await page.evaluate(async () => {
        ctx.chat[0].mes += '\n编辑正文'; mount(); await ctx.eventSource.emit('MESSAGE_UPDATED',0);
    });
    await imagesReady(3); assert.equal(state.generations, beforeContinue + 1);
    pass('editing only prose keeps existing image cache without generation');

    await page.evaluate(async () => {
        const message = ctx.chat[0];
        message.extra = {};
        message.mes = '另一条 swipe'; mount(); await ctx.eventSource.emit('MESSAGE_SWIPED',0);
        message.mes = message.swipe_info[0].extra['nai-comic-studio'].source;
        message.extra = JSON.parse(JSON.stringify(message.swipe_info[0].extra));
        mount(); await ctx.eventSource.emit('MESSAGE_SWIPED',0);
    });
    await imagesReady(3); assert.equal(state.generations, beforeContinue + 1);
    pass('returning to a cached swipe restores its image files without generation');

    await page.evaluate(async () => {
        ctx.chat.push({ mes: '最新一条消息', is_user: false });
        mount(); document.querySelector('.mes[mesid="0"]').remove();
        // Tavern inserts earlier history without CHARACTER_MESSAGE_RENDERED.
        const row = document.createElement('div'); row.className = 'mes'; row.setAttribute('mesid', '0');
        const text = document.createElement('div'); text.className = 'mes_text'; text.textContent = ctx.chat[0].mes;
        row.append(text); document.getElementById('chat').prepend(row);
        await ctx.eventSource.emit('MORE_MESSAGES_LOADED');
    });
    assert.equal(await page.locator('.mes[mesid="0"] .nai-comic-card img').count(), 3);
    await imagesReady(3); assert.equal(state.generations, beforeContinue + 1);
    pass('loading earlier chat history restores cached image pages without generation');

    await page.evaluate(async () => {
        ctx.chat = [{ mes: '<image>@page\nsilent-save-failure</image>', is_user: false, extra: {} }];
        sessionStorage.setItem('chat', JSON.stringify(ctx.chat));
        window.silentSaveFailure = true; mount();
        await ctx.eventSource.emit('MESSAGE_RECEIVED', 0, 'normal');
        await ctx.eventSource.emit('CHARACTER_MESSAGE_RENDERED', 0);
    });
    await imagesReady(1);
    await page.waitForFunction(() => ctx.chat[0].extra?.['nai-comic-studio']?.pages[0]?.stored);
    assert.deepEqual(await page.evaluate(() => JSON.parse(sessionStorage.getItem('chat'))[0].extra), {});
    const beforeSilentReload = state.generations;
    await page.reload(); await page.waitForFunction(() => window.__naiComicStudioBooted);
    assert.equal(await page.locator('.nai-comic-card img').count(), 1);
    await imagesReady(1); assert.equal(state.generations, beforeSilentReload);
    pass('silent host chat-save failure still restores image association after reload without regeneration');

    await page.evaluate(async () => {
        ctx.chatId = 'other-chat';
        ctx.chat[0].extra = {}; mount(); await ctx.eventSource.emit('CHAT_CHANGED');
    });
    await page.getByRole('button', { name: '生成未完成页', exact: true }).waitFor();
    assert.equal(await page.locator('.nai-comic-card img').count(), 0);
    assert.equal(state.generations, beforeSilentReload);
    await page.evaluate(async () => { ctx.chatId = 'fixture-main'; mount(); await ctx.eventSource.emit('CHAT_CHANGED'); });
    await imagesReady(1);
    pass('browser backup cannot attach an identically prompted image to a different chat');

    state.failGenerate = 1;
    await page.evaluate(async () => { ctx.chat = []; mount(); await addMessage('<image>@page\nretry-A</image><image>@page\nretry-B</image>'); });
    await page.getByRole('button', { name: '重试未完成页', exact: true }).waitFor(); await idle();
    const beforeRetry = state.generations;
    await page.getByRole('button', { name: '重试未完成页', exact: true }).click();
    await imagesReady(2); await idle();
    assert.equal(state.generations, beforeRetry + 1);
    pass('retry generates only missing page, retaining successful pages');

    state.failUpload = 1;
    await page.evaluate(async () => { ctx.chat = []; mount(); await addMessage('<image>@page\nupload-retry</image>'); });
    const saveButton = page.getByRole('button', { name: '重试保存（不重新生图）', exact: true });
    await saveButton.waitFor(); const beforeSave = state.generations;
    await saveButton.click(); await page.waitForFunction(() => ctx.chat[0].extra?.['nai-comic-studio']?.pages[0]?.stored);
    assert.equal(state.generations, beforeSave);
    pass('failed Tavern upload retries storage without regenerating');

    await page.evaluate(async () => {
        Object.defineProperty(globalThis.crypto, 'randomUUID', { configurable: true, value: undefined });
        ctx.chat = []; mount(); await addMessage('<image>@page\nhttp-tavern-upload</image>');
    });
    await page.waitForFunction(() => ctx.chat[0].extra?.['nai-comic-studio']?.pages[0]?.stored || document.querySelector('[data-nai-retry]'));
    assert.equal(await page.evaluate(() => ctx.chat[0].extra?.['nai-comic-studio']?.pages[0]?.stored), true);
    pass('HTTP Tavern without crypto.randomUUID still persists generated images');

    state.delay = 600;
    const beforeCancel = state.generations;
    await page.evaluate(async () => { ctx.chat = []; mount(); await addMessage('<image>@page\ncancel-A</image><image>@page\ncancel-B</image>'); });
    await page.waitForFunction(() => document.querySelector('.nai-comic-card')?.textContent.includes('正在排队'));
    while (state.generations === beforeCancel) await new Promise((resolve) => setTimeout(resolve, 10));
    await page.evaluate(async () => { ctx.chat = [{ mes: '新的聊天', is_user: false }]; mount(); await ctx.eventSource.emit('CHAT_CHANGED'); });
    await new Promise((resolve) => setTimeout(resolve, 700));
    assert.equal(state.generations, beforeCancel + 1);
    assert.equal(await page.evaluate(() => ctx.chat[0].extra), undefined);
    state.delay = 0;
    pass('switching chat cancels pending pages and cannot write cache into new chat');

    await page.evaluate(async () => {
        const module = await import('/scripts/extensions/third-party/qwqlang/st-extension/panel.js');
        ctx.chat = [{mes:'正文 [img: &lt;img src=x onerror="window.injected=1"&gt;]',is_user:false,extra:{}}]; mount();
        const text = document.querySelector('.mes_text'); const button = document.createElement('button'); button.id='existing-handler'; button.textContent='原按钮'; button.onclick=()=>window.clicked=true; text.prepend(button);
        await module.renderMessageComic(0);
    });
    await page.locator('#existing-handler').click();
    assert.equal(await page.evaluate(() => window.clicked), true);
    assert.equal(await page.evaluate(() => window.injected), undefined);
    assert.equal(await page.locator('.nai-comic-prompt-fold').count(), 1);
    pass('prompt folding preserves existing handlers and does not interpret prompt HTML');

    await page.evaluate(async () => { const module = await import('/scripts/extensions/third-party/qwqlang/st-extension/index.js'); module.onDisable(); });
    assert.equal(await page.locator('#qwqlang-fab').count(), 0);
    assert.equal(await page.evaluate(() => listenerCount()), 0);
    assert.equal(await page.evaluate(() => [...promptValues.values()].every((value) => value === '')), true);
    await page.evaluate(async () => { const module = await import('/scripts/extensions/third-party/qwqlang/st-extension/index.js'); module.onEnable(); });
    await page.waitForFunction(() => window.__naiComicStudioBooted);
    assert.equal(await page.evaluate(() => listenerCount()), 9);
    pass('disable removes listeners and injected prompts; reenable subscribes once');

    await page.goto(`${origin}/?late=1`);
    assert.equal(await page.locator('#qwqlang-fab').count(), 0);
    await page.evaluate(() => { window.contextReady = true; });
    await page.locator('#qwqlang-fab').waitFor();
    pass('late host context still boots successfully');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#qwqlang-fab').click();
    await page.locator('#qwqlang-modal-overlay').waitFor();
    assert.equal(await page.evaluate(() => { const box=document.querySelector('#qwqlang-modal-body'); return box.scrollWidth <= box.clientWidth + 2; }), true);
    await page.screenshot({ path: path.join(temp, 'mobile-panel.png') });
    pass('settings fit a phone viewport');

    const fit = await page.evaluate(() => {
        const viewport = window.visualViewport;
        Object.defineProperties(viewport, {
            height: { configurable: true, value: 340 },
            offsetTop: { configurable: true, value: 44 },
        });
        viewport.dispatchEvent(new Event('resize'));
        const overlay = document.querySelector('#qwqlang-modal-overlay').getBoundingClientRect();
        const content = document.querySelector('#qwqlang-modal-body');
        const result = { top: overlay.top, height: overlay.height, scrollable: content.scrollHeight > content.clientHeight };
        delete viewport.height;
        delete viewport.offsetTop;
        viewport.dispatchEvent(new Event('resize'));
        return result;
    });
    assert.deepEqual(fit, { top: 44, height: 340, scrollable: true });
    pass('floating settings follow a reduced mobile visual viewport and stay scrollable');

    await page.locator('#qwqlang-modal-overlay [data-tab="generation"]').click();
    await page.locator('#qwqlang-modal-overlay #nc_auto_generate').uncheck({ timeout: 3500 });
    await page.locator('#qwqlang-modal-close').click();
    await page.evaluate(async () => {
        ctx.chatId = 'manual-frontend-test'; ctx.chat = []; mount();
        await addMessage('<image>@page\nmanual-page-one</image><image>@page\nmanual-page-two</image>');
    });
    const beforeManual = state.generations;
    const cards = page.locator('.nai-comic-card');
    await cards.nth(0).getByText('待手动生成').waitFor({ timeout: 3500 });
    await cards.nth(1).getByText('待手动生成').waitFor({ timeout: 3500 });
    await cards.nth(1).getByText('查看生图参数').click();
    const preview = cards.nth(1).locator('textarea');
    assert.match(await preview.inputValue(), /manual-page-two/);
    assert.doesNotMatch(await preview.inputValue(), /manual-page-one/);
    assert.equal(state.generations, beforeManual);
    await cards.nth(1).getByRole('button', { name: '生成此页', exact: true }).click();
    await imagesReady(1);
    assert.equal(state.generations, beforeManual + 1);
    assert.match(state.prompts.at(-1), /manual-page-two/);
    await cards.nth(0).getByRole('button', { name: '生成此页', exact: true }).click();
    await imagesReady(2);
    assert.equal(state.generations, beforeManual + 2);
    pass('manual mode previews without generation and draws only the chosen page');

    await cards.nth(0).getByRole('button', { name: '放大漫画第 1 页' }).click();
    const viewer = page.getByRole('dialog', { name: '漫画预览' });
    await viewer.getByText('第 1 / 2 页').waitFor({ timeout: 3500 });
    assert.equal(await viewer.getByRole('button', { name: '上一页' }).isDisabled(), true);
    await page.keyboard.press('ArrowRight');
    await viewer.getByText('第 2 / 2 页').waitFor({ timeout: 3500 });
    await page.keyboard.press('Escape');
    await viewer.waitFor({ state: 'hidden', timeout: 3500 });
    assert.equal(state.generations, beforeManual + 2);
    pass('comic viewer supports keyboard navigation without generation');

    await page.locator('#qwqlang-fab').click();
    const settings = page.locator('#qwqlang-modal-overlay');
    await settings.locator('[data-tab="style"]').click();
    await settings.locator('#nc_style_import > summary').click();
    const styleBeforeImport = await settings.locator('#nc_style_select').inputValue();
    const promptsBeforeImport = await page.evaluate(() => [...promptValues]);
    await settings.locator('#nc_style_file').setInputFiles({
        name: 'preset.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({
            prompts: [
                { name: '画风-实测画风', content: '[正面]\nimported-ink\n[负面]\nblur' },
                { name: '画风-未勾选画风', content: 'unselected-ink' },
                { name: '生图 1', content: 'must-not-replace-entry' },
            ],
            extensions: { tavern_helper: { scripts: [{ content: 'window.presetScriptRan = true' }] } },
        })),
    });
    assert.equal(await settings.locator('#nc_style_select option').getByText('实测画风', { exact: true }).count(), 0);
    await settings.getByLabel('实测画风', { exact: true }).check();
    await settings.getByRole('button', { name: '导入所选画风' }).click();
    assert.equal(await settings.locator('#nc_style_select').inputValue(), styleBeforeImport);
    assert.equal(await settings.locator('#nc_style_select option').filter({ hasText: '未勾选画风' }).count(), 0);
    assert.deepEqual(await page.evaluate(() => [...promptValues]), promptsBeforeImport);
    assert.equal(await page.evaluate(() => window.presetScriptRan), undefined);
    await settings.locator('#nc_style_select').selectOption({ label: '实测画风' });
    assert.equal(await settings.locator('#nc_style_neg').inputValue(), 'blur');
    await settings.locator('#nc_mono').check();
    await settings.locator('#nc_style_select').selectOption(styleBeforeImport);
    assert.equal(await settings.locator('#nc_mono').isChecked(), false);
    await settings.locator('#nc_style_select').selectOption({ label: '实测画风' });
    assert.equal(await settings.locator('#nc_mono').isChecked(), true);
    pass('selective preset import preserves active style and injection, and style filters stay independent');

    await settings.locator('[data-tab="prompts"]').click();
    const nativePreset = await page.evaluate(() => JSON.stringify(ctx.chatCompletionSettings));
    assert.equal(await settings.locator('#nc_inject_enabled').isChecked(), false);
    await settings.locator('#nc_add_entry_btn').click();
    const customEntry = settings.locator('.nai-entry-card').last();
    const customId = await customEntry.getAttribute('data-entry-id');
    await customEntry.locator('.nc-entry-name').fill('我自己的漫画条目');
    await customEntry.locator('.nc-entry-content').fill('my-plugin-only-prompt');
    await customEntry.getByRole('button', { name: '上移' }).click();
    assert.equal(await settings.locator('.nai-entry-card').nth(7).getAttribute('data-entry-id'), customId);
    assert.equal(await page.evaluate(() => [...promptValues.values()].some(Boolean)), false);
    await settings.locator('#nc_inject_enabled').check();
    assert.equal(await page.evaluate(() => [...promptValues.values()].some((text) => text.includes('my-plugin-only-prompt'))), true);
    assert.equal(await page.evaluate(() => JSON.stringify(ctx.chatCompletionSettings)), nativePreset);
    const edited = settings.locator(`[data-entry-id="${customId}"]`);
    await settings.locator('#nc_search_entries').fill('my-plugin-only-prompt');
    assert.equal(await settings.locator('.nai-entry-card:visible').count(), 1);
    await edited.locator('.nc-entry-trigger').selectOption('continue');
    await page.evaluate(() => ctx.eventSource.emit('GENERATION_AFTER_COMMANDS', 'normal'));
    assert.equal(await page.evaluate(() => [...promptValues.values()].some((text) => text.includes('my-plugin-only-prompt'))), false);
    await page.evaluate(() => ctx.eventSource.emit('GENERATION_AFTER_COMMANDS', 'continue'));
    assert.equal(await page.evaluate(() => [...promptValues.values()].some((text) => text.includes('my-plugin-only-prompt'))), true);
    await page.evaluate(() => ctx.eventSource.emit('GENERATION_STOPPED'));
    assert.equal(await page.evaluate(() => [...promptValues.values()].some((text) => text.includes('my-plugin-only-prompt'))), false);
    await edited.getByRole('button', { name: '复制条目' }).click();
    const copy = settings.locator('.nai-entry-card').filter({ has: page.getByText('我自己的漫画条目（副本）', { exact: true }) });
    assert.equal(await copy.locator('.nc-entry-enable').isChecked(), false);
    assert.equal(await copy.locator('.nc-entry-content').inputValue(), 'my-plugin-only-prompt');
    await page.screenshot({ path: path.join(temp, 'prompt-panel.png') });
    await settings.locator('#nc_inject_enabled').uncheck();
    pass('prompt search, copy, order and trigger conditions keep Tavern preset intact');
    await settings.locator('[data-tab="generation"]').click();
    const beforeLatest = state.generations;
    await page.evaluate(async () => {
        ctx.chatId = 'latest-panel-test'; ctx.chat = []; mount();
        await addMessage('<image>@page\nlatest-A</image><image>@page\nlatest-B</image>');
    });
    await settings.getByRole('button', { name: '补画最新回复' }).click();
    await imagesReady(2);
    await settings.getByText('处理结束，结果见聊天中的漫画页。').waitFor({ timeout: 3500 });
    await settings.getByRole('button', { name: '补画最新回复' }).click();
    await settings.getByText('处理结束，结果见聊天中的漫画页。').waitFor({ timeout: 3500 });
    assert.equal(state.generations, beforeLatest + 2);
    assert.equal(await page.evaluate(() => [...promptValues.values()].every((value) => value === '')), true);
    assert.match(state.prompts.at(-1), /imported-ink.*monochrome/s);
    pass('latest missing pages can be generated manually while prompt injection remains disabled');

    state.delay = 600;
    const beforeStop = state.generations;
    await page.evaluate(async () => {
        ctx.chatId = 'stop-panel-test'; ctx.chat = []; mount();
        await addMessage('<image>@page\nstop-A</image><image>@page\nstop-B</image>');
    });
    await settings.getByRole('button', { name: '补画最新回复' }).click();
    await page.waitForFunction(() => document.querySelector('.nai-comic-card')?.textContent.includes('正在排队'));
    while (state.generations === beforeStop) await new Promise((resolve) => setTimeout(resolve, 10));
    await settings.getByRole('button', { name: '停止出图' }).click();
    await settings.getByText('已停止出图').waitFor({ timeout: 3500 });
    await page.locator('.nai-comic-card').nth(1).getByText('待手动生成').waitFor({ timeout: 3500 });
    assert.equal(state.generations, beforeStop + 1);
    state.delay = 0;
    pass('stop returns queued pages to manual mode without submitting the second page');

    state.failWorkspace = true;
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(`${origin}/studio`);
    await page.getByRole('button', { name: '保存当前工程与世界书到本地', exact: true }).click();
    await page.getByText('模拟磁盘存档失败', { exact: true }).waitFor();
    assert.equal(await page.getByText('已保存到本地后端 data/workspace.json', { exact: true }).count(), 0);
    state.failWorkspace = false;
    await page.getByRole('button', { name: '保存当前工程与世界书到本地', exact: true }).click();
    await page.getByText('已保存到本地后端 data/workspace.json', { exact: true }).waitFor();
    pass('built workbench distinguishes failed and successful workspace saves');
    assert.deepEqual(errors, []);
    console.log(`${checks} browser checks passed; screenshot: ${path.join(temp, 'mobile-panel.png')}`);
} finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
}

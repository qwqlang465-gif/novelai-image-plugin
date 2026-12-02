import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureSettings, syncExtensionPrompts } from '../st-extension/panel.js';
import { buildNaiPayloadFromBlock, parseXmlImageSegments } from '../st-extension/parser.js';
import { MODULE_ID, DEFAULT_NAI_PARAMS } from '../st-extension/defaults.js';
import { messageCacheKey } from '../st-extension/cache.js';
import { readPresetStyles } from '../st-extension/style-import.js';

test('preset import reads only explicitly marked styles and separates the original negative tags', () => {
    const preset = {
        prompts: [
            { name: '生图 1', content: 'conversation-only' },
            { name: '🎨丨画风-柔光圆润', content: '[正面]\n1.2::artist:abc::\n[负面]\nblur' },
        ],
        extensions: { tavern_helper: { scripts: [{ content: 'throw Error("never execute")' }] } },
    };
    assert.deepEqual(readPresetStyles(preset), [{ name: '柔光圆润', positive: '1.2::artist:abc::', negative: 'blur' }]);
});

test('legacy global filters seed styles while later edits remain isolated by style', () => {
    const ctx = { extensionSettings: { [MODULE_ID]: { monochromeMode: true, stripAntiComicNegative: false } } };
    const cfg = ensureSettings(ctx);
    assert.equal(cfg.styles['pokemon-doujin'].monochromeMode, true);
    assert.equal(cfg.styles['pokemon-doujin'].stripAntiComicNegative, false);
    cfg.styles['pokemon-doujin'].monochromeMode = false;
    assert.equal(ensureSettings(ctx).styles['general-doujin'].monochromeMode, true);
    assert.equal(ensureSettings(ctx).styles['pokemon-doujin'].monochromeMode, false);
});

test('an intentionally empty prompt list survives reopening', () => {
    const ctx = { extensionSettings: { [MODULE_ID]: { promptEntries: [] } } };
    assert.deepEqual(ensureSettings(ctx).promptEntries, []);
});

test('partial legacy settings acquire defaults without replacing custom styles', () => {
    const ctx = { extensionSettings: { [MODULE_ID]: {
        styles: { custom: { id: 'custom', name: 'My style', positive: 'ink', negative: '', naiParams: { steps: 12 } } },
        activeStyleId: 'deleted', naiParams: { scale: 5 },
    } } };
    const cfg = ensureSettings(ctx);
    assert.equal(cfg.activeStyleId, 'custom');
    assert.equal(cfg.styles.custom.naiParams.steps, 12);
    assert.equal(cfg.styles.custom.naiParams.scale, 5);
    assert.equal(cfg.styles.custom.naiParams.width, 832);
    assert.equal(cfg.styles.custom.negative, '');
});

test('disabling the extension clears its prompt injection', () => {
    const calls = [];
    const ctx = { extensionSettings: {}, setExtensionPrompt: (...args) => calls.push(args) };
    const cfg = ensureSettings(ctx);
    cfg.sendComicPromptEntries = true;
    syncExtensionPrompts(ctx, cfg);
    assert.ok(calls.some((args) => args[1] !== ''));
    calls.length = 0;
    cfg.enabled = false;
    syncExtensionPrompts(ctx, cfg);
    assert.ok(calls.length > 0);
    assert.ok(calls.every((args) => args[1] === ''));
});

test('plugin prompt entries require opt in, keep list order, and never mutate the native preset', () => {
    const nativePreset = { prompts: [{ identifier: 'original', content: 'original prompt' }] };
    const ctx = { extensionSettings: { [MODULE_ID]: { injectPromptsEnabled: true } }, chatCompletionSettings: nativePreset };
    const live = new Map();
    ctx.setExtensionPrompt = (key, value) => live.set(key, value);
    const cfg = ensureSettings(ctx);
    cfg.promptEntries = [
        { id: 'z', enabled: true, content: 'first', position: 1, depth: 4, role: 0 },
        { id: 'a', enabled: true, content: 'second', position: 1, depth: 4, role: 0 },
        { id: 'other', enabled: false, content: 'excluded', position: 1, depth: 4, role: 0 },
    ];
    syncExtensionPrompts(ctx, cfg);
    assert.deepEqual([...live.values()].filter(Boolean), []);
    cfg.sendComicPromptEntries = true;
    syncExtensionPrompts(ctx, cfg);
    assert.deepEqual([...live.values()].filter(Boolean), ['first\n\nsecond']);
    cfg.promptEntries.reverse();
    syncExtensionPrompts(ctx, cfg);
    assert.deepEqual([...live.values()].filter(Boolean), ['second\n\nfirst']);
    assert.deepEqual(nativePreset, { prompts: [{ identifier: 'original', content: 'original prompt' }] });
});

test('plain image content is kept even without section markers', () => {
    assert.equal(parseXmlImageSegments('cat, forest').baseText, 'cat, forest');
});

test('comic requests collect base dialogue after all visual descriptions and rotate spreads', () => {
    const inner = '@page\ndouble-page spread\n@panel P1\nforest\nText: 你好\n@panel P2\nclose-up\nText: 再见';
    const request = buildNaiPayloadFromBlock({ isXml: true, inner }, { positive: 'ink' }, DEFAULT_NAI_PARAMS);
    assert.equal(request.input, 'ink, double-page spread, forest, close-up\nText: 你好\n\n再见');
    assert.deepEqual([request.parameters.width, request.parameters.height], [1216, 832]);
});

test('older comic JSON separates characters from the base caption', () => {
    const inner = JSON.stringify({ format: 'nai5-comic', page: { base: 'forest' }, panels: [{ description: 'wide shot',
        characters: [{ positive: 'red hair', negative: 'blue hair' }] }] });
    const request = buildNaiPayloadFromBlock({ isXml: true, inner }, {}, DEFAULT_NAI_PARAMS);
    assert.equal(request.input, 'forest, wide shot');
    assert.equal(request.parameters.v4_prompt.caption.char_captions[0].char_caption, 'red hair');
});

test('an explicit empty negative style stays empty', () => {
    const payload = buildNaiPayloadFromBlock({ isXml: false, inner: 'cat' }, { positive: '', negative: '' }, DEFAULT_NAI_PARAMS, {});
    assert.equal(payload.parameters.negative_prompt, '');
});

test('V3 preserves character descriptions without V4 caption fields', () => {
    const payload = buildNaiPayloadFromBlock({ isXml: true, inner: '@page\nforest\n@character C1\nred hair\n@negative\nblue hair' }, {}, { ...DEFAULT_NAI_PARAMS, model: 'nai-diffusion-3' }, {});
    assert.match(payload.input, /red hair/);
    assert.match(payload.parameters.negative_prompt, /blue hair/);
    assert.equal(payload.parameters.v4_prompt, undefined);
});

test('zero CFG and seed values survive payload compilation', () => {
    const payload = buildNaiPayloadFromBlock({ isXml: false, inner: 'cat' }, {}, { ...DEFAULT_NAI_PARAMS, scale: 0, seed: 0 }, {});
    assert.equal(payload.parameters.scale, 0);
    assert.equal(payload.parameters.seed, 0);
});

test('out-of-range signed character coordinates are clamped', () => {
    const parsed = parseXmlImageSegments('@page\nforest\n@character C1\ncat\n@center -0.2,1.4');
    assert.deepEqual(parsed.characters[0].center, { x: 0, y: 1 });
});

test('V5 Medium uses its required sampler, steps, CFG rescale and no custom UC', () => {
    const payload = buildNaiPayloadFromBlock({ isXml: true, inner: '@page\nforest\n@character C1\ncat\n@negative\ndog' },
        { positive: '', negative: 'blur' }, { ...DEFAULT_NAI_PARAMS, model: 'nai-diffusion-5-full-medium', cfgRescale: 0.5 }, {});
    assert.equal(payload.parameters.steps, 14);
    assert.equal(payload.parameters.sampler, 'k_euler_ancestral');
    assert.equal(payload.parameters.cfg_rescale, 0);
    assert.equal(payload.parameters.ucPreset, 0);
    assert.equal(payload.parameters.negative_prompt, '');
    assert.equal(payload.parameters.v4_negative_prompt.caption.base_caption, '');
    assert.equal(payload.parameters.v4_negative_prompt.caption.char_captions[0].char_caption, '');
});

test('browser backup follows a character avatar when the character list is reordered', () => {
    const cfg = { cacheNamespace: 'synthetic-account' };
    const first = { characterId: 0, characters: [{ avatar: 'same-character.png' }], chatId: 'same-chat' };
    const reordered = { characterId: 1, characters: [{ avatar: 'other.png' }, { avatar: 'same-character.png' }], chatId: 'same-chat' };
    assert.equal(messageCacheKey(first, cfg, { send_date: 'same-time' }, 0), messageCacheKey(reordered, cfg, { send_date: 'same-time' }, 0));
});

test('group chat backup does not depend on the currently speaking member', () => {
    const cfg = { cacheNamespace: 'synthetic-account' };
    const first = { groupId: 'group-1', characterId: 0, chatId: 'same-chat' };
    const second = { ...first, characterId: 1 };
    assert.equal(messageCacheKey(first, cfg, {}, 0), messageCacheKey(second, cfg, {}, 0));
});

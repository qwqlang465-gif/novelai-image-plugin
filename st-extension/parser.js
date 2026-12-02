const ANTI_COMIC_NEG_PATTERNS = [
    /\bcomic panels\b/gi,
    /\bsplit screen\b/gi,
    /\bmultiple views\b/gi,
    /\bcollage\b/gi,
    /\btext\b/gi,
    /\bsubtitles\b/gi,
    /\bcaptions\b/gi,
];

const MONOCHROME_POS_STRIP = [/\bfull color\b/gi, /\bdelicate warm skin tones\b/gi];
const MONOCHROME_NEG_STRIP = [/\bgreyscale\b/gi, /\bmonochrome\b/gi, /\bhalftone\b/gi, /\bscreentone\b/gi];

function stripPatterns(input, patterns) {
    let out = input || '';
    for (const pat of patterns) {
        out = out.replace(pat, '');
    }
    return out
        .replace(/,\s*,+/g, ',')
        .replace(/^,\s*|,\s*$/g, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
}

export function parseImageBlocksFromText(raw) {
    const blocks = [];
    const regex = /<image\b[^>]*>([\s\S]*?)<\/image\s*>|\[img:\s*([\s\S]*?)\]/gi;
    let match;
    while ((match = regex.exec(raw)) !== null) {
        const inner = (match[1] || match[2] || '').trim();
        if (inner) {
            blocks.push({
                fullMatch: match[0],
                inner,
                isXml: Boolean(match[1]),
            });
        }
    }
    return blocks;
}

export function parseXmlImageSegments(rawBlock) {
    const lines = rawBlock.split(/\r?\n/);
    let positionManual = false;
    let positionAuto = false;
    let mode = 'base';
    const baseSections = [[]];
    const chars = [];

    for (const line of lines) {
        const trimmed = line.trim();
        const position = /^@position\s+(manual|auto)\s*$/i.exec(trimmed);
        if (position) {
            positionManual = position[1].toLowerCase() === 'manual';
            positionAuto = !positionManual;
            continue;
        }
        if (/^@(page|panel|non_character)\b/i.test(trimmed)) {
            mode = 'base';
            baseSections.push([]);
            continue;
        }
        if (/^@character\b/i.test(trimmed)) {
            chars.push({ pos: [], neg: [], center: undefined });
            mode = 'char_pos';
            continue;
        }
        if (/^@negative\b/i.test(trimmed)) {
            if (mode === 'char_pos' || mode === 'char_neg') mode = 'char_neg';
            continue;
        }
        const cm = trimmed.match(/^@center\s*([+-]?(?:\d*\.)?\d+)\s*,\s*([+-]?(?:\d*\.)?\d+)\s*$/i);
        if (cm && (mode === 'char_pos' || mode === 'char_neg')) {
            const x = Math.min(1, Math.max(0, Number(cm[1])));
            const y = Math.min(1, Math.max(0, Number(cm[2])));
            if (!Number.isNaN(x) && !Number.isNaN(y)) {
                chars[chars.length - 1].center = { x, y };
            }
            continue;
        }
        if (mode === 'base') baseSections.at(-1).push(line);
        else if (mode === 'char_pos' && chars.length > 0) chars[chars.length - 1].pos.push(line);
        else if (mode === 'char_neg' && chars.length > 0) chars[chars.length - 1].neg.push(line);
    }

    return {
        positionManual,
        positionAuto,
        baseText: assembleBase(baseSections.map((lines) => lines.join('\n'))),
        characters: chars.map((c) => ({
            caption: c.pos.join('\n').trim(),
            negative: c.neg.join('\n').trim(),
            center: c.center,
        })),
    };
}

function assembleBase(sections) {
    const visual = [];
    const speech = [];
    for (const section of sections) {
        if (typeof section !== 'string') continue;
        const marker = /(?:^|\n)[ \t]*Text[ \t]*[:：][ \t]*/i.exec(section);
        const description = (marker ? section.slice(0, marker.index) : section).trim().replace(/[,，]\s*$/, '');
        if (description) visual.push(description);
        const text = marker && section.slice(marker.index + marker[0].length).trim();
        if (text) speech.push(text);
    }
    return visual.join(', ') + (speech.length ? `\nText: ${speech.join('\n\n')}` : '');
}

function parseComicBlock(text) {
    if (!text.trimStart().startsWith('{')) return parseXmlImageSegments(text);
    let data;
    try { data = JSON.parse(text); }
    catch { throw new Error('漫画提示词 JSON 无法读取'); }
    if (data?.format !== 'nai5-comic' || !data.page) throw new Error('漫画提示词 JSON 缺少 nai5-comic 格式或页面描述');
    const panels = Array.isArray(data.panels) ? data.panels : [];
    if (Array.isArray(data.characters) && panels.some((panel) => Array.isArray(panel?.characters))) {
        throw new Error('漫画提示词不能混用页面人物和画格人物');
    }
    const slots = Array.isArray(data.characters) ? data.characters : panels.flatMap((panel) => (
        Array.isArray(panel?.characters) ? panel.characters : []
    ));
    return {
        positionManual: data.position_mode === 'manual',
        positionAuto: data.position_mode !== 'manual',
        baseText: assembleBase([data.page.base ?? data.page.description, data.page.non_character,
            ...panels.flatMap((panel) => [panel?.description ?? panel?.content, panel?.non_character])]),
        characters: slots.map((slot) => {
            const caption = typeof slot?.positive === 'string' ? slot.positive.trim() : '';
            if (!caption) throw new Error('漫画人物槽位缺少正面提示词');
            const { x, y } = slot.center ?? {};
            const center = Number.isFinite(x) && Number.isFinite(y)
                ? { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) } : undefined;
            return { caption, negative: typeof slot.negative === 'string' ? slot.negative.trim() : '', center };
        }),
    };
}

export function buildNaiPayloadFromBlock(block, stylePreset, naiParams, options = {}) {
    const parsed = block.isXml
        ? parseComicBlock(block.inner)
        : { positionManual: false, baseText: block.inner, characters: [] };

    let posStyle = stylePreset?.positive || '';
    let negStyle = stylePreset?.negative ?? 'lowres, bad anatomy';

    if (options.monochromeMode) {
        posStyle = stripPatterns(posStyle, MONOCHROME_POS_STRIP);
        negStyle = stripPatterns(negStyle, MONOCHROME_NEG_STRIP);
    }
    if (options.stripAntiComicNegative) {
        negStyle = stripPatterns(negStyle, ANTI_COMIC_NEG_PATTERNS);
    }

    const baseParts = [
        posStyle,
        options.monochromeMode ? 'monochrome, greyscale, screentones' : '',
        parsed.baseText,
    ].filter(Boolean);

    const model = naiParams.model || 'nai-diffusion-5-full';
    const isMedium = model === 'nai-diffusion-5-full-medium';
    if (isMedium) negStyle = '';
    const isV4Plus = model.startsWith('nai-diffusion-4') || model.startsWith('nai-diffusion-5');
    if (!isV4Plus) {
        baseParts.push(...parsed.characters.map((c) => c.caption).filter(Boolean));
        negStyle = [negStyle, ...parsed.characters.map((c) => c.negative)].filter(Boolean).join(', ');
    }
    const baseCaption = assembleBase(baseParts);
    const useCoords = parsed.positionManual || (!parsed.positionAuto && parsed.characters.some((c) => c.center !== undefined));
    const seed = Number(naiParams.seed) >= 0
        ? Number(naiParams.seed)
        : Math.floor(Math.random() * 4294967296);

    let width = Number(naiParams.width || 832);
    let height = Number(naiParams.height || 1216);
    if (![width, height].every((dimension) => dimension >= 64 && dimension <= 2048 && dimension % 64 === 0)) {
        throw new Error('宽和高须为 64–2048 之间的 64 倍数');
    }
    if (/見開き|double-page spread|2-page spread|wide spread/i.test(parsed.baseText) && width < height) [width, height] = [height, width];
    const requestedSampler = naiParams.sampler || 'k_dpmpp_2m_sde';
    const sampler = isMedium ? 'k_euler_ancestral'
        : model.startsWith('nai-diffusion-5') && requestedSampler.startsWith('ddim') ? 'k_dpmpp_2m_sde' : requestedSampler;

    const parameters = {
        params_version: 3,
        width,
        height,
        scale: naiParams.scale !== '' && Number.isFinite(Number(naiParams.scale)) ? Number(naiParams.scale) : 8,
        cfg_rescale: isMedium ? 0 : Number(naiParams.cfgRescale) || 0,
        sampler,
        noise_schedule: isMedium ? 'native' : naiParams.noiseSchedule || 'karras',
        steps: isMedium ? 14 : Number(naiParams.steps) || 28,
        n_samples: 1,
        ucPreset: isMedium ? 0 : Number(naiParams.ucPreset ?? 0),
        qualityToggle: naiParams.qualityToggle !== false,
        dynamic_thresholding: Boolean(naiParams.decrisper),
        add_original_image: true,
        legacy: false,
        legacy_v3_extend: false,
        skip_cfg_above_sigma: naiParams.varietyBoost ? (isV4Plus ? 58 : 19) : null,
        seed,
        negative_prompt: negStyle,
    };
    if (sampler === 'k_euler_ancestral') {
        parameters.deliberate_euler_ancestral_bug = false;
        parameters.prefer_brownian = true;
    }

    if (isV4Plus) {
        parameters.v4_prompt = {
            caption: {
                base_caption: baseCaption,
                char_captions: parsed.characters.map((c) => ({
                    char_caption: c.caption,
                    centers: [c.center || { x: 0.5, y: 0.5 }],
                })),
            },
            use_coords: useCoords,
            use_order: true,
        };
        parameters.v4_negative_prompt = {
            caption: {
                base_caption: negStyle,
                char_captions: parsed.characters.map((c) => ({
                    char_caption: isMedium ? '' : c.negative,
                    centers: [c.center || { x: 0.5, y: 0.5 }],
                })),
            },
            legacy_uc: false,
        };
    }

    return {
        input: baseCaption,
        model,
        action: 'generate',
        parameters,
        use_new_shared_trial: true,
    };
}

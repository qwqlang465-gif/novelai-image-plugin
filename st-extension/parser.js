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
    const regex = /<image>([\s\S]*?)<\/image>|\[img:\s*([\s\S]*?)\]/gi;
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
    let mode = 'none';
    const baseLines = [];
    const chars = [];

    for (const line of lines) {
        const trimmed = line.trim();
        if (/^@position\s+manual\b/i.test(trimmed)) {
            positionManual = true;
            continue;
        }
        if (/^@(page|panel|non_character)\b/i.test(trimmed)) {
            mode = 'base';
            continue;
        }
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
            const x = Math.min(1, Math.max(0, Number(cm[1])));
            const y = Math.min(1, Math.max(0, Number(cm[2])));
            if (!Number.isNaN(x) && !Number.isNaN(y)) {
                chars[chars.length - 1].center = { x, y };
            }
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

export function buildNaiPayloadFromBlock(block, stylePreset, naiParams, options) {
    const parsed = block.isXml
        ? parseXmlImageSegments(block.inner)
        : { positionManual: false, baseText: block.inner, characters: [] };

    let posStyle = stylePreset?.positive || '';
    let negStyle = stylePreset?.negative || 'lowres, bad anatomy';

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

    const baseCaption = baseParts.join(', ');
    const model = naiParams.model || 'nai-diffusion-5-full';
    const isV4Plus = model.startsWith('nai-diffusion-4') || model.startsWith('nai-diffusion-5');
    const useCoords = parsed.positionManual || parsed.characters.some((c) => c.center !== undefined);
    const seed = Number(naiParams.seed) >= 0
        ? Number(naiParams.seed)
        : Math.floor(Math.random() * 2147483647);

    const parameters = {
        params_version: 3,
        width: Number(naiParams.width) || 832,
        height: Number(naiParams.height) || 1216,
        scale: Number(naiParams.scale) || 8,
        cfg_rescale: Number(naiParams.cfgRescale) || 0,
        sampler: naiParams.sampler || 'k_dpmpp_2m_sde',
        noise_schedule: naiParams.noiseSchedule || 'karras',
        steps: Number(naiParams.steps) || 28,
        n_samples: 1,
        ucPreset: Number(naiParams.ucPreset ?? 0),
        qualityToggle: naiParams.qualityToggle !== false,
        dynamic_thresholding: Boolean(naiParams.decrisper),
        skip_cfg_above_sigma: naiParams.varietyBoost ? (isV4Plus ? 58 : 19) : null,
        seed,
        negative_prompt: negStyle,
    };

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
                    char_caption: c.negative,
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
    };
}

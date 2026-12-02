import { COLOR_MODE_PRESETS } from './mangaPresets';
import type { NaiGeneratePayload } from './naiClient';
import type { MangaColorMode, NaiApiConfig, NaiModelId, OutputMode, StylePreset } from '../types/comic';

export interface ParsedCharacterSlot {
  id: string;
  panelId: string;
  caption: string;
  negative: string;
  center?: { x: number; y: number };
}

export interface ParsedMangaPageImage {
  positionManual: boolean;
  pageHeader: string;
  pageNonCharacter: string;
  panels: Array<{
    id: string;
    description: string;
    nonCharacter: string;
  }>;
  characters: ParsedCharacterSlot[];
}

export interface ParsedStorySegment {
  id: string;
  kind: 'prose' | 'image';
  rawContent: string;
  parsedImage?: ParsedMangaPageImage;
  imageUrl?: string;
}

/**
 * Parses a single `<image>...</image>` block following the Manga Deck (漫画台)
 * `@page / @panel / @non_character / @character / @negative / @center` protocol.
 */
export function parseMangaImageBlock(rawBlock: string): ParsedMangaPageImage {
  const lines = rawBlock.split(/\r?\n/);
  let positionManual = false;

  type Section =
    | { type: 'none' }
    | { type: 'page' }
    | { type: 'page_non_char' }
    | { type: 'panel'; panelIdx: number }
    | { type: 'panel_non_char'; panelIdx: number }
    | { type: 'char_pos'; charIdx: number }
    | { type: 'char_neg'; charIdx: number };

  let current: Section = { type: 'page' };
  const pageLines: string[] = [];
  const pageNonCharLines: string[] = [];
  const panels: Array<{ id: string; descLines: string[]; nonCharLines: string[] }> = [];
  const chars: Array<{
    id: string;
    panelId: string;
    posLines: string[];
    negLines: string[];
    center?: { x: number; y: number };
  }> = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (/^@position\s+manual\b/i.test(trimmed)) {
      positionManual = true;
      continue;
    }
    if (/^@page\b/i.test(trimmed)) {
      current = { type: 'page' };
      continue;
    }
    const panelMatch = trimmed.match(/^@panel\s*(\S*)/i);
    if (panelMatch) {
      const id = panelMatch[1] || `P${panels.length + 1}`;
      panels.push({ id, descLines: [], nonCharLines: [] });
      current = { type: 'panel', panelIdx: panels.length - 1 };
      continue;
    }
    if (/^@non_character\b/i.test(trimmed)) {
      if (current.type === 'panel' || current.type === 'panel_non_char') {
        current = { type: 'panel_non_char', panelIdx: current.panelIdx };
      } else {
        current = { type: 'page_non_char' };
      }
      continue;
    }
    const charMatch = trimmed.match(/^@character\s*(\S*)/i);
    if (charMatch) {
      const id = charMatch[1] || `C${chars.length + 1}`;
      const panelId = panels.length > 0 ? panels[panels.length - 1].id : 'P1';
      chars.push({ id, panelId, posLines: [], negLines: [] });
      current = { type: 'char_pos', charIdx: chars.length - 1 };
      continue;
    }
    if (/^@negative\b/i.test(trimmed)) {
      if (current.type === 'char_pos' || current.type === 'char_neg') {
        current = { type: 'char_neg', charIdx: current.charIdx };
      }
      continue;
    }
    const centerMatch = trimmed.match(/^@center\s*([+-]?(?:\d*\.)?\d+)\s*,\s*([+-]?(?:\d*\.)?\d+)\s*$/i);
    if (centerMatch && (current.type === 'char_pos' || current.type === 'char_neg')) {
      const x = Math.min(1, Math.max(0, Number(centerMatch[1])));
      const y = Math.min(1, Math.max(0, Number(centerMatch[2])));
      if (!Number.isNaN(x) && !Number.isNaN(y)) {
        chars[current.charIdx].center = { x, y };
      }
      continue;
    }

    switch (current.type) {
      case 'page':
        pageLines.push(rawLine);
        break;
      case 'page_non_char':
        pageNonCharLines.push(rawLine);
        break;
      case 'panel':
        panels[current.panelIdx].descLines.push(rawLine);
        break;
      case 'panel_non_char':
        panels[current.panelIdx].nonCharLines.push(rawLine);
        break;
      case 'char_pos':
        chars[current.charIdx].posLines.push(rawLine);
        break;
      case 'char_neg':
        chars[current.charIdx].negLines.push(rawLine);
        break;
      default:
        break;
    }
  }

  return {
    positionManual,
    pageHeader: pageLines.join('\n').trim(),
    pageNonCharacter: pageNonCharLines.join('\n').trim(),
    panels: panels.map((p) => ({
      id: p.id,
      description: p.descLines.join('\n').trim(),
      nonCharacter: p.nonCharLines.join('\n').trim(),
    })),
    characters: chars.map((c) => ({
      id: c.id,
      panelId: c.panelId,
      caption: c.posLines.join('\n').trim(),
      negative: c.negLines.join('\n').trim(),
      center: c.center,
    })),
  };
}

/**
 * Splits full LLM output containing `<image>...</image>` or `[img: ...]` blocks (and optional story prose).
 * In `pure-comic` mode, strips all story prose and keeps only comic blocks.
 */
export function parseMangaStoryOutput(raw: string, mode: OutputMode): ParsedStorySegment[] {
  const segments: ParsedStorySegment[] = [];
  const regex = /<image>([\s\S]*?)<\/image>|\[img:\s*([\s\S]*?)\]/gi;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = regex.exec(raw)) !== null) {
    if (mode === 'story-sync') {
      const prose = raw.slice(lastIndex, match.index).trim();
      if (prose) {
        segments.push({ id: `prose-${idx++}`, kind: 'prose', rawContent: prose });
      }
    }

    const xmlInner = match[1]?.trim();
    const imgInner = match[2]?.trim();

    if (xmlInner) {
      segments.push({
        id: `image-${idx++}`,
        kind: 'image',
        rawContent: xmlInner,
        parsedImage: parseMangaImageBlock(xmlInner),
      });
    } else if (imgInner) {
      const singleLine = imgInner.replace(/[\r\n]+/g, ' ').trim();
      segments.push({
        id: `image-${idx++}`,
        kind: 'image',
        rawContent: singleLine,
        parsedImage: {
          positionManual: false,
          pageHeader: singleLine,
          pageNonCharacter: '',
          panels: [],
          characters: [],
        },
      });
    }
    lastIndex = regex.lastIndex;
  }

  if (mode === 'story-sync') {
    const tail = raw.slice(lastIndex).trim();
    if (tail) {
      segments.push({ id: `prose-${idx++}`, kind: 'prose', rawContent: tail });
    }
  }

  return segments;
}

/**
 * Compiles a parsed `<image>` or `[img:]` block + user's fixed style preset into a native NAI V5 Full payload.
 */
export function buildNaiPayloadFromMangaImage(
  parsed: ParsedMangaPageImage,
  style: StylePreset | undefined,
  negativeOverride: string,
  model: NaiModelId,
  config: NaiApiConfig,
  dimensions: { width: number; height: number } = { width: 832, height: 1216 },
  colorMode: MangaColorMode = 'full-color',
): NaiGeneratePayload {
  let artistTags = style?.artistTags ?? '';
  if (colorMode === 'monochrome') {
    for (const pat of COLOR_MODE_PRESETS.monochrome.removeFromPositive) {
      artistTags = artistTags.replace(pat, '');
    }
    artistTags = artistTags.replace(/,\s*,+/g, ',').replace(/^,\s*|,\s*$/g, '').trim();
  }

  const baseSections = [
    artistTags,
    parsed.pageHeader,
    parsed.pageNonCharacter,
    ...parsed.panels.flatMap((p) => [p.description, p.nonCharacter]),
    style?.qualityTags,
  ]
    .map((s) => s?.trim())
    .filter(Boolean);

  const isV4Plus = model.startsWith('nai-diffusion-4') || model.startsWith('nai-diffusion-5');
  if (!isV4Plus) baseSections.push(...parsed.characters.map((character) => character.caption));
  const baseCaption = baseSections.join('\n');
  const negative = isV4Plus ? negativeOverride
    : [negativeOverride, ...parsed.characters.map((character) => character.negative)].filter(Boolean).join(', ');
  const seed = Math.floor(Math.random() * 2_147_483_647);
  const useCoords =
    parsed.positionManual || parsed.characters.some((c) => c.center !== undefined);

  const charCaptions = parsed.characters.map((c) => ({
    char_caption: c.caption,
    centers: [c.center ?? { x: 0.5, y: 0.5 }],
  }));

  const charNegCaptions = parsed.characters.map((c) => ({
    char_caption: c.negative,
    centers: [c.center ?? { x: 0.5, y: 0.5 }],
  }));

  return {
    input: baseCaption,
    model,
    action: 'generate',
    parameters: {
      params_version: 3,
      width: dimensions.width,
      height: dimensions.height,
      scale: config.scale,
      sampler: config.sampler,
      noise_schedule: config.noiseSchedule,
      steps: config.steps,
      seed,
      n_samples: 1,
      ucPreset: 0,
      qualityToggle: true,
      negative_prompt: negative,
      ...(isV4Plus ? { v4_prompt: {
        caption: {
          base_caption: baseCaption,
          char_captions: charCaptions,
        },
        use_coords: useCoords,
        use_order: true,
      },
      v4_negative_prompt: {
        caption: {
          base_caption: negativeOverride,
          char_captions: charNegCaptions,
        },
        legacy_uc: false,
      } } : {}),
    },
  };
}

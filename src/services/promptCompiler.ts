import { COMIC_LAYOUTS } from './comicLayout';
import {
  COLOR_MODE_PRESETS,
  DEFAULT_DIRECTOR_CONFIG,
  DIALOGUE_LANG_LABELS,
  GUTTER_PRESETS,
  PACING_PRESETS,
  desaturatePromptIfMonochrome,
} from './mangaPresets';
import type {
  CharacterProfile,
  ComicPage,
  ComicPanel,
  MangaDirectorConfig,
  SpeechBubble,
  StylePreset,
} from '../types/comic';

/**
 * Starter Chinese-to-Danbooru dictionary for instant offline translation.
 * Can be extended or paired with an LLM translator endpoint later.
 */
const ZH_TO_TAG_DICTIONARY: Array<[RegExp, string]> = [
  [/黑长直|黑色长发/g, 'black hair, long hair, straight hair'],
  [/银发|白发/g, 'silver hair, white hair'],
  [/金发/g, 'blonde hair'],
  [/双马尾/g, 'twintails'],
  [/猫耳|猫娘/g, 'cat ears, cat girl'],
  [/水手服|校服/g, 'school uniform, serafuku'],
  [/樱花/g, 'cherry blossoms, sakura'],
  [/教室/g, 'classroom, indoors'],
  [/夜晚|夜景/g, 'night, starry sky'],
  [/雨天|下雨/g, 'rain, wet, umbrella'],
  [/微笑|笑/g, 'smile'],
  [/脸红|害羞/g, 'blush'],
  [/惊讶|震惊/g, 'surprised, wide-eyed'],
  [/特写/g, 'close-up, portrait'],
  [/半身/g, 'upper body'],
  [/全身/g, 'full body'],
  [/仰视|低角度/g, 'from below, low angle'],
  [/俯视|高角度/g, 'from above, high angle'],
  [/漫画风|黑白漫画/g, 'monochrome, greyscale, manga'],
  [/速度线|集中线/g, 'speed lines, emphasis lines'],
];

const ORDINAL_WORDS = ['first', 'second', 'third', 'fourth'];

/**
 * Converts a Chinese scene description into candidate Danbooru tags
 * using the local dictionary while preserving any existing English tags.
 */
export function translateZhSceneToTags(sceneZh: string): string {
  if (!sceneZh.trim()) return '';

  const matchedTags: string[] = [];
  for (const [pattern, tag] of ZH_TO_TAG_DICTIONARY) {
    if (pattern.test(sceneZh)) {
      matchedTags.push(tag);
    }
  }

  const asciiParts = sceneZh
    .split(/[,，\n]+/)
    .map((part) => part.trim())
    .filter((part) => /^[a-zA-Z0-9_\s:{}[\].-]+$/.test(part));

  return [...new Set([...matchedTags, ...asciiParts])].join(', ');
}

/**
 * Compiles global style preset, character base tags, camera tags, and scene tags
 * into final positive and negative prompts for a single comic panel.
 */
export function compilePanelPrompt(
  panel: ComicPanel,
  style: StylePreset | undefined,
  characters: CharacterProfile[],
): { prompt: string; negative: string } {
  const sceneTags = translateZhSceneToTags(panel.sceneDescriptionZh);

  const charParts = panel.characters.map((placement) => {
    const profile = characters.find((c) => c.id === placement.characterId);
    return [profile?.baseTags, placement.actionTags].filter(Boolean).join(', ');
  });

  const positiveParts = [
    style?.artistTags,
    panel.cameraTags,
    ...charParts,
    sceneTags,
    style?.qualityTags,
  ]
    .map((part) => part?.trim())
    .filter(Boolean);

  const negativeParts = [
    style?.negativeTags,
    ...panel.characters
      .map((p) => characters.find((c) => c.id === p.characterId)?.negativeTags)
      .filter(Boolean),
  ]
    .map((part) => part?.trim())
    .filter(Boolean);

  return {
    prompt: positiveParts.join(', '),
    negative: negativeParts.join(', '),
  };
}

/**
 * Sanitizes dialogue text per v5.1-r17 Text: protocol:
 * strips speaker prefixes, numbering, and forbidden wrapper symbols.
 */
export function sanitizeDialogueText(raw: string): string {
  return raw
    .replace(/^[^:：]{1,12}[:：]\s*/, '')
    .replace(/^\d+[.、]\s*/, '')
    .replace(/[「」""“”*【】{}()（）[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function getCharacterVisualRef(
  profile: CharacterProfile | undefined,
  isMultiCharPanel: boolean,
  anchoredIds: Set<string>,
): string {
  if (!profile) return '';
  const alias = profile.shortVisualAlias?.trim() || profile.name;
  // v5.1-r17: multi-char panels only use short visual alias; full DNA is placed in single-char panels
  if (isMultiCharPanel || anchoredIds.has(profile.id)) {
    return alias;
  }
  anchoredIds.add(profile.id);
  return `${alias}, ${profile.baseTags}`;
}

function formatBubbleSentence(
  bubble: SpeechBubble,
  ordinalIndex: number,
  speakerRef: string,
  isMultiChar: boolean,
): string {
  const ordinal = ORDINAL_WORDS[ordinalIndex] ?? `#${ordinalIndex + 1}`;
  const horiz = bubble.x < 0.5 ? 'left' : 'right';
  const vert = bubble.y < 0.5 ? 'upper' : 'lower';

  if (bubble.style === 'narration') {
    return `only one rectangular narration box in this panel (${ordinal} text container in the ${vert} ${horiz})`;
  }
  if (bubble.style === 'thought') {
    return `only one thought bubble in this panel (${ordinal} text container in the ${vert} ${horiz}, belonging to ${speakerRef || 'the character'})`;
  }
  const target = isMultiChar
    ? speakerRef || 'the speaking character'
    : 'her mouth';
  return `only one speech bubble in this panel (${ordinal} text container), The speech bubble is in the ${vert} ${horiz} of the panel, and its tail points to ${target}.`;
}

function stripPatterns(input: string, patterns: RegExp[]): string {
  let out = input;
  for (const pat of patterns) {
    out = out.replace(pat, '');
  }
  return out
    .replace(/,\s*,+/g, ',')
    .replace(/^,\s*|,\s*$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const ANTI_COMIC_NEGATIVE_PATTERNS = [
  /\bcomic panels\b/gi,
  /\bsplit screen\b/gi,
  /\bmultiple views\b/gi,
  /\bcollage\b/gi,
  /\btext\b/gi,
  /\bsubtitles\b/gi,
  /\bcaptions\b/gi,
];

/**
 * Compiles an entire ComicPage into a single-line v5.1-r17 NAI V5 Full manga prompt
 * with staggered Visual DNA, same-side bubble pointing, Manga Director presets,
 * and sanitized Text: protocol.
 */
export function compileV5ComicPagePrompt(
  page: ComicPage,
  style: StylePreset | undefined,
  characters: CharacterProfile[],
  director: MangaDirectorConfig = DEFAULT_DIRECTOR_CONFIG,
): { prompt: string; negative: string; textSegments: string[] } {
  const layout = COMIC_LAYOUTS[page.layout];
  const colorPreset = COLOR_MODE_PRESETS[director.colorMode];
  const pacingPreset = PACING_PRESETS[director.pacing];
  const gutterPreset = GUTTER_PRESETS[director.gutter];
  const langPreset = DIALOGUE_LANG_LABELS[director.dialogueLanguage];

  const allBubbles = page.panels.flatMap((p) => p.bubbles);
  const isSilentPage = allBubbles.length === 0;
  const anchoredIds = new Set<string>();
  const textSegments: string[] = [];

  const cleanedArtistTags = style?.artistTags
    ? stripPatterns(style.artistTags, colorPreset.removeFromPositive)
    : '';

  const headerParts = [
    cleanedArtistTags,
    `manga page, ${page.panels.length} panels`,
    pacingPreset.promptTags,
    gutterPreset.promptTags,
    colorPreset.promptTags,
    isSilentPage ? 'silent comic, wordless comic, no text' : langPreset.hintTag,
    style?.qualityTags,
  ]
    .map((s) => s?.trim())
    .filter(Boolean);

  let containerOrdinal = 0;

  const panelDescriptions = page.panels.map((panel, idx) => {
    const slot = layout.slots[idx];
    const slotLabel = slot ? `panel ${idx + 1} (${slot.aspectLabel})` : `panel ${idx + 1}`;
    const isMultiChar = panel.characters.length > 1;
    const sceneTags = desaturatePromptIfMonochrome(
      translateZhSceneToTags(panel.sceneDescriptionZh),
      director.colorMode,
    );

    const charDescriptions = panel.characters.map((placement, cIdx) => {
      const profile = characters.find((c) => c.id === placement.characterId);
      const pos = isMultiChar ? (placement.centerX < 0.5 ? 'on the left' : 'on the right') : '';
      const rawVisualRef = getCharacterVisualRef(profile, isMultiChar, anchoredIds);
      const visualRef = desaturatePromptIfMonochrome(rawVisualRef, director.colorMode);
      const speakingBubble =
        panel.bubbles.find((b) => b.speaker && profile?.name && b.speaker === profile.name) ??
        (cIdx === 0 ? panel.bubbles[0] : undefined);

      const parts = [pos, visualRef, placement.actionTags].filter(Boolean);

      if (speakingBubble && speakingBubble.style !== 'narration') {
        parts.push(speakingBubble.style === 'shout' ? 'open mouth, shouting' : 'open mouth, speaking');
        const bubbleSentence = formatBubbleSentence(
          speakingBubble,
          containerOrdinal++,
          `${visualRef}${pos ? ` ${pos}` : ''}`.trim(),
          isMultiChar,
        );
        parts.push(bubbleSentence);
        textSegments.push(sanitizeDialogueText(speakingBubble.text));
      } else if (panel.bubbles.length > 0 && isMultiChar) {
        parts.push('closed mouth, silent, listening');
      }

      return parts.join(', ');
    });

    if (panel.bubbles.length > 0 && panel.characters.length === 0) {
      const b = panel.bubbles[0];
      charDescriptions.push(formatBubbleSentence(b, containerOrdinal++, '', false));
      textSegments.push(sanitizeDialogueText(b.text));
    } else if (panel.bubbles.some((b) => b.style === 'narration')) {
      const nb = panel.bubbles.find((b) => b.style === 'narration')!;
      charDescriptions.push(formatBubbleSentence(nb, containerOrdinal++, '', isMultiChar));
      textSegments.push(sanitizeDialogueText(nb.text));
    }

    return [
      slotLabel,
      panel.cameraTags,
      ...charDescriptions,
      sceneTags,
      panel.bubbles.length === 0 ? 'silent panel, wordless' : '',
    ]
      .filter(Boolean)
      .join(', ');
  });

  let assembled = [...headerParts, ...panelDescriptions].join('; ');
  if (!isSilentPage) {
    assembled = assembled
      .replace(/\bno text\b/gi, '')
      .replace(/\bwithout speech bubble\b/gi, '')
      .replace(/,\s*,/g, ',');
  }

  if (!isSilentPage && textSegments.length > 0) {
    assembled = `${assembled} Text: ${textSegments.join('\\n\\n')}`;
  }

  assembled = assembled.replace(/[\r\n]+/g, ' ').replace(/\s{2,}/g, ' ').trim();

  let negative = style?.negativeTags ?? '';
  if (colorPreset.removeFromNegative.length > 0) {
    negative = stripPatterns(negative, colorPreset.removeFromNegative);
  }
  if (director.stripAntiComicNegativeInPageMode) {
    negative = stripPatterns(negative, ANTI_COMIC_NEGATIVE_PATTERNS);
  }

  return {
    prompt: assembled,
    negative,
    textSegments,
  };
}

export interface V5ValidationIssue {
  level: 'error' | 'warn';
  message: string;
}

/**
 * Validates a compiled v5.1-r17 page prompt against key comic production rules.
 */
export function validateV5ComicPage(
  page: ComicPage,
  compiledPrompt: string,
  textSegments: string[],
): V5ValidationIssue[] {
  const issues: V5ValidationIssue[] = [];
  const totalBubbles = page.panels.reduce((acc, p) => acc + p.bubbles.length, 0);

  if (page.panels.length < 3 || page.panels.length > 5) {
    issues.push({ level: 'warn', message: `当前页有 ${page.panels.length} 格，建议保持 3 至 5 格。` });
  }

  if (totalBubbles > 3) {
    issues.push({ level: 'error', message: `单页有 ${totalBubbles} 个文字容器，v5.1-r17 规定单页最多 3 段对白。` });
  }

  for (const panel of page.panels) {
    if (panel.bubbles.length > 1) {
      issues.push({ level: 'error', message: `「${panel.title}」包含 ${panel.bubbles.length} 个气泡，每格最多 1 个。` });
    }
    for (const b of panel.bubbles) {
      const clean = sanitizeDialogueText(b.text);
      if (clean.length > 18) {
        issues.push({
          level: 'warn',
          message: `「${panel.title}」对白达 ${clean.length} 字（建议 6~18 字），可拆到相邻两格。`,
        });
      }
    }
  }

  if (totalBubbles > 0 && /\b(no text|without speech bubble)\b/i.test(compiledPrompt)) {
    issues.push({ level: 'error', message: '有字页正面提示词中禁止出现 no text 或 without speech bubble。' });
  }

  if (totalBubbles !== textSegments.length) {
    issues.push({
      level: 'error',
      message: `有字容器数 (${totalBubbles}) 与 Text: 段数 (${textSegments.length}) 不一致。`,
    });
  }

  const approxTokens = Math.ceil(compiledPrompt.length / 4);
  if (approxTokens > 1400) {
    issues.push({
      level: 'warn',
      message: `提示词估算约 ${approxTokens} Tokens，接近 V5 Full 上限 (~1471 Tokens)。`,
    });
  }

  return issues;
}

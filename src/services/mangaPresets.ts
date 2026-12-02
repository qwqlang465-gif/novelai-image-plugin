import type {
  DialogueLanguage,
  MangaColorMode,
  MangaDirectorConfig,
  MangaGutterStyle,
  MangaPacingStyle,
} from '../types/comic';

export const DEFAULT_DIRECTOR_CONFIG: MangaDirectorConfig = {
  outputMode: 'story-sync',
  colorMode: 'full-color',
  pacing: 'universal',
  gutter: 'bleed',
  dialogueLanguage: 'zh-CN',
  stripAntiComicNegativeInPageMode: true,
};

export const COLOR_MODE_PRESETS: Record<
  MangaColorMode,
  { label: string; promptTags: string; removeFromPositive: RegExp[]; removeFromNegative: RegExp[] }
> = {
  'full-color': {
    label: '全彩漫画 (原色继承)',
    promptTags: 'full color',
    removeFromPositive: [],
    removeFromNegative: [],
  },
  monochrome: {
    label: '黑白脱色 (网点纸)',
    promptTags: 'monochrome, greyscale, screentones, ink, high contrast',
    removeFromPositive: [/\bfull color\b/gi, /\bdelicate warm skin tones\b/gi],
    removeFromNegative: [/\bgreyscale\b/gi, /\bmonochrome\b/gi, /\bhalftone\b/gi, /\bscreentone\b/gi],
  },
};

export const PACING_PRESETS: Record<MangaPacingStyle, { label: string; promptTags: string }> = {
  universal: {
    label: '通用映画文法',
    promptTags: 'expressive asymmetric manga paneling, varied panel sizes, right-to-left comic reading order, top to bottom',
  },
  '4-koma': {
    label: '经典四格',
    promptTags: '4koma, four-panel comic strip, vertical comic strip, clean rectangular panels, top to bottom',
  },
  shounen: {
    label: '少年热血',
    promptTags:
      'shounen manga paneling, The main panel takes up more than half of the page., Adjacent panels have sharp diagonal borders., motion lines, speed lines, emphasis lines',
  },
  seinen: {
    label: '悬疑推理',
    promptTags:
      'seinen suspense manga paneling, A wide horizontal panel stretches across the page., dramatic shadows, close-up, shaded face',
  },
  shoujo: {
    label: '恋爱少女 (装饰框)',
    promptTags:
      'decorative shoujo manga paneling, ornate border, lace border, falling petals, sparkling particles, outside border, The panel borders are made of flowers and lace.',
  },
  comedy: {
    label: '轻松喜剧日常',
    promptTags:
      'lighthearted comedy manga paneling, expressive exaggerated reactions, varied panel sizes, lively pacing',
  },
};

export const GUTTER_PRESETS: Record<MangaGutterStyle, { label: string; promptTags: string }> = {
  bleed: {
    label: '天地出血',
    promptTags: 'clean panel borders, white gutters, The key panel bleeds off the right edge of the page.',
  },
  boxed: {
    label: '全封闭内枠',
    promptTags: 'clean panel borders, white border, Every panel sits inside an even white margin.',
  },
  'full-bleed': {
    label: '沉浸全出血',
    promptTags: 'borderless full-bleed panels, dynamic edge-to-edge composition',
  },
  'thick-ink': {
    label: '纯黑线无白边',
    promptTags: 'thick black panel borders, black gutters, no white margin',
  },
};

export const DIALOGUE_LANG_LABELS: Record<DialogueLanguage, { label: string; hintTag: string }> = {
  'zh-CN': { label: '简体中文对白', hintTag: 'Chinese text' },
  'ja-JP': { label: '日文对白', hintTag: 'Japanese text' },
};

const COLOR_HUE_WORDS =
  /\b(red|blue|green|yellow|pink|purple|violet|orange|brown|golden|blonde|crimson|azure|cyan|amber|emerald|turquoise|indigo)\b/gi;

/**
 * Strips hue words when monochrome mode is active (per v1.3.1 color_monochrome rule)
 * so characters/scenes stay consistent in greyscale.
 */
export function desaturatePromptIfMonochrome(text: string, colorMode: MangaColorMode): string {
  if (colorMode !== 'monochrome') return text;
  return text
    .replace(COLOR_HUE_WORDS, '')
    .replace(/,\s*,+/g, ',')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

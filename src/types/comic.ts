export type NaiModelId =
  | 'nai-diffusion-5-full'
  | 'nai-diffusion-4-5-full'
  | 'nai-diffusion-4-5-curated'
  | 'nai-diffusion-4-full'
  | 'nai-diffusion-3';

export interface CharacterProfile {
  id: string;
  name: string;
  /** Short non-confusable English visual alias for multi-character panels (v5.1-r17) */
  shortVisualAlias?: string;
  /** Fixed appearance tags shared across panels for character consistency */
  baseTags: string;
  negativeTags?: string;
  /** Optional Vibe Transfer / reference image data URL */
  referenceImage?: string;
}

export interface StylePreset {
  id: string;
  name: string;
  /** Artist string & global style tags */
  artistTags: string;
  qualityTags: string;
  negativeTags: string;
}

export interface SpeechBubble {
  id: string;
  speaker?: string;
  text: string;
  /** Normalized 0..1 coordinates inside the panel */
  x: number;
  y: number;
  style: 'normal' | 'shout' | 'thought' | 'narration';
}

export interface PanelCharacterPlacement {
  characterId: string;
  /** Action/expression tags specific to this panel */
  actionTags: string;
  /** Normalized 0..1 center position for NAI V4+ multi-character positioning */
  centerX: number;
  centerY: number;
}

export interface ComicPanel {
  id: string;
  title: string;
  /** Natural language Chinese scene description */
  sceneDescriptionZh: string;
  /** Compiled or manually edited Danbooru/NAI tags */
  compiledPrompt: string;
  compiledNegative: string;
  cameraTags: string;
  characters: PanelCharacterPlacement[];
  bubbles: SpeechBubble[];
  width: number;
  height: number;
  seed?: number;
  generatedImageUrl?: string;
}

export type PageLayoutId = '4-koma' | 'grid-2x2' | 'manga-3-row' | 'single-hero';

export type MangaColorMode = 'full-color' | 'monochrome';
export type MangaPacingStyle = 'universal' | '4-koma' | 'shounen' | 'seinen' | 'shoujo' | 'comedy';
export type MangaGutterStyle = 'bleed' | 'boxed' | 'full-bleed' | 'thick-ink';
export type DialogueLanguage = 'zh-CN' | 'ja-JP';
export type OutputMode = 'story-sync' | 'pure-comic';

export interface MangaDirectorConfig {
  outputMode: OutputMode;
  colorMode: MangaColorMode;
  pacing: MangaPacingStyle;
  gutter: MangaGutterStyle;
  dialogueLanguage: DialogueLanguage;
  /** Automatically remove anti-panel negative tags when generating multi-panel manga pages */
  stripAntiComicNegativeInPageMode: boolean;
}

export interface ComicPage {
  id: string;
  title: string;
  layout: PageLayoutId;
  panels: ComicPanel[];
}

export interface ComicProject {
  id: string;
  title: string;
  model: NaiModelId;
  activeStyleId: string;
  director: MangaDirectorConfig;
  styles: StylePreset[];
  characters: CharacterProfile[];
  pages: ComicPage[];
}

export interface NaiApiConfig {
  token: string;
  /** Defaults to /api/nai (Vite proxy) or custom relay URL */
  baseUrl: string;
  steps: number;
  scale: number;
  sampler: string;
  noiseSchedule: string;
}

import type { CharacterProfile, ComicPanel, StylePreset } from '../types/comic';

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

  // Keep any ASCII/English comma-separated tags the user typed directly
  const asciiParts = sceneZh
    .split(/[,，\n]+/)
    .map((part) => part.trim())
    .filter((part) => /^[a-zA-Z0-9_\s:{}[\].-]+$/.test(part));

  return [...new Set([...matchedTags, ...asciiParts])].join(', ');
}

/**
 * Compiles global style preset, character base tags, camera tags, and scene tags
 * into final positive and negative prompts for a comic panel.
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

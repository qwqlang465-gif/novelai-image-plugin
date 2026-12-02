import {
  COLOR_MODE_PRESETS,
  DIALOGUE_LANG_LABELS,
  GUTTER_PRESETS,
  PACING_PRESETS,
} from './mangaPresets';
import type {
  CharacterProfile,
  MangaDirectorConfig,
  OutputMode,
  StylePreset,
} from '../types/comic';
import type { WorldInfoEntry } from './worldInfoParser';

export interface ParsedComicBlock {
  id: string;
  kind: 'prose' | 'img';
  content: string;
  imageUrl?: string;
}

/**
 * Parses text containing `[img: ...]` tags into ordered blocks.
 * - `story-sync`: preserves prose paragraphs interleaved with `[img: ...]` pages.
 * - `pure-comic`: strips all prose paragraphs and keeps only `[img: ...]` comic pages.
 */
export function parseStoryWithImgTags(raw: string, mode: OutputMode): ParsedComicBlock[] {
  const blocks: ParsedComicBlock[] = [];
  const regex = /\[img:\s*([\s\S]*?)\]/gi;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = regex.exec(raw)) !== null) {
    if (mode === 'story-sync') {
      const prose = raw.slice(lastIndex, match.index).trim();
      if (prose) {
        blocks.push({ id: `prose-${idx++}`, kind: 'prose', content: prose });
      }
    }
    const promptBody = match[1].replace(/[\r\n]+/g, ' ').trim();
    if (promptBody) {
      blocks.push({ id: `img-${idx++}`, kind: 'img', content: promptBody });
    }
    lastIndex = regex.lastIndex;
  }

  if (mode === 'story-sync') {
    const tail = raw.slice(lastIndex).trim();
    if (tail) {
      blocks.push({ id: `prose-${idx++}`, kind: 'prose', content: tail });
    }
  }

  return blocks;
}

/**
 * Generates the v5.1-r17 instruction package tailored to the selected output mode,
 * Manga Director switches, active Visual DNA characters, and matched World Info.
 */
export function buildV5SystemPromptPackage(
  director: MangaDirectorConfig,
  style: StylePreset | undefined,
  characters: CharacterProfile[],
  matchedWorldInfo: WorldInfoEntry[],
): string {
  const color = COLOR_MODE_PRESETS[director.colorMode];
  const pacing = PACING_PRESETS[director.pacing];
  const gutter = GUTTER_PRESETS[director.gutter];
  const lang = DIALOGUE_LANG_LABELS[director.dialogueLanguage];

  const outputProtocol =
    director.outputMode === 'story-sync'
      ? `【输出模式：正文同步输出】\n每轮合法完整结构为“剧情正文 + 至少6条嵌入式单行 [img: 完整漫画提示词]”（对话密集时向上弹性增页）；第1条 [img: ...] 必须在开篇前1至2个正文段落后立即输出，随后每推进1个节拍均匀穿插后续漫画页。`
      : `【输出模式：纯漫画模式（去掉全部正文）】\n严禁输出任何剧情正文、旁白散文、寒暄或制作报告！本轮唯一合法输出为连续的至少6条单行闭合 [img: 完整漫画提示词]（对话密集时向上弹性增页），所有剧情推进与对白全部落盘到漫画格与 Text: 中。`;

  const dnaBlock = characters
    .map(
      (c) =>
        `- ${c.name} | 视觉简称: ${c.shortVisualAlias || c.name} | 固定DNA: ${c.baseTags}`,
    )
    .join('\n');

  const wiBlock =
    matchedWorldInfo.length > 0
      ? `\n【本轮命中世界书设定】\n${matchedWorldInfo.map((w) => `- ${w.title}: ${w.content}`).join('\n')}`
      : '';

  return [
    outputProtocol,
    `\n【漫画台导演参数】\n- 色彩模式: ${color.label} (${color.promptTags})\n- 分镜流派: ${pacing.label} (${pacing.promptTags})\n- 留白出血: ${gutter.label} (${gutter.promptTags})\n- 对白语言: ${lang.label}`,
    `\n【角色 Visual DNA 档案（同框只用视觉简称，完整DNA错峰写入单人格）】\n${dnaBlock}`,
    wiBlock,
    `\n【底层渲染铁律 (v5.1-r17)】\n1. 每条 [img: ...] 单行闭合，内部禁真实换行、禁嵌套方括号；每页3至5格，严禁邻页重复版面。\n2. 无对话页页首加 silent comic, wordless comic, no text 且完全省略 Text:；有字页禁写 no text / without speech bubble。\n3. 有字页每格至多1个文字容器、每横行至多1个容器、单页最多3段；容器描写紧跟发言者词段末尾，双人格禁用 his/her。\n4. 有字页末尾仅用一次 Text:，以字面量 \\n\\n 分隔，严禁角色名前缀、序号及「」""“”**【】{}()等包裹符号。\n5. 后台固定画师串（${style?.name ?? '当前画风'}）由插件自动注入，[img: ...] 内不重复输出。`,
  ]
    .filter(Boolean)
    .join('\n');
}

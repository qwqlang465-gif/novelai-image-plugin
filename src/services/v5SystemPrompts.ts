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

export interface NaiSlotInput {
  name?: string;
  x: number;
  y: number;
  caption: string;
}

export interface ParsedComicBlock {
  id: string;
  kind: 'prose' | 'img' | 'nai-page';
  content: string;
  slots?: NaiSlotInput[];
  text?: string;
  imageUrl?: string;
}

/**
 * Parses AI output containing either:
 * - `[nai-page: { "base": "...", "slots": [...], "text": "..." }]` (NAI native character slots)
 * - `[img: ...]` (classic single-line v5.1-r17 format)
 *
 * In `pure-comic` mode, strips all story prose paragraphs.
 */
export function parseStoryWithImgTags(raw: string, mode: OutputMode): ParsedComicBlock[] {
  const blocks: ParsedComicBlock[] = [];
  const regex = /\[(nai-page|img):\s*([\s\S]*?)\]/gi;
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

    const tagType = match[1].toLowerCase();
    const body = match[2].trim();

    if (tagType === 'nai-page') {
      try {
        const parsed = JSON.parse(body) as {
          base?: string;
          slots?: NaiSlotInput[];
          text?: string;
        };
        const base = (parsed.base ?? '').replace(/[\r\n]+/g, ' ').trim();
        const text = (parsed.text ?? '').trim();
        const finalBase = text ? `${base} Text: ${text}` : base;
        blocks.push({
          id: `nai-page-${idx++}`,
          kind: 'nai-page',
          content: finalBase,
          slots: Array.isArray(parsed.slots) ? parsed.slots : [],
          text,
        });
      } catch {
        blocks.push({
          id: `img-${idx++}`,
          kind: 'img',
          content: body.replace(/[\r\n]+/g, ' ').trim(),
        });
      }
    } else if (body) {
      blocks.push({
        id: `img-${idx++}`,
        kind: 'img',
        content: body.replace(/[\r\n]+/g, ' ').trim(),
      });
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
 * Generates the v5.1-r17 + NAI Native Character Slot instruction package for the AI Director.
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
      ? `【输出模式：正文同步输出】\n每轮合法完整结构为“剧情正文 + 至少6条嵌入式漫画页指令”（对话密集时向上弹性增页）；第1条必须在开篇前1至2个正文段落后立即输出，随后每推进1个节拍均匀穿插。`
      : `【输出模式：纯漫画模式（去掉全部正文）】\n严禁输出任何剧情正文、旁白散文、寒暄或制作报告！本轮唯一合法输出为连续的至少6条漫画页指令（对话密集时向上弹性增页），所有剧情推进与对白全部落盘到漫画格与 Text 中。`;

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
    `\n【推荐输出格式：NAI 官方原生人物插槽协议】\n每页使用单行闭合的 [nai-page: {"base": "全局场景、构图、画格版面与气泡指向", "slots": [{"name": "角色名", "x": 0.3, "y": 0.5, "caption": "该角色外貌DNA+本页动作表情"}], "text": "第一句\\n\\n第二句"}]（若无对白则 text 留空并在 base 写 silent comic, wordless comic, no text）。插件会自动注入后台固定画风（${style?.name ?? '当前画风'}）并映射每个人物插槽到 NAI V5 char_captions！`,
    `\n【漫画台导演参数】\n- 色彩模式: ${color.label} (${color.promptTags})\n- 分镜流派: ${pacing.label} (${pacing.promptTags})\n- 留白出血: ${gutter.label} (${gutter.promptTags})\n- 对白语言: ${lang.label}`,
    `\n【角色 Visual DNA 档案】\n${dnaBlock}`,
    wiBlock,
    `\n【v5.1-r17 漫画导演与气泡铁律】\n1. 每页3至5格，严禁相邻两页重复同一种版面骨架，严禁全页平视站桩。\n2. 无对话页不写 speaking/talking，严禁出现空白气泡；有字页禁写 no text / without speech bubble。\n3. 有字页每格至多1个文字容器、每横行至多1个容器、单页最多3段；容器描写紧跟发言者词段，双人格禁用 his/her。\n4. text 字段内以字面量 \\n\\n 分隔，严禁角色名前缀、序号及「」""“”**【】{}()等包裹符号。\n5. 后台固定画师串与正负面由插件自动注入，勿在 base 中重复输出。`,
  ]
    .filter(Boolean)
    .join('\n');
}

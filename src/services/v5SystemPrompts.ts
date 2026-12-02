import {
  COLOR_MODE_PRESETS,
  DIALOGUE_LANG_LABELS,
  GUTTER_PRESETS,
  PACING_PRESETS,
} from './mangaPresets';
import type {
  CharacterProfile,
  MangaDirectorConfig,
  StylePreset,
} from '../types/comic';
import type { WorldInfoEntry } from './worldInfoParser';

/**
 * Generates the Manga Deck (`<image> @page / @panel / @character / @negative </image>`)
 * instruction package for the AI Director, supporting both `story-sync` and `pure-comic` modes.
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
      ? `【输出模式：正文同步输出】\n每轮合法完整结构为“剧情正文 + 至少6页嵌入式 <image>...</image> 漫画页”（对话密集时向上弹性增页）；第1页 <image> 在开篇前1至2个正文段落后立即输出，随后每推进1个节拍均匀穿插。`
      : `【输出模式：纯漫画模式（去掉全部正文）】\n严禁输出任何剧情正文、旁白散文、寒暄或制作报告！本轮唯一合法输出为连续的至少6页 <image>...</image> 漫画页（对话密集时向上弹性增页），所有剧情推进与对白全部落盘到漫画格与 Text: 中。`;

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
    `\n【漫画台 <image> 分段语法协议 (NovelAI V5 Full 原生人物插槽)】
每页使用 <image>...</image>，内部只写下列分段文本，不写 JSON，标记独占一行：

<image>
@page
分级、实际人数词、页面形态（comic / full page comic）、画格数量、布局、留白、全局光影及文字标签
@non_character
可选整页环境与非人物文字视觉说明
Text: 需要上画的原文

@panel P1
本格位置、大小、构图、环境及非人物视觉演出
@non_character
可选本格旁白、声效、画外对白的形状与位置
Text: 需要上画的原文

@character C1
boy 或 girl 或 other、当前镜头可见的完整外貌与衣着、动作表情及必要气泡视觉说明
Text: 第一句原文

第二句原文
@negative
本页其他人物中适用且互斥的特征，以及有依据的本人误画排除词
@center x,y

@panel P2
...
</image>

语法要点：
1. 每页只写一个 @page；每格每位可见人物写一个 @character C1、C2 等（自动映射为 NAI 原生人物插槽 char_captions）。
2. 自动定位不写 @position；手动定位时在 @page 前写 @position manual，并在人物段末尾写 @center x,y（0~1 坐标）。
3. 视觉说明在各段唯一末尾 Text: 之前；多句以空行分隔；无文字的段不写 Text:。
4. 后台固定画风（${style?.name ?? '当前画风'}）与全局正负面由插件后端自动注入，勿在 <image> 中重复。`,
    `\n【漫画台导演参数】\n- 色彩模式: ${color.label} (${color.promptTags})\n- 分镜流派: ${pacing.label} (${pacing.promptTags})\n- 留白出血: ${gutter.label} (${gutter.promptTags})\n- 对白语言: ${lang.label}`,
    `\n【角色 Visual DNA 档案】\n${dnaBlock}`,
    wiBlock,
  ]
    .filter(Boolean)
    .join('\n');
}

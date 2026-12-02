export const MODULE_ID = 'nai-comic-studio';

const DOUJIN_POS =
    '0.1::misaka 12003-gou::, 0.3::houtengeki::, 0.4::toma::, 0.3::ebora::, 0.4::himemura saki::, typehatena, 0.5::artist:pumpkinspicelatte::, 0.8::wagashi (dagashiya)::, 0.8::utsusumi kio::, 0.6::modare::, mameojitan, 0.8::artist:shinjiro::, artist:imamura ryou, 0.5::artist:lunch (shin new)::, 0.5::healthyman::, 0.3::nyantcha::, 0.4::ie (raarami)::, 0.5::artist:hiro (dismaless)::, 0.4::nonco::, 0.3::freng::, 0.4::ohisashiburi::, 0.4::ixy::, year 2025, year 2026, very aesthetic, amazing quality, oekaki, crisp fine ink linework, hand-drawn manga illustration, flat color shapes with soft cel shading, delicate warm skin tones, lively character expression, full color';

const DOUJIN_NEG =
    'lowres, worst quality, bad quality, blurry, jpeg artifacts, scan artifacts, film grain, chromatic aberration, dithering, halftone, screentone, text, logo, watermark, signature, artist name, subtitles, captions, comic panels, split screen, multiple views, collage, duplicate, chibi, bad anatomy, bad proportions, malformed hands, extra fingers, missing fingers, extra limbs, missing limbs, distorted face, asymmetrical eyes, cross-eyed, messy details, unfinished, greyscale, 2.0::shiny skin::, 2.0::oiled::, 2.0::official style::, official art, photorealistic, 3d render, oil painting, nudity, sexual activity';

export const DEFAULT_NAI_PARAMS = {
    model: 'nai-diffusion-5-full',
    sampler: 'k_dpmpp_2m_sde',
    noiseSchedule: 'karras',
    sizePreset: 'portrait',
    width: 832,
    height: 1216,
    steps: 28,
    scale: 8,
    cfgRescale: 0,
    varietyBoost: false,
    decrisper: false,
    ucPreset: 0,
    qualityToggle: true,
    seed: -1,
};

export const DEFAULT_STYLE_PRESETS = {
    'pokemon-doujin': {
        id: 'pokemon-doujin',
        name: '宝可梦适配画风',
        positive: `${DOUJIN_POS}, pokemon (series), pokemon (creature), doujinshi, fanart`,
        negative: DOUJIN_NEG,
        naiParams: { ...DEFAULT_NAI_PARAMS },
    },
    'general-doujin': {
        id: 'general-doujin',
        name: '通用同人画风',
        positive: DOUJIN_POS,
        negative: DOUJIN_NEG,
        naiParams: { ...DEFAULT_NAI_PARAMS },
    },
    none: {
        id: 'none',
        name: '不额外注入（仅用提示词原文）',
        positive: '',
        negative: '',
        naiParams: { ...DEFAULT_NAI_PARAMS },
    },
};

/**
 * 8 editable prompt entries injected via SillyTavern setExtensionPrompt
 * position: 1 = IN_CHAT, 0 = IN_PROMPT, 2 = BEFORE_PROMPT
 * role: 0 = SYSTEM, 1 = USER, 2 = ASSISTANT
 */
export const DEFAULT_PROMPT_ENTRIES = [
    {
        id: 'gen_1',
        name: '生图 1 | Visual DNA 双轨角色档案',
        enabled: true,
        position: 1,
        depth: 0,
        role: 0,
        content: `Visual DNA | 双轨角色识别
先从角色卡、用户角色描述、世界书、当前剧情与上下文识别本轮出场人物。真值优先级：用户明确修正 > 当前剧情状态 > 已有设定与正确锚点 > 原作默认。
【原创角色】写出英文固定外貌：年龄段（严禁写具体数字岁数）、身高体型、脸型、眼形瞳色、肤色、发色发长发质刘海发型轮廓及固有特征。
【同人角色】首项必须是核实角色标签与作品标签，紧跟2~3个固有外貌识别词与当前服装；与原创同场时不提权同人tag以防夺舍。
【固定DNA与动态状态分离】临时换装、变身、伤势、道具随剧情更新；各人物在 <image> 中使用独立 @character 人物插槽锁定外貌与当前动作。`,
    },
    {
        id: 'gen_2',
        name: '生图 2 | Comic Studio 漫画导演',
        enabled: true,
        position: 1,
        depth: 0,
        role: 0,
        content: `Comic Studio | 专业漫画导演
每轮剧情输出至少6页完整漫画（对话密集时弹性加页），每页3至5格（默认3至4格），从上到下、同行从右到左阅读。
严禁相邻两页重复同一种布局，按正文题材自主选用强漫画感版面骨架：纵长出血主格+侧边快切条、斜切三层纵向阶梯、对角斜切破格主格、半页互动主格+微表情/细节辅格。
严禁全页平视中景站桩、严禁无对话时强行画空白气泡；反打与切镜严格保持180°视线对接。`,
    },
    {
        id: 'gen_3',
        name: '生图 3 | Manga Craft 商业精工与气泡',
        enabled: true,
        position: 1,
        depth: 0,
        role: 0,
        content: `Manga Craft | 商业漫画精工与气泡语法
1. 正文对话全覆盖：单泡控字6~18汉字，过长台词拆给相邻两格；每格至多1位主发言人、1个文字容器；单页至多3段对话。
2. 四类容器分工：说话用 speech bubble，内心用 thought bubble，旁白用 narration（独立矩形框），拟音用 sound effects。
3. 气泡置于发言者头部同侧角落，双人同框必须写明方位+视觉简称，禁用模糊代词 his/her。无对话格不写 speaking/talking，全页无字不写 Text:。`,
    },
    {
        id: 'gen_4',
        name: '生图 4 | Color & Gutter 色彩与留白',
        enabled: true,
        position: 1,
        depth: 0,
        role: 0,
        content: `色彩与留白规则：
- 全彩模式保持角色固有发色瞳色与连续场景光影，写 full color。
- 黑白模式使用 monochrome, greyscale, screentones，将色相词转成明暗灰阶词。
- 现实页用 white gutters；整页回忆用 black gutters and black margins；关键格可写 The key panel bleeds off the right edge of the page.。`,
    },
    {
        id: 'gen_5',
        name: '生图 5 | 成人向/特殊题材拓展（按需开启）',
        enabled: false,
        position: 1,
        depth: 0,
        role: 0,
        content: `Custom Extension | 独立特殊题材与亲密场景拓展
仅在剧情进入对应情节时生效：保持角色既定物种、年龄段与固定外貌结构，使用1个大主格完整交代双人互动姿态与接触关系 + 紧凑辅助格捕捉微表情、眼神、呼吸感与细节光影。`,
    },
    {
        id: 'gen_6',
        name: '生图 6 | 输出模式（正文同步 / 纯漫画）',
        enabled: true,
        position: 1,
        depth: 0,
        role: 0,
        content: `输出模式协议：
- 正文同步模式：输出“剧情正文 + 至少6页嵌入式 <image>...</image>”，第1页在前1~2段正文后立即插入，随后按节拍均匀穿插。
- 纯漫画模式（若用户要求去掉正文）：严禁输出任何剧情正文与解释文字，仅按顺序连续输出至少6页 <image>...</image>。`,
    },
    {
        id: 'gen_7',
        name: '生图 7 | <image> 分段插槽输出语法',
        enabled: true,
        position: 1,
        depth: 0,
        role: 0,
        content: `[OUTPUT-SYNTAX-SPEC]
每页使用 <image>...</image>，内部只写下列分段文本，不写 JSON，标记独占一行：
<image>
@page
分级、人数词、页面形态（comic / full page comic）、画格数量、布局、留白与全局光影
@non_character
可选整页环境或非人物文字说明
Text: 原文

@panel P1
本格位置、大小、构图、环境
@character C1
boy 或 girl 或 other、本镜头可见的完整外貌衣着、动作表情与气泡说明
Text: 第一句原文

第二句原文
@negative
互斥特征与防误画排除词
@center x,y

@panel P2
...
</image>
注：自动定位可省略 @center；手动定位在 @page 前加 @position manual 并在人物段末写 @center x,y（0~1）。Text: 内严禁写角色名冒号、序号或任何括号引号包裹符号。`,
    },
    {
        id: 'gen_8',
        name: '生图 8 | 底部强约束与防漏图清点',
        enabled: true,
        position: 1,
        depth: 0,
        role: 0,
        content: `结束回复前强制清点：
1. 可见回复内已实际输出至少6条完整闭合的 <image>...</image>（对话密集时主动加页），且正文对白无遗漏。
2. 每页3至5格，版面不重复；有字页 Text: 段数与有字容器1对1一致；无字页不出现空白气泡。
3. 后台固定画风与正负面由插件自动注入，<image> 内不重复堆砌画师串。`,
    },
];

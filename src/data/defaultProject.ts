import type { ComicProject, NaiApiConfig } from '../types/comic';

export const DEFAULT_NAI_CONFIG: NaiApiConfig = {
  token: import.meta.env.VITE_NAI_TOKEN ?? '',
  baseUrl: '/api/nai',
  steps: 28,
  scale: 5,
  sampler: 'k_euler_ancestral',
};

export const DEFAULT_PROJECT: ComicProject = {
  id: 'demo-comic-1',
  title: '放学后的天台（示例漫画）',
  model: 'nai-diffusion-5-full',
  activeStyleId: 'manga-color',
  styles: [
    {
      id: 'manga-color',
      name: '日系彩漫预设',
      artistTags: 'anime coloring, cel shading, clean lineart',
      qualityTags: 'best quality, amazing quality, very aesthetic, absurdres',
      negativeTags: 'lowres, bad anatomy, bad hands, text, error, missing fingers, blurry',
    },
    {
      id: 'manga-bw',
      name: '黑白日漫网点风',
      artistTags: 'monochrome, greyscale, manga, screentones, ink',
      qualityTags: 'best quality, detailed lineart',
      negativeTags: 'color, lowres, bad anatomy, blurry',
    },
  ],
  characters: [
    {
      id: 'char-1',
      name: '小樱',
      shortVisualAlias: 'tall black-haired girl in serafuku',
      baseTags: '1girl, black hair, long hair, straight hair, blue eyes, school uniform, serafuku',
    },
    {
      id: 'char-2',
      name: '白羽',
      shortVisualAlias: 'petite silver-haired twintails girl in cardigan',
      baseTags: '1girl, silver hair, twintails, red eyes, cardigan, school uniform',
    },
  ],
  pages: [
    {
      id: 'page-1',
      title: '第 1 页',
      layout: 'manga-3-row',
      panels: [
        {
          id: 'panel-1',
          title: '第 1 格（起）',
          sceneDescriptionZh: '教室门口，樱花飘落，黑长直少女微笑挥手',
          compiledPrompt: '',
          compiledNegative: '',
          cameraTags: 'upper body, dutch angle',
          characters: [{ characterId: 'char-1', actionTags: 'waving, smile', centerX: 0.5, centerY: 0.5 }],
          bubbles: [{ id: 'b-1', speaker: '小樱', text: '放学啦，一起去天台吧！', x: 0.72, y: 0.18, style: 'normal' }],
          width: 1216,
          height: 832,
        },
        {
          id: 'panel-2',
          title: '第 2 格（承）',
          sceneDescriptionZh: '特写，银发双马尾少女脸红惊讶',
          compiledPrompt: '',
          compiledNegative: '',
          cameraTags: 'close-up, portrait',
          characters: [{ characterId: 'char-2', actionTags: 'blush, surprised', centerX: 0.5, centerY: 0.5 }],
          bubbles: [{ id: 'b-2', speaker: '白羽', text: '诶？！现在吗？', x: 0.28, y: 0.2, style: 'shout' }],
          width: 832,
          height: 1216,
        },
        {
          id: 'panel-3',
          title: '第 3 格（转）',
          sceneDescriptionZh: '雨天突然下雨，两人惊慌，速度线',
          compiledPrompt: '',
          compiledNegative: '',
          cameraTags: 'from above, dynamic angle',
          characters: [
            { characterId: 'char-1', actionTags: 'surprised, looking up', centerX: 0.35, centerY: 0.55 },
            { characterId: 'char-2', actionTags: 'holding bag over head', centerX: 0.68, centerY: 0.55 },
          ],
          bubbles: [{ id: 'b-3', text: '结果刚出门就下起大雨……', x: 0.5, y: 0.15, style: 'narration' }],
          width: 832,
          height: 1216,
        },
        {
          id: 'panel-4',
          title: '第 4 格（合）',
          sceneDescriptionZh: '夜晚星空，两人在走廊下微笑',
          compiledPrompt: '',
          compiledNegative: '',
          cameraTags: 'wide shot, warm lighting',
          characters: [
            { characterId: 'char-1', actionTags: 'smile, sitting', centerX: 0.4, centerY: 0.6 },
            { characterId: 'char-2', actionTags: 'gentle smile, sitting', centerX: 0.62, centerY: 0.6 },
          ],
          bubbles: [{ id: 'b-4', speaker: '小樱', text: '这样也不错呢。', x: 0.65, y: 0.2, style: 'normal' }],
          width: 1216,
          height: 832,
        },
      ],
    },
  ],
};

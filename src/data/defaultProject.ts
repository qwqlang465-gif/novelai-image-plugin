import { DEFAULT_DIRECTOR_CONFIG } from '../services/mangaPresets';
import type { ComicProject, NaiApiConfig } from '../types/comic';

export const DEFAULT_NAI_CONFIG: NaiApiConfig = {
  token: import.meta.env.VITE_NAI_TOKEN ?? '',
  baseUrl: '/api/nai',
  steps: 28,
  scale: 8,
  sampler: 'k_dpmpp_2m_sde',
  noiseSchedule: 'karras',
};

const DOUJIN_ARTIST_AND_QUALITY =
  '0.1::misaka 12003-gou::, 0.3::houtengeki::, 0.4::toma::, 0.3::ebora::, 0.4::himemura saki::, typehatena, 0.5::artist:pumpkinspicelatte::, 0.8::wagashi (dagashiya)::, 0.8::utsusumi kio::, 0.6::modare::, mameojitan, 0.8::artist:shinjiro::, artist:imamura ryou, 0.5::artist:lunch (shin new)::, 0.5::healthyman::, 0.3::nyantcha::, 0.4::ie (raarami)::, 0.5::artist:hiro (dismaless)::, 0.4::nonco::, 0.3::freng::, 0.4::ohisashiburi::, 0.4::ixy::, year 2025, year 2026, very aesthetic, amazing quality, oekaki, crisp fine ink linework, hand-drawn manga illustration, flat color shapes with soft cel shading, delicate warm skin tones, lively character expression, full color';

const DOUJIN_NEGATIVE =
  'lowres, worst quality, bad quality, blurry, jpeg artifacts, scan artifacts, film grain, chromatic aberration, dithering, halftone, screentone, text, logo, watermark, signature, artist name, subtitles, captions, comic panels, split screen, multiple views, collage, duplicate, chibi, bad anatomy, bad proportions, malformed hands, extra fingers, missing fingers, extra limbs, missing limbs, distorted face, asymmetrical eyes, cross-eyed, messy details, unfinished, greyscale, 2.0::shiny skin::, 2.0::oiled::, 2.0::official style::, official art, photorealistic, 3d render, oil painting, nudity, sexual activity';

export const DEFAULT_PROJECT: ComicProject = {
  id: 'demo-comic-1',
  title: '放学后的天台（示例漫画）',
  model: 'nai-diffusion-5-full',
  activeStyleId: 'pokemon-doujin',
  director: DEFAULT_DIRECTOR_CONFIG,
  styles: [
    {
      id: 'pokemon-doujin',
      name: '宝可梦适配画风',
      artistTags: `${DOUJIN_ARTIST_AND_QUALITY}, pokemon (series), pokemon (creature), doujinshi, fanart`,
      qualityTags: '',
      negativeTags: DOUJIN_NEGATIVE,
    },
    {
      id: 'general-doujin',
      name: '通用同人画风',
      artistTags: DOUJIN_ARTIST_AND_QUALITY,
      qualityTags: '',
      negativeTags: DOUJIN_NEGATIVE,
    },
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

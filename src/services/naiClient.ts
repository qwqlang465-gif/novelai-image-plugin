import JSZip from 'jszip';
import type { ComicPanel, CharacterProfile, NaiApiConfig, NaiModelId } from '../types/comic';

export interface NaiGeneratePayload {
  input: string;
  model: NaiModelId;
  action: 'generate';
  parameters: {
    width: number;
    height: number;
    scale: number;
    sampler: string;
    noise_schedule?: string;
    steps: number;
    seed: number;
    n_samples: number;
    ucPreset: number;
    qualityToggle: boolean;
    negative_prompt: string;
    v4_prompt?: {
      caption: {
        base_caption: string;
        char_captions: Array<{
          char_caption: string;
          centers: Array<{ x: number; y: number }>;
        }>;
      };
      use_coords: boolean;
      use_order: boolean;
    };
    v4_negative_prompt?: {
      caption: {
        base_caption: string;
        char_captions: Array<{
          char_caption: string;
          centers: Array<{ x: number; y: number }>;
        }>;
      };
    };
  };
}

/**
 * Builds an NAI API payload from a comic panel, supporting V4/V4.5/V5
 * multi-character positioning when character placements are present.
 */
export function buildNaiPayload(
  panel: ComicPanel,
  characters: CharacterProfile[],
  model: NaiModelId,
  config: NaiApiConfig,
  options?: { useCharCoords?: boolean },
): NaiGeneratePayload {
  const seed = panel.seed ?? Math.floor(Math.random() * 2_147_483_647);
  const isV4Plus = model.startsWith('nai-diffusion-4') || model.startsWith('nai-diffusion-5');
  const useCharCoords = options?.useCharCoords ?? true;

  const charCaptions = useCharCoords
    ? panel.characters
        .map((placement) => {
          const profile = characters.find((c) => c.id === placement.characterId);
          if (!profile) return null;
          const caption = [profile.baseTags, placement.actionTags].filter(Boolean).join(', ');
          return {
            char_caption: caption,
            centers: [{ x: placement.centerX, y: placement.centerY }],
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
    : [];

  const parameters: NaiGeneratePayload['parameters'] = {
    width: panel.width,
    height: panel.height,
    scale: config.scale,
    sampler: config.sampler,
    noise_schedule: config.noiseSchedule,
    steps: config.steps,
    seed,
    n_samples: 1,
    ucPreset: 0,
    qualityToggle: true,
    negative_prompt: panel.compiledNegative,
  };

  if (isV4Plus) {
    parameters.v4_prompt = {
      caption: {
        base_caption: panel.compiledPrompt,
        char_captions: charCaptions,
      },
      use_coords: charCaptions.length > 0,
      use_order: true,
    };
    parameters.v4_negative_prompt = {
      caption: {
        base_caption: panel.compiledNegative,
        char_captions: charCaptions.map(() => ({
          char_caption: '',
          centers: [{ x: 0.5, y: 0.5 }],
        })),
      },
    };
  }

  return {
    input: panel.compiledPrompt,
    model,
    action: 'generate',
    parameters,
  };
}

/**
 * Unpacks the PNG image returned inside NovelAI's ZIP response.
 */
export async function extractPngFromNaiZip(buffer: ArrayBuffer): Promise<string> {
  const zip = await JSZip.loadAsync(buffer);
  const imageEntry = Object.values(zip.files).find(
    (file) => !file.dir && /\.(png|webp|jpg|jpeg)$/i.test(file.name),
  );

  if (!imageEntry) {
    throw new Error('NAI 返回的压缩包中未找到图片文件');
  }

  const base64 = await imageEntry.async('base64');
  const ext = imageEntry.name.split('.').pop()?.toLowerCase() ?? 'png';
  const mime = ext === 'jpg' ? 'jpeg' : ext;
  return `data:image/${mime};base64,${base64}`;
}

/**
 * Calls NovelAI's `/ai/generate-image` endpoint and returns a displayable data URL.
 */
export async function generatePanelImage(
  payload: NaiGeneratePayload,
  config: NaiApiConfig,
): Promise<string> {
  if (!config.token.trim()) {
    throw new Error('请先配置 NovelAI API Token');
  }

  const endpoint = `${config.baseUrl.replace(/\/$/, '')}/ai/generate-image`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.token.trim()}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => response.statusText);
    throw new Error(`NAI 请求失败 (${response.status}): ${errorText}`);
  }

  const buffer = await response.arrayBuffer();
  return extractPngFromNaiZip(buffer);
}

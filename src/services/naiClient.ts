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
 * Builds an NAI API payload from a comic panel, supporting V4+ multi-character
 * positioning when the selected model belongs to the V4/V4.5 family.
 */
export function buildNaiPayload(
  panel: ComicPanel,
  characters: CharacterProfile[],
  model: NaiModelId,
  config: NaiApiConfig,
): NaiGeneratePayload {
  const seed = panel.seed ?? Math.floor(Math.random() * 2_147_483_647);
  const isV4Plus = model.startsWith('nai-diffusion-4');

  const charCaptions = panel.characters
    .map((placement) => {
      const profile = characters.find((c) => c.id === placement.characterId);
      if (!profile) return null;
      const caption = [profile.baseTags, placement.actionTags].filter(Boolean).join(', ');
      return {
        char_caption: caption,
        centers: [{ x: placement.centerX, y: placement.centerY }],
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const parameters: NaiGeneratePayload['parameters'] = {
    width: panel.width,
    height: panel.height,
    scale: config.scale,
    sampler: config.sampler,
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
 * Calls NovelAI's `/ai/generate-image` endpoint (via Vite proxy or custom relay).
 * Note: NAI returns a ZIP binary containing the generated PNG; full ZIP unpacking
 * (e.g. via `jszip`) can be wired here when connecting a live token.
 */
export async function generatePanelImage(
  payload: NaiGeneratePayload,
  config: NaiApiConfig,
): Promise<ArrayBuffer> {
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

  return response.arrayBuffer();
}

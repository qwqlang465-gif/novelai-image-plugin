import type { StylePreset } from '../types/comic';

export interface WorldInfoEntry {
  id: string;
  title: string;
  keys: string[];
  content: string;
  constant: boolean;
  enabled: boolean;
}

export interface ImportedPresetSummary {
  name: string;
  promptCount: number;
  extractedStyles: StylePreset[];
  directorHints: string[];
}

/**
 * Parses a SillyTavern World Info (Lorebook) JSON file into normalized entries.
 */
export function parseWorldInfoJson(raw: unknown): WorldInfoEntry[] {
  if (!raw || typeof raw !== 'object') {
    throw new Error('无效的世界书 JSON 格式');
  }

  const record = raw as Record<string, unknown>;
  const rawEntries = record.entries;
  if (!rawEntries) {
    throw new Error('世界书 JSON 中未找到 entries 字段');
  }

  const list = Array.isArray(rawEntries)
    ? rawEntries
    : Object.values(rawEntries as Record<string, unknown>);

  return list
    .map((item, idx): WorldInfoEntry | null => {
      if (!item || typeof item !== 'object') return null;
      const e = item as Record<string, unknown>;
      const rawKeys = Array.isArray(e.key)
        ? e.key
        : Array.isArray(e.keys)
          ? e.keys
          : typeof e.key === 'string'
            ? e.key.split(',')
            : [];

      const keys = rawKeys
        .map((k) => String(k).trim())
        .filter(Boolean);

      return {
        id: String(e.uid ?? e.id ?? `wi-${idx}`),
        title: String(e.comment || e.name || keys[0] || `条目 ${idx + 1}`),
        keys,
        content: String(e.content ?? '').trim(),
        constant: Boolean(e.constant),
        enabled: !Boolean(e.disable),
      };
    })
    .filter((entry): entry is WorldInfoEntry => entry !== null && entry.content.length > 0);
}

/**
 * Matches enabled World Info entries against scene text (always including constant entries).
 */
export function matchWorldInfoEntries(text: string, entries: WorldInfoEntry[]): WorldInfoEntry[] {
  const lowerText = text.toLowerCase();
  return entries.filter((entry) => {
    if (!entry.enabled) return false;
    if (entry.constant) return true;
    return entry.keys.some((key) => key && lowerText.includes(key.toLowerCase()));
  });
}

/**
 * Extracts reusable style presets and director hints from a SillyTavern preset JSON
 * (such as v1.3.1.json).
 */
export function parseSillyTavernPresetJson(raw: unknown, fileName = '导入预设'): ImportedPresetSummary {
  if (!raw || typeof raw !== 'object') {
    throw new Error('无效的预设 JSON 格式');
  }

  const record = raw as Record<string, unknown>;
  const prompts = Array.isArray(record.prompts) ? record.prompts : [];
  const extractedStyles: StylePreset[] = [];
  const directorHints: string[] = [];

  for (const item of prompts) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    const name = String(p.name ?? p.identifier ?? '');
    const content = String(p.content ?? '').trim();
    if (!content) continue;

    if (name.startsWith('画风-')) {
      extractedStyles.push({
        id: `imported-${String(p.identifier ?? name)}`,
        name: `[导入] ${name}`,
        artistTags: content.replace(/[\r\n]+/g, ' ').trim(),
        qualityTags: '',
        negativeTags: '',
      });
    } else if (
      name.includes('色彩-') ||
      name.includes('分镜-') ||
      name.includes('留白-')
    ) {
      directorHints.push(name);
    }
  }

  return {
    name: fileName,
    promptCount: prompts.length,
    extractedStyles,
    directorHints,
  };
}

import type { PageLayoutId } from '../types/comic';

export interface LayoutSlot {
  gridColumn: string;
  gridRow: string;
  aspectLabel: string;
}

export interface LayoutTemplate {
  id: PageLayoutId;
  name: string;
  columns: number;
  rows: number;
  slots: LayoutSlot[];
}

export const COMIC_LAYOUTS: Record<PageLayoutId, LayoutTemplate> = {
  '4-koma': {
    id: '4-koma',
    name: '经典四格漫画',
    columns: 1,
    rows: 4,
    slots: [
      { gridColumn: '1 / 2', gridRow: '1 / 2', aspectLabel: '16:9 起' },
      { gridColumn: '1 / 2', gridRow: '2 / 3', aspectLabel: '16:9 承' },
      { gridColumn: '1 / 2', gridRow: '3 / 4', aspectLabel: '16:9 转' },
      { gridColumn: '1 / 2', gridRow: '4 / 5', aspectLabel: '16:9 合' },
    ],
  },
  'grid-2x2': {
    id: 'grid-2x2',
    name: '2×2 四格方阵',
    columns: 2,
    rows: 2,
    slots: [
      { gridColumn: '1 / 2', gridRow: '1 / 2', aspectLabel: '1:1' },
      { gridColumn: '2 / 3', gridRow: '1 / 2', aspectLabel: '1:1' },
      { gridColumn: '1 / 2', gridRow: '2 / 3', aspectLabel: '1:1' },
      { gridColumn: '2 / 3', gridRow: '2 / 3', aspectLabel: '1:1' },
    ],
  },
  'manga-3-row': {
    id: 'manga-3-row',
    name: '日漫三行分镜',
    columns: 2,
    rows: 3,
    slots: [
      { gridColumn: '1 / 3', gridRow: '1 / 2', aspectLabel: '宽景主格' },
      { gridColumn: '1 / 2', gridRow: '2 / 3', aspectLabel: '左格' },
      { gridColumn: '2 / 3', gridRow: '2 / 3', aspectLabel: '右格' },
      { gridColumn: '1 / 3', gridRow: '3 / 4', aspectLabel: '收尾大格' },
    ],
  },
  'single-hero': {
    id: 'single-hero',
    name: '单页跨页大图',
    columns: 1,
    rows: 1,
    slots: [{ gridColumn: '1 / 2', gridRow: '1 / 2', aspectLabel: '竖版整页' }],
  },
};

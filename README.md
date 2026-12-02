# NAI Comic Studio

面向 **NovelAI (NAI)** 的漫画 / 分镜生成工作台与插件骨架。

## 核心架构

- `src/types/comic.ts` — 漫画项目、分镜格、角色卡、画风预设、对白气泡的数据模型
- `src/services/naiClient.ts` — NAI 生图 API 客户端（支持 V4 / V4.5 / V5 参数结构与多角色定位预留）
- `src/services/promptCompiler.ts` — 中文分镜描述 → Danbooru / NAI Tag 编译器（支持画风串 + 角色固定词 + 分镜词拼接）
- `src/services/comicLayout.ts` — 漫画拼页与分镜模板（四格、日漫网格等）
- `src/App.tsx` — 工作台 UI 骨架（角色库、分镜编辑器、漫画预览）

## 快速启动

```bash
npm install
npm run dev
```

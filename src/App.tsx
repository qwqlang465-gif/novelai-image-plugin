import { useEffect, useMemo, useState } from 'react';
import { DEFAULT_NAI_CONFIG, DEFAULT_PROJECT } from './data/defaultProject';
import { COMIC_LAYOUTS } from './services/comicLayout';
import {
  COLOR_MODE_PRESETS,
  DIALOGUE_LANG_LABELS,
  GUTTER_PRESETS,
  PACING_PRESETS,
} from './services/mangaPresets';
import { buildNaiPayload, generatePanelImage } from './services/naiClient';
import {
  compilePanelPrompt,
  compileV5ComicPagePrompt,
  validateV5ComicPage,
} from './services/promptCompiler';
import {
  matchWorldInfoEntries,
  parseSillyTavernPresetJson,
  parseWorldInfoJson,
  type WorldInfoEntry,
} from './services/worldInfoParser';
import {
  buildV5SystemPromptPackage,
  parseStoryWithImgTags,
  type ParsedComicBlock,
} from './services/v5SystemPrompts';
import type {
  ComicPanel,
  ComicProject,
  DialogueLanguage,
  MangaColorMode,
  MangaGutterStyle,
  MangaPacingStyle,
  NaiApiConfig,
  NaiModelId,
  OutputMode,
  PageLayoutId,
} from './types/comic';

type CompileMode = 'v5-page' | 'single-panel';

export function App() {
  const [project, setProject] = useState<ComicProject>(DEFAULT_PROJECT);
  const [apiConfig, setApiConfig] = useState<NaiApiConfig>(DEFAULT_NAI_CONFIG);
  const [activePanelIndex, setActivePanelIndex] = useState(0);
  const [compileMode, setCompileMode] = useState<CompileMode>('v5-page');
  const [payloadPreview, setPayloadPreview] = useState<string>('');
  const [pageImageUrl, setPageImageUrl] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [genError, setGenError] = useState<string>('');
  const [worldInfo, setWorldInfo] = useState<WorldInfoEntry[]>([]);
  const [backendReady, setBackendReady] = useState<boolean | null>(null);
  const [importNotice, setImportNotice] = useState<string>('');
  const [rawBatchText, setRawBatchText] = useState<string>('');
  const [batchBlocks, setBatchBlocks] = useState<ParsedComicBlock[]>([]);
  const [showPromptPkg, setShowPromptPkg] = useState(false);
  const [llmConfig, setLlmConfig] = useState({
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: '',
    model: 'deepseek-chat',
    storyInput: '',
  });
  const [isAiDrafting, setIsAiDrafting] = useState(false);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((d: { ok?: boolean }) => setBackendReady(Boolean(d.ok)))
      .catch(() => setBackendReady(false));

    fetch('/api/storage')
      .then((r) => r.json())
      .then((res: { exists?: boolean; data?: { project?: ComicProject; worldInfo?: WorldInfoEntry[] } }) => {
        if (res.exists && res.data?.project) {
          setProject(res.data.project);
        }
        if (res.exists && Array.isArray(res.data?.worldInfo)) {
          setWorldInfo(res.data.worldInfo);
        }
      })
      .catch(() => {});
  }, []);

  const page = project.pages[0];
  const activePanel = page.panels[activePanelIndex] ?? page.panels[0];
  const activeStyle = project.styles.find((s) => s.id === project.activeStyleId);
  const layoutTemplate = COMIC_LAYOUTS[page.layout];

  const matchedWorldInfo = useMemo(() => {
    const pageText = page.panels
      .map((p) => `${p.sceneDescriptionZh} ${p.bubbles.map((b) => b.text).join(' ')}`)
      .join(' ');
    return matchWorldInfoEntries(pageText, worldInfo);
  }, [page, worldInfo]);

  const handleSaveWorkspace = async () => {
    try {
      await fetch('/api/storage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project, worldInfo }),
      });
      setImportNotice('已保存到本地后端 data/workspace.json');
    } catch {
      setImportNotice('保存失败，请确认本地后端已启动');
    }
  };

  const handleImportWorldInfo = async (file: File | undefined) => {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const entries = parseWorldInfoJson(parsed);
      setWorldInfo(entries);
      setImportNotice(`已导入世界书「${file.name}」，共 ${entries.length} 条有效条目`);
    } catch (err) {
      setImportNotice(err instanceof Error ? err.message : '世界书解析失败');
    }
  };

  const handleImportPreset = async (file: File | undefined) => {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const summary = parseSillyTavernPresetJson(parsed, file.name);
      if (summary.extractedStyles.length > 0) {
        setProject((prev) => ({
          ...prev,
          styles: [...prev.styles, ...summary.extractedStyles],
        }));
      }
      setImportNotice(
        `已解析预设「${summary.name}」(${summary.promptCount} 模块，提取 ${summary.extractedStyles.length} 套画风)`,
      );
    } catch (err) {
      setImportNotice(err instanceof Error ? err.message : '预设解析失败');
    }
  };

  const compiledPanel = useMemo(
    () => compilePanelPrompt(activePanel, activeStyle, project.characters),
    [activePanel, activeStyle, project.characters],
  );

  const compiledPage = useMemo(
    () => compileV5ComicPagePrompt(page, activeStyle, project.characters, project.director),
    [page, activeStyle, project.characters, project.director],
  );

  const v5Issues = useMemo(
    () => validateV5ComicPage(page, compiledPage.prompt, compiledPage.textSegments),
    [page, compiledPage],
  );

  const v5PromptPackage = useMemo(
    () => buildV5SystemPromptPackage(project.director, activeStyle, project.characters, matchedWorldInfo),
    [project.director, activeStyle, project.characters, matchedWorldInfo],
  );

  const handleAiDraft = async () => {
    if (!llmConfig.storyInput.trim()) {
      setGenError('请先输入一段剧情或上下文，交给 AI 生成分镜');
      return;
    }
    setGenError('');
    setIsAiDrafting(true);
    try {
      const res = await fetch('/api/llm/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: llmConfig.baseUrl,
          apiKey: llmConfig.apiKey,
          model: llmConfig.model,
          systemPrompt: v5PromptPackage,
          userPrompt: llmConfig.storyInput,
        }),
      });
      const data = (await res.json()) as { content?: string; error?: string };
      if (!res.ok || !data.content) {
        throw new Error(data.error || 'AI 生成分镜失败');
      }
      setRawBatchText(data.content);
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'AI 导演调用失败');
    } finally {
      setIsAiDrafting(false);
    }
  };

  const handleBatchGenerate = async () => {
    const blocks = parseStoryWithImgTags(rawBatchText, project.director.outputMode);
    if (blocks.length === 0) {
      setGenError('未检测到 [nai-page: ...] 或 [img: ...] 内容');
      return;
    }
    setBatchBlocks(blocks);
    setGenError('');
    setIsGenerating(true);

    try {
      const updated = [...blocks];
      for (let i = 0; i < updated.length; i++) {
        const blk = updated[i];
        if (blk.kind === 'prose') continue;

        const fullPrompt = [activeStyle?.artistTags, blk.content, activeStyle?.qualityTags]
          .filter(Boolean)
          .join(', ');

        const payload = buildNaiPayload(
          {
            ...activePanel,
            width: 832,
            height: 1216,
            compiledPrompt: fullPrompt,
            compiledNegative: compiledPage.negative,
          },
          project.characters,
          project.model,
          apiConfig,
          { useCharCoords: false },
        );

        // If AI provided native character slots via [nai-page:], wire them into char_captions
        if (blk.kind === 'nai-page' && blk.slots && blk.slots.length > 0 && payload.parameters.v4_prompt) {
          const charCaptions = blk.slots.map((slot) => {
            const matchedChar = project.characters.find(
              (c) => slot.name && (c.name === slot.name || c.shortVisualAlias === slot.name),
            );
            const caption = [matchedChar?.baseTags, slot.caption].filter(Boolean).join(', ');
            return {
              char_caption: caption,
              centers: [{ x: slot.x, y: slot.y }],
            };
          });
          payload.parameters.v4_prompt.caption.char_captions = charCaptions;
          payload.parameters.v4_prompt.use_coords = true;
          if (payload.parameters.v4_negative_prompt) {
            payload.parameters.v4_negative_prompt.caption.char_captions = charCaptions.map((c) => ({
              char_caption: '',
              centers: c.centers,
            }));
          }
        }

        const url = await generatePanelImage(payload, apiConfig);
        updated[i] = { ...blk, imageUrl: url };
        setBatchBlocks([...updated]);
      }
    } catch (err) {
      setGenError(err instanceof Error ? err.message : '批量生图失败');
    } finally {
      setIsGenerating(false);
    }
  };

  const activeCompiled = compileMode === 'v5-page' ? compiledPage : compiledPanel;

  const updateActivePanel = (patch: Partial<ComicPanel>) => {
    setProject((prev) => ({
      ...prev,
      pages: prev.pages.map((pg, pgIdx) =>
        pgIdx !== 0
          ? pg
          : {
              ...pg,
              panels: pg.panels.map((p, idx) => (idx === activePanelIndex ? { ...p, ...patch } : p)),
            },
      ),
    }));
  };

  const buildCurrentPayload = () => {
    if (compileMode === 'v5-page') {
      const pagePanel: ComicPanel = {
        ...activePanel,
        width: 832,
        height: 1216,
        compiledPrompt: compiledPage.prompt,
        compiledNegative: compiledPage.negative,
      };
      return buildNaiPayload(pagePanel, project.characters, project.model, apiConfig, {
        useCharCoords: false,
      });
    }

    const panelWithCompiled: ComicPanel = {
      ...activePanel,
      compiledPrompt: compiledPanel.prompt,
      compiledNegative: compiledPanel.negative,
    };
    return buildNaiPayload(panelWithCompiled, project.characters, project.model, apiConfig, {
      useCharCoords: true,
    });
  };

  const handlePreviewPayload = () => {
    setPayloadPreview(JSON.stringify(buildCurrentPayload(), null, 2));
  };

  const handleGenerate = async () => {
    setGenError('');
    setIsGenerating(true);
    try {
      const payload = buildCurrentPayload();
      const imageUrl = await generatePanelImage(payload, apiConfig);
      if (compileMode === 'v5-page') {
        setPageImageUrl(imageUrl);
      } else {
        updateActivePanel({ generatedImageUrl: imageUrl });
      }
    } catch (err) {
      setGenError(err instanceof Error ? err.message : '生图失败');
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="studio-shell">
      <header className="studio-header">
        <strong>NAI Comic Studio · 私人漫画插件工作台 (v5.1-r17 引擎)</strong>
        <span style={{ fontSize: 12, color: '#9aa7bd' }}>{project.title}</span>
      </header>

      {/* Left Column: NAI Config, Style Preset, Character Library */}
      <aside className="studio-column">
        <div className="card">
          <h3>NAI 接口与模型</h3>
          <label>
            模型版本
            <select
              value={project.model}
              onChange={(e) => setProject((p) => ({ ...p, model: e.target.value as NaiModelId }))}
            >
              <option value="nai-diffusion-5-full">NAI Diffusion 5 Full</option>
              <option value="nai-diffusion-4-5-full">NAI Diffusion 4.5 Full</option>
              <option value="nai-diffusion-4-5-curated">NAI Diffusion 4.5 Curated</option>
              <option value="nai-diffusion-4-full">NAI Diffusion 4 Full</option>
              <option value="nai-diffusion-3">NAI Diffusion 3</option>
            </select>
          </label>
          <label>
            API Base URL（默认走本地代理防跨域）
            <input
              value={apiConfig.baseUrl}
              onChange={(e) => setApiConfig((c) => ({ ...c, baseUrl: e.target.value }))}
            />
          </label>
          <label>
            NovelAI Token（已自动读取本地 .env.local）
            <input
              type="password"
              placeholder="pst-..."
              value={apiConfig.token}
              onChange={(e) => setApiConfig((c) => ({ ...c, token: e.target.value }))}
            />
          </label>
        </div>

        <div className="card">
          <h3>全局画风 / 画师串预设</h3>
          <select
            value={project.activeStyleId}
            onChange={(e) => setProject((p) => ({ ...p, activeStyleId: e.target.value }))}
          >
            {project.styles.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <div style={{ fontSize: 11, color: '#8f9bb3' }}>{activeStyle?.artistTags}</div>
        </div>

        <div className="card">
          <h3>漫画台预设控制台</h3>
          <label>
            输出模式
            <select
              value={project.director.outputMode}
              onChange={(e) =>
                setProject((p) => ({
                  ...p,
                  director: { ...p.director, outputMode: e.target.value as OutputMode },
                }))
              }
            >
              <option value="story-sync">正文同步输出模式（正文 + 穿插漫画）</option>
              <option value="pure-comic">纯漫画模式（去掉全部正文）</option>
            </select>
          </label>
          <label>
            色彩模式
            <select
              value={project.director.colorMode}
              onChange={(e) =>
                setProject((p) => ({
                  ...p,
                  director: { ...p.director, colorMode: e.target.value as MangaColorMode },
                }))
              }
            >
              {Object.entries(COLOR_MODE_PRESETS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            分镜流派
            <select
              value={project.director.pacing}
              onChange={(e) =>
                setProject((p) => ({
                  ...p,
                  director: { ...p.director, pacing: e.target.value as MangaPacingStyle },
                }))
              }
            >
              {Object.entries(PACING_PRESETS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            留白与出血
            <select
              value={project.director.gutter}
              onChange={(e) =>
                setProject((p) => ({
                  ...p,
                  director: { ...p.director, gutter: e.target.value as MangaGutterStyle },
                }))
              }
            >
              {Object.entries(GUTTER_PRESETS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            对白语言
            <select
              value={project.director.dialogueLanguage}
              onChange={(e) =>
                setProject((p) => ({
                  ...p,
                  director: { ...p.director, dialogueLanguage: e.target.value as DialogueLanguage },
                }))
              }
            >
              {Object.entries(DIALOGUE_LANG_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
          <label style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={project.director.stripAntiComicNegativeInPageMode}
              onChange={(e) =>
                setProject((p) => ({
                  ...p,
                  director: { ...p.director, stripAntiComicNegativeInPageMode: e.target.checked },
                }))
              }
            />
            整页模式自动剔除防分镜/防文字负面词
          </label>
        </div>

        <div className="card">
          <h3>世界书与酒馆预设适配</h3>
          <div style={{ fontSize: 11, color: backendReady ? '#4ade80' : '#f87171' }}>
            独立后端状态：{backendReady === null ? '检测中...' : backendReady ? '已连接 (127.0.0.1:3210)' : '未连接'}
          </div>
          <label>
            导入世界书 JSON (World Info)
            <input
              type="file"
              accept=".json"
              onChange={(e) => handleImportWorldInfo(e.target.files?.[0])}
            />
          </label>
          <label>
            导入酒馆预设 JSON (如 v1.3.1.json)
            <input
              type="file"
              accept=".json"
              onChange={(e) => handleImportPreset(e.target.files?.[0])}
            />
          </label>
          <button className="secondary" onClick={handleSaveWorkspace}>
            保存当前工程与世界书到本地
          </button>
          {importNotice && <div style={{ fontSize: 11, color: '#93c5fd' }}>{importNotice}</div>}
          {worldInfo.length > 0 && (
            <div style={{ fontSize: 11, color: '#8f9bb3' }}>
              已载入 {worldInfo.length} 条世界书 · 本页命中 {matchedWorldInfo.length} 条
              {matchedWorldInfo.length > 0 && (
                <div style={{ color: '#fcd34d', marginTop: 4 }}>
                  命中：{matchedWorldInfo.map((m) => m.title).join('、')}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="card">
          <h3>角色 Visual DNA ({project.characters.length})</h3>
          {project.characters.map((char) => (
            <div key={char.id} style={{ borderTop: '1px solid #262b36', paddingTop: 6 }}>
              <strong style={{ fontSize: 12 }}>{char.name}</strong>
              {char.shortVisualAlias && (
                <div style={{ fontSize: 11, color: '#7dd3fc' }}>简称: {char.shortVisualAlias}</div>
              )}
              <div style={{ fontSize: 11, color: '#8f9bb3' }}>{char.baseTags}</div>
            </div>
          ))}
        </div>
      </aside>

      {/* Center Column: Panel Editor & v5.1-r17 Compiler */}
      <main className="studio-column">
        <div className="panel-tabs">
          {page.panels.map((p, idx) => (
            <button
              key={p.id}
              className={idx === activePanelIndex ? 'active' : 'secondary'}
              onClick={() => setActivePanelIndex(idx)}
            >
              {p.title}
            </button>
          ))}
        </div>

        <div className="card">
          <h3>中文分镜描述 → 自动转 NAI Tag</h3>
          <label>
            中文画面描述（支持中英混输，实时转 Tag）
            <textarea
              value={activePanel.sceneDescriptionZh}
              onChange={(e) => updateActivePanel({ sceneDescriptionZh: e.target.value })}
            />
          </label>
          <label>
            镜头 / 构图 Tag
            <input
              value={activePanel.cameraTags}
              onChange={(e) => updateActivePanel({ cameraTags: e.target.value })}
            />
          </label>
          <label>
            当前格首条对白（留空则为静默格）
            <input
              value={activePanel.bubbles[0]?.text ?? ''}
              placeholder="输入对白（建议 6~18 汉字）"
              onChange={(e) => {
                const text = e.target.value;
                const prev = activePanel.bubbles[0];
                updateActivePanel({
                  bubbles: text
                    ? [
                        prev
                          ? { ...prev, text }
                          : { id: `b-${activePanel.id}`, text, x: 0.5, y: 0.2, style: 'normal' },
                      ]
                    : [],
                });
              }}
            />
          </label>
        </div>

        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3>编译后的最终 NAI 提示词</h3>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                className={compileMode === 'v5-page' ? 'active' : 'secondary'}
                onClick={() => setCompileMode('v5-page')}
              >
                v5.1 整页漫画模式
              </button>
              <button
                className={compileMode === 'single-panel' ? 'active' : 'secondary'}
                onClick={() => setCompileMode('single-panel')}
              >
                单格精绘模式
              </button>
            </div>
          </div>

          {compileMode === 'v5-page' && v5Issues.length > 0 && (
            <div style={{ fontSize: 12, color: '#fbbf24', display: 'flex', flexDirection: 'column', gap: 2 }}>
              {v5Issues.map((issue, i) => (
                <div key={i}>
                  [{issue.level === 'error' ? '错误' : '提示'}] {issue.message}
                </div>
              ))}
            </div>
          )}

          <label>
            正向 Prompt
            <textarea readOnly rows={4} value={activeCompiled.prompt} />
          </label>
          <label>
            负面 Negative Prompt
            <textarea readOnly rows={2} value={activeCompiled.negative} />
          </label>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button onClick={handleGenerate} disabled={isGenerating}>
              {isGenerating ? '正在调用 NAI 生图...' : compileMode === 'v5-page' ? '一键生成整页漫画' : '生成当前分镜'}
            </button>
            <button className="secondary" onClick={handlePreviewPayload}>
              查看 API Payload
            </button>
          </div>

          {genError && <div style={{ color: '#f87171', fontSize: 12 }}>{genError}</div>}
          {payloadPreview && <pre className="payload-preview">{payloadPreview}</pre>}
        </div>

        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3>
              {project.director.outputMode === 'story-sync'
                ? 'AI 导演 · 正文同步输出 & 批量出图'
                : 'AI 导演 · 纯漫画模式（去正文）& 批量出图'}
            </h3>
            <button className="secondary" onClick={() => setShowPromptPkg((v) => !v)}>
              {showPromptPkg ? '收起 v5.1 指令包' : '查看当前模式 v5.1 指令包'}
            </button>
          </div>
          {showPromptPkg && <pre className="payload-preview">{v5PromptPackage}</pre>}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
            <input
              placeholder="LLM Base URL"
              value={llmConfig.baseUrl}
              onChange={(e) => setLlmConfig((c) => ({ ...c, baseUrl: e.target.value }))}
            />
            <input
              placeholder="模型 (如 deepseek-chat)"
              value={llmConfig.model}
              onChange={(e) => setLlmConfig((c) => ({ ...c, model: e.target.value }))}
            />
            <input
              type="password"
              placeholder="LLM API Key"
              value={llmConfig.apiKey}
              onChange={(e) => setLlmConfig((c) => ({ ...c, apiKey: e.target.value }))}
            />
          </div>
          <label>
            输入本轮剧情 / 故事内容（由 AI 自动生成 [nai-page:] 人物插槽与分镜）
            <textarea
              rows={3}
              placeholder="输入剧情描述，点击下方按钮让 AI 自动按照当前漫画台设定和输出模式生成 6+ 页漫画..."
              value={llmConfig.storyInput}
              onChange={(e) => setLlmConfig((c) => ({ ...c, storyInput: e.target.value }))}
            />
          </label>
          <button className="secondary" onClick={handleAiDraft} disabled={isAiDrafting}>
            {isAiDrafting ? 'AI 正在导演分镜中...' : '1. 让 AI 自动生成漫画分镜指令'}
          </button>
          <label>
            AI 输出结果（含 [nai-page:] 人物插槽或 [img:]，也可直接粘贴酒馆生成结果）
            <textarea
              rows={4}
              placeholder="示例：[nai-page: {&quot;base&quot;: &quot;...&quot;, &quot;slots&quot;: [{&quot;name&quot;: &quot;仙子伊布&quot;, &quot;x&quot;: 0.5, &quot;y&quot;: 0.5, &quot;caption&quot;: &quot;...&quot;}], &quot;text&quot;: &quot;...&quot;}]"
              value={rawBatchText}
              onChange={(e) => setRawBatchText(e.target.value)}
            />
          </label>
          <button onClick={handleBatchGenerate} disabled={isGenerating}>
            {isGenerating ? '批量生成漫画中...' : '2. 解析人物插槽并按当前模式批量出图'}
          </button>
        </div>
      </main>

      {/* Right Column: Manga Page Layout / Generated Output Preview */}
      <section className="studio-column">
        <div className="card">
          <h3>漫画拼页排版与出图预览</h3>
          <label>
            页面版式模板
            <select
              value={page.layout}
              onChange={(e) =>
                setProject((prev) => ({
                  ...prev,
                  pages: prev.pages.map((pg, i) =>
                    i === 0 ? { ...pg, layout: e.target.value as PageLayoutId } : pg,
                  ),
                }))
              }
            >
              {Object.values(COMIC_LAYOUTS).map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {batchBlocks.length > 0 ? (
          <div className="card">
            <h3>
              {project.director.outputMode === 'story-sync'
                ? '正文 + 漫画同步阅读流'
                : '纯漫画连看流（已去除正文）'}
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {batchBlocks.map((blk) =>
                blk.kind === 'prose' ? (
                  <p key={blk.id} style={{ margin: 0, fontSize: 13, lineHeight: 1.65, color: '#d7deeb' }}>
                    {blk.content}
                  </p>
                ) : (
                  <div key={blk.id} style={{ border: '1px solid #2a303d', borderRadius: 6, padding: 8 }}>
                    {blk.imageUrl ? (
                      <img src={blk.imageUrl} alt="Comic Page" style={{ width: '100%', borderRadius: 4 }} />
                    ) : (
                      <div style={{ fontSize: 11, color: '#8f9bb3' }}>等待出图：{blk.content.slice(0, 100)}...</div>
                    )}
                  </div>
                ),
              )}
            </div>
          </div>
        ) : compileMode === 'v5-page' && pageImageUrl ? (
          <div className="card">
            <h3>V5 整页漫画生成结果</h3>
            <img src={pageImageUrl} alt="Generated Manga Page" style={{ width: '100%', borderRadius: 6 }} />
          </div>
        ) : (
          <div
            className="comic-canvas"
            style={{
              gridTemplateColumns: `repeat(${layoutTemplate.columns}, 1fr)`,
              gridTemplateRows: `repeat(${layoutTemplate.rows}, minmax(110px, 1fr))`,
            }}
          >
            {layoutTemplate.slots.map((slot, idx) => {
              const panel = page.panels[idx];
              if (!panel) return null;
              return (
                <div
                  key={panel.id}
                  className={`comic-slot ${idx === activePanelIndex ? 'selected' : ''}`}
                  style={{
                    gridColumn: slot.gridColumn,
                    gridRow: slot.gridRow,
                    backgroundImage: panel.generatedImageUrl ? `url(${panel.generatedImageUrl})` : undefined,
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                  }}
                  onClick={() => setActivePanelIndex(idx)}
                >
                  <div style={{ fontSize: 11, fontWeight: 600, background: 'rgba(255,255,255,0.85)', padding: '2px 4px', borderRadius: 4 }}>
                    {panel.title} ({slot.aspectLabel})
                  </div>
                  {!panel.generatedImageUrl && (
                    <div style={{ fontSize: 11, color: '#52525b' }}>{panel.sceneDescriptionZh}</div>
                  )}
                  {panel.bubbles.map((b) => (
                    <div
                      key={b.id}
                      className={`bubble-tag ${b.style}`}
                      style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%` }}
                    >
                      {b.speaker ? `${b.speaker}: ` : ''}
                      {b.text}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export default App;

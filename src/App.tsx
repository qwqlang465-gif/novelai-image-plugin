import { useMemo, useState } from 'react';
import { DEFAULT_NAI_CONFIG, DEFAULT_PROJECT } from './data/defaultProject';
import { COMIC_LAYOUTS } from './services/comicLayout';
import { buildNaiPayload } from './services/naiClient';
import { compilePanelPrompt } from './services/promptCompiler';
import type { ComicPanel, ComicProject, NaiApiConfig, NaiModelId, PageLayoutId } from './types/comic';

export function App() {
  const [project, setProject] = useState<ComicProject>(DEFAULT_PROJECT);
  const [apiConfig, setApiConfig] = useState<NaiApiConfig>(DEFAULT_NAI_CONFIG);
  const [activePanelIndex, setActivePanelIndex] = useState(0);
  const [payloadPreview, setPayloadPreview] = useState<string>('');

  const page = project.pages[0];
  const activePanel = page.panels[activePanelIndex] ?? page.panels[0];
  const activeStyle = project.styles.find((s) => s.id === project.activeStyleId);
  const layoutTemplate = COMIC_LAYOUTS[page.layout];

  const compiled = useMemo(
    () => compilePanelPrompt(activePanel, activeStyle, project.characters),
    [activePanel, activeStyle, project.characters],
  );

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

  const handlePreviewPayload = () => {
    const panelWithCompiled: ComicPanel = {
      ...activePanel,
      compiledPrompt: compiled.prompt,
      compiledNegative: compiled.negative,
    };
    const payload = buildNaiPayload(panelWithCompiled, project.characters, project.model, apiConfig);
    setPayloadPreview(JSON.stringify(payload, null, 2));
  };

  return (
    <div className="studio-shell">
      <header className="studio-header">
        <strong>NAI Comic Studio · 漫画分镜工作台骨架</strong>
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
            NovelAI Token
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
          <h3>角色固定词库 ({project.characters.length})</h3>
          {project.characters.map((char) => (
            <div key={char.id} style={{ borderTop: '1px solid #262b36', paddingTop: 6 }}>
              <strong style={{ fontSize: 12 }}>{char.name}</strong>
              <div style={{ fontSize: 11, color: '#8f9bb3' }}>{char.baseTags}</div>
            </div>
          ))}
        </div>
      </aside>

      {/* Center Column: Panel Editor & Chinese-to-Tag Compiler */}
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
        </div>

        <div className="card">
          <h3>编译后的最终 NAI 提示词</h3>
          <label>
            正向 Prompt（画风 + 镜头 + 角色 + 场景 + 质量）
            <textarea readOnly value={compiled.prompt} />
          </label>
          <label>
            负面 Negative Prompt
            <textarea readOnly value={compiled.negative} />
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={handlePreviewPayload}>生成当前格 API Payload 预览</button>
          </div>
          {payloadPreview && <pre className="payload-preview">{payloadPreview}</pre>}
        </div>
      </main>

      {/* Right Column: Manga Page Layout Preview */}
      <section className="studio-column">
        <div className="card">
          <h3>漫画拼页排版</h3>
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
                style={{ gridColumn: slot.gridColumn, gridRow: slot.gridRow }}
                onClick={() => setActivePanelIndex(idx)}
              >
                <div style={{ fontSize: 11, fontWeight: 600 }}>
                  {panel.title} ({slot.aspectLabel})
                </div>
                <div style={{ fontSize: 11, color: '#52525b' }}>{panel.sceneDescriptionZh}</div>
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
      </section>
    </div>
  );
}

export default App;

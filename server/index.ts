import express, { type ErrorRequestHandler, type Response as ExpressResponse } from 'express';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as fs from 'node:fs';
import * as path from 'node:path';
import JSZip from 'jszip';

function loadEnvToken(rootDir: string): string {
  if (process.env.NAI_TOKEN) return process.env.NAI_TOKEN.trim();
  if (process.env.VITE_NAI_TOKEN) return process.env.VITE_NAI_TOKEN.trim();
  for (const envName of ['.env.local', '.env']) {
    const envPath = path.join(rootDir, envName);
    if (!fs.existsSync(envPath)) continue;
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const match = line.match(/^(?:NAI_TOKEN|VITE_NAI_TOKEN)\s*=\s*(.+)$/);
      if (match) return match[1].trim().replace(/^["']|["']$/g, '');
    }
  }
  return '';
}

export interface BackendOptions {
  rootDir?: string;
  fetchImpl?: typeof fetch;
  tokenProvider?: () => string;
  allowedOrigins?: string[];
}

function upstreamSignal(res: ExpressResponse, timeoutMs: number): AbortSignal {
  const controller = new AbortController();
  const cancel = () => { if (!res.writableEnded) controller.abort(); };
  res.once('close', cancel);
  res.once('finish', () => res.off('close', cancel));
  return AbortSignal.any([controller.signal, AbortSignal.timeout(timeoutMs)]);
}

export function createApp(options: BackendOptions = {}) {
  const rootDir = options.rootDir ?? fileURLToPath(new URL('..', import.meta.url));
  const dataDir = path.join(rootDir, 'data');
  const outputsDir = path.join(dataDir, 'outputs');
  const workspaceFile = path.join(dataDir, 'workspace.json');
  const fetchUpstream = options.fetchImpl ?? fetch;
  const tokenProvider = options.tokenProvider ?? (() => loadEnvToken(rootDir));
  const allowedOrigins = options.allowedOrigins ?? (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  fs.mkdirSync(outputsDir, { recursive: true });
  const app = express();
  app.use((req, res, next) => {
    const origin = req.get('Origin');
    let allowed = !origin;
    if (origin) {
      try {
        const url = new URL(origin);
        allowed = ['http:', 'https:'].includes(url.protocol)
          && (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || allowedOrigins.includes(url.origin));
      } catch { allowed = false; }
    }
    if (!allowed) {
      res.status(403).json({ error: '该酒馆地址尚未允许访问后端，请在 ALLOWED_ORIGINS 中配置完整来源地址' });
      return;
    }
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.vary('Origin');
    }
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') { res.sendStatus(204); return; }
    next();
  });
  app.use(express.json({ limit: '10mb' }));
  app.use('/outputs', express.static(outputsDir));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      hasServerToken: Boolean(tokenProvider()),
      service: 'nai-comic-studio-backend',
    });
  });

  app.get('/api/storage', (_req, res) => {
    if (!fs.existsSync(workspaceFile)) {
      res.json({ exists: false, data: null });
      return;
    }
    try {
      const raw = fs.readFileSync(workspaceFile, 'utf8');
      res.json({ exists: true, data: JSON.parse(raw) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '读取本地存档失败' });
    }
  });

  app.post('/api/storage', (req, res) => {
    try {
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        res.status(400).json({ error: '存档必须是 JSON 对象' });
        return;
      }
      const temporary = `${workspaceFile}.${randomUUID()}.tmp`;
      try {
        fs.writeFileSync(temporary, JSON.stringify(req.body, null, 2), 'utf8');
        fs.renameSync(temporary, workspaceFile);
      } finally {
        if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '保存本地存档失败' });
    }
  });

  app.post('/api/nai/generate', async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      const clientToken = authHeader?.replace(/^Bearer\s+/i, '').trim();
      const token = clientToken || tokenProvider();

      if (!token) {
        res.status(400).json({ error: '未配置 NovelAI Token（请在 .env.local 或界面中填写）' });
        return;
      }

      const { payload, baseUrl } = (req.body ?? {}) as {
        payload: unknown;
        baseUrl?: string;
      };

      if (!payload || typeof payload !== 'object' || !('input' in payload) || typeof payload.input !== 'string') {
        res.status(400).json({ error: '缺少有效生图 payload' });
        return;
      }
      const defaultRoot = (process.env.NAI_BASE_URL || 'https://image.novelai.net').replace(/\/+$/, '');
      const target = new URL(baseUrl || defaultRoot);
      if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password || target.search || target.hash) {
        res.status(400).json({ error: '无效的 NAI Base URL' });
        return;
      }
      const targetRoot = target.href.replace(/\/+$/, '');
      if (!clientToken && targetRoot !== defaultRoot) {
        res.status(400).json({ error: '使用后端密钥时不能从请求中改写 NAI 地址；请在后端设置 NAI_BASE_URL' });
        return;
      }
      const naiRes = await fetchUpstream(`${targetRoot}/ai/generate-image`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
        redirect: 'error',
        signal: upstreamSignal(res, 180000),
      });

      if (!naiRes.ok) {
        const errText = await naiRes.text().catch(() => naiRes.statusText);
        res.status(naiRes.status).json({ error: `NAI 接口报错 (${naiRes.status}): ${errText}` });
        return;
      }

      const arrayBuf = await naiRes.arrayBuffer();
      const zip = await JSZip.loadAsync(arrayBuf);
      const imageEntry = Object.values(zip.files).find(
        (file) => !file.dir && /\.(png|webp|jpg|jpeg)$/i.test(file.name),
      );

      if (!imageEntry) {
        res.status(500).json({ error: 'NAI 返回的压缩包中未找到图片文件' });
        return;
      }

      const ext = imageEntry.name.split('.').pop()?.toLowerCase() ?? 'png';
      const filename = `nai_${randomUUID()}.${ext}`;
      const outPath = path.join(outputsDir, filename);
      const imgBuffer = await imageEntry.async('nodebuffer');
      fs.writeFileSync(outPath, imgBuffer);

      res.json({
        ok: true,
        filename,
        imageUrl: `/outputs/${filename}`,
        imageData: `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${imgBuffer.toString('base64')}`,
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : '生图服务异常' });
    }
  });

  app.post('/api/llm/generate', async (req, res) => {
    try {
      const { baseUrl, apiKey, model, systemPrompt, userPrompt } = (req.body ?? {}) as {
        baseUrl: string;
        apiKey: string;
        model: string;
        systemPrompt: string;
        userPrompt: string;
      };

      if (![baseUrl, apiKey, model].every((value) => typeof value === 'string' && value.trim())) {
        res.status(400).json({ error: '请先填写 LLM Base URL、API Key 与模型名称' });
        return;
      }

      const llmUrl = new URL(baseUrl);
      if (!['http:', 'https:'].includes(llmUrl.protocol) || llmUrl.username || llmUrl.password || llmUrl.search || llmUrl.hash) {
        res.status(400).json({ error: '无效的 LLM Base URL' });
        return;
      }
      const root = llmUrl.href.replace(/\/+$/, '');
      const endpoint = root.endsWith('/chat/completions') ? root : `${root}/chat/completions`;
      const llmRes = await fetchUpstream(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey.trim()}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          temperature: 0.7,
        }),
        redirect: 'error',
        signal: upstreamSignal(res, 120000),
      });

      if (!llmRes.ok) {
        const errText = await llmRes.text().catch(() => llmRes.statusText);
        res.status(llmRes.status).json({ error: `LLM 请求失败 (${llmRes.status}): ${errText}` });
        return;
      }

      const data = (await llmRes.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || !content.trim()) {
        res.status(502).json({ error: 'LLM 未返回有效文本' });
        return;
      }
      res.json({ ok: true, content });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'LLM 调用异常' });
    }
  });

  const jsonError: ErrorRequestHandler = (err, _req, res, _next) => {
    res.status(err.status || 500).json({ error: err.type === 'entity.parse.failed' ? '请求不是有效 JSON' : '后端请求处理失败' });
  };
  app.use(jsonError);
  return app;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3210);
  createApp().listen(port, '127.0.0.1', () => {
    console.log(`[NAI Comic Backend] listening on http://127.0.0.1:${port}`);
  });
}

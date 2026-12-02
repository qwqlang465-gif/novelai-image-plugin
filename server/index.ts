import express from 'express';
import * as fs from 'node:fs';
import * as path from 'node:path';
import JSZip from 'jszip';

const PORT = Number(process.env.PORT || 3210);
const ROOT_DIR = process.cwd();
const DATA_DIR = path.join(ROOT_DIR, 'data');
const OUTPUTS_DIR = path.join(DATA_DIR, 'outputs');
const WORKSPACE_FILE = path.join(DATA_DIR, 'workspace.json');

fs.mkdirSync(OUTPUTS_DIR, { recursive: true });

function loadEnvToken(): string {
  if (process.env.VITE_NAI_TOKEN) return process.env.VITE_NAI_TOKEN.trim();
  for (const envName of ['.env.local', '.env']) {
    const envPath = path.join(ROOT_DIR, envName);
    if (!fs.existsSync(envPath)) continue;
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const match = line.match(/^VITE_NAI_TOKEN\s*=\s*(.+)$/);
      if (match) return match[1].trim().replace(/^["']|["']$/g, '');
    }
  }
  return '';
}

const app = express();
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});
app.use(express.json({ limit: '10mb' }));
app.use('/outputs', express.static(OUTPUTS_DIR));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    hasServerToken: Boolean(loadEnvToken()),
    service: 'nai-comic-studio-backend',
  });
});

app.get('/api/storage', (_req, res) => {
  if (!fs.existsSync(WORKSPACE_FILE)) {
    res.json({ exists: false, data: null });
    return;
  }
  try {
    const raw = fs.readFileSync(WORKSPACE_FILE, 'utf8');
    res.json({ exists: true, data: JSON.parse(raw) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : '读取本地存档失败' });
  }
});

app.post('/api/storage', (req, res) => {
  try {
    fs.writeFileSync(WORKSPACE_FILE, JSON.stringify(req.body, null, 2), 'utf8');
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : '保存本地存档失败' });
  }
});

app.post('/api/nai/generate', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    const clientToken = authHeader?.replace(/^Bearer\s+/i, '').trim();
    const token = clientToken || loadEnvToken();

    if (!token) {
      res.status(400).json({ error: '未配置 NovelAI Token（请在 .env.local 或界面中填写）' });
      return;
    }

    const { payload, baseUrl } = req.body as {
      payload: unknown;
      baseUrl?: string;
    };

    const targetRoot =
      baseUrl && /^https?:\/\//i.test(baseUrl)
        ? baseUrl.replace(/\/$/, '')
        : 'https://image.novelai.net';

    const naiRes = await fetch(`${targetRoot}/ai/generate-image`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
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
    const filename = `nai_${Date.now()}.${ext}`;
    const outPath = path.join(OUTPUTS_DIR, filename);
    const imgBuffer = await imageEntry.async('nodebuffer');
    fs.writeFileSync(outPath, imgBuffer);

    res.json({
      ok: true,
      filename,
      imageUrl: `/outputs/${filename}`,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : '生图服务异常' });
  }
});

app.post('/api/llm/generate', async (req, res) => {
  try {
    const { baseUrl, apiKey, model, systemPrompt, userPrompt } = req.body as {
      baseUrl: string;
      apiKey: string;
      model: string;
      systemPrompt: string;
      userPrompt: string;
    };

    if (!baseUrl || !apiKey || !model) {
      res.status(400).json({ error: '请先填写 LLM Base URL、API Key 与模型名称' });
      return;
    }

    const endpoint = `${baseUrl.replace(/\/$/, '')}/chat/completions`;
    const llmRes = await fetch(endpoint, {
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
    });

    if (!llmRes.ok) {
      const errText = await llmRes.text().catch(() => llmRes.statusText);
      res.status(llmRes.status).json({ error: `LLM 请求失败 (${llmRes.status}): ${errText}` });
      return;
    }

    const data = (await llmRes.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content ?? '';
    res.json({ ok: true, content });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'LLM 调用异常' });
  }
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`[NAI Comic Backend] listening on http://127.0.0.1:${PORT}`);
});

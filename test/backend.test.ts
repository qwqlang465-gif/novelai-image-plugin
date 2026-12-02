import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import JSZip from 'jszip';
import { createApp } from '../server/index.ts';

let server: Server;
let origin: string;
let root: string;
let upstreamCalls = 0;
let upstreamResult: () => Promise<Response>;
let lastEndpoint: string;
let lastBody: Record<string, unknown>;
before(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'qwqlang-backend-'));
    const app = createApp({ rootDir: root, tokenProvider: () => 'synthetic-token', allowedOrigins: ['https://tavern.example'],
        fetchImpl: (async (url, options) => {
            upstreamCalls++;
            lastEndpoint = String(url);
            lastBody = JSON.parse(String(options?.body));
            return upstreamResult();
        }) as typeof fetch });
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    origin = `http://127.0.0.1:${address.port}`;
});
after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    // Only this test's explicitly created temporary directory is removed.
    assert.equal(path.dirname(root), os.tmpdir());
    assert.ok(path.basename(root).startsWith('qwqlang-backend-'));
    await fs.rm(root, { recursive: true, force: true });
});
const post = (route: string, data: unknown, headers = {}) => fetch(`${origin}${route}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(data),
});

test('health reports readiness without returning credentials', async () => {
    const response = await fetch(`${origin}/api/health`);
    const body = await response.json();
    assert.equal(body.hasServerToken, true);
    assert.ok(!JSON.stringify(body).includes('synthetic-token'));
});
test('unknown websites cannot invoke backend with its local token', async () => {
    const before = upstreamCalls;
    const response = await post('/api/nai/generate', { payload: { input: 'cat' } }, { Origin: 'https://untrusted.example' });
    assert.equal(response.status, 403);
    assert.equal(upstreamCalls, before);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
});
test('local and explicitly allowed Tavern origins pass preflight', async () => {
    for (const allowed of ['http://localhost:8000', 'http://127.0.0.1:8000', 'https://tavern.example']) {
        const response = await fetch(`${origin}/api/health`, { method: 'OPTIONS', headers: { Origin: allowed } });
        assert.equal(response.status, 204);
        assert.equal(response.headers.get('Access-Control-Allow-Origin'), allowed);
    }
});
test('workspace JSON round trips through disk', async () => {
    const data = { project: { title: '合成测试项目' }, worldInfo: [] };
    assert.equal((await post('/api/storage', data)).status, 200);
    const result = await (await fetch(`${origin}/api/storage`)).json();
    assert.deepEqual(result, { exists: true, data });
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(root, 'data', 'workspace.json'), 'utf8')), data);
});
test('invalid workspace input leaves previous disk data intact', async () => {
    assert.equal((await post('/api/storage', [])).status, 400);
    const result = await (await fetch(`${origin}/api/storage`)).json();
    assert.equal(result.data.project.title, '合成测试项目');
});
test('malformed JSON gets a JSON error response', async () => {
    const response = await fetch(`${origin}/api/storage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /JSON/);
});
test('client cannot redirect backend-owned token to a different image service', async () => {
    const before = upstreamCalls;
    const response = await post('/api/nai/generate', { payload: { input: 'cat' }, baseUrl: 'https://untrusted.example' });
    assert.equal(response.status, 400);
    assert.equal(upstreamCalls, before);
});
test('missing generation payload is rejected before upstream call', async () => {
    const before = upstreamCalls;
    assert.equal((await post('/api/nai/generate', {})).status, 400);
    assert.equal(upstreamCalls, before);
});
test('NAI zip image persists to disk and returns data for Tavern cache', async () => {
    const zip = new JSZip(); zip.file('image.png', Buffer.from('synthetic-image'));
    const buffer = await zip.generateAsync({ type: 'arraybuffer' });
    upstreamResult = async () => new Response(buffer, { status: 200 });
    const response = await post('/api/nai/generate', { payload: { input: 'cat', action: 'generate' } });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(lastEndpoint, 'https://image.novelai.net/ai/generate-image');
    assert.equal(lastBody.input, 'cat');
    assert.equal(body.imageData, `data:image/png;base64,${Buffer.from('synthetic-image').toString('base64')}`);
    assert.equal(await (await fetch(`${origin}${body.imageUrl}`)).text(), 'synthetic-image');
    assert.equal(await fs.readFile(path.join(root, 'data', 'outputs', body.filename), 'utf8'), 'synthetic-image');
});
test('upstream generation error is preserved and is not cached as an image', async () => {
    const before = await fs.readdir(path.join(root, 'data', 'outputs'));
    upstreamResult = async () => new Response('quota exhausted', { status: 429 });
    const response = await post('/api/nai/generate', { payload: { input: 'cat' } });
    assert.equal(response.status, 429);
    assert.match((await response.json()).error, /quota exhausted/);
    assert.deepEqual(await fs.readdir(path.join(root, 'data', 'outputs')), before);
});
test('full chat completion endpoint is not appended a second time', async () => {
    upstreamResult = async () => Response.json({ choices: [{ message: { content: 'synthetic draft' } }] });
    const response = await post('/api/llm/generate', { baseUrl: 'https://llm.example/v1/chat/completions/', apiKey: 'synthetic', model: 'synthetic', userPrompt: 'draft' });
    assert.equal(response.status, 200);
    assert.equal(lastEndpoint, 'https://llm.example/v1/chat/completions');
});
test('missing LLM text is reported as an upstream failure', async () => {
    upstreamResult = async () => Response.json({ choices: [] });
    const response = await post('/api/llm/generate', { baseUrl: 'https://llm.example/v1', apiKey: 'synthetic', model: 'synthetic' });
    assert.equal(response.status, 502);
});

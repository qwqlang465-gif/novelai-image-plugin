const endpoint = 'https://image.novelai.net/ai/generate-image';

function tokenKey(cfg) {
    return `qwqlang-novelai-key:${cfg.cacheNamespace}`;
}

export function getNaiToken(cfg) {
    try { return localStorage.getItem(tokenKey(cfg)) ?? ''; }
    catch { return ''; }
}

export function setNaiToken(cfg, input) {
    const token = input.trim();
    if (token && /\s/.test(token)) throw new Error('密钥中不能有空格或换行');
    if (token) localStorage.setItem(tokenKey(cfg), token);
    else localStorage.removeItem(tokenKey(cfg));
}

async function unzipImage(buffer) {
    const data = new DataView(buffer);
    const u16 = (offset) => data.getUint16(offset, true);
    const u32 = (offset) => data.getUint32(offset, true);
    let end = buffer.byteLength - 22;
    const minimum = Math.max(0, end - 65535);
    while (end >= minimum && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== buffer.byteLength)) end--;
    if (end < minimum) throw new Error('NovelAI 没有返回有效的 ZIP 图片包');
    let entry = u32(end + 16);
    const decoder = new TextDecoder();
    for (let i = 0; i < u16(end + 10); i++) {
        if (entry + 46 > end || u32(entry) !== 0x02014b50) break;
        const nameLength = u16(entry + 28);
        const next = entry + 46 + nameLength + u16(entry + 30) + u16(entry + 32);
        if (next > end) break;
        const name = decoder.decode(new Uint8Array(buffer, entry + 46, nameLength));
        const extension = /\.(png|webp|jpe?g)$/i.exec(name)?.[1].toLowerCase();
        if (extension) {
            const local = u32(entry + 42);
            const length = u32(entry + 20);
            if (u32(entry + 24) > 32 * 1024 * 1024) throw new Error('NovelAI 返回的单张图片超过 32 MB');
            if (local + 30 > entry || u32(local) !== 0x04034b50) break;
            const start = local + 30 + u16(local + 26) + u16(local + 28);
            if (start + length > entry || !length) break;
            const bytes = new Uint8Array(buffer, start, length);
            const mime = `image/${extension === 'jpg' ? 'jpeg' : extension}`;
            const method = u16(entry + 10);
            if (method === 0) return new Blob([bytes], { type: mime });
            if (method !== 8) throw new Error('NovelAI 返回了不支持的压缩格式');
            const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
            return new Blob([await new Response(stream).arrayBuffer()], { type: mime });
        }
        entry = next;
    }
    throw new Error('NovelAI 返回的 ZIP 中没有可读取的图片');
}

export function imageDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('无法读取生成的图片'));
        reader.readAsDataURL(blob);
    });
}

export async function generateNovelAiImage(payload, token, signal) {
    if (!token) throw new Error('请在漫画出图里填写 NovelAI 密钥');
    const timeout = AbortSignal.timeout(180000);
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let response;
    try {
        response = await fetch(endpoint, {
            method: 'POST', signal: requestSignal, redirect: 'error', credentials: 'omit',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
    } catch (error) {
        if (requestSignal.aborted) throw requestSignal.reason;
        throw new Error('无法连接 NovelAI 官方生图服务，请检查网络');
    }
    if (!response.ok) {
        const detail = await response.text().catch(() => '');
        let message = detail;
        try { const json = JSON.parse(detail); message = json.message || json.error || detail; } catch { /* plain text */ }
        const safe = String(message).replaceAll(token, '[已隐藏]').replace(/Bearer\s+\S+/gi, 'Bearer [已隐藏]').slice(0, 220);
        throw new Error(`NovelAI HTTP ${response.status}${safe ? ` · ${safe}` : ''}`);
    }
    return imageDataUrl(await unzipImage(await response.arrayBuffer()));
}

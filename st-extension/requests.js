export function backendRoot(value) {
    const url = new URL(String(value).trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
        throw new Error('后端地址应为 http(s) 地址，不包含密钥、查询参数或锚点');
    }
    return url.href.replace(/\/+$/, '');
}

export async function fetchJson(url, options = {}, timeoutMs = 180000) {
    const controller = new AbortController();
    const abort = () => controller.abort(options.signal.reason);
    if (options.signal?.aborted) abort();
    else options.signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => controller.abort(new Error('请求超时，请检查后端连接后重试')), timeoutMs);
    try {
        const response = await fetch(url, { ...options, signal: controller.signal });
        const data = await response.json().catch(() => null);
        if (!response.ok) throw new Error(data?.error || `后端请求失败 (${response.status})`);
        if (!data || typeof data !== 'object') throw new Error('后端没有返回 JSON，请检查后端地址和端口');
        return data;
    } finally {
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', abort);
    }
}

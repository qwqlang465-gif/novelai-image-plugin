let database;

function openDatabase() {
    if (!database) {
        database = new Promise((resolve, reject) => {
            if (!globalThis.indexedDB) { reject(new Error('浏览器本地缓存不可用')); return; }
            const request = indexedDB.open('qwqlang-image-cache', 1);
            request.onupgradeneeded = () => request.result.createObjectStore('messages');
            request.onerror = () => reject(new Error('无法打开浏览器图片关联缓存'));
            request.onblocked = () => reject(new Error('图片关联缓存被其他页面占用，请刷新后重试'));
            request.onsuccess = () => {
                request.result.onversionchange = () => { request.result.close(); database = undefined; };
                resolve(request.result);
            };
        }).catch((error) => { database = undefined; throw error; });
    }
    return database;
}

export function messageCacheKey(ctx, cfg, message, id) {
    const chatId = ctx.getCurrentChatId?.() ?? ctx.chatId ?? '';
    const owner = ctx.groupId !== undefined && ctx.groupId !== null
        ? ['group', ctx.groupId]
        : ['character', ctx.characters?.[ctx.characterId]?.avatar ?? ctx.characterId ?? ''];
    return JSON.stringify([cfg.cacheNamespace, owner, chatId, id, message.send_date ?? '']);
}

export async function readImageCache(key) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction('messages', 'readonly');
        const request = transaction.objectStore('messages').get(key);
        let result;
        request.onsuccess = () => { result = request.result; };
        transaction.oncomplete = () => resolve(result);
        transaction.onerror = transaction.onabort = () => reject(new Error('读取图片关联缓存失败'));
    });
}

export async function writeImageCache(key, value) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction('messages', 'readwrite');
        const store = transaction.objectStore('messages');
        const previous = store.get(key);
        previous.onsuccess = () => {
            const pages = value.pages.filter(Boolean);
            // Keep earlier swipe/continuation blocks even when the host failed to
            // persist that reply's metadata. New copies supersede old URLs.
            const older = (previous.result?.pages || []).filter((old) => old?.block
                && !pages.some((page) => page.block === old.block));
            store.put({ source: value.source, pages: [...pages, ...older] }, key);
        };
        // Only transaction completion proves data was committed, not put success.
        transaction.oncomplete = () => resolve();
        transaction.onerror = transaction.onabort = () => reject(new Error('图片关联备份失败，请检查浏览器存储空间后重试保存'));
    });
}

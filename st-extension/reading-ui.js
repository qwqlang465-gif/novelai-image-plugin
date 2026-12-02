let comicViewer;

function button(label) {
    const element = document.createElement('button');
    element.className = 'menu_button';
    element.type = 'button';
    element.textContent = label;
    return element;
}

export function appendRequestPreview(card, buildPayload, randomSeed) {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = '查看生图参数';
    details.className = 'qwqlang-request-preview';
    details.append(summary);
    details.addEventListener('toggle', () => {
        if (!details.open || details.children.length > 1) return;
        let payload;
        try { payload = buildPayload(); }
        catch (error) {
            const notice = document.createElement('p');
            notice.textContent = error.message;
            details.append(notice);
            return;
        }
        if (randomSeed) payload.parameters.seed = '随机（生成时决定）';
        const text = document.createElement('textarea');
        text.setAttribute('aria-label', 'NovelAI 请求参数');
        text.readOnly = true;
        text.rows = 8;
        text.value = JSON.stringify(payload, null, 2);
        const copy = button('复制参数');
        const status = document.createElement('span');
        status.setAttribute('role', 'status');
        copy.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(text.value);
                status.textContent = '已复制';
            } catch {
                text.focus();
                text.select();
                status.textContent = '已选中，可手动复制';
            }
        });
        details.append(text, copy, status);
    });
    card.append(details);
}

export function closeComicViewer() {
    comicViewer?.close();
}

export function openComicViewer(trigger) {
    const strip = trigger.closest('.nai-comic-strip');
    const pages = [...strip.querySelectorAll('img[data-comic-page]')];
    let index = pages.indexOf(trigger.querySelector('img'));
    if (index < 0) return;

    closeComicViewer();
    const viewer = document.createElement('dialog');
    comicViewer = viewer;
    viewer.className = 'qwqlang-comic-viewer';
    viewer.setAttribute('aria-label', '漫画预览');

    const toolbar = document.createElement('div');
    toolbar.className = 'qwqlang-viewer-toolbar';
    const previous = button('上一页');
    const next = button('下一页');
    const dismiss = button('关闭');
    const status = document.createElement('span');
    status.setAttribute('aria-live', 'polite');
    toolbar.append(previous, status, next, dismiss);
    const image = document.createElement('img');
    viewer.append(toolbar, image);

    function selectPage(nextIndex) {
        if (nextIndex < 0 || nextIndex >= pages.length) return;
        index = nextIndex;
        const page = pages[index];
        image.src = page.src;
        image.alt = page.alt;
        status.textContent = `第 ${index + 1} / ${pages.length} 页`;
        previous.disabled = index === 0;
        next.disabled = index === pages.length - 1;
    }

    previous.addEventListener('click', () => selectPage(index - 1));
    next.addEventListener('click', () => selectPage(index + 1));
    dismiss.addEventListener('click', () => viewer.close());
    viewer.addEventListener('keydown', (event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        event.stopPropagation();
        selectPage(index + (event.key === 'ArrowLeft' ? -1 : 1));
    });
    viewer.addEventListener('close', () => {
        viewer.remove();
        if (comicViewer === viewer) {
            comicViewer = undefined;
            if (trigger.isConnected) trigger.focus();
        }
    }, { once: true });

    document.body.appendChild(viewer);
    selectPage(index);
    viewer.showModal();
    dismiss.focus();
}

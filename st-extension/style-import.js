const stylePrefix = /^(?:🎨\s*[丨|]\s*)?(?:画风|画师串)\s*[-－—]\s*/u;
const negativeHeader = /(?:^|\n)[ \t]*(?:\[(?:负面|NEGATIVE|UC)\]|(?:负面|NEGATIVE)[：:])[ \t]*/i;
const positiveHeader = /^(?:\[(?:正面|POSITIVE)\]|(?:正面|POSITIVE)[：:])\s*/i;

export function readPresetStyles(preset) {
    if (!Array.isArray(preset?.prompts)) return [];
    return preset.prompts.flatMap((prompt) => {
        if (typeof prompt?.name !== 'string' || typeof prompt.content !== 'string') return [];
        const label = prompt.name.trim();
        if (!stylePrefix.test(label)) return [];
        const name = label.replace(stylePrefix, '').trim();
        const content = prompt.content.replace(/\{\{\/\*[\s\S]*?\*\/\}\}/g, '').trim();
        const marker = negativeHeader.exec(content);
        const positive = (marker ? content.slice(0, marker.index) : content).trim().replace(positiveHeader, '').trim();
        const negative = marker ? content.slice(marker.index + marker[0].length).trim() : '';
        return name && (positive || negative) ? [{ name, positive, negative }] : [];
    });
}

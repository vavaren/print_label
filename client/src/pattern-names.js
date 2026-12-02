const ARTICLE_GROUP_PATTERN = /^06\d{2}$/;
const PATTERN_MARKER = /^(.+?)\s+metervara\b/i;

export function getPatternNames(headers, rows) {
    const nameIndex = headers.findIndex(
        (header) => String(header).trim() === 'Benämning',
    );
    const groupIndex = headers.findIndex(
        (header) => String(header).trim() === 'Artikelgrupp',
    );
    if (nameIndex === -1 || groupIndex === -1) {
        return [];
    }

    const patterns = new Map();
    for (const row of rows) {
        const group = String(row[groupIndex] ?? '').trim();
        if (!ARTICLE_GROUP_PATTERN.test(group)) {
            continue;
        }

        const articleName = String(row[nameIndex] ?? '').trim();
        const match = articleName.match(PATTERN_MARKER);
        const patternName = match?.[1]?.trim();
        if (patternName) {
            const key = patternName.toLocaleLowerCase('sv-SE');
            if (!patterns.has(key)) {
                patterns.set(key, patternName);
            }
        }
    }

    return [...patterns.values()].sort(
        (a, b) => b.length - a.length || a.localeCompare(b, 'sv-SE'),
    );
}

export function normalizeLabelName(name, patternNames) {
    const original = String(name ?? '');
    const normalized = original.toLocaleLowerCase('sv-SE');
    const pattern = patternNames.find((candidate) =>
        normalized.startsWith(candidate.toLocaleLowerCase('sv-SE')),
    );
    if (!pattern) {
        return original;
    }

    const actualPattern = original.slice(0, pattern.length);
    const remainder = original.slice(pattern.length).trim();
    if (!remainder) {
        return original;
    }

    const words = remainder.split(/\s+/);
    words.splice(Math.min(1, words.length), 0, actualPattern);
    const result = words.join(' ');
    return result.charAt(0).toLocaleUpperCase('sv-SE') + result.slice(1);
}

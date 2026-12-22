import he from 'he';

// Convert Quill HTML to ordered DYMO text runs.
export function parseHTMLToXML(html) {
    const runs = [];
    const tags = [];
    const tokens = html.match(/<[^>]*>|[^<]+/g) || [];
    let pendingNewline = false;

    function append(text) {
        const style = ['strong', 'em', 'u', 's'].map(tag => tags.includes(tag));
        const previous = runs.at(-1);
        if (previous && (!text.trim() || previous.style.every((value, index) => value === style[index]))) {
            previous.text += text;
        } else if (previous && !previous.text.trim()) {
            previous.text += text;
            previous.style = style;
        } else {
            runs.push({ text, style });
        }
    }

    for (const token of tokens) {
        if (pendingNewline) {
            if (runs.length) {
                runs.at(-1).text += '\n';
            } else {
                append('\n');
            }
            pendingNewline = false;
        }

        if (!token.startsWith('<')) {
            append(he.decode(token));
            continue;
        }

        const tag = token.match(/^<\/?([a-z]+)\b/i)?.[1]?.toLowerCase();
        if (token.startsWith('</')) {
            if (tag === 'p') {
                pendingNewline = true;
            } else {
                const index = tags.lastIndexOf(tag);
                if (index !== -1) tags.splice(index, 1);
            }
        } else if (['strong', 'em', 'u', 's'].includes(tag)) {
            tags.push(tag);
        }
    }

    return {
        xml: runs.map(({ text, style }) => createXMLElement(text, style)).join(''),
        alignment: html.includes('ql-align-center') ? 'Center'
            : html.includes('ql-align-right') ? 'Right' : 'Left',
    };
}

function createXMLElement(text, [bold, italic, underline, strikeout]) {
    const flag = value => value ? 'True' : 'False';
    const content = text.trim() ? he.escape(text) : `<![CDATA[${text}]]>`;
    return `<Element>
    <String xml:space="preserve">${content}</String>
    <Attributes>
        <Font Family="Arial" Size="12" Bold="${flag(bold)}" Italic="${flag(italic)}" Underline="${flag(underline)}" Strikeout="${flag(strikeout)}" />
        <ForeColor Alpha="255" Red="0" Green="0" Blue="0" HueScale="100" />
    </Attributes>
</Element>`;
}

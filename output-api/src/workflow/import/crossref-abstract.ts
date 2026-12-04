import { xml2js, type Element } from 'xml-js';

const XML_MARKUP = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<\/?([a-z_][\w.:-]*)(?=[\s/>])(?:[^<>"']|"[^"]*"|'[^']*')*>/gi;
const BLOCK_ELEMENT = /(?:^|:)(?:abstract|title|sec|p|list-item|break|br)$/i;

function readText(node: Element): string {
    if (node.type === 'text') return String(node.text ?? '');
    if (node.type === 'cdata') return node.cdata ?? '';

    const text = node.elements?.map(readText).join('') ?? '';
    return BLOCK_ELEMENT.test(node.name ?? '') ? ' ' + text + ' ' : text;
}

export function getCrossrefAbstractText(abstract: string | null | undefined): string | null | undefined {
    if (typeof abstract !== 'string' || abstract.search(XML_MARKUP) === -1) return abstract;

    let text: string;
    try {
        const document = xml2js('<fragment>' + abstract + '</fragment>', { captureSpacesBetweenElements: true }) as Element;
        text = readText(document);
    } catch {
        // Some publisher fragments contain unescaped characters such as ampersands.
        text = abstract.replace(XML_MARKUP, (_markup, name: string | undefined) =>
            name && BLOCK_ELEMENT.test(name) ? ' ' : '',
        );
    }

    return text.replace(/\s+/g, ' ').trim();
}

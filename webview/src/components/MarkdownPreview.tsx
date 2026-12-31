import { useEffect, useState } from 'react';

const allowedTags = new Set([
    'a', 'blockquote', 'br', 'code', 'del', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'hr', 'li', 'ol', 'p', 'pre', 'strong', 'table', 'tbody', 'td', 'th', 'thead', 'tr', 'ul'
]);
const blockedTags = new Set(['audio', 'button', 'embed', 'form', 'iframe', 'input', 'math', 'object', 'script', 'style', 'svg', 'video']);
const voidTags = new Set(['br', 'hr']);

function escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (character) => {
        switch (character) {
            case '&': return '&amp;';
            case '<': return '&lt;';
            case '>': return '&gt;';
            case '"': return '&quot;';
            default: return '&#39;';
        }
    });
}

function safeHref(value: string): string | undefined {
    const href = value.trim();
    if (/^(https?:\/\/|mailto:|#|\.\/|\.\.\/|\/(?!\/))/i.test(href)) return href;
    return undefined;
}

function renderSafeNode(node: Node): string {
    if (node.nodeType === Node.TEXT_NODE) return escapeHtml(node.textContent ?? '');
    if (!(node instanceof Element)) return '';

    const tag = node.tagName.toLowerCase();
    if (blockedTags.has(tag)) return '';

    const children = Array.from(node.childNodes, renderSafeNode).join('');
    if (!allowedTags.has(tag)) return children;
    if (voidTags.has(tag)) return `<${tag}>`;

    const href = tag === 'a' ? safeHref(node.getAttribute('href') ?? '') : undefined;
    const attributes = href ? ` href="${escapeHtml(href)}" rel="noreferrer"` : '';
    return `<${tag}${attributes}>${children}</${tag}>`;
}

function renderMarkdown(markdown: string, parser: { parse: (source: string, options: { async: false; gfm: boolean; breaks: boolean }) => string }): string {
    const parsed = parser.parse(markdown, { async: false, gfm: true, breaks: false });
    const document = new DOMParser().parseFromString(parsed, 'text/html');
    return Array.from(document.body.childNodes, renderSafeNode).join('');
}

export function MarkdownPreview({ markdown }: { markdown: string }) {
    const [html, setHtml] = useState('');
    useEffect(() => {
        let active = true;
        void import('marked').then(({ marked }) => {
            if (active) setHtml(renderMarkdown(markdown, marked));
        });
        return () => { active = false; };
    }, [markdown]);
    return <div className="pr-preview markdown-preview" dangerouslySetInnerHTML={{ __html: html }} />;
}

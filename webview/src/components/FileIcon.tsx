import { createContext, useContext } from 'react';

export const FileTheme = createContext<Record<string, string>>({});

function getFileIconClass(path: string): string {
    const extension = path.split('/').at(-1)?.split('.').at(-1)?.toLowerCase() ?? '';
    if (['ts', 'tsx', 'java', 'class', 'kt', 'kts', 'cs', 'cpp', 'cc', 'h', 'hpp', 'rs', 'go'].includes(extension)) return 'codicon-symbol-class';
    if (['js', 'jsx', 'mjs', 'cjs', 'vue', 'svelte', 'py', 'rb', 'php', 'sh'].includes(extension)) return 'codicon-file-code';
    if (['css', 'scss', 'sass', 'less'].includes(extension)) return 'codicon-symbol-color';
    if (['json', 'jsonc'].includes(extension)) return 'codicon-json';
    if (['html', 'htm', 'xml', 'svg'].includes(extension)) return 'codicon-code';
    if (['md', 'mdx', 'txt', 'rst'].includes(extension)) return 'codicon-file-text';
    if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico'].includes(extension)) return 'codicon-file-media';
    if (extension === 'pdf') return 'codicon-file-pdf';
    if (['zip', 'gz', 'tar', '7z'].includes(extension)) return 'codicon-file-zip';
    return 'codicon-file';
}

function getSafeThemeIcon(value: string | undefined): string | undefined {
    if (!value || !/^data:image\/(?:png|gif|jpeg|webp|svg\+xml);base64,[a-z\d+/]+={0,2}$/i.test(value)) return undefined;
    return value;
}

export function FileIcon({ path, icons }: { path: string; icons?: Record<string, string> }) {
    const theme = useContext(FileTheme);
    const fileThemeIcons = icons ?? theme;
    const filename = path.split('/').at(-1) ?? path;
    const extension = filename.includes('.') ? filename.split('.').at(-1)!.toLowerCase() : '';
    const themedIcon = getSafeThemeIcon(fileThemeIcons[`name:${filename.toLowerCase()}`] ?? fileThemeIcons[`ext:${extension}`]);

    return themedIcon ? <img className="file-card__theme-icon" src={themedIcon} alt="" aria-hidden="true" /> : <i className={`codicon ${getFileIconClass(path)}`} aria-hidden="true" />;
}

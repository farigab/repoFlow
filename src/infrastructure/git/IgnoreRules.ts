import * as path from 'node:path';
import * as fs from 'node:fs/promises';

function literal(value: string) {
  return value.replace(/[\\*?[\] ]/g, '\\$&');
}

export function ignoreChoices(file: string, directory: boolean) {
  if (!file || /[\0\r\n]/.test(file) || file.split('/').some(part => !part || ['.', '..', '.git'].includes(part.toLowerCase()))) {
    throw new Error('Select a file or folder inside the repository.');
  }
  const choices = [{ label: directory ? 'Ignore this folder' : 'Ignore this file', description: '/' + literal(file) + (directory ? '/' : '') }];
  if (!directory) {
    const parent = path.posix.dirname(file);
    if (parent !== '.') choices.push({ label: 'Ignore containing folder', description: '/' + literal(parent) + '/' });
    const extension = path.posix.extname(file);
    if (extension.length > 1) choices.push({ label: 'Ignore this extension everywhere', description: '*' + literal(extension) });
  }
  return choices;
}

export async function readIgnore(root: string) {
  const target = path.join(root, '.gitignore');
  const stats = await fs.lstat(target).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!stats) return undefined;
  if (!stats.isFile()) throw new Error('The repository .gitignore must be a regular file.');
  const text = await fs.readFile(target, 'utf8');
  if (text.includes('\0')) throw new Error('Open .gitignore and check its encoding.');
  return text;
}

export async function appendIgnore(root: string, rule: string, previous: string | undefined) {
  if (!rule || /[\0\r\n]/.test(rule)) throw new Error('Invalid ignore pattern.');
  const text = await readIgnore(root);
  if (text !== previous) throw new Error('.gitignore changed. Review the latest rules and try again.');
  if (text?.replace(/^\uFEFF/, '').split(/\r?\n/).includes(rule)) return false;
  const eol = text?.includes('\r\n') ? '\r\n' : '\n';
  const separator = text && !text.endsWith('\n') ? eol : '';
  await fs.appendFile(path.join(root, '.gitignore'), separator + rule + eol, { flag: text === undefined ? 'wx' : 'a' });
  return true;
}

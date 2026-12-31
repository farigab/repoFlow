import { watch, type FSWatcher } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';

// Watch the directory because Git replaces HEAD by renaming HEAD.lock.
export async function monitorHead(root: string, notify: () => void) {
  const marker = join(root, '.git');
  let directory = marker;
  if ((await stat(marker)).isFile()) {
    const pointer = /^gitdir: (.+)$/m.exec(await readFile(marker, 'utf8'));
    if (!pointer) throw new Error('Invalid worktree pointer.');
    directory = resolve(root, pointer[1].trim());
  }
  const read = async () => (await readFile(join(directory, 'HEAD'), 'utf8')).trim();
  let previous = await read();
  let generation = 0;
  let closed = false;
  let watcher: FSWatcher | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = async () => {
    const id = ++generation;
    const next = await read().catch(() => undefined);
    if (!closed && id === generation && next && next !== previous) {
      previous = next;
      notify();
    }
  };
  try {
    watcher = watch(directory, { persistent: false }, (_, name) => {
      if (closed || (name && name !== 'HEAD')) return;
      clearTimeout(timer);
      timer = setTimeout(() => void check(), 75);
    });
    watcher.on('error', () => watcher?.close());
  } catch { /* Focus and terminal events still check HEAD on unsupported filesystems. */ }
  return {
    check,
    dispose() { closed = true; clearTimeout(timer); watcher?.close(); }
  };
}

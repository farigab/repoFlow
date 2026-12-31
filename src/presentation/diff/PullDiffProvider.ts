import * as vscode from 'vscode';
import type { GitHubRemote, ReviewThread } from '../../shared/protocol';
import { ReviewEditor, type DiffInput } from './ReviewEditor';

const hash = /^[a-f0-9]{40}$/;
const limit = 5 * 1024 * 1024;

async function readText(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '';
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) return text + decoder.decode();
      size += chunk.value.length;
      if (size > limit) throw new Error('This file exceeds the 5 MB text diff limit.');
      if (chunk.value.includes(0)) throw new Error('Binary files cannot be displayed as text.');
      text += decoder.decode(chunk.value, { stream: true });
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    if (error instanceof TypeError) throw new Error('This file is not UTF-8 text.');
    throw error;
  }
}

export class PullDiffProvider implements vscode.TextDocumentContentProvider {
  readonly editor = new ReviewEditor();
  readonly scheme = 'repoflow-pr';
  private readonly documents = new Map<string, string>();
  private readonly bases = new Map<string, string>();

  clear() {
    this.editor.clear();
    this.documents.clear();
    this.bases.clear();
  }

  release(uri: vscode.Uri) {
    this.editor.release(uri);
    if (uri.scheme === this.scheme) this.documents.delete(uri.toString());
  }

  provideTextDocumentContent(uri: vscode.Uri) {
    return this.documents.get(uri.toString());
  }

  async open(repo: GitHubRemote, input: DiffInput, patch: string, threads: ReviewThread[],
    get: (path: string, raw?: boolean) => Promise<Response>, signal: AbortSignal) {
    const { slug } = repo;
    const { base, head, file } = input;
    const oldPath = file.previous_filename ?? file.filename;
    if (!hash.test(base) || (head !== undefined && !hash.test(head)) || !hash.test(file.sha)
      || [oldPath, file.filename].some(path => path.split('/').some(part => !part || part === '.' || part === '..'))) {
      throw new Error('Invalid file revision.');
    }
    let before = base;
    if (head && file.status !== 'added') {
      const key = slug + '/' + base + '...' + head;
      const cached = this.bases.get(key);
      if (cached) before = cached;
      else {
        const comparison = await (await get('/compare/' + base + '...' + head + '?per_page=1')).json() as { merge_base_commit: { sha: string } };
        before = comparison.merge_base_commit.sha;
        if (!hash.test(before)) throw new Error('Missing merge base.');
        signal.throwIfAborted();
        this.bases.set(key, before);
      }
    }
    const mime = (path: string) => ({
      png: 'png', jpg: 'jpeg', jpeg: 'jpeg', gif: 'gif', webp: 'webp', bmp: 'bmp', svg: 'svg+xml', avif: 'avif'
    } as Record<string, string>)[path.split('.').pop()?.toLowerCase() ?? ''];
    const image = input.image || (!!mime(file.filename) && !/\.svg$/i.test(file.filename));
    const decode = async (response: Response, path: string) => {
      if (!image) return readText(response);
      const type = mime(path);
      if (typeof type !== 'string') throw new Error('Unsupported image format.');
      const reader = response.body?.getReader();
      if (!reader) throw new Error('No image data returned.');
      const chunks: Uint8Array[] = [];
      let size = 0;
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.length;
        if (size > 10 * 1024 * 1024) {
          await reader.cancel();
          throw new Error('Image exceeds the 10 MB preview limit.');
        }
        chunks.push(chunk.value);
      }
      const bytes = Buffer.concat(chunks);
      return 'data:image/' + type + ';base64,' + bytes.toString('base64');
    };
    const [left, right] = await Promise.all([
      file.status === 'added' ? '' : get('/contents/' + oldPath.split('/').map(encodeURIComponent).join('/') + '?ref=' + before, true).then(response => decode(response, oldPath)),
      file.status === 'removed' ? '' : get('/git/blobs/' + file.sha, true).then(response => decode(response, file.filename))
    ]);
    signal.throwIfAborted();
    if (image) {
      const panel = vscode.window.createWebviewPanel('repoFlow.imageDiff', file.filename + ' · PR images', vscode.ViewColumn.Active,
        { enableScripts: false, localResourceRoots: [] });
      this.editor.images.set(panel, { repo, input });
      panel.onDidDispose(() => this.editor.images.delete(panel));
      const side = (name: string, data: string) => '<section><h2>' + name + '</h2>' +
        (data ? '<img alt="' + name + '" src="' + data + '">' : '<p>No image</p>') + '</section>';
      panel.webview.html = `<!doctype html><html lang="en"><head>
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
        <style>body{display:grid;grid-template-columns:1fr 1fr;gap:16px;padding:16px}section{min-width:0;text-align:center}
        h2{font-size:14px;font-weight:500}img{max-width:100%;max-height:85vh;object-fit:contain;background:repeating-conic-gradient(#8883 0 25%,transparent 0 50%) 0/16px 16px}
        @media(max-width:560px){body{grid-template-columns:1fr}}</style></head>
        <body>${side('Before', left)}${side('After', right)}</body></html>`;
      return;
    }
    // The SVG image editor reads through a file system provider. These virtual
    // documents expose text only, so select the XML editor for SVG revisions.
    const uri = (path: string, revision: string) => vscode.Uri.from({
      scheme: this.scheme,
      path: '/' + slug + '/' + (/\.svg$/i.test(path) ? path + '.xml' : path),
      query: revision + '&pr=' + (input.number ?? 0) + '&head=' + (head ?? file.sha) + '&path=' + encodeURIComponent(path)
    });
    const original = uri(oldPath, 'base=' + before + '&status=' + file.status);
    const modified = uri(file.filename, 'blob=' + file.sha + '&status=' + file.status);
    this.editor.bind(original, repo, input, 'LEFT', patch, threads);
    this.editor.bind(modified, repo, input, 'RIGHT', patch, threads);
    this.documents.set(original.toString(), left);
    this.documents.set(modified.toString(), right);
    try {
      await vscode.commands.executeCommand('vscode.diff', original, modified,
        file.filename.split('/').at(-1) + ' · ' + slug + ' (PR changes)', { preview: false });
    } catch {
      this.release(original);
      this.release(modified);
      throw new Error('VS Code could not open the diff editor.');
    }
  }
}

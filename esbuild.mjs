import { build } from 'esbuild';
import { copyFile, mkdir, readdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const watch = process.argv.includes('--watch');
const root = path.dirname(fileURLToPath(import.meta.url));
const fromRoot = (relativePath) => path.join(root, relativePath).replaceAll('\\', '/');

// The webview embeds the fonts and icons, so ship their notices with the bundle.
await mkdir(fromRoot('dist/licenses'), { recursive: true });
for (const pkg of ['@fontsource-variable/inter', '@fontsource/jetbrains-mono', 'lucide-react', 'marked']) {
  await copyFile(fromRoot(`node_modules/${pkg}/LICENSE`), fromRoot(`dist/licenses/${path.basename(pkg)}.txt`));
}

const sharedOptions = {
  bundle: true,
  target: 'es2022',
  sourcemap: watch,
  minify: !watch,
  logLevel: 'info',
  legalComments: 'none',
  absWorkingDir: root
};

watch
  ? await build({
    ...sharedOptions,
    entryPoints: [fromRoot('src/extension.ts')],
    outfile: fromRoot('dist/extension.js'),
    platform: 'node',
    format: 'cjs',
    external: ['vscode'],
    watch: {
      onRebuild(error) {
        if (error) {
          console.error('[extension] rebuild failed', error);
          return;
        }

        console.log('[extension] rebuild complete');
      }
    }
  })
  : await build({
    ...sharedOptions,
    entryPoints: [fromRoot('src/extension.ts')],
    outfile: fromRoot('dist/extension.js'),
    platform: 'node',
    format: 'cjs',
    external: ['vscode']
  });

const webview = watch
  ? await build({
    ...sharedOptions,
    entryPoints: [fromRoot('webview/src/index.tsx')],
    outdir: fromRoot('dist/webview'),
    platform: 'browser',
    format: 'esm',
    splitting: true,
    metafile: true,
    loader: {
      '.css': 'css',
      '.ttf': 'dataurl',
      '.woff': 'dataurl',
      '.woff2': 'dataurl'
    },
    watch: {
      onRebuild(error) {
        if (error) {
          console.error('[webview] rebuild failed', error);
          return;
        }

        console.log('[webview] rebuild complete');
      }
    }
  })
  : await build({
    ...sharedOptions,
    entryPoints: [fromRoot('webview/src/index.tsx')],
    outdir: fromRoot('dist/webview'),
    platform: 'browser',
    format: 'esm',
    splitting: true,
    metafile: true,
    loader: {
      '.css': 'css',
      '.ttf': 'dataurl',
      '.woff': 'dataurl',
      '.woff2': 'dataurl'
    }
  });

if (!watch) {
  const outputs = Object.keys(webview.metafile.outputs).map(file => path.basename(file));
  for (const file of await readdir(fromRoot('dist/webview'))) {
    if (/^[a-zA-Z0-9_.-]+-[A-Z0-9]{8}\.(js|css)$/.test(file) && !outputs.includes(file)) {
      await unlink(fromRoot('dist/webview/' + file));
    }
  }
  await mkdir(fromRoot('out-test'), { recursive: true });
  await writeFile(fromRoot('out-test/webview-assets.json'), JSON.stringify(outputs));
}

if (watch) {
  console.log('Watching extension and webview bundles...');
}

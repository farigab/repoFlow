import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { promisify } from 'node:util';
import { Script } from 'node:vm';
import yauzl from 'yauzl';

const manifest = JSON.parse(await readFile('package.json', 'utf8'));
const assets = JSON.parse(await readFile('out-test/webview-assets.json', 'utf8'));
const entryPoint = manifest.main.replace(/^\.\//, '');
const expected = new Set([
  entryPoint, manifest.icon, 'media/hero.svg', 'LICENSE.txt',
  'dist/webview/index.js', 'dist/webview/index.css',
  ...assets.map(name => 'dist/webview/' + name),
  ...(await readdir('dist/licenses')).map(name => 'dist/licenses/' + name)
]);
const required = new Set(['extension.vsixmanifest', '[Content_Types].xml', 'extension/package.json',
  'extension/readme.md', 'extension/changelog.md', ...Array.from(expected, name => 'extension/' + name)]);
const seen = new Set();
const zip = await promisify(yauzl.open)(process.argv[2], { lazyEntries: true });
await new Promise((resolve, reject) => {
  zip.on('error', reject);
  zip.on('end', resolve);
  zip.on('entry', entry => {
    inspect(entry).then(() => zip.readEntry(), error => { zip.close(); reject(error); });
  });
  async function inspect(entry) {
    const name = entry.fileName;
    assert(!seen.has(name), 'Duplicate entry: ' + name);
    seen.add(name);
    assert(!/(^|\/)(node_modules|out-test|scripts|src|\.git|\.env[^/]*)($|\/)|\.(?:map|vsix|pem|key)$/i.test(name), 'Unexpected file: ' + name);
    if (!required.delete(name)) return;
    assert(entry.uncompressedSize > 0 && entry.uncompressedSize < 25_000_000, 'Invalid size: ' + name);
    const stream = await promisify(zip.openReadStream.bind(zip))(entry);
    const buffers = [];
    for await (const chunk of stream) buffers.push(chunk);
    const content = Buffer.concat(buffers);
    if (name === 'extension/package.json') {
      const packed = JSON.parse(content.toString());
      for (const key of ['name', 'publisher', 'version', 'main', 'engines', 'contributes']) {
        assert.deepEqual(packed[key], manifest[key], 'Manifest mismatch: ' + key);
      }
    } else if (name === 'extension.vsixmanifest') {
      const identity = content.toString().match(/<Identity\b[^>]*>/)?.[0];
      for (const [key, value] of Object.entries({ Id: manifest.name, Publisher: manifest.publisher, Version: manifest.version })) {
        assert(identity?.includes(key + '="' + value + '"'), 'VSIX identity mismatch: ' + key);
      }
    } else if (name.startsWith('extension/') && expected.has(name.slice(10))) {
      if (name === 'extension/' + entryPoint) {
        new Script(content.toString('utf8'), { filename: name });
      }
      assert(content.equals(await readFile(name === 'extension/LICENSE.txt' ? 'LICENSE' : name.slice(10))), 'Stale or corrupt asset: ' + name);
    }
  }
  zip.readEntry();
});
assert.equal(required.size, 0, 'Missing VSIX files: ' + [...required].join(', '));
console.log('Verified ' + manifest.name + ' ' + manifest.version + ' · ' + seen.size + ' entries · ' + assets.length + ' Webview assets');

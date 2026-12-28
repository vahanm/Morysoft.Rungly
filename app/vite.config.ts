import preact from '@preact/preset-vite';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

// Test builds (RUNGLY_TEST=1, set by the test deploy) add a noindex meta as a second guard; the server header is
// the first (Morysoft.Studio docs/web-and-policies.md).
const testMeta = (): Plugin => ({
  name: 'rungly-test-meta',
  transformIndexHtml: (html) =>
    process.env.RUNGLY_TEST === '1'
      ? html.replace('</head>', '  <meta name="robots" content="noindex, nofollow, noarchive">\n</head>')
      : html,
});

// The version in the page, not in the scripts (Morysoft.Studio docs/web/pwa.md).
const versionMeta = (): Plugin => ({
  name: 'rungly-version-meta',
  transformIndexHtml: (html) => html.replace('</head>', `  <meta name="app-version" content="${pkg.version}">\n</head>`),
});

/** licenses.txt: the licence of every package the build includes, read from node_modules (About, "Open-source licences"). */
const licences = (extra: string[] = []): Plugin => ({
  name: 'rungly-licences',
  apply: 'build',
  generateBundle() {
    const roots = new Set<string>(extra.filter((dir) => existsSync(dir)));
    for (const id of this.getModuleIds()) {
      const m = /^(.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+)/.exec(id.replace(/\0/g, ''));
      if (m) roots.add(m[1]!);
    }
    const parts = [...roots].sort().map((root) => {
      const info = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { name: string; version: string; license?: string; author?: string | { name: string }; homepage?: string; repository?: string | { url: string } };
      const file = readdirSync(root).find((f) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(f));
      const author = typeof info.author === 'string' ? info.author : info.author?.name;
      const where = info.homepage ?? (typeof info.repository === 'string' ? info.repository : info.repository?.url) ?? '';
      const text = file ? readFileSync(path.join(root, file), 'utf8').trim()
        : `Licensed under ${info.license ?? 'its own licence'}${author ? `, by ${author}` : ''}. Full text: ${where || 'see the package'}${info.license === 'Apache-2.0' ? ' (https://www.apache.org/licenses/LICENSE-2.0)' : ''}.`;
      return `${info.name} ${info.version} (${info.license ?? 'see below'})\n${'-'.repeat(60)}\n${text}\n`;
    });
    this.emitFile({ type: 'asset', fileName: 'licenses.txt', source: `Rungly uses these open-source packages.\n\n${parts.join('\n')}` });
  },
});

/** sw.js, builds only: caches every built file for this version (docs/web/pwa.md). */
const serviceWorker = (): Plugin => ({
  name: 'rungly-service-worker',
  apply: 'build',
  generateBundle(_, bundle) {
    const publicDir = 'public';
    const walk = (dir: string, prefix = ''): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(path.join(dir, e.name), `${prefix}${e.name}/`) : [`${prefix}${e.name}`]);
    const fromPublic = existsSync(publicDir) ? walk(publicDir) : [];
    // Never cached: the privacy policy (always the live text), version.json and the API. Fonts: only woff2 (every
    // browser that runs service workers reads it), and only the scripts of the studio languages.
    const files = [...new Set(['index.html', ...Object.keys(bundle), ...fromPublic])]
      .filter((f) => f !== 'privacy.html' && f !== 'version.json' && f !== 'sw.js' && !f.startsWith('api/'))
      .filter((f) => !/\.woff$/.test(f) && !/-(greek|greek-ext|vietnamese)-/.test(f))
      .sort();
    const id = `${pkg.version}-${createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 8)}`;
    const source = readFileSync('sw-template.js', 'utf8')
      .replace("'__VERSION__'", JSON.stringify(id))
      .replace("'__APP_VERSION__'", JSON.stringify(pkg.version))
      .replace("'__FILES__'", JSON.stringify(files));
    this.emitFile({ type: 'asset', fileName: 'sw.js', source });
  },
});

/** The store build without online play (.env.store, docs/android-store.md): the modules that reach Firebase, the API,
 *  push and the camera are replaced by the ones in src/offline-build/, so none of that code is in the app. The build
 *  stops if any of it gets in another way. */
const offlineBuild = (): Plugin => {
  const src = path.resolve('src').replace(/\\/g, '/');
  const swap = new Map(([['core/firebase.ts', 'firebase.ts'], ['core/api.ts', 'api.ts'], ['core/session.ts', 'session.ts'], ['core/push.ts', 'push.ts'],
    ['ui/Qr.tsx', 'Qr.tsx'], ['ui/App.tsx', 'App.tsx']] as const).map(([from, to]) => [`${src}/${from}`, `${src}/offline-build/${to}`]));
  return {
    name: 'rungly-offline-build',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!importer || !/^[./]/.test(source)) return null;
      const found = await this.resolve(source, importer, { ...options, skipSelf: true });
      return found ? swap.get(found.id.replace(/\\/g, '/')) ?? null : null;
    },
    generateBundle(_, bundle) {
      const online = [...this.getModuleIds()].filter((id) => /node_modules[\\/](@?firebase|qrcode-generator)[\\/]/.test(id) || swap.has(id.replace(/\\/g, '/')));
      if (online.length) this.error(`Online code in the offline build: ${online.join(', ')}`);
      for (const file of Object.values(bundle)) {
        if (file.type === 'chunk' && /firebaseapp|firebasedatabase|initializeApp|googleapis|getUserMedia|mory-soft\.com\/rungly/i.test(file.code)) this.error(`Online code in ${file.fileName}`);
      }
      this.emitFile({ type: 'asset', fileName: 'privacy.html', source: readFileSync('offline-build/privacy.html', 'utf8') });
    },
  };
};

export default defineConfig(({ mode }) => {
  const offline = loadEnv(mode, process.cwd()).VITE_ONLINE === '0';
  const capacitor = ['core', 'android', 'app'].map((name) => path.resolve('../android-store/node_modules/@capacitor', name));
  return {
  base: './',
  plugins: [preact(), testMeta(), versionMeta(), ...(offline ? [offlineBuild(), licences(capacitor)] : [licences(), serviceWorker()])],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: { port: 5194, host: true },
  build: { outDir: 'dist', emptyOutDir: true },
  };
});

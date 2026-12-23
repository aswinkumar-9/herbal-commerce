// The website's service worker (app/worker/sw.ts, part 21) is built on its
// own, as one classic script with nothing imported, and written into the
// browser's build as /sw.js. Its version is taken from the names of the
// browser's files, which change with their content: a build that changes
// what the browser runs is a new worker, which replaces the last one's
// copies.
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import type { Plugin } from 'vite';

export function serviceWorker(): Plugin {
  const entry = fileURLToPath(new URL('../app/worker/sw.ts', import.meta.url));
  return {
    name: 'herbal-service-worker',
    apply: 'build',
    async generateBundle(_options, bundle) {
      if (this.environment.name !== 'client') {
        return;
      }
      const version = createHash('sha256')
        .update(Object.keys(bundle).sort().join('\n'))
        .digest('hex')
        .slice(0, 16);
      const result = await build({
        configFile: false,
        publicDir: false,
        logLevel: 'silent',
        define: { __HERBAL_WORKER_VERSION__: JSON.stringify(version) },
        build: {
          write: false,
          minify: true,
          sourcemap: false,
          lib: { entry, formats: ['iife'], name: 'herbalWorker' },
        },
      });
      const output = Array.isArray(result) ? result[0] : result;
      if (!output || !('output' in output) || output.output.length !== 1) {
        throw new Error('service worker: expected one file');
      }
      const code = output.output[0].code;
      if (/^\s*(import|export)\b/m.test(code) || !code.includes(version)) {
        throw new Error('service worker: not one classic script of this build');
      }
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: code });
    },
  };
}

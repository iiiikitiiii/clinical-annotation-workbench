import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { rolldown } from 'rolldown';
import react from '@vitejs/plugin-react';
import { createDraftHandler, PREFIX } from './server/drafts.cjs';

const root = import.meta.dirname;
const entry = '标注工作台.html';
const engineManifest = resolve(root, 'src/engine/files.json');
// 开发时也按当前清单组装脚本，新增依赖后刷新页面即可加载，避免旧清单漏掉被引用的函数。
function engineFiles(): string[] {
  return JSON.parse(readFileSync(engineManifest, 'utf8'));
}

// 保留现有路径脚本的加载顺序和事件作用域。测试、开发与离线构建共用同一清单。
function editorScript() {
  return engineFiles().map(file => readFileSync(resolve(root, file), 'utf8')).join('\n;\n');
}

function offlineEntry(): Plugin {
  // 入口是普通脚本，打包校验库后仍能通过 file:// 或无外网的 HTTP 加载。
  async function load() {
    const bundle = await rolldown({ input: resolve(root, 'src/loader.js'), platform: 'browser' });
    try {
      const { output } = await bundle.generate({ format: 'iife', minify: true });
      if (output.length !== 1 || output[0].type !== 'chunk') throw new Error('病例加载器必须是单个脚本');
      return output[0].code;
    } finally { await bundle.close(); }
  }
  return {
    name: 'workbench-offline-entry',
    async generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'pathway.js', source: readFileSync(resolve(root, 'src/plans/pathway/editor.js'), 'utf8') });
      this.emitFile({ type: 'asset', fileName: 'loader.js', source: await load() });
      this.emitFile({ type: 'asset', fileName: 'editors.js', source: editorScript() });
    },
    configureServer(server) {
      const drafts = createDraftHandler({ root: resolve(root, 'data/web'), directory: resolve(root, 'data/autosave') });
      server.middlewares.use(async (req, res, next) => {
        const url = req.url?.split('?')[0];
        if (url?.startsWith(PREFIX)) return drafts(req, res);
        if (url === '/assets/pathway.js') {
          res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
          res.end(readFileSync(resolve(root, 'src/plans/pathway/editor.js'), 'utf8'));
          return;
        }
        if (url === '/assets/editors.js' || url === '/assets/loader.js') {
          res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
          res.end(url.endsWith('/loader.js') ? await load() : editorScript());
          return;
        }
        if (url && /^\/(?:catalog\.json|metadata\/(?:case\d{2,}|sim-bc01)\.json|cases\/(?:case\d{2,}|sim-bc01)\/SRC-\d{2,}\.html)$/.test(url)) {
          res.setHeader('Cache-Control', 'private, no-store');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'");
          res.setHeader('Content-Type', url.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/json');
          try {
            res.end(readFileSync(resolve(root, 'data/web', url.slice(1))));
          } catch {
            res.statusCode = 404;
            res.end();
          }
          return;
        }
        if (url !== '/' && url !== '/' + encodeURIComponent(entry)) return next();
        try {
          const page = readFileSync(resolve(root, entry), 'utf8')
            .replace('<link rel="stylesheet" href="./assets/workbench.css">', '')
            .replace('data-app="./assets/workbench.js"', 'data-app="/src/main.tsx"');
          const html = await server.transformIndexHtml('/' + entry, page);
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.end(html);
        } catch (error) {
          next(error);
        }
      });
    },
    handleHotUpdate({ file, server }) {
      if (file === engineManifest || engineFiles().some(name => resolve(root, name) === file) || file === resolve(root, entry)) {
        server.ws.send({ type: 'full-reload' });
        return [];
      }
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), offlineEntry()],
  base: './',
  publicDir: false,
  define: { 'process.env.NODE_ENV': JSON.stringify(mode === 'production' ? 'production' : 'development') },
  server: {
    host: '127.0.0.1',
    fs: { allow: [root], deny: ['.env', '.env.*', '**/*.{pem,crt,zip}', '**/.git/**', '**/.workbuddy/**', '**/data/**', '**/cases/**'] },
  },
  build: {
    // file:// 无法可靠加载本地 ESM，发布文件使用 IIFE，不需要启动服务器。
    outDir: 'assets',
    emptyOutDir: false,
    target: 'es2022',
    lib: { entry: resolve(root, 'src/main.tsx'), name: 'Workbench', formats: ['iife'], fileName: () => 'workbench.js', cssFileName: 'workbench' },
  },
}));

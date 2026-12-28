'use strict';

// The intranet bundle serves a fixed material set and the existing draft API
// from one HTTP origin. No directory listing or arbitrary filesystem reads.
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { PREFIX, createDraftHandler } = require('./drafts.cjs');

const networks = new net.BlockList();
for (const [base, bits] of [['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16]]) {
  networks.addSubnet(base, bits);
}
function local(ip) {
  return net.isIPv4(ip) && networks.check(ip);
}

const pageCsp = "default-src 'none'; script-src 'self'; script-src-attr 'unsafe-inline'; " +
  "style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; " +
  "frame-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
const reportCsp = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; " +
  "base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

function loadSite(root) {
  const files = new Map();
  function add(name, type) {
    const filename = path.join(root, name);
    if (fs.realpathSync(filename) !== filename || !fs.statSync(filename).isFile()) throw Error('站点文件异常');
    const data = fs.readFileSync(filename);
    if (!data.length) throw Error('站点文件为空');
    files.set('/' + name, { type: type + '; charset=utf-8', data });
    return data;
  }
  const html = add('index.html', 'text/html');
  if (html.includes('id="offline-data"')) throw Error('双击版入口不能用于内网共享草稿');
  files.set('/', files.get('/index.html'));
  for (const js of ['loader', 'workbench', 'editors', 'pathway']) add('assets/' + js + '.js', 'text/javascript');
  add('assets/workbench.css', 'text/css');
  const catalog = JSON.parse(add('catalog.json', 'application/json'));
  if (!Array.isArray(catalog) || !catalog.length) throw Error('病例清单为空');
  const seen = new Set();
  let reports = 0;
  for (const { id, source, count, example, simulated } of catalog) {
    const validSource = simulated === undefined
      ? /^case\d{2,12}$/.test(source) && example === (source === 'case30') && id === (example ? '02-30' : source)
      : simulated === true && example === true && source === 'sim-bc01' && id === source;
    if (!validSource || seen.has(source) || !Number.isSafeInteger(count) || count < 1) {
      throw Error('病例编号或数量不匹配');
    }
    seen.add(source);
    const m = JSON.parse(add('metadata/' + source + '.json', 'application/json'));
    if (m.id !== id || !Array.isArray(m.reports) || m.reports.length !== count) throw Error('病例清单与报告不一致');
    for (const [index, r] of m.reports.entries()) {
      const rid = 'SRC-' + String(index + 1).padStart(2, '0');
      const bytes = add('cases/' + source + '/' + rid + '.html', 'text/html');
      if (r.id !== rid || createHash('sha256').update(bytes).digest('hex') !== r.sha256) {
        throw Error(id + ' ' + rid + ' 原文校验失败');
      }
      reports++;
    }
  }
  return { files, cases: catalog.length, reports };
}

function createIntranet({ root, directory }) {
  const web = fs.realpathSync(root);
  const site = loadSite(web);
  // Never show the editor if this server cannot create an atomic draft file.
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const storage = fs.realpathSync(directory);
  const drafts = createDraftHandler({ root: web, directory: storage });
  const probe = path.join(storage, '.' + randomUUID() + '.check');
  fs.writeFileSync(probe, '', { flag: 'wx', mode: 0o600 });
  fs.unlinkSync(probe);
  const health = JSON.stringify({ status: 'ok', cases: site.cases, reports: site.reports });
  const server = http.createServer({ requestTimeout: 30000, headersTimeout: 15000 }, (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    const stop = status => { res.writeHead(status); res.end(); };
    // This listener is for direct access by the isolated LAN. Only trust
    // the socket addresses, never a client-supplied forwarding header.
    const host = (req.headers.host || '').split(':')[0].toLowerCase();
    if (!local(req.socket.localAddress) || !local(req.socket.remoteAddress) ||
        !(local(host) || host === 'localhost' || host === os.hostname().toLowerCase())) return stop(403);
    if (req.url.startsWith(PREFIX)) return drafts(req, res);
    if (req.method !== 'GET' && req.method !== 'HEAD') return stop(405);
    const route = req.url.split('?', 1)[0];
    if (route === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(health);
    }
    const file = site.files.get(route);
    if (!file) return stop(404);
    res.writeHead(200, {
      'Content-Type': file.type,
      'Content-Length': file.data.length,
      'Content-Security-Policy': route.startsWith('/cases/') ? reportCsp : pageCsp,
    });
    res.end(file.data);
  });
  return { server, storage, cases: site.cases, reports: site.reports };
}

module.exports = { createIntranet };

if (require.main === module) {
  const { HOST = '0.0.0.0', PORT = '8099', DATA_DIR } = process.env;
  let instance;
  try {
    if (!DATA_DIR || !path.isAbsolute(DATA_DIR)) throw Error('请通过 start.sh 启动并指定有效草稿目录');
    if (HOST !== '0.0.0.0' && !local(HOST)) throw Error('HOST 需为内网 IPv4 地址或本机回环地址');
    if (!/^[1-9]\d{0,4}$/.test(PORT) || Number(PORT) > 65535) throw Error('PORT 应为 1 到 65535 的整数');
    instance = createIntranet({ root: path.resolve(__dirname, '../web'), directory: DATA_DIR });
  } catch (error) {
    const detail = error instanceof SyntaxError ? '病例文件格式错误' : error.code || error.message;
    console.error('工作台未启动，请核对部署包及草稿目录权限。', detail);
    process.exit(1);
  }
  const { server, cases, reports, storage } = instance;
  server.on('error', err => {
    console.error('工作台监听失败。', err.code === 'EADDRINUSE' ? '端口已占用，请核对已有进程或修改 PORT。' : err.code);
    process.exitCode = 1;
  });
  server.listen(Number(PORT), HOST, () => {
    const addresses = HOST === '0.0.0.0'
      ? Object.values(os.networkInterfaces()).flat().filter(i => local(i.address)).map(i => i.address)
      : [HOST];
    console.log('乳腺癌标注工作台已启动，' + cases + ' 例，' + reports + ' 份报告。进程 ' + process.pid);
    console.log('共享草稿目录 ' + storage);
    console.log('HTTP 免登录，仅供受信任的隔离内网使用。');
    for (const address of new Set(addresses)) console.log('http://' + address + ':' + PORT + '/');
  });
  let closing = false;
  function shutdown() {
    if (closing) return;
    closing = true;
    server.close(() => console.log('已完成当前请求，工作台已停止。'));
    server.closeIdleConnections();
  }
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

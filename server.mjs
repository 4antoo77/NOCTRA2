import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// SITE_ROOT sirve otra carpeta, por ejemplo la compilada (dist).
const ROOT = path.resolve(process.env.SITE_ROOT || path.dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm'
};

const BLOCKED_PREFIXES = ['/backend/', '/scripts/', '/tests/', '/.git/', '/.github/', '/.claude/', '/.playwright-cli/', '/node_modules/', '/dist/'];
const BLOCKED_FILES = new Set(['/package.json', '/package-lock.json', '/server.mjs', '/eslint.config.mjs', '/.prettierrc.json', '/.gitignore']);

function safePath(urlPathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPathname);
  } catch {
    return null;
  }
  const normalized = decoded.replace(/\\/g, '/');
  if (normalized.includes('\0')) return null;
  if (BLOCKED_FILES.has(normalized) || BLOCKED_PREFIXES.some(p => normalized === p.slice(0, -1) || normalized.startsWith(p))) {
    return null;
  }
  const resolved = path.resolve(ROOT, '.' + normalized);
  if (resolved !== ROOT && !resolved.startsWith(ROOT + path.sep)) return null;
  return resolved;
}

async function fileExists(target) {
  try {
    const stat = await fs.stat(target);
    return stat.isFile() ? stat : null;
  } catch {
    return null;
  }
}

async function dirExists(target) {
  try {
    const stat = await fs.stat(target);
    return stat.isDirectory();
  } catch {
    return false;
  }
}

async function sendFile(res, filePath, status = 200, method = 'GET') {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const body = await fs.readFile(filePath);
  res.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': body.length,
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff'
  });
  if (method === 'HEAD') res.end();
  else res.end(body);
}

const server = http.createServer(async (req, res) => {
  try {
    const method = (req.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', Allow: 'GET, HEAD' });
      res.end('Method Not Allowed');
      return;
    }

    const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    let pathname = parsedUrl.pathname;

    if (pathname === '/antoopelis' || pathname === '/drive') {
      res.writeHead(301, { Location: pathname + '/' + parsedUrl.search });
      res.end();
      return;
    }

    const candidate = safePath(pathname);
    if (candidate) {
      if (await fileExists(candidate)) {
        await sendFile(res, candidate, 200, method);
        return;
      }
      if (await dirExists(candidate)) {
        const indexFile = path.join(candidate, 'index.html');
        if (await fileExists(indexFile)) {
          await sendFile(res, indexFile, 200, method);
          return;
        }
      }
    }

    if (pathname.startsWith('/antoopelis/')) {
      const spaEntry = path.join(ROOT, 'antoopelis', 'index.html');
      if (await fileExists(spaEntry)) {
        await sendFile(res, spaEntry, 200, method);
        return;
      }
    }

    const notFound = path.join(ROOT, '404.html');
    if (await fileExists(notFound)) {
      await sendFile(res, notFound, 404, method);
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  } catch (error) {
    console.error('Server error:', error);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    res.end('Internal Server Error');
  }
});

server.listen(PORT, HOST, () => {
  console.log(`ANTOO server listening on http://${HOST}:${PORT}`);
});

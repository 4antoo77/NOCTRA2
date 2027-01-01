// Lo que comparten las pruebas end-to-end: el sitio, el Worker real sobre SQLite, el navegador y los pasos.
//   E2E_CHANNEL=msedge  usa el Edge instalado en vez del Chromium de Playwright
//   E2E_DIST=1          prueba el sitio ya minificado (dist/) en lugar del código fuente
//   E2E_SHOTS=carpeta   guarda capturas
//   E2E_PORT (el primero; cada prueba usa el suyo), E2E_HOST, E2E_DEBUG, E2E_AXE_ALL, E2E_AXE_VERBOSE
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import worker from '../backend/src/index.js';
import { createPassword } from '../backend/src/lib/util.js';
import { createD1 } from '../tests/helpers/d1.mjs';

const require = createRequire(import.meta.url);
export const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const API = 'https://noctra2-api.anthony-carias2.workers.dev';
export const CHANNEL = process.env.E2E_CHANNEL || undefined;
const PLAIN_IMAGE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="750" viewBox="0 0 500 750"><rect width="500" height="750" fill="#8b6cd6"/><circle cx="250" cy="300" r="110" fill="#8b6cd6"/></svg>';

// image(url) dibuja las portadas de TMDB, que no se descargan de verdad.
export async function startE2E({ slot = 0, env: extra = {}, context = {}, image = () => PLAIN_IMAGE } = {}) {
  const PORT = (Number(process.env.E2E_PORT) || 3171) + slot;
  const SITE = `http://${process.env.E2E_HOST || 'localhost'}:${PORT}`;

  // --- Base de datos y Worker reales ---
  const DB = createD1();
  const env = { DB, PAGES_ORIGIN: SITE, ...extra };
  const addUser = async (username, password, role) => {
    const p = await createPassword(password);
    DB.sqlite
      .prepare('INSERT INTO users(username,password_hash,salt,role,created_at) VALUES(?,?,?,?,?)')
      .run(username, p.hash, p.salt, role, 1);
  };

  // --- Servidor del sitio ---
  const siteRoot = process.env.E2E_DIST ? path.join(ROOT, 'dist') : ROOT;
  const server = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', SITE_ROOT: siteRoot },
    stdio: 'ignore'
  });
  const stop = () => server.kill();
  process.on('exit', stop);
  const answers = () =>
    new Promise(resolve => {
      const socket = net.connect(PORT, '127.0.0.1');
      socket.on('connect', () => resolve(Boolean(socket.destroy())));
      socket.on('error', () => resolve(false));
    });
  for (let i = 0; i < 100 && !(await answers()); i++) await new Promise(r => setTimeout(r, 50));

  const browser = await chromium.launch({
    channel: CHANNEL,
    args: process.env.E2E_HOST ? [`--host-resolver-rules=MAP ${process.env.E2E_HOST} 127.0.0.1`] : []
  });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...context });
  ctx.setDefaultTimeout(15000);
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', e => problems.push('pageerror: ' + e.message));
  page.on('console', m => {
    const t = m.text();
    if (m.type() === 'error' && !/Failed to load resource|ERR_|net::/.test(t)) problems.push('console: ' + t);
    if (/Content Security Policy|Refused to/i.test(t)) problems.push('CSP: ' + t);
  });

  await ctx.route(API + '/**', async route => {
    const req = route.request();
    const headers = { ...req.headers(), origin: SITE, 'cf-connecting-ip': '9.9.9.9' };
    const res = await worker.fetch(
      new Request(req.url(), {
        method: req.method(),
        headers,
        body: ['GET', 'HEAD'].includes(req.method()) ? undefined : req.postData()
      }),
      env,
      { waitUntil() {} }
    );
    const out = {};
    res.headers.forEach((v, k) => (out[k] = v));
    await route.fulfill({ status: res.status, headers: out, body: Buffer.from(await res.arrayBuffer()) });
  });
  // Recursos externos (CDN de reproductores, TMDB): no son parte de la prueba.
  await ctx.route(/^https:\/\/cdn\.jsdelivr\.net\//, r => r.abort());
  await ctx.route(/^https:\/\/image\.tmdb\.org\//, r =>
    r.fulfill({ status: 200, contentType: 'image/svg+xml', body: image(r.request().url()) })
  );

  // Una ventana a medio aparecer sale borrosa y con menos contraste: se espera a que acaben las animaciones.
  const settled = () =>
    page.evaluate(() =>
      Promise.race([
        Promise.allSettled(
          document
            .getAnimations()
            .filter(a => a.effect?.getTiming().iterations !== Infinity)
            .map(a => a.finished)
        ),
        new Promise(r => setTimeout(r, 1000))
      ])
    );
  const shot = async name => {
    if (!process.env.E2E_SHOTS) return;
    await settled();
    await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}.png` });
  };
  const step = async (name, fn) => {
    try {
      await fn();
      console.log('  ✓ ' + name);
    } catch (e) {
      console.log('  ✗ ' + name + '\n    ' + e.message.split('\n')[0]);
      if (process.env.E2E_DEBUG)
        console.log(
          '   [state]',
          await page
            .evaluate(() => ({
              cls: document.body.className,
              card: document.querySelector('.ux-preview')?.outerHTML.slice(0, 120),
              keys: [...document.querySelectorAll('.hbo-tile')].map(t => t.dataset.key).slice(0, 4),
              active: document.activeElement?.outerHTML.slice(0, 120)
            }))
            .catch(e => String(e)),
          '   [login-error]',
          await page.evaluate(() => document.getElementById('login-error')?.textContent).catch(() => '?')
        );
      await page
        .screenshot({
          path: process.env.E2E_SHOTS
            ? `${process.env.E2E_SHOTS}/fail-${name.replace(/\W+/g, '-')}.png`
            : undefined
        })
        .catch(() => {});
      problems.push('step: ' + name);
      // Cada paso se apoya en los anteriores: con varios rotos, seguir solo sería esperar.
      if (problems.filter(p => p.startsWith('step:')).length >= 4) {
        console.log('  Demasiados fallos: paro aquí.');
        await finish();
      }
    }
  };

  // Accesibilidad automática (axe-core) sobre las pantallas principales. Solo falla con problemas serios.
  const axeSource = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
  async function axeViolations() {
    await page.evaluate(axeSource);
    if (process.env.E2E_AXE_ALL) await page.evaluate(() => (window.__axeAll = true));
    return page.evaluate(async () => {
      const r = await window.axe.run(document, { resultTypes: ['violations'] });
      return r.violations
        .filter(v => (window.__axeAll ? true : ['serious', 'critical'].includes(v.impact)))
        .map(v => ({
          id: v.id,
          impact: v.impact,
          help: v.help,
          nodes: v.nodes.slice(0, 4).map(n => n.target.join(' '))
        }));
    });
  }
  const axeStep = (name, before) =>
    step('accesibilidad: ' + name, async () => {
      if (before) await before();
      await settled();
      const v = await axeViolations();
      if (process.env.E2E_AXE_VERBOSE && v.length) console.log(JSON.stringify(v, null, 1));
      assert.deepEqual(
        v.map(x => x.id),
        [],
        'Violaciones: ' + v.map(x => x.id + ' → ' + x.nodes.join(' | ')).join(' ; ')
      );
    });

  // Cierra todo y termina con error si algo falló.
  async function finish() {
    await browser.close();
    stop();
    const failed = problems.filter(p => p.startsWith('step:'));
    console.log(failed.length ? `\n${failed.length} paso(s) fallaron.` : '\nTodo correcto.');
    if (problems.length) {
      console.log(problems.join('\n'));
      process.exit(1);
    }
  }
  return { PORT, SITE, DB, env, addUser, browser, ctx, page, problems, settled, shot, step, axeStep, finish };
}

// Catálogo de ejemplo para las pruebas de la página: ocho películas y una serie de tres episodios.
export const fid = n => 'F'.repeat(8) + String(n).padStart(4, '0') + 'abcdef';
export function seedCatalog(DB) {
  const ins = DB.sqlite.prepare(
    'INSERT INTO catalog(id,title,genre,year,description,poster,file_id,series_name,path,height,size,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)'
  );
  for (let i = 1; i <= 8; i++)
    ins.run(
      'gdrive-' + fid(i),
      'Película ' + i,
      i % 2 ? 'Acción' : 'Drama',
      '20' + (10 + i),
      'Sinopsis ' + i,
      'https://image.tmdb.org/t/p/w500/e2e' + i + '.jpg',
      fid(i),
      '',
      '',
      1080,
      1,
      i
    );
  for (let e = 1; e <= 3; e++)
    ins.run(
      'gdrive-' + fid(20 + e),
      `Serie Demo S01E0${e}`,
      'Drama',
      '2020',
      'Serie',
      '',
      fid(20 + e),
      'Serie Demo',
      '',
      720,
      1,
      30 + e
    );

  // E2E_BIG=1: catálogo parecido al real (varias series con muchos episodios y géneros distintos) para reproducir fallos de datos.
  if (process.env.E2E_BIG) {
    const series = [
      ['bojack', 76, 'Animación', '2014'],
      ['the boys', 40, 'Ciencia ficción', '2019'],
      ['the last of us', 16, 'Drama', '2023']
    ];
    let n = 100;
    for (const [name, count, genre, year] of series)
      for (let e = 1; e <= count; e++) {
        n++;
        ins.run(
          'gdrive-' + fid(n),
          `${name} S01E${String(e).padStart(2, '0')}`,
          genre,
          year,
          'Serie',
          'https://image.tmdb.org/t/p/w500/s' + n + '.jpg',
          fid(n),
          name,
          '',
          1080,
          1,
          n
        );
      }
    for (let m = 0; m < 200; m++) {
      n++;
      ins.run(
        'gdrive-' + fid(n),
        'Peli extra ' + m,
        ['Acción', 'Animación', 'Terror', 'Comedia', 'Documental'][m % 5],
        String(2000 + (m % 25)),
        'Sinopsis',
        'https://image.tmdb.org/t/p/w500/x' + n + '.jpg',
        fid(n),
        '',
        '',
        1080,
        1,
        n
      );
    }
  }
}

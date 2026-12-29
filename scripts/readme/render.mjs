/**
 * Pembuat gambar README SI-MUKTI.
 *
 * Mengambil screenshot asli dari aplikasi web yang sedang berjalan, lalu
 * menyusunnya ke dalam bingkai peramban dan ponsel di docs/readme/.
 * Aplikasi hanya memakai data contoh bawaan. Permintaan ke host di luar
 * ALLOWED_HOSTS diblokir agar tidak ada layanan asli yang tersentuh.
 *
 * Cara pakai ada di README.md, bagian "Memperbarui Gambar README".
 */
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../..');
const OUT = join(REPO, 'docs', 'readme');
const BASE_URL = process.env.README_BASE_URL ?? 'http://localhost:4102';

const ALLOWED_HOSTS = new Set([
  new URL(BASE_URL).host,
  'tile.openstreetmap.org',
  'images.unsplash.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
]);

// Tombol panduan juri melayang di atas konten, jadi disembunyikan saat memotret.
const HIDE_JURY_PILL = '[data-readme-hide]{display:none!important}';

const DESKTOP = { viewport: { width: 1760, height: 1054 }, deviceScaleFactor: 2 };
const PHONE = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
};

const click = (page, text) =>
  page.getByText(text, { exact: false }).locator('visible=true').first().click();

const SHOTS = [
  {
    name: 'peta',
    path: '/spasial',
    device: DESKTOP,
    map: true,
    prepare: async (page) => {
      await page.locator('button[aria-label="Ciutkan Sidebar Navigasi"]').click();
      await click(page, 'Aktifkan Optimasi Rute TSP');
    },
  },
  {
    name: 'verifikasi',
    path: '/verify/PAS-TA-2026-0819',
    device: { ...DESKTOP, viewport: { width: 1440, height: 900 } },
    prepare: (page) => click(page, 'Mode Publik'),
  },
  { name: 'hp-verifikasi', path: '/verify/PAS-TA-2026-0819', device: PHONE },
  { name: 'hp-paspor', path: '/pengrajin/passports', device: PHONE },
  { name: 'hp-beranda', path: '/', device: PHONE },
  { name: 'hp-residu', path: '/pengrajin/waste/new', device: PHONE },
  {
    name: 'hp-filter',
    path: '/spasial',
    device: PHONE,
    prepare: (page) => click(page, 'Filter & Radius'),
  },
  {
    name: 'hp-telemetri',
    path: '/spasial',
    device: PHONE,
    prepare: (page) => click(page, 'Telemetri'),
  },
];

async function waitForTiles(page) {
  // Peta baru mengisi lebar tambahan dari sidebar yang diciutkan setelah event resize.
  await page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await page.waitForTimeout(500);
  const loaded = () => {
    const tiles = [...document.querySelectorAll('.leaflet-tile')].filter(
      (tile) => tile.getClientRects().length > 0
    );
    return (
      tiles.length > 0 &&
      tiles.every((tile) => tile.classList.contains('leaflet-tile-loaded') && tile.naturalWidth > 0)
    );
  };
  await page.waitForFunction(loaded, null, { timeout: 30_000 });
  await page.waitForTimeout(1500); // peta masih bergeser (flyTo) dan bisa meminta ubin baru
  await page.waitForFunction(loaded, null, { timeout: 30_000 });
}

async function waitForImages(page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(
    () =>
      [...document.images]
        .filter((img) => {
          const box = img.getBoundingClientRect();
          return box.width > 0 && box.top < innerHeight && box.bottom > 0;
        })
        .every((img) => img.complete && img.naturalWidth > 0),
    null,
    { timeout: 30_000 }
  );
}

async function capture(browser, shot, dir) {
  const context = await browser.newContext({
    ...shot.device,
    locale: 'id-ID',
    timezoneId: 'Asia/Jakarta',
    serviceWorkers: 'block',
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    await page.route('**/*', (route) =>
      ALLOWED_HOSTS.has(new URL(route.request().url()).host) ? route.continue() : route.abort()
    );
    // Jam aplikasi disamakan dengan tanggal data contoh agar hasilnya konsisten.
    await page.clock.install({ time: new Date('2026-10-22T09:40:00+07:00') });
    const response = await page.goto(BASE_URL + shot.path, { waitUntil: 'load' });
    if (!response?.ok()) throw new Error(`${shot.path} menjawab ${response?.status()}`);
    await page.addStyleTag({ content: HIDE_JURY_PILL });
    await page.evaluate(() => {
      for (const el of document.querySelectorAll('body > .fixed, body > div.fixed')) {
        if (/Juri/.test(el.textContent ?? '')) el.setAttribute('data-readme-hide', '');
      }
    });
    await shot.prepare?.(page);
    await page.waitForTimeout(2000); // animasi masuk dan transisi
    await waitForImages(page);
    if (shot.map) await waitForTiles(page);
    await page.mouse.move(0, 0);
    await page.screenshot({ path: join(dir, `${shot.name}.png`) });
  } finally {
    await context.close();
  }
}

const src = (dir, name) => pathToFileURL(join(dir, `${name}.png`)).href;

const browserFrame = (dir, name, address, style) => `
  <div class="browser" style="${style}">
    <div class="bar"><i></i><i></i><i></i><span>${address}</span></div>
    <img src="${src(dir, name)}">
  </div>`;

const phoneFrame = (dir, name, style = '') =>
  `<div class="phone" style="${style}"><img src="${src(dir, name)}"></div>`;

const VEINS = `
  <svg class="veins" viewBox="0 0 2000 1200" preserveAspectRatio="none" fill="none" stroke="currentColor">
    <path d="M-40 260C260 180 420 420 760 330S1280 60 2060 190" stroke-width="3"/>
    <path d="M-40 300C300 260 420 470 800 380S1400 160 2060 260" stroke-width="1.5"/>
    <path d="M-40 900C340 760 620 1010 1010 860S1620 640 2060 760" stroke-width="3"/>
    <path d="M620 1240C740 1010 980 980 1080 780S1400 420 1720 -40" stroke-width="1.5"/>
  </svg>`;

const STYLE = `
  @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600;700;800&display=block');
  * { box-sizing: border-box; margin: 0; }
  body { font-family: 'Plus Jakarta Sans', sans-serif; }
  #art { position: relative; width: 2000px; overflow: hidden; color: #0B1C30;
         background: linear-gradient(135deg, #F8FAFC 0%, #DDEEFB 60%, #DCE1FF 100%); }
  #art.navy { color: #fff; background: linear-gradient(135deg, #00236F 0%, #1E3A8A 55%, #0B1C30 100%); }
  .veins { position: absolute; inset: 0; width: 100%; height: 100%; color: #1E3A8A; opacity: .08; }
  .navy .veins { color: #fff; opacity: .1; }
  .browser { position: absolute; border-radius: 20px; overflow: hidden; background: #fff;
             box-shadow: 0 40px 90px rgba(0, 20, 70, .32), 0 0 0 1px rgba(0, 35, 111, .12); }
  .bar { height: 48px; display: flex; align-items: center; gap: 10px; padding: 0 20px; background: #EEF2F9; }
  .bar i { width: 13px; height: 13px; border-radius: 50%; background: #C3CDE0; }
  .bar span { margin-left: 18px; padding: 5px 20px; border-radius: 9px; background: #fff;
              color: #475569; font-size: 17px; font-weight: 600; }
  .browser img, .phone img { display: block; width: 100%; }
  .phone { position: absolute; padding: 11px; border-radius: 54px; background: #0B1C30;
           box-shadow: 0 36px 80px rgba(0, 20, 70, .42), 0 0 0 2px rgba(255, 255, 255, .22); }
  .phone img { border-radius: 43px; }
  .brand { position: absolute; left: 90px; top: 74px; display: flex; align-items: center; gap: 30px; }
  .brand img { width: 124px; height: 124px; border-radius: 28px; box-shadow: 0 0 0 2px rgba(255,255,255,.25); }
  .brand h1 { font-size: 84px; line-height: 1; font-weight: 800; letter-spacing: -2px; }
  .brand p { margin-top: 14px; font-size: 32px; font-weight: 600; color: #DCE1FF; }
  .note { position: absolute; right: 90px; top: 84px; padding: 12px 26px; border-radius: 99px;
          border: 2px solid #6CF8BB; color: #6CF8BB; font-size: 25px; font-weight: 700; }
`;

const COMPOSITIONS = [
  {
    file: 'banner.png',
    height: 1268,
    theme: 'navy',
    body: (dir) => `
      <div class="brand">
        <img src="${pathToFileURL(join(REPO, 'apps/web/public/icons/icon.svg')).href}">
        <div><h1>SI-MUKTI</h1><p>Peta residu dan paspor digital marmer Tulungagung</p></div>
      </div>
      <div class="note">Prototipe, data contoh</div>
      ${browserFrame(dir, 'peta', 'si-mukti / spasial', 'left:90px;top:262px;width:1500px')}
      ${phoneFrame(dir, 'hp-verifikasi', 'right:90px;top:340px;width:394px')}`,
  },
  {
    file: 'paspor-digital.png',
    height: 1120,
    body: (dir) => `
      ${browserFrame(dir, 'verifikasi', 'si-mukti / verify / PAS-TA-2026-0819', 'right:80px;top:80px;width:1500px')}
      ${phoneFrame(dir, 'hp-paspor', 'left:80px;top:190px;width:394px')}`,
  },
  {
    file: 'aplikasi-hp.png',
    height: 1070,
    body: (dir) =>
      ['hp-beranda', 'hp-residu', 'hp-filter', 'hp-telemetri']
        .map((name, i) =>
          phoneFrame(dir, name, `left:${86 + i * 470}px;top:${i % 2 ? 110 : 60}px;width:418px`)
        )
        .join(''),
  },
];

async function compose(browser, dir, { file, height, theme = '', body }) {
  // Halaman dibuka sebagai berkas lokal supaya boleh memuat gambar file://.
  const html = join(dir, `${file}.html`);
  await writeFile(
    html,
    `<!doctype html><meta charset="utf-8"><style>${STYLE}</style>
     <div id="art" class="${theme}" style="height:${height}px">${VEINS}${body(dir)}</div>`
  );
  const page = await browser.newPage({ viewport: { width: 2000, height } });
  await page.goto(pathToFileURL(html).href, { waitUntil: 'load' });
  await waitForImages(page);
  const target = join(OUT, file);
  await page.locator('#art').screenshot({ path: target });
  await page.close();
  console.log(`${file}: 2000x${height}, ${Math.round((await stat(target)).size / 1024)} KB`);
}

const reachable = await fetch(BASE_URL).then((r) => r.ok, () => false);
if (!reachable) {
  console.error(`Aplikasi belum berjalan di ${BASE_URL}. Jalankan webnya dulu, lihat README.md.`);
  process.exit(1);
}

await mkdir(OUT, { recursive: true });
const dir = await mkdtemp(join(tmpdir(), 'si-mukti-readme-'));
const browser = await chromium.launch({ channel: 'chrome' });
try {
  await Promise.all(SHOTS.map((shot) => capture(browser, shot, dir)));
  await Promise.all(COMPOSITIONS.map((item) => compose(browser, dir, item)));
} finally {
  await browser.close();
  await rm(dir, { recursive: true, force: true });
}

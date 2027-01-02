/**
 * Worker katalog.penerbitalinea.com
 *
 * File statis (index.html, sampul, favicon) tetap dilayani langsung oleh Cloudflare.
 * Worker ini hanya menangani:
 *   /buku/<slug>/   halaman per buku (judul, deskripsi, gambar pratinjau, data terstruktur)
 *   /lama/<slug>    alamat produk WooCommerce lama (penerbitalinea.com/product/...) → /buku/<slug>/
 *   /sitemap.xml    daftar semua halaman buku untuk mesin pencari
 * Data buku diambil dari Google Apps Script dan disimpan sementara di cache Cloudflare.
 */
import LAMA from './lama-produk.json';

const SITE = 'https://katalog.penerbitalinea.com';
const API_URL = 'https://script.google.com/macros/s/AKfycbyBJJRdGD1szSUgl8QYsCbCQU5bsm_JcU3zUR5OJtwI3_ri1LisgcQ4a68FG2puipIsxg/exec';
const DATA_TTL = 600; // detik: data buku disegarkan paling lambat 10 menit sekali
const PUBLISHER = 'Penerbit Alinea (CV. Alinea Media Dipantara)';
const OG_DEFAULT = SITE + '/og-default.jpg';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path.startsWith('/buku/')) return bookPage(request, env, ctx, url);
    if (path.startsWith('/lama/')) return legacyProduct(env, ctx, url);
    if (path === '/sitemap.xml') return sitemap(env, ctx);
    return env.ASSETS.fetch(request);
  },
};

/* ───────── Data ───────── */

async function getBooks(env, ctx) {
  const cache = caches.default;
  const key = new Request(SITE + '/__data/books.json');
  const hit = await cache.match(key);
  if (hit) return hit.json();

  let books;
  try {
    const r = await fetch(API_URL, { redirect: 'follow', cf: { cacheTtl: 0 } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    books = d.books || d;
    if (!Array.isArray(books) || !books.length) throw new Error('data kosong');
  } catch (e) {
    // Cadangan: salinan data di repo (boleh sedikit lama)
    const r = await env.ASSETS.fetch(new Request(SITE + '/books.json'));
    const d = await r.json();
    return d.books || d;
  }
  ctx.waitUntil(cache.put(key, new Response(JSON.stringify(books), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=' + DATA_TTL },
  })));
  return books;
}

/* ───────── Alat bantu ───────── */

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rupiah = (n) => 'Rp' + Math.round(n).toLocaleString('id-ID');
const finalPrice = (b) => (b.discount > 0 ? Math.round(b.price * (1 - b.discount / 100)) : b.price);
const bookUrl = (b) => `${SITE}/buku/${encodeURIComponent(b.slug || b.id)}/`;

function shorten(text, max = 160) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  return cut.slice(0, cut.lastIndexOf(' ')) + '…';
}

function describe(b) {
  if (b.description && b.description.trim().length > 40) return shorten(b.description);
  const bits = [`Buku ${b.title}`];
  if (b.author) bits[0] += ` karya ${b.author}`;
  const spec = [b.pages ? b.pages + ' halaman' : '', b.size || '', b.isbn ? 'ISBN ' + b.isbn : ''].filter(Boolean).join(', ');
  return shorten(bits[0] + '. ' + (spec ? spec + '. ' : '') + 'Terbitan Penerbit Alinea.');
}

// Sampul pratinjau (JPG 600 px di covers/og/) untuk WhatsApp, Facebook, dll.
// Nama file sampul dari URL jsDelivr di data; file-nya sendiri ikut tersaji di katalog.penerbitalinea.com/covers/
function coverName(b) {
  const m = String(b.cover_image || '').match(/\/covers\/([^/?#]+)\.(jpe?g|png|webp)$/i);
  return m ? m[1].replace(/,/g, '%2C') : null;
}
function ogImage(b) {
  const n = coverName(b);
  return n ? `${SITE}/covers/og/${n}.jpg` : null;
}
function coverSrc(b) {
  const n = coverName(b);
  return n ? `/covers/thumb/${n}.webp` : null;
}

/* ───────── Halaman buku ───────── */

async function bookPage(request, env, ctx, url) {
  const m = url.pathname.match(/^\/buku\/([^/]+)\/?$/);
  if (!m) return Response.redirect(SITE + '/', 302);
  if (!url.pathname.endsWith('/')) return Response.redirect(SITE + url.pathname + '/' + url.search, 301);

  const slug = decodeURIComponent(m[1]);
  const books = await getBooks(env, ctx);
  const b = books.find((x) => String(x.slug || x.id) === slug);

  const base = await (await env.ASSETS.fetch(new Request(SITE + '/'))).text();

  if (!b) {
    const html = base
      .replace(/<title>[^<]*<\/title>/, '<title>Buku tidak ditemukan — Penerbit Alinea</title>\n<meta name="robots" content="noindex">')
      .replace('<main id="konten">', `<main id="konten">\n<div class="book-page book-page--missing"><p>Buku yang Anda cari tidak ditemukan. Silakan cari di katalog di bawah ini.</p></div>`);
    return new Response(html, { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }

  const title = `${b.title} — Penerbit Alinea`;
  const desc = describe(b);
  const canonical = bookUrl(b);
  let img = ogImage(b);
  // Kalau file sampulnya belum ada di repo, pakai gambar pratinjau umum
  if (img && !(await env.ASSETS.fetch(new Request(img, { method: 'HEAD' }))).ok) img = null;
  const price = finalPrice(b);

  const ld = {
    '@context': 'https://schema.org',
    '@type': 'Book',
    name: b.title,
    url: canonical,
    inLanguage: 'id',
    bookFormat: 'https://schema.org/Paperback',
    publisher: { '@type': 'Organization', name: PUBLISHER, url: 'https://penerbitalinea.com/' },
  };
  if (b.author) ld.author = { '@type': 'Person', name: b.author };
  if (b.isbn) ld.isbn = b.isbn;
  if (b.pages) ld.numberOfPages = b.pages;
  if (b.category) ld.genre = b.category;
  if (b.description) ld.description = shorten(b.description, 500);
  if (img) ld.image = img;
  if (price > 0) {
    ld.offers = {
      '@type': 'Offer', price: String(price), priceCurrency: 'IDR', url: canonical,
      availability: b.coming_soon ? 'https://schema.org/PreOrder' : 'https://schema.org/InStock',
      seller: { '@type': 'Organization', name: PUBLISHER },
    };
  }
  const crumbs = {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Katalog', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: b.title, item: canonical },
    ],
  };
  const jsonLd = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;

  const head = [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(desc)}">`,
    `<link rel="canonical" href="${esc(canonical)}">`,
    `<meta property="og:type" content="book">`,
    `<meta property="og:site_name" content="Penerbit Alinea">`,
    `<meta property="og:locale" content="id_ID">`,
    `<meta property="og:title" content="${esc(b.title)}">`,
    `<meta property="og:description" content="${esc(desc)}">`,
    `<meta property="og:url" content="${esc(canonical)}">`,
    img
      ? `<meta property="og:image" content="${esc(img)}">\n<meta property="og:image:width" content="600">\n<meta property="og:image:alt" content="Sampul buku ${esc(b.title)}">`
      : `<meta property="og:image" content="${OG_DEFAULT}">\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">`,
    b.isbn ? `<meta property="book:isbn" content="${esc(b.isbn)}">` : '',
    `<meta name="twitter:card" content="${img ? 'summary' : 'summary_large_image'}">`,
    `<meta name="twitter:title" content="${esc(b.title)}">`,
    `<meta name="twitter:description" content="${esc(desc)}">`,
    `<meta name="twitter:image" content="${esc(img || OG_DEFAULT)}">`,
    jsonLd(ld), jsonLd(crumbs),
    `<script>window.__PAGE_BOOK=${JSON.stringify(String(b.slug || b.id))};</script>`,
  ].filter(Boolean).join('\n');

  const html = stripHomeHead(base).replace('<!--HEAD-->', head)
    .replace('<main id="konten">', '<main id="konten">\n' + bookPanel(b, price, !!img));

  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300' },
  });
}

// Buang tag judul/deskripsi/og milik beranda, sisakan penanda untuk tag halaman buku
function stripHomeHead(html) {
  return html
    .replace(/<!--SEO-HOME-->[\s\S]*?<!--\/SEO-HOME-->/, '<!--HEAD-->');
}

function bookPanel(b, price, hasCover) {
  const cover = hasCover ? coverSrc(b) : null;
  const spec = [
    b.category && ['Kategori', b.category],
    b.author && ['Penulis', b.author],
    b.isbn && ['ISBN', b.isbn],
    b.pages && ['Halaman', b.pages + ' hlm'],
    b.size && ['Ukuran', b.size],
  ].filter(Boolean);
  const links = b.links || {};
  const btn = [];
  if (links.shopee) btn.push(`<a class="btn-shop btn-shopee" href="${esc(links.shopee)}" target="_blank" rel="noopener">Beli di Shopee</a>`);
  if (links.tokopedia) btn.push(`<a class="btn-shop btn-tokopedia" href="${esc(links.tokopedia)}" target="_blank" rel="noopener">Tokopedia</a>`);
  if (links.tiktok) btn.push(`<a class="btn-shop btn-tiktok" href="${esc(links.tiktok)}" target="_blank" rel="noopener">TikTok Shop</a>`);
  if (b.wa_link) btn.push(`<a class="btn-shop btn-wa" href="${esc(b.wa_link)}" target="_blank" rel="noopener">Pesan via WhatsApp</a>`);
  const paras = String(b.description || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
    .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');

  return `<article class="book-page" id="bukuIni">
  <nav class="book-crumbs" aria-label="Breadcrumb"><a href="/">Katalog</a> <span aria-hidden="true">›</span> ${b.category ? `<a href="/?kategori=${encodeURIComponent(b.category)}">${esc(b.category)}</a> <span aria-hidden="true">›</span> ` : ''}<span>${esc(b.title)}</span></nav>
  <div class="book-page-grid">
    <div class="book-page-cover">${cover
      ? `<div class="book3d book3d--lg"><img src="${esc(cover)}?v=20261230" alt="Sampul buku ${esc(b.title)}" width="320" height="480" fetchpriority="high"></div>`
      : `<div class="book-page-nocover">${esc(b.title)}</div>`}</div>
    <div class="book-page-info">
      ${b.coming_soon ? '<span class="book-page-badge">Segera terbit</span>' : ''}
      <h1>${esc(b.title)}</h1>
      ${b.author ? `<p class="book-page-author">${esc(b.author)}</p>` : ''}
      ${price > 0 ? `<p class="book-page-price">${rupiah(price)}${b.discount > 0 ? ` <s>${rupiah(b.price)}</s>` : ''}</p>` : ''}
      <dl class="book-page-spec">${spec.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      ${btn.length ? `<div class="book-page-buttons">${btn.join('')}</div>` : ''}
      ${paras ? `<div class="book-page-desc">${paras}</div>` : ''}
    </div>
  </div>
  <h2 class="book-page-more">Buku lain dari Penerbit Alinea</h2>
</article>`;
}

/* ───────── Alamat produk lama ───────── */

const words = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter((w) => w.length > 2);

async function legacyProduct(env, ctx, url) {
  let old = url.pathname.replace(/^\/lama\//, '').replace(/\/+$/, '');
  try { old = decodeURIComponent(old); } catch (e) {}
  old = old.toLowerCase();
  if (!old) return Response.redirect(SITE + '/', 301);

  const books = await getBooks(env, ctx);
  let slug = LAMA[old];
  if (!slug && books.some((b) => b.slug === old)) slug = old;

  if (!slug) {
    // Tebak dari kemiripan kata judul
    const w = new Set(words(old));
    let best = null, score = 0;
    for (const b of books) {
      const bw = new Set(words(b.slug + ' ' + b.title));
      const inter = [...w].filter((x) => bw.has(x)).length;
      const s = inter / Math.max(w.size, 1);
      if (s > score) { score = s; best = b; }
    }
    if (best && score >= 0.75) slug = best.slug;
  }

  if (slug) return Response.redirect(`${SITE}/buku/${encodeURIComponent(slug)}/`, 301);
  const q = words(old).slice(0, 5).join(' ');
  return Response.redirect(SITE + '/' + (q ? '?q=' + encodeURIComponent(q) : ''), 302);
}

/* ───────── Sitemap ───────── */

async function sitemap(env, ctx) {
  const books = await getBooks(env, ctx);
  const urls = [`<url><loc>${SITE}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>`]
    .concat(books.map((b) => {
      const img = ogImage(b);
      return `<url><loc>${esc(bookUrl(b))}</loc><changefreq>monthly</changefreq>${img ? `<image:image><image:loc>${esc(img)}</image:loc></image:image>` : ''}</url>`;
    }));
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.join('\n')}
</urlset>`;
  return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
}

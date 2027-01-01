// Importa a foto de uma camisa do Football Kit Archive a partir do link da página.
// A página do FKA bloqueia robôs (Cloudflare) e a URL da foto tem hash imprevisível
// (cdn.footballkitarchive.com/AAAA/MM/DD/<hash>.jpg), então buscamos a foto em
// índices de imagens, casando o resultado com a URL exata da página.
// Ordem das fontes (a primeira que achar vence):
//   1. Yandex Images — responde bem de IP de datacenter e traz origUrl + página.
//   2. DuckDuckGo (vqd + i.js) — às vezes devolve desafio anti-robô (202) p/ datacenter.
//   3. Bing Images (murl/purl) — último recurso; nem sempre indexa o FKA.
// Roda de graça como função serverless da Vercel (mesma origem do site, sem CORS).
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const HEADERS = {
  'User-Agent': UA,
  'Accept': 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
  'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
  'Upgrade-Insecure-Requests': '1',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
};

async function get(url, extra = {}, ms = 9000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, {
      ...extra,
      headers: { ...HEADERS, ...(extra.headers || {}) },
      signal: ctrl.signal,
      redirect: 'follow',
    });
  } finally { clearTimeout(t); }
}

const norm = u => {
  try { return new URL(u).pathname.toLowerCase().replace(/\/$/, ''); }
  catch { return ''; }
};
const isCdn = u => /^https:\/\/cdn\.footballkitarchive\.com\//.test(u || '');

// Escolhe o resultado que casa com a página pedida (URL exata > id > slug > 1º do CDN)
function pick(results, want, id, slug) {
  const cdn = results.filter(r => isCdn(r.image));
  return cdn.find(r => norm(r.url) === want)
    || (id && cdn.find(r => norm(r.url).endsWith('/' + id)))
    || cdn.find(r => norm(r.url).includes(slug))
    || cdn[0] || null;
}

async function viaYandex(q, want, id, slug) {
  const r = await get('https://yandex.com/images/search?text=' + encodeURIComponent(q) + '&lr=87');
  if (!r.ok) throw new Error('yandex http ' + r.status);
  const html = (await r.text()).replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const results = [];
  const re = /"origUrl":"([^"]+)"[\s\S]{0,500}?"snippet":\{[^}]*?"url":"([^"]+)"/g;
  let m;
  while ((m = re.exec(html))) results.push({ image: m[1], url: m[2] });
  if (!results.length) throw new Error('yandex sem resultados (' + html.length + ' bytes)');
  return pick(results, want, id, slug);
}

async function viaDuckDuckGo(q, want, id, slug) {
  const page = await get('https://duckduckgo.com/?q=' + encodeURIComponent(q) + '&iax=images&ia=images');
  const cookie = (page.headers.get('set-cookie') || '').split(';')[0];
  const html = await page.text();
  const vqd = (html.match(/vqd="([\d-]+)"/) || html.match(/vqd=([\d-]+)/) || [])[1];
  if (!vqd) throw new Error('ddg sem vqd (http ' + page.status + ')');
  const r = await get(
    'https://duckduckgo.com/i.js?l=us-en&o=json&q=' + encodeURIComponent(q) +
    '&vqd=' + vqd + '&f=,,,&p=1',
    { headers: { Referer: 'https://duckduckgo.com/', Accept: 'application/json', ...(cookie ? { Cookie: cookie } : {}) } });
  const text = await r.text();
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('ddg resposta não-json (http ' + r.status + ')'); }
  if (data.challenge) throw new Error('ddg desafio anti-robô (http ' + r.status + ')');
  const results = (data.results || []).map(x => ({ image: x.image, url: x.url }));
  if (!results.length) throw new Error('ddg sem resultados');
  return pick(results, want, id, slug);
}

async function viaBing(q, want, id, slug) {
  const r = await get('https://www.bing.com/images/search?q=' + encodeURIComponent(q) + '&count=35&first=1');
  if (!r.ok) throw new Error('bing http ' + r.status);
  const html = await r.text();
  const imgs = [...html.matchAll(/murl&quot;:&quot;(.*?)&quot;/g)].map(m => m[1].replace(/&amp;/g, '&'));
  const pages = [...html.matchAll(/purl&quot;:&quot;(.*?)&quot;/g)].map(m => m[1].replace(/&amp;/g, '&'));
  const results = imgs.map((image, i) => ({ image, url: pages[i] || '' }));
  if (!results.length) throw new Error('bing sem resultados');
  return pick(results, want, id, slug);
}

module.exports = async (req, res) => {
  let stage = 'validar link';
  try {
    const page = new URL(req.query.url || '');
    if (!/(^|\.)footballkitarchive\.com$/i.test(page.hostname)) throw new Error('host não é footballkitarchive.com');
    const parts = page.pathname.toLowerCase().split('/').filter(Boolean)
      .filter(x => !/^[a-z]{2}$/.test(x));
    const id = (page.pathname.match(/(\d{3,})\/?$/) || [])[1] || '';
    if (/^\d+$/.test(parts[parts.length - 1] || '')) parts.pop(); // .../slug/78782/
    const slug = (parts.pop() || '').replace(/-\d{3,}$/, m => /^-(19|20)\d\d$/.test(m) ? m : '');
    if (!slug) throw new Error('link sem slug da camisa');
    const q = 'site:footballkitarchive.com ' + slug.replace(/-/g, ' ');
    const want = norm(page.href).replace(/^\/[a-z]{2}(?=\/)/, ''); // ignora /pt/

    let hit = null;
    for (const [name, fn] of [['yandex', viaYandex], ['duckduckgo', viaDuckDuckGo], ['bing', viaBing]]) {
      stage = 'buscar foto (' + name + ')';
      try {
        hit = await fn(q, want, id, slug);
        if (hit) { console.log('fka-photo: foto achada via ' + name); break; }
        console.error('fka-photo: ' + name + ' não achou foto do CDN');
      } catch (e) {
        console.error('fka-photo: ' + name + ' falhou:', e.message);
      }
    }
    if (!hit) throw new Error('nenhuma fonte achou a foto');

    stage = 'baixar foto';
    // O CDN devolve 403 para User-Agent de navegador completo (Cloudflare);
    // com o fetch puro (sem UA de browser) ele entrega a foto normalmente.
    let img = await fetch(hit.image);
    if (!img.ok) {
      console.error('fka-photo: CDN respondeu ' + img.status + ' no fetch puro, tentando com UA curto');
      img = await fetch(hit.image, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    }
    if (!img.ok) throw new Error('CDN respondeu ' + img.status);
    const buf = Buffer.from(await img.arrayBuffer());
    if (buf.length < 1000) throw new Error('foto vazia (' + buf.length + ' bytes)');
    res.setHeader('Content-Type', img.headers.get('content-type') || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.status(200).send(buf);
  } catch (e) {
    console.error('fka-photo: erro na etapa "' + stage + '":', e.message);
    res.status(404).json({ error: 'Não consegui importar a foto desse link.' });
  }
};

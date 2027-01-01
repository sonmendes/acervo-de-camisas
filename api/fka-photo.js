// Importa a foto de uma camisa do Football Kit Archive a partir do link da página.
// A página do FKA bloqueia robôs (Cloudflare) e a URL da foto tem hash imprevisível
// (cdn.footballkitarchive.com/AAAA/MM/DD/<hash>.jpg), então buscamos a foto em
// índices de imagens, casando o resultado com a página pedida.
//
// REGRA DE CASAMENTO (estrita — foto errada é pior que foto nenhuma):
// só aceitamos resultado cuja página de origem seja a MESMA camisa do link:
//   - se o link tem ID numérico, o resultado precisa ter o MESMO ID
//     (o ID é único no FKA; o slug pode vir traduzido em /pt/, ex.:
//     /pt/camisa-titular-borussia-dortmund-2019-20-2833/ = ...-home-kit-2833/);
//   - se o link não tem ID, o slug do resultado precisa ser idêntico ao do link.
// Sem correspondência forte em nenhuma fonte, devolvemos 404 e o app pede a
// foto manual. NUNCA devolvemos foto "parecida" nem o primeiro resultado.
//
// Ordem das fontes (a primeira com casamento forte vence):
//   1. Yandex Images — responde bem de IP de datacenter e traz origUrl + página.
//   2. DuckDuckGo (vqd + i.js) — às vezes devolve desafio anti-robô (202) p/ datacenter.
//   3. Bing Images (murl/purl do mesmo item) — último recurso.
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

const isCdn = u => /^https:\/\/cdn\.footballkitarchive\.com\//.test(u || '');

// Extrai { slug, id } de uma URL de página do FKA, nos formatos:
//   /flamengo-2022-third-kit/78782/   /flamengo-2022-third-kit-78782/
//   /pt/camisa-titular-...-2019-20-2833/   /barcelona-2010-11-home-kit/
function parsePage(u) {
  let url;
  try { url = new URL(u); } catch { return null; }
  if (!/(^|\.)footballkitarchive\.com$/i.test(url.hostname)) return null;
  const parts = url.pathname.toLowerCase().split('/').filter(Boolean);
  if (/^[a-z]{2}$/.test(parts[0] || '')) parts.shift(); // idioma: /pt/, /zh/...
  if (!parts.length) return null;
  let id = '';
  if (/^\d{3,}$/.test(parts[parts.length - 1])) id = parts.pop();
  let slug = parts.pop() || '';
  const m = slug.match(/-(\d{3,})$/);
  if (m && !/^(19|20)\d\d$/.test(m[1])) { // sufixo -<id>, mas não ano (ex.: -2012)
    if (!id) id = m[1];
    slug = slug.slice(0, -m[0].length);
  }
  return slug ? { slug, id } : null;
}

// Correspondência forte entre a página do resultado e o link colado.
function strongMatch(resultUrl, want) {
  const r = parsePage(resultUrl);
  if (!r) return false;
  if (want.id) return r.id === want.id; // ID único; slug pode estar traduzido
  return r.slug === want.slug;
}

// Escolhe SOMENTE resultado com correspondência forte. Entre vários da mesma
// página (frente/costas/detalhe), evita os que o título marca como costas/detalhe.
function pick(results, want, source) {
  const cdn = results.filter(r => isCdn(r.image));
  const exact = cdn.filter(r => strongMatch(r.url, want));
  console.log('fka-photo: ' + source + ' retornou ' + results.length + ' resultados, ' +
    cdn.length + ' do CDN, ' + exact.length + ' com casamento forte (slug=' +
    want.slug + (want.id ? ', id=' + want.id : ', sem id') + ')');
  if (!exact.length) return null;
  const frente = exact.filter(r => !/\b(back|costas|detail|detalhe|close[- ]?up)\b/i.test(r.title || ''));
  return (frente[0] || exact[0]);
}

async function viaYandex(q, want) {
  const r = await get('https://yandex.com/images/search?text=' + encodeURIComponent(q) + '&lr=87');
  if (!r.ok) throw new Error('yandex http ' + r.status);
  const html = (await r.text()).replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  const results = [];
  // origUrl e snippet.url do MESMO item vêm colados no JSON; exigir adjacência
  // evita parear a foto de um resultado com a página de outro.
  const re = /"alt":"([^"]*)","width":(\d+),"height":(\d+)[^}]*?"origUrl":"([^"]+)","snippet":\{[^}]*?"url":"([^"]+)"/g;
  let m;
  while ((m = re.exec(html))) results.push({ title: m[1], image: m[4], url: m[5] });
  if (!results.length) {
    // fallback de parsing (mesma exigência de adjacência, sem alt/dimensões)
    const re2 = /"origUrl":"([^"]+)","snippet":\{[^}]*?"url":"([^"]+)"/g;
    while ((m = re2.exec(html))) results.push({ title: '', image: m[1], url: m[2] });
  }
  if (!results.length) throw new Error('yandex sem resultados parseáveis (' + html.length + ' bytes)');
  return pick(results, want, 'yandex');
}

async function viaDuckDuckGo(q, want) {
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
  const results = (data.results || []).map(x => ({ title: x.title || '', image: x.image, url: x.url }));
  if (!results.length) throw new Error('ddg sem resultados');
  return pick(results, want, 'duckduckgo');
}

async function viaBing(q, want) {
  const r = await get('https://www.bing.com/images/search?q=' + encodeURIComponent(q) + '&count=35&first=1');
  if (!r.ok) throw new Error('bing http ' + r.status);
  const html = await r.text();
  const results = [];
  // Cada item é um <a class="iusc" m="{...json com murl e purl do mesmo item...}">.
  // Parear listas separadas de murl/purl por índice pode trocar foto e página.
  const re = /class="iusc"[^>]*\sm="([^"]+)"/g;
  let m;
  while ((m = re.exec(html))) {
    try {
      const item = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
      if (item.murl) results.push({ title: item.t || '', image: item.murl, url: item.purl || '' });
    } catch { /* item ilegível: ignora */ }
  }
  if (!results.length) throw new Error('bing sem resultados parseáveis');
  return pick(results, want, 'bing');
}

module.exports = async (req, res) => {
  let stage = 'validar link';
  try {
    const want = parsePage(req.query.url || '');
    if (!want) throw new Error('link não é de uma camisa do footballkitarchive.com');
    // Sem o ID na primeira busca: com ID, o ranking tende a trazer foto de
    // detalhe/close da mesma página em vez da foto inteira da camisa.
    const queries = [
      'site:footballkitarchive.com ' + want.slug.replace(/-/g, ' '),
      'site:footballkitarchive.com "' + want.slug + '"' + (want.id ? ' ' + want.id : ''),
    ];

    let hit = null;
    for (const [name, fn] of [['yandex', viaYandex], ['duckduckgo', viaDuckDuckGo], ['bing', viaBing]]) {
      stage = 'buscar foto (' + name + ')';
      for (const q of queries) {
        try {
          hit = await fn(q, want);
          if (hit) break;
        } catch (e) {
          console.error('fka-photo: ' + name + ' falhou:', e.message);
          break; // erro da fonte (desafio/http): não adianta repetir a busca nela
        }
      }
      if (hit) { console.log('fka-photo: foto achada via ' + name + ' (página ' + hit.url + ')'); break; }
      console.error('fka-photo: ' + name + ' sem casamento forte, tentando próxima fonte');
    }
    if (!hit) throw new Error('nenhuma fonte achou foto com casamento forte');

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

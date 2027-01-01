// Importa a foto de uma camisa do Football Kit Archive a partir do link da página.
// A página do FKA bloqueia robôs (Cloudflare) e a URL da foto tem hash imprevisível
// (cdn.footballkitarchive.com/AAAA/MM/DD/<hash>.jpg), então buscamos a foto pelo
// índice de imagens do DuckDuckGo, casando o resultado com a URL exata da página.
// Roda de graça como função serverless da Vercel (mesma origem do site, sem CORS).
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

module.exports = async (req, res) => {
  try {
    const page = new URL(req.query.url || '');
    if (!/(^|\.)footballkitarchive\.com$/i.test(page.hostname)) throw new Error('host');
    const parts = page.pathname.toLowerCase().split('/').filter(Boolean)
      .filter(x => !/^[a-z]{2}$/.test(x));
    const id = (page.pathname.match(/(\d{3,})\/?$/) || [])[1] || '';
    if (/^\d+$/.test(parts[parts.length - 1] || '')) parts.pop(); // .../slug/78782/
    const slug = (parts.pop() || '').replace(/-\d{3,}$/, m => /^-(19|20)\d\d$/.test(m) ? m : '');
    if (!slug) throw new Error('slug');
    const q = 'site:footballkitarchive.com ' + slug.replace(/-/g, ' ');

    const html = await (await fetch(
      'https://duckduckgo.com/?q=' + encodeURIComponent(q) + '&iax=images&ia=images',
      { headers: { 'User-Agent': UA } })).text();
    const vqd = (html.match(/vqd="([\d-]+)"/) || html.match(/vqd=([\d-]+)/) || [])[1];
    if (!vqd) throw new Error('vqd');
    const data = await (await fetch(
      'https://duckduckgo.com/i.js?l=us-en&o=json&q=' + encodeURIComponent(q) +
      '&vqd=' + vqd + '&f=,,,&p=1',
      { headers: { 'User-Agent': UA, Referer: 'https://duckduckgo.com/' } })).json();
    const results = (data.results || []).filter(r =>
      /^https:\/\/cdn\.footballkitarchive\.com\//.test(r.image || ''));
    const norm = u => { try { return new URL(u).pathname.toLowerCase().replace(/\/$/, ''); } catch { return ''; } };
    const want = norm(page.href);
    const hit = results.find(r => norm(r.url) === want)
      || (id && results.find(r => norm(r.url).endsWith('/' + id)))
      || results.find(r => norm(r.url).includes(slug))
      || results[0];
    if (!hit) throw new Error('sem foto');
    const img = await fetch(hit.image, { headers: { 'User-Agent': UA } });
    if (!img.ok) throw new Error('foto ' + img.status);
    const buf = Buffer.from(await img.arrayBuffer());
    res.setHeader('Content-Type', img.headers.get('content-type') || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.status(200).send(buf);
  } catch (e) {
    res.status(404).json({ error: 'Não consegui importar a foto desse link.' });
  }
};

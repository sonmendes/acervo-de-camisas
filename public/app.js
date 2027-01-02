// Acervo de camisas — frontend (SPA, sem dependências)
const $ = s => document.querySelector(s);
const app = $('#app'), dlg = $('#dlg'), menu = $('#menu');
dlg.addEventListener('close', () => { dlg.className = ''; }); // postagem usa classe própria
let me = null, googleOn = false, tab = 'acervo', shirts = [], listings = [], myId = null;
let viewUser = null, sharedView = null;
let privBannerOff = false; // "Agora não" vale só nesta sessão
if (localStorage.theme === 'dark') document.body.classList.add('dark');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const money = v => v == null || v === '' ? '' :
  Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const publicLink = username => location.origin + '/@' + encodeURIComponent(username || '');
// ---------- monetização (estrutura; cobrança ainda não) ----------
// Grátis: até 5 anúncios ativos. Pro: ilimitado + selo. Destaque: topo.
const FREE_AD_LIMIT = 5;
const AD_LIMIT_MSG = 'Você já tem 5 anúncios ativos, o limite do plano gratuito. ' +
  'Pause ou marque como vendido um anúncio para liberar vaga — ou assine o Pro ' +
  'para anunciar sem limite.';
const isPro = u => {
  if (!u || u.plan !== 'pro') return false;
  const until = u.proUntil || u.pro_until;
  return !until || Date.parse(until) > Date.now();
};
const proBadge = u => isPro(u)
  ? ' <span class="probadge" title="Plano Pro">PRO</span>' : '';
// Card do plano (Meu acervo e Perfil): abre o diálogo de benefícios.
const planCard = u => `<button type="button" class="badge plancard" onclick="planDialog()"
        aria-haspopup="dialog">${isPro(u) ? 'Plano Pro' : 'Plano Gratuito'} <span aria-hidden="true">›</span></button>`;
// Selos do usuário, compactos. Aceita campos camelCase ou snake_case.
const userBadges = u => {
  if (!u) return '';
  const out = [];
  if (u.isFounder || u.is_founder)
    out.push('<span class="selo selo-fundador" title="Fundador do Acervo de Camisas">👑 Fundador</span>');
  if (u.isStore || u.is_store)
    out.push('<span class="selo selo-loja" title="Loja parceira">🏪 Loja</span>');
  if (isPro(u)) out.push('<span class="probadge" title="Plano Pro">PRO</span>');
  if (u.ambassador)
    out.push('<span class="selo selo-embaixador" title="Embaixador: um dos 30 primeiros usuários">🎖️ Embaixador</span>');
  return out.length ? ' ' + out.join(' ') : '';
};
const followersLabel = n => `${+n || 0} seguidor${+n === 1 ? '' : 'es'}`;
// Jogador sempre em CAPS LOCK, número na frente: "13 - DANILO".
const playerLabel = s => {
  const name = String(s.player || '').trim().toUpperCase();
  const num = String(s.number || '').trim();
  if (name && num) return `${num} - ${name}`;
  return name || (num ? '#' + num : '');
};
// Contagem do acervo no cabeçalho do perfil: tenho + quero (se houver).
const shirtsLabel = (tenho, quero = 0) =>
  `${+tenho || 0} camisa${+tenho === 1 ? '' : 's'}${+quero ? ` · ${+quero} quero` : ''}`;
// Só conta se a lista veio (acervo visível p/ quem olha); privado vem
// null da API e a contagem é omitida, sem vazar quantas camisas há.
const shirtsCountPrefix = list => Array.isArray(list)
  ? shirtsLabel(list.filter(s => s.status !== 'quero').length,
      list.filter(s => s.status === 'quero').length) + ' · ' : '';
const followingHimOf = u => typeof u?.followingHim === 'boolean' ? u.followingHim
  : typeof u?.following === 'boolean' ? u.following : false;
const followingCountOf = (u, list) => typeof u?.following === 'number' ? u.following
  : Array.isArray(list) ? list.length : 0;
const isFeatured = l => !!l.featured_until && Date.parse(l.featured_until) > Date.now();
// Destaques ativos primeiro; dentro de cada grupo, mais recentes primeiro.
const sortListings = list => [...list].sort((a, b) =>
  (isFeatured(b) - isFeatured(a)) ||
  (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0));
const myActiveAds = () =>
  listings.filter(l => l.user_id === myId && l.status === 'ativo').length;
// Fotos do anúncio: lista ordenada (photos), primeira = capa. Anúncio
// antigo só tem photo (capa) — vira lista de 1. Se photo estiver fora
// da lista (dado inconsistente), ela entra na frente, como capa.
const listingPhotos = l => {
  const list = (Array.isArray(l && l.photos) ? l.photos : [])
    .filter(p => typeof p === 'string' && p.trim()).map(p => p.trim());
  const cover = l && typeof l.photo === 'string' ? l.photo.trim() : '';
  if (cover && !list.includes(cover)) list.unshift(cover);
  return [...new Set(list)];
};
const listingCover = l => listingPhotos(l)[0] || '';
// Tipo da camisa à venda (não confundir com type = modelo, ex. Titular).
// Anúncio antigo não tem kind: fica '' e não mostramos selo nenhum no
// card (não inventar); no detalhe aparece "não informado". Ao editar um
// anúncio antigo, o formulário obriga escolher antes de salvar.
const LISTING_KINDS = { original: 'Original', replica: 'Réplica', artesanal: 'Artesanal' };
const KIND_MSG = 'Selecione o tipo da camisa: Original, Réplica ou Artesanal.';
const listingKind = l => {
  const k = norm(l && l.kind).trim();
  return LISTING_KINDS[k] ? k : '';
};
const kindBadge = l => {
  const k = listingKind(l);
  return k ? `<span class="selo selo-kind selo-kind-${k}" ` +
    `title="Tipo da camisa: ${LISTING_KINDS[k]}">${LISTING_KINDS[k]}</span>` : '';
};
const listingNotes = l => String((l && l.notes) || '').trim();
// Validação do anúncio (novo e edição): tipo é obrigatório, observações
// são opcionais com teto de 2000 caracteres (igual às curiosidades).
const parseListingKind = v => {
  const k = norm(v).trim();
  if (!LISTING_KINDS[k]) throw new Error(KIND_MSG);
  return k;
};
const parseListingNotes = v => {
  if (v === undefined) return undefined;
  const notes = String(v || '').trim();
  if (notes.length > 2000)
    throw new Error('As observações podem ter no máximo 2000 caracteres.');
  return notes;
};
const listingWaText = l =>
  `Oi! Vi seu anúncio no Acervo de camisas: ` +
  `${[l.team, l.season, l.type].filter(Boolean).join(' ')}` +
  `${listingKind(l) ? ` (${LISTING_KINDS[listingKind(l)]})` : ''}. Ainda está disponível?`;
async function copyText(text, btn) {
  try { await navigator.clipboard.writeText(text); }
  catch { const t = document.createElement('textarea'); t.value = text;
    document.body.append(t); t.select(); document.execCommand('copy'); t.remove(); }
  if (btn) { const old = btn.textContent; btn.textContent = 'Copiado!';
    setTimeout(() => btn.textContent = old, 1600); }
}
async function shareLink(url, title) {
  if (navigator.share) { try { await navigator.share({ title, url }); return; }
    catch (e) { if (e && e.name === 'AbortError') return; } }
  await copyText(url);
}
// Decodifica foto da galeria de forma robusta. HEIC/HEIF (Samsung/iPhone)
// é o caso difícil: detecta pelo conteúdo (magic bytes), tenta ler nativo
// e, se não der, converte no navegador com dois conversores em cadeia
// (heic-to, libheif atual; heic2any, antigo, de reserva). Cada etapa que
// falha fica registrada no console p/ depuração; só desiste no fim.
const PHOTO_ERR = 'Não consegui ler essa foto 😕 Tente tirar um print dela e subir o print — ou escolha outra foto.';
function loadImg(src) { return new Promise((ok, bad) => { const img = new Image();
  img.onload = () => ok(img); img.onerror = bad; img.src = src; }); }
function withTimeout(p, ms, stage) {
  let t;
  return Promise.race([p, new Promise((_, bad) => {
    t = setTimeout(() => bad(new Error(stage + ': demorou demais')), ms); })])
    .finally(() => clearTimeout(t)); }
// Android às vezes entrega HEIF com MIME vazio/genérico ou nome sem
// extensão: confere a caixa "ftyp" e as marcas (brands) do arquivo.
const HEIF_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis',
  'hevm', 'hevs', 'mif1', 'mif2', 'msf1', 'avif', 'avis']);
async function sniffHeif(file) {
  try {
    const b = new Uint8Array(await file.slice(0, 64).arrayBuffer());
    const txt = i => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
    if (b.length < 12 || txt(4) !== 'ftyp') return false;
    for (let i = 8; i + 4 <= b.length; i += 4)
      if (HEIF_BRANDS.has(txt(i))) return true;
    return false;
  } catch { return false; }
}
// Carrega script de CDN com timeout, CDN reserva e promessa cacheada;
// se falhar, limpa o cache p/ a próxima foto tentar de novo.
const scriptCache = {};
function loadScript(key, urls, ready) {
  if (ready()) return Promise.resolve();
  if (scriptCache[key]) return scriptCache[key];
  const p = (async () => {
    let lastErr;
    for (const url of urls) {
      try {
        await withTimeout(new Promise((ok, bad) => {
          const sc = document.createElement('script');
          sc.src = url; sc.onload = ok; sc.onerror = bad;
          document.head.append(sc);
        }), 25000, 'carregar conversor');
        if (ready()) return;
        lastErr = new Error('conversor não apareceu: ' + url);
      } catch (e) { lastErr = e; console.warn('[foto] CDN falhou', url, e); }
    }
    throw lastErr || new Error('sem CDN p/ o conversor');
  })();
  scriptCache[key] = p;
  p.catch(() => { if (scriptCache[key] === p) delete scriptCache[key]; });
  return p;
}
// Converte HEIF -> JPEG tentando os dois conversores. Qualidade .82 e
// timeout generoso: foto grande/HDR do Samsung demora e consome memória.
async function convertHeif(file, onStatus) {
  const tries = [
    ['heic-to',
      ['https://cdn.jsdelivr.net/npm/heic-to@1.6.7/dist/iife/heic-to.js',
       'https://unpkg.com/heic-to@1.6.7/dist/iife/heic-to.js'],
      () => typeof window.HeicTo === 'function',
      () => window.HeicTo({ blob: file, type: 'image/jpeg', quality: .82 })],
    ['heic2any',
      ['https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js',
       'https://unpkg.com/heic2any@0.0.4/dist/heic2any.min.js'],
      () => typeof window.heic2any === 'function',
      async () => { const b = await window.heic2any(
        { blob: file, toType: 'image/jpeg', quality: .82, multiple: false });
        return Array.isArray(b) ? b[0] : b; }],
  ];
  let lastErr;
  for (const [name, urls, ready, run] of tries) {
    try {
      if (onStatus) onStatus('Convertendo a foto… pode levar alguns segundos.');
      await loadScript(name, urls, ready);
      const blob = await withTimeout(run(), 90000, 'converter foto');
      if (blob && blob.size) return blob;
      throw new Error('conversor devolveu arquivo vazio');
    } catch (e) { lastErr = e; console.warn('[foto] conversor', name, 'falhou', e); }
  }
  throw lastErr || new Error('nenhum conversor funcionou');
}
// Leitura nativa: createImageBitmap (reduzido p/ arquivo grande, p/ não
// estourar a memória com foto de 50MP), depois <img> e FileReader.
async function decodeNative(file) {
  if (window.createImageBitmap) {
    const big = file.size > 2500000;
    const opts = big
      ? [{ imageOrientation: 'from-image', resizeWidth: 1600, resizeQuality: 'high' },
         { imageOrientation: 'from-image' }, undefined]
      : [{ imageOrientation: 'from-image' },
         { imageOrientation: 'from-image', resizeWidth: 1600, resizeQuality: 'high' },
         undefined];
    for (const o of opts) {
      try { return await createImageBitmap(file, o); }
      catch (e) { console.warn('[foto] createImageBitmap falhou', o, e); }
    }
  }
  const url = URL.createObjectURL(file);
  try { return await loadImg(url); }
  catch (e) { console.warn('[foto] <img> falhou', e); }
  finally { URL.revokeObjectURL(url); }
  const dataUrl = await new Promise((ok, bad) => { const r = new FileReader();
    r.onload = () => ok(r.result); r.onerror = bad; r.readAsDataURL(file); });
  return loadImg(dataUrl);
}
async function decodePhoto(file, onStatus) {
  if (onStatus) onStatus('Lendo a foto…');
  const labelled = /hei[cf]|avif/i.test(file.type || '') ||
    /\.hei[cf]s?$|\.avif$/i.test(file.name || '');
  const isHeif = labelled || await sniffHeif(file);
  // 1) nativo (Chrome do Samsung às vezes lê HEIF direto; JPEG/PNG aqui)
  try { return await decodeNative(file); }
  catch (e) { console.warn('[foto] leitura nativa falhou', e); }
  // 2) converte e lê o JPEG convertido (só p/ HEIF ou tipo desconhecido)
  if (isHeif || !file.type || file.type === 'application/octet-stream') {
    try {
      const jpeg = await convertHeif(file, onStatus);
      return await decodeNative(jpeg);
    } catch (e) { console.warn('[foto] conversão falhou', e); }
  }
  console.error('[foto] não consegui ler', { nome: file.name, tipo: file.type,
    tamanho: file.size, heif: isHeif });
  throw new Error(PHOTO_ERR);
}
// Redimensiona para no máx. 1100px e devolve JPEG 0.88 (dataURL); se o
// canvas falhar (memória), tenta tamanhos menores antes de desistir.
async function photoToDataUrl(file, onStatus) {
  const img = await decodePhoto(file, onStatus);
  try {
    for (const max of [1100, 800, 560]) {
      try {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * k));
        c.height = Math.max(1, Math.round(img.height * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        const out = c.toDataURL('image/jpeg', .88);
        if (out && out.length > 100) return out;
      } catch (e) { console.warn('[foto] canvas', max, 'falhou', e); }
    }
    throw new Error(PHOTO_ERR);
  } finally { if (img.close) img.close(); }
}
// ---------- modo de funcionamento ----------
// Com public/config.js preenchido: Supabase direto do navegador
// (site estático na Vercel/Netlify/Cloudflare Pages, grátis).
// Sem config: servidor local Node/SQLite (npm start), se estiver rodando.
const CFG = window.ACERVO_CONFIG || {};
const SB_ON = /^https:\/\/.+\.supabase\.co/.test(CFG.SUPABASE_URL || '') &&
  (CFG.SUPABASE_ANON_KEY || '').length > 30 && !CFG.SUPABASE_ANON_KEY.includes('COLE_AQUI');
let sb = null;
if (SB_ON && window.supabase) sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);

async function api(path, opts = {}) {
  if (sb) return sbApi(path, opts);
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(data.message || data.error || 'Erro'); e.data = data; throw e; }
  return data;
}

// ---------- camada Supabase (mesmas rotas da API local) ----------
const sbErr = e => new Error(sbMsg(e && e.message));
function sbMsg(m) {
  m = String(m || 'Erro');
  if (/Invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.';
  if (/already registered|already been registered/i.test(m)) return 'Este e-mail já tem conta. Faça login.';
  if (/Email not confirmed/i.test(m)) return 'Confirme seu e-mail pelo link que enviamos e depois entre.';
  if (/profiles_username_key|duplicate key/i.test(m)) return 'Esse @usuário já está em uso. Escolha outro.';
  if (/Password should be/i.test(m)) return 'A senha precisa ter pelo menos 6 caracteres.';
  return m;
}
async function sbUser() { const { data } = await sb.auth.getUser(); return data.user || null; }
async function sbProfile(id) {
  const { data, error } = await sb.from('profiles')
    .select('id,name,username,favorite_team,avatar,privacy,plan,pro_until,is_store,ambassador,is_founder').eq('id', id).maybeSingle();
  if (error) throw sbErr(error); return data;
}
async function sbEnsureProfile(u) {
  let p = await sbProfile(u.id);
  if (!p) { // conta antiga/sem trigger: cria o perfil agora
    const meta = u.user_metadata || {};
    let username = norm(meta.username || (u.email || '').split('@')[0]).replace(/[^a-z0-9._]/g, '');
    if (username.length < 3) username = 'colecionador-' + u.id.slice(0, 6);
    const row = { id: u.id, name: meta.name || meta.full_name || (u.email || '').split('@')[0],
      username, favorite_team: meta.favorite_team || '', avatar: meta.avatar_url || '',
      privacy: 'public' }; // acervo público por padrão
    let r = await sb.from('profiles').insert(row);
    if (r.error) { row.username += '-' + u.id.slice(0, 6);
      r = await sb.from('profiles').insert(row); if (r.error) throw sbErr(r.error); }
    p = await sbProfile(u.id);
  }
  return p;
}
async function sbCounts(id) {
  const [a, b] = await Promise.all([
    sb.from('follows').select('*', { count: 'exact', head: true }).eq('following_id', id),
    sb.from('follows').select('*', { count: 'exact', head: true }).eq('follower_id', id)]);
  return { followers: a.count || 0, following: b.count || 0 };
}
const sbMapUser = (p, extra = {}) => ({ id: p.id, name: p.name || '', username: p.username || '',
  favoriteTeam: p.favorite_team || '', avatar: p.avatar || '', privacy: p.privacy || 'public',
  plan: p.plan || 'free', proUntil: p.pro_until || null,
  isStore: !!(p.is_store ?? p.isStore), ambassador: !!p.ambassador,
  isFounder: !!(p.is_founder ?? p.isFounder), ...extra });
const sbMapShirt = s => ({ ...s, created: Date.parse(s.created_at) || 0 });
async function sbUpload(dataUrl) {
  if (!dataUrl) return '';
  if (!String(dataUrl).startsWith('data:')) return dataUrl;
  const u = await sbUser();
  const blob = await (await fetch(dataUrl)).blob();
  const path = u.id + '/' + (crypto.randomUUID ? crypto.randomUUID() : Date.now()) + '.jpg';
  const { error } = await sb.storage.from('fotos').upload(path, blob, { contentType: 'image/jpeg' });
  if (error) throw sbErr(error);
  return sb.storage.from('fotos').getPublicUrl(path).data.publicUrl;
}
// Sobe várias fotos EM SEQUÊNCIA (sem limite de quantidade): foto já
// hospedada (URL) passa direto; foto nova (dataURL) vai pro Storage.
async function sbUploadMany(photos, onProgress) {
  const urls = [];
  const list = (Array.isArray(photos) ? photos : [])
    .filter(p => typeof p === 'string' && p.trim());
  for (let i = 0; i < list.length; i++) {
    if (onProgress) onProgress(`Enviando foto ${i + 1} de ${list.length}…`);
    urls.push(await sbUpload(list[i].trim()));
  }
  return [...new Set(urls.filter(Boolean))];
}
async function sbMe() {
  const u = await sbUser(); if (!u) return { user: null, google: true };
  const p = await sbEnsureProfile(u);
  const [counts, share] = await Promise.all([sbCounts(u.id), sb.rpc('get_my_share')]);
  return { google: true, user: sbMapUser(p, { email: u.email, ...counts,
    shareCode: share.data || '' }) };
}
async function sbApi(path, opts = {}) {
  const method = opts.method || 'GET', b = opts.body || {};
  const seg = path.split('?')[0].split('/').filter(Boolean); // ['api', ...]
  const need = async () => { const u = await sbUser();
    if (!u) throw new Error('Faça login para continuar.'); return u; };

  if (path === '/api/me' && method === 'GET') return sbMe();
  if (path === '/api/register') {
    const { data, error } = await sb.auth.signUp({ email: b.email, password: b.password,
      options: { data: { name: b.name || '', username: b.username || '',
        favorite_team: b.favoriteTeam || '' },
        emailRedirectTo: location.origin + location.pathname } });
    if (error) throw sbErr(error);
    if (!data.session) throw new Error('Conta criada! Confirme pelo link no seu e-mail e depois entre.');
    return sbMe();
  }
  if (path === '/api/login') {
    const { error } = await sb.auth.signInWithPassword({ email: b.email, password: b.password });
    if (error) throw sbErr(error); return sbMe();
  }
  if (path === '/api/logout') { await sb.auth.signOut(); return { ok: true }; }
  if (path === '/api/me' && method === 'PATCH') {
    const u = await need(); const row = {};
    if (b.name !== undefined) row.name = b.name;
    if (b.favoriteTeam !== undefined) row.favorite_team = b.favoriteTeam;
    if (b.privacy !== undefined) row.privacy = b.privacy;
    if (b.username !== undefined) {
      const un = String(b.username).trim().toLowerCase().replace(/^@/, '');
      if (!/^[a-z0-9._]{3,30}$/.test(un))
        throw new Error('@usuário: use 3 a 30 letras minúsculas, números, ponto ou underline.');
      row.username = un;
    }
    if (b.avatar !== undefined) row.avatar = await sbUpload(b.avatar);
    const { error } = await sb.from('profiles').update(row).eq('id', u.id);
    if (error) throw sbErr(error); return sbMe();
  }
  if (path === '/api/me/password') {
    const u = await need();
    const chk = await sb.auth.signInWithPassword({ email: u.email, password: b.current });
    if (chk.error) throw new Error('Senha atual incorreta.');
    const { error } = await sb.auth.updateUser({ password: b.next });
    if (error) throw sbErr(error); return { ok: true };
  }
  if (path === '/api/me/share') {
    await need();
    const { data, error } = await sb.rpc('set_my_share', { p_on: !!b.on });
    if (error) throw sbErr(error);
    return { shareCode: data || '',
      url: data ? location.origin + '/?colecao=' + data : '' };
  }
  if (seg[1] === 'shared') {
    const { data, error } = await sb.rpc('get_shared_collection', { p_code: seg[2] });
    if (error) throw sbErr(error);
    if (!data) throw new Error('Link de coleção não encontrado ou desativado.');
    return { owner: { name: data.owner.name, username: data.owner.username,
        favoriteTeam: data.owner.favorite_team, avatar: data.owner.avatar },
      shirts: (data.shirts || []).map(sbMapShirt) };
  }
  if (path === '/api/shirts' && method === 'GET') {
    const u = await need();
    const { data, error } = await sb.from('shirts').select('*')
      .eq('user_id', u.id).order('created_at');
    if (error) throw sbErr(error); return { shirts: data.map(sbMapShirt) };
  }
  if (path === '/api/stats') {
    const { shirts: mine } = await sbApi('/api/shirts');
    const byTeam = {}, byDecade = {};
    let totalPaid = 0, totalEst = 0;
    for (const s of mine.filter(x => x.status !== 'quero')) {
      byTeam[s.team] = (byTeam[s.team] || 0) + 1;
      const y = parseInt(s.season, 10);
      if (y) { const d = Math.floor(y / 10) * 10 + 's'; byDecade[d] = (byDecade[d] || 0) + 1; }
      totalPaid += +s.price_paid || 0; totalEst += +s.est_value || 0;
    }
    return { tenho: mine.filter(s => s.status !== 'quero').length,
      quero: mine.filter(s => s.status === 'quero').length,
      totalPaid, totalEst, byTeam, byDecade };
  }
  if (seg[1] === 'shirts' && (method === 'POST' || method === 'PUT' || method === 'DELETE')) {
    const u = await need();
    if (method === 'DELETE') {
      const { error } = await sb.from('shirts').delete().eq('id', seg[2]).eq('user_id', u.id);
      if (error) throw sbErr(error); return { ok: true };
    }
    const row = { team: b.team, season: b.season || '', type: b.type || 'Titular',
      brand: b.brand || '', size: b.size || '', player: b.player || '', number: b.number || '',
      cond: b.cond || '', status: b.status || 'tenho', notes: b.notes || '', link: b.link || '',
      price_paid: b.pricePaid ?? null, est_value: b.estValue ?? null };
    if (b.curiosidades !== undefined) {
      if (String(b.curiosidades).length > 2000)
        throw new Error('Curiosidades muito longas (máx. 2000 caracteres).');
      row.curiosidades = String(b.curiosidades || '');
    }
    if (b.photo !== undefined) row.photo = await sbUpload(b.photo);
    if (method === 'POST') {
      if (!b.force) {
        const { data: mine } = await sb.from('shirts').select('team,season,type').eq('user_id', u.id);
        if ((mine || []).some(s => norm(s.team) === norm(row.team) &&
            (s.season || '') === row.season && (s.type || '') === row.type)) {
          const e = new Error('Você já tem essa camisa cadastrada (' + row.team + ' ' +
            row.season + ' ' + row.type + '). Cadastrar mesmo assim?');
          e.data = { error: 'duplicada' }; throw e;
        }
      }
      const { data, error } = await sb.from('shirts')
        .insert({ ...row, user_id: u.id }).select().single();
      if (error) throw sbErr(error); return { shirt: sbMapShirt(data) };
    }
    const { error } = await sb.from('shirts').update(row).eq('id', seg[2]).eq('user_id', u.id);
    if (error) throw sbErr(error); return { ok: true };
  }
  if (path === '/api/listings' && method === 'GET') {
    const u = await need();
    const { data, error } = await sb.from('listings')
      .select('*, seller:profiles!listings_user_id_fkey(name,username,avatar,favorite_team,plan,pro_until,is_store,ambassador,is_founder)')
      .order('created_at', { ascending: false });
    if (error) throw sbErr(error);
    return { myId: u.id, listings: sortListings(data.map(l => ({ ...l,
      photos: listingPhotos(l), photo: listingCover(l),
      kind: listingKind(l), notes: listingNotes(l),
      seller_name: l.seller ? l.seller.name : '', seller_username: l.seller ? l.seller.username : '',
      seller_plan: l.seller ? l.seller.plan : 'free',
      seller_pro_until: l.seller ? l.seller.pro_until : null,
      seller_is_store: !!(l.seller && l.seller.is_store),
      seller_ambassador: !!(l.seller && l.seller.ambassador),
      seller_is_founder: !!(l.seller && l.seller.is_founder) }))) };
  }
  if (seg[1] === 'listings' && method !== 'GET') {
    const u = await need();
    // plano gratuito: no máx. 5 anúncios ativos (publicar novo ou reativar)
    const checkAdLimit = async excludeId => {
      const p = await sbProfile(u.id);
      if (isPro(p)) return;
      let q = sb.from('listings').select('*', { count: 'exact', head: true })
        .eq('user_id', u.id).eq('status', 'ativo');
      if (excludeId) q = q.neq('id', excludeId);
      const { count } = await q;
      if ((count || 0) >= FREE_AD_LIMIT) throw new Error(AD_LIMIT_MSG);
    };
    if (method === 'DELETE') {
      const { error } = await sb.from('listings').delete().eq('id', seg[2]).eq('user_id', u.id);
      if (error) throw sbErr(error); return { ok: true };
    }
    if (method === 'PATCH') {
      if (b.status === 'ativo') await checkAdLimit(seg[2]);
      const { error } = await sb.from('listings').update({ status: b.status })
        .eq('id', seg[2]).eq('user_id', u.id);
      if (error) throw sbErr(error); return { ok: true };
    }
    const whats = String(b.whatsapp || '').replace(/\D/g, '');
    if (whats.length < 10) throw new Error('Informe seu WhatsApp com DDD (ex.: 5524999999999).');
    // Tipo obrigatório (novo e edição de antigo sem tipo) e observações
    // opcionais — validar antes de subir fotos, pra não desperdiçar upload.
    const kind = parseListingKind(b.kind);
    const notes = parseListingNotes(b.notes);
    const row = { team: b.team, season: b.season || '', type: b.type || '', size: b.size || '',
      cond: b.cond || '', price: b.price ?? null, city: b.city || '', whatsapp: whats, kind };
    if (notes !== undefined) row.notes = notes;
    else if (method === 'POST') row.notes = '';
    // Fotos: várias, sem limite máximo, mínimo 1. Aceita a lista nova
    // (photos), a foto única antiga (photo) e a foto da camisa de origem.
    // photo fica sincronizada com a primeira (capa) p/ leitura antiga.
    let photosIn = Array.isArray(b.photos) ? b.photos
      : (b.photo ? [b.photo] : null);
    if (method === 'POST' && !(photosIn && photosIn.length) && b.shirtId) {
      const { data: sh } = await sb.from('shirts').select('photo').eq('id', b.shirtId).maybeSingle();
      if (sh && sh.photo) photosIn = [sh.photo];
    }
    if (b.shirtId) row.shirt_id = b.shirtId;
    if ((photosIn !== null || method === 'POST') &&
        !(photosIn || []).some(p => typeof p === 'string' && p.trim()))
      throw new Error('Adicione pelo menos 1 foto da camisa para publicar o anúncio.');
    if (method === 'POST') await checkAdLimit();
    if (photosIn !== null || method === 'POST') {
      const urls = await sbUploadMany(photosIn || [],
        typeof b._onProgress === 'function' ? b._onProgress : null);
      if (!urls.length)
        throw new Error('Adicione pelo menos 1 foto da camisa para publicar o anúncio.');
      row.photos = urls;
      row.photo = urls[0];
    }
    if (method === 'POST') {
      const { error } = await sb.from('listings').insert({ ...row, user_id: u.id });
      if (error) throw sbErr(error); return { ok: true };
    }
    const { error } = await sb.from('listings').update(row).eq('id', seg[2]).eq('user_id', u.id);
    if (error) throw sbErr(error); return { ok: true };
  }
  if (seg[1] === 'users' && method === 'GET' && seg[2]) {
    const u = await sbUser();
    if (!u) { // visitante sem login: só perfil público, via função segura no banco
      const { data, error } = await sb.rpc('get_public_profile',
        { p_username: decodeURIComponent(seg[2]).toLowerCase() });
      if (error) throw new Error('Perfil público indisponível no momento. Faça login para ver.');
      if (!data) throw new Error('Usuário não encontrado.');
      return { user: sbMapUser(data.user, { followers: data.followers || 0,
          following: data.following || 0, isMe: false, followingHim: false }),
        shirts: data.shirts === null ? null : (data.shirts || []).map(sbMapShirt),
        followersList: [], followingList: [] };
    }
    const { data: p, error } = await sb.from('profiles')
      .select('id,name,username,favorite_team,avatar,privacy,plan,pro_until,is_store,ambassador,is_founder')
      .eq('username', decodeURIComponent(seg[2]).toLowerCase()).maybeSingle();
    if (error) throw sbErr(error);
    if (!p) throw new Error('Usuário não encontrado.');
    const [counts, fol, folBack, followers, following] = await Promise.all([sbCounts(p.id),
      sb.from('follows').select('*').eq('follower_id', u.id).eq('following_id', p.id),
      sb.from('follows').select('*').eq('follower_id', p.id).eq('following_id', u.id),
      sb.from('follows').select('follower_id').eq('following_id', p.id),
      sb.from('follows').select('following_id').eq('follower_id', p.id)]);
    const isMe = p.id === u.id, followingHim = (fol.data || []).length > 0;
    const mutual = followingHim && (folBack.data || []).length > 0; // follow mútuo libera até 'private'
    let shirtsList = null;
    if (isMe || mutual || p.privacy === 'public' || (p.privacy === 'followers' && followingHim)) {
      const { data } = await sb.from('shirts').select('*').eq('user_id', p.id).order('created_at');
      shirtsList = (data || []).map(sbMapShirt);
    }
    const people = async ids => {
      if (!ids.length) return [];
      const { data } = await sb.from('profiles')
        .select('id,name,username,favorite_team,avatar,privacy,plan,pro_until,is_store,ambassador,is_founder').in('id', ids);
      const mine = new Set(((await sb.from('follows').select('following_id')
        .eq('follower_id', u.id)).data || []).map(x => x.following_id));
      return (data || []).map(x => sbMapUser(x,
        { followers: 0, following: 0, followingHim: mine.has(x.id), isMe: x.id === u.id }));
    };
    return { user: sbMapUser(p, { ...counts, isMe, followingHim }),
      shirts: shirtsList,
      followersList: await people((followers.data || []).map(x => x.follower_id)),
      followingList: await people((following.data || []).map(x => x.following_id)) };
  }
  if (seg[1] === 'users' && method === 'GET') {
    const u = await need();
    const q = decodeURIComponent((path.split('q=')[1] || '')).trim();
    let query = sb.from('profiles').select('id,name,username,favorite_team,avatar,privacy,plan,pro_until,is_store,ambassador,is_founder').limit(30);
    if (q) { const like = '%' + q.replace(/[%_,()]/g, '') + '%';
      query = query.or(`name.ilike.${like},username.ilike.${like},favorite_team.ilike.${like}`); }
    const { data, error } = await query;
    if (error) throw sbErr(error);
    const mine = new Set(((await sb.from('follows').select('following_id')
      .eq('follower_id', u.id)).data || []).map(x => x.following_id));
    const users = [];
    for (const p of data || []) users.push(sbMapUser(p,
      { ...(await sbCounts(p.id)), followingHim: mine.has(p.id), isMe: p.id === u.id }));
    return { users };
  }
  if (seg[1] === 'follow') {
    const u = await need();
    if (method === 'POST') {
      const { error } = await sb.from('follows')
        .insert({ follower_id: u.id, following_id: seg[2] });
      if (error && !/duplicate/i.test(error.message)) throw sbErr(error);
    } else {
      const { error } = await sb.from('follows').delete()
        .eq('follower_id', u.id).eq('following_id', seg[2]);
      if (error) throw sbErr(error);
    }
    return { ok: true };
  }
  if (path === '/api/notifications' && method === 'GET') {
    const u = await need();
    const { data, error } = await sb.from('notifications')
      .select('id,type,payload,read_at,created_at,actor:profiles!notifications_actor_id_fkey(name,username,avatar)')
      .eq('user_id', u.id).order('created_at', { ascending: false }).limit(50);
    if (error) throw sbErr(error);
    return { notifications: (data || []).map(n => ({ id: n.id, type: n.type,
      payload: n.payload || {}, read_at: n.read_at, created_at: n.created_at,
      actor: n.actor ? { name: n.actor.name, username: n.actor.username,
        avatar: n.actor.avatar } : null })) };
  }
  if (path === '/api/notifications/unread') {
    const u = await need();
    const { count, error } = await sb.from('notifications')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', u.id).is('read_at', null);
    if (error) throw sbErr(error);
    return { unread: count || 0 };
  }
  if (path === '/api/notifications/read' && method === 'POST') {
    const u = await need();
    const { error } = await sb.from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('user_id', u.id).is('read_at', null);
    if (error) throw sbErr(error);
    return { ok: true };
  }
  if (path.startsWith('/api/feed')) {
    const u = await need();
    const offset = Math.max(0, parseInt((path.split('offset=')[1] || '0'), 10) || 0);
    const PAGE = 20;
    const { data: fol } = await sb.from('follows').select('following_id').eq('follower_id', u.id);
    const ids = (fol || []).map(x => x.following_id);
    if (!ids.length) return { shirts: [], hasMore: false, following: 0 };
    // RLS das camisas filtra as invisíveis (privacidade/follow mútuo)
    const { data, error } = await sb.from('shirts').select('*').in('user_id', ids)
      .order('created_at', { ascending: false }).range(offset, offset + PAGE); // 1 a mais p/ saber se tem próxima página
    if (error) throw sbErr(error);
    const page = (data || []).slice(0, PAGE);
    const shirtIds = page.map(s => s.id);
    const [{ data: owners }, { data: likeRows }, { data: commentRows }] = await Promise.all([
      sb.from('profiles').select('id,name,username,avatar,plan,pro_until,is_store,ambassador,is_founder').in('id', ids),
      shirtIds.length ? sb.from('likes').select('shirt_id,user_id').in('shirt_id', shirtIds)
        : Promise.resolve({ data: [] }),
      shirtIds.length ? sb.from('comments')
        .select('id,shirt_id,user_id,body,created_at,author:profiles!comments_user_id_fkey(name,username,avatar,plan,pro_until,is_store,ambassador,is_founder)')
        .in('shirt_id', shirtIds).order('created_at')
        : Promise.resolve({ data: [] })]);
    const ownerById = Object.fromEntries((owners || []).map(o => [o.id, o]));
    const likesOf = {}, commentsOf = {};
    for (const l of likeRows || []) (likesOf[l.shirt_id] ||= []).push(l.user_id);
    for (const c of commentRows || []) (commentsOf[c.shirt_id] ||= []).push(
      { id: c.id, user_id: c.user_id, body: c.body, created_at: c.created_at,
        author: c.author ? { name: c.author.name, username: c.author.username,
          avatar: c.author.avatar, plan: c.author.plan, pro_until: c.author.pro_until,
          is_store: c.author.is_store, ambassador: c.author.ambassador,
          is_founder: c.author.is_founder } : null });
    return { hasMore: (data || []).length > PAGE, following: ids.length,
      shirts: page.map(s => { const o = ownerById[s.user_id] || {};
        const likers = likesOf[s.id] || [];
        return { ...sbMapShirt(s), owner_name: o.name || '', owner_username: o.username || '',
          owner_avatar: o.avatar || '', owner_pro: isPro(o),
          owner_is_store: !!o.is_store, owner_ambassador: !!o.ambassador,
          owner_is_founder: !!o.is_founder,
          likes: likers.length, liked: likers.includes(u.id),
          comments: commentsOf[s.id] || [] }; }) };
  }
  if (seg[1] === 'shirt-social' && seg[2] && method === 'GET') {
    const u = await need();
    // RLS de likes/comments só devolve linhas de camisas visíveis p/ o usuário
    const [{ data: likeRows, error: likeErr }, { data: commentRows, error: commentErr }] =
      await Promise.all([
        sb.from('likes').select('user_id').eq('shirt_id', seg[2]),
        sb.from('comments')
          .select('id,shirt_id,user_id,body,created_at,author:profiles!comments_user_id_fkey(name,username,avatar,plan,pro_until,is_store,ambassador,is_founder)')
          .eq('shirt_id', seg[2]).order('created_at')]);
    if (likeErr) throw sbErr(likeErr);
    if (commentErr) throw sbErr(commentErr);
    const likers = (likeRows || []).map(l => l.user_id);
    return { likes: likers.length, liked: likers.includes(u.id),
      comments: (commentRows || []).map(c => ({ id: c.id, user_id: c.user_id,
        body: c.body, created_at: c.created_at,
        author: c.author ? { name: c.author.name, username: c.author.username,
          avatar: c.author.avatar, plan: c.author.plan, pro_until: c.author.pro_until,
          is_store: c.author.is_store, ambassador: c.author.ambassador,
          is_founder: c.author.is_founder } : null })) };
  }
  if (seg[1] === 'shirt-photos' && seg[2]) {
    const u = await need();
    if (method === 'GET') { // seg[2] = id da camisa; RLS filtra as invisíveis
      const { data, error } = await sb.from('shirt_photos')
        .select('id,shirt_id,user_id,kind,photo,caption,created_at')
        .eq('shirt_id', seg[2]).order('created_at');
      if (error) throw sbErr(error);
      return { photos: data || [] };
    }
    if (method === 'POST') { // seg[2] = id da camisa (só o dono adiciona)
      const kind = b.kind === 'jogador' ? 'jogador' : b.kind === 'uso' ? 'uso' : '';
      if (!kind) throw new Error('Tipo de foto inválido.');
      const caption = String(b.caption || '').trim();
      if (caption.length > 120) throw new Error('Legenda muito longa (máx. 120 caracteres).');
      if (kind === 'jogador' && !caption)
        throw new Error('Informe o nome do jogador na legenda.');
      if (!b.photo) throw new Error('Escolha uma foto.');
      const { data: shirt } = await sb.from('shirts').select('id')
        .eq('id', seg[2]).eq('user_id', u.id).maybeSingle();
      if (!shirt) throw new Error('Só o dono da camisa pode adicionar fotos.');
      const { count } = await sb.from('shirt_photos')
        .select('*', { count: 'exact', head: true })
        .eq('shirt_id', seg[2]).eq('kind', kind);
      if ((count || 0) >= 12)
        throw new Error('Limite de 12 fotos por seção nesta camisa.');
      const photo = await sbUpload(b.photo);
      const { data, error } = await sb.from('shirt_photos')
        .insert({ shirt_id: seg[2], user_id: u.id, kind, photo, caption })
        .select().single();
      if (error) throw sbErr(error);
      return { photo: data };
    }
    if (method === 'DELETE') { // seg[2] = id da foto
      const { error } = await sb.from('shirt_photos').delete()
        .eq('id', seg[2]).eq('user_id', u.id);
      if (error) throw sbErr(error);
      return { ok: true };
    }
  }
  if (seg[1] === 'like' && seg[2]) {
    const u = await need();
    if (method === 'POST') {
      const { error } = await sb.from('likes')
        .insert({ user_id: u.id, shirt_id: seg[2] });
      if (error && !/duplicate/i.test(error.message)) throw sbErr(error);
    } else if (method === 'DELETE') {
      const { error } = await sb.from('likes').delete()
        .eq('user_id', u.id).eq('shirt_id', seg[2]);
      if (error) throw sbErr(error);
    }
    return { ok: true };
  }
  if (seg[1] === 'comments' && seg[2]) {
    const u = await need();
    if (method === 'POST') { // seg[2] = id da camisa
      const body = String(b.body || '').trim();
      if (!body) throw new Error('Escreva um comentário.');
      if (body.length > 500) throw new Error('Comentário muito longo (máx. 500 caracteres).');
      const { data, error } = await sb.from('comments')
        .insert({ user_id: u.id, shirt_id: seg[2], body }).select().single();
      if (error) throw sbErr(error);
      return { comment: { id: data.id, user_id: data.user_id, body: data.body,
        created_at: data.created_at,
        author: { name: me ? me.name : '', username: me ? me.username : '',
          avatar: me ? me.avatar : '' } } };
    }
    if (method === 'DELETE') { // seg[2] = id do comentário
      const { error } = await sb.from('comments').delete().eq('id', seg[2]);
      if (error) throw sbErr(error);
      return { ok: true };
    }
  }
  if (path === '/api/import-starter' && method === 'POST') {
    const u = await need();
    const starter = await (await fetch('/seed-camisas.json')).json();
    const { data: mine } = await sb.from('shirts').select('team,season,type').eq('user_id', u.id);
    const has = new Set((mine || []).map(s => norm(s.team) + '|' + s.season + '|' + s.type));
    const rows = starter.filter(s => !has.has(norm(s.team) + '|' + (s.season || '') + '|' + s.type))
      .map(s => ({ user_id: u.id, team: s.team, season: s.season || '', type: s.type || 'Titular',
        brand: s.brand || '', size: s.size || '', number: s.number || '', status: s.status,
        notes: s.notes || '', photo: s.photo ? new URL(s.photo, location.href).href : '' }));
    if (rows.length) { const { error } = await sb.from('shirts').insert(rows);
      if (error) throw sbErr(error); }
    return { added: rows.length };
  }
  throw new Error('Recurso não disponível neste modo.');
}
const avatarHtml = (u, sm) => u && u.avatar
  ? `<img class="avatar ${sm ? 'sm' : ''}" src="${esc(u.avatar)}" alt="">`
  : `<div class="avatar ${sm ? 'sm' : ''}">👕</div>`;
const shirtCard = (s, onclick) => `
  <button class="item" ${onclick ? `onclick="${onclick}"` : ''}>
    <div class="pic">${s.photo ? `<img src="${esc(s.photo)}" alt="" loading="lazy">` : esc(s.number || '👕')}</div>
    <div class="info"><h3>${esc(s.team)}</h3>
      <div>${esc([s.season, s.type].filter(Boolean).join(' · '))}</div>
      <div class="mut">${esc([s.size && 'Tam. ' + s.size, playerLabel(s)].filter(Boolean).join(' · '))}</div>
      ${s.status === 'quero' ? '<span class="want">Quero</span>' : ''}
    </div></button>`;

// ---------- autenticação ----------
function authScreen(mode = 'login') {
  menu.hidden = true;
  const reg = mode === 'register';
  app.innerHTML = `<div class="auth card">
    <img class="logo" src="/logo.png" alt="Acervo de Camisas">
    <p class="mut">Catalogue suas camisas, siga colecionadores e negocie no marketplace. Grátis.</p>
    <form id="authf">
      ${reg ? `<label class="full">Nome<input name="name" required autocomplete="name"></label>
      <label class="full">@usuário (opcional)<input name="username" placeholder="seu.nome" autocomplete="username"></label>
      <label class="full">Time que torce<input name="favoriteTeam" list="teams" placeholder="Ex.: Flamengo"></label>` : ''}
      <label class="full">E-mail<input name="email" type="email" required autocomplete="email"></label>
      <label class="full">Senha<input name="password" type="password" required minlength="6"
        autocomplete="${reg ? 'new-password' : 'current-password'}"></label>
      <p class="err full" id="autherr"></p>
      <button class="pri full">${reg ? 'Criar conta grátis' : 'Entrar'}</button>
    </form>
    <datalist id="teams">${['Flamengo','Corinthians','São Paulo','Palmeiras','Santos','Grêmio','Internacional','Atlético Mineiro','Cruzeiro','Botafogo','Fluminense','Vasco','Bahia','Fortaleza','Angra dos Reis EC','Borussia Dortmund','Real Madrid','Barcelona'].map(t => `<option value="${t}">`).join('')}</datalist>
    <p class="center"><button type="button" id="google" style="width:100%">Entrar com Google${googleOn ? '' : ' (em breve neste servidor)'}</button></p>
    ${reg ? '' : '<p class="center mut"><a href="#" id="forgot">Esqueci minha senha</a></p>'}
    <p class="center mut">${reg ? 'Já tem conta?' : 'Ainda não tem conta?'}
      <a href="#" id="swap">${reg ? 'Entrar' : 'Criar conta grátis'}</a></p></div>`;
  $('#swap').onclick = e => { e.preventDefault(); authScreen(reg ? 'login' : 'register'); };
  $('#google').onclick = async () => {
    if (sb) { const { error } = await sb.auth.signInWithOAuth({ provider: 'google',
        options: { redirectTo: location.origin + location.pathname } });
      if (error) $('#autherr').textContent = sbMsg(error.message); }
    else location.href = '/auth/google'; };
  const fg = $('#forgot'); if (fg) fg.onclick = async e => { e.preventDefault();
    const email = document.querySelector('input[name=email]').value.trim();
    if (!email) { $('#autherr').textContent = 'Digite seu e-mail acima primeiro.'; return; }
    if (sb) { const { error } = await sb.auth.resetPasswordForEmail(email,
        { redirectTo: location.origin + location.pathname });
      $('#autherr').textContent = error ? sbMsg(error.message)
        : 'Enviamos um link de recuperação para ' + email + '.'; }
    else $('#autherr').textContent = 'Recuperação por e-mail disponível na versão online (Supabase).'; };
  $('#authf').onsubmit = async e => { e.preventDefault();
    const b = Object.fromEntries(new FormData(e.target));
    try { const r = await api(reg ? '/api/register' : '/api/login', { method: 'POST', body: b });
      me = r.user; start();
    } catch (err) { $('#autherr').textContent = err.message; } };
}

// ---------- navegação ----------
function setupMenu() {
  // aba de notificações (sino + badge de não lidas), antes do Perfil
  if (!menu.querySelector('[data-tab="notificacoes"]')) {
    const btn = document.createElement('button');
    btn.dataset.tab = 'notificacoes';
    btn.innerHTML = '🔔<span class="nbadge" id="nbadge" hidden></span><span>Notificações</span>';
    menu.insertBefore(btn, menu.querySelector('[data-tab="perfil"]'));
  }
  menu.querySelectorAll('button').forEach(b => b.onclick = () => {
    tab = b.dataset.tab; viewUser = null; history.replaceState(null, '', '/'); render(); });
}
function start() {
  menu.hidden = false;
  setupMenu();
  render();
}
function render() {
  menu.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab && !viewUser));
  if (tab !== 'notificacoes') refreshNotifBadge(); // poll leve ao trocar de aba
  if (sharedView) return sharedScreen();
  if (viewUser) return publicProfile(viewUser);
  ({ acervo: acervoScreen, market: marketScreen, seguindo: seguindoScreen,
     notificacoes: notificacoesScreen, perfil: perfilScreen })[tab]();
}

// ---------- notificações ----------
let notifUnread = 0;
function setNotifBadge(n) {
  notifUnread = n;
  const b = $('#nbadge'); if (!b) return;
  b.hidden = !n; b.textContent = n > 99 ? '99+' : n;
}
async function refreshNotifBadge() {
  if (!sb || !me) return;
  try { setNotifBadge((await api('/api/notifications/unread')).unread || 0); }
  catch { /* tabela ainda não criada ou sem rede: badge fica como está */ }
}
function relTime(iso) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return 'agora mesmo';
  if (s < 3600) { const m = Math.floor(s / 60); return `há ${m} min`; }
  if (s < 86400) { const h = Math.floor(s / 3600); return `há ${h} h`; }
  if (s < 604800) { const d = Math.floor(s / 86400); return `há ${d} dia${d === 1 ? '' : 's'}`; }
  return new Date(iso).toLocaleDateString('pt-BR');
}
function notifText(n) {
  const who = n.actor ? `<b>${esc(n.actor.name)}</b>` : 'Alguém';
  if (n.type === 'follow') return `${who} começou a te seguir`;
  // tipos futuros (camisa nova, anúncio da lista de desejos…) entram aqui
  return esc((n.payload && n.payload.text) || 'Nova notificação');
}
async function notificacoesScreen() {
  app.innerHTML = '<h1>Notificações</h1><p class="mut">Carregando…</p>';
  if (!sb) { app.innerHTML = `<h1>Notificações</h1>
    <div class="empty"><p class="mut">Disponível na versão online do app.</p></div>`; return; }
  let list;
  try { list = (await api('/api/notifications')).notifications; }
  catch (e) { app.innerHTML = `<h1>Notificações</h1>
    <div class="empty"><p class="mut">${esc(e.message)}</p></div>`; return; }
  app.innerHTML = `<h1>Notificações</h1>` + (list.length ? list.map(n => `
    <button class="notif${n.read_at ? '' : ' nova'}"
      ${n.actor && n.actor.username ? `onclick="openUser('${esc(n.actor.username)}')"` : ''}>
      ${avatarHtml(n.actor, true)}
      <span class="grow">${notifText(n)}
        ${n.actor && n.actor.username ? `<br><span class="mut">@${esc(n.actor.username)}</span>` : ''}</span>
      <time>${relTime(n.created_at)}</time>
    </button>`).join('')
    : `<div class="empty"><h2>Nenhuma notificação ainda 🔔</h2>
       <p class="mut">Quando alguém começar a te seguir, aparece aqui.</p></div>`);
  // abrir a aba marca tudo como lido (as novas continuam destacadas nesta visita)
  if (list.some(n => !n.read_at))
    api('/api/notifications/read', { method: 'POST' })
      .then(() => setNotifBadge(0)).catch(() => {});
}

// ---------- meu acervo ----------
let filter = { q: '', status: '', sort: 'new' };
async function acervoScreen() {
  app.innerHTML = '<p class="mut">Carregando seu acervo…</p>';
  const [rShirts, rMe] = await Promise.all([api('/api/shirts'),
    api('/api/me').catch(() => null)]); // seguidores/privacidade frescos
  shirts = rShirts.shirts;
  if (rMe && rMe.user) me = rMe.user;
  const tenho = shirts.filter(s => s.status !== 'quero').length;
  const seguidores = me.followers || 0;
  const avisoPriv = !privBannerOff && me.privacy !== 'public' && seguidores >= 1 ? `
    <div class="card aviso" id="privbanner">
      <p>👀 Você já tem <b>${seguidores} seguidor${seguidores === 1 ? '' : 'es'}</b>
        querendo acompanhar seu acervo! ${me.privacy === 'followers'
          ? 'Hoje só quem te segue vê suas camisas — deixe público pra todo mundo ver pelo seu link.'
          : 'Seu acervo está privado — hoje só vê quem você segue de volta. Deixe público pra todo mundo ver pelo seu link.'}</p>
      <p class="row"><button class="pri" id="privpublic">Deixar público</button>
        <button id="privlater">Agora não</button></p>
      <p class="err" id="priverr"></p>
    </div>` : '';
  app.innerHTML = `
    <img class="logo sm" src="/logo.png" alt="Acervo de Camisas">
    ${avisoPriv}
    <p class="mut">${tenho} camisa${tenho === 1 ? '' : 's'} na sua lista · ${shirts.length - tenho} na lista de desejos</p>
    <p>${planCard(me)}</p>
    <p class="mut">${esc(me.name)}${me.username ? ' · @' + esc(me.username) : ''}${me.favoriteTeam ? ' · torce para o ' + esc(me.favoriteTeam) : ''}</p>
    <div class="bar">
      <button class="pri addbig" id="add">+ Adicionar camisa</button>
      <button id="theme">${document.body.classList.contains('dark') ? 'Tema claro' : 'Tema escuro'}</button>
      <button id="stats">Estatísticas</button>
      <button id="share">Compartilhar</button>
      <button id="card">Gerar card</button>
      <button id="pdf">Baixar PDF</button>
    </div>
    <div class="bar">
      <input type="search" id="q" placeholder="Buscar time, temporada, jogador" value="${esc(filter.q)}">
      <select id="fs"><option value="">Todas</option>
        <option value="tenho" ${filter.status === 'tenho' ? 'selected' : ''}>Tenho</option>
        <option value="quero" ${filter.status === 'quero' ? 'selected' : ''}>Quero</option></select>
      <select id="ord">
        ${[['az','Time (A–Z)'],['za','Time (Z–A)'],['new','Ano (mais novo)'],['old','Ano (mais antigo)'],['add','Recentes']]
          .map(([v, l]) => `<option value="${v}" ${filter.sort === v ? 'selected' : ''}>${l}</option>`).join('')}
      </select>
      <button id="csv">Baixar planilha (CSV)</button>
    </div>
    <div id="grid"></div>`;
  const draw = () => {
    let list = shirts.filter(s => (!filter.status || s.status === filter.status) &&
      norm([s.team, s.season, s.type, s.brand, s.player, s.number, s.size].join(' ')).includes(norm(filter.q)));
    const byName = (a, b) => norm(a.team).localeCompare(norm(b.team));
    const byYear = (a, b, d) => d * String(a.season).localeCompare(String(b.season)) || byName(a, b);
    list.sort({ az: (a, b) => byName(a, b) || byYear(a, b, -1), za: (a, b) => byName(b, a),
      new: (a, b) => byYear(a, b, -1), old: (a, b) => byYear(a, b, 1),
      add: (a, b) => b.created - a.created }[filter.sort]);
    $('#grid').innerHTML = list.length
      ? `<div class="grid">${list.map(s => shirtCard(s, `openShirt(${s.id})`)).join('')}</div>`
      : `<div class="empty"><h2>${shirts.length ? 'Nada encontrado' : 'Nenhuma camisa ainda'}</h2>
         <p class="mut">Toque em “Adicionar camisa” para cadastrar.</p>
         </div>`;
    window._shown = list;
  };
  draw();
  const pb = $('#privbanner');
  if (pb) {
    $('#privlater').onclick = () => { privBannerOff = true; pb.remove(); };
    $('#privpublic').onclick = async e => {
      e.target.disabled = true; e.target.textContent = 'Salvando…';
      try {
        me = (await api('/api/me', { method: 'PATCH', body: { privacy: 'public' } })).user;
        pb.innerHTML = '<p>✅ Pronto! Seu acervo agora está <b>público</b> — seus seguidores já podem ver suas camisas.</p>';
      } catch (err) {
        e.target.disabled = false; e.target.textContent = 'Deixar público';
        $('#priverr').textContent = err.message;
      }
    };
  }
  const st = $('#starter'); if (st) st.onclick = async () => { st.disabled = true;
    st.textContent = 'Importando…';
    try { const r = await api('/api/import-starter', { method: 'POST' });
      alert(r.added + ' camisa(s) importada(s).'); render(); }
    catch (e) { alert(e.message); st.disabled = false; } };
  $('#q').oninput = e => { filter.q = e.target.value; draw(); };
  $('#fs').onchange = e => { filter.status = e.target.value; draw(); };
  $('#ord').onchange = e => { filter.sort = e.target.value; draw(); };
  $('#add').onclick = () => shirtForm();
  $('#theme').onclick = () => { document.body.classList.toggle('dark');
    localStorage.theme = document.body.classList.contains('dark') ? 'dark' : 'light'; render(); };
  $('#stats').onclick = statsDialog;
  $('#share').onclick = shareDialog;
  $('#card').onclick = cardDialog;
  $('#csv').onclick = exportCsv;
  $('#pdf').onclick = pdfDialog;
}
window.openShirt = id => { const s = shirts.find(x => x.id === id);
  if (s) shirtPost(s, me); };

// ---------- postagem da camisa (detalhe estilo feed) ----------
let postToken = 0;
function sellShirt(s) { dlg.close(); tab = 'market';
  render().then(() => listingForm(null, s)); }
// ---------- história da camisa (fotos usando, jogadores, curiosidades) ----------
const HISTORY_LIMIT = 12;
const historyPhotoHtml = (p, own) => `<figure class="histitem">
    <button type="button" class="histpic" data-histphoto="${p.id}"
      aria-label="Ampliar foto${p.caption ? ': ' + esc(p.caption) : ''}">
      <img src="${esc(p.photo)}" alt="${esc(p.caption || 'Foto da história da camisa')}" loading="lazy"></button>
    ${p.caption ? `<figcaption>${esc(p.caption)}</figcaption>` : ''}
    ${own ? `<button type="button" class="histdel" data-histdel="${p.id}"
      title="Apagar foto" aria-label="Apagar foto">✕</button>` : ''}
  </figure>`;
function historySectionHtml(kind, photos, own) {
  const mine = (photos || []).filter(p => p.kind === kind);
  if (!own && !mine.length) return ''; // visitante não vê seção vazia
  const title = kind === 'uso' ? (own ? 'Eu usando' : 'Usando a camisa')
    : 'Jogadores notáveis';
  const addLabel = kind === 'uso' ? 'Adicionar foto usando a camisa'
    : 'Adicionar jogador notável';
  const invite = kind === 'uso'
    ? 'Mostre você vestindo essa camisa: no estádio, no jogo, na viagem…'
    : 'Quem marcou época usando esse modelo? Adicione a foto com o nome.';
  const captionPh = kind === 'uso' ? 'Legenda (opcional): estádio, jogo, viagem…'
    : 'Nome do jogador (ex.: Zico, 1981)';
  return `<section class="histsec" data-histsec="${kind}">
    <h4>${title}${mine.length ? ` <span class="mut">(${mine.length})</span>` : ''}</h4>
    ${mine.length ? `<div class="histgrid">${mine.map(p => historyPhotoHtml(p, own)).join('')}</div>`
      : `<p class="mut histinvite">${invite}</p>`}
    ${own ? (mine.length >= HISTORY_LIMIT
      ? `<p class="mut histlimit">Limite de ${HISTORY_LIMIT} fotos nesta seção.</p>`
      : `<div class="histadd">
          <button type="button" class="histaddbtn" data-histadd="${kind}">＋ ${addLabel}</button>
          <form class="histform" data-histform="${kind}" hidden>
            <label>Foto<input type="file" accept="image/*,image/heic,image/heif,image/heic-sequence,image/heif-sequence,.heic,.heif,.heics,.heifs"></label>
            <img class="histprev" alt="Foto escolhida" hidden>
            <input name="caption" maxlength="120" placeholder="${captionPh}" autocomplete="off">
            <div class="row"><button class="pri">Salvar foto</button>
              <button type="button" class="histcancel">Cancelar</button></div>
            <p class="err histerr"></p>
          </form></div>`) : ''}
  </section>`;
}
// photos === null: ainda carregando (curiosidades já aparecem, vêm da camisa)
function historyHtml(s, photos, own) {
  const cur = String(s.curiosidades || '').trim();
  const curHtml = (cur || own) ? `<section class="histsec">
      <h4>Curiosidades</h4>
      ${cur ? `<p class="histcur">${esc(cur)}</p>`
        : '<p class="mut histinvite">Conte a história desse modelo: ano, título, um jogo marcante…</p>'}
      ${own ? `<button type="button" class="histaddbtn" id="histcurbtn">${cur
        ? 'Editar curiosidades' : '＋ Adicionar curiosidades'}</button>` : ''}
    </section>` : '';
  if (photos === null)
    return `<div class="history">${curHtml}
      <p class="mut histloading">Carregando fotos da história…</p></div>`;
  return `<div class="history">
    ${historySectionHtml('uso', photos, own)}
    ${historySectionHtml('jogador', photos, own)}
    ${curHtml}</div>`;
}
async function shirtPost(s, owner) {
  if (!s) return;
  const token = ++postToken;
  const own = !!(me && s.user_id === me.id);
  const o = owner || (own ? me : { name: s.owner_name, username: s.owner_username,
    avatar: s.owner_avatar, plan: s.owner_pro ? 'pro' : 'free',
    is_store: s.owner_is_store, ambassador: s.owner_ambassador,
    is_founder: s.owner_is_founder });
  const histOwn = own && !!(sb && me); // editar história só na versão online logado
  const detail = (label, value) => value
    ? `<div class="postdetail"><span>${label}</span><b>${esc(value)}</b></div>` : '';
  const player = playerLabel(s);
  dlg.className = 'postdlg';
  dlg.innerHTML = `<article class="feedcard postcard" id="post-${s.id}">
    <div class="feedhead">${avatarHtml(o, true)}
      <div class="grow"><b>${esc(o.name || o.username || 'Colecionador')}</b>${userBadges(o)}
        ${o.username ? `<br><span class="mut">@${esc(o.username)}${s.created_at
          ? ' · ' + relTime(s.created_at) : ''}</span>` : ''}</div>
      <button type="button" id="postclose" aria-label="Fechar">✕</button></div>
    <div class="feedpic">${s.photo ? `<img src="${esc(s.photo)}" alt="Foto da camisa ${esc(s.team)}">`
      : esc(s.number || '👕')}</div>
    <div class="info"><h3>${esc(s.team)}</h3>
      <div>${esc([s.season, s.type].filter(Boolean).join(' · '))}</div>
      <span class="want${s.status === 'quero' ? '' : ' have'}">${s.status === 'quero'
        ? 'Quero' : 'Tenho'}</span></div>
    <div class="postdetails">
      ${detail('Temporada', s.season)}${detail('Modelo', s.type)}
      ${detail('Tamanho', s.size)}${detail('Marca', s.brand)}
      ${detail('Jogador', player)}${detail('Estado', s.cond)}
      ${own ? detail('Preço pago', money(s.price_paid)) : ''}
      ${own ? detail('Valor estimado', money(s.est_value)) : ''}
    </div>
    ${s.notes ? `<p class="postnotes">${esc(s.notes)}</p>` : ''}
    ${s.link ? `<p class="postlink"><a target="_blank" rel="noopener"
      href="${esc(s.link)}">Ver no Football Kit Archive ↗</a></p>` : ''}
    ${own ? `<div class="row postactions">
      <button type="button" class="pri" id="postedit">Editar</button>
      <button type="button" id="postsell">Anunciar no marketplace</button>
      <button type="button" id="postshare">Compartilhar camisa</button></div>` : ''}
    <div id="posthistory">${historyHtml(s, sb && me ? null : [], histOwn)}</div>
    <div id="postsocial">${sb && me
      ? '<p class="mut postsocialmsg">Carregando likes e comentários…</p>'
      : '<p class="mut postsocialmsg">Likes e comentários ficam disponíveis na versão online, com login.</p>'}</div>
  </article>`;
  if (!dlg.open) dlg.showModal();
  $('#postclose').onclick = () => dlg.close();
  if (own) {
    $('#postedit').onclick = () => shirtForm(s, () => shirtPost(s, o));
    $('#postsell').onclick = () => sellShirt(s);
    $('#postshare').onclick = () => cardDialog(s, () => shirtPost(s, o));
  }
  // história: renderiza as seções e liga adicionar/apagar/ampliar
  let histPhotos = [];
  const renderHistory = () => {
    const box = $('#posthistory'); if (!box) return;
    box.innerHTML = historyHtml(s, histPhotos, histOwn);
    box.querySelectorAll('[data-histphoto]').forEach(btn => btn.onclick = () => {
      const p = histPhotos.find(x => x.id === +btn.dataset.histphoto);
      if (!p) return;
      const lb = document.createElement('div'); lb.className = 'lightbox';
      lb.innerHTML = `<button type="button" class="lbclose" aria-label="Fechar">✕</button>
        <img src="${esc(p.photo)}" alt="${esc(p.caption || 'Foto ampliada')}">
        ${p.caption ? `<p>${esc(p.caption)}</p>` : ''}`;
      lb.onclick = () => lb.remove();
      dlg.append(lb);
    });
    box.querySelectorAll('[data-histdel]').forEach(btn => btn.onclick = async () => {
      if (!confirm('Apagar esta foto?')) return;
      btn.disabled = true;
      try { await api('/api/shirt-photos/' + btn.dataset.histdel, { method: 'DELETE' });
        histPhotos = histPhotos.filter(x => x.id !== +btn.dataset.histdel);
        if (token === postToken && dlg.open) renderHistory();
      } catch (e) { alert(e.message); btn.disabled = false; }
    });
    box.querySelectorAll('[data-histadd]').forEach(btn => btn.onclick = () => {
      const form = box.querySelector(`[data-histform="${btn.dataset.histadd}"]`);
      if (form) { form.hidden = false; btn.hidden = true;
        form.querySelector('input[type=file]').click(); }
    });
    box.querySelectorAll('[data-histform]').forEach(form => {
      let dataUrl = null;
      const err = form.querySelector('.histerr');
      const prev = form.querySelector('.histprev');
      const saveBtn = form.querySelector('button.pri');
      form.querySelector('input[type=file]').onchange = async e => {
        const f = e.target.files[0]; if (!f) return;
        dataUrl = null; prev.hidden = true;
        err.textContent = 'Lendo a foto…';
        saveBtn.disabled = true; saveBtn.textContent = 'Lendo a foto…';
        try { dataUrl = await photoToDataUrl(f, m => { err.textContent = m; saveBtn.textContent = m; });
          prev.src = dataUrl; prev.hidden = false; err.textContent = ''; }
        catch { dataUrl = null; err.textContent = PHOTO_ERR; e.target.value = ''; }
        saveBtn.disabled = false; saveBtn.textContent = 'Salvar foto';
      };
      form.querySelector('.histcancel').onclick = () => renderHistory();
      form.onsubmit = async e => { e.preventDefault();
        const kind = form.dataset.histform;
        const caption = form.querySelector('input[name=caption]').value.trim();
        if (!dataUrl) { err.textContent = 'Escolha uma foto primeiro.'; return; }
        if (kind === 'jogador' && !caption) {
          err.textContent = 'Informe o nome do jogador na legenda.'; return; }
        const btn = form.querySelector('button.pri'); btn.disabled = true;
        btn.textContent = 'Salvando…';
        try {
          const r = await api('/api/shirt-photos/' + s.id,
            { method: 'POST', body: { kind, photo: dataUrl, caption } });
          histPhotos = [...histPhotos, r.photo];
          if (token === postToken && dlg.open) renderHistory();
        } catch (err2) { err.textContent = err2.message;
          btn.disabled = false; btn.textContent = 'Salvar foto'; }
      };
    });
    const curBtn = $('#histcurbtn');
    if (curBtn) curBtn.onclick = () => { shirtForm(s, () => shirtPost(s, o));
      const ta = $('#curiosidades');
      if (ta) { ta.scrollIntoView({ block: 'center' }); ta.focus(); } };
  };
  if (!sb || !me) { renderHistory(); return; }
  const loadSocial = (async () => {
    try {
      const social = await api('/api/shirt-social/' + s.id);
      if (token !== postToken || !dlg.open) return;
      const box = $('#postsocial');
      if (box) box.innerHTML = socialHtml({ ...s, ...social });
    } catch (e) {
      if (token !== postToken) return;
      const box = $('#postsocial');
      if (box) box.innerHTML = `<p class="err postsocialmsg">${esc(e.message)}</p>`;
    }
  })();
  const loadHistory = (async () => {
    try {
      const r = await api('/api/shirt-photos/' + s.id);
      if (token !== postToken || !dlg.open) return;
      histPhotos = r.photos || []; renderHistory();
    } catch (e) {
      if (token !== postToken || !dlg.open) return;
      // curiosidades e botões continuam utilizáveis mesmo se a busca falhar
      histPhotos = []; renderHistory();
      const box = $('#posthistory');
      if (box) box.insertAdjacentHTML('beforeend',
        `<p class="err histerr2">${esc(e.message)}</p>`);
    }
  })();
  await Promise.all([loadSocial, loadHistory]);
}

// ---------- PDF da coleção (impressão -> salvar como PDF) ----------
// Sem biblioteca externa: monta uma folha limpa em #printarea e chama
// window.print(). No Android/Chrome a prévia oferece "Salvar como PDF".
function pdfDialog() {
  const tenho = shirts.filter(s => s.status !== 'quero').length;
  const quero = shirts.length - tenho;
  const opt = (scope, label, n) =>
    `<button class="pdfopt" data-scope="${scope}" ${n ? '' : 'disabled'}>${label} (${n})</button>`;
  dlg.innerHTML = `<h2>Baixar PDF</h2>
    <p class="mut">Quais camisas entram no PDF?</p>
    <div class="pdfopts">
      ${opt('todas', 'Todas (tenho e quero)', shirts.length)}
      ${opt('tenho', 'Só as que tenho', tenho)}
      ${opt('quero', 'Só as que quero', quero)}
    </div>
    <p class="mut" id="pdfmsg">Abre a tela de impressão: escolha “Salvar como PDF”.</p>
    <p class="row"><button onclick="document.querySelector('#dlg').close()">Cancelar</button></p>`;
  if (!dlg.open) dlg.showModal();
  dlg.querySelectorAll('.pdfopt').forEach(b =>
    b.onclick = () => printPdf(b.dataset.scope));
}
async function printPdf(scope) {
  const byName = (a, b) => norm(a.team).localeCompare(norm(b.team)) ||
    String(b.season || '').localeCompare(String(a.season || ''));
  const tenho = shirts.filter(s => s.status !== 'quero').sort(byName);
  const quero = shirts.filter(s => s.status === 'quero').sort(byName);
  const sections = scope === 'tenho' ? [['Camisas que tenho', tenho]]
    : scope === 'quero' ? [['Camisas que quero', quero]]
    : [['Camisas que tenho', tenho], ['Camisas que quero', quero]];
  const total = sections.reduce((n, [, l]) => n + l.length, 0);
  if (!total) return;
  const item = s => `<div class="pitem">
      <div class="ppic">${s.photo
        ? `<img src="${esc(s.photo)}" alt="">`
        : `<span>${esc(s.number || '👕')}</span>`}</div>
      <div class="pinfo"><b>${esc(s.team)}</b>
        <div>${esc([s.season, s.type].filter(Boolean).join(' · '))}</div>
        <div class="pmut">${esc([s.size && 'Tam. ' + s.size, s.brand,
          playerLabel(s)].filter(Boolean).join(' · '))}</div>
      </div></div>`;
  const scopeLabel = { todas: 'Todas as camisas', tenho: 'Camisas que tenho',
    quero: 'Camisas que quero' }[scope];
  const hoje = new Date().toLocaleDateString('pt-BR');
  let area = document.querySelector('#printarea');
  if (!area) { area = document.createElement('div'); area.id = 'printarea';
    document.body.append(area); }
  area.innerHTML = `
    <div class="phead"><img class="plogo" src="/logo.png" alt="Acervo de Camisas">
      <div><h1>Acervo de Camisas</h1>
        <p>${esc(me.name)}${me.username ? ' · @' + esc(me.username) : ''}</p>
        <p class="pmut">${scopeLabel} · ${total} camisa${total === 1 ? '' : 's'} · ${hoje}</p>
      </div></div>
    ${sections.filter(([, l]) => l.length).map(([title, l]) => `
      <h2 class="psec">${title} (${l.length})</h2>
      <div class="pgrid">${l.map(item).join('')}</div>`).join('')}
    <p class="pfoot">acervo-de-camisas.vercel.app${me.username ? '/@' + esc(me.username) : ''}</p>`;
  // espera as fotos carregarem (data URL ou Supabase) antes de imprimir
  const msg = $('#pdfmsg');
  if (msg) msg.textContent = 'Preparando o PDF…';
  dlg.querySelectorAll('.pdfopt').forEach(b => b.disabled = true);
  const imgs = [...area.querySelectorAll('img')];
  await Promise.race([
    Promise.all(imgs.map(img => img.complete ? null : new Promise(r => {
      img.onload = img.onerror = r; }))),
    new Promise(r => setTimeout(r, 10000))]);
  await Promise.all(imgs.map(img => img.decode ? img.decode().catch(() => {}) : null));
  const oldTitle = document.title;
  document.title = 'acervo-de-camisas-' + scope;
  const cleanup = () => { document.title = oldTitle; area.innerHTML = '';
    removeEventListener('afterprint', cleanup); };
  addEventListener('afterprint', cleanup);
  setTimeout(cleanup, 120000); // reserva, se afterprint não disparar
  dlg.close();
  window.print();
}
function exportCsv() {
  const head = ['Time','Temporada','Modelo','Marca','Tamanho','Jogador','Número','Estado','Situação','Preço pago','Valor estimado','Observações','Link'];
  const cell = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const rows = [head, ...(window._shown || shirts).map(s =>
    [s.team, s.season, s.type, s.brand, s.size, s.player, s.number, s.cond, s.status,
     s.price_paid ?? '', s.est_value ?? '', s.notes, s.link])];
  const blob = new Blob(['\ufeff' + rows.map(r => r.map(cell).join(';')).join('\r\n')],
    { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = 'acervo-camisas.csv'; a.click(); URL.revokeObjectURL(a.href);
}
async function statsDialog() {
  const s = await api('/api/stats');
  const rows = o => Object.entries(o).sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `<div class="row" style="justify-content:space-between"><span>${esc(k)}</span><b>${v}</b></div>`).join('') || '<p class="mut">—</p>';
  dlg.innerHTML = `<h2>Estatísticas do acervo</h2>
    <div class="statgrid">
      <div class="stat"><b>${s.tenho}</b>camisas que tenho</div>
      <div class="stat"><b>${s.quero}</b>na lista de desejos</div>
      <div class="stat"><b>${money(s.totalPaid) || 'R$ 0'}</b>total pago</div>
      <div class="stat"><b>${money(s.totalEst) || 'R$ 0'}</b>valor estimado</div>
    </div><h3>Por time</h3>${rows(s.byTeam)}<h3>Por década</h3>${rows(s.byDecade)}
    <p class="row"><button class="pri" onclick="document.querySelector('#dlg').close()">Fechar</button></p>`;
  dlg.showModal();
}
async function shareDialog() {
  const link = publicLink(me.username);
  dlg.innerHTML = `<h2>Compartilhar coleção</h2>
    <p class="mut">Seu link público (para a bio):<br>
      <a href="${esc(link)}">${esc(link)}</a></p>
    <p class="row"><button id="copypublic">Copiar link público</button>
      <button id="sharepublic">Compartilhar</button>
      <button id="card2">Gerar card</button></p>
    <p class="mut">${me.privacy === 'public'
      ? 'Seu acervo está público: quem abrir o link vê suas camisas sem precisar de conta.'
      : 'Atenção: seu acervo não está público. Quem abrir o link só vê as camisas se você mudar a privacidade para “Público” no Perfil.'}</p>
    <hr>
    <p class="mut">Quem tiver o link vê seu acervo (somente leitura), sem precisar de conta.</p>
    <p id="shareinfo">${me.shareCode ? 'Compartilhamento ativo.' : 'Compartilhamento desativado.'}</p>
    <div class="row"><button class="pri" id="sharebtn">${me.shareCode ? 'Desativar' : 'Ativar e gerar link'}</button>
    <button onclick="document.querySelector('#dlg').close()">Fechar</button></div>`;
  dlg.showModal();
  $('#copypublic').onclick = e => copyText(link, e.target);
  $('#sharepublic').onclick = () => shareLink(link, 'Acervo de camisas de ' + me.name);
  $('#card2').onclick = cardDialog;
  $('#sharebtn').onclick = async () => {
    const r = await api('/api/me/share', { method: 'POST', body: { on: !me.shareCode } });
    me.shareCode = r.shareCode;
    $('#shareinfo').innerHTML = r.url
      ? `Link: <a href="${esc(r.url)}">${esc(r.url)}</a> <button id="copy">Copiar link</button>`
      : 'Compartilhamento desativado.';
    $('#sharebtn').textContent = r.url ? 'Desativar' : 'Ativar e gerar link';
    const c = $('#copy'); if (c) c.onclick = () => navigator.clipboard.writeText(r.url);
  };
}
// ---------- cards compartilháveis 9:16 (1080x1920, story) ----------
function loadCardImage(src) {
  return new Promise(resolve => {
    if (!src) return resolve(null);
    const img = new Image();
    const timer = setTimeout(() => resolve(null), 8000);
    img.crossOrigin = 'anonymous';
    img.onload = () => { clearTimeout(timer); resolve(img); };
    img.onerror = () => { clearTimeout(timer); resolve(null); };
    img.src = src;
  });
}
function roundRectPath(x, px, py, w, h, r) {
  x.beginPath();
  x.moveTo(px + r, py);
  x.arcTo(px + w, py, px + w, py + h, r);
  x.arcTo(px + w, py + h, px, py + h, r);
  x.arcTo(px, py + h, px, py, r);
  x.arcTo(px, py, px + w, py, r);
  x.closePath();
}
function fitText(x, text, maxWidth) {
  let t = String(text || '');
  while (t.length > 1 && x.measureText(t).width > maxWidth) t = t.slice(0, -1);
  return t === String(text || '') ? t : t.trimEnd() + '…';
}
// desenha texto centralizado encolhendo a fonte até caber
function fitFont(x, text, weight, size, maxWidth) {
  let s = size;
  x.font = `${weight} ${s}px system-ui, sans-serif`;
  while (s > 24 && x.measureText(text).width > maxWidth) {
    s -= 4; x.font = `${weight} ${s}px system-ui, sans-serif`;
  }
  return fitText(x, text, maxWidth);
}
const CARD_W = 1080, CARD_H = 1920;
function cardCanvas() {
  const c = document.createElement('canvas'); c.width = CARD_W; c.height = CARD_H;
  const x = c.getContext('2d');
  const grad = x.createLinearGradient(0, 0, CARD_W, CARD_H);
  grad.addColorStop(0, '#0b6b43'); grad.addColorStop(1, '#063d27');
  x.fillStyle = grad; x.fillRect(0, 0, CARD_W, CARD_H);
  x.fillStyle = 'rgba(242,194,48,.16)';
  x.beginPath(); x.arc(CARD_W - 60, 40, 280, 0, Math.PI * 2); x.fill();
  x.beginPath(); x.arc(30, CARD_H - 30, 240, 0, Math.PI * 2); x.fill();
  x.textAlign = 'center';
  return [c, x];
}
function drawCardLogo(x, logoSym, top) {
  if (logoSym) { // símbolo da logo sobre fundo branco arredondado
    const lh = 120, lw = lh * logoSym.width / logoSym.height;
    x.fillStyle = '#ffffff';
    roundRectPath(x, CARD_W / 2 - lw / 2 - 26, top, lw + 52, lh + 24, 28); x.fill();
    x.drawImage(logoSym, CARD_W / 2 - lw / 2, top + 12, lw, lh);
    return top + lh + 24;
  }
  x.fillStyle = '#f2c230'; x.font = '800 48px system-ui, sans-serif';
  x.fillText('ACERVO DE CAMISAS', CARD_W / 2, top + 70);
  return top + 100;
}
function drawCardFooter(x, y) {
  // link completo, sem reticências: encolhe a fonte até caber (mín. 28px);
  // se ainda não couber (username muito longo), quebra em duas linhas
  const link = publicLink(me.username).replace(/^https?:\/\//, '');
  const maxWidth = CARD_W - 120;
  x.fillStyle = '#f2c230';
  let size = 42;
  x.font = `700 ${size}px system-ui, sans-serif`;
  while (size > 28 && x.measureText(link).width > maxWidth) {
    size -= 2; x.font = `700 ${size}px system-ui, sans-serif`;
  }
  if (x.measureText(link).width <= maxWidth) {
    x.fillText(link, CARD_W / 2, y);
    return;
  }
  const cut = link.indexOf('/@');
  const lines = cut > 0 ? [link.slice(0, cut), link.slice(cut)] : [link];
  size = 42;
  x.font = `700 ${size}px system-ui, sans-serif`;
  while (size > 28 && lines.some(l => x.measureText(l).width > maxWidth)) {
    size -= 2; x.font = `700 ${size}px system-ui, sans-serif`;
  }
  const lineH = size + 12, startY = y - lineH * (lines.length - 1) / 2;
  lines.forEach((l, i) => x.fillText(l, CARD_W / 2, startY + i * lineH));
}
async function cardBlob(c) {
  const blob = await new Promise(res => c.toBlob(res, 'image/png'));
  if (!blob) throw new Error('Não consegui gerar o card neste navegador.');
  return blob;
}
function drawCover(x, img, px, py, w, h) {
  const k = Math.max(w / img.width, h / img.height);
  const iw = img.width * k, ih = img.height * k;
  x.drawImage(img, px + (w - iw) / 2, py + (h - ih) / 2, iw, ih);
}
// Foto inteira, sem corte, sobre fundo branco (catálogo).
function drawContain(x, img, px, py, w, h, pad = 8) {
  x.fillStyle = '#ffffff'; x.fillRect(px, py, w, h);
  const k = Math.min((w - pad * 2) / img.width, (h - pad * 2) / img.height);
  const iw = img.width * k, ih = img.height * k;
  x.drawImage(img, px + (w - iw) / 2, py + (h - ih) / 2, iw, ih);
}

// card da coleção inteira
async function makeCollectionCard() {
  const list = (await api('/api/shirts')).shirts;
  const tenho = list.filter(s => s.status !== 'quero');
  const quero = list.length - tenho.length;
  // Todas as camisas, ano mais novo primeiro (igual ao acervo).
  const yearOf = s => { const m = String(s.season || '').match(/\d{4}/); return m ? +m[0] : 0; };
  const sorted = [...tenho].sort((a, b) =>
    yearOf(b) - yearOf(a) || (b.created || 0) - (a.created || 0));
  const MAX_TILES = 60;
  const picks = sorted.slice(0, sorted.length > MAX_TILES ? MAX_TILES - 1 : MAX_TILES);
  const extra = sorted.length - picks.length;
  const [avatar, logoSym, ...photos] = await Promise.all([
    loadCardImage(me.avatar), loadCardImage('/logo-simbolo.png'),
    ...picks.map(s => loadCardImage(s.photo))]);
  const [c, x] = cardCanvas();
  drawCardLogo(x, logoSym, 44);
  // avatar ou inicial
  const cx = CARD_W / 2, cy = 300, r = 80;
  x.save(); x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.clip();
  if (avatar) {
    const side = Math.min(avatar.width, avatar.height);
    x.drawImage(avatar, (avatar.width - side) / 2, (avatar.height - side) / 2,
      side, side, cx - r, cy - r, r * 2, r * 2);
  } else {
    x.fillStyle = '#ffffff'; x.fillRect(cx - r, cy - r, r * 2, r * 2);
    x.fillStyle = '#0b6b43'; x.font = '800 84px system-ui, sans-serif';
    x.textBaseline = 'middle';
    x.fillText((me.name || '?').trim().charAt(0).toUpperCase(), cx, cy + 4);
    x.textBaseline = 'alphabetic';
  }
  x.restore();
  x.strokeStyle = '#f2c230'; x.lineWidth = 6;
  x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.stroke();
  x.fillStyle = '#ffffff';
  x.fillText(fitFont(x, me.name || '', 800, 62, CARD_W - 140), CARD_W / 2, 452);
  x.fillStyle = '#cfe8da'; x.font = '600 42px system-ui, sans-serif';
  x.fillText('@' + (me.username || ''), CARD_W / 2, 510);
  // Grade adaptativa com TODAS as camisas, foto inteira sem corte.
  // Escolhe o nº de colunas que deixa cada camisa maior na área disponível.
  const tiles = picks.length + (extra > 0 ? 1 : 0);
  const gap = 14, gx = 60, gy = 545, gw = CARD_W - gx * 2, gh = 1155;
  let cols = 3, best = -1;
  for (let cn = 2; cn <= 8; cn++) {
    const rows = Math.ceil(Math.max(tiles, 1) / cn);
    const cw = (gw - gap * (cn - 1)) / cn, ch = (gh - gap * (rows - 1)) / rows;
    const eff = Math.min(cw / 0.85, ch); // camisa é mais alta que larga
    if (eff > best) { best = eff; cols = cn; }
  }
  const rows = Math.ceil(Math.max(tiles, 1) / cols);
  const cell = (gw - gap * (cols - 1)) / cols;
  const cellH = (gh - gap * (rows - 1)) / rows;
  for (let i = 0; i < tiles; i++) {
    const row = Math.floor(i / cols);
    const inRow = Math.min(cols, tiles - row * cols);
    const rowW = inRow * cell + (inRow - 1) * gap;
    const px = gx + (gw - rowW) / 2 + (i % cols) * (cell + gap);
    const py = gy + row * (cellH + gap);
    x.save(); roundRectPath(x, px, py, cell, cellH, 20); x.clip();
    const img = photos[i];
    if (extra > 0 && i === tiles - 1) {
      x.fillStyle = 'rgba(255,255,255,.16)'; x.fillRect(px, py, cell, cellH);
      x.fillStyle = '#ffffff'; x.textBaseline = 'middle';
      x.fillText(fitFont(x, '+' + extra, 800, 72, cell - 24), px + cell / 2, py + cellH / 2 - 30);
      x.font = '600 34px system-ui, sans-serif';
      x.fillText('camisas', px + cell / 2, py + cellH / 2 + 42);
      x.textBaseline = 'alphabetic';
    } else if (img) drawContain(x, img, px, py, cell, cellH);
    else {
      x.fillStyle = 'rgba(255,255,255,.14)'; x.fillRect(px, py, cell, cellH);
      x.fillStyle = '#ffffff'; x.textBaseline = 'middle';
      x.font = `${Math.min(64, cellH * 0.34)}px system-ui, sans-serif`;
      x.fillText('👕', px + cell / 2, py + cellH / 2 - cellH * 0.16);
      if (picks[i])
        x.fillText(fitFont(x, picks[i].team, 800, 38, cell - 24), px + cell / 2, py + cellH / 2 + cellH * 0.24);
      x.textBaseline = 'alphabetic';
    }
    x.restore();
  }
  x.fillStyle = '#ffffff'; x.font = '800 48px system-ui, sans-serif';
  x.fillText(`${tenho.length} camisa${tenho.length === 1 ? '' : 's'}` +
    (quero > 0 ? ` · ${quero} na lista de desejos` : ''), CARD_W / 2, 1768);
  drawCardFooter(x, 1848);
  return cardBlob(c);
}

// card de uma camisa só
async function makeShirtCard(s) {
  const [photo, logoSym] = await Promise.all([
    loadCardImage(s.photo), loadCardImage('/logo-simbolo.png')]);
  const [c, x] = cardCanvas();
  drawCardLogo(x, logoSym, 44);
  // foto grande
  const px = 60, py = 232, pw = CARD_W - 120, ph = 1060;
  x.save(); roundRectPath(x, px, py, pw, ph, 36); x.clip();
  if (photo) drawContain(x, photo, px, py, pw, ph, 24);
  else {
    const g = x.createLinearGradient(px, py, px, py + ph);
    g.addColorStop(0, 'rgba(255,255,255,.22)'); g.addColorStop(1, 'rgba(255,255,255,.08)');
    x.fillStyle = g; x.fillRect(px, py, pw, ph);
    x.textBaseline = 'middle';
    x.font = '300px system-ui, sans-serif';
    x.fillText('👕', CARD_W / 2, py + ph / 2 - 110);
    x.fillStyle = '#ffffff';
    x.fillText(fitFont(x, s.team || '', 800, 76, pw - 100), CARD_W / 2, py + ph / 2 + 190);
    x.textBaseline = 'alphabetic';
  }
  x.restore();
  x.strokeStyle = 'rgba(242,194,48,.85)'; x.lineWidth = 5;
  roundRectPath(x, px, py, pw, ph, 36); x.stroke();
  if (s.status === 'quero') {
    x.font = '800 38px system-ui, sans-serif';
    const label = 'NA LISTA DE DESEJOS', bw = x.measureText(label).width + 56;
    x.fillStyle = '#f2c230';
    roundRectPath(x, CARD_W / 2 - bw / 2, py + ph - 92, bw, 64, 32); x.fill();
    x.fillStyle = '#14231c'; x.textBaseline = 'middle';
    x.fillText(label, CARD_W / 2, py + ph - 58);
    x.textBaseline = 'alphabetic';
  }
  // dados da camisa
  x.fillStyle = '#ffffff';
  x.fillText(fitFont(x, s.team || '', 800, 80, CARD_W - 120), CARD_W / 2, 1412);
  const line1 = [s.season, s.type].filter(Boolean).join(' · ');
  if (line1) {
    x.fillStyle = '#f2c230'; x.font = '700 52px system-ui, sans-serif';
    x.fillText(fitText(x, line1, CARD_W - 120), CARD_W / 2, 1492);
  }
  const line2 = [s.size && 'Tamanho ' + s.size, s.brand,
    playerLabel(s)].filter(Boolean).join(' · ');
  if (line2) {
    x.fillStyle = '#cfe8da'; x.font = '600 44px system-ui, sans-serif';
    x.fillText(fitText(x, line2, CARD_W - 120), CARD_W / 2, 1568);
  }
  x.fillStyle = '#ffffff'; x.font = '600 44px system-ui, sans-serif';
  x.fillText(fitText(x, 'da coleção de @' + (me.username || ''), CARD_W - 120), CARD_W / 2, 1688);
  drawCardFooter(x, 1792);
  return cardBlob(c);
}

// diálogo de prévia; sem argumento = coleção, com a camisa = card individual.
// back (opcional) = para onde "Voltar à camisa" retorna (postagem ou edição).
async function cardDialog(shirt, back) {
  const s = shirt && shirt.team ? shirt : null;
  const title = s ? 'Card da camisa' : 'Card da coleção';
  dlg.className = '';
  dlg.innerHTML = `<h2>${title}</h2>
    <p class="mut">Gerando imagem 1080×1920 (9:16) para story…</p>`;
  if (!dlg.open) dlg.showModal();
  let blob;
  try { blob = s ? await makeShirtCard(s) : await makeCollectionCard(); }
  catch (e) { dlg.innerHTML = `<h2>${title}</h2><p class="err">${esc(e.message)}</p>
    <p class="row"><button class="pri" onclick="document.querySelector('#dlg').close()">Fechar</button></p>`; return; }
  const url = URL.createObjectURL(blob);
  const slug = t => norm(t).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const file = new File([blob],
    s ? `camisa-${slug(s.team)}${s.season ? '-' + slug(s.season) : ''}.png`
      : 'acervo-' + (me.username || 'camisas') + '.png',
    { type: 'image/png' });
  dlg.innerHTML = `<h2>${title}</h2>
    <img class="cardprev" src="${url}" alt="${s ? 'Card da camisa ' + esc(s.team) : 'Card da sua coleção'}">
    <p class="mut center">${esc(publicLink(me.username))}</p>
    <div class="row" style="justify-content:center">
      <button class="pri" id="cardshare">Compartilhar</button>
      <button id="carddown">Baixar imagem</button>
      ${s ? '<button id="cardback">Voltar à camisa</button>' : ''}
      <button onclick="document.querySelector('#dlg').close()">Fechar</button></div>`;
  const download = () => { const a = document.createElement('a');
    a.href = url; a.download = file.name; a.click(); };
  $('#carddown').onclick = download;
  const backBtn = $('#cardback');
  if (backBtn) backBtn.onclick = () => back ? back() : shirtForm(s);
  $('#cardshare').onclick = async () => {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file],
        title: s ? `${s.team} ${s.season || ''}`.trim() + ' — Acervo de camisas' : 'Meu acervo de camisas',
        text: (s ? `Minha camisa do ${s.team}${s.season ? ' ' + s.season : ''} 👕 ` : 'Veja meu acervo: ')
          + publicLink(me.username) }); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    download();
  };
}
async function sharedScreen() {
  try {
    const r = await api('/api/shared/' + sharedView);
    menu.hidden = !me;
    app.innerHTML = `<h1>Acervo de ${esc(r.owner.name)}</h1>
      <p class="mut">@${esc(r.owner.username || '')}${r.owner.favoriteTeam ? ' · torce para o ' + esc(r.owner.favoriteTeam) : ''} · somente leitura</p>
      <div class="grid">${r.shirts.map(s => shirtCard(s)).join('')}</div>
      ${me ? '<p><button onclick="location.href=\'/\'">Voltar ao meu acervo</button></p>'
           : '<p><button class="pri" onclick="location.href=\'/\'">Criar minha conta grátis</button></p>'}`;
  } catch (e) { app.innerHTML = `<div class="empty"><h2>${esc(e.message)}</h2>
    <p><button class="pri" onclick="location.href=location.pathname">Ir para o Acervo de camisas</button></p></div>`; }
}

// ---------- formulário de camisa ----------
function parseFka(text) {
  const u = (String(text).match(/(?:https?:\/\/)?(?:[a-z]+\.)?footballkitarchive\.com\/\S*/i) || [])[0];
  if (!u) return null;
  let path; try { path = decodeURIComponent(new URL(/^http/i.test(u) ? u : 'https://' + u).pathname).toLowerCase(); }
  catch { return null; }
  const slug = path.split('/').filter(x => x && !/^(\d+|[a-z]{2})$/.test(x)).pop() || '';
  const w = slug.replace(/-\d{3,}$/, m2 => /^-(19|20)\d\d$/.test(m2) ? m2 : '').split('-').filter(Boolean);
  const i = w.findIndex(x => /^(19|20)\d\d$/.test(x));
  if (i < 0) return null;
  let season = w[i], end = i + 1;
  if (/^\d\d$/.test(w[end] || '')) { season += '/' + w[end]; end++; }
  let team = w.slice(0, i), kind = w.slice(end);
  const c = team.findIndex(x => x === 'camisa' || x === 'uniforme');
  if (c >= 0 && c < 3) { kind = team.slice(0, c).concat(kind); team = team.slice(c);
    const K = /^(titular|reserva|alternativa|terceir[ao]|quart[ao]|goleiro|treino|treinamento|especial|comemorativa|aquecimento|pre|jogo|de|do|da|aniversario|final|rosa|outubro|[1-9])$/;
    let n = 1; while (n < team.length - 1 && K.test(team[n])) n++;
    kind = team.slice(1, n).concat(kind); team = team.slice(n); }
  if (!team.length) return null;
  const t = kind.join(' ');
  const type = /goleiro|goalkeeper|\bgk\b/.test(t) ? 'Goleiro' : /trein|training|aquecimento|warm|pre/.test(t) ? 'Treino'
    : /titular|\bhome\b/.test(t) ? 'Titular' : /reserva|alternativa|\baway\b/.test(t) ? 'Reserva'
    : /terceir|third/.test(t) ? 'Terceira' : /quart|fourth/.test(t) ? 'Quarta' : t ? 'Especial' : 'Outro';
  const name = team.map(x => /^(fc|ec|sc|ca|cr|ac|se|cf)$/.test(x) ? x.toUpperCase()
    : x[0].toUpperCase() + x.slice(1)).join(' ');
  return { team: name, season, type };
}
let photoData = null, photoOrig = null;
// back (opcional): veio da postagem — cancelar/salvar volta para ela.
function shirtForm(s, back) {
  photoData = null; photoOrig = null;
  dlg.className = '';
  const v = k => esc(s ? s[k] ?? '' : '');
  dlg.innerHTML = `<form id="sf">
    <h2 class="full">${s ? 'Editar camisa' : 'Nova camisa'}</h2>
    <div class="full card" style="margin:0">
      <b>Football Kit Archive</b> <span class="mut">(opcional)</span><br>
      <a id="find" target="_blank" rel="noopener" href="https://www.footballkitarchive.com/pt/">Procurar o modelo no site ↗</a>
      <label style="margin-top:8px">Cole aqui o link da camisa
        <input id="link" value="${v('link')}" placeholder="https://www.footballkitarchive.com/pt/..."></label>
      <span class="mut" id="lm">O link preenche time, temporada e modelo.</span>
    </div>
    <label class="full">Time ou seleção<input id="team" required value="${v('team')}"></label>
    <label>Temporada<input id="season" placeholder="2019 ou 2019/20" value="${v('season')}"></label>
    <label>Modelo<select id="type">${['Titular','Reserva','Terceira','Quarta','Goleiro','Treino','Especial','Outro']
      .map(t => `<option ${s && s.type === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <label>Marca<input id="brand" value="${v('brand')}"></label>
    <label>Tamanho<input id="size" value="${v('size')}" placeholder="M"></label>
    <label>Jogador<input id="player" value="${v('player')}"></label>
    <label>Número<input id="number" value="${v('number')}"></label>
    <label>Estado<select id="cond"><option value="">Não informado</option>
      ${['Nova com etiqueta','Ótima','Boa','Com marcas de uso']
        .map(t => `<option ${s && s.cond === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <label>Situação<select id="status">
      <option value="tenho" ${s && s.status !== 'quero' ? 'selected' : ''}>Tenho</option>
      <option value="quero" ${s && s.status === 'quero' ? 'selected' : ''}>Quero</option></select></label>
    <label>Preço pago (R$)<input id="pricePaid" type="number" step="0.01" min="0" value="${s && s.price_paid != null ? s.price_paid : ''}"></label>
    <label>Valor estimado (R$)<input id="estValue" type="number" step="0.01" min="0" value="${s && s.est_value != null ? s.est_value : ''}"></label>
    <div class="full">
      <label>Foto da camisa<input id="photo" type="file" accept="image/*,image/heic,image/heif,image/heic-sequence,image/heif-sequence,.heic,.heif,.heics,.heifs"></label>
      <div id="paste" contenteditable="true">Ou cole a foto aqui (segurar e Colar)</div>
      <img id="prev" alt="Foto escolhida" ${s && s.photo ? `src="${esc(s.photo)}"` : 'hidden'}>
      <div class="row">
        <button type="button" id="std" ${s && s.photo ? '' : 'hidden'}>Padronizar foto</button>
        <button type="button" id="mock" ${s && s.photo ? '' : 'hidden'}>Virar mockup</button>
        <button type="button" id="undo" hidden>Voltar à original</button>
        ${s && s.photo ? '<button type="button" id="rmphoto">Remover foto</button>' : ''}
      </div><p class="mut" id="sm"></p>
    </div>
    <label class="full">Observações<textarea id="notes" rows="2">${v('notes')}</textarea></label>
    <label class="full">Curiosidades sobre a camisa<textarea id="curiosidades" rows="3"
      maxlength="2000" placeholder="História desse modelo: ano, título, jogo marcante…">${v('curiosidades')}</textarea></label>
    <div class="full formhist">
      <b>História da camisa</b> <span class="mut">(opcional — só se você quiser adicionar, pode salvar sem)</span>
      <div class="formhistsec" data-formhist="uso">
        <p><b>Eu usando</b> <span class="mut">— você vestindo essa camisa</span></p>
        <div class="formhistgrid" data-histgrid="uso"></div>
        <label>Adicionar fotos usando<input type="file" multiple data-histfile="uso"
          accept="image/*,image/heic,image/heif,image/heic-sequence,image/heif-sequence,.heic,.heif,.heics,.heifs"></label>
      </div>
      <div class="formhistsec" data-formhist="jogador">
        <p><b>Jogadores notáveis</b> <span class="mut">— quem marcou época com esse modelo</span></p>
        <div class="formhistgrid" data-histgrid="jogador"></div>
        <label>Adicionar fotos de jogadores<input type="file" multiple data-histfile="jogador"
          accept="image/*,image/heic,image/heif,image/heic-sequence,image/heif-sequence,.heic,.heif,.heics,.heifs"></label>
      </div>
      <p class="mut" id="histmsg"></p>
    </div>
    <p class="err full" id="serr"></p>
    <div class="row full"><button class="pri">Salvar</button>
      <button type="button" id="shirtcancel">Cancelar</button>
      ${s ? '<button type="button" class="del" id="del">Excluir</button>' : ''}
      ${s ? '<button type="button" id="sell">Anunciar no marketplace</button>' : ''}
      ${s ? '<button type="button" id="sharecard">Compartilhar camisa</button>' : ''}</div>
  </form>`;
  if (!dlg.open) dlg.showModal();
  const findUrl = () => { const q = [$('#team').value, $('#season').value].join(' ').trim();
    $('#find').href = q ? 'https://www.google.com/search?q=' +
      encodeURIComponent('site:footballkitarchive.com ' + q) : 'https://www.footballkitarchive.com/pt/'; };
  $('#team').oninput = $('#season').oninput = findUrl; findUrl();
  $('#link').oninput = () => { const r = parseFka($('#link').value);
    if (r) { $('#team').value = r.team; $('#season').value = r.season; $('#type').value = r.type;
      $('#lm').textContent = 'Preenchido pelo link. Confira os acentos e detalhes.'; findUrl(); }
    else $('#lm').textContent = $('#link').value ? 'Não consegui ler esse link. Preencha à mão.' : ''; };
  const setPhoto = async file => {
    try { photoData = await photoToDataUrl(file, m => $('#sm').textContent = m); photoOrig = null;
      $('#prev').src = photoData; $('#prev').hidden = false;
      $('#std').hidden = $('#mock').hidden = false; $('#undo').hidden = true;
      $('#sm').textContent = ''; }
    catch { $('#sm').textContent = PHOTO_ERR; } };
  $('#photo').onchange = e => e.target.files[0] && setPhoto(e.target.files[0]);
  dlg.onpaste = e => { const f = [...e.clipboardData.files].find(x => x.type.startsWith('image/'));
    if (f) { e.preventDefault(); setPhoto(f); } };
  const process = mode => async () => {
    $('#sm').textContent = 'Processando…';
    try { const out = await cutoutPhoto($('#prev').src, mode);
      if (!out) { $('#sm').textContent = 'Não consegui separar a camisa do fundo. Tente fundo liso de outra cor.'; return; }
      photoOrig = { data: photoData, src: $('#prev').src };
      photoData = out; $('#prev').src = out; $('#undo').hidden = false;
      $('#sm').textContent = 'Confira o resultado. Só muda de vez quando você salvar.';
    } catch { $('#sm').textContent = 'Não consegui processar essa foto.'; } };
  $('#std').onclick = process('studio');
  $('#mock').onclick = process('mockup');
  $('#undo').onclick = () => { photoData = photoOrig.data; $('#prev').src = photoOrig.src;
    $('#undo').hidden = true; };
  const rm = $('#rmphoto'); if (rm) rm.onclick = () => { photoData = ''; $('#prev').hidden = true; };
  $('#shirtcancel').onclick = () => back ? back() : dlg.close();
  const sharecard = $('#sharecard');
  if (sharecard) sharecard.onclick = () => cardDialog(s, () => shirtForm(s, back));
  const sell = $('#sell'); if (sell) sell.onclick = () => sellShirt(s);
  const del = $('#del'); if (del) del.onclick = async () => {
    if (del.dataset.ok) { await api('/api/shirts/' + s.id, { method: 'DELETE' }); dlg.close(); render(); }
    else { del.dataset.ok = 1; del.textContent = 'Confirmar exclusão'; } };
  // História no formulário: fotos novas entram na fila e sobem ao salvar
  // (na camisa nova, logo depois de ela ser criada). Na edição, as fotos
  // que já existem aparecem com ✕ para apagar.
  const pendingHist = { uso: [], jogador: [] };
  const drawPending = kind => {
    const grid = dlg.querySelector(`[data-histgrid="${kind}"]`);
    grid.querySelectorAll('.formhistnew').forEach(el => el.remove());
    pendingHist[kind].forEach((p, i) => {
      const fig = document.createElement('figure');
      fig.className = 'formhistitem formhistnew';
      fig.innerHTML = `<img src="${p.dataUrl}" alt="Foto escolhida">
        <input maxlength="120" placeholder="${kind === 'jogador'
          ? 'Nome do jogador (obrigatório)' : 'Legenda (opcional)'}" value="${esc(p.caption)}">
        <button type="button" class="histdel" title="Remover foto" aria-label="Remover foto">✕</button>`;
      fig.querySelector('input').oninput = e => { p.caption = e.target.value; };
      fig.querySelector('button').onclick = () => {
        pendingHist[kind].splice(i, 1); drawPending(kind); };
      grid.append(fig);
    });
  };
  dlg.querySelectorAll('[data-histfile]').forEach(input => {
    input.onchange = async () => {
      const kind = input.dataset.histfile, files = [...input.files];
      input.value = '';
      for (const file of files) {
        if (pendingHist[kind].length >= HISTORY_LIMIT) {
          $('#histmsg').textContent = `Limite de ${HISTORY_LIMIT} fotos nesta seção.`; break; }
        $('#histmsg').textContent = 'Lendo a foto…';
        try {
          const dataUrl = await photoToDataUrl(file, m => $('#histmsg').textContent = m);
          pendingHist[kind].push({ dataUrl, caption: '' });
          drawPending(kind); $('#histmsg').textContent = '';
        } catch { $('#histmsg').textContent = PHOTO_ERR; }
      }
    };
  });
  if (s && sb && me) api('/api/shirt-photos/' + s.id).then(r => {
    for (const p of r.photos || []) {
      const grid = dlg.querySelector(`[data-histgrid="${p.kind}"]`);
      if (!grid) continue;
      const fig = document.createElement('figure');
      fig.className = 'formhistitem';
      fig.innerHTML = `<img src="${esc(p.photo)}" alt="${esc(p.caption || 'Foto da história')}">
        ${p.caption ? `<figcaption>${esc(p.caption)}</figcaption>` : ''}
        <button type="button" class="histdel" title="Apagar foto" aria-label="Apagar foto">✕</button>`;
      fig.querySelector('button').onclick = async () => {
        if (!confirm('Apagar esta foto?')) return;
        try { await api('/api/shirt-photos/' + p.id, { method: 'DELETE' }); fig.remove(); }
        catch (e) { $('#histmsg').textContent = e.message; } };
      grid.prepend(fig);
    }
  }).catch(() => {});
  $('#sf').onsubmit = async e => { e.preventDefault();
    const b = { team: $('#team').value, season: $('#season').value, type: $('#type').value,
      brand: $('#brand').value, size: $('#size').value, player: $('#player').value,
      number: $('#number').value, cond: $('#cond').value, status: $('#status').value,
      notes: $('#notes').value, curiosidades: $('#curiosidades').value,
      link: $('#link').value,
      pricePaid: $('#pricePaid').value === '' ? null : +$('#pricePaid').value,
      estValue: $('#estValue').value === '' ? null : +$('#estValue').value };
    if (photoData !== null) b.photo = photoData;
    if (pendingHist.jogador.some(p => !p.caption.trim())) {
      $('#serr').textContent = 'Informe o nome do jogador em cada foto de Jogadores notáveis.';
      return; }
    try {
      let shirtId = s && s.id;
      if (s) await api('/api/shirts/' + s.id, { method: 'PUT', body: b });
      else { try { shirtId = (await api('/api/shirts', { method: 'POST', body: b })).shirt.id; }
        catch (err) { if (err.data && err.data.error === 'duplicada' && confirm(err.message))
          shirtId = (await api('/api/shirts', { method: 'POST', body: { ...b, force: true } })).shirt.id;
          else throw err; } }
      // fotos da história escolhidas no formulário sobem agora
      for (const kind of ['uso', 'jogador'])
        for (const p of pendingHist[kind]) {
          $('#histmsg').textContent = 'Salvando fotos da história…';
          await api('/api/shirt-photos/' + shirtId,
            { method: 'POST', body: { kind, photo: p.dataUrl, caption: p.caption.trim() } });
        }
      if (s && back) { // atualiza a cópia local e volta para a postagem
        Object.assign(s, { team: b.team, season: b.season, type: b.type,
          brand: b.brand, size: b.size, player: b.player, number: b.number,
          cond: b.cond, status: b.status, notes: b.notes,
          curiosidades: b.curiosidades, link: b.link,
          price_paid: b.pricePaid, est_value: b.estValue });
        if (b.photo !== undefined) s.photo = b.photo;
        render(); back();
      } else { dlg.close(); render(); }
    } catch (err) { $('#serr').textContent = err.message; } };
}
// recorte client-side: remove fundo a partir das bordas e apresenta a camisa
async function cutoutPhoto(src, mode) {
  const img = new Image(); img.src = src; await img.decode();
  const k = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight));
  const W = Math.round(img.naturalWidth * k), H = Math.round(img.naturalHeight * k);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0, W, H);
  const im = x.getImageData(0, 0, W, H), p = im.data, N = W * H;
  for (const tol of [42, 70, 110]) {
    const bg = new Uint8Array(N), q = new Int32Array(N), seed = new Int32Array(N);
    let h = 0, t = 0;
    const dist = (a, b) => Math.hypot(p[a*4]-p[b*4], p[a*4+1]-p[b*4+1], p[a*4+2]-p[b*4+2]);
    const edge = [];
    for (let i = 0; i < N; i++) { const X = i % W, Y = (i / W) | 0;
      if (!X || !Y || X === W - 1 || Y === H - 1) edge.push(i); }
    const med = [0, 1, 2].map(n => { const v = edge.map(i => p[i*4+n]).sort((a, b) => a - b);
      return v[v.length >> 1]; });
    const add = (i, s) => { bg[i] = 1; seed[i] = s; q[t++] = i; };
    for (const i of edge) if (p[i*4+3] < 20 ||
      Math.hypot(p[i*4]-med[0], p[i*4+1]-med[1], p[i*4+2]-med[2]) < 80) add(i, i);
    while (h < t) { const i = q[h++], X = i % W;
      for (const j of [X ? i-1 : -1, X < W-1 ? i+1 : -1, i-W, i+W]) {
        if (j < 0 || j >= N || bg[j]) continue;
        if (p[j*4+3] < 20 || (dist(j, seed[i]) < tol && dist(j, i) < 24)) add(j, seed[i]); } }
    const lab = new Int32Array(N); let best = 0, size = 0, n = 0;
    for (let s = 0; s < N; s++) { if (bg[s] || lab[s]) continue; n++;
      let a = 0, b2 = 0; q[b2++] = s; lab[s] = n;
      while (a < b2) { const i = q[a++], X = i % W;
        for (const j of [X ? i-1 : -1, X < W-1 ? i+1 : -1, i-W, i+W])
          if (j >= 0 && j < N && !bg[j] && !lab[j]) { lab[j] = n; q[b2++] = j; } }
      if (b2 > size) { size = b2; best = n; } }
    if (size < N * .08 || size > N * .92) continue;
    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    const out = new ImageData(new Uint8ClampedArray(p), W, H);
    for (let i = 0; i < N; i++) { if (lab[i] !== best) { out.data[i*4+3] = 0; continue; }
      const X = i % W, Y = (i / W) | 0;
      if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y; }
    x.putImageData(out, 0, 0);
    const o = document.createElement('canvas'); o.width = 1000; o.height = 1250;
    const ox = o.getContext('2d');
    if (mode === 'studio') { const g = ox.createRadialGradient(500, 520, 80, 500, 620, 900);
      g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#dfe4e1');
      ox.fillStyle = g; ox.fillRect(0, 0, 1000, 1250); }
    else { // mockup: fundo transparente xadrez
      ox.fillStyle = '#fff'; ox.fillRect(0, 0, 1000, 1250); ox.fillStyle = '#d9d9d9';
      for (let yy = 0; yy < 1250; yy += 40) for (let xx = (yy / 40 % 2) * 40; xx < 1000; xx += 80)
        ox.fillRect(xx, yy, 40, 40); }
    const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
    const z = Math.min(880 / cw, 1100 / ch), w = cw * z, hh = ch * z;
    ox.shadowColor = 'rgba(0,0,0,.28)'; ox.shadowBlur = 40; ox.shadowOffsetY = 22;
    ox.filter = 'saturate(1.06)';
    ox.drawImage(c, x0, y0, cw, ch, (1000 - w) / 2, (1250 - hh) / 2, w, hh);
    return o.toDataURL('image/jpeg', .9);
  }
  return null;
}

// ---------- marketplace ----------
let mFilter = { q: '', size: '', kind: '', mine: false };
async function marketScreen() {
  app.innerHTML = '<p class="mut">Carregando marketplace…</p>';
  const r = await api('/api/listings'); listings = r.listings; myId = r.myId;
  app.innerHTML = `<h1>Marketplace</h1>
    <p class="mut">Camisas à venda entre colecionadores. A negociação é direto com o vendedor
    pelo WhatsApp — nada é vendido nem pago dentro do app. Não pague adiantado sem conferir a camisa.</p>
    <p class="mut">${isPro(me)
      ? '⭐ Plano Pro: anúncios ilimitados.'
      : `Plano gratuito: <b>${myActiveAds()} de ${FREE_AD_LIMIT} anúncios ativos</b>. ` +
        'Pausar ou vender libera vaga; o Pro anuncia sem limite.'}</p>
    <div class="bar"><input type="search" id="mq" placeholder="Buscar time, temporada" value="${esc(mFilter.q)}">
      <select id="msize"><option value="">Todos os tamanhos</option>
      ${['P','M','G','GG','XGG'].map(s => `<option ${mFilter.size === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
      <select id="mkind" aria-label="Filtrar por tipo da camisa"><option value="">Todos os tipos</option>
      ${Object.entries(LISTING_KINDS).map(([k, label]) =>
        `<option value="${k}" ${mFilter.kind === k ? 'selected' : ''}>${label}</option>`).join('')}</select>
      <button id="mmine" class="${mFilter.mine ? 'pri' : ''}">Meus anúncios</button>
      <button class="pri" id="newad">Anunciar camisa</button></div>
    <div id="mgrid"></div>`;
  const draw = () => {
    const list = sortListings(listings.filter(l => (!mFilter.mine || l.user_id === myId) &&
      (!mFilter.size || l.size === mFilter.size) &&
      (!mFilter.kind || listingKind(l) === mFilter.kind) &&
      norm([l.team, l.season, l.type, l.city,
        LISTING_KINDS[listingKind(l)] || '', listingNotes(l)].join(' ')).includes(norm(mFilter.q))));
    $('#mgrid').innerHTML = list.length ? `<div class="grid">${list.map(l => { const ph = listingPhotos(l); return `
      <div class="item"><button type="button" class="picbtn" onclick="openListing(${l.id})"
          aria-label="Abrir anúncio ${esc(l.team)}${ph.length > 1 ? ` (${ph.length} fotos)` : ''}">
          <span class="pic">${ph[0] ? `<img src="${esc(ph[0])}" alt="" loading="lazy">` : '👕'}</span>
          ${ph.length > 1 ? `<span class="photocount">📷 ${ph.length}</span>` : ''}</button>
        <div class="info"><h3><button type="button" class="namelink" onclick="openListing(${l.id})">${esc(l.team)}</button></h3>
          ${isFeatured(l) || listingKind(l) ? `<div class="adbadges">${isFeatured(l) ? '<span class="want featured">⭐ Destaque</span>' : ''}${kindBadge(l)}</div>` : ''}
          <div>${esc([l.season, l.type].filter(Boolean).join(' · '))}</div>
          <div class="mut">${esc([l.size && 'Tam. ' + l.size, l.cond, l.city].filter(Boolean).join(' · '))}</div>
          ${listingNotes(l) ? `<div class="mut adnotes">📝 ${esc(listingNotes(l))}</div>` : ''}
          <div><b>${money(l.price) || 'Preço a combinar'}</b></div>
          <div class="mut">por ${esc(l.seller_name)}${userBadges({ plan: l.seller_plan, pro_until: l.seller_pro_until,
            is_store: l.seller_is_store, ambassador: l.seller_ambassador,
            is_founder: l.seller_is_founder })}${l.seller_username ? ' @' + esc(l.seller_username) : ''}</div>
          ${l.status !== 'ativo' ? `<span class="want ${l.status === 'vendido' ? 'sold' : 'paused'}">${esc(l.status)}</span>` : ''}
          <div class="row" style="margin-top:8px">
          ${l.user_id === myId
            ? `<button onclick="editListing(${l.id})">Editar</button>
               ${isFeatured(l)
                 ? `<span class="mut">⭐ Destaque até ${new Date(l.featured_until).toLocaleDateString('pt-BR')}</span>`
                 : `<button onclick="featureSoon()">⭐ Destacar</button>`}
               <button onclick="listingStatus(${l.id},'${l.status === 'ativo' ? 'pausado' : 'ativo'}')">${l.status === 'ativo' ? 'Pausar' : 'Reativar'}</button>
               <button onclick="listingStatus(${l.id},'vendido')">Vendido</button>
               <button class="del" onclick="deleteListing(${l.id})">Excluir</button>`
            : `<a target="_blank" rel="noopener" href="https://wa.me/${esc(l.whatsapp)}?text=${encodeURIComponent(listingWaText(l))}">
               <button class="pri">Chamar no WhatsApp</button></a>`}
          </div></div></div>`; }).join('')}</div>`
      : `<div class="empty"><h2>Nenhum anúncio aqui ainda</h2>
         <p class="mut">Seja o primeiro: toque em “Anunciar camisa”.</p></div>`;
  };
  draw();
  $('#mq').oninput = e => { mFilter.q = e.target.value; draw(); };
  $('#msize').onchange = e => { mFilter.size = e.target.value; draw(); };
  $('#mkind').onchange = e => { mFilter.kind = e.target.value; draw(); };
  $('#mmine').onclick = () => { mFilter.mine = !mFilter.mine; render(); };
  $('#newad').onclick = () => listingForm();
}
// Abrir o anúncio: galeria com todas as fotos (setas, miniaturas e
// toque na foto grande amplia no lightbox, igual à história da camisa).
window.openListing = id => {
  const l = listings.find(x => x.id === id);
  if (!l) return;
  const photos = listingPhotos(l);
  let cur = 0;
  const mine = l.user_id === myId;
  dlg.className = '';
  dlg.innerHTML = `<h2>${esc(l.team)}</h2>
    ${isFeatured(l) || listingKind(l) || l.status !== 'ativo' ? `<div class="adbadges">${isFeatured(l) ? '<span class="want featured">⭐ Destaque</span>' : ''}${kindBadge(l)}${l.status !== 'ativo' ? `<span class="want ${l.status === 'vendido' ? 'sold' : 'paused'}">${esc(l.status)}</span>` : ''}</div>` : ''}
    <div class="gallery">
      <button type="button" class="gmain" id="gmain"
        aria-label="Ampliar foto do anúncio">
        ${photos.length ? `<img id="gimg" src="${esc(photos[0])}" alt="Foto da camisa ${esc(l.team)}">` : '<span class="gempty">👕</span>'}
      </button>
      ${photos.length > 1 ? `<div class="row gnav">
        <button type="button" id="gprev" aria-label="Foto anterior">‹ Anterior</button>
        <span class="mut" id="gcount">1 de ${photos.length}</span>
        <button type="button" id="gnext" aria-label="Próxima foto">Próxima ›</button></div>
      <div class="gthumbs">${photos.map((p, i) =>
        `<button type="button" class="gthumb${i === 0 ? ' on' : ''}" data-gi="${i}"
          aria-label="Ver foto ${i + 1} de ${photos.length}">
          <img src="${esc(p)}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}
    </div>
    <div>${esc([l.season, l.type].filter(Boolean).join(' · '))}</div>
    <div class="mut">${esc([l.size && 'Tam. ' + l.size, l.cond, l.city].filter(Boolean).join(' · '))}</div>
    ${listingKind(l) ? '' : '<div class="mut">Tipo da camisa: não informado</div>'}
    ${listingNotes(l) ? `<div class="adnotesfull"><b>📝 Observações do vendedor</b><p>${esc(listingNotes(l))}</p></div>` : ''}
    <p><b>${money(l.price) || 'Preço a combinar'}</b></p>
    <p class="mut">por ${esc(l.seller_name)}${userBadges({ plan: l.seller_plan,
      pro_until: l.seller_pro_until, is_store: l.seller_is_store,
      ambassador: l.seller_ambassador, is_founder: l.seller_is_founder })}${
      l.seller_username ? ' @' + esc(l.seller_username) : ''}</p>
    <div class="row">
      ${mine ? `<button type="button" class="pri" id="gedit">Editar anúncio</button>`
        : `<a target="_blank" rel="noopener" href="https://wa.me/${esc(l.whatsapp)}?text=${encodeURIComponent(listingWaText(l))}">
           <button type="button" class="pri">Chamar no WhatsApp</button></a>`}
      <button type="button" onclick="document.querySelector('#dlg').close()">Fechar</button>
    </div>`;
  if (!dlg.open) dlg.showModal();
  const show = i => {
    if (!photos.length) return;
    cur = (i + photos.length) % photos.length;
    const img = $('#gimg'); if (img) img.src = photos[cur];
    const count = $('#gcount'); if (count) count.textContent = `${cur + 1} de ${photos.length}`;
    dlg.querySelectorAll('.gthumb').forEach((t, j) => t.classList.toggle('on', j === cur));
  };
  const prev = $('#gprev'), next = $('#gnext');
  if (prev) prev.onclick = () => show(cur - 1);
  if (next) next.onclick = () => show(cur + 1);
  dlg.querySelectorAll('.gthumb').forEach(t =>
    t.onclick = () => show(+t.dataset.gi));
  const main = $('#gmain');
  if (main && photos.length) main.onclick = () => {
    const lb = document.createElement('div'); lb.className = 'lightbox';
    lb.innerHTML = `<button type="button" class="lbclose" aria-label="Fechar">✕</button>
      <img src="${esc(photos[cur])}" alt="Foto ampliada da camisa ${esc(l.team)}">
      ${photos.length > 1 ? `<p>Foto ${cur + 1} de ${photos.length}</p>` : ''}`;
    lb.onclick = () => lb.remove();
    dlg.append(lb);
  };
  const edit = $('#gedit');
  if (edit) edit.onclick = () => listingForm(l);
};
window.listingStatus = async (id, status) => {
  try { await api('/api/listings/' + id, { method: 'PATCH', body: { status } }); render(); }
  catch (e) { alert(e.message); } };
// Destaque ainda sem cobrança: botão mede interesse e avisa que vem aí.
window.featureSoon = () => {
  dlg.innerHTML = `<h2>⭐ Anúncio em destaque</h2>
    <p>Em breve você vai poder destacar seu anúncio para ele aparecer
    <b>no topo do marketplace</b>, com o selo Destaque, por 7 dias.</p>
    <p class="mut">Estamos preparando essa novidade. Por enquanto, seu anúncio
    segue normal e gratuito.</p>
    <p class="row"><button class="pri" onclick="document.querySelector('#dlg').close()">Entendi</button></p>`;
  if (!dlg.open) dlg.showModal();
};
window.deleteListing = async id => { if (confirm('Excluir este anúncio?')) {
  await api('/api/listings/' + id, { method: 'DELETE' }); render(); } };
window.editListing = id => listingForm(listings.find(l => l.id === id));
function listingForm(l, fromShirt) {
  const src = l || fromShirt || {};
  // Fotos do anúncio: várias, sem limite máximo (mínimo 1 p/ publicar).
  // Editar carrega as atuais; anunciar a partir da camisa já traz a
  // foto dela como primeira (capa). A primeira da lista é sempre a capa.
  let adPhotos = l ? listingPhotos(l)
    : (fromShirt && fromShirt.photo ? [fromShirt.photo] : []);
  let reading = false;
  dlg.className = '';
  dlg.innerHTML = `<form id="lf"><h2 class="full">${l ? 'Editar anúncio' : 'Anunciar camisa'}</h2>
    <label class="full">Time<input id="lteam" required value="${esc(src.team || '')}"></label>
    <label>Temporada<input id="lseason" value="${esc(src.season || '')}"></label>
    <label>Modelo<input id="ltype" value="${esc(src.type || '')}"></label>
    <label>Tipo da camisa *<select id="lkind" aria-required="true">
      <option value="" ${listingKind(l) ? '' : 'selected'}>Selecione o tipo…</option>
      ${Object.entries(LISTING_KINDS).map(([k, label]) =>
        `<option value="${k}" ${listingKind(l) === k ? 'selected' : ''}>${label}</option>`).join('')}
      </select>${l && !listingKind(l)
        ? '<span class="mut">Anúncio antigo, ainda sem tipo: escolha para poder salvar.</span>' : ''}</label>
    <label>Tamanho<input id="lsize" value="${esc(src.size || '')}" placeholder="M"></label>
    <label>Estado<input id="lcond" value="${esc(src.cond || '')}"></label>
    <label>Preço pedido (R$)<input id="lprice" type="number" step="0.01" min="0"
      value="${l && l.price != null ? l.price : ''}"></label>
    <label>Cidade/UF<input id="lcity" value="${esc(l ? l.city : '')}" placeholder="Angra dos Reis/RJ"></label>
    <label class="full">Seu WhatsApp (com DDD)<input id="lwhats" required inputmode="tel"
      placeholder="5524999999999" value="${esc(l ? l.whatsapp : '')}"></label>
    <label class="full">Observações (opcional)<textarea id="lnotes" rows="3" maxlength="2000"
      placeholder="Ex.: camisa com marca de uso, mancha perto da gola, número levemente craquelado…">${esc(l ? listingNotes(l) : '')}</textarea></label>
    <div class="full">
      <label>Fotos da camisa *<input id="lphoto" type="file" multiple
        accept="image/*,image/heic,image/heif,image/heic-sequence,image/heif-sequence,.heic,.heif,.heics,.heifs"></label>
      <p class="mut lphotohint">Adicione quantas fotos quiser — frente, costas, detalhes, etiqueta…
        A primeira é a capa do anúncio. Toque em ★ para tornar outra foto a capa.</p>
      <div id="lthumbs" class="lthumbs"></div>
      <p class="mut lphotostatus" id="lphotostatus" aria-live="polite"></p>
    </div>
    ${l ? '' : `<p class="mut full" id="ladcount">${isPro(me)
      ? '⭐ Plano Pro: anúncios ilimitados.'
      : `Plano gratuito: ${myActiveAds()} de ${FREE_AD_LIMIT} anúncios ativos.`}</p>`}
    <p class="mut full">A negociação e o pagamento são entre você e o comprador, fora do app. Sem taxa.</p>
    <p class="err full" id="lerr"></p>
    <div class="row full"><button class="pri" id="lsubmit">${l ? 'Salvar' : 'Publicar anúncio'}</button>
      <button type="button" onclick="document.querySelector('#dlg').close()">Cancelar</button></div></form>`;
  if (!dlg.open) dlg.showModal();
  if (!l && sb && !isPro(me)) // contador certo mesmo vindo da postagem da camisa
    api('/api/listings').then(r => { listings = r.listings; myId = r.myId;
      const el = $('#ladcount'); if (!el) return;
      el.textContent = `Plano gratuito: ${myActiveAds()} de ${FREE_AD_LIMIT} anúncios ativos.`;
      if (myActiveAds() >= FREE_AD_LIMIT) $('#lerr').textContent = AD_LIMIT_MSG;
    }).catch(() => {});
  const thumbs = $('#lthumbs'), status = $('#lphotostatus'), submit = $('#lsubmit');
  const drawThumbs = () => {
    thumbs.innerHTML = adPhotos.length ? adPhotos.map((p, i) => `
      <figure class="lthumb">
        <img src="${esc(p)}" alt="Foto ${i + 1} do anúncio">
        ${i === 0 ? '<span class="capabadge">Capa</span>' : ''}
        <div class="thumbbtns">
          <button type="button" data-act="left" data-i="${i}" ${i === 0 ? 'disabled' : ''}
            title="Mover para a esquerda" aria-label="Mover foto ${i + 1} para a esquerda">‹</button>
          <button type="button" data-act="cover" data-i="${i}" ${i === 0 ? 'disabled' : ''}
            title="Tornar capa" aria-label="Tornar foto ${i + 1} a capa">★</button>
          <button type="button" data-act="right" data-i="${i}" ${i === adPhotos.length - 1 ? 'disabled' : ''}
            title="Mover para a direita" aria-label="Mover foto ${i + 1} para a direita">›</button>
          <button type="button" data-act="del" data-i="${i}"
            title="Remover foto" aria-label="Remover foto ${i + 1}">✕</button>
        </div>
      </figure>`).join('')
      : '<p class="mut">Nenhuma foto ainda — adicione pelo menos 1 foto da camisa.</p>';
    status.textContent = adPhotos.length
      ? `${adPhotos.length} foto${adPhotos.length === 1 ? '' : 's'} no anúncio.`
      : '';
  };
  drawThumbs();
  thumbs.onclick = e => {
    const btn = e.target.closest('button[data-act]');
    if (!btn || btn.disabled || reading) return;
    const i = +btn.dataset.i;
    if (btn.dataset.act === 'del') adPhotos.splice(i, 1);
    else if (btn.dataset.act === 'cover') adPhotos.unshift(adPhotos.splice(i, 1)[0]);
    else if (btn.dataset.act === 'left' && i > 0)
      [adPhotos[i - 1], adPhotos[i]] = [adPhotos[i], adPhotos[i - 1]];
    else if (btn.dataset.act === 'right' && i < adPhotos.length - 1)
      [adPhotos[i + 1], adPhotos[i]] = [adPhotos[i], adPhotos[i + 1]];
    $('#lerr').textContent = '';
    drawThumbs();
  };
  const pf = $('#lphoto');
  pf.onchange = async e => {
    const files = [...e.target.files];
    e.target.value = ''; // permite escolher a mesma foto de novo depois
    if (!files.length || reading) return;
    reading = true;
    pf.disabled = true; submit.disabled = true;
    $('#lerr').textContent = '';
    const failed = [];
    // Uma por vez, com progresso: várias fotos HEIF de uma vez travariam
    // o celular se convertessem todas ao mesmo tempo. Sem teto de fotos.
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const label = `Lendo foto ${i + 1} de ${files.length}…`;
      status.textContent = label;
      try {
        const dataUrl = await photoToDataUrl(f,
          m => { status.textContent = `Foto ${i + 1} de ${files.length}: ${m}`; });
        adPhotos.push(dataUrl);
        drawThumbs();
      } catch (err) {
        console.warn('[anúncio] foto não lida', f.name, err);
        failed.push(f.name || `foto ${i + 1}`);
      }
    }
    reading = false;
    pf.disabled = false; submit.disabled = false;
    drawThumbs();
    if (failed.length)
      $('#lerr').textContent = `Não consegui ler ${failed.length === 1 ? 'esta foto' : 'estas fotos'}: ` +
        failed.join(', ') + '. ' + (adPhotos.length
          ? 'As outras foram adicionadas — tente tirar um print da que falhou e subir o print.'
          : 'Tente tirar um print dela e subir o print — ou escolha outra foto.');
  };
  $('#lkind').onchange = () => { $('#lerr').textContent = ''; };
  $('#lf').onsubmit = async e => { e.preventDefault();
    if (reading) return;
    if (!listingKind({ kind: $('#lkind').value })) {
      $('#lerr').textContent = KIND_MSG;
      $('#lkind').focus();
      return;
    }
    if (!adPhotos.length) {
      $('#lerr').textContent = 'Adicione pelo menos 1 foto da camisa para publicar o anúncio.';
      pf.focus();
      return;
    }
    const b = { team: $('#lteam').value, season: $('#lseason').value, type: $('#ltype').value,
      kind: $('#lkind').value, notes: $('#lnotes').value.trim(),
      size: $('#lsize').value, cond: $('#lcond').value,
      price: $('#lprice').value === '' ? null : +$('#lprice').value,
      city: $('#lcity').value, whatsapp: $('#lwhats').value,
      photos: [...adPhotos], photo: adPhotos[0],
      _onProgress: m => { status.textContent = m; } };
    if (fromShirt) b.shirtId = fromShirt.id;
    submit.disabled = true;
    submit.textContent = l ? 'Salvando…' : 'Publicando…';
    $('#lerr').textContent = '';
    try { await api(l ? '/api/listings/' + l.id : '/api/listings',
        { method: l ? 'PUT' : 'POST', body: b });
      dlg.close(); tab = 'market'; render();
    } catch (err) { $('#lerr').textContent = err.message;
      submit.disabled = false;
      submit.textContent = l ? 'Salvar' : 'Publicar anúncio'; } };
}

// ---------- seguindo / usuários ----------
let feedOffset = 0;
const feedShirts = new Map(); // p/ abrir a postagem clicando no feed
// Sugestões para seguir: cards compactos, 3 por página, setas p/ paginar.
let suggestUsers = [], suggestPage = 0, suggestQuery = null;
const suggestCard = u => `<div class="suggestcard">
  <button type="button" class="suggestwho" onclick="openUser('${esc(u.username)}')"
    aria-label="Abrir perfil de ${esc(u.name)}">${avatarHtml(u, true)}
    <b>${esc(u.name)}</b><span class="suggestuser">@${esc(u.username || '')}</span></button>
  <div class="suggestbadges">${userBadges(u)}</div>
  <div class="suggestmeta"><span>${u.favoriteTeam ? '⚽ ' + esc(u.favoriteTeam) : '&nbsp;'}</span>
    <span>${followersLabel(u.followers)}</span></div>
  ${u.isMe ? '' : `<button type="button" class="${followingHimOf(u) ? '' : 'pri'} suggestfollow"
    onclick="toggleFollow('${u.id}', ${followingHimOf(u)})">${followingHimOf(u) ? 'Seguindo' : 'Seguir'}</button>`}
</div>`;
function drawSuggestions() {
  const box = $('#uresults'); if (!box) return;
  const pages = Math.max(1, Math.ceil(suggestUsers.length / 3));
  suggestPage = Math.min(Math.max(0, suggestPage), pages - 1);
  const title = suggestQuery ? 'Resultados da busca' : 'Sugestões para seguir';
  box.innerHTML = `<div class="suggesthead"><h2>${title}</h2>
    ${pages > 1 ? `<div class="suggestnav">
      <button type="button" onclick="suggestNav(-1)" ${suggestPage === 0 ? 'disabled' : ''}
        aria-label="Sugestões anteriores">‹</button>
      <span class="mut">${suggestPage + 1} de ${pages}</span>
      <button type="button" onclick="suggestNav(1)" ${suggestPage >= pages - 1 ? 'disabled' : ''}
        aria-label="Próximas sugestões">›</button></div>` : ''}</div>`
    + (suggestUsers.length
      ? `<div class="suggestgrid">${suggestUsers
          .slice(suggestPage * 3, suggestPage * 3 + 3).map(suggestCard).join('')}</div>`
      : '<p class="mut">Nenhum colecionador encontrado.</p>');
}
window.suggestNav = dir => { suggestPage += dir; drawSuggestions(); };
async function seguindoScreen() {
  app.innerHTML = `<h1>Seguindo</h1>
    <div class="bar"><input type="search" id="uq" placeholder="Procurar por nome, @usuário ou time"></div>
    <div id="uresults"></div><h2>Novidades de quem você segue</h2><div id="feed">
    <p class="mut">Carregando…</p></div>
    <p class="center"><button id="feedmore" hidden>Ver mais</button></p>`;
  const search = async () => {
    const q = $('#uq').value.trim();
    if (q !== suggestQuery) { suggestQuery = q; suggestPage = 0; }
    const r = await api('/api/users?q=' + encodeURIComponent(q));
    suggestUsers = r.users.filter(u => !u.isMe);
    // Sem busca é sugestão: quem ele ainda não segue aparece primeiro.
    if (!q) suggestUsers.sort((a, b) => followingHimOf(a) - followingHimOf(b));
    drawSuggestions();
  };
  $('#uq').oninput = search; search();
  feedOffset = 0; feedShirts.clear();
  await loadFeed(false);
  $('#feedmore').onclick = () => loadFeed(true);
}
async function loadFeed(more) {
  const box = $('#feed'), btn = $('#feedmore');
  if (!box) return;
  if (more) { btn.disabled = true; btn.textContent = 'Carregando…'; }
  let r;
  try { r = await api('/api/feed?offset=' + feedOffset); }
  catch (e) {
    if (!more) box.innerHTML = `<div class="empty"><p class="mut">${esc(e.message)}</p></div>`;
    if (btn) { btn.disabled = false; btn.textContent = 'Ver mais'; }
    return;
  }
  feedOffset += r.shirts.length;
  for (const s of r.shirts) feedShirts.set(s.id, s);
  const html = r.shirts.map(feedCard).join('');
  if (more) box.insertAdjacentHTML('beforeend', html);
  else box.innerHTML = html || `<div class="empty"><h2>Nada por aqui ainda 👕</h2>
    <p class="mut">${r.following
      ? 'Quem você segue ainda não adicionou camisas visíveis para você. Quando adicionarem, aparece aqui.'
      : 'Siga colecionadores para ver as novidades aqui — procure pelo nome ou @usuário acima.'}</p></div>`;
  if (btn) { btn.hidden = !r.hasMore; btn.disabled = false; btn.textContent = 'Ver mais'; }
}
// Bloco social (like + comentários) compartilhado entre feed e postagem.
// data-social/data-shirt permitem sincronizar feed e postagem aberta ao mesmo tempo.
const socialHtml = s => `<div class="social" data-social="${s.id}" data-owner="${esc(s.user_id || '')}">
    <div class="feedactions">
      <button type="button" class="likebtn${s.liked ? ' liked' : ''}" data-shirt="${s.id}"
        onclick="toggleLike(${s.id}, this)" aria-pressed="${!!s.liked}"
        aria-label="Curtir">${s.liked ? '❤️' : '🤍'} <span>${s.likes || 0}</span></button>
      <span class="mut">💬 <span class="ccount">${(s.comments || []).length}</span></span>
    </div>
    <div class="comments">${(s.comments || []).map(c => commentHtml(c, s)).join('')}</div>
    <form class="commentform" onsubmit="return sendComment(event, ${s.id})">
      <input name="body" maxlength="500" placeholder="Escreva um comentário…" autocomplete="off">
      <button class="pri">Enviar</button></form>
    <p class="err feederr"></p>
  </div>`;
const feedCard = s => `<article class="feedcard" id="feed-${s.id}">
  <div class="feedhead">${avatarHtml({ avatar: s.owner_avatar }, true)}
    <div class="grow"><button class="namelink" onclick="openUser('${esc(s.owner_username)}')"><b>${esc(s.owner_name || s.owner_username)}</b></button>${userBadges({ plan: s.owner_pro ? 'pro' : 'free', is_store: s.owner_is_store,
      ambassador: s.owner_ambassador, is_founder: s.owner_is_founder })}
      <span class="mut">${s.status === 'quero' ? 'adicionou à lista de desejos' : 'adicionou uma nova camisa'}</span><br>
      <span class="mut">@${esc(s.owner_username)} · ${relTime(s.created_at)}</span></div></div>
  <button type="button" class="feedpicbtn" onclick="openFeedShirt(${s.id})"
    aria-label="Abrir postagem da camisa ${esc(s.team)}">
    <span class="feedpic">${s.photo ? `<img src="${esc(s.photo)}" alt="" loading="lazy">` : esc(s.number || '👕')}</span></button>
  <div class="info"><h3><button type="button" class="namelink"
      onclick="openFeedShirt(${s.id})">${esc(s.team)}</button></h3>
    <div>${esc([s.season, s.type].filter(Boolean).join(' · '))}</div>
    <div class="mut">${esc([s.size && 'Tam. ' + s.size, s.brand, playerLabel(s)].filter(Boolean).join(' · '))}</div>
    ${s.status === 'quero' ? '<span class="want">Quero</span>' : ''}</div>
  ${sb && me ? socialHtml(s) : ''}
</article>`;
window.openFeedShirt = id => { const s = feedShirts.get(id);
  if (s) shirtPost(s, { id: s.user_id, name: s.owner_name,
    username: s.owner_username, avatar: s.owner_avatar,
    plan: s.owner_pro ? 'pro' : 'free', is_store: s.owner_is_store,
    ambassador: s.owner_ambassador, is_founder: s.owner_is_founder }); };
const commentHtml = (c, s) => `<div class="comment" data-comment="${c.id}">
  ${avatarHtml(c.author, true)}
  <div class="grow"><b>${esc(c.author ? c.author.name : 'Colecionador')}</b>${userBadges(c.author)}
    <span class="mut">${c.author && c.author.username ? '@' + esc(c.author.username) + ' · ' : ''}${relTime(c.created_at)}</span><br>
    ${esc(c.body)}</div>
  ${me && (c.user_id === me.id || (s && s.user_id === me.id))
    ? `<button type="button" class="delcomment" title="Apagar comentário" onclick="deleteComment(${c.id}, ${s.id})">✕</button>` : ''}
</div>`;
window.toggleLike = async (shirtId, btn) => {
  const liked = btn.classList.contains('liked');
  btn.disabled = true;
  try {
    await api('/api/like/' + shirtId, { method: liked ? 'DELETE' : 'POST' });
    // sincroniza feed e postagem (se os dois estiverem na tela)
    document.querySelectorAll(`.likebtn[data-shirt="${shirtId}"]`).forEach(b => {
      const count = b.querySelector('span');
      b.classList.toggle('liked', !liked);
      b.setAttribute('aria-pressed', String(!liked));
      b.firstChild.textContent = (!liked ? '❤️' : '🤍') + ' ';
      if (count) count.textContent =
        Math.max(0, (+count.textContent || 0) + (liked ? -1 : 1));
    });
    const fs = feedShirts.get(shirtId);
    if (fs) { fs.liked = !liked; fs.likes = Math.max(0, (fs.likes || 0) + (liked ? -1 : 1)); }
  } catch (e) {
    const box = btn.closest('[data-social]');
    const err = box && box.querySelector('.feederr');
    if (err) err.textContent = e.message;
  }
  btn.disabled = false;
};
window.sendComment = (ev, shirtId) => {
  ev.preventDefault();
  const form = ev.target, input = form.querySelector('input[name=body]');
  const body = input.value.trim();
  if (!body) return false;
  const box = form.closest('[data-social]');
  const btn = form.querySelector('button'); btn.disabled = true;
  api('/api/comments/' + shirtId, { method: 'POST', body: { body } })
    .then(r => {
      input.value = '';
      const ownerId = box ? box.dataset.owner : '';
      document.querySelectorAll(`[data-social="${shirtId}"]`).forEach(b => {
        b.querySelector('.comments').insertAdjacentHTML('beforeend',
          commentHtml(r.comment, { id: shirtId, user_id: ownerId }));
        const cc = b.querySelector('.ccount');
        if (cc) cc.textContent = (+cc.textContent || 0) + 1;
      });
      const fs = feedShirts.get(shirtId);
      if (fs) (fs.comments ||= []).push(r.comment);
    })
    .catch(e => { const err = box && box.querySelector('.feederr');
      if (err) err.textContent = e.message; })
    .finally(() => { btn.disabled = false; });
  return false;
};
window.deleteComment = async (commentId, shirtId) => {
  if (!confirm('Apagar este comentário?')) return;
  try {
    await api('/api/comments/' + commentId, { method: 'DELETE' });
    document.querySelectorAll(`[data-comment="${commentId}"]`)
      .forEach(el => el.remove());
    document.querySelectorAll(`[data-social="${shirtId}"] .ccount`)
      .forEach(cc => cc.textContent = Math.max(0, (+cc.textContent || 0) - 1));
    const fs = feedShirts.get(shirtId);
    if (fs && fs.comments) fs.comments = fs.comments.filter(c => c.id !== commentId);
  } catch (e) { alert(e.message); }
};
const personRow = (u, closeFirst) => `<div class="person">${avatarHtml(u, true)}
  <button class="grow" style="border:0;background:none;text-align:left;padding:0"
    onclick="${closeFirst ? "document.querySelector('#dlg').close();" : ''}openUser('${esc(u.username)}')">
    <b>${esc(u.name)}</b>${userBadges(u)}<br><span class="mut">@${esc(u.username || '')}
    ${u.favoriteTeam ? ' · torce para o ' + esc(u.favoriteTeam) : ''} · ${followersLabel(u.followers)}</span></button>
  ${u.isMe ? '' : `<button class="${followingHimOf(u) ? '' : 'pri'}"
    onclick="toggleFollow('${u.id}', ${followingHimOf(u)})">${followingHimOf(u) ? 'Seguindo' : 'Seguir'}</button>`}</div>`;
window.toggleFollow = async (id, following) => {
  await api('/api/follow/' + id, { method: following ? 'DELETE' : 'POST' });
  const r = await api('/api/me'); me = r.user; render(); };
window.openUser = username => { if (!username) return; viewUser = username; render(); };
// Contadores de seguidores/seguindo clicáveis: abrem a lista de pessoas.
window.peopleDialog = kind => {
  const list = (window._peopleLists || {})[kind] || [];
  dlg.className = '';
  dlg.innerHTML = `<h2>${kind === 'followers' ? 'Seguidores' : 'Seguindo'}</h2>
    ${list.map(u => personRow(u, true)).join('') || '<p class="mut">Ninguém ainda.</p>'}
    <p class="row"><button class="pri" onclick="document.querySelector('#dlg').close()">Fechar</button></p>`;
  if (!dlg.open) dlg.showModal();
};
let profileCtx = null; // dono + camisas do perfil aberto, p/ abrir a postagem
window.openProfileShirt = id => { if (!profileCtx) return;
  const s = profileCtx.shirts.find(x => x.id === id);
  if (s) shirtPost(s, profileCtx.owner); };
async function publicProfile(username) {
  app.innerHTML = '<p class="mut">Carregando perfil…</p>';
  try {
    const r = await api('/api/users/' + encodeURIComponent(username));
    const u = r.user;
    profileCtx = { owner: u, shirts: r.shirts || [] };
    window._peopleLists = { followers: r.followersList || [], following: r.followingList || [] };
    app.innerHTML = `<p><button onclick="${me ? 'viewUser=null;history.replaceState(null,\'\',\'/\');render()' : "location.href='/'"}">${me ? '← Voltar' : 'Acervo de camisas'}</button></p>
      <div class="card"><div class="row profilehead">${avatarHtml(u)}
        <div class="profileinfo"><h1>${esc(u.name)}${userBadges(u)}</h1>
        <p class="mut profilemeta">@${esc(u.username || '')}${u.favoriteTeam ? ' · torce para o ' + esc(u.favoriteTeam) : ''}</p>
        <p class="mut profilemeta">${shirtsCountPrefix(r.shirts)}<button type="button" class="countlink" onclick="peopleDialog('followers')">${followersLabel(u.followers)}</button> · <button type="button" class="countlink" onclick="peopleDialog('following')">${followingCountOf(u, r.followingList)} seguindo</button></p></div>
        ${u.isMe ? '' : me ? `<button class="profileaction ${followingHimOf(u) ? '' : 'pri'}"
          onclick="toggleFollow('${u.id}', ${followingHimOf(u)})">${followingHimOf(u) ? 'Seguindo' : 'Seguir'}</button>`
          : '<button class="profileaction pri" onclick="location.href=\'/\'">Criar minha conta grátis</button>'}
      </div></div>
      <h2>Acervo</h2>
      ${r.shirts === null ? '<div class="empty"><p class="mut">Acervo privado. Vocês precisam se seguir mutuamente para um ver o acervo do outro.</p></div>'
        : r.shirts.length ? `<div class="grid">${r.shirts.map(s =>
            shirtCard(s, me ? `openProfileShirt(${s.id})` : '')).join('')}</div>`
        : '<p class="mut">Nenhuma camisa cadastrada ainda.</p>'}
      ${me ? `<h2>Seguidores</h2>${r.followersList.map(personRow).join('') || '<p class="mut">—</p>'}
      <h2>Seguindo</h2>${r.followingList.map(personRow).join('') || '<p class="mut">—</p>'}` : ''}`;
  } catch (e) { app.innerHTML = `<div class="empty"><h2>${esc(e.message)}</h2>
    <p><button class="pri" onclick="location.href='/'">Ir para o Acervo de camisas</button></p></div>`; }
}

// ---------- perfil ----------
// Card do plano no Perfil: abre o que o gratuito inclui e o que o Pro adiciona.
window.planDialog = () => {
  dlg.className = '';
  dlg.innerHTML = `<h2>Plano Gratuito</h2>
    <ul class="planlist">
      <li>Acervo de camisas ilimitado</li>
      <li>Lista de desejos (camisas que você quer)</li>
      <li>Feed de quem você segue, com likes e comentários</li>
      <li>História da camisa: fotos usando, jogadores notáveis e curiosidades</li>
      <li>Marketplace: até 5 anúncios ativos, negociação no WhatsApp sem taxa</li>
      <li>Card da coleção e de cada camisa pra compartilhar</li>
      <li>PDF do seu acervo</li>
      <li>Estatísticas da coleção</li>
      <li>Link público do seu perfil</li>
    </ul>
    <h3>E no Pro?</h3>
    <p>No plano Pro você anuncia sem limite no marketplace, ganha o selo ⭐ Pro no perfil e seus anúncios aparecem com prioridade para quem está procurando camisa. Ideal pra quem vende com frequência e pra lojas que querem alcançar mais colecionadores.</p>
    <p class="row"><button class="pri" onclick="document.querySelector('#dlg').close()">Fechar</button></p>`;
  if (!dlg.open) dlg.showModal();
};
// Rodapé "Ajude o criador" (todas as telas, inclusive login): apoio via Pix.
window.creatorDialog = () => {
  dlg.className = '';
  dlg.innerHTML = `<h2>Ajude o criador ❤️</h2>
    <p>O Acervo de Camisas foi feito por um colecionador, pra colecionadores — e é mantido no ar com muito carinho (e alguns custos de servidor 😅).</p>
    <p>Se o app te ajuda a organizar sua coleção, considere apoiar com qualquer valor. Toda ajuda mantém o app ativo, gratuito e recebendo novidades.</p>
    <p><b>Pix:</b> andersonmendens@gmail.com</p>
    <p class="row"><button type="button" id="copypix">Copiar chave Pix</button>
      <span class="mut" id="pixmsg" role="status"></span></p>
    <p>Muito obrigado! 👕</p>
    <p class="row"><button class="pri" onclick="document.querySelector('#dlg').close()">Fechar</button></p>`;
  if (!dlg.open) dlg.showModal();
  $('#copypix').onclick = async e => {
    const btn = e.target, msg = $('#pixmsg');
    try { await navigator.clipboard.writeText('andersonmendens@gmail.com'); }
    catch {
      const t = document.createElement('textarea');
      t.value = 'andersonmendens@gmail.com';
      document.body.append(t); t.select();
      try { document.execCommand('copy'); } catch {}
      t.remove();
    }
    msg.textContent = 'Chave copiada!';
    const old = btn.textContent; btn.textContent = 'Chave copiada!';
    setTimeout(() => { btn.textContent = old; msg.textContent = ''; }, 2000);
  };
};
// Instalar o app (PWA): botão no rodapé quando o navegador permite;
// no iPhone mostra o passo a passo do Safari. Some se já estiver instalado.
let deferredInstall = null;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches
  || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
function showInstallBtn() {
  const b = document.querySelector('#installbtn');
  if (b && !isStandalone() && (deferredInstall || isIOS())) b.hidden = false;
}
addEventListener('beforeinstallprompt', e => {
  e.preventDefault(); deferredInstall = e; showInstallBtn();
});
addEventListener('appinstalled', () => {
  deferredInstall = null;
  const b = document.querySelector('#installbtn');
  if (b) b.hidden = true;
});
document.addEventListener('DOMContentLoaded', showInstallBtn);
window.installApp = async () => {
  if (deferredInstall) {
    deferredInstall.prompt();
    const choice = await deferredInstall.userChoice.catch(() => null);
    if (choice && choice.outcome === 'accepted') deferredInstall = null;
    showInstallBtn();
    return;
  }
  dlg.className = '';
  dlg.innerHTML = `<h2>Instalar o app 📲</h2>
    <p>No iPhone: toque em <b>Compartilhar</b> (o quadradinho com a seta pra cima)
    e depois em <b>Adicionar à Tela de Início</b>.</p>
    <p>No Android: menu <b>⋮</b> do Chrome → <b>Instalar app</b>.</p>
    <p class="row"><button class="pri" onclick="document.querySelector('#dlg').close()">Entendi</button></p>`;
  if (!dlg.open) dlg.showModal();
};
// Rodapé "Sugestões e bugs": qualquer pessoa envia; só o Fundador lê
// (área no Perfil dele). Tabela public.feedback (supabase/sugestoes.sql).
window.feedbackDialog = () => {
  dlg.className = '';
  dlg.innerHTML = `<h2>Sugestões e bugs 💡</h2>
    <p>Achou um bug ou teve uma ideia pra melhorar o app? Conta aqui que chega direto pro criador 👕</p>
    <form id="fbf" style="display:grid;gap:10px">
      <label>Tipo<select id="fbkind">
        <option value="sugestao">💡 Sugestão</option>
        <option value="bug">🐛 Bug / erro</option>
        <option value="outro">💬 Outro</option></select></label>
      <label>Sua mensagem<textarea id="fbmsg" rows="4" maxlength="2000" required
        placeholder="Ex.: na hora de adicionar a camisa a foto não carregou…"></textarea></label>
      ${me ? '' : `<label>Seu contato (opcional)<input id="fbcontact" maxlength="120"
        placeholder="@instagram ou e-mail, se quiser resposta"></label>`}
      <p class="err" id="fberr"></p>
      <p class="row"><button class="pri" id="fbsend">Enviar</button>
        <button type="button" onclick="document.querySelector('#dlg').close()">Cancelar</button></p>
    </form>`;
  if (!dlg.open) dlg.showModal();
  $('#fbf').onsubmit = async e => {
    e.preventDefault();
    const msg = $('#fbmsg').value.trim();
    if (msg.length < 3) { $('#fberr').textContent = 'Escreve um pouquinho mais 🙂'; return; }
    const btn = $('#fbsend'); btn.disabled = true; btn.textContent = 'Enviando…';
    try {
      if (!sb) throw new Error('Sem conexão com o servidor agora.');
      const row = { kind: $('#fbkind').value, message: msg,
        user_id: me ? me.id : null, username: me ? me.username : null,
        contact: me ? null : ($('#fbcontact').value.trim() || null) };
      const { error } = await sb.from('feedback').insert(row);
      if (error) throw sbErr(error);
      dlg.innerHTML = `<h2>Recebido! 💚</h2>
        <p>Muito obrigado por ajudar a melhorar o Acervo de Camisas.</p>
        <p class="row"><button class="pri" onclick="document.querySelector('#dlg').close()">Fechar</button></p>`;
    } catch (err) {
      btn.disabled = false; btn.textContent = 'Enviar';
      $('#fberr').textContent = 'Não consegui enviar agora: ' + err.message;
    }
  };
};
// Caixa de entrada do Fundador: sugestões/bugs recebidos.
window.feedbackInbox = async () => {
  dlg.className = 'wide';
  dlg.innerHTML = '<h2>📥 Sugestões e bugs</h2><p class="mut">Carregando…</p>';
  if (!dlg.open) dlg.showModal();
  const kindLabel = { sugestao: '💡 Sugestão', bug: '🐛 Bug', outro: '💬 Outro' };
  const draw = rows => {
    dlg.innerHTML = `<h2>📥 Sugestões e bugs (${rows.length})</h2>
      ${rows.length ? rows.map(r => `<div class="card" style="margin:8px 0">
        <p><b>${kindLabel[r.kind] || r.kind}</b> · ${r.username ? '@' + esc(r.username) : 'visitante'}
          ${r.contact ? '· ' + esc(r.contact) : ''}
          <span class="mut">· ${new Date(r.created_at).toLocaleString('pt-BR')}</span>
          ${r.status === 'nova' ? '<span class="want">nova</span>' : `<span class="mut">${esc(r.status)}</span>`}</p>
        <p>${esc(r.message)}</p>
        <p class="row">
          ${r.status !== 'lida' ? `<button type="button" onclick="feedbackSet(${r.id},'lida')">Marcar lida</button>` : ''}
          ${r.status !== 'resolvida' ? `<button type="button" onclick="feedbackSet(${r.id},'resolvida')">Resolvida ✅</button>` : ''}
          <button type="button" class="del" onclick="feedbackDel(${r.id})">Apagar</button></p>
      </div>`).join('') : '<p class="mut">Nenhuma sugestão ainda.</p>'}
      <p class="row"><button class="pri" onclick="document.querySelector('#dlg').close()">Fechar</button></p>`;
  };
  window._feedbackDraw = draw;
  const { data, error } = await sb.from('feedback').select('*')
    .order('created_at', { ascending: false }).limit(200);
  if (error) { dlg.innerHTML = `<h2>📥 Sugestões e bugs</h2><p class="err">${esc(sbMsg(error.message))}</p>
    <p class="row"><button class="pri" onclick="document.querySelector('#dlg').close()">Fechar</button></p>`; return; }
  window._feedbackRows = data || [];
  draw(window._feedbackRows);
};
window.feedbackSet = async (id, status) => {
  const { error } = await sb.from('feedback').update({ status }).eq('id', id);
  if (error) return alert(sbMsg(error.message));
  const r = (window._feedbackRows || []).find(x => x.id === id);
  if (r) r.status = status;
  if (window._feedbackDraw) window._feedbackDraw(window._feedbackRows);
  refreshFeedbackBadge();
};
window.feedbackDel = async id => {
  if (!confirm('Apagar esta mensagem?')) return;
  const { error } = await sb.from('feedback').delete().eq('id', id);
  if (error) return alert(sbMsg(error.message));
  window._feedbackRows = (window._feedbackRows || []).filter(x => x.id !== id);
  if (window._feedbackDraw) window._feedbackDraw(window._feedbackRows);
  refreshFeedbackBadge();
};
async function refreshFeedbackBadge() {
  const el = document.querySelector('#fbbadge');
  if (!el || !sb || !me || !me.isFounder) return;
  const { count } = await sb.from('feedback')
    .select('*', { count: 'exact', head: true }).eq('status', 'nova');
  el.textContent = count ? ` (${count} nova${count === 1 ? '' : 's'})` : '';
}
async function perfilScreen() {
  const [stats, mine] = await Promise.all([api('/api/stats'),
    api('/api/users/' + encodeURIComponent(me.username)).catch(() => null)]);
  window._peopleLists = { followers: (mine && mine.followersList) || [],
    following: (mine && mine.followingList) || [] };
  app.innerHTML = `<h1>Perfil</h1>
    <div class="card"><div class="row profilehead">${avatarHtml(me)}
      <div class="profileinfo"><h2>${esc(me.name)}${userBadges(me)}</h2>
      <p class="mut profilemeta">@${esc(me.username || '')} · ${esc(me.email)}</p>
      ${me.favoriteTeam ? `<p class="mut profilemeta">Torce para o ${esc(me.favoriteTeam)}</p>` : ''}
      <p class="mut profilemeta">${shirtsLabel(stats.tenho, stats.quero)} ·
        <button type="button" class="countlink" onclick="peopleDialog('followers')">${followersLabel(me.followers)}</button> ·
        <button type="button" class="countlink" onclick="peopleDialog('following')">${followingCountOf(me)} seguindo</button></p>
      ${planCard(me)}</div></div>
      <p class="mut">Valor estimado da coleção: ${money(stats.totalEst) || 'R$ 0'}</p>
      <p class="mut">Link público: <a href="${esc(publicLink(me.username))}">${esc(publicLink(me.username))}</a></p>
      <div class="row"><button type="button" id="copypublic">Copiar link</button>
        <button type="button" id="sharepublic">Compartilhar link</button>
        <button type="button" class="pri" id="card">Gerar card da coleção</button></div></div>
    ${me.isFounder ? `<div class="card"><button type="button" class="pri" style="width:100%"
      onclick="feedbackInbox()">📥 Sugestões e bugs recebidos<span id="fbbadge"></span></button></div>` : ''}
    <form id="pf" class="card" style="display:grid">
      <h2 class="full">Editar perfil</h2>
      <label class="full">Foto de perfil<input id="pavatar" type="file" accept="image/*,image/heic,image/heif,image/heic-sequence,image/heif-sequence,.heic,.heif,.heics,.heifs"></label>
      <label>Nome<input id="pname" value="${esc(me.name)}"></label>
      <label>@usuário<input id="pusername" value="${esc(me.username || '')}"></label>
      <label>Time que torce<input id="pteam" list="teams2" value="${esc(me.favoriteTeam || '')}"></label>
      <datalist id="teams2">${['Flamengo','Corinthians','São Paulo','Palmeiras','Santos','Grêmio','Internacional','Atlético Mineiro','Cruzeiro','Botafogo','Fluminense','Vasco','Bahia','Fortaleza','Angra dos Reis EC','Borussia Dortmund','Real Madrid','Barcelona'].map(t => `<option value="${t}">`).join('')}</datalist>
      <label>E-mail (não pode mudar)<input value="${esc(me.email)}" disabled></label>
      <label>Privacidade do acervo<select id="pprivacy">
        <option value="private" ${me.privacy === 'private' ? 'selected' : ''}>Privado (só eu + follow mútuo)</option>
        <option value="followers" ${me.privacy === 'followers' ? 'selected' : ''}>Só seguidores</option>
        <option value="public" ${me.privacy === 'public' ? 'selected' : ''}>Público</option></select></label>
      <p class="err full" id="perr"></p>
      <div class="row full"><button class="pri">Salvar perfil</button>
      ${me.avatar ? '<button type="button" id="rmavatar">Remover foto</button>' : ''}</div>
    </form>
    <form id="pwf" class="card" style="display:grid">
      <h2 class="full">Trocar senha</h2>
      <label>Senha atual<input id="pwcur" type="password" autocomplete="current-password"></label>
      <label>Nova senha<input id="pwnext" type="password" minlength="6" autocomplete="new-password"></label>
      <p class="err full" id="pwerr"></p>
      <div class="row full"><button>Trocar senha</button></div>
    </form>
    ${mine ? `<h2>Seguidores</h2>${mine.followersList.map(personRow).join('') || '<p class="mut">—</p>'}
    <h2>Seguindo</h2>${mine.followingList.map(personRow).join('') || '<p class="mut">—</p>'}` : ''}
    <div class="card"><button class="del" id="logout" style="width:100%">Sair da conta</button></div>
    <p class="mut center"><a href="#" id="terms">Termos de Uso</a> · <a href="#" id="privacy">Privacidade (LGPD)</a></p>`;
  refreshFeedbackBadge();
  $('#copypublic').onclick = e => copyText(publicLink(me.username), e.target);
  $('#sharepublic').onclick = () => shareLink(publicLink(me.username), 'Acervo de camisas de ' + me.name);
  $('#card').onclick = cardDialog;
  let avatarData;
  $('#pavatar').onchange = async e => { const f = e.target.files[0]; if (!f) return;
    try { const img = await decodePhoto(f, m => $('#perr').textContent = m);
      const c = document.createElement('canvas'); c.width = c.height = 400;
      const side = Math.min(img.width, img.height);
      c.getContext('2d').drawImage(img, (img.width - side) / 2, (img.height - side) / 2,
        side, side, 0, 0, 400, 400);
      if (img.close) img.close();
      avatarData = c.toDataURL('image/jpeg', .88); $('#perr').textContent = ''; }
    catch { $('#perr').textContent = PHOTO_ERR; } };
  const rm = $('#rmavatar'); if (rm) rm.onclick = async () => {
    me = (await api('/api/me', { method: 'PATCH', body: { avatar: '' } })).user; render(); };
  $('#pf').onsubmit = async e => { e.preventDefault();
    const b = { name: $('#pname').value, username: $('#pusername').value,
      favoriteTeam: $('#pteam').value, privacy: $('#pprivacy').value };
    if (avatarData !== undefined) b.avatar = avatarData;
    try { me = (await api('/api/me', { method: 'PATCH', body: b })).user; render(); }
    catch (err) { $('#perr').textContent = err.message; } };
  $('#pwf').onsubmit = async e => { e.preventDefault();
    try { await api('/api/me/password', { method: 'POST',
        body: { current: $('#pwcur').value, next: $('#pwnext').value } });
      $('#pwerr').textContent = 'Senha trocada.'; e.target.reset();
    } catch (err) { $('#pwerr').textContent = err.message; } };
  $('#logout').onclick = async () => { await api('/api/logout', { method: 'POST' });
    me = null; privBannerOff = false; setNotifBadge(0); authScreen(); };
  const legal = (title, text) => e => { e.preventDefault();
    dlg.innerHTML = `<h2>${title}</h2><div>${text}</div>
      <p class="row"><button class="pri" onclick="document.querySelector('#dlg').close()">Fechar</button></p>`;
    dlg.showModal(); };
  $('#terms').onclick = legal('Termos de Uso',
    `<p>O Acervo de camisas é uma ferramenta gratuita para catalogar coleções, seguir colecionadores
     e anunciar camisas. <b>Nenhuma venda acontece dentro do app</b>: negociação, pagamento e entrega
     são combinados diretamente entre os usuários (ex.: WhatsApp), por conta e risco deles.</p>
     <p>Não anuncie produtos falsificados como originais nem use fotos de terceiros sem autorização.
     Contas que descumprirem podem ser removidas.</p>`);
  $('#privacy').onclick = legal('Privacidade (LGPD)',
    `<p>Guardamos apenas o necessário para o app funcionar: nome, e-mail, @usuário, time que torce,
     foto de perfil e os dados das camisas/anúncios que você cadastra. Senhas ficam com hash, nunca em texto.</p>
     <p>Seu e-mail não é exibido publicamente. Você controla a privacidade do acervo e pode excluir
     suas camisas, anúncios e pedir a exclusão da conta a qualquer momento pelo contato do site.</p>`);
}

// ---------- início ----------
function configScreen() {
  menu.hidden = true;
  app.innerHTML = `<div class="auth card"><img class="logo" src="/logo.png" alt="Acervo de Camisas">
    <p>Falta só conectar o banco gratuito (Supabase) para o site funcionar.</p>
    <ol style="text-align:left;line-height:1.7">
      <li>Crie a conta e o projeto em <b>supabase.com</b></li>
      <li>Rode o arquivo <b>supabase/schema.sql</b> no SQL Editor</li>
      <li>Em <b>Project Settings → API</b>, copie a <b>Project URL</b> e a chave <b>anon public</b></li>
      <li>Cole os dois valores em <b>public/config.js</b> e publique de novo</li>
    </ol>
    <p class="mut">Passo a passo completo no README do projeto. Nunca cole a chave service_role.</p></div>`;
}
(async () => {
  const code = new URLSearchParams(location.search).get('colecao');
  if (code) sharedView = code;
  const route = location.pathname.match(/^\/@([^/]+)\/?$/);
  if (route && !sharedView) { try { viewUser = decodeURIComponent(route[1]).toLowerCase(); }
    catch { viewUser = route[1].toLowerCase(); } }
  if (!sb) { // sem Supabase: só funciona com o servidor local Node
    const probe = await fetch('/api/me').then(r => r.ok ? r.json() : null).catch(() => null);
    if (!probe || !('user' in probe)) return configScreen();
    me = probe.user; googleOn = !!probe.google;
  } else {
    const r = await api('/api/me').catch(() => ({ user: null, google: true }));
    me = r.user; googleOn = true;
  }
  if (sharedView) { if (me) { menu.hidden = false; setupMenu(); refreshNotifBadge(); }
    return sharedScreen(); }
  if (viewUser) { if (me) { menu.hidden = false; setupMenu(); refreshNotifBadge(); }
    else menu.hidden = true;
    return publicProfile(viewUser); }
  if (me) start(); else authScreen();
})();

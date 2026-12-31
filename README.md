# Acervo de camisas — versão site (definitivo grátis)

Site responsivo (celular e computador) do **Acervo de camisas**: catalogue suas
camisas, siga colecionadores e anuncie no marketplace com negociação direto pelo
WhatsApp (nada é vendido dentro do app). Tudo gratuito, **sem domínio próprio**:
você ganha um subdomínio grátis tipo `acervo-de-camisas.vercel.app`.

**Arquitetura escolhida (R$ 0/mês):**

- **Supabase Free** — banco Postgres, login e-mail/senha **e Google**, fotos no Storage
- **Vercel / Netlify / Cloudflare Pages** — o site (pasta `public/`) hospedado grátis
- O navegador fala direto com o Supabase; não há servidor nosso para manter

Também é **PWA instalável**: no celular, abra o site e toque em
“Adicionar à tela inicial”.

---

## Passo a passo para pôr no ar (clique a clique)

Você só cria as contas gratuitas no seu e-mail e cola dois valores num arquivo.
Nenhum cartão é pedido. Tempo estimado: 20–30 min.

### Parte 1 — Supabase (banco + login + fotos)

1. Acesse **https://supabase.com** → **Start your project** → entre com GitHub ou e-mail.
2. **New project**: nome `acervo-de-camisas`, crie uma senha do banco (guarde),
   região **South America (São Paulo)** → **Create new project**. Aguarde ~2 min.
3. No menu esquerdo: **SQL Editor** → **New query** → abra o arquivo
   [`supabase/schema.sql`](supabase/schema.sql) deste projeto, copie **tudo**,
   cole e clique em **Run**. Deve aparecer “Success”. Isso cria as tabelas
   (perfis, camisas, anúncios, seguidores), as regras de privacidade (RLS),
   o bucket de fotos `fotos` e o perfil automático ao criar conta.
4. Confira o bucket: menu **Storage** → deve existir o bucket público **`fotos`**
   (o script já cria; se não existir: **New bucket** → nome `fotos` → marque
   **Public bucket** → **Create**).
5. Copie as chaves: **Project Settings** (engrenagem) → **API**:
   - **Project URL** (ex.: `https://abcdefgh.supabase.co`)
   - chave **`anon public`** (começa com `eyJ...`)
   - ⚠️ **Nunca** copie a chave `service_role` para o site. A `anon` é pública
     por design; quem protege os dados são as regras RLS do passo 3.
6. Cole os dois valores em [`public/config.js`](public/config.js):
   ```js
   window.ACERVO_CONFIG = {
     SUPABASE_URL: 'https://abcdefgh.supabase.co',
     SUPABASE_ANON_KEY: 'eyJ...sua-chave-anon...',
   };
   ```

### Parte 2 — Login com Google (opcional, mas recomendado)

Sem isso, o login e-mail/senha já funciona; o botão Google só passa a
funcionar depois destes passos.

1. Acesse **https://console.cloud.google.com** → crie um projeto (grátis).
2. **APIs e serviços → Tela de permissão OAuth**: tipo **Externo**, nome do app
   “Acervo de camisas”, seu e-mail → salvar.
3. **Credenciais → Criar credenciais → ID do cliente OAuth → Aplicativo da Web**.
4. Em **URIs de redirecionamento autorizados**, adicione a URL que o Supabase
   mostra em **Authentication → Providers → Google** (algo como
   `https://abcdefgh.supabase.co/auth/v1/callback`).
5. Copie o **Client ID** e o **Client Secret** gerados.
6. No Supabase: **Authentication → Providers → Google** → ligue o provedor,
   cole Client ID e Secret → **Save**.

### Parte 3 — Publicar o site (Vercel, grátis)

1. Suba esta pasta para um repositório no **GitHub** (grátis).
   ⚠️ Confira se o `public/config.js` já está com seus valores do Supabase.
2. Acesse **https://vercel.com** → entre com GitHub → **Add New → Project** →
   importe o repositório. O arquivo `vercel.json` já diz que o site é a pasta
   `public/`; não precisa mudar nada → **Deploy**.
3. Pronto: seu site está em `https://SEU-PROJETO.vercel.app` (subdomínio grátis).
   Para trocar o nome: **Settings → Domains** no projeto da Vercel.

**Alternativas equivalentes:** Netlify (o `netlify.toml` já está pronto:
**Add new site → Import from GitHub**) ou Cloudflare Pages
(**Workers & Pages → Create → Pages**, pasta de saída `public`).

### Parte 4 — URLs de redirect do login (importante!)

Para o login (Google e confirmação/recuperação por e-mail) voltar para o
seu site:

1. No Supabase: **Authentication → URL Configuration**.
2. **Site URL**: `https://SEU-PROJETO.vercel.app`
3. **Redirect URLs**: adicione `https://SEU-PROJETO.vercel.app/**`
   (e, se for testar local, `http://localhost:3000/**`).
4. **Save**.

### Parte 5 — Primeira entrada

1. Abra seu site → **Criar conta grátis** (ou **Entrar com Google**).
   Se a confirmação por e-mail estiver ligada no Supabase
   (**Authentication → Providers → Email → Confirm email**), confirme pelo
   link no e-mail e depois entre. Para facilitar no começo, você pode
   desligar essa confirmação.
2. Com o acervo vazio, aparece o botão **“Importar as 23 camisas do Anderson”**
   (11 tenho + 12 quero, com fotos). Toque nele uma vez; rodar de novo não duplica.
3. Complete seu perfil: foto, @usuário, time que torce e privacidade do acervo.

### Limites honestos do plano gratuito

- **Supabase Free:** 500 MB de banco, 1 GB de fotos, 50 mil usuários
  ativos/mês. O projeto **pausa após 1 semana sem nenhum uso** — é só reativar
  no painel (um acesso semanal evita). Sem backup automático: exporte o CSV
  do acervo de vez em quando.
- **Vercel/Netlify Free:** de sobra para um site começando; uso comercial em
  escala pode pedir plano pago no futuro.
- E-mails de confirmação/recuperação do Supabase têm limite baixo no free;
  se crescer, configure um SMTP próprio depois.

---

## Modo local (desenvolvimento, sem Supabase)

Continua funcionando como antes, com servidor Node + SQLite:

```bash
cd acervo-de-camisas-site
npm start          # http://localhost:3000
npm run seed       # opcional: conta do Anderson com as 23 camisas
```

Pré-requisito: Node.js 22+. Sem `npm install` (zero dependências).
Com o `public/config.js` ainda nos placeholders, o site usa este servidor
local automaticamente. **Ao preencher o config.js com o Supabase, o site
passa a usar o Supabase** (inclusive localmente) — é assim que ele roda na
Vercel/Netlify. A conta local do seed é `anderson@acervo.local` / `trocar123`
(troque no Perfil; só existe no modo local).

## O que tem no site

- Contas e-mail/senha **e Google** (Supabase Auth), cada acervo isolado
- @usuário único, time que torce, perfil com foto/nome/senha (e-mail não muda), sair
- Grade tenho/quero com foto, busca, filtros e ordenação
- Formulário completo + link do Football Kit Archive preenchendo time/temporada/modelo
- Foto por upload ou colar, **Padronizar foto** e **Virar mockup** (recorte no navegador),
  fotos guardadas no bucket `fotos` do Supabase
- Estatísticas e valor do acervo (preço pago / valor estimado)
- Compartilhar coleção por link somente leitura (`?colecao=CÓDIGO`, código secreto)
- Marketplace: anunciar, buscar, filtrar, botão **Chamar no WhatsApp** — sem carrinho,
  sem pagamento, sem taxa
- Buscar usuários, seguir/deixar de seguir, perfil público, privacidade do acervo
- Exportar CSV e PDF (imprimir), tema claro/escuro, menu superior fixo, PWA instalável

## Estrutura do projeto

```
public/              o site (é isto que vai pra Vercel/Netlify)
  index.html         página única
  config.js          ← cole aqui Project URL + chave anon do Supabase
  app.js             interface + camada Supabase (e reserva p/ modo local)
  style.css          visual responsivo, tema claro/escuro
  manifest.webmanifest, sw.js, icon.svg   PWA instalável
  seed-camisas.json  as 23 camisas do Anderson p/ importar com 1 toque
  seed/              fotos dessas camisas
supabase/schema.sql  tabelas + privacidade (RLS) + bucket (rodar 1 vez)
vercel.json          deploy na Vercel (site = pasta public/)
netlify.toml         deploy na Netlify (idem)
server.js, seed.js   modo local Node/SQLite (desenvolvimento)
render.yaml          alternativa de teste no Render (disco não persistente)
```

## Próximos passos para Google Play e App Store

1. **Validar no site/PWA primeiro** (grátis): usuários reais, feedback, nome e logo.
2. **Google Play:** conta de desenvolvedor US$ 25 (uma vez). Conta pessoal nova
   exige teste fechado com 12 testadores por 14 dias. O app pode ser este mesmo
   código empacotado (Capacitor) ou um TWA a partir do PWA.
3. **App Store:** Apple Developer Program US$ 99/ano, revisão da Apple.
4. Domínio próprio é opcional e entra depois (apontar o domínio na Vercel e
   atualizar as URLs de redirect no Supabase).

# Diário Gamer

_Arquivo pessoal de jogos._ (Pasta e pacote continuam com o nome técnico `players-journal`.)

Diário pessoal de videogames: arquivo de jogos por ano, página de cada jogo, avaliações de 0,5 a 5 estrelas, status, comentários, galeria de prints, lista de desejos e backup. Visual Neon Atmosférico: halo neon com a cor de cada capa, partículas discretas no fundo e transição ao abrir um jogo.

HTML, CSS e JavaScript puros no navegador. Um pequeno servidor Node.js com Express grava os dados em arquivos do próprio projeto.

## Requisitos

- [Node.js](https://nodejs.org/) 22.12 ou superior (testado com 24), só para o modo local (`npm start`). O GitHub Pages não precisa de Node.

## Instalação e execução

```bash
cd players-journal
npm install      # só na primeira vez: instala o Express
npm start
```

Abra **http://localhost:3000**. Para parar o servidor, use `Ctrl+C`.

Se a porta 3000 estiver ocupada, use outra porta:

- PowerShell: `$env:PORT=3001; npm start`
- Prompt de comando (cmd): `set PORT=3001 && npm start`
- Linux ou macOS: `PORT=3001 npm start`

O servidor só escuta em `127.0.0.1`, então nada fica exposto na rede.

> Abrir o `index.html` direto pelo explorador de arquivos (`file://`) não funciona: o navegador bloqueia a leitura do JSON. Use sempre `npm start`.

## Como usar

**Cadastrar o primeiro jogo:** na homepage, clique em um dos cards com `+` ou em **+ Adicionar jogo**. Preencha o nome, escolha a capa (JPG, JPEG, PNG ou WEBP, até 10 MB), escolha o status e confira o ano. A nota, as datas, as plataformas e os comentários são opcionais. Depois de clicar em **Salvar**, a página mostra o registro pronto.

- **Nota:** clique na metade esquerda ou direita de uma estrela. Pelo teclado, use as setas. **Sem nota** apaga a avaliação.
- **Status:** Jogando, Zerado, Não zerado, Em pausa ou Abandonado.
- **Gênero:** opcional, um ou mais da lista pré-definida (`GENRES` em `js/utilitarios.js`; para incluir um gênero novo, basta acrescentá-lo ali). Aparece na página do jogo e em Estatísticas → Por gênero.
- **Ano em que joguei:** escolhido numa lista de anos (de 1950 até o ano que vem).
- **Galeria:** no formulário, **+ Adicionar imagens** aceita várias fotos ou prints de uma vez (até 40 por jogo, 10 MB cada). Elas aparecem só na página do jogo, nunca no card da homepage. Clique numa imagem para ampliar; as setas do teclado navegam e `Esc` fecha. As imagens novas e as remoções só valem quando você salva.
- **Ano:** define em que seção da homepage o jogo aparece. Se você mudar o ano, o jogo muda de seção.
- **Editar ou excluir:** abra o jogo e use **Editar** ou **Excluir**. A exclusão pede confirmação.
- **Pesquisa:** o campo da homepage filtra pelo nome e ignora acentos.
- **Quero jogar (lista de desejos):** fica no fim da homepage. O botão **▶ Iniciado** abre o formulário do diário já com o nome, a capa, as plataformas e o status **Jogando**. Ao salvar, o jogo entra no arquivo e sai da lista.
- **Estatísticas:** página própria, no cabeçalho.

## Estrutura

```text
players-journal/
├── index.html            homepage: arquivo por ano + lista de desejos
├── jogo.html             página do jogo (jogo.html?id=…), cadastro e edição
├── estatisticas.html     estatísticas
├── configuracoes.html    backup e aparência
├── server.js             servidor local (Express) e API /api
├── scripts/senha.js      define a senha do dono (npm run senha)
├── .nojekyll             faz o GitHub Pages publicar os arquivos como estão
├── package.json
├── data/jogos.json       todos os dados
├── assets/covers/        capas enviadas
├── assets/screenshots/   fotos e prints das galerias
├── assets/icons/         favicon
├── css/                  style.css (base), components.css, efeitos.css (Neon Atmosférico), responsive.css
├── js/
│   ├── app.js            homepage
│   ├── jogos.js          agrupamento por ano, cards, filtros e estatísticas
│   ├── formulario.js     página do jogo
│   ├── desejos.js        lista de desejos
│   ├── armazenamento.js  leitura e gravação (API local, GitHub ou JSON estático)
│   ├── github.js         modo GitHub: chave de acesso e gravação no repositório
│   ├── regras.js         validação dos dados (usada pelo servidor e pelo modo GitHub)
│   ├── imagens.js        compressão das imagens antes de enviar
│   ├── package.json      marca js/ como módulos ES (para o servidor usar regras.js)
│   ├── backup.js         configurações
│   ├── paleta.js         paleta de cores (Configurações)
│   ├── tema.js           aplica a paleta salva em todas as páginas
│   ├── estatisticas.js   página de estatísticas
│   ├── efeitos.js        neon por capa, partículas, transição de abertura
│   └── utilitarios.js    estrelas, seletor de plataformas, avisos
└── tests/api.test.js     testes da API (npm test)
```

### Formato de `data/jogos.json`

```json
{
  "version": 1,
  "updatedAt": "2026-12-18T17:00:00.000Z",
  "games": [
    {
      "id": "a1b2c3d4e5f6",
      "name": "Nome do jogo",
      "rating": 4.5,
      "status": "completed",
      "year": 2026,
      "startDate": "2026-02-10",
      "endDate": null,
      "platforms": ["PC", "Mega Drive"],
      "genres": ["RPG", "Mundo aberto"],
      "comments": "Texto livre",
      "cover": "assets/covers/a1b2c3d4e5f6-mxt9krvp9acc.jpg",
      "screenshots": ["assets/screenshots/a1b2c3d4e5f6-mxtajta8e0f6.png"],
      "createdAt": "…",
      "updatedAt": "…"
    }
  ],
  "wishlist": [
    {
      "id": "f6e5d4c3b2a1",
      "name": "Outro jogo",
      "platforms": ["PlayStation 5"],
      "priority": "high",
      "started": false,
      "cover": "",
      "createdAt": "…",
      "updatedAt": "…"
    }
  ]
}
```

- `rating` vai de 0,5 a 5 em passos de 0,5. Quando não há nota, o valor é `null`; o sistema nunca grava zero.
- `status` aceita `playing` (Jogando), `completed` (Zerado), `not_completed` (Não zerado), `paused` (Em pausa) ou `abandoned` (Abandonado). Arquivos e backups antigos, com `completed: true/false`, são convertidos automaticamente na leitura.
- `priority` aceita `low`, `medium`, `high` ou `null`.
- Plataformas fora da lista padrão (o que você digita em "Outra") ficam gravadas com o nome que você escreveu.
- Os IDs são aleatórios e não dependem do nome do jogo.

O servidor valida tudo o que recebe e grava de forma atômica (escreve um arquivo temporário e depois o renomeia). Antes de cada gravação, a versão anterior fica guardada em `data/jogos.json.bak`. Se o JSON estiver corrompido, o servidor não grava nada por cima dele.

Capas e prints: quando você substitui uma capa, a antiga é apagada. Quando exclui um jogo, a capa e as imagens da galeria dele também saem, desde que nenhum outro registro as use.

## Backup

### Pelo site

Em **Configurações**:

- **Exportar backup** baixa um único `.json` com os jogos, a lista de desejos e todas as imagens embutidas (capas e galerias, em base64). Esse arquivo basta para restaurar tudo. Backups exportados pela versão anterior continuam aceitos.
- **Importar backup** confere o arquivo, mostra o resumo e pede confirmação antes de substituir os dados. Se o arquivo for inválido, nada muda. Antes de restaurar, o estado atual é salvo em `data/backups/auto-antes-da-restauracao-*.json` (as 5 cópias mais recentes ficam guardadas).

### Manual

Pare o servidor e copie a pasta `players-journal` inteira. O essencial é `data/jogos.json` junto com `assets/covers/` e `assets/screenshots/`. A pasta `node_modules` pode ficar de fora, porque `npm install` a recria.

## Visual e animações

- **Neon por capa:** `js/efeitos.js` reduz cada capa para 60×90 px num `<canvas>` e conta os pixels coloridos em 8 cores (vermelho, laranja, amarelo, verde, ciano, azul, roxo, magenta); cinza, preto e branco não contam. Entre as cores que ocupam pelo menos 1% da capa, o neon usa a **menos predominante** (o tom médio dela, saturado e clareado). Se a capa tiver uma cor só, usa a complementar; sem cor nenhuma, o coral padrão. A borda inteira do card acende nessa cor, no arquivo, na lista Quero jogar, na página do jogo e em cada imagem da galeria (cada print com a sua própria cor; também nas miniaturas do formulário). A cor fica guardada no `localStorage` e só é recalculada quando a capa muda.
- **Partículas de luz:** um único `<canvas>` fixo atrás do conteúdo, com 80 partículas (38 no celular) amarelas, corais e creme. Elas têm núcleo claro e aura difusa, em tamanhos pequenos, médios e grandes, e flutuam em todas as direções em curvas suaves. Algumas pulsam; outras apagam e renascem em outro lugar. A animação pausa quando a aba fica oculta.
- **Abrir um jogo:** o card acende, cresce um pouco e a página esmaece em cerca de 220 ms; depois o link abre normalmente. A página do jogo entra com fade.
- **Desligar:** em **Configurações → Aparência**. Com `prefers-reduced-motion` ativo no sistema, os efeitos de movimento ficam desligados. Ctrl+clique abre o jogo em nova aba sem animação.
- **Servidor desatualizado:** se o `npm start` em execução for de uma versão anterior do código, uma faixa coral avisa para reiniciar o servidor. Páginas, CSS e JS são servidos sem cache, então o navegador sempre usa os arquivos atuais.
- **Neon também** nos títulos das páginas, nos anos, nas estrelas das notas, nas barras das estatísticas e nas etiquetas de status. A busca, o seletor de ano e os botões de adicionar da home usam o neon branco. Cards que não dependem de capa (cards vazios "+", Estatísticas e Configurações) usam um neon só, branco (`--neon-white` em `css/style.css`). A lista Quero jogar e cada ano do arquivo sempre terminam com um card "+" para adicionar um jogo. Ao lado de "Meu arquivo" há um seletor para ver só os jogos de um ano. O botão "+ Adicionar jogo" fica no fim da linha do ano mais recente, como o "+ Adicionar à lista" em Quero jogar. O menu do cabeçalho e todos os botões têm neon: ação principal na cor de ação, secundários no neon branco e Excluir em coral tracejado.
- **Paleta de cores:** em Configurações → Paleta de cores dá para trocar as 6 cores do site (fundo, cards, destaque, ações, texto e neon dos cards sem capa) pelo seletor, digitando o hexadecimal ou editando tudo como JSON. Ex.: `{ "graphite": "#20252B", "slate": "#39434A", "yellow": "#E2B65B", "coral": "#D97856", "cream": "#E9E3D6", "neonWhite": "#F0ECE2" }`. A troca vale na hora para todas as páginas e fica salva no navegador (`localStorage`, chave `pj-palette`); "Restaurar paleta padrão" volta ao original. Um aviso mostra quando o contraste dos textos fica abaixo de 4,5:1. O neon dos cards com capa não muda: vem só da imagem. Por dentro: `js/tema.js` (carregado no `<head>`, para não piscar) aplica as cores como variáveis CSS `--*-rgb`; os demais tons derivam delas com `color-mix()` em `css/style.css`.
- **Acessibilidade:** textos com contraste mínimo de 4,5:1 (WCAG AA), verificados com axe-core em todas as páginas (computador e celular). Campos com erro são marcados com `aria-invalid`, o menu do celular fecha com Esc, e a rolagem suave e as animações respeitam o "movimento reduzido" do sistema e a opção nas Configurações.
- **Cabeçalho:** é o mesmo em todas as páginas, gerado por `renderHeader()` em `js/utilitarios.js`.

## Estatísticas

`computeStats()` em `js/jogos.js` já calcula o total, a contagem por status, a média das notas, a contagem por ano e por plataforma e as melhores avaliações. A página Estatísticas mostra esses números. `filterGames()` já aceita ano, plataforma, nota mínima, status e ordenação (por nome ou por nota), prontos para virar filtros na homepage.

## Dono e visitantes (senha)

- **Visitante** (ex.: recrutador): vê o site completo — arquivo, lista Quero jogar, páginas dos jogos, galeria e estatísticas —, sem nenhum botão de edição.
- **Dono**: clica em **Entrar** (cadeado no menu), digita a senha e passa a cadastrar, editar, excluir e fazer backup. **Sair** volta ao modo visitante. A sessão dura 7 dias.

Para definir (ou trocar) a senha:

```
npm run senha
```

O comando pede a senha duas vezes (mínimo 10 caracteres, sem aparecer na tela) e grava em `.env` só o **hash** dela (`OWNER_PASSWORD_HASH`) e um segredo de sessão (`SESSION_SECRET`). Depois, reinicie o `npm start`. O `.env` está no `.gitignore`: **nunca o envie para o GitHub**.

Sem senha configurada, o comportamento é o de antes: só o próprio computador (localhost) edita; qualquer outro endereço vê o site em modo leitura.

Proteções: senha guardada com scrypt; cookie de sessão assinado, `HttpOnly` e `SameSite=Strict` (e `Secure` em HTTPS); bloqueio de 15 minutos depois de 5 senhas erradas; gravações recusadas quando vêm de outro site; cabeçalhos de segurança (CSP, `X-Frame-Options`, `nosniff`).

## Usar no celular (de graça, o PC é o servidor)

1. Defina a senha: `npm run senha` (quem estiver na mesma rede só consegue editar com ela).
2. Abra o arquivo `.env` e acrescente a linha `HOST=0.0.0.0`.
3. Rode `npm start`. O terminal mostra o endereço para o celular, por exemplo `http://192.168.0.15:3000`. Na primeira vez, o Windows pergunta sobre o firewall: permita só em **redes privadas**.
4. No celular, na mesma rede Wi-Fi, abra esse endereço, toque em **Entrar** e digite a senha (vale por 7 dias).

Fora de casa: instale o **Tailscale** (rede privada entre os seus aparelhos) no PC e no celular, com a mesma conta. O terminal passa a mostrar também um endereço `http://100.x.x.x:3000`, que funciona de qualquer lugar, sem expor o site na internet. O PC precisa estar ligado com o `npm start` rodando.

Os dados continuam no PC (`data/` e `assets/`), dentro do OneDrive.

## Hospedagem (site no ar com Node)

O site precisa do `npm start` rodando e de um **disco persistente** (os jogos e as imagens são arquivos). Qualquer serviço que rode Node e ofereça volume serve (ex.: Railway, Render com disco, Fly.io, um VPS).

Variáveis de ambiente na hospedagem:

| Variável | Valor |
|---|---|
| `HOST` | `0.0.0.0` (aceita conexões de fora) |
| `PORT` | normalmente definida pela própria hospedagem |
| `DATA_DIR` | pasta do volume persistente (ex.: `/data`); jogos, capas, prints e backups ficam nela |
| `OWNER_PASSWORD_HASH` | o valor mostrado por `npm run senha` |
| `SESSION_SECRET` | o valor mostrado por `npm run senha` |
| `TRUST_PROXY` | `1` quando a hospedagem fica atrás de um proxy HTTPS (o caso comum) |

Sem `OWNER_PASSWORD_HASH`, o site hospedado fica só leitura para todos. Sem `DATA_DIR`, os dados ficam dentro da pasta do projeto, que em muitas hospedagens é apagada a cada deploy.

Para levar seus jogos ao site hospedado: aqui, em **Configurações → Exportar backup**; lá, **Entrar** e **Configurações → Importar backup** (o backup inclui capas e prints).

## GitHub Pages: editar pelo celular e pelo PC (grátis)

O site fica no GitHub Pages e o próprio navegador grava no repositório, pela API do GitHub. Não precisa de servidor nem de PC ligado.

**Uma vez só (você mesmo, na sua conta):**

1. Crie um repositório **público** (ex.: `diario`) e envie esta pasta inteira, incluindo `data/jogos.json`, `assets/covers/` e `assets/screenshots/`. O `.gitignore` já deixa de fora `node_modules/`, `.env` e os backups locais.
2. No repositório: **Settings → Pages → Build and deployment → Deploy from a branch**, branch `main`, pasta `/ (root)`. O site fica em `https://SEU-USUARIO.github.io/diario/`.
3. Crie a chave de acesso: **Settings (do seu perfil) → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**:
   - *Repository access*: **Only select repositories** → só o repositório do diário;
   - *Permissions → Repository permissions → Contents*: **Read and write** (o resto fica como está);
   - *Expiration*: o prazo que preferir. Quando vencer, gere outra e entre de novo.
4. Abra o site, toque em **Entrar**, confira o repositório e cole a chave. Faça isso uma vez em cada aparelho (celular e PC).

**No dia a dia:**

- Cadastrar, editar, excluir, galeria e lista de desejos funcionam como no modo local. Cada salvamento vira um commit no repositório (o histórico é o seu backup).
- Para você, as alterações aparecem na hora. O endereço público leva cerca de 1 minuto para atualizar (é o tempo do Pages).
- Salvar no celular e no PC ao mesmo tempo não sobrescreve nada: cada gravação é aplicada sobre a versão mais recente.
- **Sair** apaga a chave daquele navegador.

**Limitações:**

- No plano grátis, o repositório precisa ser público: qualquer pessoa pode ver o diário e o histórico (inclusive o que foi excluído).
- A chave fica salva no navegador do aparelho: quem usar o aparelho desbloqueado consegue editar. Se perder o aparelho, apague a chave em *Fine-grained tokens*.
- O GitHub recomenda até cerca de 1 GB por repositório; com a compressão das imagens, cabem milhares.
- Backup e restauração pela página Configurações não são usados nesse modo (o repositório já é o backup; para baixar tudo: **Code → Download ZIP**).

O modo local (`npm start`) continua funcionando. Se usar os dois, rode `git pull` antes de editar localmente, para trazer o que foi salvo pelo site.

## Imagens

Toda imagem escolhida (capa, capa da lista, print) é comprimida no navegador antes de enviar: **WebP de alta qualidade, na mesma resolução** (no Safari, que não gera WebP, sai JPEG de alta qualidade). Só fotos acima de 4096 px no lado maior são reduzidas para 4096 px, porque celulares não conseguem processá-las. Se a versão comprimida ficar maior que o original, o original é mantido. Arquivos de até 40 MB são aceitos; depois de comprimidos, precisam ficar abaixo de 10 MB. Imagens já cadastradas não são alteradas.

## Testes

```bash
npm test
```

Os testes da API rodam em pastas temporárias e não mexem nos seus dados.

## Limitações conhecidas

- Há um único dono (uma senha). Visitantes só leem.
- A paleta de cores e a preferência de animações ficam no navegador de quem escolheu: o visitante vê a paleta padrão.
- O backup embute as imagens em base64. Com muitas capas grandes, o arquivo fica pesado: o limite de importação é de cerca de 120 MB.
- As capas e os prints não são recortados nem comprimidos. O site exibe cada uma na proporção 2:3 com `object-fit: cover`.
- No GitHub Pages, o diário é público (repositório público) e o histórico guarda até o que foi excluído.
- A pasta está dentro do OneDrive. Se a sincronização travar um arquivo durante uma gravação, o servidor tenta de novo algumas vezes. Se ainda falhar, ele mostra o erro e não perde dados.

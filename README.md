# Panels HQ — Leitor de Quadrinhos (PWA)

Painel e leitor pessoal de quadrinhos inspirado no **Panels (iOS)**, feito como **PWA instalável** (funciona como aplicativo nativo em tela cheia no iPhone, iPad, Android, Windows e Mac — inclusive offline).

## Funcionalidades

- **Importação Local (Offline-First via IndexedDB)**: arraste arquivos `.CBZ`, `.ZIP`, `.PDF`, imagens soltas ou importe uma pasta inteira de páginas. Sem limite de espaço na nuvem.
- **Ordem Cronológica Automática**: lê `ComicInfo.xml` e analisa nomes de arquivo automaticamente para ordenar por `Ano → Mês → Dia → Série → Volume → Edição #`, com linha do tempo dedicada e atalho para a próxima edição na cronologia.
- **Aba "Editoras & Edições"**: separa e identifica automaticamente a editora (DC Comics, Marvel Comics, Image Comics, Dark Horse, Vertigo, Panini / MSP, Shueisha / Mangá, IDW, Boom! Studios ou personalizada), selo editorial, volume e edição.
- **Tempo de Leitura em Tempo Real**: cronômetro integrado ao leitor (com pausa automática ao trocar de aba ou inatividade), meta diária ajustável, gráfico dos últimos 7 dias, tempo por editora e histórico por edição.
- **Leitor estilo Panels**: página única, página dupla, rolagem vertical, modo mangá (D → E), zoom, temas de fundo, gestos de deslizar (touch swipe) e atalhos de teclado.
- **Instalar como App (PWA)**:
  - **iPhone/iPad**: abra no Safari → *Compartilhar* → *Adicionar à Tela de Início*.
  - **Android / PC / Mac**: clique em **Instalar como App** dentro do painel ou no ícone de instalação da barra de endereço.

## Rodando localmente

```bash
npm install
npm run dev
```

## Build de produção

```bash
npm run build
```

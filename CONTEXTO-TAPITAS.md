# Tapitas League: contexto do projeto (para o Claude)

Leia isto antes de qualquer resposta. É o resumo do sistema que já existe. **Não reinvente nada**: quando precisar mexer em código, peça o arquivo atual inteiro antes de propor a mudança.

## Quem sou e como trabalhar comigo
- Sou o comissário da Tapitas League, liga de fantasy football entre amigos brasileiros desde 2014. Fale comigo em português.
- O projeto já está pronto e agora está em **sustentação**: ajustes pequenos, correções e dúvidas.
- Ao alterar código, devolva o **arquivo inteiro** já alterado (ou trechos com instruções exatas de onde colar) e explique em poucas linhas o que mudou.
- Não invente nomes de funções, colunas, abas ou imports. Se não tiver o arquivo, peça.
- Seja criterioso com dados: placar, recorde e estatística só se vierem da planilha ou do site. Nunca chute.

## Regras que não podem ser quebradas
1. **Chaves e tokens nunca no código nem no chat.** No Apps Script ficam em *Propriedades do script*; no site, em *Environment Variables* da Vercel.
2. **A LORE é privada.** Fica numa planilha separada (`LORE_SHEET_ID`), só o Apps Script lê. O site nunca expõe a LORE.
3. **Não mexer em `rotina-semanal-2026.gs`** (a automação semanal que importa os jogos) sem eu pedir explicitamente.
4. Não fazer nada que aumente muito o consumo da Vercel (ver "Limites" abaixo).

## Arquitetura (visão geral)
```
Sleeper (API da liga) ──┐
ESPN / RSS (notícias) ──┼──> Site Next.js na Vercel <── Planilha Google (dados históricos)
Planilha Google ────────┘            ▲                       ▲
                                     │ dossiê (/api/recap/context)
                         Apps Script (Gemini, Cloudflare) ───┘ escreve recaps, matérias, memes, fotos
```

### Site
- **Next.js 16 (App Router), React 19, Tailwind 4**, hospedado na **Vercel (plano Hobby)**.
- Repositório: `kevimiochims/tapitas-league` (branch `main`). Cada push no `main` gera um deploy. Se o build falhar, a Vercel mantém a versão anterior no ar.
- Atenção: o Next.js 16 tem mudanças em relação às versões antigas. Não assuma APIs do Next 13/14 sem conferir.
- Páginas (`app/`): Home, Draft, History, Matchups, News, Players, Power Rankings, Records, Rivalries, Stats, Teams, Trades, Transactions.
- Componentes principais: `app/components/ui.js` (peças visuais reutilizadas), `PlayerProfileModal.js` (perfil do jogador), `app/components/nfl/*` (placar, notícias, trending, lesões), `DesktopScroll.js` (setas e arraste em listas horizontais no desktop).
- Bibliotecas (`app/lib/`):
  - `sheets.js`: lê a planilha (aba liberada só se estiver em `SHEET_TABS`; cache de 900s).
  - `sleeper.js`, `leagueSchedule.js`, `leagueRosters.js`, `liveStats.js`: dados do Sleeper. `consolation.js`: regra da consolação de 3 semanas e nomes dos jogos de playoff (placar ao vivo das semanas 15–17, inclusive na página Matchups). A liga da temporada atual é achada sozinha a partir da de 2026 (`getSleeperLeagueId`).
  - `nflCalendar.js`: calendário da semana NFL (a semana vira na quarta, 09:00 UTC; uma semana é considerada final 6 dias depois do início, menos 3h).
  - `recapContext.js`: monta o **dossiê** que a IA usa (histórico, recordes, sequências, campanhas, ganchos).
  - `seasonPhase.js`: o **momento da temporada** no dossiê (recaps, Power Ranking, matéria e meme): semana X de 14, formato dos playoffs e da consolação, seeds se a temporada acabasse hoje (da 5ª semana em diante), vagas garantidas e eliminações certas, o fechamento da temporada regular (seeds finais e jogos da semana 15) e, no mata-mata, o que já foi decidido e os jogos da semana seguinte.
  - `economy.js`: **modo economia** até 05/11/2026 (ver abaixo).
- Rotas de API (`app/api/`): `sheet/[tab]`, `league/*` (week, transactions, projections, pr-photos, sleeper-rows), `nfl/*` (scoreboard, league, player-news, league-news, trending, espn-ids, news-sources), `news` e `news/refresh`, `recap/context` (dossiê, protegido por `RECAP_TOKEN`), `pr-photo/[id]`.
- Variáveis de ambiente na Vercel: `GOOGLE_SHEETS_API_KEY`, `RECAP_TOKEN`.
- **Cache da base de jogadores:** uma GitHub Action (`.github/workflows/players-cache.yml`, diária às 09:17 UTC) roda `scripts/players-cache.mjs` e grava um `players.json` enxuto no branch `data`. O site lê esse arquivo em vez de baixar os 15MB do Sleeper; se ele estiver velho (mais de 3 dias) ou falhar, cai no Sleeper direto. O branch `data` não gera deploy (`vercel.json`).

### Planilha principal (Google Sheets)
Abas usadas pelo site: `CALENDAR`, `DRAFT_BOARD`, `DRAFT_NOTES`, `GAME_FACTS_ALL` (todos os jogadores escalados em todos os jogos desde 2014), `HEAD_TO_HEAD_SORTED`, `MATERIAS_TESTE`, `PR_FOTOS`, `TEAM_ALL_TIME`, `TEAM_HISTORY_RAW`, `TEAM_HISTORY_SORTED`, `_PLAYER_CACHE`. Notícias da Tapitas News ficam na aba `MEMES`.

### Apps Script (pasta `apps-script/` do repositório; eu colo manualmente no editor)
| Arquivo | O que faz |
|---|---|
| `rotina-semanal-2026.gs` | Importa a semana do Sleeper para a planilha (`executaRotinaSemanal`). Só grava com o placar final: quando o Sleeper fecha a semana (`last_scored_leg`), quando todos os titulares jogaram, ou quando cada titular que não jogou está na aba **AUTOSUB** (Season, Week, Time, Sai, Entra; preenchida pelo comissário no app). Limite: quarta 9h. Fechamentos do Sleeper anotados na aba `_SLEEPER_LOG`. A **`_PLAYER_CACHE`** (player_id, full_name, position, name) se atualiza sozinha: toda semana (quarta a domingo) e na hora em que a importação da semana ou do draft acha um jogador dos elencos que não está nela. Entram todos os jogadores do Sleeper que faltam; quem já estava não muda. Na mão: `atualizaPlayerCache()`. **Tarefas da temporada** (`tarefasDaTemporada2026_`, chamada pela automação de IA às 9h e 15h): troca de liga quando o draft começa, importação do draft quando ele termina (com e-mail; com o draft marcado no Sleeper, um gatilho de uma vez só `acompanhaDraft` confere a cada 10 min e importa em até ~10 min), a cache semanal, a aba **CALENDAR** refeita pelo Sleeper a cada 12 h na temporada (`atualizaCalendario()`), a **classificação final** (coluna `Standing` da `TEAM_HISTORY_RAW`, pelos jogos decisivos, quando a final é importada; `preencheClassificacao(ano)`) e o **`Tag_Ok`** da `DRAFT_BOARD` quando a temporada acaba no Sleeper ("sim" = terminou no elenco de quem draftou; células preenchidas, como "tag", não mudam; `preencheTagOk(ano)`). No site, `Tag_Ok` = "tag" aparece em vermelho (tag vinda do ano anterior: não pode ser tag dois anos seguidos), "sim" em verde e "não" sem cor. Anos antigos: `preencheTagOkHistorico()` (2025+ pelo Sleeper; até 2024 pela última escalação na `GAME_FACTS_ALL`). CALENDAR e placar ao vivo só mostram as semanas 15–17 depois que o Sleeper fecha a semana anterior. **Calendário do ano seguinte**: quando a temporada regular fecha, a tabela da temporada seguinte é gerada na CALENDAR pela regra da liga (2 jogos contra cada rival da divisão NFC/AFC, 1 contra cada time da outra e uma rodada 1º x 1º, 2º x 2º... da divisão, em qualquer semana; evita repetir a semana dos últimos 3 anos; `geraCalendarioProximaTemporada()`); depois do draft, a CALENDAR mantém essa tabela e um e-mail lista as semanas em que o Sleeper está diferente (ajuste lá na mão). Divisões: Sleeper (NFC: OLD, PEQ, SET, PAT, PEY · AFC: HOW, MEG, O&R, HLE, MON). Draft page: Steal of the draft ignora as tags; Biggest bust só conta quem jogou pelo menos metade da temporada da NFL (`/api/league/games-played`). Nos playoffs, só os times com jogo gravado seguram a espera do AutoSub. **Consolação (desde 2026):** os jogos dos seeds 7–10 nas semanas 15–17: W15 7º x 8º (`7th Place`) e 9º x 10º (`Consolation Bracket`), pegos do Sleeper (o comissário ajusta no app; se o Sleeper ficar no padrão dele, 7x10 e 8x9, vale a campanha); W16 perdedor do 7x8 x vencedor do 9x10 (`8th Place`), pela regra (o outro jogo do Sleeper não entra); W17 perdedor do 9x10 x perdedor do jogo do 8º (`Unicórnio`), pela regra, com os pontos do Sleeper (não há jogo no app). Playoffs: confrontos e folgas pelo **chaveamento oficial do Sleeper** (`winners_bracket`), no site e no Apps Script, porque logo depois da semana 14 os `matchup_id` da semana 15 ficam provisórios por um ou dois dias. A **CALENDAR** tem as colunas `GameStage` (Reg Season, Playoffs, Consolation) e `GameType` (Reg Season, Wild Card, Conf Finals, 5th Place, 3rd Place, Tapitas Bowl, 7th Place, Consolation Bracket, 8th Place, Unicórnio), criadas sozinhas se faltarem. Enquanto o Sleeper não põe no chaveamento quem avançou (leva horas depois de fechar a semana), o vencedor sai dos pontos da semana anterior (`bracketRoundGames` no site, `jogosDoChaveamento2026_` no Apps Script). A CALENDAR é refeita logo depois de cada importação (`executaRotinaSemanal`) e quando o Sleeper fecha uma semana; uma semana já importada na planilha vale como fechada (a importação grava com o placar final, às vezes antes de o Sleeper fechar). O dossiê da IA faz o mesmo (`getSleeperWeek(n, { closedThrough })`). A aba **CONSOLACAO** (Season, Seed, Time; criada com `criaAbaConsolacao()` ou na primeira importação de playoff) fica vazia e, se preenchida, manda nos seeds. A mesma regra está no site em `app/lib/consolation.js`; teste com os dados de 2025: `node scripts/test-consolation.mjs`. **Não mexer sem pedido.** |
| `PowerRanking.gs` | `calculatePowerRankingsV2()` (rotina semanal): Wins, Losses, OVW, AVG_PF, Consistency, Power Ranking, PR Delta e Trend de todas as temporadas. Em semanas em que nem todo time joga (playoffs e consolação), o ranking tem **todos os times da temporada**: quem não jogou entra com os números acumulados (nada novo naquela semana) e vai para a aba **PR_SEM_JOGO** (Season, Week, Team, as mesmas colunas e Note), sem linha falsa na GAME_FACTS_ALL. A página de Power Rankings mostra esses times com o motivo (Bye, Finished 7th, Awaits Unicorn Bowl...; `app/lib/noGameStatus.js`), PPG e campanha do próximo adversário entre os 10 times. A IA escreve o verbete deles também (temporada atual, `verbetesSemJogo_` no recaps-ia.gs; dossiê `mode=pr` sem jogo → `renderNoGameContext`, proibido inventar jogo da semana). |
| `recaps-ia.gs` | Recaps de cada confronto (prompt DB2) e notas do Power Ranking (prompt DM2) com Gemini + dossiê + LORE + PAUTA. Tem também a **automação completa da semana** (`automacaoIADaSemana`, instalada com `instalaAutomacaoIA()`): recaps → notas → matéria → meme, em cadeia. Ela espera a rotina semanal importar a semana, tenta de novo sozinha (1 min se acabou o tempo, 16 min se o Gemini está lotado, depois da renovação se acabou a cota) e manda email só se der problema. Para refazer os textos de uma rodada com o dossiê atual: `refazTextosDaSemana('2026', '14')` (notas do PR, matéria e meme; `true` no 3º argumento refaz também os recaps). Pelo botão Executar, sem argumentos: `refazTextosDaUltimaRodada()` ou `refazTextosDaUltimaRodadaComRecaps()`. Gatilhos: terça 4h + todo dia 9h e 15h (rede de segurança e conferência do placar). O Gemini só é chamado se ainda der tempo de a resposta chegar antes do corte de 6 min (texto longo pede 150 s); se uma execução morre esperando um modelo, esse modelo fica fora por 2 h. |
| `materia-semanal.gs` | Matéria longa da rodada na Tapitas News, com fotos (rodada pela automação completa). |
| `meme-semanal.gs` | Post de meme com charge desenhada pela Cloudflare (Flux); fica como prévia para aprovação (rodado pela automação completa). |
| `fotos-power-rankings.gs` | Fotos dos cards do Power Ranking (formulário e fotos automáticas da semana, pasta "Tapitas League - Fotos PR" no Drive, aba `PR_FOTOS`). |
| `noticias-site.gs` | Avisa o site (`/api/news/refresh`) quando sai notícia nova. |
| `lore-whatsapp.gs` | Sugere itens de LORE a partir da conversa exportada do grupo (com filtros de privacidade). |
| `placar-sleeper.gs` | Rede de segurança: depois que o Sleeper fecha a semana, confere o placar da planilha com ele (correção de pontos, AutoSub anotado errado) e reimporta se mudou (cópia na aba `_BACKUP_PLACAR`), mantendo os textos onde nada mudou. Ferramentas: `auditaPlacaresSleeper()` (confere as semanas de 2025 e 2026, as temporadas jogadas no Sleeper; 2024 e antes foram no NFL.com/ESPN; resultado na aba `_AUDITORIA_PLACAR`), `corrigeSemanaAntiga(ano, semana)`, `corrigePlacarDaSemana()`, `diagnosticoAutoSub()`. |
| `PowerRanking.gs` | `calculatePowerRankingsV2()`: Wins, Losses, OVW, AVG_PF, Consistency, Power Ranking, PR Delta e Trend de todas as temporadas na `GAME_FACTS_ALL` (chamado pela rotina semanal). |
| `updateHeadToHeadStats.gs` | Recalcula as colunas de sequência e maior vitória da aba `HEAD_TO_HEAD` (chamado pela rotina semanal). |
| `DraftImport.gs` | Fotos do Draft Day: pasta do Drive "Tapitas League - Fotos do Draft/<ano>" (`criaPastaFotosDoDraft()`), sincronizada sozinha com a aba `DRAFT_FOTOS` (Legenda, Ordem, Mostrar); temporadas sem fotos na aba usam as do repositório (`app/config/draftPhotos.js`). Importa o draft para a aba `DRAFT_BOARD`: sozinho quando o draft termina no Sleeper, ou na mão com `importDraftBoard()` (refazer: `clearDraftYear()` e de novo). Ano e liga automáticos. Anos do NFL.com (até 2024): pôr o ano em `YEAR_TO_RUN` e o cookie na propriedade `NFL_COOKIE`. |
| `recap-temporada.gs` | **Season Recap** (página History; coluna `Season_Recap` da `GAME_FACTS_ALL`, na final do campeão) e **Draft Recap** (aba `DRAFT_NOTES`), com o Gemini e os dossiês `/api/recap/context?mode=season` e `mode=draft`. Saem sozinhos (final importada / draft importado) pelas tarefas da temporada; na mão `geraSeasonRecap()` e `geraDraftRecap()` (ano antigo: `RECAP_ANO_MANUAL`). PAUTA: Produto = Temporada ou Draft. Nunca sobrescreve: para refazer, apague a célula. |
| `posts-sob-demanda.gs` | Menu **Tapitas** na planilha: "Gerar meme agora…" e "Gerar notícia agora…" (assunto escrito por você; imagem: link de foto sua ou charge desenhada pela IA — no meme a charge é o padrão, na notícia escreva CHARGE na pergunta da capa) viram prévia na `MATERIAS_TESTE` (o menu só anota o pedido; a geração roda logo depois por gatilho de 1 vez e o link chega por e-mail); "Publicar prévias" publica na Tapitas News (categoria Meme ou Notícia). Também é o **App da Web** (`doPost`) do gerador do site **/news/publicar** (botão Publicar da News, no lugar do antigo Google Form): quem sabe a senha da liga pede meme ou notícia à IA (ou escolhe "Eu escrevo" para publicar o próprio texto, sem IA), escolhe foto/link/charge, vê a prévia, escolhe o tamanho do texto (curto 80–150, médio 200–350, longo 450–700 palavras; o menu da planilha usa o de sempre), vê a prévia inteira na própria página, edita título, linha fina e texto (editor com barra de formatação e fotos no meio do texto, também no "Eu escrevo"), troca a capa por foto própria, fica sem capa ou pede outra charge (descrição opcional, também na hora de gerar) e publica ou descarta. Variáveis na Vercel: `POSTS_SCRIPT_URL`, `POSTS_TOKEN` (gerado por `criaTokenDoSite()`, guardado na Propriedade `POSTS_TOKEN`) e `POSTS_SENHA`. Rota do site: `app/api/news/publicar/route.js`. Ao mudar o arquivo: Implantar → Gerenciar implantações → Nova versão. |
| `nomes-completos.gs`, `charge-teste.gs` | Utilitários de uso único ou testes. |

Propriedades do script usadas: `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_MODELOS`, `GEMINI_MODEL_RESERVA`, `CF_ACCOUNT_ID`, `CF_API_TOKEN`, `LORE_SHEET_ID`, `PR_FOTOS_SHEET_ID`, `RECAP_TOKEN`, `SITE_URL`, `NFL_COOKIE` (só para importar draft antigo do NFL.com), `SLEEPER_LIGA_ATUAL` (gravada sozinha: liga atual do Sleeper) e, se quiser forçar uma liga, `SLEEPER_LEAGUE_ID_FIXO` (mais alguns contadores internos de controle).

**PAUTA:** aba na planilha privada da LORE onde eu escrevo pedidos para a IA da semana (por produto: recap, nota do PR, matéria, meme). Aceita links de imagem.

**Vídeos e GIFs nas notícias:** a capa (`imageUrl`) e as mídias dentro do texto (`![legenda](link)`) aceitam foto, GIF ou vídeo. Quem decide como exibir é `app/lib/media.js` + `app/components/NewsMedia.js`:
- YouTube toca no player do YouTube.
- Arquivo `.mp4` toca no player do navegador.
- GIF do Giphy/Tenor é mostrado direto da origem.
- Link do Drive passa pelo `imagemParaSite_` (recaps-ia.gs), que devolve:
  - foto: `/api/pr-photo/ID`;
  - GIF de até 4 MB: `/api/pr-photo/ID?gif=1`, o site repassa o arquivo original com cache;
  - vídeo ou GIF grande: `/api/pr-photo/ID?video=1`, que toca no player do Drive.

Vídeo nunca passa pelo servidor do site. Na PAUTA, a 1ª mídia da matéria vira capa e as outras entram no texto (`[[MIDIA: n]]`); no meme, a mídia substitui a charge. Links do Drive ou do Giphy colados na aba MEMES são convertidos sozinhos pelo gatilho de edição (`noticias-site.gs`).

**Prompts:** `apps-script/prompts/DB2-recap-da-partida.md` e `DM2-power-ranking.md` (o texto vai nas células DB2/DM2 da planilha). O DM2 imita os Power Rankings antigos feitos à mão: falas de paródia de GM e torcida, um número certeiro, 40 a 70 palavras, siglas dos times.

## Virada de temporada (todo ano)
Temporada e liga do Sleeper são **automáticas** no Apps Script (`ligaAtualSleeper2026_`, no `rotina-semanal-2026.gs`) e no site (`getSleeperLeagueId`, em `app/lib/leagueRosters.js`): depois que você renova a liga no Sleeper, a liga nova é achada sozinha e passa a valer quando o draft começa (você recebe um e-mail). Nada de id ou ano para editar.
1. Renovar a liga no Sleeper e fazer o draft.
2. Nada: o draft entra sozinho na `DRAFT_BOARD` quando termina (e-mail avisando); `importDraftBoard()` só se quiser na hora.
3. Só se algum time mudar de dono/número no Sleeper: ajustar `SLEEPER_TEAM_MAP_2026` (rotina) e as siglas/nomes do site.
4. Opcional: rodar `mostraLigaAtual()` para ver no log qual temporada/liga está valendo. Para forçar uma liga, criar a propriedade do script `SLEEPER_LEAGUE_ID_FIXO`.
Gatilhos não precisam ser reinstalados. Os nomes com "2026" (arquivo, funções, `CONFIG_2026`) ficaram só por compatibilidade.

## Times (siglas usadas no site)
MON, PEY, HOW, PAT, PEQ, MEG, O&R, OLD, SET, HLE. Nunca usar artigo antes do nome da franquia ("Peytao venceu", não "O Peytao venceu").

## Padrão de recordes (vale para todas as páginas e para a IA)
- Recordes de **time**: o dono precisa ser uma franquia atual.
- Recordes de **confronto** (maior vitória, sequência no H2H): vale se pelo menos um dos dois times for atual.
- Recordes de **jogador na liga** e "Most Points in a Game": contam todos os times, inclusive extintos.
- Recordes de jogador "por uma franquia" (One franchise): só franquias atuais.
- Identidade do jogador = nome exato como está na `GAME_FACTS_ALL`.
- Médias de pontos de time **ignoram semanas duplas**.
- Ao citar recorde, dizer sempre se é da **história da liga** ou da **história da própria franquia**.
- Defesas (DEF) ficam fora de rankings de jogador como "Most added".

## Limites e custos (importante)
- Vercel Hobby: **4h de Active CPU por mês**. Em outubro chegou perto do limite (3h34m). O que mais pesa: atualização automática de placar, notícias ao vivo e instâncias frias reprocessando dados grandes.
- **Modo economia até 05/11/2026** (`app/lib/economy.js`): sem auto-refresh de placar (há botão "↻ Atualizar"), e Trending, Relatório de lesões, avisos da NFL e todas as notícias (cards e abas News) simplesmente não aparecem, sem aviso. Depois de 05/11 tudo volta sozinho. Para estender, basta mudar a data `ECONOMY_UNTIL`.
- Fotos do Power Ranking de semanas antigas vêm só do Drive/planilha (ou do perfil do Sleeper). Não há busca ao vivo de fotos externas.
- Cache das rotas: semana final 1h, semana atual 10 min, ao vivo 30s, notícias 30 min, trending 1h.
- Gemini e Cloudflare são cotas gratuitas: erros 429 ou "sem cota" são normais. A automação completa (`automacaoIADaSemana`) já trata isso sozinha.

## Pendências conhecidas
- Dados das temporadas 2015 e 2016 (liga era no NFL.com): pedido enviado ao suporte, sem resposta até agora.

## Como pedir uma mudança (modelo)
> "No site, na página X, quero Y. Segue o arquivo atual `app/.../arquivo.js`: (colar). Me devolva o arquivo inteiro alterado."

Depois eu colo no GitHub (ou no editor do Apps Script) e confiro o deploy na Vercel.

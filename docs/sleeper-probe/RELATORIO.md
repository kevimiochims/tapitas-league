# Investigação: AutoSub do Sleeper na API pública

- Liga: `1361545167261138944` (temporada 2026)
- Coleta: **01/12/2026, ~22:17 UTC** (terça à noite; semana 12 já com a troca aplicada, semana 13 ainda não começou)
- `/state/nfl`: `week: 13`, `display_week: 12`, `leg: 13`
- Arquivos salvos aqui: `league.json`, `rosters.json`, `users.json`, `matchups_12.json`, `matchups_13.json`, `state_nfl.json`, `transactions_12.json`

IDs usados: **Tee Higgins = `6801`** (WR CIN, `injury_status: "Out"` hoje), **Tank Dell = `9502`** (WR HOU).

---

## 1. Conclusão

**Não.** A API pública `https://api.sleeper.app/v1` **não expõe a designação do AutoSub** (qual reserva cobre qual titular) em nenhum endpoint que encontrei, nem antes nem depois da troca.

- Nenhum campo de `league`, `rosters`, `users`, `matchups` ou `transactions` contém a escolha do reserva. A busca por `sub`, `auto`, `swap`, `replace`, `bench`, `reserve`, `cover`, `lock` em todos os níveis (inclusive `metadata`) só achou **configurações da liga** e o array `reserve` (que é o IR, não o AutoSub).
- O que existe sobre o recurso são só as **regras** em `league.settings`:

  ```json
  "max_subs": 2,
  "sub_start_time_eligibility": 0,
  "sub_lock_if_starter_active": 0
  ```

  Ou seja: cada time pode ter até 2 AutoSubs por semana; os outros dois flags estão desligados.
- `roster.metadata` só tem `p_nick_<player_id>` (apelidos), `record` e `streak`. `roster.player_map`, `taxi` e `keepers` estão `null`.
- As entradas de matchup só têm `custom_points`, `matchup_id`, `players`, `players_points`, `points`, `roster_id`, `starters`, `starters_points`. Não há `metadata` nem campo de sub.
- **Semana 13:** o MON tem de novo Tee Higgins (`6801`) como titular no slot 4 (WR), e ele está `Out`. Se o GM já marcou o AutoSub, isso **não aparece** em `matchups/13` nem em `rosters`. Nenhum dos 10 times tem campo extra que indique AutoSub marcado. Não dá para provar se algum GM já marcou; mas, se marcou, a API pública não mostra.

> Ressalva: a designação provavelmente fica só na API privada/autenticada do app (GraphQL do sleeper.com), que fica fora do escopo (precisa de login/token) e não foi testada.

## 2. Como a troca aparece depois de aplicada

Semana 12, MON (roster_id 10), agora (troca já aplicada):

```json
"roster_id": 10,
"points": 114.66,
"starters":        ["11565","11557","12481","5967","9502","2216","8131","1466","5022","9753","6650","NYG"],
"starters_points": [14.62, 36.74, 6.8, 11.7, 8.4, 4.9, 3.5, 9.1, 1.4, 8.5, 2.0, 7.0],
"custom_points": null
```

`players_points`: `"6801": 0.0`, `"9502": 8.4`

- **`starters` é reescrito.** Tank Dell (`9502`) entra **no mesmo índice** (slot 4, o 1º `WR` em `roster_positions`) em que estava Tee Higgins. Tee Higgins **some** de `starters`.
- **`starters_points` e `points` são recalculados.** `points` passou de 106.26 (o que vocês importaram de madrugada) para **114.66**: 106.26 + 8.4 = 114.66. A soma de `starters_points` dá exatamente 114.66.
- **Não há marcação nenhuma** da troca: nenhum flag, nenhum campo "subbed", `custom_points` continua `null`, e **não existe transação** (`/transactions/12` só tem 9 movimentos `free_agent` de outros times, nada do MON nem de AutoSub).
- Tee Higgins **continua** em `players` (elenco), com `players_points["6801"] = 0.0`. Ou seja: depois da troca, ele vira só um reserva com 0 ponto e não sobra nenhuma pista de que foi titular.
- Em `rosters` (endpoint do elenco atual), `starters` já voltou para a escalação da semana 13 (com `6801` de titular). Ali também não há registro da troca da semana 12.
- Conferi também o PEY (roster_id 1) na semana 12: `points` 122.84 = soma de `starters_points`, sem nada anormal. Os dois titulares da semana 12 com 0 ponto em toda a liga (Ryan Flournoy, rid 3; TB DEF, rid 4) **jogaram** (`gp: 1` em `/stats`), então não são casos de AutoSub.

## 3. Outros endpoints testados (só GET, sem login)

| Endpoint | Resultado |
|---|---|
| `/league/{id}/matchups/12?include_subs=true`, `?autosub=1`, `?metadata=1`, `?roster_id=10`, `?verbose=true` | 200, **JSON idêntico** ao `/matchups/12` (os parâmetros são ignorados) |
| `/league/{id}/rosters?include_metadata=true` | 200, idêntico ao `/rosters` |
| `/league/{id}/matchups/12/10`, `/matchup/12`, `/rosters/10`, `/roster/10`, `/subs/13`, `/auto_subs/13`, `/lineups/13` | 404 (redireciona para sleeper.com/404) |
| `/league/{id}/transactions/12` | 200, só `free_agent` (salvo em `transactions_12.json`) |
| `/league/{id}/transactions/13` | 200, `[]` |
| `/league/{id}/traded_picks` | 200, `[]` |
| `/league/{id}/winners_bracket` | 200, chave dos playoffs |
| `/stats/nfl/regular/2026/12` | **200** (~585 KB). `9502` tem `gp: 1`, `pts_half_ppr: 8.4`. **`6801` não aparece** (não jogou). |
| `/projections/nfl/regular/2026/13` | 200 (~577 KB) |
| `api.sleeper.app/stats/nfl/2026/12?season_type=regular` (sem `/v1`) | 200, formato em lista com `date`, `stats` e `player_id` |
| `api.sleeper.com/...` (stats por jogador, schedule, projections) | **Bloqueado pelo proxy desta sessão** (CONNECT 403); não foi possível testar daqui |
| `/players/nfl/trending/add` | 200 |

`/stats/nfl/regular/<ano>/<semana>` é o mais útil: ele diz **quem jogou** (`gp`/`gms_active`) e os pontos de cada jogador. O `pts_half_ppr` do Tank Dell (8.4) bate com o `players_points` da liga. Mas a liga tem pontuação própria, então o certo é usar o `players_points` do matchup, não o `pts_*` do stats.

## 4. Recomendação para a importação de terça

Como a API não diz qual reserva cobre qual titular, **não dá para calcular o placar final com certeza enquanto a troca não for aplicada**. O que dá para fazer:

1. **Detectar o placar "pendente".** Para cada time, depois que todos os jogos da semana acabaram, procure titulares (`starters[i]`, exceto slots vazios `"0"`) que **não jogaram**, ou seja, que não aparecem em `/stats/nfl/regular/2026/<semana>` ou aparecem com `gp` igual a 0 ou ausente. Se o time tem um titular assim e a liga tem `max_subs > 0`, o placar pode mudar: marque o confronto como **provisório**.
   - Não use "0 ponto" sozinho como critério. Na semana 12, dois titulares que jogaram fizeram 0 (Flournoy, TB DEF).
2. **Reimportar até estabilizar.** Rode a importação de novo mais tarde na terça (o app já mostrava 114.66 horas depois da importação da madrugada) e só marque como final quando:
   - nenhum titular do time aparece como "não jogou"; **ou**
   - `starters`/`points` daquele time pararam de mudar entre duas leituras seguidas (ex.: de hora em hora) e já passou um horário-limite (ex.: terça 14h de Brasília).
   Sinal concreto de que a troca foi aplicada: o titular que não jogou **sai** de `starters` e entra no mesmo índice um jogador que estava no banco; `points` sobe exatamente o `players_points` desse reserva.
3. **(Opcional) Mostrar um intervalo.** Enquanto estiver pendente, dá para exibir "106.26 (até X com AutoSub)", onde X = `points` + maior `players_points` entre os reservas do banco que podem jogar naquele slot (pela posição em `roster_positions`) e que jogaram. Isso é só um **limite superior**: o reserva real é escolha do GM e pode não ser o melhor. Não use esse número como placar final.
4. Sempre use `starters_points`/`points` do matchup (pontuação da liga), não os `pts_*` do `/stats`.

## 5. Evidências

`league.settings` (trecho):

```json
"max_subs": 2,
"sub_lock_if_starter_active": 0,
"sub_start_time_eligibility": 0,
"reserve_slots": 2,
"last_scored_leg": 12
```

`roster` do MON hoje (`rosters.json`):

```json
"metadata": {"p_nick_11624": "Valioso", "p_nick_4892": "Marquespan", "record": "LWLWLLWLLLLL", "streak": "5L"},
"starters": ["11565","11557","12481","5967","6801","2216","8131","1466","5022","9753","6650","NYG"],
"reserve": ["13287","4881"], "taxi": null, "player_map": null
```

`matchups_13.json`, MON (semana 13, antes de começar):

```json
{"roster_id": 10, "matchup_id": 3, "points": 0.0, "custom_points": null,
 "starters": ["11565","11557","12481","5967","6801","2216","8131","1466","5022","9753","6650","NYG"]}
```

`matchups_12.json`, MON (depois da troca): veja a seção 2.

`/stats/nfl/regular/2026/12`:

```json
"9502": {"gp": 1.0, "gms_active": 1.0, "pts_half_ppr": 8.4, "rec": 4.0, "rec_yd": 64.0, ...}
"6801": (ausente)
```

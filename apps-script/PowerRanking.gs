// =============================================================================
// POWER RANKING (calculatePowerRankingsV2)
// -----------------------------------------------------------------------------
// Chamado pela rotina semanal (executaRotinaSemanal) depois de cada importação.
// Recalcula, para todas as temporadas da GAME_FACTS_ALL, as colunas Wins,
// Losses, OVW, AVG_PF, Consistency, Power Ranking Score, Power Ranking, PR
// Delta e Trend. Não tem ano nem id fixo: não precisa editar na virada de
// temporada.
//
// Semanas em que nem todo time joga (playoffs e consolação: folga, quem já
// terminou, quem espera o Unicórnio Bowl): o ranking da semana tem TODOS os
// times da temporada. Quem não jogou entra com os números acumulados até ali
// (nada novo naquela semana) e vai para a aba PR_SEM_JOGO (Season, Week, Team
// e as mesmas colunas), porque não tem linha de jogo na GAME_FACTS_ALL. A
// coluna Note da PR_SEM_JOGO (verbete da IA) é mantida entre os recálculos.
// =============================================================================

function calculatePowerRankingsV2() {

  const SHEET_NAME = "GAME_FACTS_ALL";

  const sheet =
    SpreadsheetApp.getActiveSpreadsheet()
      .getSheetByName(SHEET_NAME);

  const data =
    sheet.getDataRange().getValues();

  const headers = data[0];

  const col = {};

  headers.forEach((h, i) => {
    col[h] = i;
  });

  // =========================
  // COLUNAS
  // =========================

  const SEASON = col["Season"];
  const WEEK = col["Week"];
  const TEAM = col["Team"];
  const PF = col["PF"];
  const RESULT = col["Result"];
  const STREAK = col["Streak_Total"];

  // NOVAS COLUNAS
  const WINS_COL = col["Wins"];
  const LOSSES_COL = col["Losses"];

  const OVW_COL = col["OVW"];
  const AVG_PF_COL = col["AVG_PF"];
  const CONS_COL = col["Consistency"];

  const PR_SCORE_COL =
    col["Power Ranking Score"];

  const PR_COL =
    col["Power Ranking"];

  const DELTA_COL =
    col["PR Delta"];

  const TREND_COL =
    col["Trend"];

  // =========================
  // TEMPORADAS
  // =========================

  const seasons = {};
  // Times sem jogo na semana (vão para a aba PR_SEM_JOGO)
  const semJogo = [];

  for (let i = 1; i < data.length; i++) {

    const row = data[i];

    const season = row[SEASON];

    if (!seasons[season]) {
      seasons[season] = [];
    }

    seasons[season].push({
      rowIndex: i,
      values: row
    });

  }

  // =========================
  // PROCESSA CADA TEMPORADA
  // =========================

  Object.keys(seasons).forEach(season => {

    const rows = seasons[season];

    rows.sort((a, b) => {
      return a.values[WEEK] - b.values[WEEK];
    });

    const teamStats = {};

    // Guarda ranking anterior
    const previousRanks = {};

    const weeks =
      [...new Set(rows.map(r => r.values[WEEK]))];

    weeks.forEach(week => {

      const weekRows =
        rows.filter(r => r.values[WEEK] == week);

      const scores = weekRows.map(r => ({
        team: r.values[TEAM],
        pf: parseFloat(
          String(r.values[PF]).replace(",", ".")
        )
      }));

      // =========================
      // CALCULA STATS
      // =========================

      weekRows.forEach(r => {

        const row = r.values;

        const team = row[TEAM];

        const pf = parseFloat(
          String(row[PF]).replace(",", ".")
        );

        const result = row[RESULT];

        const streak =
          parseInt(row[STREAK]);

        if (!teamStats[team]) {

          teamStats[team] = {
            wins: 0,
            losses: 0,
            ovw: 0,
            pfHistory: []
          };

        }

        // =========================
        // RECORD ACUMULADO
        // =========================

        if (result === "W") {
          teamStats[team].wins++;
        }

        if (result === "L") {
          teamStats[team].losses++;
        }

        // =========================
        // OVW SEMANAL
        // =========================

        let weeklyOVW = 0;

        scores.forEach(s => {

          if (pf > s.pf) {
            weeklyOVW++;
          }

        });

        teamStats[team].ovw += weeklyOVW;

        // =========================
        // PF HISTORY
        // =========================

        teamStats[team].pfHistory.push(pf);

        // AVG PF
        const avgPF =
          average(teamStats[team].pfHistory);

        // CONSISTENCY
        const consistency =
          calculateStdDev(
            teamStats[team].pfHistory
          );

        teamStats[team].current = {

          wins:
            teamStats[team].wins,

          losses:
            teamStats[team].losses,

          streak:
            streak,

          ovw:
            teamStats[team].ovw,

          avgPF:
            avgPF,

          consistency:
            consistency

        };

      });

      // =========================
      // RANKING DATA
      // =========================

      const rankingData =
        weekRows.map(r => {

          const team =
            r.values[TEAM];

          return {

            team,
            rowIndex: r.rowIndex,

            ...teamStats[team].current

          };

        });

      // Quem já jogou na temporada e não tem jogo nesta semana: entra com os
      // números acumulados (sem jogo, nada muda para ele)
      const jogaram = new Set(weekRows.map(r => r.values[TEAM]));
      Object.keys(teamStats).forEach(team => {
        if (jogaram.has(team) || !teamStats[team].current) return;
        rankingData.push({ team, rowIndex: null, season, week, ...teamStats[team].current });
      });

      // =========================
      // FUNÇÃO DE RANK
      // =========================

      function assignRank(
        array,
        key,
        ascending = false
      ) {

        const sorted =
          [...array].sort((a, b) => {

            if (ascending) {
              return a[key] - b[key];
            }

            return b[key] - a[key];

          });

        let rank = 1;

        sorted.forEach((item, index) => {

          if (index > 0) {

            const prev =
              sorted[index - 1];

            if (item[key] !== prev[key]) {
              rank = index + 1;
            }

          }

          item[key + "_rank"] = rank;

        });

      }

      // Rankings
      assignRank(rankingData, "wins");
      assignRank(rankingData, "streak");
      assignRank(rankingData, "ovw");
      assignRank(rankingData, "avgPF");

      // Menor desvio = melhor
      assignRank(
        rankingData,
        "consistency",
        true
      );

      // =========================
      // SCORE PONDERADO
      // =========================

      rankingData.forEach(team => {

        const score = (

          (team.wins_rank * 2.5) +
          (team.consistency_rank * 0.5) +
          (team.streak_rank * 1.5) +
          (team.ovw_rank * 2.0) +
          (team.avgPF_rank * 1.0)

        ) / 7.5;

        team.powerScore =
          Number(score.toFixed(4));

      });

      // =========================
      // POWER RANK FINAL
      // =========================

      rankingData.sort((a, b) => {
        return a.powerScore - b.powerScore;
      });

      rankingData.forEach((team, index) => {

        const currentRank =
          index + 1;

        team.finalRank =
          currentRank;

        // =========================
        // DELTA
        // =========================

        let delta = 0;

        if (
          previousRanks[team.team] !== undefined
        ) {

          delta =
            previousRanks[team.team]
            - currentRank;

        }

        team.delta = delta;

        // =========================
        // TREND
        // =========================

        let trend = "→";

        if (delta > 0) {
          trend = "↑";
        }

        if (delta < 0) {
          trend = "↓";
        }

        team.trend = trend;

        // Atualiza histórico
        previousRanks[team.team] =
          currentRank;

      });

      // =========================
      // ESCREVE NA PLANILHA
      // =========================

      rankingData.forEach(team => {

        if (team.rowIndex === null) {
          semJogo.push(team);
          return;
        }

        data[team.rowIndex][WINS_COL] =
          team.wins;

        data[team.rowIndex][LOSSES_COL] =
          team.losses;

        data[team.rowIndex][OVW_COL] =
          team.ovw;

        data[team.rowIndex][AVG_PF_COL] =
          Number(team.avgPF.toFixed(2));

        data[team.rowIndex][CONS_COL] =
          Number(team.consistency.toFixed(2));

        data[team.rowIndex][PR_SCORE_COL] =
          Number(team.powerScore.toFixed(4));

        data[team.rowIndex][PR_COL] =
          team.finalRank;

        data[team.rowIndex][DELTA_COL] =
          team.delta;

        data[team.rowIndex][TREND_COL] =
          team.trend;

      });

    });

  });

  sheet.getDataRange().setValues(data);

  gravaPrSemJogo_(semJogo);

}

// Aba PR_SEM_JOGO: refeita a cada recálculo, mantendo os verbetes (Note)
function gravaPrSemJogo_(times) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const cab = ['Season', 'Week', 'Team', 'Wins', 'Losses', 'OVW', 'AVG_PF', 'Consistency', 'Power Ranking Score', 'Power Ranking', 'PR Delta', 'Trend', 'Note'];
  let sh = ss.getSheetByName('PR_SEM_JOGO');
  const notas = {};
  if (sh && sh.getLastRow() > 1) {
    const v = sh.getDataRange().getValues();
    const h = v[0].map(x => String(x).trim());
    const iS = h.indexOf('Season'), iW = h.indexOf('Week'), iT = h.indexOf('Team'), iN = h.indexOf('Note');
    if (iN >= 0) v.slice(1).forEach(r => { if (String(r[iN] || '').trim()) notas[`${r[iS]}|${String(r[iW]).replace(/^'/, '')}|${r[iT]}`] = r[iN]; });
  }
  if (!times.length && !sh) return;
  if (!sh) { sh = ss.insertSheet('PR_SEM_JOGO'); }
  const linhas = times.map(t => [
    t.season, `'${String(t.week).replace(/^'/, '')}`, t.team, t.wins, t.losses, t.ovw,
    Number(t.avgPF.toFixed(2)), Number(t.consistency.toFixed(2)), Number(t.powerScore.toFixed(4)),
    t.finalRank, t.delta, t.trend, notas[`${t.season}|${String(t.week).replace(/^'/, '')}|${t.team}`] || '',
  ]);
  sh.clearContents();
  sh.getRange(1, 1, 1, cab.length).setValues([cab]).setFontWeight('bold');
  if (linhas.length) sh.getRange(2, 1, linhas.length, cab.length).setValues(linhas);
}



// =========================
// MÉDIA
// =========================

function average(arr) {

  return arr.reduce((a, b) => a + b, 0)
    / arr.length;

}



// =========================
// DESVIO PADRÃO
// =========================

function calculateStdDev(values) {

  if (values.length <= 1) {
    return 0;
  }

  const avg = average(values);

  const squareDiffs =
    values.map(v => {

      return Math.pow(v - avg, 2);

    });

  const avgSquareDiff =
    average(squareDiffs);

  return Math.sqrt(avgSquareDiff);

}

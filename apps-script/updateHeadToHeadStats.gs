// =============================================================================
// ATUALIZAÇÃO DA TABELA HISTÓRICA HEAD-TO-HEAD
// -----------------------------------------------------------------------------
// Chamada pela rotina semanal (executaRotinaSemanal) depois de cada importação.
// Não tem ano nem id fixo: não precisa editar na virada de temporada.
// =============================================================================

function updateHeadToHeadStats() {

    // ===========================================================================
  // CONFIGURAÇÃO DA COLUNA DE DESTINO (AJUSTE AQUI)
  // ===========================================================================
  // Coluna 3 corresponde à Coluna C (A=1, B=2, C=3, D=4, E=5, etc.)
  // Modifique esse número para a coluna onde estão Team A e Team B na aba HEAD_TO_HEAD
  // Se o Team A está na A e o Team B está na B, as novas estatísticas devem começar na C (3).
  const startColumn = 15;



  const ss = SpreadsheetApp.getActiveSpreadsheet();

  const gamesSheet = ss.getSheetByName("GAME_FACTS_ALL");
  const h2hSheet = ss.getSheetByName("HEAD_TO_HEAD");

  const games = gamesSheet.getDataRange().getValues();
  const h2h = h2hSheet.getDataRange().getValues();

  games.shift();
  h2h.shift();

  const history = {};

  games.forEach((row) => {
    if (!row[2] || !row[3]) return;

    const teamA = String(row[2]).trim();
    const teamB = String(row[3]).trim();
    const result = row[6];

    let seasonStr = String(row[0]).replace(/[^0-9]/g, '');
    const season = Number(seasonStr);

    const weekStr = String(row[1]).trim();
    if (!weekStr) return;

    let cleanWeekSort = weekStr.split("-")[0].replace(/[^0-9]/g, '');
    const weekSortOrder = Number(cleanWeekSort);

    if (isNaN(season) || isNaN(weekSortOrder) || seasonStr === '' || cleanWeekSort === '') {
      return;
    }

    const winner =
      result === "W" ? teamA :
      result === "L" ? teamB :
      "Tie";

    const key = `${teamA}|||${teamB}`;

    if (!history[key]) {
      history[key] = [];
    }

    history[key].push({
      season: season,
      week: weekStr,
      weekSort: weekSortOrder,
      winner: winner,
      row: row
    });
  });

  const output = [];

  h2h.forEach((row) => {
    if (!row[0] || !row[1]) {
      output.push(["", "", "", "", "", ""]);
      return;
    }

    const teamA = String(row[0]).trim();
    const teamB = String(row[1]).trim();

    const key1 = `${teamA}|||${teamB}`;
    const key2 = `${teamB}|||${teamA}`;

    const combinedGames = [
      ...(history[key1] || []),
      ...(history[key2] || [])
    ];

    const uniqueGamesMap = {};

    combinedGames.forEach(game => {
      const gameKey =
        `${game.season}|||${game.week}|||` +
        [game.row[2], game.row[3]].sort().join("|||");

      uniqueGamesMap[gameKey] = game;
    });

    const gamesList = Object.values(uniqueGamesMap).sort((a, b) => {
      if (a.season !== b.season) {
        return a.season - b.season;
      }
      return a.weekSort - b.weekSort;
    });

    let currentWinner = "N/A";
    let currentStreak = 0;

    let bestA = 0;
    let bestAGameStart = null;
    let bestAGameEnd = null;

    let bestB = 0;
    let bestBGameStart = null;
    let bestBGameEnd = null;

    let streakWinner = null;
    let streakCount = 0;
    let streakGameStart = null;

    let biggestWinA = "N/A";
    let biggestMarginA = -999;

    let biggestWinB = "N/A";
    let biggestMarginB = -999;

    gamesList.forEach((game) => {
      const winner = game.winner;

      let pfA = Number(game.row[4]);
      let pfB = Number(game.row[5]);
      if (isNaN(pfA)) pfA = 0;
      if (isNaN(pfB)) pfB = 0;

      if (game.row[2] !== teamA) {
        const temp = pfA;
        pfA = pfB;
        pfB = temp;
      }

      const margin = Math.abs(pfA - pfB);

      if (winner === streakWinner) {
        streakCount++;
      } else {
        streakWinner = winner;
        streakCount = 1;
        streakGameStart = game;
      }

      if (winner === teamA && streakCount > bestA) {
        bestA = streakCount;
        bestAGameStart = streakGameStart;
        bestAGameEnd = game;
      }

      if (winner === teamB && streakCount > bestB) {
        bestB = streakCount;
        bestBGameStart = streakGameStart;
        bestBGameEnd = game;
      }

      if (winner === teamA && margin > biggestMarginA) {
        biggestMarginA = margin;
        biggestWinA = `${pfA.toFixed(1)}-${pfB.toFixed(1)} (+${margin.toFixed(1)}) • ${game.season} Week ${game.week}`;
      }

      if (winner === teamB && margin > biggestMarginB) {
        biggestMarginB = margin;
        biggestWinB = `${pfB.toFixed(1)}-${pfA.toFixed(1)} (+${margin.toFixed(1)}) • ${game.season} Week ${game.week}`;
      }

      currentWinner = winner;
      currentStreak = streakCount;
    });

    const lastGame = gamesList[gamesList.length - 1];
    let lastMatch = "N/A";

    if (lastGame) {
      let pfA = Number(lastGame.row[4]);
      let pfB = Number(lastGame.row[5]);
      if (isNaN(pfA)) pfA = 0;
      if (isNaN(pfB)) pfB = 0;

      if (lastGame.row[2] !== teamA) {
        const temp = pfA;
        pfA = pfB;
        pfB = temp;
      }
      lastMatch = `${lastGame.season} Week ${lastGame.week} • ${teamA} ${pfA.toFixed(1)}-${pfB.toFixed(1)} ${teamB}`;
    }

    const currentStreakStr = currentStreak > 0 ? `${currentWinner} W${currentStreak}` : "N/A";

    const bestAStr = (bestA > 0 && bestAGameStart && bestAGameEnd)
      ? `${teamA} W${bestA} (${bestAGameStart.season} Week ${bestAGameStart.week} → ${bestAGameEnd.season} Week ${bestAGameEnd.week})`
      : "N/A";

    const bestBStr = (bestB > 0 && bestBGameStart && bestBGameEnd)
      ? `${teamB} W${bestB} (${bestBGameStart.season} Week ${bestBGameStart.week} → ${bestBGameEnd.season} Week ${bestBGameEnd.week})`
      : "N/A";

    output.push([
      currentStreakStr,
      bestAStr,
      bestBStr,
      lastMatch,
      biggestWinA,
      biggestWinB
    ]);
  });

  const headers = [[
    "Current Streak",
    "Best Streak Team A",
    "Best Streak Team B",
    "Last Match",
    "Biggest Win Team A",
    "Biggest Win Team B"
  ]];

  // Escreve os cabeçalhos fixos na Linha 1 (limpando/sobrescrevendo o que estava lá)
  h2hSheet.getRange(1, startColumn, 1, headers[0].length).setValues(headers);

  // Insere/Sobrescreve os dados estatísticos a partir da Linha 2
  h2hSheet.getRange(2, startColumn, output.length, 6).setValues(output);
}

import { describe, expect, it } from 'vitest';
import {
  SolitaireGame,
  applyMove,
  canMove,
  createDeck,
  dealGame,
  drawFromStock,
  findAutoFinish,
  findFoundationIndex,
  findUniqueTableauIndex,
  isEndgame,
  isDeadEnd,
  isWon,
  mulberry32,
  type Card,
  type GameState,
  type Suit,
} from '../src/game/engine';

function card(suit: Suit, rank: number, faceUp = true): Card {
  return { id: `${suit}${rank}`, suit, rank, faceUp };
}

function emptyState(): GameState {
  return {
    tableau: Array.from({ length: 7 }, () => []),
    foundations: [[], [], [], []],
    stock: [],
    waste: [],
    status: 'playing',
    moves: 0,
  };
}

describe('Deck und Geben', () => {
  it('erzeugt 52 eindeutige Karten', () => {
    const deck = createDeck();
    expect(deck).toHaveLength(52);
    expect(new Set(deck.map((c) => c.id)).size).toBe(52);
    expect(deck.filter((c) => c.suit === 'H')).toHaveLength(13);
  });

  it('gibt 28 Karten ins Tableau und 24 auf den Stock', () => {
    const state = dealGame(mulberry32(7));
    expect(state.stock).toHaveLength(24);
    expect(state.waste).toHaveLength(0);
    expect(state.tableau.map((col) => col.length)).toEqual([
      1, 2, 3, 4, 5, 6, 7,
    ]);

    state.tableau.forEach((column) => {
      column.forEach((c, index) => {
        expect(c.faceUp).toBe(index === column.length - 1);
      });
    });
  });
});

describe('Züge', () => {
  it('erlaubt absteigende, farbwechselnde Züge', () => {
    const state = emptyState();
    state.tableau[0] = [card('H', 5)];
    state.tableau[1] = [card('S', 6)];

    expect(
      canMove(state, { type: 'tableau', index: 0 }, 0, {
        type: 'tableau',
        index: 1,
      }),
    ).toBe(true);
    expect(applyMove(state, { type: 'tableau', index: 0 }, 0, {
      type: 'tableau',
      index: 1,
    })).toBe(true);
    expect(state.tableau[1].map((c) => c.id)).toEqual(['S6', 'H5']);
    expect(state.tableau[0]).toHaveLength(0);
  });

  it('verbietet gleiche Farbe und falsche Reihenfolge', () => {
    const sameColor = emptyState();
    sameColor.tableau[0] = [card('H', 5)];
    sameColor.tableau[1] = [card('D', 6)];
    expect(
      canMove(sameColor, { type: 'tableau', index: 0 }, 0, {
        type: 'tableau',
        index: 1,
      }),
    ).toBe(false);

    const wrongRank = emptyState();
    wrongRank.tableau[0] = [card('H', 5)];
    wrongRank.tableau[1] = [card('S', 8)];
    expect(
      canMove(wrongRank, { type: 'tableau', index: 0 }, 0, {
        type: 'tableau',
        index: 1,
      }),
    ).toBe(false);
  });

  it('erlaubt nur einen König auf eine leere Reihe', () => {
    const state = emptyState();
    state.tableau[0] = [card('S', 13)];
    state.tableau[1] = [card('H', 12)];

    // König passt nicht auf eine Dame
    expect(
      canMove(state, { type: 'tableau', index: 0 }, 0, {
        type: 'tableau',
        index: 1,
      }),
    ).toBe(false);
    // Dame darf auf den König
    expect(
      canMove(state, { type: 'tableau', index: 1 }, 0, {
        type: 'tableau',
        index: 0,
      }),
    ).toBe(true);
    // Aber nicht auf eine leere Reihe
    expect(
      canMove(state, { type: 'tableau', index: 1 }, 0, {
        type: 'tableau',
        index: 2,
      }),
    ).toBe(false);
    // Der König schon
    expect(
      canMove(state, { type: 'tableau', index: 0 }, 0, {
        type: 'tableau',
        index: 2,
      }),
    ).toBe(true);
  });

  it('legt Asse auf die passende Ablage', () => {
    const state = emptyState();
    state.tableau[0] = [card('H', 1)];

    expect(
      canMove(state, { type: 'tableau', index: 0 }, 0, {
        type: 'foundation',
        index: 1,
      }),
    ).toBe(true);
    expect(
      canMove(state, { type: 'tableau', index: 0 }, 0, {
        type: 'foundation',
        index: 0,
      }),
    ).toBe(false);
  });

  it('deckt die neue oberste Karte nach einem Zug auf', () => {
    const state = emptyState();
    state.tableau[0] = [card('S', 10, false), card('H', 9)];
    state.tableau[1] = [card('S', 10)];

    applyMove(state, { type: 'tableau', index: 0 }, 1, {
      type: 'tableau',
      index: 1,
    });
    expect(state.tableau[0]).toHaveLength(1);
    expect(state.tableau[0][0].faceUp).toBe(true);
  });

  it('verschiebt ganze gültige Fächer', () => {
    const state = emptyState();
    state.tableau[0] = [card('S', 9), card('H', 8), card('C', 7)];
    state.tableau[1] = [card('D', 10)];

    expect(
      canMove(state, { type: 'tableau', index: 0 }, 0, {
        type: 'tableau',
        index: 1,
      }),
    ).toBe(true);
    applyMove(state, { type: 'tableau', index: 0 }, 0, {
      type: 'tableau',
      index: 1,
    });
    expect(state.tableau[1].map((c) => c.id)).toEqual([
      'D10',
      'S9',
      'H8',
      'C7',
    ]);
  });
});

describe('Automatisch ablegen', () => {
  it('findet den passenden Ablagestapel für ein Ass', () => {
    const state = emptyState();
    state.tableau[0] = [card('H', 1)];
    expect(findFoundationIndex(state, { type: 'tableau', index: 0 }, 0)).toBe(1);
  });

  it('legt nur einzelne, passende Karten ab', () => {
    const state = emptyState();
    state.tableau[0] = [card('C', 9), card('H', 8), card('S', 7)];
    expect(findFoundationIndex(state, { type: 'tableau', index: 0 }, 0)).toBeNull();
    expect(findFoundationIndex(state, { type: 'tableau', index: 0 }, 2)).toBeNull();

    state.foundations[1] = [card('H', 1)];
    state.tableau[1] = [card('H', 2), card('S', 4)];
    expect(findFoundationIndex(state, { type: 'tableau', index: 1 }, 1)).toBeNull();

    state.tableau[2] = [card('H', 2)];
    expect(findFoundationIndex(state, { type: 'tableau', index: 2 }, 0)).toBe(1);
  });

  it('funktioniert auch für die offene Karte', () => {
    const state = emptyState();
    state.waste = [card('C', 1)];
    expect(findFoundationIndex(state, { type: 'waste' }, 0)).toBe(3);
  });
});

describe('Einzige Spielfeldposition', () => {
  it('findet genau eine legale Spalte', () => {
    const state = emptyState();
    state.waste = [card('H', 6)];
    state.tableau[0] = [card('S', 7)];
    expect(findUniqueTableauIndex(state, { type: 'waste' }, 0)).toBe(0);
  });

  it('meldet keine Position', () => {
    const state = emptyState();
    state.waste = [card('H', 6)];
    expect(findUniqueTableauIndex(state, { type: 'waste' }, 0)).toBeNull();
  });

  it('meldet mehrere Positionen als mehrdeutig', () => {
    const state = emptyState();
    state.waste = [card('H', 13)];
    expect(findUniqueTableauIndex(state, { type: 'waste' }, 0)).toBeNull();
  });
});

describe('Keine Lösung mehr möglich', () => {
  it('erkennt eine hoffnungslose Lage', () => {
    const state = emptyState();
    state.tableau[0] = [card('S', 9)];
    state.tableau[1] = [card('H', 9)];
    state.tableau[2] = [card('D', 9)];
    state.stock = [card('C', 10, false), card('S', 2, false)];
    expect(isDeadEnd(state)).toBe(true);
  });

  it('erkennt einen möglichen Spielfeldzug', () => {
    const state = emptyState();
    state.tableau[0] = [card('S', 10)];
    state.tableau[1] = [card('H', 9), card('C', 8)];
    expect(isDeadEnd(state)).toBe(false);
  });

  it('erkennt einen möglichen Ablagezug', () => {
    const state = emptyState();
    state.foundations[1] = [card('H', 1)];
    state.tableau[0] = [card('H', 2)];
    expect(isDeadEnd(state)).toBe(false);
  });

  it('erkennt eine Karte im Vorrat, die noch passt', () => {
    const state = emptyState();
    state.tableau[0] = [card('S', 9)];
    state.stock = [card('H', 1, false)];
    expect(isDeadEnd(state)).toBe(false);

    const kingState = emptyState();
    kingState.stock = [card('S', 13, false)];
    expect(isDeadEnd(kingState)).toBe(false);
  });

  it('erkennt eine passende Karte auf der Ablage', () => {
    const state = emptyState();
    state.tableau[0] = [card('S', 7)];
    state.waste = [card('H', 6)];
    expect(isDeadEnd(state)).toBe(false);
  });

  it('meldet bei gewonnenem Spiel nichts', () => {
    const state = emptyState();
    state.status = 'won';
    expect(isDeadEnd(state)).toBe(false);
  });
});

describe('Nachziehstapel', () => {
  it('zieht eine Karte und mischt den Ablagestapel zurück', () => {
    const state = emptyState();
    state.stock = [card('S', 2, false), card('H', 3, false)];

    expect(drawFromStock(state)).toBe(true);
    expect(state.stock).toHaveLength(1);
    expect(state.waste).toHaveLength(1);
    expect(state.waste[0].faceUp).toBe(true);

    expect(drawFromStock(state)).toBe(true);
    expect(state.stock).toHaveLength(0);
    expect(state.waste).toHaveLength(2);

    expect(drawFromStock(state)).toBe(true);
    expect(state.waste).toHaveLength(0);
    expect(state.stock).toHaveLength(2);
    expect(state.stock.every((c) => !c.faceUp)).toBe(true);
  });
});

describe('Undo', () => {
  it('stellt den vorherigen Zustand wieder her', () => {
    const state = emptyState();
    state.tableau[0] = [card('H', 5)];
    state.tableau[1] = [card('S', 6)];
    const game = new SolitaireGame(state);

    expect(
      game.move({ type: 'tableau', index: 0 }, 0, {
        type: 'tableau',
        index: 1,
      }),
    ).toBe(true);
    expect(game.state.tableau[0]).toHaveLength(0);

    expect(game.undo()).toBe(true);
    expect(game.state.tableau[0].map((c) => c.id)).toEqual(['H5']);
    expect(game.state.tableau[1].map((c) => c.id)).toEqual(['S6']);
    expect(game.state.moves).toBe(0);
  });
});

describe('Gewinn und Auto-Finish', () => {
  it('erkennt ein gewonnenes Spiel', () => {
    const state = emptyState();
    state.foundations = (['S', 'H', 'D', 'C'] as Suit[]).map((suit) =>
      Array.from({ length: 13 }, (_, index) => card(suit, index + 1)),
    );
    expect(isWon(state)).toBe(true);
  });

  it('spielt ein Endspiel automatisch zu Ende', () => {
    const state = emptyState();
    state.foundations = (['S', 'H', 'D', 'C'] as Suit[]).map((suit) =>
      Array.from({ length: 12 }, (_, index) => card(suit, index + 1)),
    );
    state.tableau[0] = [card('S', 13)];
    state.tableau[1] = [card('H', 13)];
    state.tableau[2] = [card('D', 13)];
    state.tableau[3] = [card('C', 13)];

    expect(isEndgame(state)).toBe(true);
    const moves = findAutoFinish(state);
    expect(moves).not.toBeNull();
    expect(moves).toHaveLength(4);

    for (const move of moves ?? []) {
      applyMove(state, move.source, move.cardIndex, move.destination);
    }
    expect(isWon(state)).toBe(true);
    expect(state.status).toBe('won');
  });

  it('bietet kein Auto-Finish an, solange Karten verdeckt sind', () => {
    const state = emptyState();
    state.tableau[0] = [card('S', 13, false)];
    expect(isEndgame(state)).toBe(false);
    expect(findAutoFinish(state)).toBeNull();
  });
});

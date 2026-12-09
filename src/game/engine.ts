export const SUITS = ['S', 'H', 'D', 'C'] as const;
export type Suit = (typeof SUITS)[number];

export const SUIT_SYMBOL: Record<Suit, string> = {
  S: '♠',
  H: '♥',
  D: '♦',
  C: '♣',
};

export const SUIT_NAME: Record<Suit, string> = {
  S: 'Pik',
  H: 'Herz',
  D: 'Karo',
  C: 'Kreuz',
};

export function rankLabel(rank: number): string {
  switch (rank) {
    case 1:
      return 'A';
    case 11:
      return 'B';
    case 12:
      return 'D';
    case 13:
      return 'K';
    default:
      return String(rank);
  }
}

export function rankName(rank: number): string {
  switch (rank) {
    case 1:
      return 'Ass';
    case 11:
      return 'Bube';
    case 12:
      return 'Dame';
    case 13:
      return 'König';
    default:
      return String(rank);
  }
}

export interface Card {
  id: string;
  suit: Suit;
  rank: number;
  faceUp: boolean;
}

export interface GameState {
  tableau: Card[][];
  /** Indexed like SUITS: foundations[0] = Pik, [1] = Herz, [2] = Karo, [3] = Kreuz */
  foundations: Card[][];
  stock: Card[];
  waste: Card[];
  status: 'playing' | 'won';
  moves: number;
}

export type Source =
  | { type: 'tableau'; index: number }
  | { type: 'waste' }
  | { type: 'foundation'; index: number };

export type Destination =
  | { type: 'tableau'; index: number }
  | { type: 'foundation'; index: number };

export interface Move {
  source: Source;
  cardIndex: number;
  destination: Destination;
}

export type Rng = () => number;

export function isRed(suit: Suit): boolean {
  return suit === 'H' || suit === 'D';
}

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (let rank = 1; rank <= 13; rank++) {
      deck.push({ id: `${suit}${rank}`, suit, rank, faceUp: false });
    }
  }
  return deck;
}

export function shuffle<T>(items: T[], rng: Rng = Math.random): T[] {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/** Deterministic RNG for tests. */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function dealGame(rng: Rng = Math.random): GameState {
  const deck = shuffle(createDeck(), rng);
  const tableau: Card[][] = Array.from({ length: 7 }, () => []);

  for (let col = 0; col < 7; col++) {
    for (let row = 0; row <= col; row++) {
      const card = deck.pop();
      if (!card) throw new Error('Deck leer');
      card.faceUp = row === col;
      tableau[col].push(card);
    }
  }

  return {
    tableau,
    foundations: SUITS.map(() => []),
    stock: deck,
    waste: [],
    status: 'playing',
    moves: 0,
  };
}

export function cloneState(state: GameState): GameState {
  return {
    tableau: state.tableau.map((col) => col.map((card) => ({ ...card }))),
    foundations: state.foundations.map((pile) =>
      pile.map((card) => ({ ...card })),
    ),
    stock: state.stock.map((card) => ({ ...card })),
    waste: state.waste.map((card) => ({ ...card })),
    status: state.status,
    moves: state.moves,
  };
}

export function isWon(state: GameState): boolean {
  return state.foundations.every((pile) => pile.length === 13);
}

/** All cards face up and stock/waste empty: the endgame can be played out automatically. */
export function isEndgame(state: GameState): boolean {
  if (state.status === 'won') return false;
  if (state.stock.length > 0 || state.waste.length > 0) return false;
  return state.tableau.every((col) => col.every((card) => card.faceUp));
}

export function isDescendingAlternating(cards: Card[]): boolean {
  if (cards.length === 0) return false;
  for (let i = 0; i < cards.length; i++) {
    const card = cards[i];
    if (!card.faceUp) return false;
    if (i > 0) {
      const prev = cards[i - 1];
      if (card.rank !== prev.rank - 1) return false;
      if (isRed(card.suit) === isRed(prev.suit)) return false;
    }
  }
  return true;
}

export function canPlaceOnTableau(cards: Card[], destination: Card[]): boolean {
  if (cards.length === 0) return false;
  const first = cards[0];
  if (destination.length === 0) return first.rank === 13;
  const top = destination[destination.length - 1];
  if (!top.faceUp) return false;
  return (
    top.rank === first.rank + 1 && isRed(top.suit) !== isRed(first.suit)
  );
}

function canPlaceOnFoundation(
  card: Card,
  pile: Card[],
  foundationIndex: number,
): boolean {
  if (SUITS[foundationIndex] !== card.suit) return false;
  if (pile.length === 0) return card.rank === 1;
  const top = pile[pile.length - 1];
  return top.rank === card.rank - 1;
}

/** Returns the cards that would be moved, or null when this source is not movable. */
export function getMovingCards(
  state: GameState,
  source: Source,
  cardIndex: number,
): Card[] | null {
  if (source.type === 'tableau') {
    const column = state.tableau[source.index];
    if (!column || cardIndex < 0 || cardIndex >= column.length) return null;
    const cards = column.slice(cardIndex);
    return isDescendingAlternating(cards) ? cards : null;
  }

  if (source.type === 'waste') {
    if (state.waste.length === 0) return null;
    if (cardIndex !== state.waste.length - 1) return null;
    return [state.waste[state.waste.length - 1]];
  }

  const pile = state.foundations[source.index];
  if (!pile || pile.length === 0) return null;
  if (cardIndex !== pile.length - 1) return null;
  return [pile[pile.length - 1]];
}

export function canMove(
  state: GameState,
  source: Source,
  cardIndex: number,
  destination: Destination,
): boolean {
  const moving = getMovingCards(state, source, cardIndex);
  if (!moving) return false;

  if (destination.type === 'foundation') {
    if (moving.length !== 1) return false;
    return canPlaceOnFoundation(
      moving[0],
      state.foundations[destination.index],
      destination.index,
    );
  }

  if (source.type === 'tableau' && source.index === destination.index) {
    return false;
  }
  return canPlaceOnTableau(moving, state.tableau[destination.index]);
}

/** Returns the matching foundation index when this single card can be placed there. */
export function findFoundationIndex(
  state: GameState,
  source: Source,
  cardIndex: number,
): number | null {
  const moving = getMovingCards(state, source, cardIndex);
  if (!moving || moving.length !== 1) return null;
  const index = SUITS.indexOf(moving[0].suit);
  if (index < 0) return null;
  return canPlaceOnFoundation(moving[0], state.foundations[index], index)
    ? index
    : null;
}

/** Returns the only tableau column that accepts this card, or null when none or several do. */
export function findUniqueTableauIndex(
  state: GameState,
  source: Source,
  cardIndex: number,
): number | null {
  let found: number | null = null;
  for (let index = 0; index < 7; index++) {
    if (canMove(state, source, cardIndex, { type: 'tableau', index })) {
      if (found !== null) return null;
      found = index;
    }
  }
  return found;
}

/**
 * Returns true when no move can change the position anymore: no tableau move,
 * no foundation move and no card in stock or waste that fits somewhere.
 * Drawing would then only cycle the stock forever.
 */
export function isDeadEnd(state: GameState): boolean {
  if (state.status !== 'playing') return false;

  const fitsFoundation = (card: Card): boolean => {
    const index = SUITS.indexOf(card.suit);
    return canPlaceOnFoundation(card, state.foundations[index], index);
  };

  for (let columnIndex = 0; columnIndex < 7; columnIndex++) {
    const column = state.tableau[columnIndex];
    for (let start = 0; start < column.length; start++) {
      const source: Source = { type: 'tableau', index: columnIndex };
      if (!getMovingCards(state, source, start)) continue;

      if (start === column.length - 1 && fitsFoundation(column[start])) {
        return false;
      }

      for (let targetIndex = 0; targetIndex < 7; targetIndex++) {
        if (targetIndex === columnIndex) continue;
        if (
          canMove(state, source, start, {
            type: 'tableau',
            index: targetIndex,
          })
        ) {
          return false;
        }
      }
    }
  }

  // Every card in stock and waste passes the top of the waste pile during a
  // full draw cycle, so all of them are checked for a possible placement.
  for (const card of [...state.waste, ...state.stock]) {
    if (fitsFoundation(card)) return false;
    if (state.tableau.some((column) => canPlaceOnTableau([card], column))) {
      return false;
    }
  }

  return true;
}

/** Applies a move to the given state in place. Returns false when the move is invalid. */
export function applyMove(
  state: GameState,
  source: Source,
  cardIndex: number,
  destination: Destination,
): boolean {
  if (!canMove(state, source, cardIndex, destination)) return false;

  let moved: Card[];
  if (source.type === 'tableau') {
    moved = state.tableau[source.index].splice(cardIndex);
  } else if (source.type === 'waste') {
    moved = [state.waste.pop() as Card];
  } else {
    moved = [state.foundations[source.index].pop() as Card];
  }

  if (destination.type === 'tableau') {
    state.tableau[destination.index].push(...moved);
  } else {
    state.foundations[destination.index].push(...moved);
  }

  if (source.type === 'tableau') {
    const column = state.tableau[source.index];
    const newTop = column[column.length - 1];
    if (newTop && !newTop.faceUp) newTop.faceUp = true;
  }

  state.moves++;
  if (isWon(state)) state.status = 'won';
  return true;
}

export function canDraw(state: GameState): boolean {
  return state.stock.length > 0 || state.waste.length > 0;
}

/** Draws one card, or recycles the waste pile when the stock is empty. */
export function drawFromStock(state: GameState): boolean {
  if (state.stock.length > 0) {
    const card = state.stock.pop() as Card;
    card.faceUp = true;
    state.waste.push(card);
    state.moves++;
    return true;
  }
  if (state.waste.length > 0) {
    state.stock = state.waste
      .slice()
      .reverse()
      .map((card) => ({ ...card, faceUp: false }));
    state.waste = [];
    state.moves++;
    return true;
  }
  return false;
}

export class SolitaireGame {
  state: GameState;
  private history: GameState[];

  constructor(state?: GameState, history: GameState[] = []) {
    this.state = state ? cloneState(state) : dealGame();
    this.history = history.map(cloneState);
  }

  get canUndo(): boolean {
    return this.history.length > 0;
  }

  get historyLength(): number {
    return this.history.length;
  }

  newGame(rng: Rng = Math.random): void {
    this.state = dealGame(rng);
    this.history = [];
  }

  setState(state: GameState, history: GameState[] = []): void {
    this.state = cloneState(state);
    this.history = history.map(cloneState);
  }

  private pushHistory(): void {
    this.history.push(cloneState(this.state));
    if (this.history.length > 300) this.history.shift();
  }

  draw(): boolean {
    if (!canDraw(this.state)) return false;
    this.pushHistory();
    return drawFromStock(this.state);
  }

  move(source: Source, cardIndex: number, destination: Destination): boolean {
    if (!canMove(this.state, source, cardIndex, destination)) return false;
    this.pushHistory();
    return applyMove(this.state, source, cardIndex, destination);
  }

  undo(): boolean {
    const previous = this.history.pop();
    if (!previous) return false;
    this.state = previous;
    return true;
  }

  savedHistory(): GameState[] {
    return this.history.slice(-100).map(cloneState);
  }
}

interface SearchMove extends Move {
  destination: Destination;
}

function stateKey(state: GameState): string {
  const tableau = state.tableau
    .map((col) => col.map((card) => card.id).join(','))
    .join('|');
  const foundations = state.foundations.map((pile) => pile.length).join(',');
  return `${tableau}#${foundations}`;
}

function candidateMoves(state: GameState): SearchMove[] {
  const moves: SearchMove[] = [];

  for (let columnIndex = 0; columnIndex < 7; columnIndex++) {
    const column = state.tableau[columnIndex];
    const top = column[column.length - 1];
    if (!top) continue;
    for (let foundationIndex = 0; foundationIndex < 4; foundationIndex++) {
      if (
        canPlaceOnFoundation(
          top,
          state.foundations[foundationIndex],
          foundationIndex,
        )
      ) {
        moves.push({
          source: { type: 'tableau', index: columnIndex },
          cardIndex: column.length - 1,
          destination: { type: 'foundation', index: foundationIndex },
        });
      }
    }
  }

  for (let sourceIndex = 0; sourceIndex < 7; sourceIndex++) {
    const column = state.tableau[sourceIndex];
    for (let start = 0; start < column.length; start++) {
      const cards = column.slice(start);
      if (!isDescendingAlternating(cards)) continue;
      for (let targetIndex = 0; targetIndex < 7; targetIndex++) {
        if (targetIndex === sourceIndex) continue;
        const target = state.tableau[targetIndex];
        // Moving a whole column onto an empty column just shuffles it around.
        if (target.length === 0 && start === 0) continue;
        if (canPlaceOnTableau(cards, target)) {
          moves.push({
            source: { type: 'tableau', index: sourceIndex },
            cardIndex: start,
            destination: { type: 'tableau', index: targetIndex },
          });
        }
      }
    }
  }

  return moves;
}

/**
 * Returns the moves that finish an endgame automatically, or null when the
 * endgame cannot be solved (or is not an endgame yet).
 */
export function findAutoFinish(state: GameState): Move[] | null {
  if (!isEndgame(state)) return null;

  const memo = new Set<string>();
  let nodes = 0;
  const maxNodes = 25000;

  const search = (current: GameState, path: Move[]): Move[] | null => {
    if (current.status === 'won') return path;
    if (++nodes > maxNodes) return null;

    const key = stateKey(current);
    if (memo.has(key)) return null;
    memo.add(key);

    for (const move of candidateMoves(current)) {
      const next = cloneState(current);
      if (!applyMove(next, move.source, move.cardIndex, move.destination)) {
        continue;
      }
      const result = search(next, [...path, move]);
      if (result) return result;
    }

    return null;
  };

  return search(cloneState(state), []);
}

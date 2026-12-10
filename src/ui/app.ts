import {
  SUITS,
  SUIT_NAME,
  SUIT_SYMBOL,
  SolitaireGame,
  canMove,
  getMovingCards,
  isRed,
  rankLabel,
  rankName,
  findAutoFinish,
  findFoundationIndex,
  findUniqueTableauIndex,
  isDeadEnd,
  type Card,
  type Destination,
  type Move,
  type Source,
  type Suit,
} from '../game/engine';
import {
  EMPTY_STATS,
  formatDuration,
  loadStats,
  recordAbandon,
  recordDeal,
  recordWin,
  saveStats,
  winRate,
  type Stats,
} from '../game/stats';
import { clearSave, loadGame, saveGame } from '../game/storage';
import { loadSettings, saveSettings, type Settings } from '../game/settings';

interface Selection {
  source: Source;
  cardIndex: number;
}

interface CardRef {
  source: Source;
  cardIndex: number;
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  source: Source;
  cardIndex: number;
  cardEl: HTMLElement;
  active: boolean;
  ghost: HTMLElement | null;
  startLeft: number;
  startTop: number;
  legal: Set<string>;
  hover: HTMLElement | null;
}

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

/** Sichtbare Reihenfolge der Ablagestapel; die interne Suiten-Reihenfolge bleibt unverändert. */
const FOUNDATION_ORDER: readonly Suit[] = ['C', 'S', 'H', 'D'];

function mustGet<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Element #${id} fehlt`);
  return element as T;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  return element;
}

function dropKey(destination: Destination): string {
  return `${destination.type}:${destination.index}`;
}

function parseDrop(element: HTMLElement): Destination | null {
  const value = element.dataset.drop;
  if (!value) return null;
  const [type, indexText] = value.split(':');
  const index = Number(indexText);
  if (type === 'tableau' && index >= 0 && index < 7) {
    return { type: 'tableau', index };
  }
  if (type === 'foundation' && index >= 0 && index < 4) {
    return { type: 'foundation', index };
  }
  return null;
}

function parseCard(element: HTMLElement): CardRef | null {
  const pile = element.dataset.pile;
  const index = Number(element.dataset.index);
  const cardIndex = Number(element.dataset.cardIndex);
  if (pile === 'tableau' && Number.isInteger(index)) {
    return { source: { type: 'tableau', index }, cardIndex };
  }
  if (pile === 'foundation' && Number.isInteger(index)) {
    return { source: { type: 'foundation', index }, cardIndex };
  }
  if (pile === 'waste') {
    return { source: { type: 'waste' }, cardIndex };
  }
  return null;
}

export class App {
  private game!: SolitaireGame;
  private stats: Stats = { ...EMPTY_STATS };
  private settings: Settings = loadSettings();
  private selection: Selection | null = null;
  private drag: DragState | null = null;
  private autoFinishMoves: Move[] | null = null;
  private finishing = false;
  private deadEndDismissed = false;
  private suppressClick = false;
  private lastTap: { key: string; at: number } | null = null;
  private elapsedMs = 0;
  private lastTick = performance.now();

  private topRowEl = mustGet<HTMLDivElement>('top-row');
  private tableauEl = mustGet<HTMLDivElement>('tableau');
  private boardEl = mustGet<HTMLElement>('board');
  private undoBtn = mustGet<HTMLButtonElement>('btn-undo');
  private finishBtn = mustGet<HTMLButtonElement>('btn-finish');
  private menuDialog = mustGet<HTMLDialogElement>('menu-dialog');
  private statsDialog = mustGet<HTMLDialogElement>('stats-dialog');
  private helpDialog = mustGet<HTMLDialogElement>('help-dialog');
  private confirmDialog = mustGet<HTMLDialogElement>('confirm-dialog');
  private winDialog = mustGet<HTMLDialogElement>('win-dialog');
  private statsGrid = mustGet<HTMLDListElement>('stats-grid');
  private winText = mustGet<HTMLParagraphElement>('win-text');
  private confirmTitle = mustGet<HTMLHeadingElement>('confirm-title');
  private confirmText = mustGet<HTMLParagraphElement>('confirm-text');
  private confirmOk = mustGet<HTMLButtonElement>('confirm-ok');
  private installBtn = mustGet<HTMLButtonElement>('menu-install');
  private hintsBtn = mustGet<HTMLButtonElement>('menu-hints');
  private dragLayer = mustGet<HTMLDivElement>('drag-layer');
  private deadEndNotice = mustGet<HTMLDivElement>('dead-end-notice');
  private deadEndOkBtn = mustGet<HTMLButtonElement>('dead-end-ok');
  private pendingConfirm: (() => void) | null = null;
  private installEvent: InstallPromptEvent | null = null;

  constructor(_root: HTMLElement) {
    this.stats = loadStats();
  }

  start(): void {
    const saved = loadGame();
    if (saved && saved.state.status === 'playing') {
      this.game = new SolitaireGame(saved.state, saved.history);
      this.elapsedMs = saved.elapsedMs;
      this.refreshAutoFinish();
      this.render();
    } else {
      this.game = new SolitaireGame();
      this.dealNew(true);
    }

    this.lastTick = performance.now();
    this.syncHintsButton();
    this.bindEvents();
    this.checkDeadEnd();
    this.setupInstallPrompt();

    window.setInterval(() => {
      this.tick();
      if (this.game.state.status === 'playing') {
        saveGame(this.game.state, this.game.savedHistory(), this.elapsedMs);
      }
    }, 10000);

    window.setInterval(() => {
      if (!document.hidden) this.tick();
    }, 1000);

    document.addEventListener('visibilitychange', () => {
      this.tick();
      this.lastTick = performance.now();
      if (document.hidden) this.saveNow();
    });
    window.addEventListener('pagehide', () => this.saveNow());
    window.addEventListener('resize', () => this.layout());
  }

  private tick(): void {
    const now = performance.now();
    if (
      this.game.state.status === 'playing' &&
      !document.hidden &&
      !this.finishing
    ) {
      this.elapsedMs += now - this.lastTick;
    }
    this.lastTick = now;
  }

  private saveNow(): void {
    if (this.game.state.status !== 'playing') return;
    this.tick();
    saveGame(this.game.state, this.game.savedHistory(), this.elapsedMs);
  }

  // ---------- Game flow ----------

  private dealNew(initial = false): void {
    if (!initial && this.game.state.status === 'playing') {
      if (this.game.state.moves > 0) {
        this.stats = recordAbandon(this.stats);
      }
    }
    this.stats = recordDeal(this.stats);
    saveStats(this.stats);

    this.game.newGame();
    this.elapsedMs = 0;
    this.lastTick = performance.now();
    this.selection = null;
    this.drag = null;
    this.lastTap = null;
    this.autoFinishMoves = null;
    this.finishing = false;
    this.deadEndDismissed = false;
    this.hideDeadEndNotice();
    clearSave();
    this.render();
    this.saveNow();
  }

  private requestNewGame(): void {
    if (this.finishing) return;
    if (this.game.state.status === 'playing' && this.game.state.moves > 0) {
      this.askConfirm(
        'Neues Spiel?',
        'Das aktuelle Spiel wird verworfen.',
        () => this.dealNew(),
        'Ja, neu geben',
      );
    } else {
      this.dealNew();
    }
  }

  private afterAction(): void {
    this.selection = null;
    this.tick();

    if (this.game.state.status === 'won') {
      this.autoFinishMoves = null;
      this.hideDeadEndNotice();
      this.stats = recordWin(this.stats, this.elapsedMs);
      saveStats(this.stats);
      clearSave();
      this.render();
      window.setTimeout(() => this.showWin(), 420);
      return;
    }

    this.refreshAutoFinish();
    this.render();
    this.saveNow();
    this.checkDeadEnd();
  }

  private checkDeadEnd(): void {
    if (this.deadEndDismissed) return;
    if (this.finishing || this.game.state.status !== 'playing') return;
    if (!isDeadEnd(this.game.state)) return;

    this.deadEndDismissed = true;
    this.deadEndNotice.hidden = false;
  }

  private hideDeadEndNotice(): void {
    this.deadEndNotice.hidden = true;
  }

  private refreshAutoFinish(): void {
    this.autoFinishMoves = this.finishing
      ? null
      : findAutoFinish(this.game.state);
  }

  private runAutoFinish(): void {
    const moves = this.autoFinishMoves;
    if (!moves || moves.length === 0 || this.finishing) return;

    this.finishing = true;
    this.autoFinishMoves = null;
    this.selection = null;
    this.hideDeadEndNotice();
    this.finishBtn.hidden = true;
    this.undoBtn.disabled = true;

    let index = 0;
    const step = () => {
      if (index >= moves.length) {
        this.finishing = false;
        this.afterAction();
        return;
      }
      const move = moves[index++];
      const fromRects = this.captureMoveRects(move.source, move.cardIndex);
      const foundationGhost = this.captureFoundationGhost(move.destination);
      if (!this.game.move(move.source, move.cardIndex, move.destination)) {
        this.finishing = false;
        this.afterAction();
        return;
      }
      this.render();
      this.animateMove(move.destination, fromRects, foundationGhost);
      window.setTimeout(step, 180);
    };
    step();
  }

  private undo(): void {
    if (this.finishing) return;
    if (this.game.state.status === 'won') return;
    if (!this.game.undo()) return;
    this.selection = null;
    this.lastTap = null;
    this.deadEndDismissed = false;
    this.hideDeadEndNotice();
    this.tick();
    this.refreshAutoFinish();
    this.render();
    this.saveNow();
  }

  private showWin(): void {
    if (this.game.state.status !== 'won') return;
    this.winText.textContent = `Zeit: ${formatDuration(
      this.elapsedMs,
    )} · Züge: ${this.game.state.moves}`;
    if (!this.winDialog.open) this.winDialog.showModal();
  }

  // ---------- Rendering ----------

  private toggleHints(): void {
    this.settings = { ...this.settings, hints: !this.settings.hints };
    this.lastTap = null;
    saveSettings(this.settings);
    this.syncHintsButton();
    this.render();
  }

  private syncHintsButton(): void {
    this.hintsBtn.textContent = `Zugtipps: ${this.settings.hints ? 'An' : 'Aus'}`;
    this.hintsBtn.setAttribute('aria-pressed', String(this.settings.hints));
  }

  private render(): void {
    this.renderTopRow();
    this.renderTableau();

    this.undoBtn.disabled = this.finishing || !this.game.canUndo;
    this.finishBtn.hidden =
      this.finishing ||
      !this.autoFinishMoves ||
      this.autoFinishMoves.length === 0;

    this.layout();
  }

  private renderTopRow(): void {
    this.topRowEl.replaceChildren();

    const foundations = el('div', 'foundations');
    FOUNDATION_ORDER.forEach((suit) => {
      const index = SUITS.indexOf(suit);
      const pile = this.game.state.foundations[index];
      const slot = el('div', 'slot');
      slot.dataset.drop = `foundation:${index}`;
      const topCard = pile[pile.length - 1];
      if (topCard) {
        slot.append(
          this.cardElement(
            topCard,
            { type: 'foundation', index },
            pile.length - 1,
          ),
        );
      } else {
        slot.classList.add('empty');
        const symbol = el('span', `slot-suit ${isRed(suit) ? 'red' : 'black'}`);
        symbol.textContent = SUIT_SYMBOL[suit];
        slot.append(symbol);
      }
      this.highlightIfLegal(
        slot,
        { type: 'foundation', index },
      );
      foundations.append(slot);
    });

    const piles = el('div', 'piles');

    const stockSlot = el('div', 'slot');
    stockSlot.dataset.stock = '1';
    stockSlot.setAttribute('aria-label', 'Nachziehstapel');
    stockSlot.setAttribute('role', 'button');
    if (this.game.state.stock.length > 0) {
      const back = this.backElement();
      const count = el('span', 'stock-count');
      count.textContent = String(this.game.state.stock.length);
      stockSlot.append(back, count);
    } else {
      stockSlot.classList.add('empty');
      const icon = el('span', 'stock-icon');
      icon.textContent = '↻';
      stockSlot.append(icon);
    }

    const wasteSlot = el('div', 'slot');
    wasteSlot.dataset.waste = '1';
    wasteSlot.setAttribute('aria-label', 'Aufgedeckte Karte');
    const waste = this.game.state.waste;
    const topWaste = waste[waste.length - 1];
    if (topWaste) {
      wasteSlot.append(
        this.cardElement(topWaste, { type: 'waste' }, waste.length - 1),
      );
    } else {
      wasteSlot.classList.add('empty');
    }
    piles.append(wasteSlot, stockSlot);

    this.topRowEl.append(foundations, piles);
  }

  private renderTableau(): void {
    this.tableauEl.replaceChildren();
    this.game.state.tableau.forEach((column, columnIndex) => {
      const columnEl = el('div', 'column');
      columnEl.dataset.drop = `tableau:${columnIndex}`;
      if (column.length === 0) columnEl.classList.add('empty');
      column.forEach((card, cardIndex) => {
        const element = this.cardElement(
          card,
          { type: 'tableau', index: columnIndex },
          cardIndex,
        );
        columnEl.append(element);
      });
      this.highlightIfLegal(columnEl, {
        type: 'tableau',
        index: columnIndex,
      });
      this.tableauEl.append(columnEl);
    });
  }

  private highlightIfLegal(element: HTMLElement, destination: Destination): void {
    if (!this.settings.hints) return;
    if (!this.selection) return;
    if (
      canMove(
        this.game.state,
        this.selection.source,
        this.selection.cardIndex,
        destination,
      )
    ) {
      this.resolveDropDisplay(element).classList.add('can-drop');
    }
  }

  private resolveDropDisplay(dropElement: HTMLElement): HTMLElement {
    if (!dropElement.classList.contains('column')) return dropElement;
    const cards = dropElement.querySelectorAll<HTMLElement>(':scope > .card');
    return cards.length > 0 ? cards[cards.length - 1] : dropElement;
  }

  private isSelected(source: Source, cardIndex: number): boolean {
    if (!this.selection) return false;
    const selected = this.selection;
    if (source.type !== selected.source.type) return false;
    if (source.type === 'waste' || selected.source.type === 'waste') {
      return source.type === 'waste' && selected.source.type === 'waste'
        ? cardIndex === selected.cardIndex
        : false;
    }
    if (source.index !== selected.source.index) return false;
    if (source.type === 'tableau') {
      return cardIndex >= selected.cardIndex;
    }
    return cardIndex === selected.cardIndex;
  }

  private cardElement(card: Card, source: Source, cardIndex: number): HTMLElement {
    const element = el('div', 'card');
    if (!card.faceUp) {
      element.classList.add('back');
      element.setAttribute('aria-label', 'Verdeckte Karte');
    } else {
      if (isRed(card.suit)) element.classList.add('red');
      const rank = rankLabel(card.rank);
      const suit = SUIT_SYMBOL[card.suit];
      element.innerHTML = `
        <span class="corner tl"><span class="r">${rank}</span><span class="s">${suit}</span></span>
        <span class="corner br"><span class="r">${rank}</span><span class="s">${suit}</span></span>
        <span class="bigpip">${suit}</span>
      `;
      element.setAttribute(
        'aria-label',
        `${rankName(card.rank)} ${SUIT_NAME[card.suit]}`,
      );
    }

    if (this.isSelected(source, cardIndex)) element.classList.add('selected');

    element.dataset.pile = source.type;
    if (source.type !== 'waste') element.dataset.index = String(source.index);
    element.dataset.cardIndex = String(cardIndex);
    element.setAttribute('role', 'button');
    return element;
  }

  private backElement(): HTMLElement {
    const back = el('div', 'card back');
    back.setAttribute('aria-hidden', 'true');
    return back;
  }

  private layout(): void {
    window.requestAnimationFrame(() => {
      const columns = Array.from(
        this.tableauEl.querySelectorAll<HTMLElement>('.column'),
      );
      let maxCards = 0;
      for (const column of columns) {
        maxCards = Math.max(maxCards, column.querySelectorAll('.card').length);
      }
      const anyCard =
        this.tableauEl.querySelector<HTMLElement>('.card') ??
        this.topRowEl.querySelector<HTMLElement>('.card');
      if (!anyCard) return;

      const rect = anyCard.getBoundingClientRect();
      if (rect.height <= 0) return;

      const tableauTop = this.tableauEl.getBoundingClientRect().top;
      const viewportHeight =
        window.visualViewport?.height ?? window.innerHeight;
      const available = viewportHeight - tableauTop - 12;

      const naturalStrip = rect.height * 0.44;
      let strip = naturalStrip;
      if (maxCards > 1) {
        const needed = rect.height + (maxCards - 1) * naturalStrip;
        if (needed > available && available > rect.height) {
          strip = Math.max(15, (available - rect.height) / (maxCards - 1));
        }
      }
      this.tableauEl.style.setProperty('--strip', `${strip.toFixed(1)}px`);
    });
  }

  // ---------- Interaction ----------

  private bindEvents(): void {
    this.boardEl.addEventListener('click', (event) => {
      if (this.suppressClick) {
        this.suppressClick = false;
        return;
      }
      this.handleClick(event.target);
    });

    this.boardEl.addEventListener('pointerdown', (event) =>
      this.handlePointerDown(event),
    );
    window.addEventListener('pointermove', (event) =>
      this.handlePointerMove(event),
    );
    window.addEventListener('pointerup', (event) =>
      this.handlePointerUp(event),
    );
    window.addEventListener('pointercancel', (event) =>
      this.handlePointerUp(event),
    );

    this.undoBtn.addEventListener('click', () => this.undo());
    mustGet<HTMLButtonElement>('btn-new').addEventListener('click', () =>
      this.requestNewGame(),
    );
    this.finishBtn.addEventListener('click', () => this.runAutoFinish());
    this.deadEndOkBtn.addEventListener('click', () =>
      this.hideDeadEndNotice(),
    );

    mustGet<HTMLButtonElement>('btn-menu').addEventListener('click', () => {
      this.menuDialog.showModal();
    });

    mustGet<HTMLButtonElement>('menu-resume').addEventListener('click', () =>
      this.menuDialog.close(),
    );
    mustGet<HTMLButtonElement>('menu-new').addEventListener('click', () => {
      this.menuDialog.close();
      this.requestNewGame();
    });
    mustGet<HTMLButtonElement>('menu-stats').addEventListener('click', () => {
      this.menuDialog.close();
      this.openStats();
    });
    mustGet<HTMLButtonElement>('menu-help').addEventListener('click', () => {
      this.menuDialog.close();
      this.helpDialog.showModal();
    });
    this.hintsBtn.addEventListener('click', () => this.toggleHints());
    mustGet<HTMLButtonElement>('stats-close').addEventListener('click', () =>
      this.statsDialog.close(),
    );
    mustGet<HTMLButtonElement>('help-close').addEventListener('click', () =>
      this.helpDialog.close(),
    );

    mustGet<HTMLButtonElement>('stats-reset').addEventListener('click', () => {
      this.askConfirm(
        'Statistik löschen?',
        'Alle gespeicherten Ergebnisse werden gelöscht.',
        () => {
          this.stats = { ...EMPTY_STATS };
          saveStats(this.stats);
          this.fillStats();
        },
        'Ja, löschen',
      );
    });

    this.confirmOk.addEventListener('click', () => {
      const action = this.pendingConfirm;
      this.pendingConfirm = null;
      this.confirmDialog.close();
      action?.();
    });
    mustGet<HTMLButtonElement>('confirm-cancel').addEventListener('click', () => {
      this.pendingConfirm = null;
      this.confirmDialog.close();
    });
    this.confirmDialog.addEventListener('close', () => {
      this.pendingConfirm = null;
    });

    mustGet<HTMLButtonElement>('win-new').addEventListener('click', () => {
      this.winDialog.close();
      this.dealNew();
    });

    for (const dialog of [
      this.menuDialog,
      this.statsDialog,
      this.helpDialog,
    ]) {
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close();
      });
    }

    this.installBtn.addEventListener('click', async () => {
      const event = this.installEvent;
      if (!event) return;
      this.installEvent = null;
      this.menuDialog.close();
      this.installBtn.hidden = true;
      await event.prompt();
    });
  }

  private setupInstallPrompt(): void {
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      this.installEvent = event as InstallPromptEvent;
      this.installBtn.hidden = false;
    });
    if (window.matchMedia('(display-mode: standalone)').matches) {
      this.installBtn.hidden = true;
    }
  }

  private handleClick(target: EventTarget | null): void {
    if (this.finishing) return;
    const cardEl =
      target instanceof HTMLElement
        ? target.closest<HTMLElement>('.card')
        : null;
    const ref =
      cardEl && !cardEl.classList.contains('back') ? parseCard(cardEl) : null;

    if (!ref) {
      this.lastTap = null;
      this.handleTap(target);
      return;
    }

    const key = `${ref.source.type}:${
      ref.source.type === 'waste' ? 'waste' : ref.source.index
    }:${ref.cardIndex}`;
    const now = performance.now();

    if (
      this.settings.hints &&
      this.lastTap?.key === key &&
      now - this.lastTap.at <= 400
    ) {
      this.lastTap = null;
      if (this.autoPlace(ref)) return;
      if (!this.selection && cardEl) this.trySelect(cardEl);
      return;
    }

    this.lastTap = { key, at: now };
    this.handleTap(target);
  }

  private autoPlace(ref: CardRef): boolean {
    const foundationIndex = findFoundationIndex(
      this.game.state,
      ref.source,
      ref.cardIndex,
    );
    if (foundationIndex !== null) {
      this.performMove(ref.source, ref.cardIndex, {
        type: 'foundation',
        index: foundationIndex,
      });
      return true;
    }

    if (ref.source.type === 'foundation') return false;

    const tableauIndex = findUniqueTableauIndex(
      this.game.state,
      ref.source,
      ref.cardIndex,
    );
    if (tableauIndex === null) return false;
    this.performMove(ref.source, ref.cardIndex, {
      type: 'tableau',
      index: tableauIndex,
    });
    return true;
  }

  private handleTap(target: EventTarget | null): void {
    if (this.finishing || !(target instanceof HTMLElement)) return;

    if (target.closest('[data-stock]')) {
      this.selection = null;
      const stockCard = this.topRowEl.querySelector<HTMLElement>(
        '[data-stock] .card',
      );
      const fromRect = stockCard?.getBoundingClientRect() ?? null;
      const drewFromStock = this.game.state.stock.length > 0;
      if (this.game.draw()) {
        this.afterAction();
        if (drewFromStock && fromRect) {
          this.animateMove({ type: 'waste' }, [fromRect]);
        }
      } else {
        this.render();
      }
      return;
    }

    const cardEl = target.closest<HTMLElement>('.card');
    const dropEl = target.closest<HTMLElement>('[data-drop]');

    if (this.selection) {
      if (cardEl) {
        const ref = parseCard(cardEl);
        if (ref && this.isSelected(ref.source, ref.cardIndex)) {
          this.selection = null;
          this.render();
          return;
        }
      }
      if (dropEl) {
        const destination = parseDrop(dropEl);
        if (
          destination &&
          canMove(
            this.game.state,
            this.selection.source,
            this.selection.cardIndex,
            destination,
          )
        ) {
          this.performMove(
            this.selection.source,
            this.selection.cardIndex,
            destination,
          );
          return;
        }
      }
      if (cardEl && this.trySelect(cardEl)) return;
      this.selection = null;
      this.render();
      return;
    }

    if (cardEl) this.trySelect(cardEl);
  }

  private trySelect(cardEl: HTMLElement): boolean {
    const ref = parseCard(cardEl);
    if (!ref) return false;
    if (!getMovingCards(this.game.state, ref.source, ref.cardIndex)) {
      return false;
    }
    this.selection = ref;
    this.render();
    return true;
  }

  private findCardElement(
    source: Source,
    cardIndex: number,
  ): HTMLElement | null {
    if (source.type === 'tableau') {
      return this.tableauEl.querySelector<HTMLElement>(
        `.column:nth-child(${source.index + 1}) > .card[data-card-index="${cardIndex}"]`,
      );
    }
    if (source.type === 'waste') {
      return this.topRowEl.querySelector<HTMLElement>(
        '[data-waste] > .card',
      );
    }
    return this.topRowEl.querySelector<HTMLElement>(
      `.foundations .slot[data-drop="foundation:${source.index}"] > .card`,
    );
  }

  /** Rects of every card that would move, measured before the move. */
  private captureMoveRects(source: Source, cardIndex: number): DOMRect[] {
    const moving = getMovingCards(this.game.state, source, cardIndex);
    if (!moving || moving.length === 0) return [];

    const rects: DOMRect[] = [];
    for (let offset = 0; offset < moving.length; offset++) {
      const element = this.findCardElement(source, cardIndex + offset);
      if (!element) return [];
      rects.push(element.getBoundingClientRect());
    }
    return rects;
  }

  private destinationCards(
    target: Destination | { type: 'waste' },
    count: number,
  ): HTMLElement[] {
    if (target.type === 'waste') {
      const card = this.topRowEl.querySelector<HTMLElement>(
        '[data-waste] > .card',
      );
      return card ? [card] : [];
    }
    if (target.type === 'foundation') {
      const card = this.topRowEl.querySelector<HTMLElement>(
        `.foundations .slot[data-drop="foundation:${target.index}"] > .card`,
      );
      return card ? [card] : [];
    }
    const column = this.tableauEl.querySelector<HTMLElement>(
      `.column:nth-child(${target.index + 1})`,
    );
    if (!column) return [];
    const cards = Array.from(
      column.querySelectorAll<HTMLElement>(':scope > .card'),
    );
    return cards.slice(Math.max(0, cards.length - count));
  }

  private animateMove(
    target: Destination | { type: 'waste' },
    fromRects: DOMRect[],
    foundationGhost: HTMLElement | null = null,
  ): void {
    if (fromRects.length === 0) return;
    if (
      typeof Element.prototype.animate !== 'function' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    // Erst nach dem finalen Layout messen, damit die Kartenabstände stimmen.
    window.requestAnimationFrame(() => {
      const cards = this.destinationCards(target, fromRects.length);
      if (cards.length !== fromRects.length) return;

      // Die vorherige oberste Karte eines As-Stapels bleibt während des Flugs
      // sichtbar, damit der Stapel nicht kurz leer wirkt.
      if (foundationGhost && target.type === 'foundation' && cards[0]) {
        foundationGhost.classList.add('card-ghost');
        foundationGhost.classList.remove('selected');
        foundationGhost.setAttribute('aria-hidden', 'true');
        cards[0].parentElement?.insertBefore(foundationGhost, cards[0]);
      }

      cards.forEach((card, index) => {
        this.flyCard(card, fromRects[index], index === 0 ? foundationGhost : null);
      });
    });
  }

  private flyCard(
    card: HTMLElement,
    fromRect: DOMRect,
    foundationGhost: HTMLElement | null = null,
  ): void {
    const toRect = card.getBoundingClientRect();
    const dx = Math.round(fromRect.left - toRect.left);
    const dy = Math.round(fromRect.top - toRect.top);
    if (dx === 0 && dy === 0) {
      foundationGhost?.remove();
      return;
    }

    card.classList.add('card-fly');
    const animation = card.animate(
      [
        { transform: `translate3d(${dx}px, ${dy}px, 0)` },
        { transform: 'translate3d(0, 0, 0)' },
      ],
      {
        duration: 300,
        easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)',
        fill: 'both',
      },
    );

    const cleanup = () => {
      card.classList.remove('card-fly');
      animation.cancel();
      foundationGhost?.remove();
    };
    animation.addEventListener('finish', cleanup, { once: true });
  }

  private performMove(
    source: Source,
    cardIndex: number,
    destination: Destination,
    animate = true,
  ): void {
    const fromRects = animate ? this.captureMoveRects(source, cardIndex) : [];
    const foundationGhost = animate
      ? this.captureFoundationGhost(destination)
      : null;

    if (this.game.move(source, cardIndex, destination)) {
      this.selection = null;
      this.deadEndDismissed = false;
      this.afterAction();
      this.animateMove(destination, fromRects, foundationGhost);
    } else {
      this.render();
    }
  }

  /**
   * Clones the card that is currently visible on a foundation pile. It stays
   * below the flying card during the animation, so the pile does not look
   * empty while the top card is still on its way.
   */
  private captureFoundationGhost(destination: Destination): HTMLElement | null {
    if (destination.type !== 'foundation') return null;
    if (this.game.state.foundations[destination.index].length === 0) return null;
    const top = this.topRowEl.querySelector<HTMLElement>(
      `.foundations .slot[data-drop="foundation:${destination.index}"] > .card`,
    );
    return top ? (top.cloneNode(true) as HTMLElement) : null;
  }

  // ---------- Drag & drop ----------

  private handlePointerDown(event: PointerEvent): void {
    if (this.finishing || event.button !== 0) return;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const cardEl = target.closest<HTMLElement>('.card');
    if (!cardEl || cardEl.classList.contains('back')) return;

    const ref = parseCard(cardEl);
    if (!ref) return;
    if (!getMovingCards(this.game.state, ref.source, ref.cardIndex)) return;

    this.drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      source: ref.source,
      cardIndex: ref.cardIndex,
      cardEl,
      active: false,
      ghost: null,
      startLeft: 0,
      startTop: 0,
      legal: new Set<string>(),
      hover: null,
    };
  }

  private handlePointerMove(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointerId) return;

    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;

    if (!drag.active) {
      if (Math.hypot(dx, dy) < 9) return;
      this.activateDrag(dx, dy);
    }

    event.preventDefault();
    this.positionGhost(dx, dy);
    this.updateHover(event.clientX, event.clientY);
  }

  private activateDrag(dx: number, dy: number): void {
    const drag = this.drag;
    if (!drag) return;

    this.selection = null;
    this.lastTap = null;
    drag.active = true;
    this.boardEl
      .querySelectorAll('.can-drop, .drop-hover')
      .forEach((element) => element.classList.remove('can-drop', 'drop-hover'));

    let cardEls: HTMLElement[] = [];
    if (drag.source.type === 'tableau') {
      const columnEl = drag.cardEl.closest<HTMLElement>('.column');
      if (columnEl) {
        cardEls = Array.from(
          columnEl.querySelectorAll<HTMLElement>(':scope > .card'),
        ).slice(drag.cardIndex);
      }
    } else {
      cardEls = [drag.cardEl];
    }
    if (cardEls.length === 0) {
      drag.active = false;
      return;
    }

    const rect = cardEls[0].getBoundingClientRect();
    drag.startLeft = rect.left;
    drag.startTop = rect.top;

    const ghost = el('div', 'drag-ghost');
    ghost.style.width = `${rect.width}px`;
    const strip =
      parseFloat(
        getComputedStyle(this.tableauEl).getPropertyValue('--strip'),
      ) || rect.height * 0.44;

    cardEls.forEach((cardEl, index) => {
      cardEl.classList.add('drag-source');
      const clone = cardEl.cloneNode(true) as HTMLElement;
      clone.classList.remove('selected', 'drag-source');
      clone.style.position = 'absolute';
      clone.style.left = '0';
      clone.style.top = `${index * strip}px`;
      clone.style.width = '100%';
      clone.style.margin = '0';
      ghost.append(clone);
    });
    ghost.style.height = `${rect.height + (cardEls.length - 1) * strip}px`;
    this.dragLayer.append(ghost);
    drag.ghost = ghost;

    for (let index = 0; index < 7; index++) {
      const destination: Destination = { type: 'tableau', index };
      if (canMove(this.game.state, drag.source, drag.cardIndex, destination)) {
        if (this.settings.hints) {
          const target = this.tableauEl.querySelectorAll<HTMLElement>('.column')[
            index
          ];
          if (target) {
            this.resolveDropDisplay(target).classList.add('can-drop');
          }
        }
        drag.legal.add(dropKey(destination));
      }
    }
    for (let index = 0; index < 4; index++) {
      const destination: Destination = { type: 'foundation', index };
      if (canMove(this.game.state, drag.source, drag.cardIndex, destination)) {
        if (this.settings.hints) {
          const target = this.topRowEl.querySelector<HTMLElement>(
            `[data-drop="foundation:${index}"]`,
          );
          target?.classList.add('can-drop');
        }
        drag.legal.add(dropKey(destination));
      }
    }

    this.positionGhost(dx, dy);
  }

  private positionGhost(dx: number, dy: number): void {
    const drag = this.drag;
    if (!drag?.ghost) return;
    drag.ghost.style.transform = `translate3d(${drag.startLeft + dx}px, ${
      drag.startTop + dy
    }px, 0)`;
  }

  private updateHover(x: number, y: number): void {
    const drag = this.drag;
    if (!drag?.active || !this.settings.hints) return;

    const under = document.elementFromPoint(x, y);
    const dropEl =
      under instanceof HTMLElement
        ? under.closest<HTMLElement>('[data-drop]')
        : null;
    const display = dropEl ? this.resolveDropDisplay(dropEl) : null;

    if (drag.hover && drag.hover !== display) {
      drag.hover.classList.remove('drop-hover');
      drag.hover = null;
    }
    if (dropEl && display) {
      const destination = parseDrop(dropEl);
      if (destination && drag.legal.has(dropKey(destination))) {
        display.classList.add('drop-hover');
        drag.hover = display;
      }
    }
  }

  private handlePointerUp(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    this.drag = null;

    if (!drag.active) return;

    this.suppressClick = true;
    window.setTimeout(() => {
      this.suppressClick = false;
    }, 180);

    const under = document.elementFromPoint(event.clientX, event.clientY);
    const dropEl =
      under instanceof HTMLElement
        ? under.closest<HTMLElement>('[data-drop]')
        : null;
    const destination = dropEl ? parseDrop(dropEl) : null;

    this.cleanupDrag(drag);

    if (
      destination &&
      canMove(this.game.state, drag.source, drag.cardIndex, destination)
    ) {
      this.performMove(drag.source, drag.cardIndex, destination, false);
    } else {
      this.render();
    }
  }

  private cleanupDrag(drag: DragState): void {
    drag.ghost?.remove();
    drag.hover?.classList.remove('drop-hover');
    this.dragLayer.replaceChildren();
    this.tableauEl
      .querySelectorAll('.can-drop, .drop-hover')
      .forEach((element) => element.classList.remove('can-drop', 'drop-hover'));
    this.topRowEl
      .querySelectorAll('.can-drop, .drop-hover')
      .forEach((element) => element.classList.remove('can-drop', 'drop-hover'));
  }

  // ---------- Dialogs ----------

  private askConfirm(
    title: string,
    text: string,
    action: () => void,
    okLabel: string,
  ): void {
    this.confirmTitle.textContent = title;
    this.confirmText.textContent = text;
    this.confirmOk.textContent = okLabel;
    this.pendingConfirm = action;
    this.confirmDialog.showModal();
  }

  private openStats(): void {
    this.fillStats();
    this.statsDialog.showModal();
  }

  private fillStats(): void {
    const rows: Array<[string, string]> = [
      ['Gespielte Spiele', String(this.stats.played)],
      ['Gewonnen', String(this.stats.won)],
      ['Siegquote', `${winRate(this.stats)} %`],
      [
        'Bestzeit',
        this.stats.bestTimeMs === null
          ? '–'
          : formatDuration(this.stats.bestTimeMs),
      ],
      ['Aktuelle Serie', String(this.stats.currentStreak)],
      ['Beste Serie', String(this.stats.bestStreak)],
    ];

    this.statsGrid.replaceChildren();
    for (const [label, value] of rows) {
      const dt = el('dt');
      dt.textContent = label;
      const dd = el('dd');
      dd.textContent = value;
      this.statsGrid.append(dt, dd);
    }
  }
}

// The loading screen's split-flap board, as rules. The board is a fixed row
// of cells (an airport departure board in miniature); these decide what each
// cell shows and how long it clatters before settling. Pure, so the timing
// lives in the component and the words are testable here.

/** Cells across the board. "CLEAR PROP" is ten, which is where it comes from. */
export const BOARD_WIDTH = 10;

/** The letters a cell flips through on its way to the one it's settling on. */
export const FLAP_CHARS = "ABCDEFGHIJKLMNOPRSTVY0123789";

/** One line, upper-cased and centred in `width` cells (odd space goes right). */
export function centerLine(line: string, width = BOARD_WIDTH): string {
  const text = line.trim().toUpperCase().slice(0, width);
  const left = Math.floor((width - text.length) / 2);
  return " ".repeat(left) + text + " ".repeat(width - text.length - left);
}

/**
 * Any text as board lines: words wrapped greedily to `width`, each line
 * centred. A word longer than the board is cut across lines rather than
 * dropped — a board missing half a name is worse than one that breaks it.
 */
export function boardLines(text: string, width = BOARD_WIDTH): string[] {
  const lines: string[] = [];
  let current = "";
  const push = () => {
    if (current) lines.push(centerLine(current, width));
    current = "";
  };
  for (const raw of text.trim().split(/\s+/).filter(Boolean)) {
    let word = raw;
    while (word.length > width) {
      push();
      lines.push(centerLine(word.slice(0, width), width));
      word = word.slice(width);
    }
    if (!word) continue;
    if (current && current.length + 1 + word.length > width) push();
    current = current ? `${current} ${word}` : word;
  }
  push();
  return lines;
}

/** Which cells differ between two lines of the same board. */
export function changedCells(from: string, to: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < to.length; i++) if (from[i] !== to[i]) out.push(i);
  return out;
}

/**
 * How many throwaway letters a cell shows before its real one. Rising left to
 * right, so a new line settles in reading order, the way the real boards do.
 */
export function scrambleSteps(cell: number): number {
  return 3 + cell;
}

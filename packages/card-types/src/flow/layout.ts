import type { FlowBox, FlowLink } from './schema.js';

/** Ways out of the box at `index`, with the default filled in. */
export function flowLinks(boxes: readonly FlowBox[], index: number): FlowLink[] {
  const box = boxes[index];
  if (!box || box.loose) return [];
  if (box.next) return box.next;
  const following = boxes.slice(index + 1).find((b) => !b.loose);
  return following ? [{ to: following.id }] : [];
}

export interface FlowCell {
  id: string;
  /** From the top, 0-based. */
  row: number;
  /** From the left, 0-based. */
  lane: number;
  /** Nothing else is in this row and no way passes it, so the box may take the whole width. */
  wide: boolean;
}

export interface FlowEdge {
  from: string;
  to: string;
  label: string;
}

export interface FlowLayout {
  /** In the order of the boxes, without loose ones. */
  cells: FlowCell[];
  /** Ways that lead down; they are drawn as arrows. */
  edges: FlowEdge[];
  /** Ways to a box at the same place in the list or earlier; they are told in words. */
  back: FlowEdge[];
  rows: number;
  lanes: number;
}

/**
 * Rows and lanes of a flow chart. A box stands below everything that leads to it, the first way
 * out stays in its lane and further ways open new lanes to the right. Only ways to later boxes
 * count for that, so a loop never moves anything. Ways to unknown boxes are left out, and so are
 * boxes that stand beside the flow.
 */
export function layoutFlow(all: readonly FlowBox[]): FlowLayout {
  const boxes = all.filter((b) => !b.loose);
  const indexOf = new Map(boxes.map((b, i) => [b.id, i]));
  const edges: FlowEdge[] = [];
  const back: FlowEdge[] = [];
  const row = boxes.map(() => 0);
  const incoming = boxes.map((): number[] => []);
  const outgoing = boxes.map((): number[] => []);
  boxes.forEach((box, i) => {
    for (const link of flowLinks(boxes, i)) {
      const target = indexOf.get(link.to);
      if (target === undefined) continue;
      const label = link.label?.trim() ?? '';
      const same = [...edges, ...back].find((e) => e.from === box.id && e.to === link.to);
      if (same) {
        // Two ways to the same box are one arrow with both labels.
        same.label = [same.label, label].filter(Boolean).join(' / ');
        continue;
      }
      const edge = { from: box.id, to: link.to, label };
      if (target <= i) {
        back.push(edge);
        continue;
      }
      edges.push(edge);
      incoming[target]!.push(i);
      outgoing[i]!.push(target);
      // Sources come first in the list, so their row is final by now.
      row[target] = Math.max(row[target]!, row[i]! + 1);
    }
  });

  const lane = boxes.map(() => 0);
  const taken = new Set<string>();
  const order = boxes.map((_, i) => i).sort((a, b) => row[a]! - row[b]! || a - b);
  for (const i of order) {
    // Where ways meet again the leftmost one goes on; a further way starts right of the first.
    const wanted = incoming[i]!.map((from) => lane[from]! + outgoing[from]!.indexOf(i));
    let at = wanted.length > 0 ? Math.min(...wanted) : 0;
    while (taken.has(`${row[i]}:${at}`)) at += 1;
    lane[i] = at;
    taken.add(`${row[i]}:${at}`);
  }

  const inRow = new Map<number, number>();
  for (const r of row) inRow.set(r, (inRow.get(r) ?? 0) + 1);
  const passed = new Set<number>();
  outgoing.forEach((targets, i) => {
    for (const target of targets) for (let r = row[i]! + 1; r < row[target]!; r += 1) passed.add(r);
  });
  return {
    cells: boxes.map((box, i) => ({
      id: box.id,
      row: row[i]!,
      lane: lane[i]!,
      wide: inRow.get(row[i]!) === 1 && !passed.has(row[i]!),
    })),
    edges,
    back,
    rows: boxes.length === 0 ? 0 : Math.max(...row) + 1,
    lanes: boxes.length === 0 ? 0 : Math.max(...lane) + 1,
  };
}

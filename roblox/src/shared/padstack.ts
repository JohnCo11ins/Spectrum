/** Something a controller could be in: how high it draws, and whether it is up. */
export interface PadLayer {
  order: number;
  open: boolean;
}

/** Which one has the controller: the highest that is open, and of two level ones the later. -1 for none. */
export function topLayer(list: readonly PadLayer[]): number {
  let best = -1;
  list.forEach((l, i) => {
    if (l.open && (best < 0 || l.order >= list[best].order)) best = i;
  });
  return best;
}

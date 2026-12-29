/** Dragging the pages of a list into another order. The lists also have buttons for the keyboard. */
import { useState, type DragEvent } from 'react';

export function reorder<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** Returns the properties for each list item. */
export function useSort(move: (from: number, to: number) => void, locked = false) {
  const [from, setFrom] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const reset = () => { setFrom(null); setOver(null); };
  return (i: number) => ({
    draggable: !locked,
    'data-drag': from === null ? undefined : from === i ? 'held' : over === i ? (i > from ? 'after' : 'before') : undefined,
    onDragStart: (e: DragEvent) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i + 1)); setFrom(i); },
    onDragOver: (e: DragEvent) => {
      if (from === null) return; // a file or something else from outside the list
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (over !== i) setOver(i);
    },
    onDrop: (e: DragEvent) => {
      if (from === null) return;
      e.preventDefault();
      if (from !== i) move(from, i);
      reset();
    },
    onDragEnd: reset,
  });
}

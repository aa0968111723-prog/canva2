const listeners = new Set<() => void>();

export function subscribeCanvasPaint(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function requestCanvasPaint() {
  for (const fn of listeners) fn();
}

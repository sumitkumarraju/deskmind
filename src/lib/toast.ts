// Toast store. Pure module state, no React and no timers: auto-dismiss lives in
// <Toaster> so it can pause on hover and while the tab is hidden.

export type ToastTone = 'default' | 'error';
export type ToastAction = { label: string; onClick: () => void };
export type ToastItem = { id: number; text: string; tone: ToastTone; action?: ToastAction; duration: number };

const MAX_TOASTS = 3;
const DEFAULT_MS = 4000;
const ACTION_MS = 6000;

let items: readonly ToastItem[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) l();
}

export function toast(t: { text: string; tone?: ToastTone; action?: ToastAction; duration?: number }): number {
  const id = nextId++;
  const item: ToastItem = {
    id,
    text: t.text,
    tone: t.tone ?? 'default',
    duration: t.duration ?? (t.action ? ACTION_MS : DEFAULT_MS),
  };
  if (t.action) item.action = t.action;
  items = [item, ...items].slice(0, MAX_TOASTS);
  emit();
  return id;
}

export function dismissToast(id: number): void {
  if (!items.some((t) => t.id === id)) return;
  items = items.filter((t) => t.id !== id);
  emit();
}

export function getToasts(): readonly ToastItem[] {
  return items;
}

export function subscribeToasts(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

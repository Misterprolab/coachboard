import { create } from "zustand";

// Toast di conferma uniformi ("Salvato ✓"): un solo punto da cui mostrarli,
// un solo componente che li disegna (components/Toast.tsx, montato nel layout).
// Supporta un'azione opzionale (es. "Annulla"): in quel caso resta visibile
// più a lungo per dare il tempo di toccarla.
export type ToastAction = { label: string; onPress: () => void };

type ToastState = {
  message: string | null;
  action: ToastAction | null;
  toastId: number;
  show: (message: string, action?: ToastAction) => void;
  hide: () => void;
};

let hideTimer: ReturnType<typeof setTimeout> | null = null;

export const useToastStore = create<ToastState>((set) => ({
  message: null,
  action: null,
  toastId: 0,
  show: (message: string, action?: ToastAction) => {
    if (hideTimer) clearTimeout(hideTimer);
    set((s) => ({ message, action: action ?? null, toastId: s.toastId + 1 }));
    hideTimer = setTimeout(() => set({ message: null, action: null }), action ? 5500 : 2600);
  },
  hide: () => {
    if (hideTimer) clearTimeout(hideTimer);
    set({ message: null, action: null });
  },
}));

// Scorciatoia per usarlo anche fuori dai componenti React (mutation, handler).
export function showToast(message: string, action?: ToastAction) {
  useToastStore.getState().show(message, action);
}

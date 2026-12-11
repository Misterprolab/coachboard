import { create } from "zustand";

// Toast di conferma uniformi ("Salvato ✓"): un solo punto da cui mostrarli,
// un solo componente che li disegna (components/Toast.tsx, montato nel layout).
type ToastState = {
  message: string | null;
  toastId: number;
  show: (message: string) => void;
  hide: () => void;
};

let hideTimer: ReturnType<typeof setTimeout> | null = null;

export const useToastStore = create<ToastState>((set) => ({
  message: null,
  toastId: 0,
  show: (message: string) => {
    if (hideTimer) clearTimeout(hideTimer);
    set((s) => ({ message, toastId: s.toastId + 1 }));
    hideTimer = setTimeout(() => set({ message: null }), 2600);
  },
  hide: () => {
    if (hideTimer) clearTimeout(hideTimer);
    set({ message: null });
  },
}));

// Scorciatoia per usarlo anche fuori dai componenti React (mutation, handler).
export function showToast(message: string) {
  useToastStore.getState().show(message);
}

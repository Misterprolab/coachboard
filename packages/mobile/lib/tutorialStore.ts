/**
 * Apertura manuale del tutorial di primo accesso ("Rivedi il tutorial").
 * Il tour automatico (primo accesso) è gestito dal layout leggendo lo
 * stato server; questo store serve solo alla revisione volontaria dalle
 * impostazioni, che non tocca il flag tutorialSeenAt.
 */
import { create } from "zustand";

type TutorialStore = {
  replayOpen: boolean;
  openReplay: () => void;
  closeReplay: () => void;
};

export const useTutorialStore = create<TutorialStore>((set) => ({
  replayOpen: false,
  openReplay: () => set({ replayOpen: true }),
  closeReplay: () => set({ replayOpen: false }),
}));

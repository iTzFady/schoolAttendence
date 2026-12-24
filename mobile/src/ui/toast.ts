import { create } from "zustand";
import { newId } from "../ids";

export type ToastTone = "info" | "success" | "error";

export interface ToastItem {
  id: string;
  message: string;
  tone: ToastTone;
}

interface ToastState {
  items: ToastItem[];
  push: (message: string, tone?: ToastTone) => void;
  dismiss: (id: string) => void;
}

export const useToastStore = create<ToastState>((set) => ({
  items: [],
  push: (message, tone = "info") => {
    const id = newId();
    set((state) => ({
      items: [...state.items.slice(-2), { id, message, tone }],
    }));
    setTimeout(() => {
      set((state) => ({ items: state.items.filter((t) => t.id !== id) }));
    }, 3200);
  },
  dismiss: (id) =>
    set((state) => ({ items: state.items.filter((t) => t.id !== id) })),
}));

export function showToast(message: string, tone: ToastTone = "info"): void {
  useToastStore.getState().push(message, tone);
}

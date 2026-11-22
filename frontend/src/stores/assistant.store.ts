import { create } from 'zustand';
import { useAuthStore } from './auth.store';

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
}

interface AssistantState {
  open: boolean;
  messages: AssistantMessage[];
  setOpen: (open: boolean) => void;
  addMessage: (message: AssistantMessage) => void;
  removeMessage: (id: string) => void;
  reset: () => void;
}

/** Lives in memory only, so the conversation survives navigation but not a reload or sign-out. */
export const useAssistantStore = create<AssistantState>((set) => ({
  open: false,
  messages: [],
  setOpen: (open) => set({ open }),
  addMessage: (message) => set((state) => ({ messages: [...state.messages, message] })),
  removeMessage: (id) =>
    set((state) => ({
      messages: state.messages.filter((message) => message.id !== id),
    })),
  reset: () => set({ open: false, messages: [] }),
}));

// Never show one user's conversation to the next person who signs in on this tab.
useAuthStore.subscribe((state, previous) => {
  if (state.user?.id !== previous.user?.id) useAssistantStore.getState().reset();
});

import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface WrappedRequest {
  period: 'month' | 'year';
  year: number;
  /** 0-based month (0 = January .. 11 = December) when period === 'month' */
  month?: number;
  label: string;
  isPreview?: boolean;
}

export interface AppNotification {
  id: string;
  kind: 'wrapped' | 'update' | 'info';
  title: string;
  body: string;
  createdAt: string;
  read: boolean;
  wrapped?: WrappedRequest;
  updateVersion?: string;
}

interface NotificationsState {
  items: AppNotification[];
  seenWrappedKeys: string[];
  activeWrapped: WrappedRequest | null;

  push: (item: Omit<AppNotification, 'createdAt' | 'read'>) => boolean;
  markRead: (id: string) => void;
  markAllRead: () => void;
  remove: (id: string) => void;
  clear: () => void;
  hasSeenWrapped: (key: string) => boolean;
  markWrappedSeen: (key: string) => void;
  openWrapped: (req: WrappedRequest) => void;
  closeWrapped: () => void;
}

export const useNotifications = create<NotificationsState>()(
  persist(
    (set, get) => ({
      items: [],
      seenWrappedKeys: [],
      activeWrapped: null,

      push: (item) => {
        if (get().items.some((x) => x.id === item.id)) return false;
        const next: AppNotification = {
          ...item,
          createdAt: new Date().toISOString(),
          read: false,
        };
        set({ items: [next, ...get().items].slice(0, 30) });
        return true;
      },
      markRead: (id) =>
        set({
          items: get().items.map((x) => (x.id === id ? { ...x, read: true } : x)),
        }),
      markAllRead: () =>
        set({
          items: get().items.map((x) => ({ ...x, read: true })),
        }),
      remove: (id) => set({ items: get().items.filter((x) => x.id !== id) }),
      clear: () => set({ items: [] }),
      hasSeenWrapped: (key) => get().seenWrappedKeys.includes(key),
      markWrappedSeen: (key) => {
        if (get().seenWrappedKeys.includes(key)) return;
        set({ seenWrappedKeys: [...get().seenWrappedKeys, key].slice(-48) });
      },
      openWrapped: (req) => set({ activeWrapped: req }),
      closeWrapped: () => set({ activeWrapped: null }),
    }),
    {
      name: 'larpify.notifications',
      version: 1,
      partialize: (s) => ({
        items: s.items,
        seenWrappedKeys: s.seenWrappedKeys,
      }),
    },
  ),
);

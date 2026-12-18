import { create } from 'zustand';
import type { ConflictItem } from '../lib/db';

export type SyncStateName = 'idle' | 'syncing' | 'offline' | 'error' | 'local';

interface SyncUiState {
  state: SyncStateName;
  lastSyncedAt: string | null;
  pending: number;
  error: string | null;
  conflicts: ConflictItem[];
  set: (patch: Partial<Omit<SyncUiState, 'set'>>) => void;
}

export const useSyncStore = create<SyncUiState>((set) => ({
  state: 'idle',
  lastSyncedAt: null,
  pending: 0,
  error: null,
  conflicts: [],
  set: (patch) => set(patch),
}));

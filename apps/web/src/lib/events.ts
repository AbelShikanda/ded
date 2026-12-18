import type { SyncableEntityName } from '@ded/shared';

export type ChangeEntity = SyncableEntityName | 'notifications' | 'files' | '*';
type Listener = (evt: { ownerId: string; entities: ChangeEntity[] }) => void;
const listeners = new Set<Listener>();

export function subscribeData(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function emitDataChange(ownerId: string, entities: ChangeEntity[]): void {
  for (const l of [...listeners]) {
    try { l({ ownerId, entities }); } catch (err) { console.error('data listener failed', err); }
  }
}

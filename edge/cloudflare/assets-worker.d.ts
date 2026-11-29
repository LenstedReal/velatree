// assets-worker.js için tür bildirimi (yalnızca testler kullanır; Worker paketine girmez).
export function wake(site: string, tries?: number, waitMs?: number): Promise<boolean>;
export function notifyUnlock(site: string, secret: string, opts?: { waitMs?: number; wakeTries?: number; wakeWaitMs?: number }): Promise<number>;
declare const worker: {
  fetch(request: Request, env: Record<string, string>, ctx: { waitUntil(p: Promise<unknown>): void }): Promise<Response>;
  scheduled(event: { cron: string }, env: Record<string, string>, ctx: { waitUntil(p: Promise<unknown>): void }): Promise<void>;
};
export default worker;

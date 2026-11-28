import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScreenAwake } from './screenAwake';
class Lock extends EventTarget {
    released = false;
    release = vi.fn(async () => { this.released = true; this.dispatchEvent(new Event('release')); });
}
let page: EventTarget, visibility: string, request: ReturnType<typeof vi.fn>, locks: Lock[];
beforeEach(() => {
    visibility = 'visible'; page = new EventTarget(); locks = [];
    Object.defineProperty(page, 'visibilityState', { get: () => visibility });
    request = vi.fn(async () => { const lock = new Lock(); locks.push(lock); return lock; });
    vi.stubGlobal('document', page);
    vi.stubGlobal('navigator', { wakeLock: { request } });
});
afterEach(() => vi.unstubAllGlobals());
describe('screen wake lock session ownership', () => {
    it('requests only one screen lock and releases it on stop', async () => {
        const status = vi.fn(), awake = new ScreenAwake(status);
        await awake.start(); await awake.start();
        expect(request).toHaveBeenCalledTimes(1); expect(request).toHaveBeenCalledWith('screen'); expect(status).toHaveBeenLastCalledWith('active');
        awake.stop(); expect(locks[0].release).toHaveBeenCalledOnce(); expect(status).toHaveBeenLastCalledWith('inactive');
    });
    it('reacquires an auto-released lock only when visible and still running', async () => {
        const awake = new ScreenAwake(vi.fn()); await awake.start();
        visibility = 'hidden'; await locks[0].release();
        page.dispatchEvent(new Event('visibilitychange')); expect(request).toHaveBeenCalledTimes(1);
        visibility = 'visible'; page.dispatchEvent(new Event('visibilitychange')); await Promise.resolve();
        expect(request).toHaveBeenCalledTimes(2);
        awake.stop(); page.dispatchEvent(new Event('visibilitychange')); expect(request).toHaveBeenCalledTimes(2);
    });
    it('releases late requests after stop instead of retaining a leaked lock', async () => {
        let resolve!: (lock: Lock) => void;
        request.mockImplementation(() => new Promise<Lock>(done => resolve = done));
        const status = vi.fn(), awake = new ScreenAwake(status), pending = awake.start();
        awake.stop(); const lock = new Lock(); resolve(lock); await pending;
        expect(lock.release).toHaveBeenCalledOnce(); expect(status).not.toHaveBeenCalledWith('active');
    });
    it('treats unavailable or denied wake locks as a status rather than a capture error', async () => {
        const status = vi.fn(), awake = new ScreenAwake(status);
        request.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'));
        await awake.start(); expect(status).toHaveBeenLastCalledWith('unavailable'); awake.stop();
        vi.stubGlobal('navigator', {});
        await awake.start(); expect(status).toHaveBeenLastCalledWith('unavailable'); awake.stop();
    });
});

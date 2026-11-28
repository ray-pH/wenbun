export type AwakeStatus = 'inactive' | 'active' | 'unavailable';

/** A screen-wake lease owned only by an active live-microphone session. */
export class ScreenAwake {
    private active = false;
    private pending = false;
    private generation = 0;
    private sentinel?: WakeLockSentinel;
    constructor(private changed: (status: AwakeStatus) => void) {}
    private visibility = () => { if (document.visibilityState === 'visible') void this.acquire(); };
    async start() {
        if (this.active) return;
        this.active = true; this.generation++;
        document.addEventListener('visibilitychange', this.visibility);
        await this.acquire();
    }
    private async acquire() {
        if (!this.active || this.pending || this.sentinel || document.visibilityState !== 'visible') return;
        if (!navigator.wakeLock?.request) { this.changed('unavailable'); return; }
        const generation = this.generation;
        this.pending = true;
        try {
            const lock = await navigator.wakeLock.request('screen');
            if (!this.active || generation !== this.generation) { await lock.release(); return; }
            this.sentinel = lock;
            this.changed('active');
            lock.addEventListener('release', () => {
                if (this.sentinel !== lock) return;
                this.sentinel = undefined;
                this.changed(this.active && document.visibilityState === 'visible' ? 'unavailable' : 'inactive');
            });
        } catch { if (this.active && generation === this.generation) this.changed('unavailable'); }
        finally { if (generation === this.generation) this.pending = false; }
    }
    stop() {
        this.active = false; this.generation++; this.pending = false;
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.visibility);
        const lock = this.sentinel; this.sentinel = undefined;
        if (lock) void lock.release().catch(() => {});
        this.changed('inactive');
    }
}

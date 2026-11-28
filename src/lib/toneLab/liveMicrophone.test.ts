import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LiveMicrophone } from './liveMicrophone';
let contexts: any[], captures: any[], workers: any[], track: any, stream: any, media: any;
const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
beforeEach(() => {
    vi.useFakeTimers(); contexts = []; captures = []; workers = [];
    track = { stop: vi.fn(), onended: null };
    stream = { getTracks: () => [track], getAudioTracks: () => [track] };
    media = vi.fn(async () => stream);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: media } });
    vi.stubGlobal('AudioContext', class {
        sampleRate = 8000; state = 'running'; destination = {};
        audioWorklet = { addModule: vi.fn(async () => {}) };
        gain = { ...node(), gain: { value: 1 } };
        resume = vi.fn(async () => {}); close = vi.fn(async () => { this.state = 'closed'; });
        createMediaStreamSource = vi.fn(node); createGain = () => this.gain;
        constructor() { contexts.push(this); }
    });
    vi.stubGlobal('AudioWorkletNode', class {
        connect = vi.fn(); disconnect = vi.fn();
        port = { onmessage: null as any, close: vi.fn() };
        constructor() { captures.push(this); }
    });
    vi.stubGlobal('Worker', class {
        onmessage: any; onerror: any; postMessage = vi.fn(); terminate = vi.fn();
        constructor() { workers.push(this); }
    });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
describe('live microphone ownership and backpressure', () => {
    it('mutes monitoring, limits worker jobs to one, and releases all resources on stop', async () => {
        const mic = new LiveMicrophone(), update = vi.fn();
        await mic.start('/capture.js', update, vi.fn());
        expect(contexts[0].gain.gain.value).toBe(0);
        captures[0].port.onmessage({ data: new Float32Array(1600) });
        await vi.advanceTimersByTimeAsync(2000);
        expect(workers[0].postMessage).toHaveBeenCalledTimes(1);
        workers[0].onmessage({ data: { analysis: {} } }); expect(update).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(250); expect(workers[0].postMessage).toHaveBeenCalledTimes(2);
        mic.stop();
        expect(track.stop).toHaveBeenCalledOnce(); expect(contexts[0].close).toHaveBeenCalledOnce();
        expect(workers[0].terminate).toHaveBeenCalledOnce(); expect(captures[0].port.close).toHaveBeenCalledOnce();
        workers[0].onmessage({ data: { stale: true } }); expect(update).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(1000); expect(workers[0].postMessage).toHaveBeenCalledTimes(2);
    });
    it('releases a late permission grant after cancellation without starting workers', async () => {
        let grant!: (value: any) => void;
        media.mockImplementation(() => new Promise(resolve => grant = resolve));
        const mic = new LiveMicrophone(), pending = mic.start('/capture.js', vi.fn(), vi.fn());
        await Promise.resolve(); mic.stop(); grant(stream); await pending;
        expect(track.stop).toHaveBeenCalledOnce(); expect(workers).toHaveLength(0);
        expect(contexts[0].close).toHaveBeenCalledOnce();
    });
    it('cleans up on denied permission and reports microphone disconnection', async () => {
        media.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'));
        const mic = new LiveMicrophone(), fail = vi.fn();
        await expect(mic.start('/capture.js', vi.fn(), fail)).rejects.toMatchObject({ name: 'NotAllowedError' });
        expect(contexts[0].close).toHaveBeenCalledOnce();
        await mic.start('/capture.js', vi.fn(), fail);
        track.onended();
        expect(fail).toHaveBeenCalledWith(expect.stringContaining('disconnected'));
        expect(workers[0].terminate).toHaveBeenCalledOnce();
    });
});

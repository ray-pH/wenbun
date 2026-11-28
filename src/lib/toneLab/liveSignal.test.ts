import { describe, expect, it } from 'vitest';
import { SampleWindow, estimateToneSegments, spectrumPixels, StreamingPitch } from './liveSignal';
import type { Frame } from './pitch';
const contour = (start: number, hz: (t: number) => number, duration = .5): Frame[] => Array.from({ length: Math.round(duration * 100) }, (_, i) => ({ time: start + i / 100, hz: hz(i / (duration * 100)), rms: .1, periodicity: 1 }));
describe('bounded live PCM and target-free segment estimates', () => {
    it('retains raw history exactly while appending new frames on an absolute time grid', () => {
        const rate = 8000;
        const source = Float32Array.from({ length: 16000 }, (_, i) => .3 * Math.sin(2 * Math.PI * 213 * i / rate));
        const pitch = new StreamingPitch();
        const initial = pitch.update(source.slice(0, 8000), rate, 0);
        // Roll by a non-hop-aligned amount and deliberately alter old samples.
        // Historical estimates must be retained, not overwritten from this snapshot.
        const offset = 1096 / rate, next = source.slice(1096, 12000);
        next.fill(0, 0, 3000);
        const updated = pitch.update(next, rate, offset);
        const old = new Map(initial.raw.map(frame => [Math.round(frame.time * 100), frame]));
        for (const frame of updated.raw) {
            const index = Math.round((frame.time + offset) * 100), previous = old.get(index);
            if (previous) { expect(frame.hz).toBe(previous.hz); expect(frame.periodicity).toBe(previous.periodicity); }
        }
        expect(updated.raw.at(-1)!.time + offset).toBeGreaterThan(initial.raw.at(-1)!.time);
        expect(new Set(updated.raw.map(frame => Math.round((frame.time + offset) * 100))).size).toBe(updated.raw.length);
        expect(updated.raw.every(frame => Math.abs((frame.time + offset) * 100 - Math.round((frame.time + offset) * 100)) < 1e-6)).toBe(true);
    });
    it('colorizes spectra in frequency-reversed image order without touching the signal', () => {
        const spectrum = { columns: 1, bins: 2, db: new Float32Array([-120, 0]), maxHz: 4000 };
        const pixels = spectrumPixels(spectrum);
        expect([...pixels]).toEqual([255, 236, 169, 255, 12, 17, 32, 255]);
        expect([...spectrum.db]).toEqual([-120, 0]);
    });
    it('keeps chronological samples across wraparound and larger-than-window blocks', () => {
        const window = new SampleWindow(4);
        window.push(new Float32Array([1, 2])); expect([...window.snapshot()]).toEqual([1, 2]);
        window.push(new Float32Array([3, 4, 5])); expect([...window.snapshot()]).toEqual([2, 3, 4, 5]);
        window.push(new Float32Array([6, 7, 8, 9, 10])); expect([...window.snapshot()]).toEqual([7, 8, 9, 10]);
        expect(window.total).toBe(10);
    });
    it('splits on pauses and ranks steady, rising, and falling contours without a key', () => {
        const segments = estimateToneSegments([...contour(0, () => 200), ...contour(.8, t => 180 * 2 ** (4 * t / 12)), ...contour(1.6, t => 250 * 2 ** (-5 * t / 12))]);
        expect(segments.map(s => s.guess)).toEqual([1, 2, 4]);
        expect(segments.every(s => s.clear)).toBe(true);
    });
    it('skips silence and pitch fragments, and marks ambiguous fits as uncertain', () => {
        expect(estimateToneSegments([])).toEqual([]);
        expect(estimateToneSegments(contour(0, () => 200, .1))).toEqual([]);
        const uncertain = estimateToneSegments(contour(0, t => 220 * 2 ** (-2 * t / 12)));
        expect(uncertain).toHaveLength(1);
        expect(uncertain[0].clear).toBe(false);
    });
    it('bounds long continuous voiced segments rather than treating a whole phrase as one tone', () => {
        const segments = estimateToneSegments(contour(0, () => 200, 5));
        expect(segments.length).toBeGreaterThan(3);
        expect(segments.every(s => s.end - s.start <= 1.21)).toBe(true);
    });
});

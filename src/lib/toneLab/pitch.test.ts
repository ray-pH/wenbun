import { describe, it, expect } from 'vitest';
import { cleanPitch, extractRawPitch, extractPitch, scorePitch, spokenTones, type Frame } from './pitch';
const sine = (frequency: (t: number) => number) => {
    const samples = new Float32Array(8000); let phase = 0;
    for (let i = 0; i < samples.length; i++) { phase += 2 * Math.PI * frequency(i / 8000) / 8000; samples[i] = Math.sin(phase) * .3; }
    return samples;
};
describe('pitch evidence', () => {
    it('retains quiet periodic raw dots while keeping them out of the cleaned trace', () => {
        const samples = sine(() => 200).map(value => value * (.004 / .3));
        const raw = extractRawPitch(samples, 8000);
        expect(raw.filter(frame => frame.hz !== null).length).toBeGreaterThan(80);
        expect(cleanPitch(raw).every(frame => frame.hz === null)).toBe(true);
    });
    const scoreContour = (shape: (t: number) => number) => {
        const frames: Frame[] = Array.from({ length: 100 }, (_, i) => ({ time: i / 100, hz: 200 * 2 ** (shape(i / 99) / 12), periodicity: 1, rms: .1 }));
        return scorePitch(frames, [2])[0];
    };
    it('accepts a delayed rise or a shallow early dip as tone 2', () => {
        for (const [turn, depth] of [[0, 0], [.25, 0], [.2, 1.25], [.3, 1.8]]) {
            const shape = (t: number) => t < turn ? -depth * t / turn : -depth + (4 + depth) * (t - turn) / (1 - turn);
            const result = scoreContour(shape);
            expect(result.guess).toBe(2);
            expect(result.scores[1]).toBeGreaterThanOrEqual(75);
            expect(result.margin).toBeGreaterThanOrEqual(12);
        }
        const audio = extractPitch(sine(t => 200 * 2 ** ((t < .2 ? -t / .2 : -1 + 5 * (t - .2) / .8) / 12)), 8000);
        expect(scorePitch(audio, [2])[0].guess).toBe(2);
    });
    it('does not turn deep/later dipping or low falling third tones into tone 2', () => {
        for (const shape of [(t: number) => -4 * Math.sin(Math.PI * t), (t: number) => t < .65 ? -4 * t / .65 : -4 + 4 * (t - .65) / .35, (t: number) => -2 * t]) {
            expect(scoreContour(shape).guess).toBe(3);
        }
        expect(scoreContour(t => t < .2 ? -t / .2 : -1).guess).not.toBe(2);
    });
    it('extracts a stable fundamental', () => {
        const frames = extractPitch(sine(() => 200), 8000);
        expect(frames.filter(f => f.hz && Math.abs(f.hz - 200) < 6).length).toBeGreaterThan(40);
        expect(scorePitch(frames, [1])[0].guess).toBe(1);
    });
    it('distinguishes rising and falling contours', () => {
        expect(scorePitch(extractPitch(sine(t => 170 * 2 ** (t * 4 / 12)), 8000), [2])[0].guess).toBe(2);
        expect(scorePitch(extractPitch(sine(t => 250 * 2 ** (-t * 6 / 12)), 8000), [4])[0].guess).toBe(4);
    });
    it('does not invent voiced pitch in silence or classify neutral tones as clear', () => {
        const frames = extractPitch(new Float32Array(8000), 8000);
        expect(frames.every(f => f.hz === null)).toBe(true);
        expect(scorePitch(frames, [3])[0].guess).toBeNull();
        expect(scorePitch(extractPitch(sine(() => 200), 8000), [0])[0].flags).toContain('Neutral tone is not classified');
    });
    it('applies third-tone sandhi without changing the input', () => {
        const tones = [3, 3, 4]; expect(spokenTones(tones)).toEqual([2, 3, 4]); expect(tones).toEqual([3, 3, 4]);
    });
});

import { cleanPitch, extractRawPitch, scorePitch, type Frame } from './pitch';
import type { Analysis } from './signal';

export type ToneSegment = { start: number; end: number; guess: number; clear: boolean; score: number; margin: number };

/** Extract each absolute 10 ms pitch frame once; rolling snapshots never rewrite history. */
export class StreamingPitch {
    private raw: Frame[] = [];
    private nextFrame = 0;
    private rate = 0;
    update(samples: Float32Array, rate: number, offset: number) {
        if (this.rate !== rate) { this.raw = []; this.nextFrame = 0; this.rate = rate; }
        const firstFrame = Math.max(this.nextFrame, Math.ceil(offset * 100 - 1e-6));
        const index = Math.max(0, Math.round(firstFrame * rate / 100) - Math.round(offset * rate));
        const added = extractRawPitch(samples.subarray(index), rate);
        this.raw.push(...added.map(frame => ({ ...frame, time: firstFrame / 100 + frame.time })));
        this.nextFrame = firstFrame + added.length;
        // Keep cleaning context beyond the visible window; only the new tail may mature.
        this.raw = this.raw.filter(frame => frame.time >= offset - .12);
        const clean = cleanPitch(this.raw);
        const local = (frames: Frame[]) => frames.filter(frame => frame.time >= offset).map(frame => ({ ...frame, time: frame.time - offset }));
        return { raw: local(this.raw), clean: local(clean) };
    }
}

/** Colorize off the UI thread; the animation loop only copies the finished image. */
export function spectrumPixels({ columns, bins, db }: Analysis['spectrogram']) {
    const pixels = new Uint8ClampedArray(columns * bins * 4);
    const stops = [[12,17,32], [29,48,89], [32,113,165], [62,169,192], [199,223,121], [255,236,169]];
    for (let c = 0; c < columns; c++) for (let b = 0; b < bins; b++) {
        const level = Math.max(0, Math.min(1, (db[c * bins + b] + 85) / 85)) * 5;
        const a = Math.min(4, Math.floor(level)), blend = level - a, offset = ((bins - b - 1) * columns + c) * 4;
        for (let channel = 0; channel < 3; channel++) pixels[offset + channel] = stops[a][channel] * (1 - blend) + stops[a + 1][channel] * blend;
        pixels[offset + 3] = 255;
    }
    return pixels;
}

/** Bounded PCM history: memory does not grow with the length of a mic session. */
export class SampleWindow {
    private data: Float32Array;
    private cursor = 0;
    private count = 0;
    total = 0;
    constructor(capacity: number) { this.data = new Float32Array(Math.max(1, capacity)); }
    push(block: Float32Array) {
        this.total += block.length;
        if (block.length >= this.data.length) {
            this.data.set(block.subarray(block.length - this.data.length));
            this.cursor = 0; this.count = this.data.length;
            return;
        }
        const first = Math.min(block.length, this.data.length - this.cursor);
        this.data.set(block.subarray(0, first), this.cursor);
        this.data.set(block.subarray(first), 0);
        this.cursor = (this.cursor + block.length) % this.data.length;
        this.count = Math.min(this.data.length, this.count + block.length);
    }
    snapshot() {
        const output = new Float32Array(this.count);
        const start = (this.cursor - this.count + this.data.length) % this.data.length;
        const first = Math.min(this.count, this.data.length - start);
        output.set(this.data.subarray(start, start + first));
        output.set(this.data.subarray(0, this.count - first), first);
        return output;
    }
}

/** Pauses separate voiced segments; long runs split near energy valleys, not presumed syllables. */
export function estimateToneSegments(frames: Frame[]): ToneSegment[] {
    const spans: Frame[][] = [];
    let run: Frame[] = [];
    const finish = () => { if (run.length) spans.push(run); run = []; };
    for (const frame of frames) {
        if (!frame.hz) continue;
        if (run.length && frame.time - run.at(-1)!.time > .08) finish();
        run.push(frame);
        if (run.at(-1)!.time - run[0].time >= 1.2) {
            const choices = run.map((f, i) => ({ f, i })).filter(({ f }) => f.time - run[0].time >= .55 && f.time - run[0].time <= 1.05);
            const cut = choices.reduce((a, b) => b.f.rms < a.f.rms ? b : a).i;
            spans.push(run.slice(0, cut)); run = run.slice(cut);
        }
    }
    finish();
    return spans.flatMap(span => {
        const start = span[0].time, end = span.at(-1)!.time + .01;
        if (end - start < .14) return [];
        const evidence = frames.filter(f => f.time >= start && f.time < end);
        // A neutral sentinel requests candidate scores without comparing to a target key.
        const result = scorePitch(evidence, [0])[0];
        if (result.guess === null) return [];
        const score = Math.max(...result.scores);
        return [{ start, end, guess: result.guess, score, margin: result.margin,
            clear: score >= 65 && result.margin >= 12 && result.coverage >= .65 }];
    });
}

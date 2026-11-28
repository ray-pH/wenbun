import { analyzeSignal } from './signal';
import { estimateToneSegments, spectrumPixels, StreamingPitch } from './liveSignal';
const pitch = new StreamingPitch();
self.onmessage = (event: MessageEvent<{ samples: Float32Array; rate: number; offset: number }>) => {
    try {
        const { samples, rate, offset } = event.data;
        const analysis = analyzeSignal(samples, rate, [], pitch.update(samples, rate, offset));
        const pixels = spectrumPixels(analysis.spectrogram);
        self.postMessage({ analysis, pixels, segments: estimateToneSegments(analysis.clean), offset: event.data.offset }, { transfer: [pixels.buffer, analysis.spectrogram.db.buffer] });
    } catch { self.postMessage({ error: 'Live pitch analysis failed. Stop and restart the microphone to try again.' }); }
};

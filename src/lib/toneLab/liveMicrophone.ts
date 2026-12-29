import type { Analysis } from './signal';
import { SampleWindow, type ToneSegment } from './liveSignal';
import { currentMicrophonePlatform, microphoneUnavailable } from './microphonePermission';
export type LiveResult = { analysis: Analysis; pixels: Uint8ClampedArray; segments: ToneSegment[]; offset: number };

export class LiveMicrophone {
    private stream?: MediaStream;
    private context?: AudioContext;
    private source?: MediaStreamAudioSourceNode;
    private capture?: AudioWorkletNode;
    private gain?: GainNode;
    private worker?: Worker;
    private timer?: ReturnType<typeof setInterval>;
    private generation = 0;
    async start(moduleUrl: string, update: (value: LiveResult) => void, fail: (message: string) => void) {
        this.stop();
        const generation = this.generation;
        if (!navigator.mediaDevices?.getUserMedia) throw new Error(microphoneUnavailable('live'));
        const context = new AudioContext();
        this.context = context;
        try {
            // Resume synchronously from the Start button gesture, before the permission await.
            await context.resume();
            if (generation !== this.generation) return;
            const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
            if (generation !== this.generation) { stream.getTracks().forEach(t => t.stop()); return; }
            this.stream = stream;
            if (!context.audioWorklet) throw new Error(currentMicrophonePlatform() === 'web'
                ? 'This browser does not support live audio capture. Try a recent browser.'
                : 'Live audio capture is not supported on this device. Try updating Wenbun and your device.');
            await context.audioWorklet.addModule(moduleUrl);
            if (generation !== this.generation) return;
            const history = new SampleWindow(Math.ceil(context.sampleRate * 24));
            const worker = new Worker(new URL('./live.worker.ts', import.meta.url), { type: 'module' });
            this.worker = worker;
            let busy = false;
            worker.onmessage = event => {
                if (generation !== this.generation) return;
                busy = false;
                if (event.data.error) { this.stop(); fail(event.data.error); } else update(event.data);
            };
            worker.onerror = () => { if (generation === this.generation) { this.stop(); fail('Live audio analysis stopped unexpectedly. Please try again.'); } };
            stream.getAudioTracks().forEach(track => track.onended = () => {
                if (generation === this.generation) { this.stop(); fail('The microphone was disconnected. Reconnect it and try again.'); }
            });
            this.source = context.createMediaStreamSource(stream);
            this.capture = new AudioWorkletNode(context, 'tone-lab-capture');
            this.capture.port.onmessage = event => { if (generation === this.generation) history.push(event.data); };
            this.gain = context.createGain(); this.gain.gain.value = 0;
            this.source.connect(this.capture); this.capture.connect(this.gain); this.gain.connect(context.destination);
            this.timer = setInterval(() => {
                if (busy || generation !== this.generation) return;
                const samples = history.snapshot();
                if (samples.length < context.sampleRate * .12) return;
                busy = true;
                worker.postMessage({ samples, rate: context.sampleRate, offset: (history.total - samples.length) / context.sampleRate }, [samples.buffer]);
            }, 250);
        } catch (error) {
            if (generation !== this.generation) return;
            this.stop(); throw error;
        }
    }
    stop() {
        this.generation++;
        if (this.timer) clearInterval(this.timer); this.timer = undefined;
        this.worker?.terminate(); this.worker = undefined;
        this.capture?.port.close(); this.capture?.disconnect(); this.capture = undefined;
        this.source?.disconnect(); this.source = undefined; this.gain?.disconnect(); this.gain = undefined;
        this.stream?.getTracks().forEach(t => { t.onended = null; t.stop(); }); this.stream = undefined;
        if (this.context && this.context.state !== 'closed') void this.context.close().catch(() => {});
        this.context = undefined;
    }
}

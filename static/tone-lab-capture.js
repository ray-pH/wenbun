// Pass mono PCM to the page in small batches. Never play microphone audio back.
class ToneLabCapture extends AudioWorkletProcessor {
    constructor() { super(); this.block = new Float32Array(2048); this.position = 0; }
    process(inputs) {
        const channels = inputs[0];
        if (!channels?.length) return true;
        for (let i = 0; i < channels[0].length; i++) {
            let sample = 0;
            for (const channel of channels) sample += channel[i] / channels.length;
            this.block[this.position++] = sample;
            if (this.position === this.block.length) {
                this.port.postMessage(this.block, [this.block.buffer]);
                this.block = new Float32Array(2048); this.position = 0;
            }
        }
        return true;
    }
}
registerProcessor('tone-lab-capture', ToneLabCapture);

<script lang="ts">
    import { onMount } from 'svelte';
    import type { LiveResult } from './liveMicrophone';
    import { frequencyTicks } from './plotAxes';
    export let result: LiveResult;
    export let running: boolean;
    let view: 'Overlay' | 'Raw' | 'Clean' | 'Relative' = 'Overlay';
    let timeWindow = 12, showTones = true;
    let pitchCeiling = 650, referencePitch = 0;
    $: if (!referencePitch && result.analysis.median) referencePitch = result.analysis.median;
    let pitch: HTMLCanvasElement, wave: HTMLCanvasElement, spectrum: HTMLCanvasElement;
    let packetTime = 0;
    $: { result; packetTime = typeof performance === 'undefined' ? 0 : performance.now(); }
    let image: HTMLCanvasElement | undefined;
    let previousAnalysis: LiveResult['analysis'] | undefined;
    let displayEnd = 0, previousFrame = 0;
    let mounted = false, animationFrame = 0;
    function schedule() { if (mounted && !animationFrame) animationFrame = requestAnimationFrame(draw); }
    function draw(now: number) { animationFrame = 0; if (!mounted) return; paint(now); if (running) schedule(); }
    $: { result; running; view; timeWindow; pitchCeiling; referencePitch; showTones; if (mounted) schedule(); }
    let blue = '#3e92cc', green = '#419e6f', orange = '#da8c22', text = '#555', grid = '#8883';

    function context(canvas: HTMLCanvasElement, height: number) {
        const width = canvas.clientWidth, ratio = Math.min(2, window.devicePixelRatio || 1, 4096 / Math.max(1, width));
        const pixelWidth = Math.round(width * ratio), pixelHeight = Math.round(height * ratio);
        if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
            canvas.width = pixelWidth; canvas.height = pixelHeight;
        }
        const ctx = canvas.getContext('2d')!;
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        ctx.clearRect(0, 0, width, height);
        ctx.font = '12px sans-serif'; ctx.lineWidth = 1;
        return { ctx, width };
    }
    function cacheSpectrum() {
        if (previousAnalysis === result.analysis) return;
        previousAnalysis = result.analysis;
        const { columns, bins } = result.analysis.spectrogram;
        image ??= document.createElement('canvas'); image.width = columns; image.height = bins;
        image.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(result.pixels), columns, bins), 0, 0);
    }
    function axes(canvas: HTMLCanvasElement, labels: { label: string; fraction: number }[], start: number) {
        const { ctx, width } = context(canvas, 260), right = width - 15, bottom = 225;
        ctx.strokeStyle = grid; ctx.fillStyle = text;
        labels.forEach(({ label, fraction }) => {
            const y = 25 + fraction * 200;
            ctx.beginPath(); ctx.moveTo(55, y); ctx.lineTo(right, y); ctx.stroke();
            ctx.textAlign = 'right'; ctx.fillText(label, 48, y + 4);
        });
        // Absolute ticks stay anchored to session time while the window scrolls.
        const tick = timeWindow <= 6 ? 1 : timeWindow <= 12 ? 2 : 4;
        for (let t = Math.ceil(start / tick) * tick; t <= start + timeWindow; t += tick) {
            const x = 55 + (t - start) / timeWindow * (right - 55);
            ctx.beginPath(); ctx.moveTo(x, 25); ctx.lineTo(x, bottom); ctx.stroke();
            ctx.textAlign = 'center'; ctx.fillText(`${t.toFixed(1)} s`, x, 248);
        }
        ctx.save(); ctx.beginPath(); ctx.rect(55, 25, right - 55, 200); ctx.clip();
        return { ctx, x: (time: number) => 55 + (time + result.offset - start) / timeWindow * (right - 55), bottom };
    }
    function paint(now: number) {
        if (!pitch || !wave || !spectrum) return;
        const analysis = result.analysis, end = result.offset + analysis.duration;
        const dt = previousFrame ? Math.min(.1, (now - previousFrame) / 1000) : 1; previousFrame = now;
        // A short presentation delay lets newly analyzed points be revealed at display frame rate.
        const target = running ? Math.max(0, Math.min(end, end - .35 + (now - packetTime) / 1000)) : end;
        displayEnd = running ? Math.max(displayEnd, displayEnd + (target - displayEnd) * Math.min(1, dt / .06)) : end;
        const start = Math.max(0, displayEnd - timeWindow);
        const relative = view === 'Relative', median = referencePitch || analysis.median || 1;
        const value = (hz: number) => relative ? 12 * Math.log2(hz / median) : hz;
        // Fixed ranges and a session-locked relative reference: no rescaling as history slides.
        const low = relative ? -12 : 50, high = relative ? 12 : pitchCeiling;
        const ticks = relative ? [-12,-6,0,6,12] : frequencyTicks(low, high);
        const labels = ticks.map(tick => ({ label: `${tick}${tick === ticks.at(-1) ? relative ? ' st' : ' Hz' : ''}`, fraction: (high - tick) / (high - low) }));
        const { ctx, x } = axes(pitch, labels, start);
        const y = (hz: number) => 225 - (value(hz) - low) / Math.max(1, high - low) * 200;
        const visible = (time: number) => time + result.offset <= displayEnd;
        if (showTones) for (const segment of result.segments) {
            if (!visible(segment.start)) continue;
            ctx.fillStyle = segment.clear ? green : orange;
            ctx.globalAlpha = .09; ctx.fillRect(x(segment.start), 25, x(segment.end) - x(segment.start), 200); ctx.globalAlpha = 1;
            ctx.font = 'bold 14px sans-serif'; ctx.textAlign = 'center';
            ctx.fillText(`${segment.guess}${['', 'ˉ', 'ˊ', 'ˇ', 'ˋ'][segment.guess]}${segment.clear ? '' : '?'}`, x((segment.start + segment.end) / 2), 43);
        }
        if (view === 'Overlay' || view === 'Raw') {
            ctx.fillStyle = green;
            for (const frame of analysis.raw) if (frame.hz && visible(frame.time)) {
                ctx.globalAlpha = Math.max(.2, frame.periodicity * .65);
                ctx.beginPath(); ctx.arc(x(frame.time), y(frame.hz), 1.6, 0, 2 * Math.PI); ctx.fill();
            }
            ctx.globalAlpha = 1;
        }
        if (view !== 'Raw') {
            ctx.strokeStyle = blue; ctx.lineWidth = 2.5; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.beginPath();
            let connected = false;
            for (const frame of analysis.clean) {
                if (!visible(frame.time)) break;
                if (frame.hz) { if (connected) ctx.lineTo(x(frame.time), y(frame.hz)); else ctx.moveTo(x(frame.time), y(frame.hz)); connected = true; }
                else connected = false;
            }
            ctx.stroke();
        }
        ctx.restore();
        const amplitude = axes(wave, ['+1','0','−1'].map((label, i) => ({ label, fraction: i / 2 })), start);
        amplitude.ctx.strokeStyle = blue; amplitude.ctx.beginPath();
        analysis.waveform.forEach((bin, i, bins) => {
            const time = i / Math.max(1, bins.length - 1) * analysis.duration;
            if (!visible(time)) return;
            amplitude.ctx.moveTo(amplitude.x(time), 125 - bin.max * 95);
            amplitude.ctx.lineTo(amplitude.x(time), 125 - bin.min * 95);
        });
        amplitude.ctx.stroke(); amplitude.ctx.restore();
        const frequency = axes(spectrum, ['4 kHz','3 kHz','2 kHz','1 kHz','0 kHz'].map((label, i) => ({ label, fraction: i / 4 })), start);
        cacheSpectrum();
        frequency.ctx.fillStyle = '#0c1120'; frequency.ctx.fillRect(55, 25, spectrum.clientWidth - 70, 200);
        if (image) {
            const fraction = Math.max(0, Math.min(1, (displayEnd - result.offset) / Math.max(.001, analysis.duration)));
            if (fraction) frequency.ctx.drawImage(image, 0, 0, image.width * fraction, image.height, frequency.x(0), 25, frequency.x(analysis.duration * fraction) - frequency.x(0), 200);
        }
        frequency.ctx.restore();
    }
    onMount(() => {
        const style = getComputedStyle(pitch);
        blue = style.getPropertyValue('--wenbun-blue').trim() || blue;
        green = style.getPropertyValue('--wenbun-green').trim() || green;
        orange = style.getPropertyValue('--wenbun-orange').trim() || orange;
        text = style.getPropertyValue('--theme-muted').trim() || text;
        mounted = true;
        const observer = new ResizeObserver(schedule);
        observer.observe(pitch); observer.observe(wave); observer.observe(spectrum);
        schedule();
        return () => { mounted = false; cancelAnimationFrame(animationFrame); observer.disconnect(); image = undefined; };
    });
</script>
<div class="metadata"><span>History <b>{Math.min(timeWindow, result.analysis.duration).toFixed(2)} s</b></span><span>Median pitch <b>{result.analysis.median ? `${Math.round(result.analysis.median)} Hz` : '—'}</b></span><span>Pitch range <b>{result.analysis.min ? `${Math.round(result.analysis.min)}–${Math.round(result.analysis.max!)} Hz` : '—'}</b></span></div>
<div class="controls">
    <label>Time window <select aria-label="Time window" bind:value={timeWindow}>{#each [3,6,12,24] as seconds}<option value={seconds}>{seconds} s</option>{/each}</select></label>
    {#if view === 'Relative'}<span class="reference">Reference: {Math.round(referencePitch)} Hz <button onclick={() => referencePitch = result.analysis.median || referencePitch}>Reset reference</button></span>
    {:else}<label>Pitch range <select aria-label="Pitch range" bind:value={pitchCeiling}>{#each [400,500,650] as ceiling}<option value={ceiling}>50–{ceiling} Hz</option>{/each}</select></label>{/if}
    <label><input type="checkbox" bind:checked={showTones} /> Show estimated tones</label>
    <div class="views" aria-label="Pitch view">{#each ['Overlay','Raw','Clean','Relative'] as option}<button class:active={view === option} aria-pressed={view === option} onclick={() => view = option as typeof view}>{option}</button>{/each}</div>
</div>
<section><h3>Pitch contour</h3><div class="chart-scroll"><canvas bind:this={pitch} aria-label={`${view} live pitch contour over time`}>Live pitch contour</canvas></div>
    <div class="legend">{#if view === 'Raw' || view === 'Overlay'}<span class="raw">● Raw F0</span>{/if}{#if view !== 'Raw'}<span class="clean">━ {view === 'Relative' ? 'Relative pitch' : 'Clean F0'}</span>{/if}{#if showTones}<span class="clear">● Clearer tone fit</span><span class="low">● Low-confidence fit (?)</span>{/if}</div>
</section>
<div class="signal-grid">
    <section><h3>Waveform</h3><div class="chart-scroll"><canvas bind:this={wave} aria-label="Live audio waveform amplitude over time">Live audio waveform</canvas></div></section>
    <section><h3>Spectrogram</h3><div class="chart-scroll"><canvas bind:this={spectrum} aria-label="Live spectrogram from zero to four kilohertz">Live audio spectrogram</canvas></div></section>
</div>
<style>
    .metadata,.controls,.legend,.views { display:flex; flex-wrap:wrap; gap:.6rem 1rem; align-items:center; }
    .metadata { color:var(--theme-muted,#555); font-size:.85rem; margin-bottom:1rem; } .metadata b { color:var(--theme-text,#222); margin-left:.3rem; }
    .controls { margin-bottom:1rem; } label { display:flex; align-items:center; gap:.5rem; font-size:.9rem; }
    select,button { font:inherit; color:inherit; border-radius:.35rem; padding:.4rem; border:1px solid var(--theme-border,#0003); background:var(--theme-surface,#fff); }
    input { accent-color:var(--wenbun-blue); } button { cursor:pointer; font-size:.85rem; } button.active { color:var(--wenbun-blue); font-weight:700; }
    section { border:1px solid var(--theme-border,#0002); border-radius:.5rem; padding:1rem; min-width:0; } h3 { font-size:1rem; margin:0 0 .5rem; }
    .chart-scroll { overflow-x:auto; min-width:0; } canvas { display:block; width:100%; height:260px; max-width:100%; }
    .reference { font-size:.85rem; color:var(--theme-muted,#555); }
    .legend { font-size:.8rem; margin-top:.5rem; } .raw,.clear { color:var(--wenbun-green); } .clean { color:var(--wenbun-blue); } .low { color:var(--wenbun-orange); }
    .signal-grid { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:1rem; margin-top:1rem; }
    @media(max-width:760px) { .signal-grid { grid-template-columns:minmax(0,1fr); } section { padding:.75rem; } }
</style>

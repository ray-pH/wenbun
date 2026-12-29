<script lang="ts">
    import { onDestroy } from 'svelte';
    import { base } from '$app/paths';
    import { LiveMicrophone, type LiveResult } from './liveMicrophone';
    import LivePlots from './LivePlots.svelte';
    import { ScreenAwake, type AwakeStatus } from './screenAwake';
    import { microphoneError } from './microphonePermission';
    import MicrophonePermissionHint from './MicrophonePermissionHint.svelte';
    let awakeStatus: AwakeStatus = 'inactive';
    const screenAwake = new ScreenAwake(status => awakeStatus = status);
    const microphone = new LiveMicrophone();
    let running = false, starting = false, error = '';
    let result: LiveResult | null = null;
    let disposed = false;
    let request = 0;
    async function start() {
        const current = ++request;
        starting = true; error = ''; result = null;
        try {
            await microphone.start(`${base}/tone-lab-capture.js`, value => { result = value; }, message => { error = message; running = false; starting = false; screenAwake.stop(); });
            if (!disposed && current === request && starting) { running = true; void screenAwake.start(); }
        } catch (e) {
            if (!disposed && current === request) error = microphoneError(e);
        } finally { if (!disposed && current === request) starting = false; }
    }
    function stop() { request++; microphone.stop(); screenAwake.stop(); starting = false; running = false; }
    onDestroy(() => { disposed = true; stop(); });
</script>
<section class="live-card">
    <h2>Live microphone</h2>
    <p>Speak freely. No prompt or target syllable is needed. Choose how many seconds fit in the graph (up to 24); Stop freezes the last analyzed view.</p>
    <MicrophonePermissionHint />
    <button class="button" class:active={running || starting} onclick={running || starting ? stop : start}>{starting ? 'Cancel microphone' : running ? 'Stop microphone' : 'Start microphone'}</button>
    <span role="status">{starting ? 'Waiting for microphone…' : running ? 'Microphone live · processing here' : result ? 'Microphone stopped' : 'Microphone off'}</span>
    {#if running}<p class="wake-status" role="status">{awakeStatus === 'active' ? 'Screen kept awake while the microphone is running.' : awakeStatus === 'unavailable' ? 'Screen wake lock is unavailable. Your device may still dim or lock.' : 'Requesting screen wake lock…'}</p>{/if}
    {#if error}<p role="alert" class="error">{error}</p>{/if}
    {#if result}<LivePlots {result} {running} />
    {:else}<div class="empty">{running ? 'Listening for audio…' : 'Start to see your pitch, waveform, and spectrogram.'}</div>{/if}
    <p class="note">Tone labels are optional guesses for voiced segments, not recognized syllables. Pauses and energy changes estimate boundaries; connected speech and neutral tones can be ambiguous. Green means a clearer fit, orange means a weak or close match. Nothing is uploaded or saved.</p>
</section>
<style>
    .live-card { background:var(--theme-surface,#ffffff90); padding:1.5rem; border-radius:.5rem; min-width:0; }
    h2 { margin:0; font-size:1.1rem; } p { line-height:1.6; color:var(--theme-muted,#555); }
    button { margin:0 .75rem 1.5rem 0; } button.active { background:var(--wenbun-red); }
    span, .note, .wake-status { font-size:.85rem; color:var(--theme-muted,#555); } .error { color:var(--wenbun-red); }
    .empty { padding:3rem 1rem; text-align:center; border:1px dashed var(--theme-border,#0003); border-radius:.5rem; }
</style>

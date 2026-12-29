<script lang="ts">
    import { onMount } from 'svelte';
    import { invoke } from '@tauri-apps/api/core';
    import { currentMicrophonePlatform } from './microphonePermission';
    let android = false;
    let opening = false, error = '';
    onMount(() => { android = currentMicrophonePlatform() === 'android'; });
    async function openSettings() {
        opening = true; error = '';
        try { await invoke('open_android_app_settings'); }
        catch { error = 'Could not open app settings. Please use the Android Settings steps above.'; }
        finally { opening = false; }
    }
</script>

{#if android}
    <p class="microphone-hint">Wenbun needs microphone access to listen. If Android asks, choose “While using the app”. You can change this in Android Settings → Apps → Wenbun → Permissions → Microphone.</p>
    <button type="button" class="button invert settings-button" onclick={openSettings} disabled={opening}>Open app settings</button>
    {#if error}<p role="alert" class="settings-error">{error}</p>{/if}
{/if}

<style>
    .microphone-hint { color: var(--theme-muted, #555); font-size: .85rem; line-height: 1.5; }
    .settings-button { font-size: .85rem; }
    .settings-error { color: var(--wenbun-red); font-size: .85rem; }
</style>

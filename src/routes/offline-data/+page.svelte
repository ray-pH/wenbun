<script lang="ts">
    import { base } from "$app/paths";
    import Loading from "$lib/components/Loading.svelte";
    import TopBar from "$lib/components/TopBar.svelte";
    import { payloadToArrayBuffer, WebFileManager } from "$lib/fileManager";
    import { humanReadableByte, streamDownload } from "$lib/util";
    import { isTauri } from "@tauri-apps/api/core";
    import JSZip from "jszip";
    import { onMount } from "svelte";
    
    const AUDIO_ZIP_URL = "https://bucket.wenbun.com/wenbun-audio-mandarin.zip";
    
    let isDone = false;
    let isCoreDataHealthy = false;
    let isAudioDataHealthy = false;
    let isUpdatingCoreData = false;
    let coreDataError = false;
    let fileManager = new WebFileManager();
    let storageUsage = 0;
    
    async function checkHealth(){
        if (!isTauri()) {
            try {
                const manifestUrl = `${base}/wenbun-assets/manifest.txt`;
                const manifest = await fetch(manifestUrl);
                if (!manifest.ok) throw new Error(`Asset manifest request failed: ${manifest.status}`);
                const text = await manifest.text();
                const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
                const hash = Array.from(new Uint8Array(digest).slice(0, 8), byte => byte.toString(16).padStart(2, "0")).join("");
                const cacheName = await caches.match(manifestUrl, { cacheName: `wenbun-cache-v2-${hash}` })
                    ? `wenbun-cache-v2-${hash}` : `wenbun-cache-${hash}`;
                const files = text.trim().split(/\r?\n/).map(line => line.split(/ [ *]\.\//, 2)[1]);
                const keys = [...files, 'hanzi-writer-data/done'];
                const results = await Promise.all(keys.map(file => caches.match(`${base}/wenbun-assets/${file}`, { cacheName })));
                isCoreDataHealthy = results.every(Boolean);
            } catch {
                isCoreDataHealthy = false;
            }
        }
        isAudioDataHealthy = await caches.has("wenbun-audio");
        
        const estimate = await navigator.storage.estimate();
        storageUsage = estimate.usage ?? 0;
        
        
        isDone = true;
    }
    
    function updateCoreData() {
        const controller = navigator.serviceWorker?.controller;
        coreDataError = !controller;
        if (!controller) return;
        isUpdatingCoreData = true;
        controller.postMessage({ type: "PRECACHE_ASSETS" });
    }
    
    async function clearCoreData() {
        const confirm = window.confirm("Are you sure you want to clear the core data?");
        if (!confirm) return;
        // delete all caches that start with "wenbun-cache-"
        const cacheNames = await caches.keys();
        const cachesToDelete = cacheNames.filter(name => name.startsWith("wenbun-cache-"));
        await Promise.all(cachesToDelete.map(name => caches.delete(name)));
        await checkHealth();
    }
    
    let isHandlingAudioZip = false;
    async function handleAudioZip(arrayBuffer: ArrayBuffer) {
        isHandlingAudioZip = true;
        const zip = await JSZip.loadAsync(arrayBuffer);
        const cache = await caches.open("wenbun-audio");
        
        const tasks: Promise<void>[] = [];
        zip.forEach((relativePath, entry) => {
            if (!entry.dir) {
                tasks.push(
                    (async () => {
                        const blob = await entry.async("blob");
                        const key = `cached/wenbun-audio/${relativePath}`;
                        await cache.put(key, new Response(blob));
                    })()
                );
            }
        });
    
        await Promise.all(tasks);
        await checkHealth();
        isHandlingAudioZip = false;
    }
    
    let currentAudioDownload: { cancel: () => void; finished: Promise<void> } | null = null;
    let audioDownloadedSize = 0;
    let audioTotalSize: number | null = null;
    async function downloadAudioZip() {
        if (isAudioDataHealthy) {
            const confirm = window.confirm("Your audio data seems to be healthy. Are you sure you want to redownload the audio data?");
            if (!confirm) return;
        }
        audioDownloadedSize = 0;
        currentAudioDownload = streamDownload({
            url: AUDIO_ZIP_URL,
            callbackTotalSize: (totalSize) => {
                audioTotalSize = totalSize;
            },
            callbackDownloadedSize: (downloadedSize) => {
                audioDownloadedSize = downloadedSize;
            },
            callbackDone: async (buffer) => {
                currentAudioDownload = null;
                await handleAudioZip(buffer);
            }
        })
    }
    async function cancelAudioDownload() {
        if (currentAudioDownload) {
            currentAudioDownload.cancel();
            currentAudioDownload = null;
        }
    }
    
    async function uploadAudioZip() {
        const payload = await fileManager.upload();
        if (payload === null) return;
        if (!(payload.data instanceof Uint8Array)) return;
        const arrayBuffer = payloadToArrayBuffer(payload);
        await handleAudioZip(arrayBuffer);
    }
    
    async function clearAudioData() {
        const confirm = window.confirm("Are you sure you want to clear the audio data?");
        if (!confirm) return;
        await caches.delete("wenbun-audio");
        await checkHealth();
    }

    onMount(() => {
        function onCacheMessage(event: MessageEvent) {
            if (event.data?.type === "CACHE_START") isUpdatingCoreData = true;
            if (event.data?.type === "CACHE_FINISH" || event.data?.type === "CACHE_ERROR") {
                if (isUpdatingCoreData) coreDataError = event.data.type === "CACHE_ERROR";
                isUpdatingCoreData = false;
                void checkHealth();
            }
        }
        const serviceWorker = navigator.serviceWorker;
        serviceWorker?.addEventListener("message", onCacheMessage);
        void checkHealth();
        return () => serviceWorker?.removeEventListener("message", onCacheMessage);
    });
</script>

<TopBar title="Offline Data"></TopBar>
<div class="container">
    <div>
        Storage Status
        <div>
            <span>used:</span>
            <span>{humanReadableByte(storageUsage)}</span>
        </div>
    </div>
    <div class="sep"></div>
    {#if !isTauri()}
        <div>
            <span>Offline Data Status:</span>
            {#if !isDone || isUpdatingCoreData}
                <span><Loading/></span>
            {:else}
                <span class:healthy={isCoreDataHealthy} class:unhealthy={!isCoreDataHealthy}>
                    {isCoreDataHealthy ? "Available Offline" : "Missing"}
                </span> 
            {/if}
            {#if coreDataError}
                <div class="note" role="status">Couldn’t update offline data. Try again when connected.</div>
            {/if}
        </div>
        <button class="button" onclick={updateCoreData} disabled={isUpdatingCoreData}>
            <i class="fa-solid fa-download"></i>&nbsp;
            {isCoreDataHealthy ? "Check for Core Data Updates" : "Install Core Data"}
        </button>
        <button class="button" disabled>
            <i class="fa-solid fa-upload"></i>&nbsp;
            Manually upload Core Data zip file
        </button>
        <button class="button danger-button" onclick={() => clearCoreData()} disabled={isUpdatingCoreData}>
            <i class="fa-solid fa-trash"></i>&nbsp;
            Clear Core Data
        </button>
    {/if}
    <div>
        <span>Audio Data Status:</span>
        {#if !isDone || isHandlingAudioZip}
            <span><Loading/></span>
        {:else}
            <span class:healthy={isAudioDataHealthy} class:unhealthy={!isAudioDataHealthy}>
                {isAudioDataHealthy ? "Available Offline" : "Not Available Offline"}
            </span> 
            {#if currentAudioDownload}
                <div>
                    <span>Downloading</span>
                    <span>{humanReadableByte(audioDownloadedSize)}</span>
                    {#if audioTotalSize !== null}
                        <span>/</span>
                        <span>{humanReadableByte(audioTotalSize)}</span>
                    {/if}
                </div> 
            {:else if !isAudioDataHealthy}
                <div class="note">
                    *Please redownload the data again
                </div>
            {/if}
        {/if}
    </div>
    <div style="display: flex; gap: 0.5em;">
        <button class="button" onclick={() => downloadAudioZip()}>
            <i class="fa-solid fa-download"></i>&nbsp;
            Install Audio Data
        </button>
        {#if currentAudioDownload}
            <button class="button" onclick={() => cancelAudioDownload()}>
                Cancel
            </button>
        {/if}
    </div>
    <button class="button" onclick={() => uploadAudioZip()}>
        <i class="fa-solid fa-upload"></i>&nbsp;
        Manually upload Audio Data zip file
    </button>
    <button class="button danger-button" onclick={() => clearAudioData()}>
        <i class="fa-solid fa-trash"></i>&nbsp;
        Clear Audio Data
    </button>
    <div class="note">
        You can also download the audio data zip file manually.
    </div>
    <a href={AUDIO_ZIP_URL} download="wenbun-audio-mandarin.zip">wenbun-audio-mandarin.zip</a>
</div>

<style>
    .container {
        margin: auto;
        margin-top: 3em;
        display: flex;
        flex-direction: column;
        align-items: start;
        width: fit-content;
        box-sizing: border-box;
        padding: 1em;
        max-width: 34em;
        min-width: 20em;
        gap: 1em;
    }
    .healthy {
        color: var(--wenbun-green);
    }
    .unhealthy {
        color: var(--wenbun-red);
    }
    .note {
        color: var(--theme-offline-data-note, var(--theme-muted, #00000090));
    }
    a {
        color: var(--wenbun-blue);
    }
</style>

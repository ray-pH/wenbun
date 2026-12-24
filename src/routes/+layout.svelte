<script lang="ts">
    import { afterNavigate, goto } from '$app/navigation';
    import { onMount } from 'svelte';
    import { App } from '$lib/app';

    onMount(() => { new App().load().catch(console.error); });
    import { base } from '$app/paths';
    import Loading from '$lib/components/Loading.svelte';
    import Popup from '$lib/components/Popup.svelte';
    import { navigationHistory } from '$lib/navigation';
    import { isRunningInPWA } from '$lib/util';
    import { isTauri } from '@tauri-apps/api/core';
    import { getCurrent, onOpenUrl } from '@tauri-apps/plugin-deep-link';
    
    function handleDeepLink(url: string) {
        if (!url.startsWith('wenbun://')) return;
        const stripped = url.replace('wenbun://', '');
        goto(base + '/' + stripped);
    }
    if (isTauri()) {
        getCurrent().then((startUrls) => {
            if (startUrls) {
                // console.log('startUrls', startUrls)
                for (const url of startUrls) {
                    handleDeepLink(url);
                }
            }
        });
        onOpenUrl((urls) => {
            // console.log('onOpenUrl', urls)
            for (const url of urls) {
                handleDeepLink(url);
            }
        })
    }

    let isPrecaching = false;
    afterNavigate(({ to }) => {
        if (to?.url) {
            navigationHistory.push(to.url.pathname + to.url.search);
        }
    });
    
    onMount(() => {
        const serviceWorker = navigator.serviceWorker;
        if (!serviceWorker || isTauri()) return;
        let installed = isRunningInPWA();

        function requestAssets() {
            if (installed) serviceWorker.controller?.postMessage({ type: "PRECACHE_ASSETS" });
        }
        function onInstalled() {
            installed = true;
            requestAssets();
        }
        function onCacheMessage(event: MessageEvent) {
            if (event.data?.type === "CACHE_START") isPrecaching = true;
            if (event.data?.type === "CACHE_FINISH" || event.data?.type === "CACHE_ERROR") isPrecaching = false;
        }

        serviceWorker.addEventListener("message", onCacheMessage);
        serviceWorker.addEventListener("controllerchange", requestAssets);
        window.addEventListener("appinstalled", onInstalled);
        requestAssets();
        return () => {
            serviceWorker.removeEventListener("message", onCacheMessage);
            serviceWorker.removeEventListener("controllerchange", requestAssets);
            window.removeEventListener("appinstalled", onInstalled);
        };
    });
</script>

<slot />
<Popup isOpen={isPrecaching} onClose={() => {}}>
    <div style="width: 100%; display: flex; align-items: center; flex-direction: column; gap: 1em; padding: 2em 0;">
        <div>Updating offline data…</div>
        <Loading></Loading>
    </div>
</Popup>

import { clientsClaim } from "workbox-core";
import { precacheAndRoute } from "workbox-precaching";
import JSZip from "jszip";

const base = (import.meta.env.BASE_URL ?? "/").slice(0, -1);
const assets = `${base}/wenbun-assets`;
const manifestUrl = `${assets}/manifest.txt`;
const hanziZipUrl = `${assets}/hanzi-writer-data.zip`;
const hanziPrefix = `${assets}/hanzi-writer-data/`;
const hanziDone = `${hanziPrefix}done`;
const cachePrefix = "wenbun-cache-";

precacheAndRoute(self.__WB_MANIFEST ?? []);
self.skipWaiting();
clientsClaim();

function parseManifest(text) {
    const files = new Map();
    for (const line of text.trim().split(/\r?\n/)) {
        const entry = /^([a-f0-9]{64}) [ *]\.\/(.+)$/.exec(line);
        if (!entry) throw new Error(`Invalid asset manifest entry: ${line}`);
        files.set(`${assets}/${entry[2]}`, entry[1]);
    }
    if (!files.has(hanziZipUrl)) throw new Error("Asset manifest is missing the Hanzi archive");
    return files;
}

async function sha256(data) {
    const hash = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function findActiveCache() {
    const names = (await caches.keys()).filter(name => name.startsWith(cachePrefix)).reverse();
    for (const name of names) {
        if (await caches.match(manifestUrl, { cacheName: name })) return name;
    }
    // The old worker stored only the archive completion marker.
    for (const name of names.filter(name => /^wenbun-cache-[a-f0-9]{16}$/.test(name))) {
        if (await caches.match(hanziDone, { cacheName: name })) return name;
    }
}

let activeCache;
function getActiveCache() {
    return activeCache ??= findActiveCache();
}

async function getCheckedAsset(url, checksum, previousName, previousFiles) {
    if (previousName && (!previousFiles || previousFiles.get(url) === checksum)) {
        const previous = await caches.match(url, { cacheName: previousName });
        if (previous && (previousFiles || await sha256(await previous.clone().arrayBuffer()) === checksum)) {
            return { response: previous, reused: true };
        }
    }
    const response = await fetch(url, { cache: "reload" });
    if (!response.ok || await sha256(await response.clone().arrayBuffer()) !== checksum) {
        throw new Error(`Asset download failed verification: ${url}`);
    }
    return { response, reused: false };
}

async function cacheHanziData(cache, previousName) {
    const cachedPaths = new Set((await cache.keys()).map(request => new URL(request.url).pathname));
    const done = await cache.match(hanziDone);
    const cachedCount = [...cachedPaths].filter(path => path.startsWith(hanziPrefix) && path.endsWith(".json")).length;
    if (done && cachedCount === Number(await done.text()) && cachedCount > 0) return;

    const archive = await cache.match(hanziZipUrl);
    const zip = await JSZip.loadAsync(await archive.arrayBuffer());
    const files = Object.values(zip.files).filter(entry => !entry.dir && entry.name.endsWith(".json"));
    if (!files.length) throw new Error("The Hanzi archive is empty");

    for (let i = 0; i < files.length; i += 100) {
        const results = await Promise.allSettled(files.slice(i, i + 100).map(async entry => {
            const url = `${hanziPrefix}${entry.name}`;
            if (cachedPaths.has(new URL(url, self.location.origin).pathname)) return;
            const previous = previousName && await caches.match(url, { cacheName: previousName });
            await cache.put(url, previous || new Response(await entry.async("text"), {
                headers: { "Content-Type": "application/json" },
            }));
        }));
        const failure = results.find(result => result.status === "rejected");
        if (failure) throw failure.reason;
    }
    await cache.put(hanziDone, new Response(String(files.length)));
}

async function broadcast(type) {
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of clients) client.postMessage({ type });
}

async function updateAssets() {
    const manifest = await fetch(manifestUrl, { cache: "no-cache" });
    if (!manifest.ok) throw new Error(`Asset manifest request failed: ${manifest.status}`);
    const text = await manifest.clone().text();
    const files = parseManifest(text);
    const hash = await sha256(new TextEncoder().encode(text));
    const cacheName = `${cachePrefix}v2-${hash.slice(0, 16)}`;
    const previousName = await getActiveCache();
    const previousManifest = previousName && await caches.match(manifestUrl, { cacheName: previousName });
    const previousFiles = previousManifest && parseManifest(await previousManifest.text());
    const cache = await caches.open(cacheName);

    const missing = [];
    for (const [url, checksum] of files) {
        if (!await cache.match(url)) missing.push([url, checksum]);
    }
    if (cacheName !== previousName || missing.length) await broadcast("CACHE_START");

    let previousHasSameArchive = previousFiles?.get(hanziZipUrl) === files.get(hanziZipUrl);
    for (const [url, checksum] of missing) {
        const { response, reused } = await getCheckedAsset(url, checksum, previousName, previousFiles);
        await cache.put(url, response);
        if (url === hanziZipUrl) previousHasSameArchive = reused;
    }
    await cacheHanziData(cache, previousHasSameArchive && previousName !== cacheName ? previousName : undefined);

    // Publishing the manifest makes this generation visible after every asset is ready.
    await cache.put(manifestUrl, manifest);
    activeCache = Promise.resolve(cacheName);
    await Promise.allSettled((await caches.keys())
        .filter(name => name.startsWith(cachePrefix) && name !== cacheName)
        .map(name => caches.delete(name)));
    await broadcast("CACHE_FINISH");
}

let update;
self.addEventListener("message", event => {
    if (event.data?.type !== "PRECACHE_ASSETS") return;
    update ??= updateAssets().catch(async error => {
        console.error("[SW] Could not update offline assets", error);
        await broadcast("CACHE_ERROR");
    }).finally(() => {
        update = undefined;
    });
    event.waitUntil(update);
});

self.addEventListener("fetch", event => {
    const { request } = event;
    if (request.method !== "GET") return;
    const url = new URL(request.url);
    if (url.origin === self.location.origin && url.pathname.startsWith(`${assets}/`)) {
        event.respondWith((async () => {
            const cacheName = await getActiveCache();
            const cached = cacheName && await caches.match(request, { cacheName });
            if (url.pathname === manifestUrl) {
                try {
                    const response = await fetch(request, { cache: "no-cache" });
                    return response.ok ? response : cached || response;
                } catch (error) {
                    if (cached) return cached;
                    throw error;
                }
            }
            return cached || fetch(request);
        })());
    } else {
        event.respondWith(caches.match(request).then(cached => cached || fetch(request)));
    }
});

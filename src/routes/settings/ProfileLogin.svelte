<script lang="ts">
    import { type App} from "$lib/app";
    import { deviceWordDifferences } from "$lib/deviceProgress";
    import Loading from "$lib/components/Loading.svelte";
    import { LoginStatus, SyncMode, type DeckInfoSummary, type SyncConflictInfo } from "$lib/profile";
    import { onMount } from "svelte";
    
    export let app: App;
    export let isLoggedIn = false;
    export let isOnlineProfileLoaded = false;
    let name: string = "";
    let uid: string | undefined = "";
    
    let isSyncConflict = false;
    let syncConflictInfo: SyncConflictInfo | undefined;
    let isAutomaticallyLoggedOut = false;
    
    onMount(() => {
        updateState();
    })
    async function updateState() {
        if (app) {
            isLoggedIn = app.profile.isLoggedIn;
            name = app.profile.getName();
            uid = app.profile.profileInfo?.id;
            isSyncConflict = app.profile.isSyncConflict;
            syncConflictInfo = app.profile.syncConflictInfo;
            isAutomaticallyLoggedOut = app.profile.isAutomaticallyLoggedOut();
            syncMode = await app.profile.getSyncMode();
        }
    }
    
    let baseDevice: 'local' | 'remote' = 'local';
    let picked: Record<string,'local'|'remote'> = {};
    let merging = false;
    let mergeError = '';
    $: differences = isSyncConflict && app.profile.conflictRemote ?
        deviceWordDifferences(app.exportProfile(),app.profile.conflictRemote) : [];
    async function mergeProgress() {
        merging = true; mergeError = '';
        try {
            await app.profile.resolveWordConflict(app,baseDevice,picked);
            await updateState();
        } catch(e) { mergeError = String(e); }
        finally { merging = false; }
    }
    function conflictUseRemote() {
        const confirm = window.confirm("Are you sure you want to use the remote version? (This will overwrite your local save)");
        if (!confirm) return;
        app.profile.tryForcePull(app).then(() => updateState());
    }
    function conflictUseLocal() {
        const confirm = window.confirm("Are you sure you want to use the local version? (This will overwrite your remote save)");
        if (!confirm) return;
        app.profile.tryForcePush(app).then(() => updateState());
    }
    function loginGoogle() {
        app.profile.loginGoogle(app);
    }
    function logout() {
        app.profile.logout(app);
    }
    
    function stayLoggedOut() {
        const confirm = window.confirm('Are you sure you want to stay logged out? You might need to sync manually later');
        if (!confirm) return;
        app.profile.updateLoginStatus(LoginStatus.loggedOut);
        isAutomaticallyLoggedOut = app.profile.isAutomaticallyLoggedOut();
    }
    
    let syncMode: SyncMode = SyncMode.auto;
    function onSyncModeChange() {
        app.profile.setSyncMode(syncMode);
    }
</script>

<div class="container">
    <div class="title">Online Sync</div>
    <hr>
    {#if !isOnlineProfileLoaded}
        <Loading/>
    {:else if isLoggedIn}
        <div>
            Logged in as <span class="name">{name}</span>
        </div>
        {#if uid}
            <div>
                UID: <span class="uid">{uid}</span>
            </div>
        {/if}
        <div>
            <label style="display: flex; justify-content: space-between; width: 100%;">
                <span>Sync mode:</span>
                <select bind:value={syncMode} class="select" onchange={() => onSyncModeChange()}>
                    <option value={SyncMode.auto}>Auto</option>
                    <option value={SyncMode.manual}>Manual</option>
                </select>
            </label>
        </div>
        <button class="button" onclick={logout}>
            <i class="fa-solid fa-right-from-bracket"></i>&nbsp;
            Log out
        </button>
        
        {#if isSyncConflict}
            <div class="sync-conflict-container">
                {#if differences.length}
                    <h3>Review progress differs between devices</h3>
                    <p>Choose the schedule for each word. Reviews from both devices are retained.</p>
                    <label>Decks and settings to use
                        <select bind:value={baseDevice}><option value="local">This device</option><option value="remote">Other device</option></select>
                    </label>
                    <p><button class="button" onclick={() => picked = Object.fromEntries(differences.map(d => [d.key,'local']))}>Use this device for all</button>
                    <button class="button" onclick={() => picked = Object.fromEntries(differences.map(d => [d.key,'remote']))}>Use other device for all</button></p>
                    {#each differences.filter(d => d.left && d.right) as d}
                        <label style="display:block">{d.word}
                            <select bind:value={picked[d.key]}><option value="">Choose schedule…</option>
                                <option value="local">This device · due {new Date(d.left!.due).toLocaleString()} · {d.left!.reps} reviews</option>
                                <option value="remote">Other device · due {new Date(d.right!.due).toLocaleString()} · {d.right!.reps} reviews</option>
                            </select>
                        </label>
                    {/each}
                    <button class="button" disabled={merging || differences.some(d => d.left && d.right && !picked[d.key])} onclick={mergeProgress}>Save merged progress</button>
                    {#if mergeError}<p role="alert">{mergeError}</p>{/if}
                {:else}
                <div class="warning">
                    <i class="fa-solid fa-triangle-exclamation"></i>
                    Sync Failed, conflict detected. <br>
                    Please select whether to use the remote or local version.
                    <div class="note" style="font-size: 1em; margin-top: 0.5em;">
                        <i class="fa-solid fa-circle-info"></i>
                        If not sure, use the <b>Remote</b> version. <br>
                        If this is happening too often, please report to the developer.
                    </div>
                </div>
                {#if syncConflictInfo}
                    <div class="sync-conflict-info">
                        <div class="sync-conflict-info-title">Remote</div>
                        <div class="sync-conflict-section">
                            <div class="sync-conflict-info-item">
                                <span class="label">modified at:</span>
                                <span class="value">{syncConflictInfo.remoteModifiedAt.toLocaleString()}</span>
                            </div>
                            <div class="sync-conflict-info-item">
                                <span class="label">decks:</span>
                                {@render deckInfoSummary(syncConflictInfo.remoteDeckInfo)}
                            </div>
                        </div>
                        <button class="button" onclick={conflictUseRemote} style="margin-bottom: 1em">
                            <i class="fa-solid fa-download"></i>&nbsp;
                            Use Remote
                        </button>
                        <div class="sync-conflict-info-title">Local</div>
                        <div class="sync-conflict-section">
                            <div class="sync-conflict-info-item">
                                <span class="label">modified at:</span>
                                <span class="value">{syncConflictInfo.localModifiedAt.toLocaleString()}</span>
                            </div>
                            <div class="sync-conflict-info-item">
                                <span class="label">decks:</span>
                                {@render deckInfoSummary(syncConflictInfo.localDeckInfo)}
                            </div>
                        </div>
                        <button class="button" onclick={conflictUseLocal} style="margin-bottom: 1em">
                            <i class="fa-solid fa-upload"></i>&nbsp;
                            Use Local
                        </button>
                        <div class="sync-conflict-info-item">
                            <span class="label">Last Sync Time:</span>
                            <span class="value">{syncConflictInfo.lastSyncTime.toLocaleString()}</span>
                        </div>
                    </div>
                {:else}
                    <button class="button" onclick={conflictUseRemote}>
                        <i class="fa-solid fa-download"></i>&nbsp;
                        Use Remote
                    </button>
                    <button class="button" onclick={conflictUseLocal}>
                        <i class="fa-solid fa-upload"></i>&nbsp;
                        Use Local
                    </button>
                {/if}
                {/if}
            </div>
        {/if}
    {:else}
        {#if isAutomaticallyLoggedOut}
            <i class="fa-solid fa-circle-info" style="color: var(--wenbun-blue);"></i>
            <p>
                You are <b>unexpectedly logged out</b> due to session expiration or server issue.
                Try logging in again.
            </p>
            <p class="note">(*Please report to the developer if this happens frequently.)</p>
            <button class="button invert fullwidth" onclick={stayLoggedOut}>
                <i class="fa-solid fa-ban"></i>&nbsp;
                Dismiss (Stay Logged Out)
            </button>
        {/if}
        <div>
            <p class="note">
                <i class="fa-solid fa-circle-info"></i>
                In this early beta stage, before logging in, it is recommended to manually backup your save first 
                by clicking on <b>export profile data</b> and storing it somewhere safe.
            </p>
        </div>
        <button class="button fullwidth" onclick={loginGoogle}>
            <i class="fa-brands fa-google"></i>&nbsp;
            Log in with Google
        </button>
    {/if}
    
</div>

{#snippet deckInfoSummary(deckInfoList: DeckInfoSummary[])}
    <div class="value" style="display: flex; flex-direction: column; align-items: end;">
        {#each deckInfoList as deck}
            <div>
                {deck.label ?? deck.id}
                <span style="color: var(--theme-settings-profile-deck-count, var(--theme-muted, #00000090))">
                    ({deck.studiedCount}/{deck.totalCount})
                </span>
            </div> 
        {/each}
    </div>
{/snippet}

<style>
    
    .container {
        background-color: var(--theme-settings-profile-background, var(--theme-surface, #FFFFFF90));
        padding: 1em;
        border-radius: 0.5em;
    }
    hr {
        opacity: 0.2;
    }
    .title {
        margin-bottom: 0.5rem;
    }
    
    .name {
      font-weight: bold;
    }
    .uid {
        font-size: 0.8em;
        font-family: monospace;
        background-color: var(--theme-settings-profile-uid-background, var(--theme-surface-alt, #e0e0e0));
        padding: 0.2em 0.4em;
        border-radius: 0.3em;
    }
    
    .warning {
        background-color: #e6c46d;
        padding: 0.5em;
        margin: 1em 0;
        border-radius: 0.5em;
        font-size: 0.9em;
    }
    
    .label {
        color: var(--theme-settings-profile-label, var(--theme-muted, #00000090));
    }
    
    .sync-conflict-info-title {
        font-size: 0.9em;
        font-weight: bold;
    }
    .sync-conflict-section {
        background-color: var(--theme-settings-profile-conflict-background, var(--theme-surface-alt, #e0e0e0));
        padding: 0.5em 0.5em;
        margin-bottom: 0.5em;
        border-radius: 0.5rem;
    }
    .sync-conflict-info-item {
        font-size: 0.9em;
        display: flex;
        align-items: start;
        justify-content: space-between;
    }
    
    .button {
        margin-top: 0.5em;
    }
    .note {
        font-size: 0.9em;
        color: var(--theme-settings-profile-note, var(--theme-muted, #00000090));
    }
    .fullwidth {
        width: 100%;
        box-sizing: border-box;
    }
</style>
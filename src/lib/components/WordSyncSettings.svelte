<script lang="ts">
    import _ from 'lodash';
    import type {App,DeckData} from '../app';
    import {onMount} from 'svelte';
    import {indexWords,needsChoice,reconcileWord} from '../wordSync';
    import SettingsItem from '../../routes/settings/SettingsItem.svelte';
    import SyncPreview from './SyncPreview.svelte';

    export let app: App;
    export let id: string | undefined = undefined;
    export let introduction = false;
    export let searchQuery = '';
    export let onChanged: () => void = () => {};
    let draft: Record<string,DeckData> | undefined;
    let saving = false;
    let revision = app.profileRevision;
    $: active = id ? !!app.deckData[id]?.wordSync : !app.meta.wordSyncPaused;
    function preview() {
        revision = app.profileRevision;
        draft = _.cloneDeep(app.deckData);
        for (const [deckId,data] of Object.entries(draft)) {
            if (!data.isMetaDeck && (deckId === id || data.wordSync === undefined)) data.wordSync = true;
        }
    }
    async function commit(enabled: boolean) {
        await app.commitDeckChange(draft ? revision : app.profileRevision,() => {
            if (draft) app.deckData = draft;
            if (id) app.deckData[id].wordSync = enabled;
            else app.meta.wordSyncPaused = !enabled;
            app.meta.wordSyncIntroduced = true;
        });
        draft = undefined; app = app;
        onChanged();
    }
    async function change() {
        if (saving) return;
        saving = true;
        try { if (active) await commit(false); else preview(); }
        finally { saving = false; }
    }
    let matchCount = 0;
    let notice = false;
    let reviewOpen = false;
    let error = '';
    onMount(async () => {
        if (!introduction) return;
        preview();
        const groups = [...indexWords(draft!).values()].filter(copies => copies.some(copy => copy.deckId !== copies[0].deckId));
        matchCount = groups.length;
        if (groups.some(needsChoice)) return;
        try {
            for (const copies of groups) reconcileWord(copies);
            await app.commitDeckChange(revision,() => {
                app.deckData = draft!;
                app.meta.wordSyncIntroduced = true;
            });
            draft = undefined;
            if (matchCount) notice = true;
            else onChanged();
        } catch(e) { error = String(e); draft = undefined; }
    });
</script>
{#if !introduction && (!id || (app.deckData[id] && !app.deckData[id].isMetaDeck))}
    <SettingsItem key={id ? 'deckWordSync' : 'globalWordSync'} {searchQuery} keywords="word sync matching cards">
        <div class="setting-action">
            <button class="button" disabled={saving || (!!id && !!app.meta.wordSyncPaused)} onclick={change}>{active ? 'Turn off' : 'Turn on'}</button>
            {#if id && app.meta.wordSyncPaused}<small>Paused in global settings</small>{/if}
        </div>
    </SettingsItem>
{/if}
{#if notice || (introduction && draft)}
    <section class="notice" aria-label="Shared word progress">
        <strong><i class="fa-solid fa-circle-info" aria-hidden="true"></i> Shared word progress</strong>
        {#if notice}
            <p>{matchCount} matching {matchCount === 1 ? 'word now shares' : 'words now share'} review progress across your decks.</p>
            <div class="actions">
                <button class="button" onclick={() => {notice = false; onChanged();}}>Got it</button>
                <button class="button invert" onclick={async () => {await commit(false); notice = false;}}>Turn off</button>
            </div>
        {:else}
            <p>Some matching cards in your decks have different schedules, readings, or meanings. Review those cards before sharing their progress.</p>
            <div class="actions"><button class="button" onclick={() => reviewOpen = true}>Review conflicts</button></div>
        {/if}
        <details class="notice-help">
            <summary>What is this?</summary>
            <p>When the same word appears in decks that have sharing enabled, reviewing it in either deck updates its review schedule in both. This lets you carry your progress over when a word moves to another HSK level. You can turn sharing off in Settings.</p>
        </details>
    </section>
{/if}
{#if error}<p role="alert">{error}</p>{/if}
{#if draft && (!introduction || reviewOpen)}
    <SyncPreview decks={draft} focusId={id} heading={introduction ? 'Review word progress conflicts' : 'Enable word sync'}
        conflictsOnly={introduction} onClose={() => {
            if (introduction) reviewOpen = false;
            else { draft = undefined; onChanged(); }
        }} onApply={commit}/>
{/if}
<style>
    .notice {background:color-mix(in srgb, #e9ad24 20%, var(--theme-surface, white)); border-radius:.5em; color:var(--theme-text,black);
        display:grid; gap:.65rem; width:min(90%, 32rem); box-sizing:border-box}
    .notice p {margin:0}
    .notice-help {font-size:.875em}
    .notice-help summary {
        display:list-item; list-style:none; width:fit-content; cursor:pointer;
        color:color-mix(in srgb, var(--theme-text, black) 65%, transparent);
        text-decoration:underline; text-underline-offset:.15em;
    }
    .notice-help summary::-webkit-details-marker {display:none}
    .notice-help p {margin-top:.45em}
    .actions {display:flex; flex-wrap:wrap; gap:.5rem}
    .setting-action {display:grid;justify-items:end;gap:.35rem;text-align:right}
    .notice {max-width:44rem; margin:1rem auto; padding:.8rem}
</style>

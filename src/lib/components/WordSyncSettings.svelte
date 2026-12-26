<script lang="ts">
    import _ from 'lodash';
    import type {App,DeckData} from '../app';
    import {onMount} from 'svelte';
    import {indexWords,needsChoice,reconcileWord} from '../wordSync';
    import SyncPreview from './SyncPreview.svelte';

    export let app: App;
    export let id: string | undefined = undefined;
    export let introduction = false;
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
    let error = '';
    onMount(async () => {
        if (!introduction) return;
        preview();
        const groups = [...indexWords(draft!).values()].filter(c => c.length > 1);
        matchCount = groups.length;
        if (groups.some(needsChoice)) return;
        try {
            for (const copies of groups) reconcileWord(copies);
            await app.commitDeckChange(revision,() => {
                app.deckData = draft!;
                app.meta.wordSyncIntroduced = true;
            });
            draft = undefined; notice = true;
        } catch(e) { error = String(e); draft = undefined; }
    });
</script>
{#if !introduction && (!id || (app.deckData[id] && !app.deckData[id].isMetaDeck))}
    <section><strong>{id ? 'Sync this deck’s word progress' : 'Word progress across decks'}</strong>
        <button class="button" disabled={saving || (!!id && !!app.meta.wordSyncPaused)} onclick={change}>{active ? 'Turn off' : 'Turn on'}</button>
        {#if id && app.meta.wordSyncPaused}<small>Paused in global settings</small>{/if}
    </section>
{/if}
{#if notice}
    <section class="notice" role="status"><strong>New: shared word progress</strong>
        <p>{#if matchCount}{matchCount} matching words in your decks now share review progress. Reviewing a word in either deck updates its schedule in the other.{:else}Word progress sharing is enabled. When you add another deck, you can review matching words before sharing their progress.{/if} Manage sharing in Settings or for an individual deck.</p>
        <button class="button" onclick={() => {notice = false; onChanged();}}>Got it</button>
        <button class="button" onclick={async () => {await commit(false); notice = false;}}>Turn off</button>
    </section>
{/if}
{#if error}<p role="alert">{error}</p>{/if}
{#if draft}
    <SyncPreview decks={draft} focusId={id} heading={introduction ? 'New: shared word progress' : 'Enable word sync'} onClose={() => {draft = undefined; onChanged();}} onApply={commit}>
        {#if introduction}<p>Some matching cards have different progress or readings. Choose how to handle each conflict before sharing. You can turn sharing off in Settings.</p>{/if}
    </SyncPreview>
{/if}
<style>
    .notice {background:color-mix(in srgb, #e9ad24 20%, var(--theme-surface, white)); border-radius:.5em; color:var(--theme-text,black)}
    section {max-width:44rem; margin:1rem auto; padding:.8rem; display:flex; align-items:center; gap:1rem; flex-wrap:wrap}
</style>

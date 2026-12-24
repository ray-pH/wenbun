<script lang="ts">
    import _ from 'lodash';
    import type {App,DeckData} from '../app';
    import SyncPreview from './SyncPreview.svelte';

    export let app: App;
    export let id: string | undefined = undefined;
    export let introduction = false;
    export let onChanged: () => void = () => {};
    let draft: Record<string,DeckData> | undefined;
    let saving = false;
    $: active = id ? !!app.deckData[id]?.wordSync : !app.meta.wordSyncPaused;
    function preview() {
        draft = _.cloneDeep(app.deckData);
        for (const [deckId,data] of Object.entries(draft)) {
            if (!data.isMetaDeck && (deckId === id || data.wordSync === undefined)) data.wordSync = true;
        }
    }
    async function commit(enabled: boolean) {
        if (draft) app.deckData = draft;
        if (id) app.deckData[id].wordSync = enabled;
        else app.meta.wordSyncPaused = !enabled;
        app.meta.wordSyncIntroduced = true;
        app.invalidateWordIndex();
        await app.save(false,true);
        draft = undefined; app = app;
        onChanged();
    }
    async function change() {
        if (saving) return;
        saving = true;
        try { if (active) await commit(false); else preview(); }
        finally { saving = false; }
    }
    if (introduction) preview();
</script>
{#if !introduction && (!id || (app.deckData[id] && !app.deckData[id].isMetaDeck))}
    <section><strong>{id ? 'Sync this deck’s word progress' : 'Word progress across decks'}</strong>
        <button disabled={saving || (!!id && !!app.meta.wordSyncPaused)} onclick={change}>{active ? 'Turn off' : 'Turn on'}</button>
        {#if id && app.meta.wordSyncPaused}<small>Paused in global settings</small>{/if}
    </section>
{/if}
{#if draft}
    <SyncPreview decks={draft} focusId={id} heading={introduction ? 'New: shared word progress' : 'Enable word sync'} onClose={() => {draft = undefined; onChanged();}} onApply={commit}>
        {#if introduction}<p>If 外卖 moves from HSK 2 to HSK 3, the new copy can continue where you left off. You can turn this off in Settings or for an individual deck.</p>{/if}
    </SyncPreview>
{/if}
<style>
    section {max-width:44rem; margin:1rem auto; padding:.8rem; display:flex; align-items:center; gap:1rem; flex-wrap:wrap}
</style>

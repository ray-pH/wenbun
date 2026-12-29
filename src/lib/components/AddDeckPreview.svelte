<script lang="ts">
    import type { App, DeckData } from '$lib/app';
    import SyncPreview from './SyncPreview.svelte';
    import { onMount } from 'svelte';
    import { indexWords } from '$lib/wordSync';
    import _ from 'lodash';

    export let app: App;
    export let id: string;
    export let deck: DeckData;
    export let label: string;
    export let onClose: () => void;
    export let onAdded: () => void;
    const revision = app.profileRevision;
    const draft = _.cloneDeep({...app.deckData, [id]: {...deck, wordSync:true}});
    const hasMatches = [...indexWords(draft).values()].some(copies =>
        copies.some(copy => copy.deckId === id) && copies.some(copy => copy.deckId !== id));
    let error = '';

    onMount(async () => {
        if (hasMatches) return;
        try {
            await apply(!app.meta.wordSyncPaused);
        } catch {
            error = 'Could not add the deck. Please try again.';
        }
    });

    async function apply(enabled: boolean) {
        draft[id].wordSync = enabled;
        await app.commitDeckChange(revision,() => {
            app.deckData = draft;
            app.addDeck(label, draft[id], id);
        });
        onAdded();
    }
</script>
{#if hasMatches}
    <SyncPreview decks={draft} focusId={id} heading={'Add ' + label} paused={!!app.meta.wordSyncPaused} {onClose} onApply={apply}/>
{:else if error}
    <p role="alert">{error} <button class="button invert" onclick={onClose}>Dismiss</button></p>
{/if}

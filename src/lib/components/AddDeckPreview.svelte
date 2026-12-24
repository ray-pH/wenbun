<script lang="ts">
    import type { App, DeckData } from '$lib/app';
    import SyncPreview from './SyncPreview.svelte';
    import _ from 'lodash';

    export let app: App;
    export let id: string;
    export let deck: DeckData;
    export let label: string;
    export let onClose: () => void;
    export let onAdded: () => void;
    const draft = _.cloneDeep({...app.deckData, [id]: {...deck, wordSync:true}});
    async function apply(enabled: boolean) {
        draft[id].wordSync = enabled;
        app.deckData = draft;
        app.addDeck(label, draft[id], id);
        await app.save(false, true);
        onAdded();
    }
</script>
<SyncPreview decks={draft} focusId={id} heading={'Add ' + label} paused={!!app.meta.wordSyncPaused} {onClose} onApply={apply}/>

<script lang="ts">
    import {DeckInfo,getDeckSuccessor} from '../constants';
    import {loadDeck} from '../util';
    import type {App, DeckData} from '../app';
    import {mapOldCards, mergeEdition, type MergeChoice} from '../deckMigration';
    import _ from 'lodash';
    import Popup from './Popup.svelte';
    import SyncPreview from './SyncPreview.svelte';
    export let app: App;
    export let id: string;
    export let onDone: (id: string) => void;
    const info = DeckInfo.find(d => d.id === id);
    const next = getDeckSuccessor(id);
    let revision: number;
    let destination: DeckData;
    let oldWords = new Set<string>(), newWords = new Set<string>();
    let categories: {label:string,words:string[]}[] = [];
    let conflicts: ReturnType<typeof mapOldCards>['conflicts'] = [];
    let choices: Record<number,MergeChoice> = {};
    let draft: Record<string,DeckData> | undefined;
    let ids: number[] = [];
    let prefersSync = true;
    let open = false, busy = false, error = '';
    async function preview() {
        if (!next || !info || busy) return;
        revision = app.profileRevision;
        busy = true;
        try {
            const peers = DeckInfo.filter(d => d.id.includes('_2026') && _.isEqual(d.tags,next.tags));
            const [original, ...levels] = await Promise.all([info,...peers].map(d => loadDeck(d.src!)));
            if (!original || levels.some(words => !words)) throw new Error('Unable to load the syllabus. Please retry.');
            const words = levels[peers.findIndex(d => d.id === next.id)]!;
            oldWords = new Set(original); newWords = new Set(words);
            const elsewhere = new Set(levels.flatMap(w => w ?? []));
            const otherOld = DeckInfo.filter(d => d.new_version && d.id !== id && _.isEqual(d.tags,info.tags));
            const previous = await Promise.all(otherOld.map(d => loadDeck(d.src!)));
            if (previous.some(words => !words)) throw new Error('Unable to load the earlier syllabus.');
            const oldElsewhere = new Set(previous.flatMap(w => w ?? []));
            categories = [
                {label:'Stay at this level', words:words.filter(w=>oldWords.has(w))},
                {label:'Move into this level', words:words.filter(w=>!oldWords.has(w) && oldElsewhere.has(w))},
                {label:'New to the syllabus', words:words.filter(w=>!oldWords.has(w) && !oldElsewhere.has(w))},
                {label:'Move to another level', words:original.filter(w=>!newWords.has(w) && elsewhere.has(w))},
                {label:'Leave the syllabus', words:original.filter(w=>!elsewhere.has(w))},
            ];
            const loaded = app.deckData[next.id] ?? await app.getInitDeckDataById(next.id);
            if (!loaded) throw new Error('Unable to load this deck.');
            destination = loaded;
            conflicts = mapOldCards(app.deckData[id],destination).conflicts;
            choices = Object.fromEntries(conflicts.filter(c => destination.syllabusSenses?.[c.targetId]).map(c => [c.oldId,'both']));
            open = true; error = '';
        } catch(e) {error = String(e);}
        finally {busy = false;}
    }
    function prepare() {
        if (!next) return;
        const merged = mergeEdition(app.deckData[id],destination,oldWords,newWords,!!app.deckData[next.id],choices);
        ids = merged.ids;
        const decks = _.cloneDeep(app.deckData);
        delete decks[id];
        prefersSync = merged.target.wordSync !== false;
        merged.target.wordSync = true;
        decks[next.id] = merged.target;
        draft = decks;
        open = false;
    }
    async function apply(enabled:boolean) {
        if (!draft || !next) return;
        draft[next.id].wordSync = app.meta.wordSyncPaused ? prefersSync : enabled;
        for (const data of Object.values(draft)) {
            if (data.subDeckIds) data.subDeckIds = [...new Set(data.subDeckIds.map(sub => sub === id ? next.id : sub))];
        }
        const decks = draft;
        await app.commitDeckChange(revision,() => {
            app.deckData = decks;
            app.decks = [...new Set(app.decks.map(d => d === id ? next.id : d))];
            app.reviewLogs = app.reviewLogs.map(log => log.deckId === id && ids[log.cardId] !== undefined ?
                {...log, deckId:next.id, cardId:ids[log.cardId]} : log);
        });
        onDone(next.id);
    }
</script>
{#if next && app.deckData[id] && !app.deckData[id].hideNewVersionNotice}
    <aside><div><strong>New version available</strong><div>2026 exam syllabus</div></div>
        <button class="button" disabled={busy} onclick={preview}>Preview update</button></aside>
    {#if error}<p role="alert">{error}</p>{/if}
    {#if open}
        <Popup isOpen={open} onClose={() => open = false}>
            <h2>Update {info?.title}</h2>
            <p>2021 standard → 2026 exam syllabus</p>
            <div class="summary">
                <div><strong>{categories[0]?.words.length ?? 0}</strong><span>Stay</span></div>
                <div><strong>{(categories[1]?.words.length ?? 0) + (categories[2]?.words.length ?? 0)}</strong><span>Added to this level</span></div>
                <div><strong>{(categories[3]?.words.length ?? 0) + (categories[4]?.words.length ?? 0)}</strong><span>Leave this level</span></div>
            </div>
            <h3>Syllabus details</h3>
            {#each categories as category}
                <details><summary>{category.words.length} · {category.label}</summary><p>{category.words.join('、')}</p></details>
            {/each}
            <p>Words leaving this level stay in your deck as ignored cards. You can restore them in the deck editor. They still share progress when sync is enabled.</p>
            {#if conflicts.length}
                <h3>Choose which progress or edits to keep</h3>
                <button class="button" onclick={() => choices = Object.fromEntries(conflicts.map(c => [c.oldId,'both']))}>Keep both copies for all</button>
                {#each conflicts as c}<label>{c.word} · {destination.syllabusSenses?.[c.targetId]?.reading || destination.customEntry?.[c.targetId]?.r || ''}
                    <small>Previous: {app.deckData[id].schedule[c.oldId]?.reps ?? 0} reviews · 2026: {destination.schedule[c.targetId]?.reps ?? 0} reviews</small>
                    <select bind:value={choices[c.oldId]}><option value="">Choose…</option><option value="current">Use installed 2026 copy</option><option value="previous">Use previous edition</option><option value="both">Keep both independently</option></select>
                </label>{/each}
            {/if}
            <footer><button class="button invert" onclick={() => open = false}>Cancel</button>
            <button class="button" disabled={conflicts.some(c => !choices[c.oldId])} onclick={prepare}>Continue</button></footer>
        </Popup>
    {/if}
    {#if draft}
        <SyncPreview decks={draft} focusId={next.id} heading="Confirm deck update" paused={!!app.meta.wordSyncPaused}
            enabled={prefersSync && !app.meta.wordSyncPaused} onClose={() => draft = undefined} onApply={apply}/>
    {/if}
{/if}
<style>
    .summary {display:flex;gap:.7em;flex-wrap:wrap;margin:1em 0} .summary div {flex:1;min-width:7em;padding:.7em;border-radius:.5em;background:var(--theme-surface,#eee);border:1px solid var(--theme-border,#ccc)} .summary strong,.summary span {display:block}
    aside {display:flex; gap:.8rem; align-items:center; flex-wrap:wrap; padding:1rem;
        margin:2.25rem auto 1rem; width:min(90%, 44rem); box-sizing:border-box;
        background:color-mix(in srgb, #e9ad24 20%, var(--theme-surface, white)); border-radius:.5em}
    aside button {margin-left:auto}
    details {padding:.4rem 0}
    details summary {cursor:pointer}
    details p {max-height:9em;overflow:auto}
    label {display:grid;gap:.35em;margin:.75em 0}
    select {width:fit-content;max-width:100%;padding:.45em;border-radius:.4em}
    footer {display:flex;flex-wrap:wrap;justify-content:flex-end;gap:.6em;margin-top:1em}
</style>

<script lang="ts">
    import {indexWords, needsChoice, reconcileWord, scheduleChoices, type WordCopy} from '$lib/wordSync';
    import type {DeckData} from '$lib/app';
    import Popup from './Popup.svelte';

    export let decks: Record<string, DeckData>;
    export let focusId: string | undefined = undefined;
    export let heading: string;
    export let paused = false;
    export let enabled = !paused;
    export let onClose: () => void;
    export let onApply: (enabled: boolean) => Promise<void>;
    let choices: Record<string,string> = {};
    let query = '';
    let busy = false;
    let error = '';
    $: groups = [...indexWords(decks).entries()].filter(([,copies]) =>
        copies.length > 1 && (!focusId || copies.some(copy => copy.deckId === focusId)));
    $: conflicts = groups.filter(([,copies]) => needsChoice(copies));
    $: pending = enabled && !paused && conflicts.some(([key]) => !choices[key]);
    $: shown = groups.filter(([,copies]) => copies.some(c => (c.data.deck[c.cardId] + label(c)).includes(query)));
    let limit = 50;
    function label(c: WordCopy) { return c.data.label || c.deckId; }
    function selectAll(value: string) {
        choices = Object.fromEntries(conflicts.map(([key,copies]) => {
            const latest = scheduleChoices(copies).sort((a,b) => new Date(b.data.schedule[b.cardId].last_review ?? 0).getTime() - new Date(a.data.schedule[a.cardId].last_review ?? 0).getTime())[0];
            return [key, value === 'latest' && latest ? String(copies.indexOf(latest)) : 'independent'];
        }));
    }
    async function confirm() {
        if (busy || pending) return;
        busy = true;
        try {
            if (enabled && !paused) {
                for (const [key,copies] of groups) {
                    const choice = choices[key];
                    reconcileWord(copies, choice === 'independent' ? choice : choice ? copies[Number(choice)] : undefined);
                }
            }
            await onApply(enabled);
        } catch (e) { error = String(e); }
        finally { busy = false; }
    }
</script>

<Popup isOpen={true} onClose={() => { if (!busy) onClose(); }}>
    <h2>{heading}</h2>
    <slot />
    <label><input type="checkbox" bind:checked={enabled} disabled={paused || busy}/> Sync progress with matching words in other decks</label>
    {#if paused}<p>Word sync is paused in Settings.</p>{/if}
    {#if enabled && !paused}
        <p>{groups.length} matching {groups.length === 1 ? 'word' : 'words'}. Reviewing a word in either deck updates its schedule in both, even if one copy is ignored.</p>
        {#if groups.length}
            <input type="search" placeholder="Find a word or deck" aria-label="Find a word or deck" bind:value={query} oninput={() => limit = 50}/>
            {#if conflicts.length}
                <p>{conflicts.length} words need a choice.</p>
                <button onclick={() => selectAll('independent')}>Keep all independent</button>
                <button onclick={() => selectAll('latest')}>Use latest reviewed for all</button>
            {/if}
            <ul>{#each shown.slice(0,limit) as [key,copies]}
                <li><strong>{copies[0].data.deck[copies[0].cardId]}</strong>
                    <small>{copies.map(c => label(c) + (c.data.ignoredIds?.includes(c.cardId) ? ' (ignored)' : '')).join(' · ')}</small>
                    {#if needsChoice(copies)}
                        <select aria-label={'Progress for ' + copies[0].data.deck[copies[0].cardId]} bind:value={choices[key]}>
                            <option value="">Choose progress…</option>
                            <option value="independent">Study independently</option>
                            {#each copies as c, i}
                                <option value={String(i)} disabled={!c.data.schedule[c.cardId] && scheduleChoices(copies).length > 0}>{label(c)} · {c.data.customEntry?.[c.cardId]?.r || ''} {c.data.customEntry?.[c.cardId]?.m || ''} · {c.data.schedule[c.cardId] ? 'Due ' + new Date(c.data.schedule[c.cardId].due).toLocaleDateString() : 'New'}</option>
                            {/each}
                        </select>
                    {/if}
                </li>
            {/each}</ul>
            {#if shown.length > limit}<button onclick={() => limit += 50}>Show more words</button>{/if}
        {/if}
    {/if}
    {#if error}<p role="alert">{error}</p>{/if}
    <footer><button disabled={busy} onclick={onClose}>Cancel</button><button disabled={pending || busy} onclick={confirm}>Confirm</button></footer>
</Popup>

<style>
    h2 {margin-top: 0} ul {list-style:none; padding:0; max-height:32vh; overflow:auto}
    li {padding:.45em 0; border-bottom:1px solid var(--theme-border,#ccc)}
    small {display:block; overflow-wrap:anywhere} select {max-width:100%}
    footer {display:flex; justify-content:flex-end; gap:.6em; margin-top:1em}
</style>

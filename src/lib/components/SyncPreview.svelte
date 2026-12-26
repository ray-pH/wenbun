<script lang="ts">
    import {indexWords, hasDifferentSenses, needsChoice, reconcileWord, scheduleChoices, type WordCopy} from '$lib/wordSync';
    import {DeckInfo, deckSubtitle, hasMixedHskEditions} from '../constants';
    import type {DeckData} from '$lib/app';
    import Popup from './Popup.svelte';

    export let decks: Record<string, DeckData>;
    export let focusId: string | undefined = undefined;
    export let heading: string;
    export let conflictsOnly = false;
    export let paused = false;
    export let enabled = !paused;
    export let onClose: () => void;
    export let onApply: (enabled: boolean) => Promise<void>;
    let choices: Record<string,string> = {};
    let included: Record<string,boolean[]> = {};
    function changeMember(key:string, copies:WordCopy[], index:number, checked:boolean) {
        const members = (included[key] ?? copies.map(() => true)).slice();
        members[index] = checked;
        included = {...included,[key]:members};
        choices = {...choices,[key]:''};
    }
    let query = '';
    let busy = false;
    let error = '';
    $: groups = [...indexWords(decks).entries()].filter(([,copies]) =>
        copies.some(copy => copy.deckId !== copies[0].deckId) && (!focusId || copies.some(copy => copy.deckId === focusId)));
    $: conflicts = groups.filter(([,copies]) => needsChoice(copies));
    $: for (const [key,copies] of conflicts) {
        if (!(key in choices) && hasDifferentSenses(copies)) choices[key] = 'independent';
    }
    $: pending = enabled && !paused && conflicts.some(([key]) => !choices[key]);
    $: conflictKeys = new Set(conflicts.map(([key]) => key));
    $: visibleGroups = conflictsOnly ? conflicts : [...conflicts, ...groups.filter(([key]) => !conflictKeys.has(key))];
    $: shown = visibleGroups.filter(([,copies]) => copies.some(c => (c.data.deck[c.cardId] + label(c)).includes(query)));
    let limit = 50;
    const showEditions = hasMixedHskEditions(Object.keys(decks));
    const builtinLabels = new Map(DeckInfo.map(d => [d.id, d.title + ' ' + deckSubtitle(d, showEditions)]));
    function label(c: WordCopy) { return builtinLabels.get(c.deckId) ?? c.data.label ?? c.deckId; }
    function senseLabel(c:WordCopy) {
        const custom = c.data.customEntry?.[c.cardId];
        const syllabus = c.data.syllabusSenses?.[c.cardId];
        return [custom?.r ?? syllabus?.reading, custom?.m ?? syllabus?.usage].filter(Boolean).join(' · ') || 'Default dictionary entry';
    }
    function selectAll(value: string) {
        included = {};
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
                    const members = included[key];
                    const selected = copies.filter((_,i) => members?.[i] !== false);
                    const separate = copies.filter((_,i) => members?.[i] === false);
                    if (separate.length) reconcileWord(separate,'independent');
                    if (selected.length) reconcileWord(selected, choice === 'independent' ? choice : choice ? copies[Number(choice)] : undefined);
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
        {#if conflictsOnly}
            <p>Choose how to resolve the cards below. Other compatible matches can share progress automatically.</p>
        {:else if groups.length}
            <p>{groups.length} matching {groups.length === 1 ? 'word' : 'words'}. Matching cards share schedules, including ignored copies.</p>
        {:else}
            <p>No matching words in your other decks. This step won’t change any schedules in those decks.</p>
        {/if}
        {#if groups.length}
            <input type="search" placeholder="Find a word or deck" aria-label="Find a word or deck" bind:value={query} oninput={() => limit = 50}/>
            {#if conflicts.length}
                <p>{conflicts.length} {conflicts.length === 1 ? 'word needs' : 'words need'} a choice.</p>
                <div class="actions">
                    <button class="button invert" onclick={() => selectAll('independent')}>Keep all independent</button>
                    <button class="button invert" onclick={() => selectAll('latest')}>Use latest reviewed for all</button>
                </div>
            {/if}
            <ul>{#each shown.slice(0,limit) as [key,copies]}
                <li><strong>{copies[0].data.deck[copies[0].cardId]}</strong>
                    <small>{copies.map(c => label(c) + (c.data.ignoredIds?.includes(c.cardId) ? ' (ignored)' : '')).join(' · ')}</small>
                    {#if conflictKeys.has(key)}
                        {#if hasDifferentSenses(copies)}
                            <fieldset><legend>Which copies have the same meaning?</legend>
                                {#each copies as c,i}
                                    <label><input type="checkbox" checked={included[key]?.[i] !== false}
                                        onchange={event => changeMember(key,copies,i,event.currentTarget.checked)}/>
                                        {label(c)} · {senseLabel(c)}
                                    </label>
                                {/each}
                            </fieldset>
                        {/if}
                        <select aria-label={'Progress for ' + copies[0].data.deck[copies[0].cardId]} bind:value={choices[key]}>
                            <option value="">Choose progress…</option>
                            <option value="independent">Study independently</option>
                            {#each copies as c, i}
                                <option value={String(i)} disabled={included[key]?.[i] === false || (!c.data.schedule[c.cardId] && scheduleChoices(copies.filter((_,j) => included[key]?.[j] !== false)).length > 0)}>{label(c)} · {senseLabel(c)} · {c.data.schedule[c.cardId] ? 'Due ' + new Date(c.data.schedule[c.cardId].due).toLocaleDateString() : 'New'}</option>
                            {/each}
                        </select>
                    {/if}
                </li>
            {/each}</ul>
            {#if shown.length > limit}<button class="button" onclick={() => limit += 50}>Show more words</button>{/if}
        {/if}
    {/if}
    {#if !enabled && !paused}<p>Word progress will stay separate across decks.</p>{/if}
    {#if query && !shown.length && enabled && !paused}<p>No words match your search.</p>{/if}
    {#if error}<p role="alert">{error}</p>{/if}
    <footer><button class="button invert" disabled={busy} onclick={onClose}>Cancel</button><button class="button" disabled={pending || busy} onclick={confirm}>Confirm</button></footer>
</Popup>

<style>
    h2 {margin-top: 0} ul {list-style:none; padding:0; max-height:32vh; overflow:auto}
    li {padding:.45em 0; border-bottom:1px solid var(--theme-border,#ccc)}
    small {display:block; overflow-wrap:anywhere} select {max-width:100%}
    input[type="search"], select {border:1px solid var(--theme-border,#a8b0b6);border-radius:.4em;padding:.45em .6em}
    button:disabled {opacity:.6;cursor:default}
    fieldset {margin:.5em 0} fieldset label {display:block}
    .actions, footer {display:flex; flex-wrap:wrap; gap:.6em}
    footer { justify-content:flex-end; margin-top:1em}
</style>

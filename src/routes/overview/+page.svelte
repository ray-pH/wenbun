<script lang="ts">
    import { base } from '$app/paths';
    import TopBar from "$lib/components/TopBar.svelte";
    import { App, ReviewMode } from "$lib/app";
    import { onMount } from "svelte";
    import DeckMigration from '$lib/components/DeckMigration.svelte';
    import Loading from '$lib/components/Loading.svelte';
    import { ExtraStudyMode, ExtraStudyType } from '$lib/appExtraStudyHandler';
    import { goto } from '$app/navigation';
    
    export let data: {deckId?: string};
    
    const LOCALSTORAGE_KEY_EXTRA_STUDY_COUNT_PREFIX = 'extraStudyCount-';
    const LOCALSTORAGE_KEY_EXTRA_STUDY_TYPE_PREFIX = 'extraStudyType-';
    const LOCALSTORAGE_KEY_EXTRA_STUDY_GROUP_PREFIX = 'extraStudyGroup-';
    const LOCALSTORAGE_KEY_EXTRA_STUDY_MODE_PREFIX = 'extraStudyMode-';
    
    let app = new App();
    let isInitialized = false;
    let isTodayDone = false;
    let isNoMoreReview = false;
    let isNewCardsStillExist = true;
    let isOnlineProfileLoaded = false;
    let isMetaDeck = false;
    let subDeckIds: string[] = [];
    let deckId = data.deckId||null;
    onMount(async () => {
        await app.init(deckId);
        initComponent();
        const changed = await app.initProfile(deckId);
        isOnlineProfileLoaded = true;
        if (changed) initComponent();
    })
    
    function initComponent() {
        app = app;
        extraStudyGroup = app.deckData[data.deckId ?? '']?.groups[0]?.label ?? '';
        isInitialized = true;
        isTodayDone = app.getNextCard(data.deckId ?? '') === undefined;
        isNoMoreReview = app.getNextCard(data.deckId ?? '', ReviewMode.ReviewOnly) === undefined;
        studyNewCardCount = app.getConfig(deckId).newCardPerDay;
        isNewCardsStillExist = app.getNewCardsCount(data.deckId ?? '') > 0;
        isMetaDeck = app.isDeckMeta(data.deckId ?? '');
        if (isMetaDeck) subDeckIds = app.deckData[data.deckId ?? '']?.subDeckIds ?? [];
        loadExtrastudyParams();
    }
    
    $: deckInfo = app.getDeckInfo(data.deckId ?? '');
    
    $: deckProgress = app.getDeckProgress(deckInfo.id);
    $: progressBarData = app.getDeckProgressNormalized(deckInfo.id);
    $: progress = deckProgress.youngCount + deckProgress.matureCount;
    $: progressTotal = deckProgress.totalCount - deckProgress.ignoredCount;
    $: isSeparateLearnAndReview = app.getConfig(deckId).isSeparateLearnAndReview;
    
    let extraStudyAccordionState = false;
    let extraStudyCount = 20;
    let extraStudyType = ExtraStudyType.StudiedCards;
    let extraStudyGroup = '';
    let extraStudyMode = ExtraStudyMode.Normal;
    function loadExtrastudyParams() {
        extraStudyCount = parseInt(localStorage.getItem(LOCALSTORAGE_KEY_EXTRA_STUDY_COUNT_PREFIX+data.deckId) ?? '20');
        extraStudyType = localStorage.getItem(LOCALSTORAGE_KEY_EXTRA_STUDY_TYPE_PREFIX+data.deckId) as ExtraStudyType ?? ExtraStudyType.StudiedCards;
        extraStudyGroup = localStorage.getItem(LOCALSTORAGE_KEY_EXTRA_STUDY_GROUP_PREFIX+data.deckId) ?? '';
        extraStudyMode = localStorage.getItem(LOCALSTORAGE_KEY_EXTRA_STUDY_MODE_PREFIX+data.deckId) as ExtraStudyMode ?? ExtraStudyMode.Normal;
    }
    function storeExtrastudyParams() {
        localStorage.setItem(LOCALSTORAGE_KEY_EXTRA_STUDY_COUNT_PREFIX+data.deckId, extraStudyCount.toString());
        localStorage.setItem(LOCALSTORAGE_KEY_EXTRA_STUDY_TYPE_PREFIX+data.deckId, extraStudyType);
        localStorage.setItem(LOCALSTORAGE_KEY_EXTRA_STUDY_GROUP_PREFIX+data.deckId, extraStudyGroup);
        localStorage.setItem(LOCALSTORAGE_KEY_EXTRA_STUDY_MODE_PREFIX+data.deckId, extraStudyMode);
    }
    $: extraStudyConfig = {
        type: extraStudyType,
        count: extraStudyCount,
        group: extraStudyGroup,
        mode: extraStudyMode,
    }
    $: extraStudyDesc = app.extraStudyHandler.getDescription(deckInfo.id, extraStudyConfig);
    function startExtraStudy() {
        storeExtrastudyParams();
        const cardIds = app.extraStudyHandler.getCardIds(deckInfo.id, extraStudyConfig);
        app.extraStudyHandler.startExtraStudy(deckInfo.id, cardIds, extraStudyConfig.mode);
    }
    
    let quickAdjustAccordionState = false;
    let quickAdjustNewCardLimit = 0;
    let quickAdjustPreviouslyStudiedCardLimit = 0;
    let quickAdjustReviewCardLimit = 0;
    async function quickAdjust() {
        app.adjustCardLimit(deckInfo.id, quickAdjustNewCardLimit, quickAdjustPreviouslyStudiedCardLimit, quickAdjustReviewCardLimit);
        quickAdjustNewCardLimit = 0;
        quickAdjustPreviouslyStudiedCardLimit = 0;
        quickAdjustReviewCardLimit = 0;
        await app.save();
        initComponent();
    }
    
    let studyNewCardCount = 0;
    function gotoReviewOnlyReview() {
        if (!data.deckId) return;
        const path = `${base}/review`;
        const queryParams = new URLSearchParams();
        queryParams.set("id", data.deckId);
        queryParams.set("reviewMode", ReviewMode.ReviewOnly);
        goto(`${path}?${queryParams}`);
    }
    function gotoNewOnlyReview() {
        if (!data.deckId) return;
        app.resetWarmUps(data.deckId);
        app.tweakNewCardCount(data.deckId, studyNewCardCount);
        app.save(true);
        const path = `${base}/review`;
        const queryParams = new URLSearchParams();
        queryParams.set("id", data.deckId);
        queryParams.set("reviewMode", ReviewMode.LearnOnly);
        goto(`${path}?${queryParams}`);
    }
</script>

<TopBar title="Overview" deckId={data.deckId}></TopBar>
{#if isOnlineProfileLoaded && deckId}
    {#key deckId}<DeckMigration {app} id={deckId} onDone={id => window.location.assign(base + '/overview?id=' + encodeURIComponent(id))}/>{/key}
{/if}
<div class="container">
    {#if isInitialized}
        <div class="deck-info">
            <span class="deck-card-title">{deckInfo.title}</span>
            <span class="deck-card-subtitle">{deckInfo.subtitle}</span>
            <div class="loading">
                {#if !isOnlineProfileLoaded}
                    <Loading/>
                {/if}
            </div>
        </div>
        {#if isMetaDeck}
            <div class="subdeck-container">
                {#each subDeckIds as id}
                    <div class="subdeck-card">
                        {app.getDeckInfo(id).title}
                        {app.getDeckInfo(id).subtitle}
                    </div>
                {/each}
            </div>
        {/if}
        <div class="table-container">
            <table class="count-table"><tbody>
                {#if !isSeparateLearnAndReview}
                    <tr class="row-count-new">
                        <td>New</td>
                        <td class="count">{app.recursiveMetaDeckCount(deckInfo.id, app.getScheduledNewOrWarmUpCardsCount.bind(app))}</td>
                    </tr>
                {/if}
                <tr class="row-count-learn-relearn">
                    <td>Learning</td>
                    <td class="count">{app.recursiveMetaDeckCount(deckInfo.id, app.getLearningRelearningCardsCount.bind(app))}</td>
                </tr>
                <tr class="row-count-previously-studied">
                    <td>Previously Studied</td>
                    <td class="count">{app.recursiveMetaDeckCount(deckInfo.id, app.getScheduledPreviouslyStudiedCardsCount.bind(app))}</td>
                </tr>
                <tr class="row-count-review">
                    <td>Review</td>
                    <td class="count">{app.recursiveMetaDeckCount(deckInfo.id, app.getScheduledReviewCardsCount.bind(app))}</td>
                </tr>
            </tbody></table>
        </div>
        <div class="progress-container">
            <div class="section-title">Progress</div>
            <div class="progress-bar-container">
                <div class="bar ignored" style="width: {progressBarData.ignored}%" title="Ignored"></div>
                <div class="bar previously-studied" 
                    style="width: {progressBarData.previouslyStudied}%" title="Previously Studied"></div>
                <div class="bar young" style="width: {progressBarData.young}%" title="Young"></div>
                <div class="bar mature" style="width: {progressBarData.mature}%" title="Mature"></div>
                <div class="bar rest" style="width: {progressBarData.rest}%"></div>
            </div>
            <div>
                <span>{progress}</span>
                <span style="opacity: 0.5;"> / {progressTotal}</span>
            </div>
        </div>
        {#if isMetaDeck}
            <div class="info-container">
                Meta deck is still experimental. Quick adjust and extra study are disabled.
            </div>
        {/if}
        <div class="section-container">
            <button onclick={() => quickAdjustAccordionState = !quickAdjustAccordionState} class="section-title-button" disabled={isMetaDeck}>
                <div class="section-title">Quick Adjust</div>
                <div>
                    <i class="fa-solid" class:fa-chevron-down={quickAdjustAccordionState} class:fa-chevron-right={!quickAdjustAccordionState}></i>
                </div>
            </button>
            {#if quickAdjustAccordionState && !isMetaDeck}
                <div class="section-help">
                    *Adjustment can be negative
                </div>
                {#if !isSeparateLearnAndReview}
                <div class="section-row">
                    <div>Change today's <b>new card</b> limit by</div>
                    <div>
                        <input type="number" bind:value={quickAdjustNewCardLimit} class="short-input">
                    </div>
                </div>
                {/if}
                <div class="section-row">
                    <div>Change today's <b>previously studied</b> card limit by</div>
                    <div>
                        <input type="number" bind:value={quickAdjustPreviouslyStudiedCardLimit} class="short-input">
                    </div>
                </div>
                <div class="section-row">
                    <div>Change today's <b>review</b> limit by</div>
                    <div>
                        <input type="number" bind:value={quickAdjustReviewCardLimit} class="short-input">
                    </div>
                </div>
                <button class="button" onclick={() => quickAdjust()}>
                    Adjust
                </button>
            {/if}
        </div>
        <div class="section-container">
            <button onclick={() => extraStudyAccordionState = !extraStudyAccordionState} class="section-title-button" disabled={isMetaDeck}>
                <div class="section-title">Extra Study</div>
                <div>
                    <i class="fa-solid" class:fa-chevron-down={extraStudyAccordionState} class:fa-chevron-right={!extraStudyAccordionState}></i>
                </div>
            </button>
            {#if extraStudyAccordionState && !isMetaDeck}
                <div class="section-help">
                    Study more without affecting the SRS schedule
                </div>
                <div class="section-row">
                    <div>Count :</div>
                    <input type="number" bind:value={extraStudyCount}>
                </div>
                <div class="section-row">
                    <div>Type :</div>
                    <div>
                        <select bind:value={extraStudyType}>
                            {#each Object.values(ExtraStudyType) as type}
                                <option value={type}>{type}</option>
                            {/each}
                        </select>
                    </div>
                </div>
                {#if extraStudyType === ExtraStudyType.Group}
                    <div class="section-row">
                        <div>Group :</div>
                        <div>
                            <select bind:value={extraStudyGroup}>
                                {#each app.getGroupLabels(deckInfo.id) as label}
                                    <option value={label}>{label}</option>
                                {/each}
                            </select>
                        </div>
                    </div>
                {/if}
                <div class="section-row">
                    <div>Mode :</div>
                    <div>
                        <select bind:value={extraStudyMode}>
                            <option value={ExtraStudyMode.Normal}>Normal</option>
                            <option value={ExtraStudyMode.Dictation}>Dictation (experimental)</option>
                        </select>
                    </div>
                </div>
                <div class="section-description">
                    <span class="desc">{extraStudyDesc.desc}</span>
                    <span class="subdesc">{extraStudyDesc.subdesc}</span>
                </div>
                <button class="button" onclick={() => startExtraStudy()}>
                    Extra Study
                </button>
            {/if}
        </div>
    {/if}
</div>
<div class="bottom-bar">
    {#if !isSeparateLearnAndReview}
        <a class="button" href="{base}/review?id={deckInfo.id}" class:disabled={isTodayDone}>
            {#if isTodayDone}
                You're done for today
            {:else}
                Study
            {/if}
        </a>
    {:else}
        <div class="study-bottom-button-container">
            <button class="button" onclick={() => gotoNewOnlyReview()} class:disabled={!isNewCardsStillExist}>
                Learn New Cards
            </button>
            <input type="number" bind:value={studyNewCardCount}>
        </div> 
        <button class="button" onclick={() => gotoReviewOnlyReview()} class:disabled={isNoMoreReview}>
            {#if isTodayDone}
                You're done for today
            {:else}
                Review
            {/if}
        </button>
    {/if}
</div>

<style>
    .container {
        display: flex;
        flex-direction: column;
        align-items: center;
        margin-top: 2em;
        gap: 1em;
        margin-bottom: 10em;
    }
    .deck-info {
        position: relative;
        font-size: 1.2em;
        font-weight: bold;
        .deck-card-subtitle {
            font-weight: normal;
            color: var(--theme-overview-deck-subtitle, var(--theme-muted, #00000080));
        }
    }
    .count-table {
        column-gap: 1em;
        border-spacing: 2em 0;
        .count {
            color: var(--color);
        }
        .row-count-learn-relearn {
            --color: var(--wenbun-red);
        }
        .row-count-review {
            --color: var(--wenbun-green);
        }
        .row-count-new {
            --color: var(--wenbun-blue);
        }
        .row-count-previously-studied {
            --color: var(--wenbun-orange);
        }
    }
    .section-title {
        font-weight: bold;
    }
    .section-title-button {
        all: unset;
        display: flex;
        align-items: center;
        padding-bottom: 0.5em;
        margin-bottom: 0.5em;
        width: 90vw;
        max-width: 22em;
        justify-content: space-between;
        cursor: pointer;
        border-bottom: 1px solid var(--theme-overview-section-border, var(--theme-border, #00000020));
    }
    .section-title-button:disabled {
        opacity: 0.5;
        pointer-events: none;
    }
    
    .progress-container {
        margin-top: 1em;
    }
    .progress-bar-container {
        width: 90vw;
        max-width: 22em;
        display: flex;
        margin: 0.5em 0;
        .bar {
            display: inline-block;
            height: 0.7em;
            background-color: var(--color);
            &.ignored { --color: gray; }
            &.previously-studied { --color: var(--wenbun-orange); }
            &.young { --color: var(--wenbun-green); }
            &.mature { --color: var(--wenbun-blue); }
            &.rest { --color: #C0C0C0; }
        }
    }
    
    .section-container {
        padding: 1em;
        .section-row {
            max-width: 22em;
            gap: 0.5em;
            margin-bottom: 0.2em;
            display: flex;
            flex-direction: row;
            align-items: center;
            justify-content: space-between;
        }
        .section-description {
            max-width: 22em;
        }
        .section-help {
            color: var(--theme-overview-section-help, var(--theme-muted, #00000090));
            margin-bottom: 0.6em;
        }
        .section-description {
            margin: 0.6em 0;
            .subdesc {
                color: var(--theme-overview-section-subdescription, var(--theme-muted, #00000090));
            }
        }
    }
    
    .bottom-bar {
        position: fixed;
        width: 100vw;
        bottom: 0;
        padding: 0 1em;
        padding-bottom: 1em;
        box-sizing: border-box;
        background-color: var(--theme-overview-bottom-background, var(--theme-background, #E0E0E0));
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0.8em;
        .button {
            height: 3em;
            max-width: 25em;
            width: 82vw;
        }
    }
    
    .study-bottom-button-container {
        display: flex;
        flex-direction: row;
        max-width: 24em;
        width: 82vw;
        gap: 0.5em;
        input {
            width: 3em;
            font-size: 1.2em;
            text-align: center;
        }
    }
    
    .loading {
        position: absolute;
        left: -3em;
        top: 40%;
    }
    
    .short-input {
        width: 3em;
    }
    
    .info-container {
        max-width: 22em;
        background-color: var(--theme-overview-info-background, var(--theme-surface, white));
        padding: 0.5em;
        border-radius: 0.5em;
    }
    
    .subdeck-container {
        display: flex;
        flex-direction: row;
        flex-wrap: wrap;
        gap: 1em;
        max-width: 30em;
        align-items: center;
        justify-content: center;
        margin-bottom: 1em;
    }
    .subdeck-card {
        background-color: var(--theme-overview-subdeck-background, var(--theme-surface, white));
        padding: 0.5em;
        border-radius: 0.5em;
    }
</style>
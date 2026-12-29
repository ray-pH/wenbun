<script lang="ts">
    import { base } from "$app/paths";
    import DeckPreview from "$lib/components/DeckPreview.svelte";
    import TopBar from "$lib/components/TopBar.svelte";
    import { CUSTOM_DECK_INPUT_TYPE, CustomDeckParser, DEFAULT_CUSTOM_DECK, type CustomDeck } from "$lib/customDeck";
    import { onMount } from "svelte";
    import SettingsItem from "../settings/SettingsItem.svelte";
    import { App, type DeckData } from "$lib/app";
    import { goto } from "$app/navigation";

    import SyncPreview from "$lib/components/SyncPreview.svelte";
    import _ from "lodash";
    let extension: Record<string,DeckData> | undefined;
    let extensionRevision = 0;
    let extensionEnabled = false;
    import AddDeckPreview from "$lib/components/AddDeckPreview.svelte";
    let pending: {id: string, deck: DeckData, label: string} | undefined;
    const LOCAL_STORAGE_KEY = "customDeckInput";

    let app = new App();
    let parser = new CustomDeckParser(app);
    let input = "";
    let customDeck: CustomDeck = DEFAULT_CUSTOM_DECK;
    let issueCount = 0;
    let issueIds: number[] = [];
    let isShowIssuesOnly = false;
    let isAllowHanziWriterUnsupported = false;
    let addToExistingDeck = false;
    let existingDeckId = "";
    let allCustomDeckIdAndNamePairs: {id: string, label?: string}[] = [];
    
    let inputType = CUSTOM_DECK_INPUT_TYPE.Simple;
    let paramInputWordColumn: number = 1;
    let paramIgnoreSpecialCharacters = true;
    let paramIncludeReading = false;
    let paramIncludeMeaning = false;
    let paramReadingColumn: number = 2;
    let paramMeaningColumn: number = 3;
    let paramIgnoreCSVHeader = true;
    
    let _updateCounter = 0;
    function update() { _updateCounter++ }
    
    function onInputChanged() {
        window.requestAnimationFrame(() => {
            window.localStorage.setItem(LOCAL_STORAGE_KEY, input);
            const newParsed = getParsed();
            if (newParsed) {
                customDeck = {...customDeck, ...newParsed};
            }
            update();
        });
    }
    
    function getParsed(): Partial<CustomDeck> {
        switch (inputType) {
            case CUSTOM_DECK_INPUT_TYPE.Simple: return parser.parseSimple(input);
            case CUSTOM_DECK_INPUT_TYPE.CSV: return parser.parseCSV(input, {
                columnIndex: paramInputWordColumn,
                ignoreSpecialCharacters: paramIgnoreSpecialCharacters,
                importReading: paramIncludeReading,
                readingColumnIndex: paramReadingColumn,
                importMeaning: paramIncludeMeaning,
                meaningColumnIndex: paramMeaningColumn,
                ignoreHeader: paramIgnoreCSVHeader,
            });
            case CUSTOM_DECK_INPUT_TYPE.AnkiText: return parser.parseAnkiText(input, {
                columnIndex: paramInputWordColumn,
                ignoreSpecialCharacters: paramIgnoreSpecialCharacters,
                importReading: paramIncludeReading,
                readingColumnIndex: paramReadingColumn,
                importMeaning: paramIncludeMeaning,
                meaningColumnIndex: paramMeaningColumn,
                ignoreHeader: false,
            });
        }
    }
    
    async function uploadFile() {
        const payload = await app.fileManager.upload();
        if (payload === null || typeof payload.data !== "string") {
            window.alert("Failed to upload file.");
            return;
        } 
        input = payload.data;
        onInputChanged();
    }
    
    async function addDeck() {
        if (pending) return;
        if (customDeck.name.trim() === "") {
            window.alert("Deck name cannot be empty.");
            return;
        }
        if (issueCount > 0) {
            const confirm = window.confirm("You have issues in your deck. Card with issues will be ignored. Are you sure you want to add this deck?");
            if (!confirm) return;
        }
        const deckData = parser.getDeckData(customDeck);
        deckData.ignoredIds = issueIds;
        pending = {id: app.generateNewDeckId(), deck: deckData, label: customDeck.name};
    }
    
    async function addToDeck() {
        if (existingDeckId.trim() === "") {
            window.alert("Deck must be selected.");
            return;
        }
        if (issueCount > 0) {
            const confirm = window.confirm("You have issues in your deck. Card with issues will be ignored. Are you sure you want to add this deck?");
            if (!confirm) return;
        }
        extensionRevision = app.profileRevision;
        const previewApp = new App();
        previewApp.deckData = _.cloneDeep(app.deckData);
        previewApp.extendDeck(existingDeckId, customDeck.words, customDeck.customEntry, issueIds);
        extensionEnabled = !!previewApp.deckData[existingDeckId].wordSync;
        previewApp.deckData[existingDeckId].wordSync = true;
        extension = previewApp.deckData;
    }
    async function commitExtension(enabled:boolean) {
        if (!extension) return;
        const decks = extension;
        decks[existingDeckId].wordSync = app.meta.wordSyncPaused ? extensionEnabled : enabled;
        await app.commitDeckChange(extensionRevision,() => app.deckData = decks);
        goto(`${base}/`);
    }
    
    function updateParamBasedOnExistingDeck() {
        customDeck.lang = app.getDeckLanguage(existingDeckId);
        customDeck.isEnableCustomDictionary = app.isDeckUsingExtraDict(existingDeckId);
    }
    
    onMount(async () => {
        const cachedInput = window.localStorage.getItem(LOCAL_STORAGE_KEY);
        if (cachedInput) {
            input = cachedInput;
        }
        await app.init(null);
        initComponent();
        const changed = await app.initProfile(null);
        if (changed) initComponent();
    })
    function initComponent() {
        onInputChanged();
        app = app;
        allCustomDeckIdAndNamePairs = app.getAllCustomDeckIdAndNamePairs();
    }
    
</script>
{#if extension}
    <SyncPreview decks={extension} focusId={existingDeckId} heading="Add words to deck" enabled={extensionEnabled && !app.meta.wordSyncPaused}
        paused={!!app.meta.wordSyncPaused} onClose={() => extension = undefined} onApply={commitExtension}/>
{/if}
{#if pending}
    <AddDeckPreview {app} {...pending} onClose={() => pending = undefined} onAdded={() => goto(`${base}/`)}/>
{/if}

<TopBar title="Upload Custom Deck"></TopBar>
<div class="main-container">
    <div class="upload-container">
        <div class="section-title">Input</div>
        <div>
            <label>Format:
                <select bind:value={inputType} onchange={onInputChanged}>
                    <option value={CUSTOM_DECK_INPUT_TYPE.Simple}>Simple</option>
                    <option value={CUSTOM_DECK_INPUT_TYPE.AnkiText}>Anki Text</option>
                    <option value={CUSTOM_DECK_INPUT_TYPE.CSV}>CSV</option>
                </select>
            </label>
            <a href="{base}/upload-custom-deck/help" aria-label="Help" class="help-link">
                <i class="fa-solid fa-circle-question"></i>
            </a>
        </div>
        {#if inputType === CUSTOM_DECK_INPUT_TYPE.CSV}
            <div>
                <label> Ignore CSV Header:
                    <input type="checkbox" bind:checked={paramIgnoreCSVHeader} oninput={onInputChanged}>
                </label>
            </div>
        {/if}
        {#if inputType === CUSTOM_DECK_INPUT_TYPE.AnkiText || inputType === CUSTOM_DECK_INPUT_TYPE.CSV}
            <div>
                <label> Column Index:
                    <input type="number" bind:value={paramInputWordColumn} step="1" min="0" oninput={onInputChanged}>
                </label>
            </div>
            <div>
                <label> Ignore Special Character:
                    <input type="checkbox" bind:checked={paramIgnoreSpecialCharacters} oninput={onInputChanged}>
                </label>
            </div>
            <div>
                <label> Import Reading:
                    <input type="checkbox" bind:checked={paramIncludeReading} oninput={onInputChanged}>
                </label>
            </div>
            {#if paramIncludeReading}
                <div>
                    <label> Reading Column Index:
                        <input type="number" bind:value={paramReadingColumn} step="1" min="0" oninput={onInputChanged}>
                    </label>
                </div>
            {/if}
            <div>
                <label> Import Meaning:
                    <input type="checkbox" bind:checked={paramIncludeMeaning} oninput={onInputChanged}>
                </label>
            </div>
            {#if paramIncludeMeaning}
                <div>
                    <label> Meaning Column Index:
                        <input type="number" bind:value={paramMeaningColumn} step="1" min="0" oninput={onInputChanged}>
                    </label>
                </div>
            {/if}
        {/if}
        <textarea 
            bind:value={input} 
            oninput={onInputChanged}
            class="deck-textarea" placeholder="Enter deck text here"
        ></textarea>
        <button class="button" style="align-self: flex-end;" onclick={uploadFile}>
            <i class="fa-solid fa-upload"></i>&nbsp;
            Upload File
        </button>
    </div>
    <div class="preview-container">
        <div class="section-title">Preview</div>
        <div class="info-issue-container">
            {#if issueCount != 0}
                <div class="info-issue is-issue">
                    Found {issueCount} issue(s)
                </div>
                <button class="button" onclick={() => isShowIssuesOnly = !isShowIssuesOnly}>
                    {isShowIssuesOnly ? "Show All" : "Filter to Issues"}
                </button>
            {:else}
                <div class="info-issue">
                    No issues found.
                </div>
                <button class="button" style="visibility: hidden;">
                    &npsb;
                    <!-- this is here just to keep the layout consistent -->
                </button>
            {/if}
        </div>
        {#key _updateCounter}
            <div class="deck-preview-container">
                <DeckPreview
                    deck={customDeck}
                    customEntry={customDeck.customEntry}
                    filterShowIssueOnly={isShowIssuesOnly}
                    isAllowHanziWriterUnsupported={isAllowHanziWriterUnsupported}
                    bind:issueCount={issueCount}
                    bind:issueIds={issueIds}
                ></DeckPreview>
            </div>
        {/key}
    </div>
    <div class="config-container">
        <div class="section-title">Config</div>
        <div class="config-items">
            {#if addToExistingDeck}
                <SettingsItem key="deckName">
                    <select bind:value={existingDeckId} onchange={() => updateParamBasedOnExistingDeck()}>
                        {#each allCustomDeckIdAndNamePairs as {id, label}}
                            <option value={id}>{label}</option>
                        {/each}
                    </select>
                </SettingsItem>
            {:else}
                <SettingsItem key="deckName">
                    <div style="text-align: right;">
                        <input type="text" bind:value={customDeck.name}>
                        <div class="warning-text" style="color: #A64547;" class:hidden={customDeck.name.trim()}>
                            Deck name cannot be empty.
                        </div>
                    </div>
                </SettingsItem>
            {/if}
            <SettingsItem key="deckLanguage">
                <select bind:value={customDeck.lang} disabled={addToExistingDeck}>
                    <option value="zh">Mandarin</option>
                    <option value="yue">Cantonese</option>
                </select>
            </SettingsItem>
            <SettingsItem key="deckEnableCustomDictionary">
                <input type="checkbox" bind:checked={customDeck.isEnableCustomDictionary} onchange={onInputChanged} disabled={addToExistingDeck}>
            </SettingsItem>
            <SettingsItem key="allowHanziWriterUnsupported">
                <input type="checkbox" bind:checked={isAllowHanziWriterUnsupported}>
            </SettingsItem>
            <SettingsItem key="addToExistingDeck">
                <input type="checkbox" bind:checked={addToExistingDeck} onchange={onInputChanged}>
            </SettingsItem>
        </div>
    </div>
    <div class="add-deck-container">
        {#if addToExistingDeck}
            <button class="button" onclick={addToDeck}>
                    Add To Deck
            </button>
        {:else}
            <button class="button" onclick={addDeck}>
                    Add Deck
            </button>
        {/if}
    </div>
</div>

<style>
    .main-container {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        width: 90vw;
        max-width: 30em;
        margin: auto;
        margin-bottom: 2em;
    }
    textarea {
        font-size: 1em;
        width: 100%;
        height: 4em;
    }
    .warning-text {
        &.hidden {
            display: none;
        }
        color: var(--theme-upload-deck-warning-text, var(--theme-muted, #00000090));
        font-size: 0.8em;
        max-width: 15em;
    }
    .info-issue-container {
        display: flex;
        flex-direction: row;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 0.5em;
    }
    .section-title {
        font-weight: bold;
        margin-bottom: 0.5em;
    }
    .upload-container {
        margin-top: 2em;
        width: 100%;
        display: flex;
        flex-direction: column;
        align-items: start;
        justify-content: center;
        gap: 0.5em;
    }
    .preview-container {
        margin-top: 1em;
        width: 100%;
    }
    .config-container {
        margin-top: 1em;
        width: 100%;
    }
    .deck-preview-container {
        border-radius: 0.5em;
        height: 15em;
        overflow-y: scroll;
    }
    .config-items {
        display: flex;
        flex-direction: column;
        gap: 0.5em;
    }
    .info-issue.is-issue {
        color: #A64547;
    }
    .add-deck-container {
        width: 100%;
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        align-items: end;
    }
    .help-link {
        color: var(--wenbun-blue);
    }
    
</style>

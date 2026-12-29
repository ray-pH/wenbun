<script lang="ts">
    import { base } from '$app/paths';
    import { onDestroy, onMount, tick } from "svelte";
    import { applyColorScheme } from '$lib/theme';
    import { App, NewCardOrder, WritingMode, type DataExportReminderPeriod, type WenbunConfig } from "$lib/app";
    import TopBar from "$lib/components/TopBar.svelte";
    import _ from "lodash";
    import SettingsItem from "./SettingsItem.svelte";

    import * as FSRS from "ts-fsrs"
    import { getKeysRecursive, type DeepRequired } from "$lib/util";
    import { ChineseToneColorPalette } from "$lib/constants";
    import themes from '$lib/themes.json';
    import { ChineseMandarinReading } from '$lib/chinese';
    import ProfileLogin from './ProfileLogin.svelte';
    import { SyncMode, type ManualSyncStatus } from '$lib/profile';
    import '@khmyznikov/pwa-install';
    import type { PWAInstallElement } from '@khmyznikov/pwa-install';
    import { isTauri } from '@tauri-apps/api/core';
    import WordSyncSettings from "$lib/components/WordSyncSettings.svelte";
    import TopRevealBar from '$lib/components/TopRevealBar.svelte';
    import { afterNavigate, goto } from '$app/navigation';
    
    export let data: {leniency?: string, fadeDuration?: string, fromDeckId?: string, deckId?: string};
    
    let app = new App();
    let config: DeepRequired<WenbunConfig>;
    let initialConfig: DeepRequired<WenbunConfig>;
    let isPreviewingColorScheme = false;

    function restoreSavedColorScheme() {
        if (isPreviewingColorScheme) {
            applyColorScheme(app.getConfig(null).colorScheme);
            isPreviewingColorScheme = false;
        }
    }
    onDestroy(restoreSavedColorScheme);
    let unlinkedKeys: string[] = [];
    let initialUnlinkedKeys: string[] = [];
    let isOnlineProfileLoaded = false;
    let isLoggedIn = false;
    let dataExportReminderEnabled = true;
    let initialDataExportReminderEnabled = true;
    let dataExportReminderPeriod: DataExportReminderPeriod = 'daily';
    let initialDataExportReminderPeriod: DataExportReminderPeriod = 'daily';
    let pwaInstallComponent: PWAInstallElement;
    let searchQuery = '';
    
    $: fromDeckDeckInfo = app.getDeckInfo(data.fromDeckId ?? '');
    $: deckDeckInfo = app.getDeckInfo(data.deckId ?? '');
    $: topBarTitle = data.deckId && isAppInitialized && deckDeckInfo?.title
        ? `Settings - ${deckDeckInfo.title}${deckDeckInfo.subtitle ? ` ${deckDeckInfo.subtitle}` : ''}`
        : 'Settings';

    $: deckSettingsItemProps = ({
        isDeckSettings: !!data.deckId,
        isNotLinked: isNotLinkedToGlobalSettings,
        onReset: resetSettingToGlobal,
        onUnlink: unlinkSettingFromGlobal,
    });
    
    let isAppInitialized = false;
    let lastRouteKey = '';
    $: routeKey = `${data.deckId}|${data.fromDeckId}`;
    $: if (isAppInitialized && routeKey !== lastRouteKey) {
        lastRouteKey = routeKey;
        initComponent();
    }
    

    async function scrollToHashTarget() {
        await tick();
        const hash = window.location.hash.slice(1);
        if (!hash) return;
        try {
            document.getElementById(decodeURIComponent(hash))?.scrollIntoView({ block: 'start' });
        } catch {
            // Ignore malformed URL fragments.
        }
    }

    afterNavigate(() => {
        if (isAppInitialized) void scrollToHashTarget();
    });


    onMount(async () => {
        await app.init(null);
        isAppInitialized = true;
        initComponent();
        await scrollToHashTarget();
        const changed = await app.initProfile(null);
        isLoggedIn = app.profile.isLoggedIn;
        if (await app.profile.getSyncMode() === SyncMode.manual) {
            await app.profile.getManualSyncStatus(app);
        }
        isOnlineProfileLoaded = true;
        if (changed) initComponent();
        await scrollToHashTarget();
    })
    
    function initComponent() {
        restoreSavedColorScheme();
        config = _.cloneDeep(app.getConfig(data.deckId ?? null));
        initialConfig = _.cloneDeep(config);
        learningStepsString = config.learningSteps.join(" ");
        previouslyStudiedLearningStepsString = config.previouslyStudiedLearningSteps.join(" ");
        fsrsParamsString = config.FSRSParams.join(",");
        profileStr = app.exportProfileStr();
        initialProfileStr = profileStr;

        const reminderMeta = app.getDataExportReminderMeta();
        dataExportReminderEnabled = reminderMeta.isEnabled;
        initialDataExportReminderEnabled = reminderMeta.isEnabled;
        dataExportReminderPeriod = reminderMeta.period;
        initialDataExportReminderPeriod = reminderMeta.period;

        if (data.leniency) config.strokeLeniency = parseFloat(data.leniency);
        if (data.fadeDuration) config.strokeFadeDuration = parseInt(data.fadeDuration);
        app = app;
        
        if (data.deckId) {
            unlinkedKeys = [...getKeysRecursive(app.getDeckPartialConfig(data.deckId))];
            initialUnlinkedKeys = _.cloneDeep(unlinkedKeys);
        } else {
            unlinkedKeys = [];
            initialUnlinkedKeys = [];
        }
    }
    
    function isNotLinkedToGlobalSettings(path: string): boolean {
        return unlinkedKeys.includes(path);
    }

    function resetSettingToGlobal(path: string) {
        unlinkedKeys = unlinkedKeys.filter((k) => k !== path);
        const globalValue = _.get(app.getConfig(null), path);
        _.set(config, path, _.cloneDeep(globalValue));
        config = config;
    }

    function unlinkSettingFromGlobal(path: string) {
        if (!unlinkedKeys.includes(path)) {
            unlinkedKeys = [...unlinkedKeys, path];
        }
    }

    $: maximumInterval = config?.maximumInterval;
    $: isMaximumIntervalValid = Number.isSafeInteger(maximumInterval) && maximumInterval >= 1 && maximumInterval <= FSRS.default_maximum_interval;
    $: overMaximumIntervalCards = isAppInitialized && isMaximumIntervalValid
        ? app.scanOverMaximumIntervalCards(data.deckId || null, maximumInterval)
        : [];
    let isAdjustingIntervals = false;
    async function adjustMaximumIntervals() {
        if (isAdjustingIntervals || !isMaximumIntervalValid) return;
        const deckId = data.deckId || null;
        const limit = maximumInterval;
        const isUnlinked = unlinkedKeys.includes('maximumInterval');
        const count = app.scanOverMaximumIntervalCards(deckId, limit).length;
        if (count > 0 && !window.confirm(`Save the maximum interval and adjust ${count} review card${count === 1 ? '' : 's'}? Due dates will only move earlier, and some cards may become overdue. This cannot be undone.`)) return;
        isAdjustingIntervals = true;
        let settingSaved = false;
        try {
            if (deckId) {
                const savedConfig = app.getConfig(deckId);
                const savedKeys = [...getKeysRecursive(app.getDeckPartialConfig(deckId))].filter(key => key !== 'maximumInterval');
                if (isUnlinked) savedKeys.push('maximumInterval');
                savedConfig.maximumInterval = limit;
                await app.saveDeckConfig(deckId, savedConfig, savedKeys);
            } else {
                await app.saveConfig({ ..._.cloneDeep(app.config), maximumInterval: limit });
            }
            settingSaved = true;
            initialConfig = { ...initialConfig, maximumInterval: limit };
            if (deckId) {
                initialUnlinkedKeys = initialUnlinkedKeys.filter(key => key !== 'maximumInterval');
                if (isUnlinked) initialUnlinkedKeys = [...initialUnlinkedKeys, 'maximumInterval'];
            }
            await app.adjustOverMaximumIntervalCards(deckId, deckId ? limit : undefined);
        } catch (error) {
            console.error("Failed to save maximum interval or adjust review intervals", error);
            window.alert(settingSaved
                ? "The maximum interval was saved, but the cards could not be adjusted. Please try again."
                : "Could not save the maximum interval. Please check your settings and try again.");
        } finally {
            if (isPreviewingColorScheme) applyColorScheme(config.colorScheme);
            app = app;
            isAdjustingIntervals = false;
        }
    }
    $: isConfigChanged = !_.isEqual(config, initialConfig) || !_.isEqual(_.sortBy(unlinkedKeys), _.sortBy(initialUnlinkedKeys)) || dataExportReminderEnabled !== initialDataExportReminderEnabled || dataExportReminderPeriod !== initialDataExportReminderPeriod; async function saveConfig() { if (!isMaximumIntervalValid) return; app.setDataExportReminderMeta(dataExportReminderEnabled, dataExportReminderPeriod); if (data.deckId) { await app.saveDeckConfig(data.deckId, config, unlinkedKeys); } else {
            await app.saveConfig(config); } initialConfig = _.cloneDeep(config); initialUnlinkedKeys = _.cloneDeep(unlinkedKeys);
        initialDataExportReminderEnabled = dataExportReminderEnabled; initialDataExportReminderPeriod = dataExportReminderPeriod; } function discardChanges() { restoreSavedColorScheme(); config = _.cloneDeep(initialConfig); unlinkedKeys = _.cloneDeep(initialUnlinkedKeys); dataExportReminderEnabled = initialDataExportReminderEnabled; dataExportReminderPeriod = initialDataExportReminderPeriod; }
    async function resetConfigToDefault() { const confirm = window.confirm("Are you sure you want to reset to the default settings?"); if (!confirm) return; await app.resetConfigToDefault(); config = _.cloneDeep(app.getConfig(data.deckId ?? null)); initialConfig = _.cloneDeep(config); } async function resetDebugProfile(): Promise<void> { const confirm = window.confirm("Are you sure you want to reset to the debug profile?"); if (!confirm) return;
        await app.debug();
        app = app;
    }
    
    let selectedTonePreset = '';
    function loadChineseToneColorPreset(key: string) {
        const colors = (ChineseToneColorPalette as any)[key];
        if (colors) {
            config.zh.toneColors = [...colors];
        }
        selectedTonePreset = '';
    }
    
    let learningStepsString = "";
    let previouslyStudiedLearningStepsString = "";
    let fsrsParamsString = "";
    let isLearningStepsStringValid = true;
    let isPreviouslyStudiedLearningStepsStringValid = true;
    let isFSRSParamsStringValid = true;
    $: {
        if (config) {
            const learningStepsParts = learningStepsString.split(" ").map((s) => s.trim()).filter((s) => s);
            const isLearningStepStringValid = learningStepsParts.length < 4 && learningStepsParts.every((s) => s.match(/^\d+[m|d]$/));
            if (isLearningStepStringValid) {
                config.learningSteps = learningStepsParts as FSRS.Steps;
            }
            const previouslyStudiedLearningStepsParts = previouslyStudiedLearningStepsString.split(" ").map((s) => s.trim()).filter((s) => s);
            const isPreviouslyStudiedLearningStepsStringValid = previouslyStudiedLearningStepsParts.length < 4 && previouslyStudiedLearningStepsParts.every((s) => s.match(/^\d+[m|d]$/));
            if (isPreviouslyStudiedLearningStepsStringValid) {
                config.previouslyStudiedLearningSteps = previouslyStudiedLearningStepsParts as FSRS.Steps;
            }
            const fsrsParamsParts = fsrsParamsString.split(",").map((s) => s.trim()).filter((s) => s);
            const isFSRSParamsStringValid = fsrsParamsParts.length === 21 && fsrsParamsParts.every((s) => !isNaN(parseFloat(s)));
            if (isFSRSParamsStringValid) {
                config.FSRSParams = fsrsParamsParts.map((s) => parseFloat(s));
            }
        }
    }
    
    let isShowProfileTextbox = false;
    let profileStr = "";
    let initialProfileStr = "";
    $: isProfileStrChanged = profileStr !== initialProfileStr;
    function importProfileData() {
        app.tryImportProfileStr(profileStr).then((success) => {
            alertImportProfile(success);
        });
    }
    function tryUploadProfile() {
        app.tryUploadProfile().then((success) => {
            alertImportProfile(success);
        });
    }
    function alertImportProfile(success: boolean) {
        if (success) {
            window.alert("Successfully imported profile data");
        } else {
            window.alert("Failed to import profile data");
        }
    }
    
    function backConfirmCallback(): Promise<boolean> {
        return new Promise((resolve) => {
            if (!isConfigChanged) {
                resolve(true);
            } else {
                const confirm = window.confirm("You have unsaved changes. Are you sure you want to leave without saving?");
                resolve(confirm);
            }
        });
    }
    
    function showPWAInstallDialog() {
        if (pwaInstallComponent && typeof pwaInstallComponent.showDialog === 'function') {
           pwaInstallComponent.showDialog(true);
         }
    }
    
    function addKeyButton() {
        config.nextButtonKeyCodes = [ ...config.nextButtonKeyCodes, undefined ];
    }
    let editingKeyButtonIndex: number|undefined = undefined;
    function requestEditKeyButton(index: number) {
        editingKeyButtonIndex = index;
        const handler = (e: KeyboardEvent) => {
            e.preventDefault();
            window.removeEventListener("keydown", handler);
            if (e.code === 'Escape') {
                // cancel
            } else {
                // save
                config.nextButtonKeyCodes[index] = e.code;
            }
            editingKeyButtonIndex = undefined;
        };
        window.addEventListener("keydown", handler);
    }
    function removeNextKeyButton(index: number) {
        config.nextButtonKeyCodes = config.nextButtonKeyCodes.filter((_, i) => i !== index);
    }
    
    function gotoDeckSettings() {
        if (data.fromDeckId) {
            goto(`${base}/settings?deckId=${data.fromDeckId}`);
        }
    }
    
</script>

<TopBar title={topBarTitle} isSettings={true} backConfirmCallback={backConfirmCallback} 
    prohibitedBackUrls={[`${base}/settings/leniency-calibration`, `${base}/auth-token`]}>
</TopBar>
{#snippet topSettingsContent()}
    <div class="top-settings-section floating">
        <button class="button" onclick={() => saveConfig()} disabled={!isConfigChanged || !isMaximumIntervalValid || isAdjustingIntervals}>Save</button>
        <button class="button" onclick={() => discardChanges()} disabled={!isConfigChanged || isAdjustingIntervals}>Discard Changes</button>
    </div>
{/snippet}

{#snippet nextButtonKeyConfig()}
    <button class="hidden-button">hidden button to trick html label behaviour</button>
    <div class="next-key-button-container">
        {#each config.nextButtonKeyCodes as code, index}
            <div class="next-key-button-key">
                <button class="next-key-button-key-button" class:is-editing={editingKeyButtonIndex === index} onclick={() => requestEditKeyButton(index)}>
                    <span>{code ?? '-'}</span>
                </button>
                <button onclick={() => removeNextKeyButton(index)} aria-label="Remove Key">
                    <i class="fa-solid fa-times"></i>
                </button>
            </div>
        {/each}
    </div>
    <button class="button" onclick={() => addKeyButton()}>Add New Key</button>
{/snippet}

<TopRevealBar isShow={isConfigChanged}>
    {@render topSettingsContent()}
</TopRevealBar>
<div class="main-container" class:searching={searchQuery.trim()}>
    {#if config}
        <div class="top-settings-section">
            {@render topSettingsContent()}
        </div>
        <div class="settings-section search-area">
            <label for="settings-search">Search settings</label>
            <input id="settings-search" type="search" placeholder="Search settings..." bind:value={searchQuery} />
            <p class="search-empty" aria-live="polite">No matching settings found. Try a different search.</p>
        </div>
        {#if data.fromDeckId}
            <div class="settings-section no-line" style="margin-bottom: 1em">
                <div class="section-container">
                    <button class="button" onclick={gotoDeckSettings} style="display: block">
                        <i class="fa-solid fa-arrow-right"></i>&nbsp;
                        Go to Deck Specific Settings 
                        <span style="font-weight: bold;">({fromDeckDeckInfo?.title}{fromDeckDeckInfo?.subtitle ? ` ${fromDeckDeckInfo.subtitle}` : ''})</span>
                    </button>
                </div>
            </div>
        {/if}
        {#if !data.deckId}
        <div class="settings-section" id="profile">
            <div class="section-title">Profile</div>
            <div class="section-container">
                {#if app}
                    {#key isOnlineProfileLoaded}
                        <ProfileLogin app={app} isOnlineProfileLoaded={isOnlineProfileLoaded}/>
                    {/key}
                {/if}
                {#if isShowProfileTextbox}
                    <textarea bind:value={profileStr} class="profile-textarea"></textarea>
                    <button class="button" onclick={() => importProfileData()} disabled={!isProfileStrChanged}>import</button>
                    <div class="settings-label-help" style="margin: 1em 0">
                        To manually export the profile data, copy the text above and store it somewhere safe.<br>
                        To manually import the profile data, paste the text into the textbox and click the import button.
                    </div>
                    <!-- <button class="button" onclick={() => resetDebugProfile()}>Reset Debug Profile</button> -->
                {/if}
                <button class="button" onclick={() => isShowProfileTextbox = !isShowProfileTextbox}>
                    manual import/export
                </button>
                <button class="button" onclick={() => app.downloadProfile()}>
                    <i class="fa-solid fa-download"></i>&nbsp;
                    export profile data (download)
                </button>
                <button class="button" onclick={() => tryUploadProfile()}>
                    <i class="fa-solid fa-upload"></i>&nbsp;
                    import profile data (upload)
                </button>
            </div>
        </div>
        {/if}
        
        <div class="settings-section" id="learning">
            <div class="section-title">Learning</div>
            <div class="section-container">
                {#if !data.deckId}
                    <SettingsItem key="startOfDayTime" {searchQuery} keywords="reset midnight rollover timezone daily">
                        <input type="time" bind:value={config.startOfDayTime} />
                    </SettingsItem>
                {/if}
                {#if config.writingMode === WritingMode.External || config.writingMode === WritingMode.Manual}
                    <SettingsItem key="gradingMethod" {searchQuery} keywords="automatic manual rating score" {...deckSettingsItemProps}>
                        <select disabled value="manual">
                            <option value="auto">auto</option>
                            <option value="manual">manual</option>
                        </select>
                    </SettingsItem>
                {:else}
                    <SettingsItem key="gradingMethod" {searchQuery} keywords="automatic manual rating score" {...deckSettingsItemProps}>
                        <select bind:value={config.gradingMethod}>
                            <option value="auto">auto</option>
                            <option value="manual">manual</option>
                        </select>
                    </SettingsItem>
                {/if}
                <SettingsItem key="writingMode" {searchQuery} keywords="handwriting paper external pen input" {...deckSettingsItemProps}>
                    <select bind:value={config.writingMode}>
                        <option value="{WritingMode.Default}">Default</option>
                        <option value="{WritingMode.Manual}">Manual</option>
                        <option value="{WritingMode.External}">External</option>
                    </select>
                </SettingsItem>
                <SettingsItem key="newCardPerDay" {searchQuery} keywords="daily limit quota new learning" {...deckSettingsItemProps}>
                    <input type="number" bind:value={config.newCardPerDay}>
                </SettingsItem>
                <SettingsItem key="maxReviewsPerDay" {searchQuery} keywords="daily limit quota maximum due" {...deckSettingsItemProps}>
                    <input type="number" bind:value={config.maxReviewsPerDay}>
                </SettingsItem>
                <SettingsItem key="newCardOrder" {searchQuery} keywords="sequence shuffle mix queue" {...deckSettingsItemProps}>
                    <select bind:value={config.newCardOrder}>
                        <option value={NewCardOrder.Mix}>Mix</option>
                        <option value={NewCardOrder.AfterReviews}>After Reviews</option>
                        <option value={NewCardOrder.BeforeReviews}>Before Reviews</option>
                    </select>
                </SettingsItem>
                <SettingsItem key="newPreviouslyStudiedCardPerDay" {searchQuery} keywords="daily limit quota familiar known" {...deckSettingsItemProps}>
                    <input type="number" bind:value={config.newPreviouslyStudiedCardPerDay}>
                </SettingsItem>
                <SettingsItem key="newPreviouslyStudiedCardOrder" {searchQuery} keywords="sequence shuffle familiar known queue" {...deckSettingsItemProps}>
                    <select bind:value={config.newPreviouslyStudiedCardOrder}>
                        <option value={NewCardOrder.Mix}>Mix</option>
                        <option value={NewCardOrder.AfterReviews}>After Reviews</option>
                        <option value={NewCardOrder.BeforeReviews}>Before Reviews</option>
                    </select>
                </SettingsItem>
                <SettingsItem key="isAutoNextOnSuccess" {searchQuery} keywords="advance automatically correct" {...deckSettingsItemProps}>
                    <input type="checkbox" disabled={config.gradingMethod === 'manual'} bind:checked={config.isAutoNextOnSuccess}>
                </SettingsItem>
                <SettingsItem key="gradeWarmUpCards" {searchQuery} keywords="learning steps again fail rating" {...deckSettingsItemProps}>
                    <input type="checkbox" bind:checked={config.gradeWarmUpCards}>
                </SettingsItem>
                <SettingsItem key="startPreviouslyStudiedCardFromTheBack" {searchQuery} keywords="reverse order familiar known" {...deckSettingsItemProps}>
                    <input type="checkbox" bind:checked={config.startPreviouslyStudiedCardFromTheBack}>
                </SettingsItem>
                <SettingsItem key="separateLearnAndReview" {searchQuery} keywords="sessions split separate study" inputKey="isSeparateLearnAndReview" {...deckSettingsItemProps}>
                    <input type="checkbox" bind:checked={config.isSeparateLearnAndReview}>
                </SettingsItem>
                <SettingsItem key="failWholeWord" {searchQuery} keywords="reveal mistake entire character" {...deckSettingsItemProps}>
                    <input type="checkbox" bind:checked={config.failWholeWord}>
                </SettingsItem>
            </div>
        </div>
        
        <div class="settings-section" id="ui-audio-input">
            <div class="section-title">UI, Audio & Input</div>
            <div class="section-container">
                {#if !data.deckId}
                <SettingsItem key="colorScheme" {searchQuery} keywords="theme dark light appearance night">
                    <select bind:value={config.colorScheme} onchange={(event) => {
                        applyColorScheme(event.currentTarget.value);
                        isPreviewingColorScheme = true;
                    }}>
                        {#each themes as theme (theme.id)}
                            <option value={theme.id}>{theme.name}</option>
                        {/each}
                    </select>
                </SettingsItem>
                <SettingsItem key="uiScale" {searchQuery} keywords="zoom interface text display size" {...deckSettingsItemProps}>
                    <select bind:value={config.uiScale}>
                        <option value="small">small</option>
                        <option value="normal">normal</option>
                        <option value="custom">custom</option>
                    </select>
                </SettingsItem>
                {#if config.uiScale === 'custom'}
                    <SettingsItem key="customFontSize" {searchQuery} keywords="text letters zoom accessibility" {...deckSettingsItemProps}>
                        <input type="number" step="1" min="8" max="32" bind:value={config.customFontSize}>
                    </SettingsItem>
                {/if}
                {/if}
                {#if config.gradingMethod === 'auto'}
                    <SettingsItem key="showHealthBar" {searchQuery} keywords="progress mistakes score indicator" inputKey="showAutoGradingBar" {...deckSettingsItemProps}>
                        <input type="checkbox" bind:checked={config.showAutoGradingBar}>
                    </SettingsItem>
                {/if}
                <SettingsItem key="playSuccessSound" {searchQuery} keywords="ding chime mute volume audio" {...deckSettingsItemProps}>
                    <input type="checkbox" bind:checked={config.playSuccessSound}>
                </SettingsItem>
                <SettingsItem key="showReviewUndoRedo" {searchQuery} keywords="review undo redo buttons history" {...deckSettingsItemProps}>
                    <input type="checkbox" bind:checked={config.showReviewUndoRedo}>
                </SettingsItem>
                <!-- <SettingsItem key="showReadingOnFail" {searchQuery}>
                    <input type="checkbox" bind:checked={config.showReadingOnFail}>
                </SettingsItem> -->
                {#if !data.deckId}
                <SettingsItem key="showDeckLastStudyTime" {searchQuery} keywords="history activity recent" {...deckSettingsItemProps}>
                    <input type="checkbox" bind:checked={config.showDeckLastStudyTime}>
                </SettingsItem>
                {/if}
                <SettingsItem key="enableNextKeyButtons" {searchQuery} keywords="keyboard shortcut hotkey advance" inputKey="enableNextButtonKey" {...deckSettingsItemProps}>
                    <input type="checkbox" bind:checked={config.enableNextButtonKey}>
                </SettingsItem>
                {#if config.enableNextButtonKey}
                    <SettingsItem key="nextKeyButtons" {searchQuery} keywords="keyboard shortcut hotkey keybind advance" inputKey="nextButtonKeyCodes" {...deckSettingsItemProps}>
                        {@render nextButtonKeyConfig()}
                    </SettingsItem>
                {/if}
            </div>
        </div>
        
        <div class="settings-section" id="character-writer">
            <div class="section-title">Character Writer</div>
            <div class="section-container">
                <SettingsItem key="showHintAfterMissesCount" {searchQuery} keywords="clue help mistakes errors" {...deckSettingsItemProps}>
                    <input type="number" step="1" min="0" bind:value={config.showHintAfterMissesCount}>
                </SettingsItem>
                <SettingsItem key="strokeLeniency" {searchQuery} keywords="strictness tolerance handwriting accuracy sensitivity calibration" {...deckSettingsItemProps}>
                    <input type="number" step="0.01" bind:value={config.strokeLeniency}>
                </SettingsItem>
                <SettingsItem key="strokeFadeDuration" {searchQuery} keywords="handwriting disappear time speed" {...deckSettingsItemProps}>
                    <input type="number" step="1" bind:value={config.strokeFadeDuration}>
                </SettingsItem>
                <a class="button" href="{base}/settings/leniency-calibration" aria-label="Test Leniency Calibration">
                    <i class="fa-solid fa-sliders"></i>&nbsp;
                    Test Writer
                </a>
            </div>
        </div>
        
        
        <div class="settings-section" id="fsrs">
            <div class="section-title">FSRS</div>
            <div class="section-container">
                <SettingsItem key="learningSteps" {searchQuery} keywords="fsrs scheduling intervals new" {...deckSettingsItemProps}>
                    <input type="text" 
                        bind:value={learningStepsString} 
                        class:invalid={!isLearningStepsStringValid}
                    >
                </SettingsItem>
                <SettingsItem key="previouslyStudiedLearningSteps" {searchQuery} keywords="fsrs scheduling intervals familiar known" {...deckSettingsItemProps}>
                    <input type="text" 
                        bind:value={previouslyStudiedLearningStepsString} 
                        class:invalid={!isPreviouslyStudiedLearningStepsStringValid}
                    >
                </SettingsItem>
                <SettingsItem key="desiredRetention" {searchQuery} keywords="fsrs recall memory target workload" {...deckSettingsItemProps}>
                    <div style="display: flex; flex-direction: row; align-items: center; gap: 0.5em;">
                        <input type="number" bind:value={config.desiredRetention} step="0.01">
                    </div>
                </SettingsItem>
                <SettingsItem key="maximumInterval" {searchQuery} keywords="fsrs scheduling limit days maximum" {...deckSettingsItemProps}>
                    <input type="number" min="1" max={FSRS.default_maximum_interval} step="1" required bind:value={config.maximumInterval} disabled={isAdjustingIntervals}>
                </SettingsItem>
                {#if isAppInitialized && isMaximumIntervalValid && overMaximumIntervalCards.length > 0}
                    <div class="interval-warning" aria-live="polite">
                        <div>{overMaximumIntervalCards.length} existing review card{overMaximumIntervalCards.length === 1 ? '' : 's'} exceed{overMaximumIntervalCards.length === 1 ? 's' : ''} the maximum interval. {data.deckId ? 'The selected limit applies to all decks in this scope.' : 'Deck-specific overrides use their own limits.'}</div>
                        <div>Adjusting brings due dates forward from the last review and updates their intervals. Some cards may become overdue.</div>
                        <button class="button" onclick={adjustMaximumIntervals} disabled={isAdjustingIntervals}>
                            Adjust existing cards
                        </button>
                    </div>
                {:else if isAppInitialized && !isMaximumIntervalValid}
                    <div>Enter a whole number between 1 and {FSRS.default_maximum_interval} to check existing review cards.</div>
                {/if}
                <SettingsItem key="enableShortTerm" {searchQuery} keywords="fsrs scheduling relearning same day" {...deckSettingsItemProps}>
                    <input type="checkbox" bind:checked={config.enableShortTerm}>
                </SettingsItem>
                <SettingsItem key="enableFuzz" {searchQuery} keywords="fsrs scheduling random variation" {...deckSettingsItemProps}>
                    <input type="checkbox" bind:checked={config.enableFuzz}>
                </SettingsItem>
                <SettingsItem key="FSRSParams" {searchQuery} keywords="scheduler algorithm weights parameters advanced" {...deckSettingsItemProps}>
                    <textarea bind:value={fsrsParamsString} class:invalid={!isFSRSParamsStringValid}></textarea>
                </SettingsItem>
            </div>
        </div>
        
        <div class="settings-section" id="chinese">
            <div class="section-title">Chinese</div>
            <div class="section-container">
                <SettingsItem key="zhAlwaysShowReading" {searchQuery} keywords="pinyin zhuyin pronunciation phonetics" inputKey="zh.alwaysShowReading" {...deckSettingsItemProps}>
                    <input type="checkbox" bind:checked={config.zh.alwaysShowReading}>
                </SettingsItem>
                <SettingsItem key="zhMandarinReading" {searchQuery} keywords="pinyin zhuyin bopomofo pronunciation phonetics numeric" inputKey="zh.mandarinReading" {...deckSettingsItemProps}>
                    <select bind:value={config.zh.mandarinReading}>
                        <option value={ChineseMandarinReading.Pinyin}>Pinyin (wén)</option>
                        <option value={ChineseMandarinReading.PinyinNumeric}>Numeric (wen2)</option>
                        <option value={ChineseMandarinReading.Zhuyin}>Zhuyin (ㄨㄣˊ)</option>
                    </select>
                </SettingsItem>
                <SettingsItem key="zhPlayAudio" {searchQuery} keywords="sound pronunciation voice speech listen" inputKey="zh.playAudio" {...deckSettingsItemProps}>
                    <input type="checkbox" bind:checked={config.zh.playAudio}>
                </SettingsItem>
                <SettingsItem key="zhUseAiGeneratedAudioForMissingAudio" {searchQuery} keywords="speech synthesis voice tts pronunciation" inputKey="zh.useAiGeneratedAudioForMissingAudio" {...deckSettingsItemProps}>
                    <input type="checkbox" bind:checked={config.zh.useAiGeneratedAudioForMissingAudio}>
                </SettingsItem>
                <SettingsItem key="zhForceStopAudioOnNextCard" {searchQuery} keywords="sound playback interrupt voice" inputKey="zh.forceStopAudioOnNextCard" {...deckSettingsItemProps}>
                    <input type="checkbox" bind:checked={config.zh.forceStopAudioOnNextCard}>
                </SettingsItem>
                
                {#if !data.deckId}
                <a class="button" href="{base}/settings/audio-settings" aria-label="Audio Settings">
                    <i class="fa-solid fa-sliders"></i>&nbsp;
                    More Audio Settings
                </a>
                <SettingsItem key="zhIsColorBasedOnTone" {searchQuery} keywords="pinyin hanzi colour pronunciation">
                    <input type="checkbox" bind:checked={config.zh.isColorBasedOnTone}>
                </SettingsItem>
                <SettingsItem key="zhToneColors" {searchQuery} keywords="pinyin hanzi colour palette">
                    <div>
                        <div>Load Preset</div>
                        <div>
                            <select bind:value={selectedTonePreset} onchange={() => loadChineseToneColorPreset(selectedTonePreset)}>
                                {#each Object.keys(ChineseToneColorPalette) as key}
                                    <option value={key}>{key}</option>
                                {/each}
                            </select>
                        </div>
                    </div>
                </SettingsItem>
                <SettingsItem key="zhTone1" {searchQuery} keywords="first tone color colour pinyin">
                    <input type="color" bind:value={config.zh.toneColors[0]}>
                </SettingsItem>
                <SettingsItem key="zhTone2" {searchQuery} keywords="second tone color colour pinyin">
                    <input type="color" bind:value={config.zh.toneColors[1]}>
                </SettingsItem>
                <SettingsItem key="zhTone3" {searchQuery} keywords="third tone color colour pinyin">
                    <input type="color" bind:value={config.zh.toneColors[2]}>
                </SettingsItem>
                <SettingsItem key="zhTone4" {searchQuery} keywords="fourth tone color colour pinyin">
                    <input type="color" bind:value={config.zh.toneColors[3]}>
                </SettingsItem>
                <SettingsItem key="zhToneNeutral" {searchQuery} keywords="fifth tone color colour pinyin">
                    <input type="color" bind:value={config.zh.toneColors[4]}>
                </SettingsItem>
                {/if}
            </div>
        </div>
        
        {#if isOnlineProfileLoaded && (!data.deckId || (app.deckData[data.deckId] && !app.deckData[data.deckId].isMetaDeck))}
            <div class="settings-section" id="word-sync">
                <div class="section-title">Word Sync</div>
                <div class="section-container">
                    {#key data.deckId}
                        <WordSyncSettings {app} id={data.deckId} {searchQuery} onChanged={() => app = app}/>
                    {/key}
                    {#if data.deckId && deckDeckInfo.new_version}
                        <SettingsItem key="hideNewVersionNotice" {searchQuery} keywords="word sync HSK migration upgrade">
                            <input type="checkbox" checked={!!app.deckData[data.deckId].hideNewVersionNotice}
                                onchange={async event => {
                                    app.deckData[data.deckId!].hideNewVersionNotice = event.currentTarget.checked;
                                    await app.save();
                                    app = app;
                                }}/>
                        </SettingsItem>
                    {/if}
                </div>
            </div>
        {/if}
        <div class="settings-section" id="dictionary">
            <div class="section-title">Dictionary</div>
            <div class="section-container">
                <SettingsItem key="isShowPlecoLink" {searchQuery} keywords="dictionary lookup chinese" {...deckSettingsItemProps}>
                    <input type="checkbox" bind:checked={config.isShowPlecoLink}>
                </SettingsItem>
                <SettingsItem key="isShowDongLink" {searchQuery} keywords="dictionary lookup chinese" {...deckSettingsItemProps}>
                    <input type="checkbox" bind:checked={config.isShowDongLink}>
                </SettingsItem>
                <SettingsItem key="showExampleSentences" {searchQuery} keywords="dictionary Mandarin examples" {...deckSettingsItemProps}>
                    <input type="checkbox" bind:checked={config.showExampleSentences}>
                </SettingsItem>
                <SettingsItem key="showExampleSentencePinyin" {searchQuery} keywords="dictionary example pronunciation" {...deckSettingsItemProps}>
                    <input type="checkbox" bind:checked={config.showExampleSentencePinyin}>
                </SettingsItem>
                <SettingsItem key="colorExampleSentencesByTone" {searchQuery} keywords="dictionary example colour" {...deckSettingsItemProps}>
                    <input type="checkbox" bind:checked={config.colorExampleSentencesByTone}>
                </SettingsItem>
            </div>
        </div>

        {#if !isTauri() && !isLoggedIn && !data.deckId}
            <div class="settings-section" id="data-export-reminder">
                <div class="section-title">Data Export Reminder</div>
                <div class="section-container">
                    <div class="note">
                        Browser storage may be cleared by browser/site data cleanup. Enable reminders to periodically export your profile as a backup.
                    </div>
                    <SettingsItem key="dataExportReminderEnabled" {searchQuery} keywords="backup save download profile notification">
                        <input type="checkbox" bind:checked={dataExportReminderEnabled}>
                    </SettingsItem>
                    <SettingsItem key="dataExportReminderPeriod" {searchQuery} keywords="backup frequency schedule notification">
                        <select bind:value={dataExportReminderPeriod} disabled={!dataExportReminderEnabled}>
                            <option value="daily">daily</option>
                            <option value="2day">2day</option>
                            <option value="3day">3day</option>
                            <option value="4day">4day</option>
                            <option value="weekly">weekly</option>
                            <option value="monthly">monthly</option>
                        </select>
                    </SettingsItem>
                </div>
            </div>
        {/if}
        
        <!--
        <div class="settings-section">
            <div class="section-title">Experimental</div>
            <div class="section-container">
                <SettingsItem key="experimentalApplePencilFix" {searchQuery}>
                    <input type="checkbox" bind:checked={config._experimentalFixApplePencil}>
                </SettingsItem>
            </div>
        </div>
        -->
                
        {#if !data.deckId}
        <div class="settings-section" id="offline-data">
            <div class="section-title">Offline Data</div>
            <div class="section-container">
                {#if !isTauri()}
                    <div class="note">
                        This app can be installed as PWA and can be accessed offline.
                    </div>
                    <button class="button" onclick={() => showPWAInstallDialog()}>
                        <i class="fa-solid fa-download"></i>&nbsp;
                        Install as PWA
                    </button>
                {/if}
                <a class="button" href={`${base}/offline-data`} aria-label="Offline Data">
                    <i class="fa-solid fa-gear"></i>&nbsp;
                    Go to Offline Data Settings
                </a>
            </div>
        </div>
        {/if}
        
        {#if !data.deckId}
        <div class="settings-section">
            <div class="section-container">
                <button class="button" onclick={() => resetConfigToDefault()}>Reset to Default Settings</button>
                <a href="{base}/account" class="button danger-button">
                    <i class="fa-solid fa-trash"></i>&nbsp;
                    Request Account Deletion
                </a>
            </div>
        </div>
        {/if}
        
        {#if !data.deckId}
        <div class="settings-section">
            <!-- <div class="section-title"></div> -->
            <div class="section-container">
                <a class="button" href="{base}/about" aria-label="About">
                    <i class="fa-solid fa-circle-info"></i>&nbsp;
                    About
                </a>
                <a class="button" href="{base}/faq" aria-label="FAQ">
                    <i class="fa-solid fa-circle-question"></i>&nbsp;
                    FAQ
                </a>
                <a class="button" href="https://github.com/ray-pH/wenbun" aria-label="GitHub Repository" target="_blank">
                    <i class="fa-brands fa-github"></i>&nbsp;
                    GitHub Repository
                </a>
                <a class="button" href="https://discord.gg/pVUuqJqywt" aria-label="Discord Community Server" target="_blank">
                    <i class="fa-brands fa-discord"></i>&nbsp;
                    Discord Community Server
                </a>
            </div>
        </div>
        {/if}
    {/if}
</div>
{#if !isTauri()}
    <pwa-install name="WenBun" bind:this={pwaInstallComponent}></pwa-install>
{/if}

<style>
    .main-container {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        height: 100%;
        width: 100%;
        margin: 1em 0;
        padding-top: 1em;
    }
    .top-settings-section {
        width: 100%;
        padding: 0 1em;
        max-width: 38em;
        box-sizing: border-box;
        display: flex;
        gap: 0.5em;
        margin-bottom: 2em;
        &.floating {
            padding: 0;
            margin-bottom: 0;
        }
    }
    .settings-section {
        width: 100%;
        padding: 0 1em;
        max-width: 38em;
        box-sizing: border-box;
        scroll-margin-top: 6em;
    }
    .search-area {
        margin-bottom: 1.5em;
    }
    .search-area label {
        display: block;
        color: var(--theme-settings-help-text, var(--theme-muted, #00000090));
        font-size: 0.85em;
        margin-bottom: 0.4em;
    }
    .search-area input {
        box-sizing: border-box;
        width: 100%;
        padding: 0.55em 0.7em;
        border: 1px solid var(--theme-border, #00000033);
        border-radius: 0.4em;
        background: var(--theme-surface, transparent);
        color: var(--theme-text, inherit);
    }
    .search-area input:focus-visible {
        outline: 2px solid var(--theme-text, currentColor);
        outline-offset: 2px;
    }
    .search-area::after {
        opacity: 0.4;
    }
    .search-empty {
        display: none;
        color: var(--theme-settings-help-text, var(--theme-muted, #00000090));
        font-size: 0.85em;
        margin: 0.6em 0;
    }
    .searching:not(:has(:global(.settings-item:not([hidden])))) .search-empty {
        display: block;
    }
    .searching .settings-section:not(.search-area):not(:has(:global(.settings-item:not([hidden])))) {
        display: none;
    }
    :global(#data-export-reminder:target) {
        border-radius: 0.5em;
        animation: flash-reminder-section 1.8s ease-out;
    }
    @keyframes flash-reminder-section {
        0% {
            box-shadow: 0 0 0 0 rgba(62, 146, 204, 0.65);
            background-color: rgba(62, 146, 204, 0.18);
        }
        100% {
            box-shadow: 0 0 0 0.8em rgba(62, 146, 204, 0);
            background-color: transparent;
        }
    }
    .settings-section:not(.no-line)::after {
        width: 90%;
        height: 1px;
        background-color: var(--theme-settings-section-divider, var(--theme-border, #00000090));
        content: '';
        display: block;
        align-self: center;
        margin-top: 1.5em;
        margin-bottom: 1.5em;
        border-radius: 0.5em;
    }
    .section-title {
        font-weight: bold;
        font-size: 1.4em;
        margin-bottom: 0.5em;
    }
    .section-container {
        display: flex;
        flex-direction: column;
        gap: 1em;
        input {
            width: 5em;
        }
    }
    .interval-warning {
        background-color: color-mix(in srgb, #e9ad24 20%, var(--theme-surface, white));
        color: var(--theme-text, black);
        border-radius: 0.5em;
        padding: 0.75em;
        font-size: 0.9em;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 0.5em;
    }
    .settings-label-help {
        color: var(--theme-settings-help-text, var(--theme-muted, #00000090));
        font-size: 0.8em;
    }
    .profile-textarea {
        width: 100%;
        height: 10em;
        white-space: pre-wrap;
        word-break: break-all;
    }
    input:invalid {
        background-color: var(--wenbun-red);
        color: var(--theme-on-red, var(--theme-on-accent, white));
    }
    
    .hidden-button {
        display: none;
    }
    
    .next-key-button-container {
        display: flex;
        flex-direction: column;
        gap: 0.2em;
        margin-bottom: 0.5em;
        .is-editing {
            span {
                display: none;
            }
        }
        .is-editing::after {
            content: "...";
        }
        .next-key-button-key-button {
            width: 8em;
            cursor: pointer;
        }
    }
</style>

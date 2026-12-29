import { assignSchedule, compatibleCopies, indexWords, wordKey } from "./wordSync";
import syllabusSenses from "./hskSyllabusSenses.json";
import * as FSRS from "ts-fsrs"
import { dateDiffFormatted, generateRandomString, getDaysSinceEpochLocal, getDeckFilename, getKeysRecursive, isBuiltinDeck, loadDeck, semverBiggerThan, sum, takeRandom, type DeepPartial, type DeepRequired } from "./util"
import { getNow as getSimulatedNow } from "./simulateDate";
import { BrowserIndexedDBStorage, type IStorage, TauriStorage } from "./storage";
import _, { reduce } from "lodash";
import { ChineseToneColorPalette, DECK_TAGS, DeckInfo, deckSubtitle, hasMixedHskEditions, DEFAULT_FSRS_PARAM } from "./constants";
import { isTauri } from "@tauri-apps/api/core";
import { WebFileManager, type IFileManager } from "./fileManager";
import { ChineseMandarinReading } from "./chinese";
import { AppExtraStudyHandler } from "./appExtraStudyHandler";
import { Profile, SyncConflicAutoResolve, SyncMode, type DeckInfoSummary } from "./profile";
import { applyColorScheme } from "./theme";
declare const __APP_VERSION__: string; // injected by vite
const UNGROUPED_GROUP = "__ungrouped__"

const STORE_FILENAME = "profile.json"
const STORE_KEY_DECKS = "decks"
const STORE_KEY_DECK_DATA = "deckData"
const STORE_KEY_CONFIG = "config"
const STORE_KEY_REVIEW_LOGS = "reviewLogs"
const STORE_KEY_AUTO_REVIEW_GRADE_LOG = "autoReviewGradeLog"
const STORE_KEY_META = "meta"
const STORE_KEY_LAST_SYNC_TIME = "lastSyncTime"

// simple configs, store in local storage
const LOCALSTORAGE_KEY_STROKE_SPEED = "strokeSpeed" 

const FSRS_GRADES: FSRS.Grade[] = [FSRS.Rating.Again, FSRS.Rating.Hard, FSRS.Rating.Good, FSRS.Rating.Easy];
export const DEFAULT_GROUP_CONTENT_COUNT = 30;
const DEFAULT_WARMUP_MAX_COUNT = 3;
const GENERATED_DECK_ID_LENGTH = 8;

export type DataExportReminderPeriod = 'daily' | '2day' | '3day' | '4day' | 'weekly' | 'monthly';
export type Lang = 'zh' | 'yue';
export type ColorScheme = string;

export enum WenBunCustomState {
    New = "New",
    WarmUp = "WarmUp",
    Learning = "Learning",
    ReviewYoung = "Young",
    ReviewMature = "Mature",
    Relearning = "Relearning",
    PreviouslyStudied = "Previously Studied", // mark cards that are previously studied before this deck
    Ignored = "Ignored", // skip
}

export enum NewCardOrder {
    Mix = "Mix",
    AfterReviews = "After Reviews",
    BeforeReviews = "Before Reviews",
}

export enum ReviewMode {
    Normal = "Normal",
    ReviewOnly = "Review Only",
    LearnOnly = "Learn Only",
}

export enum WritingMode {
    Default = "Default",
    Manual = "Manual",
    External = "External",
}

export interface OverMaximumIntervalCard {
    deckId: string;
    cardId: number;
    maximumInterval: number;
}

export interface DeckData {
    hideNewVersionNotice?: boolean;
    wordSync?: boolean;
    independentWords?: number[];
    syllabusSenses?: Record<number,{entry:number,reading:string,usage:string | null}>;
    linkedWordSenses?: Record<number,string>;
    label?: string;
    deck: string[];
    tags: string[];
    previouslyStudied: number[]; // list of card ids that are marked as previously studied (i.e. previously studied before this deck)
    ignoredIds?: number[]; // list of card ids that are marked as ignored
    warmUpIds?: Record<number, number>; // <id, count>
    groups: Array<{ label: string, cardIds: number[] }>
    schedule: Record<number, FSRS.Card>
    // scheduled cards
    lastScheduleCheckDate: number;
    doneTodayNewCardCount: number;
    doneTodayPreviouslyStudiedCardCount: number;
    doneTodayReviewCount: number;
    // custom entry
    customEntry?: Record<number, {r?: string, m?: string}> // reading and meaning
    // meta decks
    isMetaDeck?: boolean;
    subDeckIds?: string[];
    // config
    deckConfig?: DeepPartial<WenbunConfig>;
}

export interface WenbunConfig {
    // learning
    startOfDayTime?: string;
    newCardPerDay?: number;
    maxReviewsPerDay?: number;
    newCardOrder?: NewCardOrder;
    newPreviouslyStudiedCardPerDay?: number;
    newPreviouslyStudiedCardOrder?: NewCardOrder;
    gradeWarmUpCards?: boolean;
    startPreviouslyStudiedCardFromTheBack?: boolean;
    isSeparateLearnAndReview?: boolean;
    
    // UI, Audio & Input
    colorScheme?: ColorScheme;
    uiScale?: 'small' | 'normal' | 'custom'; // 10px, 16px
    customFontSize?: number;
    playSuccessSound?: boolean;
    showReadingOnFail?: boolean;
    enableNextButtonKey: boolean,
    nextButtonKeyCodes: (string|undefined)[];
    showDeckLastStudyTime?: boolean;
    showReviewUndoRedo?: boolean;
    
    // Review
    gradingMethod?: 'auto' | 'manual';
    isAutoNextOnSuccess?: boolean;
    strokeLeniency?: number;
    strokeFadeDuration?: number;
    showAutoGradingBar?: boolean;
    showHintAfterMissesCount?: number;
    writingMode?: WritingMode;
    failWholeWord?: boolean;
    
    // FSRS
    learningSteps?: FSRS.Steps;
    previouslyStudiedLearningSteps?: FSRS.Steps;
    desiredRetention?: number;
    maximumInterval?: number; // days
    enableShortTerm?: boolean;
    enableFuzz?: boolean;
    FSRSParams?: number[];
    
    // Dictionary
    isShowPlecoLink?: boolean;
    isShowDongLink?: boolean;
    showExampleSentences?: boolean;
    showExampleSentencePinyin?: boolean;
    colorExampleSentencesByTone?: boolean;
    
    // chinese
    zh: {
        isColorBasedOnTone?: boolean;
        toneColors?: string[];
        alwaysShowReading?: boolean;
        mandarinReading?: ChineseMandarinReading;
        playAudio?: boolean;
        forceStopAudioOnNextCard?: boolean;
        useAiGeneratedAudioForMissingAudio?: boolean;
        audioSrcBlacklist?: string[];
    }
    
    // experimental
    _experimentalFixApplePencil?: boolean;
}

const DEFAULT_CONFIG: DeepRequired<WenbunConfig> = {
    startOfDayTime: "00:00",
    newCardPerDay: 5,
    maxReviewsPerDay: 200,
    newCardOrder: NewCardOrder.Mix,
    newPreviouslyStudiedCardPerDay: 20,
    newPreviouslyStudiedCardOrder: NewCardOrder.Mix,
    startPreviouslyStudiedCardFromTheBack: true,
    gradeWarmUpCards: false,
    isSeparateLearnAndReview: false,
    
    colorScheme: 'wenbun-light',
    uiScale: 'normal',
    customFontSize: 16,
    playSuccessSound: true,
    showReadingOnFail: false,
    enableNextButtonKey: false,
    nextButtonKeyCodes: ["Space"],
    showDeckLastStudyTime: false,
    showReviewUndoRedo: true,
    
    gradingMethod: 'auto',
    isAutoNextOnSuccess: false,
    strokeLeniency: 1.5,
    strokeFadeDuration: 400,
    showAutoGradingBar: false,
    showHintAfterMissesCount: 3,
    writingMode: WritingMode.Default,
    failWholeWord: false,
    
    learningSteps: ["1m", "10m"],
    previouslyStudiedLearningSteps: ["1m", "5d"],
    desiredRetention: 0.9,
    maximumInterval: FSRS.default_maximum_interval,
    enableShortTerm: false,
    enableFuzz: false,
    FSRSParams: DEFAULT_FSRS_PARAM,
    
    isShowPlecoLink: false,
    isShowDongLink: false,
    showExampleSentences: true,
    showExampleSentencePinyin: true,
    colorExampleSentencesByTone: true,
    
    zh: {
        isColorBasedOnTone: true,
        toneColors: ChineseToneColorPalette.Default,
        alwaysShowReading: false,
        mandarinReading: ChineseMandarinReading.Pinyin,
        playAudio: true,
        forceStopAudioOnNextCard: false,
        useAiGeneratedAudioForMissingAudio: false,
        audioSrcBlacklist: [],
    },
    
    _experimentalFixApplePencil: false,
}

export type ReviewLog = {
    eventId?: string;
    undone?: boolean;
    undoRevision?: number;
    deckId: string;
    cardId: number;
    log: FSRS.ReviewLog;
}

type AutoReviewGradeLog = {
    correctCount: number;
    mistakeCount: number;
    grade: FSRS.Grade;
}

export interface ProfileDataMeta {
    revision?: string;
    wordSyncIntroduced?: boolean;
    wordSyncPaused?: boolean;
    _profileVersion?: number,
    clientVersion?: string, // semver
    modifiedAt?: string,
    dataExportReminder?: {
        isEnabled?: boolean,
        period?: DataExportReminderPeriod,
        lastExportedAt?: string,
    },
}

export interface ProfileData {
    config: WenbunConfig,
    decks: string[],
    deckData: Record<string, DeckData>,
    reviewLogs: ReviewLog[],
    meta: ProfileDataMeta,
}

export enum DeckView {
    Normal = "Normal",
    Small = "Small",
    Table = "Table",
    TableEdit = "TableEdit",
}

export class App {
    private localProfileRevision = 0;
    get profileRevision() { return this.localProfileRevision; }
    private pendingReviewUploads: ReviewLog[] = [];

    async commitDeckChange(expectedRevision: number, apply: () => void) {
        if (this.profileRevision !== expectedRevision) throw new Error('Close and reopen the preview. Your profile has changed.');
        try {
            apply();
            this.invalidateWordIndex();
            await this.save(false,true);
        } catch (error) {
            await this.load();
            throw error;
        }
    }

    private wordIndex?: ReturnType<typeof indexWords>;

    invalidateWordIndex() { this.wordIndex = undefined; }
    decks: string[] = [];
    deckData: Record<string, DeckData> = {};
    config: WenbunConfig = DEFAULT_CONFIG;
    reviewLogs: ReviewLog[] = [];
    autoReviewGradeLog: AutoReviewGradeLog[] = [];
    meta: ProfileDataMeta = {};
    lastSyncTime: string = new Date(0).toISOString();
    isLoadDone = false;
    isDataExportReminderDue = false;
    fsrs!: FSRS.FSRS;
    fsrsPrevStudied!: FSRS.FSRS;

    storage: IStorage;
    fileManager: IFileManager;
    extraStudyHandler: AppExtraStudyHandler;
    
    public profile: Profile;

    constructor() {
        this.updateFSRS(null);
        if (isTauri()) {
            this.storage = new TauriStorage(STORE_FILENAME);
        } else {
            this.storage = new BrowserIndexedDBStorage(STORE_FILENAME);
        }
        this.fileManager = new WebFileManager();
        this.extraStudyHandler = new AppExtraStudyHandler(this);
        this.profile = new Profile(this.storage);
    }
    
    getNow(): Date {
        return getSimulatedNow();
    }
    
    private normalizeMaximumInterval(maximum: number): number {
        return Number.isSafeInteger(maximum) && maximum > 0 ? maximum : FSRS.default_maximum_interval;
    }

    private getMaximumInterval(deckId: string|null): number {
        return this.normalizeMaximumInterval(this.getConfig(deckId).maximumInterval);
    }

    updateFSRS(deckId: string|null) {
        const config = this.getConfig(deckId);
        const maximumInterval = this.getMaximumInterval(deckId);
        const params = FSRS.generatorParameters({
            request_retention: config.desiredRetention,
            maximum_interval: maximumInterval,
            w: config.FSRSParams,
            enable_fuzz: config.enableFuzz,
            enable_short_term: config.enableShortTerm,
            learning_steps: config.learningSteps,
        })
        this.fsrs = new FSRS.FSRS(params);
        
        const prevStudiedParams = FSRS.generatorParameters({
            request_retention: config.desiredRetention,
            maximum_interval: maximumInterval,
            w: config.FSRSParams,
            enable_fuzz: config.enableFuzz,
            enable_short_term: config.enableShortTerm,
            learning_steps: config.previouslyStudiedLearningSteps,
        });
        this.fsrsPrevStudied = new FSRS.FSRS(prevStudiedParams);
    }
    
    async init(deckId: string|null): Promise<void> {
        await this.load();
        this.updateFontSize();
        this.extraStudyHandler.init();
        await this.afterInitRoutine(deckId);
    }
    
    async afterInitRoutine(deckId: string|null): Promise<void> {
        this.updateFSRS(deckId);
        this.ensureMetaDeckValidSubdeckId();
        await this.processTodaySchedule();
        this.computeDataExportReminderDue();
    }
    
    /**
     * @returns boolean: `true` if data changed
     */
    async initProfile(deckId: string|null, skipSync: boolean = false): Promise<boolean> {
        try {
            await this.profile.init();
            const isAutoSync = (await this.profile.getSyncMode()) === SyncMode.auto;
            if (this.profile.isLoggedIn && !skipSync && isAutoSync) {
                const strategy = isTauri() || this.profile.justLoggenIn ? SyncConflicAutoResolve.ask : SyncConflicAutoResolve.normalPull;
                const changed = await this.profile.trySyncProfile(this, strategy);
                if (changed) await this.afterInitRoutine(deckId);
                return changed;
            } else {
                return false;
            }
        } catch(e) {
            console.error(e);
            return false;
        }
    }
    
    async debug() {
        this.decks = ['test'];
        this.deckData = {};
        this.reviewLogs = [];
        this.config = DEFAULT_CONFIG;
        await this.save();
    }
    
    debugSimulate() {
        let card = FSRS.createEmptyCard();
        const fsrs = this.fsrs;
        
        const rateAndPrintDues = (grade: FSRS.Grade) => {
            const schedule = fsrs.repeat(card, card.due) as FSRS.RecordLog;
            let ratingScheduledTimeStr: Record<FSRS.Grade, any> = {1: '', 2: '', 3: '', 4: ''};
            for (const grade of FSRS_GRADES) {
                const now = schedule[grade].log.review;
                const due = schedule[grade].card.due;
                ratingScheduledTimeStr[grade] = dateDiffFormatted(now, due);
            }
            console.log(grade, ratingScheduledTimeStr);
            card = schedule[grade].card;
        };
        
        rateAndPrintDues(FSRS.Rating.Again);
        rateAndPrintDues(FSRS.Rating.Again);
        rateAndPrintDues(FSRS.Rating.Good);
        rateAndPrintDues(FSRS.Rating.Good);
        rateAndPrintDues(FSRS.Rating.Good);
        rateAndPrintDues(FSRS.Rating.Again);
    }
    
    updateFontSize() {
        const fontSize = `${this.getFontSizePx()}px`;
        document.body.style.fontSize = fontSize;
    }
    getCurrentUIScale(): number {
        return this.getFontSizePx() / 16;
    }
    getFontSizePx(): number {
        const config = this.getConfig(null);
        switch (config.uiScale) {
            case 'small': return 10;
            case 'normal': return 16;
            case 'custom': return _.clamp(config.customFontSize, 8, 32);
        }
    }
    
    async load() {
        this.invalidateWordIndex();
        this.pendingReviewUploads = [];
        this.localProfileRevision = await this.storage.load<number>("localProfileRevision") ?? 0;
        const [decks, deckData, config, reviewLogs, autoReviewGradeLog, meta, lastSyncTime] = await Promise.all([
            this.storage.load<string[]>(STORE_KEY_DECKS),
            this.storage.load<Record<string, DeckData>>(STORE_KEY_DECK_DATA),
            this.storage.load<WenbunConfig>(STORE_KEY_CONFIG),
            this.storage.load<ReviewLog[]>(STORE_KEY_REVIEW_LOGS),
            this.storage.load<AutoReviewGradeLog[]>(STORE_KEY_AUTO_REVIEW_GRADE_LOG),
            this.storage.load<ProfileDataMeta>(STORE_KEY_META),
            this.storage.load<string>(STORE_KEY_LAST_SYNC_TIME),
        ]);
        this.decks = decks || [];
        this.deckData = deckData || {};
        this.config = config || DEFAULT_CONFIG;
        applyColorScheme(this.getConfig(null).colorScheme);
        this.reviewLogs = reviewLogs || [];
        this.autoReviewGradeLog = autoReviewGradeLog || [];
        this.meta = meta || {clientVersion: __APP_VERSION__};
        this.lastSyncTime = lastSyncTime || new Date(0).toISOString();
        this.isLoadDone = true;
    }
    async save(skipSync = false, awaitSync = false, updateMetaClientVersion = true, preserveRevision = false) {
        applyColorScheme(this.getConfig(null).colorScheme);
        const isChanged = await this.isDataChanged();
        if (!isChanged) return;
        
        this.updateFontSize();
        if (!preserveRevision) this.meta.modifiedAt = this.getNow().toISOString();
        this.meta._profileVersion = 1;
        if (!preserveRevision) this.meta.revision = crypto.randomUUID();
        if (updateMetaClientVersion) this.meta.clientVersion = __APP_VERSION__;
        const values = {
            [STORE_KEY_DECKS]: this.decks,
            [STORE_KEY_DECK_DATA]: this.deckData,
            [STORE_KEY_CONFIG]: this.config,
            [STORE_KEY_REVIEW_LOGS]: this.reviewLogs,
            [STORE_KEY_AUTO_REVIEW_GRADE_LOG]: this.autoReviewGradeLog,
            [STORE_KEY_META]: this.meta,
            [STORE_KEY_LAST_SYNC_TIME]: this.lastSyncTime,
        };
        if (this.storage.saveProfile) {
            await this.storage.saveProfile(values, this.localProfileRevision);
            this.localProfileRevision++;
        } else {
            await Promise.all(Object.entries(values).map(([key,value]) => this.storage.save(key,value)));
        }

        for (const event of this.pendingReviewUploads.splice(0)) {
            void this.profile.uploadReviewLog(event).catch(console.error);
        }
        const isAutoSync = (await this.profile.getSyncMode()) === SyncMode.auto;
        if (!skipSync && isAutoSync) {
            const strategy = isTauri() ? SyncConflicAutoResolve.ask : SyncConflicAutoResolve.normalPush;
            if (awaitSync) await this.profile.trySyncProfile(this, strategy);
            else this.profile.trySyncProfile(this, strategy).catch(console.error);
        }
    }
    async updateLastSyncTime(time?: Date) {
        const resolvedTime = time ?? this.getNow();
        this.lastSyncTime = resolvedTime.toISOString();
        await this.storage.save(STORE_KEY_LAST_SYNC_TIME, this.lastSyncTime);
    }
    
    async isDataChanged(): Promise<boolean> {
        const [decks, deckData, config, reviewLogs, autoReviewGradeLog, meta] = await Promise.all([
            this.storage.load<string[]>(STORE_KEY_DECKS),
            this.storage.load<Record<string, DeckData>>(STORE_KEY_DECK_DATA),
            this.storage.load<WenbunConfig>(STORE_KEY_CONFIG),
            this.storage.load<ReviewLog[]>(STORE_KEY_REVIEW_LOGS),
            this.storage.load<AutoReviewGradeLog[]>(STORE_KEY_AUTO_REVIEW_GRADE_LOG),
            this.storage.load<ProfileDataMeta>(STORE_KEY_META),
        ]);
        return !_.isEqual(this.meta, meta) || !_.isEqual(this.decks, decks) ||
            !_.isEqual(this.deckData, deckData) ||
            !_.isEqual(this.config, config) ||
            !_.isEqual(this.reviewLogs, reviewLogs) ||
            !_.isEqual(this.autoReviewGradeLog, autoReviewGradeLog);
    }
    
    exportProfileStr(includeReviewLogs = true): string {
        return JSON.stringify(this.exportProfile(includeReviewLogs));
    }
    async tryImportProfileStr(jsonStr: string, includeReviewLogs = true): Promise<boolean> {
        try {
            const parsed = JSON.parse(jsonStr);
            return this.tryImportProfile(parsed, includeReviewLogs);
        } catch (e) {
            console.error(e);
            return false;
        }
    }
    exportProfile(includeReviewLogs = true): ProfileData {
        return {
            config: this.config,
            decks: this.decks,
            deckData: this.deckData,
            reviewLogs: includeReviewLogs ? this.reviewLogs : [],
            meta: this.meta
        }
    }
    async tryImportProfile(profileData: any, includeReviewLogs = true, skipSync = false, preserveRevision = false): Promise<boolean> {
        this.invalidateWordIndex();
        // TODO: handle profile versioning
        // TODO: backup data
        // TODO: ensure structure
        try {
            const {config, decks, deckData, reviewLogs, meta} = profileData;
            this.config = config;
            this.decks = decks;
            this.deckData = deckData;
            if (includeReviewLogs) {
                this.reviewLogs = reviewLogs;
            }
            this.meta = meta;
            await this.save(skipSync, undefined, false, preserveRevision);
            return true;
        } catch (e) {
            return false;
        }
    }
    
    async processTodaySchedule(): Promise<void> {
        const today = this.getNow();
        const startOfDayTime = this.getConfig(null).startOfDayTime;
        const todaysDate = getDaysSinceEpochLocal(today, startOfDayTime);
        let changed = false;
        for (const deckId of Object.keys(this.deckData)) {
            const deckData = this.deckData[deckId];
            const lastScheduleCheckDate = getDaysSinceEpochLocal(new Date(deckData.lastScheduleCheckDate), startOfDayTime);
            if (lastScheduleCheckDate < todaysDate) {
                // do the daily routine
                deckData.doneTodayNewCardCount = 0;
                deckData.doneTodayPreviouslyStudiedCardCount = 0;
                deckData.doneTodayReviewCount = 0;
                deckData.lastScheduleCheckDate = today.getTime();
                changed = true;
            }
        }
        if (changed) await this.save();
    }
    
    ensureMetaDeckValidSubdeckId() {
        const deckIds = Object.keys(this.deckData);
        for (const deckId of deckIds) {
            const deckData = this.deckData[deckId];
            if (deckData.subDeckIds) {
                deckData.subDeckIds = deckData.subDeckIds.filter(id => !!this.deckData[id]);
            }
        }
    }
    
    async getInitDeckDataById(deckId: string): Promise<DeckData | undefined> {
        const deckInfo = DeckInfo.find(d => d.id === deckId);
        const deck = await loadDeck(deckInfo?.src ?? `${deckId}.txt`);
        if (!deck) return undefined;
        const data = this.getInitDeckData(deck, deckInfo?.tags ?? []);
        const edition = deckInfo?.src?.replace(/\.txt$/,'');
        if (edition && Object.prototype.hasOwnProperty.call(syllabusSenses,edition)) {
            data.syllabusSenses = _.cloneDeep(syllabusSenses[edition as keyof typeof syllabusSenses]);
        }
        return data;
    }
    
    getInitDeckData(words: string[], tags: DECK_TAGS[], customEntry?: Record<number, {r?: string, m?: string}>): DeckData {
        const deckData: DeckData = {
            deck: words,
            tags,
            groups: [
                { label: UNGROUPED_GROUP, cardIds: Array.from(words.keys()) } // 0..(deck.length - 1)
            ],
            ignoredIds: [],
            previouslyStudied: [],
            schedule: {},
            lastScheduleCheckDate: new Date(0).getTime(),
            doneTodayNewCardCount: 0,
            doneTodayPreviouslyStudiedCardCount: 0,
            doneTodayReviewCount: 0,
            customEntry,
        }
        return deckData;
    }
    
    async addDeckById(deckId: string): Promise<void> {
        // do nothing if deck is already added
        if (this.decks.includes(deckId)) return;
        const deckData = await this.getInitDeckDataById(deckId);
        if (!deckData) return Promise.reject(new Error("loading deck failed"))
        this.addDeck(deckId, deckData, deckId);
    }
    
    addDeck(deckLabel: string, deckData: DeckData, deckId?: string) {
        this.invalidateWordIndex();
        if (!deckId) deckId = this.generateNewDeckId();
        deckData.label = deckLabel;
        this.deckData[deckId] = deckData;
        if (this.decks.includes(deckId)) return;
        this.decks.push(deckId);
        this.splitDeckIntoGroupOfN(deckId, DEFAULT_GROUP_CONTENT_COUNT)
    }
    
    extendDeck(deckId: string, words: string[], customEntry?: Record<number, {r?: string, m?: string}>, ignoredIds: number[] = []) {
        this.invalidateWordIndex();
        const deckData = this.deckData[deckId];
        if (!deckData) return;
        if (this.isDeckMeta(deckId)) return;
        
        const startId = deckData.deck.length;
        const newCardIds = Array.from(words.keys()).map(id => id + startId);
        ignoredIds = ignoredIds.map(id => id + startId);
        
        deckData.deck.push(...words);
        deckData.ignoredIds?.push(...ignoredIds);
        
        if (customEntry) {
            if (!deckData.customEntry) deckData.customEntry = {};
            for (const [id, entry] of Object.entries(customEntry)) {
                deckData.customEntry[+id + startId] = entry;
            }
        }
        
        const lastGroup = deckData.groups[deckData.groups.length - 1];
        lastGroup.cardIds.push(...newCardIds);
    }
    
    async deleteDeck(deckId: string, confirmed = false): Promise<void> {
        this.invalidateWordIndex();
        // confirmed optional parameter added as safety measure
        if (!confirmed) return;
        if (this.decks.includes(deckId)) {
            this.decks = this.decks.filter(d => d != deckId);
        }
        delete this.deckData[deckId];
    }
    
    generateNewDeckId(): string {
        let id: string;
        do {
            id = generateRandomString(GENERATED_DECK_ID_LENGTH);
        } while (this.decks.includes(id));
        return id;
    }
    
    getDataExportReminderPeriodDays(period: DataExportReminderPeriod): number {
        switch (period) {
            case 'daily': return 1;
            case '2day': return 2;
            case '3day': return 3;
            case '4day': return 4;
            case 'weekly': return 7;
            case 'monthly': return 30;
        }
    }
    
    getDataExportReminderMeta(): { isEnabled: boolean, period: DataExportReminderPeriod, lastExportedAt?: string } {
        const data = this.meta.dataExportReminder ?? {};
        return {
            isEnabled: data.isEnabled ?? true,
            period: data.period ?? 'daily',
            lastExportedAt: data.lastExportedAt,
        };
    }
    
    setDataExportReminderMeta(isEnabled: boolean, period: DataExportReminderPeriod): void {
        const prev = this.meta.dataExportReminder ?? {};
        this.meta.dataExportReminder = {
            ...prev,
            isEnabled,
            period,
        };
        this.storage.save(STORE_KEY_META, this.meta).catch(console.error);
        this.computeDataExportReminderDue();
    }
    
    computeDataExportReminderDue(now?: Date): boolean {
        const reminderMeta = this.getDataExportReminderMeta();
        if (!reminderMeta.isEnabled) {
            this.isDataExportReminderDue = false;
            return false;
        }
        if (!reminderMeta.lastExportedAt) {
            this.isDataExportReminderDue = true;
            return true;
        }
        const lastExported = new Date(reminderMeta.lastExportedAt);
        if (isNaN(lastExported.getTime())) {
            this.isDataExportReminderDue = true;
            return true;
        }
        const currentNow = now ?? this.getNow();
        const dayDiff = getDaysSinceEpochLocal(currentNow) - getDaysSinceEpochLocal(lastExported);
        const due = dayDiff >= this.getDataExportReminderPeriodDays(reminderMeta.period);
        this.isDataExportReminderDue = due;
        return due;
    }
    
    // if deckId is null, return global config
    getConfig(deckId: string|null): DeepRequired<WenbunConfig> {
        const globalConfig = _.merge({}, DEFAULT_CONFIG, this.config);
        if (deckId && this.deckData[deckId]) {
            const deckData = this.deckData[deckId];
            return _.merge({}, globalConfig, deckData.deckConfig ?? {});
        } else {
            return globalConfig;
        }
    }
    
    getDeckPartialConfig(deckId?: string): DeepPartial<WenbunConfig> {
        if (!deckId) return {};
        return this.deckData[deckId]?.deckConfig ?? {};
    }
    
    async resetConfigToDefault(): Promise<void> {
        this.config = _.cloneDeep(DEFAULT_CONFIG);
        await this.save();
    }
    
    async saveConfig(config: WenbunConfig): Promise<void> {
        this.config = config;
        await this.save();
    }

    async saveDeckConfig(deckId: string, config: WenbunConfig, unlinkedKeys: string[]): Promise<void> {
        if (!this.deckData[deckId]) return;
        const currentDeckConfig = _.cloneDeep(this.getDeckPartialConfig(deckId));
        const currentUnlinkedKeys = getKeysRecursive(currentDeckConfig);
        const toRemove = [...currentUnlinkedKeys].filter(k => !unlinkedKeys.includes(k));
        for (const toRemoveKey of toRemove) {
            _.unset(currentDeckConfig, toRemoveKey);
        }
        for (const unlinkedKey of unlinkedKeys) {
            _.set(currentDeckConfig, unlinkedKey, _.get(config, unlinkedKey));
        }
        this.deckData[deckId].deckConfig = currentDeckConfig;
        await this.save();
    }
    
    /** A global draft replaces inherited limits; a scoped draft applies to the entire selected scope. */
    scanOverMaximumIntervalCards(deckId: string|null = null, draftMaximumInterval?: number): OverMaximumIntervalCard[] {
        const visited = new Set<string>();
        const result: OverMaximumIntervalCard[] = [];
        const visit = (id: string) => {
            if (visited.has(id)) return;
            visited.add(id);
            const data = this.deckData[id];
            if (!data) return;
            if (data.isMetaDeck) {
                for (const subId of data.subDeckIds ?? []) visit(subId);
                return;
            }
            const useDraft = draftMaximumInterval !== undefined &&
                (deckId !== null || data.deckConfig?.maximumInterval === undefined);
            const maximumInterval = useDraft
                ? this.normalizeMaximumInterval(draftMaximumInterval) : this.getMaximumInterval(id);
            for (const [cardId, card] of Object.entries(data.schedule)) {
                if (card.state === FSRS.State.Review && card.scheduled_days > maximumInterval &&
                    Number.isFinite(new Date(card.due).getTime())) {
                    result.push({ deckId: id, cardId: Number(cardId), maximumInterval });
                }
            }
        };
        if (deckId === null) Object.keys(this.deckData).forEach(visit);
        else visit(deckId);
        return result;
    }

    /** Use saved limits globally, or optionally a selected limit for a deck or meta deck. */
    async adjustOverMaximumIntervalCards(deckId: string|null = null, selectedMaximumInterval?: number): Promise<number> {
        const cards = this.scanOverMaximumIntervalCards(deckId, deckId === null ? undefined : selectedMaximumInterval);
        const now = this.getNow().getTime();
        const originals = cards.map(({ deckId, cardId }) => {
            const card = this.deckData[deckId].schedule[cardId];
            return { card, due: card.due, scheduledDays: card.scheduled_days };
        });
        for (const entry of cards) {
            const card = this.deckData[entry.deckId].schedule[entry.cardId];
            const lastReview = card.last_review == null ? NaN : new Date(card.last_review).getTime();
            const anchor = Number.isFinite(lastReview) ? lastReview : now;
            const due = Math.min(new Date(card.due).getTime(), anchor + entry.maximumInterval * 86400000);
            card.due = new Date(due);
            card.scheduled_days = entry.maximumInterval;
        }
        if (cards.length) {
            try {
                await this.save();
            } catch (error) {
                for (const { card, due, scheduledDays } of originals) {
                    card.due = due;
                    card.scheduled_days = scheduledDays;
                }
                throw error;
            }
        }
        return cards.length;
    }

    private repeatCapped(fsrs: FSRS.FSRS, card: FSRS.Card, now: Date): FSRS.RecordLog {
        const results = fsrs.repeat(card, now) as FSRS.RecordLog;
        const maximum = fsrs.parameters.maximum_interval;
        // Explicit learning steps are user-directed delays, not generated review intervals.
        const steps = fsrs.parameters.enable_short_term
            ? FSRS.BasicLearningStepsStrategy(fsrs.parameters, card.state,
                (card.learning_steps || 0) + (card.state === FSRS.State.Learning ? 1 : 0))
            : {};
        for (const grade of FSRS_GRADES) {
            const scheduled = results[grade].card;
            if ((steps[grade]?.scheduled_minutes ?? 0) > 0) continue;
            // FSRS may exceed its cap when enforcing increasing intervals across grades.
            if (scheduled.scheduled_days > maximum) {
                scheduled.scheduled_days = maximum;
                scheduled.due = new Date(now.getTime() + maximum * 86400000);
            }
        }
        return results;
    }

    debugSimulateRateCard(deckId: string, cardId: number, grade: FSRS.Grade, date?: Date): void {
        const card = this.getCard(deckId, cardId, true);
        if (!card) return;
        const fsrs = this.fsrs;
        const schedulingCards = this.repeatCapped(fsrs, card, date ?? this.getNow());
        this.setCard(deckId, cardId, schedulingCards[grade].card);
    }
    
    matchingCopies(deckId: string, cardId: number) {
        const data = this.deckData[deckId];
        const source = {deckId,cardId,data};
        if (!data.wordSync || this.meta.wordSyncPaused || data.independentWords?.includes(cardId)) return [source];
        this.wordIndex ??= indexWords(this.deckData);
        return compatibleCopies(source,this.wordIndex.get(wordKey(data, cardId)) ?? [source]);
    }

    clearCardSchedules(copies: ReturnType<App['matchingCopies']>) {
        for (const {data,cardId} of copies) {
            delete data.schedule[cardId];
            if (data.warmUpIds) delete data.warmUpIds[cardId];
            data.previouslyStudied = data.previouslyStudied.filter(id => id !== cardId);
        }
    }

    private undoReview?: () => boolean;
    private redoReview?: () => boolean;

    undoLastReview(): boolean {
        const undo = this.undoReview;
        this.undoReview = undefined;
        return undo?.() ?? false;
    }

    redoLastReview(): boolean {
        const redo = this.redoReview;
        this.redoReview = undefined;
        return redo?.() ?? false;
    }

    rateCard(deckId: string, cardId: number, grade: FSRS.Grade, date?: Date): void {
        this.undoReview = undefined;
        this.redoReview = undefined;
        const participants = this.matchingCopies(deckId,cardId);
        const snapshots = () => participants.map(({data,cardId}) => ({
            card:_.cloneDeep(data.schedule[cardId]), warm:data.warmUpIds?.[cardId],
            studiedIndex:data.previouslyStudied.indexOf(cardId), ignored:!!data.ignoredIds?.includes(cardId),
        }));
        const previous = snapshots();
        // if card is rated, remove from warm up
        this.stopWarmUp(deckId, cardId);
        
        const deckData = this.deckData[deckId];
        const card = this.getCard(deckId, cardId, true);
        if (!card) return;
        const isPreviouslyStudied = this.deckData[deckId]?.previouslyStudied?.includes(cardId);
        const fsrs = isPreviouslyStudied ? this.fsrsPrevStudied : this.fsrs;
        const schedulingCards = this.repeatCapped(fsrs, card, date ?? this.getNow());
        this.setCard(deckId, cardId, schedulingCards[grade].card);
        for (const copy of participants) {
            if (copy.deckId !== deckId || copy.cardId !== cardId) assignSchedule(copy, schedulingCards[grade].card);
        }
        const counters = [deckData.doneTodayNewCardCount,deckData.doneTodayPreviouslyStudiedCardCount,deckData.doneTodayReviewCount];
        this.pushReviewLog(deckId, cardId, schedulingCards[grade].log);
        
        // if this is a previously studied card, remove it from the list and increase the count of done today previously studied cards by 1
        if (deckData.previouslyStudied.includes(cardId)) {
            //NOTE: after rating, the state will be set to learning
            deckData.previouslyStudied.splice(deckData.previouslyStudied.indexOf(cardId), 1);
            deckData.doneTodayPreviouslyStudiedCardCount++;
        }
        // if this is a new card, increase the count of done today new cards by 1
        else if (card.state === FSRS.State.New) {
            //NOTE: after rating, the state will be set to learning
            deckData.doneTodayNewCardCount++;
        }
        // normal review card
        else if (card.state === FSRS.State.Review) {
            //NOTE: if fail, the state will be set to relearning
            //      if success, the state will remain review but will have different due date
            //      so this is hopefully correct
            deckData.doneTodayReviewCount++;
        }
        const event = this.reviewLogs.at(-1);
        const reviewed = snapshots();
        const reviewedCounters = [deckData.doneTodayNewCardCount,deckData.doneTodayPreviouslyStudiedCardCount,deckData.doneTodayReviewCount];
        const matches = (state: typeof previous, expectedCounters: number[], undone: boolean) => {
            const copies = this.matchingCopies(deckId, cardId);
            return !!event && event === this.reviewLogs.at(-1) && !!event.undone === undone &&
                participants.length === copies.length && participants.every(p =>
                    this.deckData[p.deckId] === p.data && copies.some(c => c.deckId === p.deckId && c.cardId === p.cardId && c.data === p.data)) &&
                _.isEqual(snapshots(), state) && _.isEqual(
                    [deckData.doneTodayNewCardCount,deckData.doneTodayPreviouslyStudiedCardCount,deckData.doneTodayReviewCount], expectedCounters);
        };
        const restore = (state: typeof previous, savedCounters: number[]) => {
            participants.forEach(({data,cardId}, index) => {
                const saved = state[index];
                if (saved.card) data.schedule[cardId] = _.cloneDeep(saved.card);
                else delete data.schedule[cardId];
                if (saved.warm !== undefined) (data.warmUpIds ??= {})[cardId] = saved.warm;
                else if (data.warmUpIds) delete data.warmUpIds[cardId];
                data.previouslyStudied = data.previouslyStudied.filter(id => id !== cardId);
                if (saved.studiedIndex >= 0) data.previouslyStudied.splice(saved.studiedIndex, 0, cardId);
            });
            [deckData.doneTodayNewCardCount,deckData.doneTodayPreviouslyStudiedCardCount,deckData.doneTodayReviewCount] = savedCounters;
        };
        const undo = () => {
            if (!matches(reviewed, reviewedCounters, false) || !event) return false;
            restore(previous, counters);
            event.undone = true;
            event.undoRevision = (event.undoRevision ?? 0) + 1;
            this.redoReview = redo;
            return true;
        };
        const redo = () => {
            if (!matches(previous, counters, true) || !event) return false;
            restore(reviewed, reviewedCounters);
            event.undone = false;
            event.undoRevision = (event.undoRevision ?? 0) + 1;
            this.undoReview = undo;
            return true;
        };
        this.undoReview = undo;
        // otherwise do nothing
    }
    
    warmUpNext(deckId: string, cardId: number): void {
        const deckData = this.deckData[deckId];
        if (!deckData) return;
        if (deckData.warmUpIds?.[cardId] !== undefined) {
            deckData.warmUpIds[cardId]++;
        }
        // the handling of when the warm up is complete is done in the review component
    }
    
    getNextCard(deckId: string, mode: ReviewMode = ReviewMode.Normal): {cardId: number|undefined, deckId: string} | undefined {
        if (this.isDeckMeta(deckId)) {
            return this.getNextCardMetaDeck(deckId, mode);
        } else {
            const cardId = this.getNextCardSimpleDeck(deckId, mode);
            return { cardId, deckId } 
        }
    }
    
    recursiveMetaDeckCount(deckId: string, fn: (id: string) => number): number {
        if (this.isDeckMeta(deckId)) {
            const subDeckIds = this.deckData[deckId]?.subDeckIds ?? [];
            return subDeckIds.map(id => fn.call(this, id)).reduce((a, b) => a + b, 0);
        }
        return fn.call(this, deckId);
    }
    
    getNextCardMetaDeck(deckId: string, mode: ReviewMode = ReviewMode.Normal): {cardId: number|undefined, deckId: string}|undefined {
        const subDeckIds = this.deckData[deckId].subDeckIds;
        if (!subDeckIds) return { cardId: undefined, deckId };
        
        // TODO: handle extra study for meta decks
        let newOrWarmUpCardCount = this.recursiveMetaDeckCount(deckId, this.getScheduledNewOrWarmUpCardsCount.bind(this));
        let previouslyStudiedCardCount = this.recursiveMetaDeckCount(deckId, this.getScheduledPreviouslyStudiedCardsCount.bind(this));
        let todaysCardCount = this.recursiveMetaDeckCount(deckId, this.getScheduledReviewCardsCount.bind(this));
        // need this for accurate mixing ratio
        let totalNewOrWarmUpCardCount = this.recursiveMetaDeckCount(deckId, this.getTotalScheduledNewOrWarmUpTotalCount.bind(this));
        
        // modify count based on mode
        switch (mode) {
            case ReviewMode.ReviewOnly:
                newOrWarmUpCardCount = 0;
                totalNewOrWarmUpCardCount = 0;
                break;
            case ReviewMode.LearnOnly:
                previouslyStudiedCardCount = 0;
                todaysCardCount = 0;
                break;
            case ReviewMode.Normal:
            default:
                // do nothing
        }
        
        let newOrWarmUpArr: {cardId: number, deckId: string}[] = [];
        let previouslyStudiedArr: {cardId: number, deckId: string}[] = [];
        let todaysArr: {cardId: number, deckId: string}[] = [];
        
        // TODO: pick subdeck based on weighted probability
        for (const subdeckId of subDeckIds) {
            const cardId = this.getNextCardSimpleDeck(subdeckId, mode);
            if (!cardId) continue;
            const state = this.getWenbunCustomState(subdeckId, cardId);
            const card = { cardId, deckId: subdeckId }
            switch (state) {
                case WenBunCustomState.New:
                case WenBunCustomState.WarmUp: newOrWarmUpArr.push(card); break;
                case WenBunCustomState.PreviouslyStudied: previouslyStudiedArr.push(card); break;
                case WenBunCustomState.Ignored: break;
                default: todaysArr.push(card); break;
            }
        }
        const arr = this.orderCardsBasedOnConfig(
            takeRandom(newOrWarmUpArr), totalNewOrWarmUpCardCount, 
            takeRandom(previouslyStudiedArr), previouslyStudiedCardCount, 
            takeRandom(todaysArr), todaysCardCount
        );
        return arr.reduce((a, b) => a ?? b, undefined);
    }
        
    getNextCardSimpleDeck(deckId: string, mode: ReviewMode = ReviewMode.Normal): number | undefined {
            
        if (this.extraStudyHandler.isExtraStudy()) {
            return this.extraStudyHandler.getNextCard();
        }
        
        // TODO: precalculate the next card on review
        
        let newOrWarmUpCardCount = this.getScheduledNewOrWarmUpCardsCount(deckId);
        let previouslyStudiedCardCount = this.getScheduledPreviouslyStudiedCardsCount(deckId);
        let todaysCardCount = this.getScheduledReviewCardsCount(deckId, true);
        // need this for accurate mixing ratio
        let totalNewOrWarmUpCardCount = this.getTotalScheduledNewOrWarmUpTotalCount(deckId);
        
        // modify count based on mode
        switch (mode) {
            case ReviewMode.ReviewOnly:
                newOrWarmUpCardCount = 0;
                totalNewOrWarmUpCardCount = 0;
                break;
            case ReviewMode.LearnOnly:
                previouslyStudiedCardCount = 0;
                todaysCardCount = 0;
                break;
            case ReviewMode.Normal:
            default:
                // do nothing
        }
        
        const newOrWarmUp = (newOrWarmUpCardCount > 0) ? this.getNewOrWarmUpCard(deckId) : undefined;
        const previouslyStudiedCards = (previouslyStudiedCardCount > 0) ? this.getPreviouslyStudiedCard(deckId) : undefined;
        const todaysCards = (todaysCardCount > 0) ? this.getTodaysScheduledCards(deckId)[0] : undefined;
        const arr = this.orderCardsBasedOnConfig(
            newOrWarmUp, totalNewOrWarmUpCardCount, 
            previouslyStudiedCards, previouslyStudiedCardCount, 
            todaysCards, todaysCardCount
        );
        return arr.reduce((a, b) => a ?? b, undefined);
    }
    
    private orderCardsBasedOnConfig<T>(
        newOrWarmUp: T,  totalNewOrWarmUpCount: number,
        previouslyStudied: T,  previouslyStudiedCount: number,
        today: T, todayCount: number,
        deckId: string|null = null
    ): T[] {
        const config = this.getConfig(deckId);
        const head = [];
        const mid = [today];
        const tail = [];
        
        if (config.newCardOrder === NewCardOrder.BeforeReviews) head.push(newOrWarmUp);
        if (config.newCardOrder === NewCardOrder.AfterReviews) tail.push(newOrWarmUp);
        if (config.newPreviouslyStudiedCardOrder === NewCardOrder.BeforeReviews) head.push(previouslyStudied);
        if (config.newPreviouslyStudiedCardOrder === NewCardOrder.AfterReviews) tail.push(previouslyStudied);
        if (config.newCardOrder === NewCardOrder.Mix) {
            const prob = totalNewOrWarmUpCount / (totalNewOrWarmUpCount + todayCount);
            if (Math.random() < prob) mid.unshift(newOrWarmUp); else mid.push(newOrWarmUp);
        }
        if (config.newPreviouslyStudiedCardOrder === NewCardOrder.Mix) {
            const prob = previouslyStudiedCount / (totalNewOrWarmUpCount + previouslyStudiedCount + todayCount);
            if (Math.random() < prob) mid.unshift(previouslyStudied); else mid.push(previouslyStudied);
        }
        return [...head, ...mid, ...tail];
    }
    
    skipWarmUp(deckId: string, cardId: number): void {
        const deckData = this.deckData[deckId];
        if (!deckData) return;
        this.startWarmUp(deckId, cardId);
        deckData.warmUpIds![cardId] = DEFAULT_WARMUP_MAX_COUNT;
    }
    startWarmUp(deckId: string, cardId: number): void {
        const deckData = this.deckData[deckId];
        if (!deckData) return;
        if (deckData.warmUpIds === undefined) deckData.warmUpIds = {};
        deckData.warmUpIds[cardId] = 0;
    }
    stopWarmUp(deckId: string, cardId: number): void {
        const warmUpIds = this.deckData[deckId]?.warmUpIds;
        if (!warmUpIds) return;
        delete warmUpIds[cardId];
    }
    
    getWarmUpCount(deckId: string, cardId: number): number | undefined {
        return this.deckData[deckId]?.warmUpIds?.[cardId];
    }
    getMaxWarmUpCount(): number {
        return DEFAULT_WARMUP_MAX_COUNT;
    }
    isWarmUpCard(deckId: string, cardId: number): boolean {
        return this.getWarmUpCount(deckId, cardId) !== undefined;
    }
    
    getNewOrWarmUpCard(deckId: string): number | undefined {
        const scheduledNewOrWarmUpCardsCount = this.getScheduledNewOrWarmUpCardsCount(deckId);
        const scheduledNewCardsCount = scheduledNewOrWarmUpCardsCount - this.getWarmUpCardsCount(deckId);
        
        const newCard = this.getNewCard(deckId);
        const deckData = this.deckData[deckId];
        if (!deckData.warmUpIds) return newCard;
        
        // randomly pick a warm up card
        const warmUpIds = Object.keys(deckData.warmUpIds).filter(id => !deckData.ignoredIds?.includes(+id));
        if (!warmUpIds.length) return newCard;
        const warmUpId = +warmUpIds[Math.floor(Math.random() * warmUpIds.length)];
        
        // if scheduled new cards count is 0, return the warm up card
        if (scheduledNewCardsCount <= 0) {
            return warmUpId;
        }
        
        const newCardLength = this.getNewCardsCount(deckId);
        const warmUpCardLength = warmUpIds.length;
        // randomly choose between new card and warm up card proportional to the number of the cards
        if (newCardLength + warmUpCardLength === 0) {
            return undefined;
        }
        return Math.random() < newCardLength / (newCardLength + warmUpCardLength) ?
            newCard : warmUpId;
    }
    
    getNewCard(deckId: string): number {
        const newCards = this.getNewCards(deckId);
        const id = newCards[0];
        return id;
    }
    
    getNewCards(deckId: string): number[] {
        const deckData = this.deckData[deckId];
        const groups = deckData.groups
        const cards = [...new Set(groups.flatMap((g) => g.cardIds))];
        const newCards = cards.filter((id) => this.getWenbunCustomState(deckId, id) === WenBunCustomState.New);
        return newCards;
    }
    
    getPreviouslyStudiedCard(deckId: string): number | undefined {
        const deckData = this.deckData[deckId];
        const available = deckData.previouslyStudied.filter(id => !deckData.ignoredIds?.includes(id));
        return this.getConfig(deckId).startPreviouslyStudiedCardFromTheBack ? available.at(-1) : available[0];
    }
    getNewCardsCount(deckId: string): number {
        return this.getNewCards(deckId).length;
    }
    getPreviouslyStudiedCardCount(deckId: string): number {
        const data = this.deckData[deckId];
        return data?.previouslyStudied.filter(id => !data.ignoredIds?.includes(id)).length ?? 0;
    }
    getWarmUpCardsCount(deckId: string): number {
        if (!this.deckData[deckId]?.warmUpIds) return 0;
        return Object.keys(this.deckData[deckId].warmUpIds).filter(id => !this.deckData[deckId].ignoredIds?.includes(+id)).length;
    }
    
    pushReviewLog(deckId: string, cardId: number, log: FSRS.ReviewLog): void {
        const reviewLog = {deckId, cardId, log, eventId: crypto.randomUUID()};
        this.reviewLogs.push(reviewLog);
        this.pendingReviewUploads.push(reviewLog);
    }
    setCard(deckId: string, cardId: number, card: FSRS.Card): void {
        const deckData = this.deckData[deckId];
        if (!deckData) return;
        deckData.schedule[cardId] = card;
    }
    getCard(deckId: string, cardId: number, isCreateNewCardIfNeeded = false): FSRS.Card | undefined {
        const deckData = this.deckData[deckId];
        if (!deckData) return undefined;
        if (isCreateNewCardIfNeeded && deckData.schedule[cardId] === undefined) {
            return FSRS.createEmptyCard();
        }
        return deckData.schedule[cardId];
    }
    getCardWord(deckId: string, cardId: number): string {
        const deckData = this.deckData[deckId];
        if (!deckData) return '';
        const card = deckData.deck[cardId];
        if (!card) return '';
        return card;
    }
    getCardDue(deckId: string, cardId: number): Date | undefined {
        return this.getCard(deckId, cardId)?.due;
    }
    getCardDueFormatted(deckId: string, cardId: number): string {
        if (this.isWarmUpCard(deckId, cardId)) return 'Warm Up';
        const due = this.getCardDue(deckId, cardId);
        if (!due) return 'Not Started';
        return dateDiffFormatted(this.getNow(), new Date(due));
    }
    getShortCardDueFormatted(deckId: string, cardId: number): string {
        if (this.isWarmUpCard(deckId, cardId)) return '';
        const due = this.getCardDue(deckId, cardId);
        if (!due) return '';
        return dateDiffFormatted(this.getNow(), new Date(due));
    }
    getRatingScheduledTimeStr(deckId: string, cardId: number): Record<FSRS.Grade, string> {
        const card = this.getCard(deckId, cardId, true);
        let ratingScheduledTimeStr: Record<FSRS.Grade, string> = {1: '', 2: '', 3: '', 4: ''};
        
        if (!card) return ratingScheduledTimeStr;
        const isPreviouslyStudied = this.deckData[deckId]?.previouslyStudied?.includes(cardId);
        const fsrs = isPreviouslyStudied ? this.fsrsPrevStudied : this.fsrs;
        const schedulingCards = this.repeatCapped(fsrs, card, this.getNow());
        for (const grade of FSRS_GRADES) {
            const now = schedulingCards[grade].log.review;
            const due = schedulingCards[grade].card.due;
            ratingScheduledTimeStr[grade] = dateDiffFormatted(now, due);
        }
        return ratingScheduledTimeStr;
    }
    getWenbunCustomState(deckId: string, cardId: number): WenBunCustomState {
        if (this.deckData[deckId]?.ignoredIds?.includes(cardId)) {
            return WenBunCustomState.Ignored;
        }
        if (this.deckData[deckId]?.warmUpIds?.[cardId] !== undefined) {
            return WenBunCustomState.WarmUp;
        }
        if (this.deckData[deckId]?.previouslyStudied?.includes(cardId)) {
            return WenBunCustomState.PreviouslyStudied;
        }
        const card = this.getCard(deckId, cardId);
        switch (card?.state) {
            case FSRS.State.Learning: return WenBunCustomState.Learning;
            case FSRS.State.Review: {
                //TODO: get mature limit from config
                if (card.scheduled_days >= 21) return WenBunCustomState.ReviewMature;
                else return WenBunCustomState.ReviewYoung;
            }
            case FSRS.State.Relearning: return WenBunCustomState.Relearning;
            case FSRS.State.New:
            default: return WenBunCustomState.New;
        }
    }
    
    getTodaysReviewCards(deckId: string, includeLearning = false): number[] {
        const deckData = this.deckData[deckId];
        const todaysScheduledCards = this.getTodaysScheduledCards(deckId);
        if (includeLearning) return todaysScheduledCards;
        const todaysReviewCards = todaysScheduledCards.filter((id) => deckData.schedule[id]?.state === FSRS.State.Review);
        return todaysReviewCards;
    }
    getScheduledReviewCardsCount(deckId: string, includeLearning = false): number {
        const deckData = this.deckData[deckId];
        const todaysReviewCards = this.getTodaysReviewCards(deckId, includeLearning);
        const config = this.getConfig(deckId);
        const count = Math.min(todaysReviewCards.length, config.maxReviewsPerDay - deckData.doneTodayReviewCount);
        return Math.max(0, count);
    }
    getScheduledNewOrWarmUpCardsCount(deckId: string): number {
        const config = this.getConfig(deckId);
        const deckData = this.deckData[deckId];
        const newCount = this.getNewCardsCount(deckId);
        const warmUpCount = this.getWarmUpCardsCount(deckId);
        const count = Math.min(newCount + warmUpCount, config.newCardPerDay - deckData.doneTodayNewCardCount);
        return Math.max(0, count);
    }
    getScheduledNewCardsCount(deckId: string): number {
        const scheduledOrWarmUpCount = this.getScheduledNewOrWarmUpCardsCount(deckId);
        return scheduledOrWarmUpCount - this.getWarmUpCardsCount(deckId);
    }
    getScheduledPreviouslyStudiedCardsCount(deckId: string): number {
        const config = this.getConfig(deckId);
        const deckData = this.deckData[deckId];
        const count = Math.min(this.getPreviouslyStudiedCardCount(deckId), config.newPreviouslyStudiedCardPerDay - deckData.doneTodayPreviouslyStudiedCardCount);
        return Math.max(0, count);
    }
    getLearningRelearningCardsCount(deckId: string): number {
        const deckData = this.deckData[deckId];
        return Object.entries(deckData.schedule).filter(([id, s]) => 
            s.state === FSRS.State.Learning || s.state === FSRS.State.Relearning
        ).length;
    }
    /** this will count how many time the card will appear in the warm-up phase*/
    getTotalScheduledNewOrWarmUpTotalCount(deckId: string): number {
        let count = 0;
        const max = this.getMaxWarmUpCount();
        const newCardsCount = this.getScheduledNewCardsCount(deckId);
        // assume all new cards will be in warm-up phase
        count += newCardsCount * (max + 1);
        if (this.deckData[deckId]?.warmUpIds) {
            Object.values(this.deckData[deckId].warmUpIds).forEach((c) => {
                const remainingWarmUpAppearances = max - c + 1;
                count += remainingWarmUpAppearances;
            });
        }
        return count;
    }
    
    addPreviouslyStudiedMark(deckId: string, cardId: number): void {
        const deckData = this.deckData[deckId];
        if (!deckData) return;
        if (deckData.previouslyStudied.includes(cardId)) return;
        const cardState = this.getWenbunCustomState(deckId, cardId);
        // you can only mark a new card as previously studied
        if (cardState !== WenBunCustomState.New) return;
        deckData.previouslyStudied.push(cardId);
    }
    removePreviouslyStudiedMark(deckId: string, cardId: number): void {
        const deckData = this.deckData[deckId];
        if (!deckData) return;
        const index = deckData.previouslyStudied.indexOf(cardId);
        if (index < 0) return;
        deckData.previouslyStudied.splice(index, 1);
    }
    
    ensureIgnoreIdArray(deckId: string): void {
        const deckData = this.deckData[deckId];
        if (!deckData) return;
        if (deckData.ignoredIds) return;
        deckData.ignoredIds = [];
    }
    addIgnoredMark(deckId: string, cardId: number): void {
        const deckData = this.deckData[deckId];
        if (!deckData) return;
        this.ensureIgnoreIdArray(deckId);
        if (deckData.ignoredIds?.includes(cardId)) return;
        deckData.ignoredIds?.push(cardId);
    }
    removeIgnoredMark(deckId: string, cardId: number): void {
        const deckData = this.deckData[deckId];
        if (!deckData) return;
        const index = deckData.ignoredIds?.indexOf(cardId);
        if (index == undefined || index < 0) return;
        deckData.ignoredIds?.splice(index, 1);
    }
    
    getTodaysScheduledCards(deckId: string): number[] {
        const deckData = this.deckData[deckId];
        if (!deckData) return [];
        const now = this.getNow();
        const startOfDayTime = this.getConfig(null).startOfDayTime;
        const today = getDaysSinceEpochLocal(now, startOfDayTime);
        const tomorrow = today + 1;
        
        type Entry = [string, FSRS.Card];
        let overdueLearningRelearningCards: Entry[] = [];
        let reviewCards: Entry[] = [];
        let futureLearningRelearningCards: Entry[] = [];
        
        for (const [id, s] of Object.entries(deckData.schedule)) {
            const isIgnored = !!deckData.ignoredIds?.includes(+id);
            if (isIgnored) continue;
            
            const due = new Date(s.due);
            if (s.state === FSRS.State.Review) {
                // for review cards, use date
                const dueDay = getDaysSinceEpochLocal(due, startOfDayTime);
                if (dueDay < tomorrow) {
                    reviewCards.push([id,s]);
                }
            } else {
                // learning and relearning cards is always valid
                // logic to make sure for short learning/relearning cards, it doens't get bunched at the top
                // https://discord.com/channels/1400149314323615885/1489994517301039245
                // for relearning cards, split into 2 groups, one with due time <0 and one with due time >= 0
                if (due < now) {
                    overdueLearningRelearningCards.push([id,s]);
                } else {
                    futureLearningRelearningCards.push([id,s]);
                }
            }
        }
        
        reviewCards.push(...overdueLearningRelearningCards);
        reviewCards.sort((a, b) => new Date(a[1].due).getTime() - new Date(b[1].due).getTime());
        futureLearningRelearningCards.sort((a, b) => new Date(a[1].due).getTime() - new Date(b[1].due).getTime());
        const todaysCards = [...reviewCards, ...futureLearningRelearningCards];
        return todaysCards.map((s) => +s[0]);
    }
    
    getChineseToneColor(tone?: number): string | undefined {
        if (!tone) return undefined;
        const config = this.getConfig(null);
        if (!config.zh.isColorBasedOnTone) return undefined;
        const colors = config.zh.toneColors;
        return colors[tone - 1];
    }
    getChineseToneColorArray(): string[] {
        return [1,2,3,4,5].map(i => this.getChineseToneColor(i) ?? '');
    }
    
    getAllCardIds(deckId: string): number[] {
        const deckData = this.deckData[deckId];
        if (!deckData) return [];
        return Array.from(deckData.deck.keys()).filter((id) => deckData.deck[id]);
    }
    
    splitDeckIntoGroupOfN(deckId: string, groupContentCount: number): void {
        const deckData = this.deckData[deckId];
        if (!deckData) return;
        const ids = this.getAllCardIds(deckId);
        const groups: typeof deckData.groups = [];
        const groupCount = Math.ceil(ids.length / groupContentCount);
        for (let i = 0; i < groupCount; i++) {
            const groupId = `group-${i + 1}`;
            groups.push({ 
                label: groupId, 
                cardIds: ids.slice(i * groupContentCount, (i + 1) * groupContentCount) 
            });
        }
        deckData.groups = groups;
    }
    
    getGroupLabels(deckId: string): string[] {
        const deckData = this.deckData[deckId];
        if (!deckData) return [];
        return deckData.groups.map((g) => g.label);
    }
    
    getAllNonIgnoredIds(deckId: string): number[] {
        const deckData = this.deckData[deckId];
        if (!deckData) return [];
        const allIds = this.getAllCardIds(deckId);
        return allIds.filter((id) => !deckData.ignoredIds?.includes(id));
    }
    
    async downloadProfile(): Promise<void> {
        const profileStr = this.exportProfileStr();
        const date = this.getNow().toLocaleDateString('en-CA');
        await this.fileManager.download({
            data: profileStr,
            filename: `wenbun-profile-${date}.txt`,
            mimeType: "text/plain",
        });
        const prev = this.meta.dataExportReminder ?? {};
        this.meta.dataExportReminder = {
            ...prev,
            lastExportedAt: this.getNow().toISOString(),
        };
        await this.storage.save(STORE_KEY_META, this.meta);
        this.computeDataExportReminderDue();
    }
    
    async tryUploadProfile(): Promise<boolean> {
        const payload = await this.fileManager.upload();
        if (payload === null) return false;
        if (typeof payload.data !== "string") return false;
        return this.tryImportProfileStr(payload.data);
    }
    
    getDeckProgress(deckId: string): {
        totalCount: number,
        previouslyStudiedCount: number,
        youngCount: number,
        matureCount: number,
        ignoredCount: number,
    } {
        if (this.isDeckMeta(deckId)) {
            const subDeckIds = this.deckData[deckId]?.subDeckIds ?? [];
            const progresses = subDeckIds.map(id => this.getDeckProgress(id));
            return {
                totalCount: sum(progresses.map(p => p.totalCount)),
                previouslyStudiedCount: sum(progresses.map(p => p.previouslyStudiedCount)),
                youngCount: sum(progresses.map(p => p.youngCount)),
                matureCount: sum(progresses.map(p => p.matureCount)),
                ignoredCount: sum(progresses.map(p => p.ignoredCount)),
            }
        }
        
        const deckData = this.deckData[deckId];
        if (!deckData) return {
            totalCount: 1, previouslyStudiedCount: 0,
            youngCount: 0, matureCount: 0, ignoredCount: 0,
        }
        
        const ids = this.getAllNonIgnoredIds(deckId);
        const totalCount = deckData.deck.length;
        const previouslyStudiedCount = this.getPreviouslyStudiedCardCount(deckId);
        const youngCount = ids.filter((id) => 
            this.getWenbunCustomState(deckId, id) === WenBunCustomState.ReviewYoung).length;
        const matureCount = ids.filter((id) => 
            this.getWenbunCustomState(deckId, id) === WenBunCustomState.ReviewMature).length;
        const ignoredCount = deckData.ignoredIds?.length ?? 0;
        return { totalCount, previouslyStudiedCount, youngCount, matureCount, ignoredCount }
    }
    getDeckProgressNormalized(deckId: string) {
        const p = this.getDeckProgress(deckId);
        return {
            young: p.youngCount / p.totalCount * 100,
            mature: p.matureCount / p.totalCount * 100,
            previouslyStudied: p.previouslyStudiedCount / p.totalCount * 100,
            ignored: p.ignoredCount / p.totalCount * 100,
            rest: (p.totalCount - p.youngCount - p.matureCount - p.previouslyStudiedCount - p.ignoredCount) / p.totalCount * 100,
        }
    }
    
    isAutoGrading(deckId: string|null): boolean {
        return this.getConfig(deckId).gradingMethod === 'auto';
    }
    
    storeAutoGradeLog(correctCount: number, mistakeCount: number, grade: FSRS.Grade) {
        this.autoReviewGradeLog.push({correctCount, mistakeCount, grade});
    }
    
    getStrokeSpeed(): number {
        return +(window.localStorage.getItem(LOCALSTORAGE_KEY_STROKE_SPEED) ?? 1);
    }
    setStrokeSpeed(speed: number): void {
        window.localStorage.setItem(LOCALSTORAGE_KEY_STROKE_SPEED, speed.toString());
    }
    
    adjustCardLimit(deckId: string, newc: number, previouslyc: number, reviewc: number): void {
        const deckData = this.deckData[deckId];
        if (!deckData) return;
        deckData.doneTodayNewCardCount -= newc;
        deckData.doneTodayPreviouslyStudiedCardCount -= previouslyc;
        deckData.doneTodayReviewCount -= reviewc;
    }
    
    getCurrentAppVersion(): string {
        return __APP_VERSION__;
    }
    getDeckInfo(deckId: string): typeof DeckInfo[number] {
        const deckData = this.deckData[deckId];
        const builtin = DeckInfo.find(deck => deck.id === deckId);
        if (builtin) return {...builtin, subtitle: deckSubtitle(builtin, hasMixedHskEditions(this.decks))};
        return {
            id: deckId, 
            title: deckData?.label ?? deckId, 
            subtitle: '',
            tags: (deckData?.tags as DECK_TAGS[]) ?? [],
        };
    }
    isNewUpdateExist(): boolean {
        return semverBiggerThan(__APP_VERSION__, this.meta.clientVersion ?? '0.0.0');
    }
    
    renameDeck(deckId: string, newName: string) {
        const deckData = this.deckData[deckId];
        if (!deckData) return;
        deckData.label = newName;
    }
    moveCardsIntoGroup(deckId: string, cardIds: number[], grouplabel: string) {
        const deckData = this.deckData[deckId];
        if (!deckData) return;
        if (deckData.groups.find(g => g.label == grouplabel) == undefined) {
            // create group if not exists
            deckData.groups.push({ label: grouplabel, cardIds: [] });
        }
        
        // remove from all groups (prevent duplicate)
        deckData.groups.forEach(g => {
            g.cardIds = g.cardIds.filter(id => !cardIds.includes(id));
        });
        const group = deckData.groups.find(g => g.label == grouplabel);
        group?.cardIds.push(...cardIds);
    }
    deleteCardsFromDeck(deckId: string, cardIds: number[], confirmed = false) {
        // `confirmed` optional parameter added as safety measure
        if (!confirmed) return;
        // only allowed for custom decks
        if (isBuiltinDeck(deckId)) return;
        const deckData = this.deckData[deckId];
        if (!deckData) return;
        cardIds.forEach(cardId => this._deleteCardFromDeckData(deckData, cardId));
    }
    _deleteCardFromDeckData(deckData: DeckData, cardId: number) {
        this.invalidateWordIndex();
        deckData.deck[cardId] = "";
        delete deckData.schedule[cardId];
        deckData.groups.forEach(g => {
            g.cardIds = g.cardIds.filter(id => id != cardId);
        });
    }
    modifyCardWord(deckId: string, cardId: number, newWord: string) {
        this.invalidateWordIndex();
        // only allowed for custom decks
        if (isBuiltinDeck(deckId)) return;
        const deckData = this.deckData[deckId];
        if (!deckData) return;
        deckData.deck[cardId] = newWord;
    }
    addEmptyCard(deckId: string) {
        this.invalidateWordIndex();
        // only allowed for custom decks
        if (isBuiltinDeck(deckId)) return;
        const deckData = this.deckData[deckId];
        if (!deckData) return;
        deckData.deck.push("");
        const newCardId = deckData.deck.length - 1;
        const lastGroup = deckData.groups[deckData.groups.length - 1];
        lastGroup.cardIds.push(newCardId);
    }
    
    setCustomEntry(deckId: string, cardId: number, value: string, type: 'reading' | 'meaning'): void {
        this.invalidateWordIndex();
        const deckData = this.deckData[deckId];
        if (!deckData) return;
        if (!deckData.customEntry) deckData.customEntry = {};
        if (!deckData.customEntry[cardId]) deckData.customEntry[cardId] = {};
        if (type === 'reading') deckData.customEntry[cardId].r = value;
        if (type === 'meaning') deckData.customEntry[cardId].m = value;
        // cleanup
        if (!deckData.customEntry[cardId].r && !deckData.customEntry[cardId].m) {
            delete deckData.customEntry[cardId];
        }
    }
    static getCustomEntryDictFromDeckData(deck: string[], customEntry?: Record<number, {r?: string, m?: string}>) {
        let res: Record<string, {reading?: string, meaning?: string}> = {};
        if (!customEntry) return {};
        Object.entries(customEntry).forEach(([id, entry]) => {
            const word = deck[+id];
            res[word] = {reading: entry.r, meaning: entry.m};
        });
        return res;
    }
    
    getCustomEntryDict(deckId: string) {
        const deckData = this.deckData[deckId];
        if (!deckData) return {};
        return App.getCustomEntryDictFromDeckData(deckData.deck, deckData.customEntry);
    }
    
    fixDeckIdBug(deckId: string): void {
        // there was a bug introduced in v0.11.0 (cddd17754e4d336ec012cedd5d0e4b131d5beb90)
        // where the builtin deck id was used as deck label instead, and it uses randomly generated id
        // as a simple fix, when user go to the deck page where the label is builtin deck id, 
        // we will update the id to the correct one
        const deckData = this.deckData[deckId];
        if (!deckData) return;
        const deckLabel = deckData.label;
        if (!deckLabel) return;
        delete deckData.label;
        this.deckData[deckLabel] = deckData;
        delete this.deckData[deckId];
        // this.decks = this.decks.filter(d => d != deckId);
        const index = this.decks.indexOf(deckId);
        if (index >= 0) this.decks[index] = deckLabel;
    }
    
    resetWarmUps(deckId: string) {
        const deckData = this.deckData[deckId];
        if (!deckData) return;
        deckData.warmUpIds = {};
    }
    
    /** tweak the `doneTodayNewCardCount` so that the scheduled new card will match the target */
    tweakNewCardCount(deckId: string, target: number) {
        const deckData = this.deckData[deckId];
        const count = this.getConfig(deckId).newCardPerDay - deckData.doneTodayNewCardCount;
        const diff = target - count;
        this.adjustCardLimit(deckId, diff, 0, 0);
    }
    
    getAllCustomDeckIdAndNamePairs(): {id: string, label?: string}[] {
        return Object.entries(this.deckData)
            .filter(([id, _]) => !isBuiltinDeck(id))
            .map(([id, data]) => ({id, label: data.label}));
    }
    getAllDeckIdAndNamePairs(): {id: string, label?: string}[] {
        return Object.entries(this.deckData)
            .map(([id, data]) => {
                const deckInfo = this.getDeckInfo(id);
                if (isBuiltinDeck(id)) {
                    return {id, label: deckInfo.subtitle ? `${deckInfo.title} ${deckInfo.subtitle}` : deckInfo.title};
                } else {
                    return {id, label: data.label};
                }
            });
    }
    getDeckLanguage(deckId: string): Lang {
        const tags = this.deckData[deckId]?.tags ?? [];
        if (tags.includes(DECK_TAGS.ZH_YUE)) return 'yue';
        return 'zh';
    }
    isDeckUsingExtraDict(deckId: string): boolean {
        const tags = this.deckData[deckId]?.tags ?? [];
        return !!tags.includes(DECK_TAGS.ZH_EXTRA_DICT);
    }
    
    getProfileDataDeckSummary(profileData: ProfileData): DeckInfoSummary[] {
        return Object.entries(profileData.deckData ?? {}).map(([id, deckData]) => this.getDeckInfoSummary(id, deckData));
    }
    getDeckInfoSummary(id: string, deckData: DeckData): DeckInfoSummary {
        return {
            id,
            label: deckData.label,
            studiedCount: Object.keys(deckData.schedule).length,
            totalCount: deckData.deck.filter(s => s).length,
        }
    }
    
    getBlacklistAudioSrc(): string[] {
        return this.getConfig(null).zh.audioSrcBlacklist ?? [];
    }
    ensureAudioSrcBlacklist() {
        if (!this.config.zh.audioSrcBlacklist) this.config.zh.audioSrcBlacklist = [];
    }
    blacklistAudioSrc(src: string) {
        this.ensureAudioSrcBlacklist();
        const list = this.config.zh.audioSrcBlacklist;
        if (list && !list.includes(src)) list.push(src);
    }
    unblacklistAudioSrc(src: string) {
        this.ensureAudioSrcBlacklist();
        const list = this.config.zh.audioSrcBlacklist;
        if (!list) return;
        const index = list.indexOf(src);
        if (index >= 0) list.splice(index, 1);
    }
    
    isDeckMeta(deckId: string): boolean {
        const deck = this.deckData[deckId];
        return !!deck?.isMetaDeck;
    }
    
    getDeckLastStudied(deckId: string): Date {
        if (this.isDeckMeta(deckId)) {
            const subDeckIds = this.deckData[deckId].subDeckIds ?? [];
            const lastStudied = subDeckIds.map(id => this.getDeckLastStudied(id));
            return lastStudied.reduce((a, b) => a > b ? a : b, new Date(0));
        } else {
            const deckData = this.deckData[deckId];
            return Object.values(deckData.schedule).map(s => s.last_review)
                .filter(s => s).reduce((a, b) => a! > b! ? a : b, new Date(0)) ?? new Date(0);
        }
    }

    getTodaysCardGrouped(deckId: string): {
        newOrWarmUp: {cardId: number, deckId: string}[], 
        previouslyStudied: {cardId: number, deckId: string}[], 
        review: {cardId: number, deckId: string}[]
    } {
        const empty = {
            newOrWarmUp: [] as {cardId: number, deckId: string}[],
            previouslyStudied: [] as {cardId: number, deckId: string}[],
            review: [] as {cardId: number, deckId: string}[],
        };
        const deckData = this.deckData[deckId];
        if (!deckData) return empty;
        
        if (this.isDeckMeta(deckId)) {
            const subDeckIds = deckData.subDeckIds ?? [];
            return subDeckIds.reduce((acc, id) => {
                const grouped = this.getTodaysCardGrouped(id);
                acc.newOrWarmUp.push(...grouped.newOrWarmUp);
                acc.previouslyStudied.push(...grouped.previouslyStudied);
                acc.review.push(...grouped.review);
                return acc;
            }, empty);
        }
        
        const warmUpIds = Object.keys(deckData.warmUpIds ?? {}).map(Number).filter(id => !deckData.ignoredIds?.includes(id));
        const scheduledNewOrWarmUpCount = this.getScheduledNewOrWarmUpCardsCount(deckId);
        const scheduledNewCount = Math.max(0, this.getScheduledNewCardsCount(deckId));
        const newIds = this.getNewCards(deckId).slice(0, scheduledNewCount);
        const newOrWarmUpIds = [...warmUpIds, ...newIds].slice(0, scheduledNewOrWarmUpCount);
        
        const previouslyStudiedCount = this.getScheduledPreviouslyStudiedCardsCount(deckId);
        const eligible = deckData.previouslyStudied.filter(id => !deckData.ignoredIds?.includes(id));
        const previouslyStudiedIds = this.getConfig(deckId).startPreviouslyStudiedCardFromTheBack
            ? eligible.slice(Math.max(0, eligible.length - previouslyStudiedCount)).reverse()
            : eligible.slice(0, previouslyStudiedCount);
        
        const reviewCount = this.getScheduledReviewCardsCount(deckId, true);
        const reviewIds = this.getTodaysScheduledCards(deckId).slice(0, reviewCount);
        
        return {
            newOrWarmUp: newOrWarmUpIds.map(cardId => ({ cardId, deckId })),
            previouslyStudied: previouslyStudiedIds.map(cardId => ({ cardId, deckId })),
            review: reviewIds.map(cardId => ({ cardId, deckId })),
        };
    }
}

// Decorators
// function HandleMetaDeckForCount() {
//     return function ( 
//         value: (deckId: string) => number,
//         context: ClassMethodDecoratorContext) 
//     {
//         if (context.kind !== "method")  return;
//         return function (this: App, deckId: string) {
//             if (this.isDeckMeta(deckId)) {
//                 const subDeckIds = this.deckData[deckId].subDeckIds;
//                 if (subDeckIds) {
//                     return subDeckIds.reduce((sum, id) => sum + value.call(this, id), 0);
//                 }
//             }
//             return value.call(this, deckId);
//         }
//     }
// }

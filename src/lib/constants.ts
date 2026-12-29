import { base } from "$app/paths";

export enum DECK_TAGS {
    ZH_TRAD = "ZH_TRAD",
    ZH_YUE = "ZH_YUE",
    ZH_EXTRA_DICT = "ZH_EXTRA_DICT",
}

const previousEditions = [
    // {id: 'test', title: 'Test', subtitle: '', src: 'test.txt'},
    {id: 'hsk1-v2.0', title: 'HSK 1', subtitle: '(v2.0)', src: 'hsk1-v2.0.txt'},
    {id: 'hsk2-v2.0', title: 'HSK 2', subtitle: '(v2.0)', src: 'hsk2-v2.0.txt'},
    {id: 'hsk3-v2.0', title: 'HSK 3', subtitle: '(v2.0)', src: 'hsk3-v2.0.txt'},
    {id: 'hsk4-v2.0', title: 'HSK 4', subtitle: '(v2.0)', src: 'hsk4-v2.0.txt'},
    {id: 'hsk5-v2.0', title: 'HSK 5', subtitle: '(v2.0)', src: 'hsk5-v2.0.txt'},
    {id: 'hsk6-v2.0', title: 'HSK 6', subtitle: '(v2.0)', src: 'hsk6-v2.0.txt'},
    {id: 'hsk1-v3.0', title: 'HSK 1', subtitle: '(v3.0)', src: 'hsk1-v3.0.txt', color: '#3E92CC'},
    {id: 'hsk2-v3.0', title: 'HSK 2', subtitle: '(v3.0)', src: 'hsk2-v3.0.txt', color: '#3E92CC'},
    {id: 'hsk3-v3.0', title: 'HSK 3', subtitle: '(v3.0)', src: 'hsk3-v3.0.txt', color: '#3E92CC'},
    {id: 'hsk4-v3.0', title: 'HSK 4', subtitle: '(v3.0)', src: 'hsk4-v3.0.txt', color: '#3E92CC'},
    {id: 'hsk5-v3.0', title: 'HSK 5', subtitle: '(v3.0)', src: 'hsk5-v3.0.txt', color: '#3E92CC'},
    {id: 'hsk6-v3.0', title: 'HSK 6', subtitle: '(v3.0)', src: 'hsk6-v3.0.txt', color: '#3E92CC'},
    {id: 'hsk7-v3.0', title: 'HSK 7 - 9', subtitle: '(v3.0)', src: 'hsk7-v3.0.txt', color: '#3E92CC'},
]

interface BuiltinDeck {
    id: string;
    title: string;
    subtitle: string;
    src: string;
    color?: string;
    tags?: DECK_TAGS[];
    new_version?: string;
    edition?: 2021 | 2026;
    deprecated?: boolean;
}

export const MainDeckInfo: BuiltinDeck[] = previousEditions.flatMap(deck => {
    if (!deck.id.endsWith('-v3.0')) return [deck];
    const successor = deck.id + '_2026';
    return [
        { ...deck, id: successor, edition: 2026, src: successor + '.txt' },
        { ...deck, edition: 2021, deprecated: true, new_version: successor },
    ];
});

const variants = [
    { label: 'Simplified', suffix: '', tags: [] },
    { label: 'Traditional', suffix: '-trad', tags: [DECK_TAGS.ZH_TRAD] },
    { label: 'Cantonese', suffix: '-yue', tags: [DECK_TAGS.ZH_YUE, DECK_TAGS.ZH_TRAD] },
];

export const DeckFilters = variants.map(variant => variant.label);
export const DeckInfo: (Omit<BuiltinDeck, "src"> & {src?: string})[] = variants.flatMap(variant =>
    MainDeckInfo.map(deck => ({
        ...deck,
        id: deck.id + variant.suffix,
        subtitle: deck.subtitle + ' - ' + variant.label,
        tags: variant.tags,
        new_version: deck.new_version && deck.new_version + variant.suffix,
    }))
);

const deckEditions = new Map(DeckInfo.map(deck => [deck.id, deck.edition]));

export function hasMixedHskEditions(deckIds: Iterable<string>) {
    const editions = new Set<number>();
    for (const id of deckIds) {
        const edition = deckEditions.get(id);
        if (edition) editions.add(edition);
        if (editions.size > 1) return true;
    }
    return false;
}

export function deckSubtitle(deck: typeof DeckInfo[number], showEdition: boolean) {
    if (deck.edition && showEdition) {
        return deck.subtitle.replace('(v3.0)', `(v3.0 · ${deck.edition})`);
    }
    return deck.subtitle;
}

export function getDeckSuccessor(id: string, catalog = DeckInfo) {
    const seen = new Set([id]);
    let current = catalog.find(deck => deck.id === id);
    let successor: typeof current;
    while (current?.new_version) {
        if (seen.has(current.new_version)) return undefined;
        seen.add(current.new_version);
        current = catalog.find(deck => deck.id === current!.new_version);
        if (!current) return undefined;
        successor ??= current;
    }
    return successor;
}

export const CHARACTER_WRITER_DRAWING_WIDTH = 20;

export const ChineseToneColorPalette = {
    Default: ['#3E92CC', '#419E6F', '#7C3AED', '#DB6B6C', '#555555'],
    "Tofu Like": ['#DB6B6C','#419E6F', '#3E92CC', '#7C3AED', '#555555'],
    "Default Dark": ['#7BC6F3', '#7DD5A6', '#B998FF', '#F39496', '#E9F1F4'],
    "Tofu Like Dark": ['#F39496', '#7DD5A6', '#7BC6F3', '#B998FF', '#E9F1F4'],
}

export const CHINESE_DICT_SRC = `${base}/wenbun-assets/zh/zh_dict.json`;
export const CHINESE_EXAMPLES_SRC = `${base}/wenbun-assets/zh/zh_example_sentences.json`;
export const CHINESE_MANDARIN_ALTERNATIVES_SRC = `${base}/wenbun-assets/zh/zh_mandarin_alternatives.json`;
export const CHINESE_CC_CEDICT_SRC = `${base}/wenbun-assets/zh/zh_cc_cedict_array.json`;
export const CHINESE_MAKEMEAHANZI_SRC = `${base}/wenbun-assets/zh/zh_makemeahanzi.jsonl`;
export const CHINESE_CUSTOM_NOTES_SRC = `${base}/wenbun-assets/zh/zh_note.jsonl`;
export const HANZI_WRITER_DATA_CHARS_SRC = `${base}/wenbun-assets/hanzi_writer_data_chars.txt`;
export const HANZI_WRITER_DATA_DIR_SRC = `${base}/wenbun-assets/hanzi-writer-data/`;

export const SLUG_NO_DATA_IN_DICT = "ERROR: information about this word is not available in the dictionary. Please report this issue to the developer.";
export const SLUG_NO_DATA_IN_HANZI_WRITER = "Character(s) in this word are not supported by Hanzi Writer. This word will be ignored. If you want to allow this, check the checkbox below.";
export const SLUG_NO_DATA_IN_DICT_PREVIEW = "This word doesn't exist in the dictionary. Try enabling custom dictionary or import your own reading and meaning."
export const SLUG_WORD_NOT_SUPPORTED_BY_HANZI_WRITER = "One or more characters in this word are not supported by Hanzi Writer. Press Ignore to skip this word. Or contact the developer if you think this is a mistake."
export const SLUG_UNSUPPORTED_CHAR_INTERACTION_WARNING = "This character is not supported by Hanzi Writer yet. If you think this is a mistake, please report it to the developer."
export const SLUG_UNSUPPORTED_CHAR_INTERACTION_NEXT = "Tap to move to the next character."

export const DEFAULT_FSRS_PARAM =  [
    0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 
    0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542, 
]

export const WENBUN_AUDIO_URL = "https://github.com/ray-pH/wenbun-audio/raw/refs/heads/main"
export const WENBUN_CACHE_AUDIO_URL = `/cached/wenbun-audio`
export const ZH_AUDIO_DICT_SRC = `${base}/wenbun-assets/audio_dict/zh_audio_dict.json`;
export const YUE_AUDIO_DICT_SRC = `${base}/wenbun-assets/audio_dict/yue_audio_dict.json`;
export const WENBUN_AUDIO_ZH_PREFIX_SRC = `/hugolpz-audio-cmn-64k/syllabs/cmn-`

export const SETTINGS_LABEL_DATA = {
    startOfDayTime: {
        label: "New Day Starts At",
        help: "Sets when daily limits reset and review cards become due for the next day.",
    },
    newCardPerDay: {
        label: "New Card Per Day",
        help: "Specifies the number of new cards to learn each day.",
    },
    maxReviewsPerDay: {
        label: "Max Reviews Per Day",
        help: "Specifies the maximum number of cards to review each day.",
    },
    newCardOrder: {
        label: "New Card Order",
        help: "Specifies how new cards are interleaved with review cards.",
    },
    newPreviouslyStudiedCardPerDay: {
        label: "New Previously Studied Card Per Day",
        help: "Specifies the number of cards per day drawn from the \"Previously Studied\" pool.",
    },
    newPreviouslyStudiedCardOrder: {
        label: "New Previously Studied Card Order",
        help: "Specifies how cards from the “Previously Studied” pool are interleaved with review cards.",
    },
    gradeWarmUpCards: {
        label: "Grade New/Warm-Up Cards",
        help: "When disabled, the system will always make sure that new cards will be studied again the next day. (internally grade the last warm-up as \"Fail/Again\")",
    },
    startPreviouslyStudiedCardFromTheBack: {
        label: "Start Previously Studied Card From The Back",
        help: "When enabled, the previously studied card will be drawn from the back of the pool.",
    },
    separateLearnAndReview: {
        label: "Separate Learn and Review",
        help: "When enabled, the app will treat learning and review as separate sessions, with individual buttons to begin each.",
    },
    
    colorScheme: {
        label: "Color Scheme",
        help: "Choose the app color scheme.",
    },
    uiScale: {
        label: "UI Scale",
        help: "Specifies the UI scale.",
    },
    customFontSize: {
        label: "Custom Font Size",
        help: "Specifies the custom font size for the UI Scale. 'small' is 10px, 'normal' is 16px. (min 8, max 32)",
    },
    playSuccessSound: {
        label: "Play Success Sound",
        help: "Play a 'ding' sound when a character is answered correctly.",
    },
    showReadingOnFail: {
        label: "Show Reading On Fail/Reveal",
        help: "When enabled, the reading will be shown after the fail/reveal button is pressed.",
    },
    showDeckLastStudyTime: {
        label: "Show Deck Last Study Time",
        help: "When enabled, the last study time of each deck will be shown.",
    },
    showReviewUndoRedo: {
        label: "Show Review Undo/Redo Buttons",
        help: "Show the undo and redo buttons in the review bar.",
    },
    enableNextKeyButtons: {
        label: "Enable Next Button Keys",
        help: "When enabled, you can press the next key to move to the next card.",
    },
    nextKeyButtons: {
        label: "Next Button Keys",
        help: "",
    },
    
    learningSteps: {
        label: "Learning Steps",
        help: "Defines the sequence of intervals used by FSRS during the initial learning phase before cards enter the long-term review schedule.",
    },
    previouslyStudiedLearningSteps: {
        label: "Previously Studied Learning Steps",
        help: "Defines the sequence of intervals used by FSRS during the initial learning phase for cards in the \"Previously Studied\" pool before they enter the long-term review schedule.",
    },
    desiredRetention: {
        label: "Desired Retention",
        help: "Defines the target probability of successful recall. Higher values increase review frequency (recommended range: 0.8–0.9).",
    },
    maximumInterval: {
        label: "Maximum Review Interval (days)",
        help: "Limits future review intervals to this many days. Lower values may increase your workload. Existing due dates and explicit learning steps are not changed.",
    },
    enableShortTerm: {
        label: "Enable Short Term",
        help: "When enabled, failed cards can reappear in the same session. When disabled, the short-term review schedule (less than 24 hours) is bypassed.",
    },
    enableFuzz: {
        label: "Enable Fuzz",
        help: "When enabled, introduces slight random variation to intervals to prevent reviews from clustering on the same day.",
    },
    FSRSParams: {
        label: "FSRS Params",
        help: "Specifies advanced parameters for the FSRS review algorithm.",
    },
    gradingMethod: {
        label: "Grading Method",
        help: "Whether the system will grade the cards automatically or let the user manually grade them.",
    },
    isAutoNextOnSuccess: {
        label: "Auto Next On Success",
        help: "When enabled, the app will automatically move to the next card after a \"correct\" answer (not failed).",
    },
    strokeLeniency: {
        label: "Stroke Grading Leniency",
        help: "(default 1.5) This can be set to make stroke grading more or less lenient. The closer this is to 0 the more strictly the quiz is graded."
    },
    strokeFadeDuration: {
        label: "Stroke Fade Duration",
        help: "(default 400) stroke fade duration in ms."
    },
    showHealthBar: {
        label: "Show Health Bar",
        help: "Displays a progress bar above the character grid that drains as you make stroke mistakes, indicating the auto-graded grade."
    },
    showHintAfterMissesCount: {
        label: "Show Hint After Misses",
        help: "Specifies the number of misses before the hint will be shown.",
    },
    writingMode: {
        label: "Writing Mode",
        help: "- [Default] Write each stroke on-screen for automatic grading.\n - [Manual] Write freely on-screen with flexible stroke order (no strict stroke-order grading), then manually grade your answer.\n - [External] Write on paper or elsewhere outside the app."
    },
    failWholeWord: {
        label: "Fail Whole Word",
        help: "When enabled, clicking \"Fail/Reveal\" will fail the entire word, instead of just the current character.",
    },
    
    isShowPlecoLink: {
        label: "Show Pleco Link",
        help: "When enabled, a link to open Pleco will be shown on the dictionary.",
    },
    isShowDongLink: {
        label: "Show Dong Link",
        help: "When enabled, a link to open Dong-Chinese's dictionary will be shown on the dictionary.",
    },
    showExampleSentences: {
        label: "Show Example Sentences",
        help: "Display Mandarin example sentences in the dictionary.",
    },
    showExampleSentencePinyin: {
        label: "Show Example Sentence Pinyin",
        help: "Display pinyin below Mandarin example sentences.",
    },
    colorExampleSentencesByTone: {
        label: "Color Example Sentences by Tone",
        help: "Apply your tone colors to characters in Mandarin example sentences.",
    },
    
    zhIsColorBasedOnTone: {
        label: "Color Characters Based On Their Tone",
        help: "When enabled, assigns a distinct color to each Chinese tone to facilitate recognition.",
    },
    zhToneColors: {
        label: "Tone Colors",
        help: "Specifies the colors used for each Chinese tone.",
    },
    zhTone1: { label: "Tone 1", help: "" },
    zhTone2: { label: "Tone 2", help: "" },
    zhTone3: { label: "Tone 3", help: "" },
    zhTone4: { label: "Tone 4", help: "" },
    zhToneNeutral: { label: "Neutral", help: "" },
    zhAlwaysShowReading: {
        label: "Always Show Reading",
        help: "When disabled, the reading will only be shown after the card is answered correctly.",
    },
    zhMandarinReading: {
        label: "Mandarin Reading",
        help: "Specifies which reading to show"
    },
    zhPlayAudio: {
        label: "Play Audio",
        help: "Play audio when the card is answered correctly or when displaying a new card.",
    },
    zhForceStopAudioOnNextCard: {
        label: "Force Stop Audio On Next Card",
        help: "When enabled, the audio will be stopped when the next card is displayed.",
    },
    zhUseAiGeneratedAudioForMissingAudio: {
        label: "Use AI Generated Audio For Missing Audio",
        help: "When enabled, the audio will be generated by AI when the audio file is missing. Otherwise, spliced audio from syllables will be used (bad quality).",
    },
    
    // custom deck
    deckName: {
        label: "Deck Name",
        help: "Specifies the name of the deck.",
    },
    globalWordSync: {
        label: "Share word progress across decks",
        help: "Pause or resume progress sharing for all decks.",
    },
    deckWordSync: {
        label: "Share word progress for this deck",
        help: "Share review schedules with matching cards in other decks.",
    },
    hideNewVersionNotice: {
        label: "Hide new version notice",
        help: "Hide the update reminder on this deck’s overview and card list.",
    },
    deckLanguage: {
        label: "Deck Language",
        help: "Specifies the language of the deck.",
    },
    deckEnableCustomDictionary: {
        label: "Enable Custom Dictionary",
        help: "When enabled, the custom dictionary (CC-CEDICT) will be used to look up words in the deck. (initial loading may take a while)",
    },
    allowHanziWriterUnsupported: {
        label: "Allow Hanzi Writer Unsupported",
        help: "When enabled, words that are not supported by Hanzi Writer are not marked as issues. Unsupported character(s) will still be shown, but they will not be graded per stroke.",
    },
    addToExistingDeck: {
        label: "Add To Existing Deck",
        help: "When enabled, the new cards will be added to an existing deck.",
    },

    dataExportReminderEnabled: {
        label: "Data Export Reminder",
        help: "When enabled, the app will remind you to export your profile data periodically while using the browser without login.",
    },
    dataExportReminderPeriod: {
        label: "Data Export Reminder Period",
        help: "How often to show the reminder: daily, 2day, 3day, 4day, weekly, or monthly.",
    },
    
    //
    experimentalApplePencilFix: {
        label: "Experimental Apple Pencil Fix",
        help: "When enabled, the app will try to fix the Apple Pencil bug.",
    },
}

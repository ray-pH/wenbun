<script lang="ts">
    import { ChineseMandarinReading, stripIDC, tagChineseChars, TONE_PREFIX, toneFromPinyin, type ChineseCharacterWordlist, type IChineseCharDecomposition, type TaggedChunk } from "$lib/chinese";
    import { pinyinToZhuyin } from "pinyin-zhuyin";
    import ZhDict from "$lib/components/ZhDict.svelte";
    import { openUrl } from "@tauri-apps/plugin-opener";
    import { isTauri } from "@tauri-apps/api/core";
    import { annotateMandarinExample, exampleSentenceText, loadMandarinExamples, type MandarinExamples } from "$lib/mandarinExamples";
    
    interface Props {
        charData: {
            characters: string;
            tones: number[];
            meaning: string;
        }
        wordlist: ChineseCharacterWordlist
        toneColors: string[];
        zhReading: ChineseMandarinReading;
        isOpenChildrenDict?: boolean;
        isShowPlecoLink?: boolean;
        isShowDongLink?: boolean;
        showExamples?: boolean;
        showExampleSentencePinyin: boolean;
        exampleToneColors?: string[];
        exampleScript?: 'simplified' | 'traditional';
    }
    let { 
        charData, wordlist, toneColors, zhReading,
        isShowPlecoLink, isShowDongLink,
        showExamples = true, showExampleSentencePinyin, exampleToneColors, exampleScript,
        isOpenChildrenDict = $bindable()
    }: Props = $props();
    let word = $derived(charData.characters ?? "");
    let wordColors = $derived(charData.tones.map(tone => toneColors[tone-1]));
    let wordData = $derived(wordlist.getWordDecompData(word));
    let isComposite = $derived(word.length > 1);

    let examplePack = $state.raw<MandarinExamples>();
    let examples = $derived.by(() => {
        const pack = examplePack;
        if (!pack || !wordlist.initialized || wordlist.lang !== 'zh') return [];
        const headword = wordlist.toSimplified(word);
        const ids = pack.words[headword];
        return Array.isArray(ids) ? ids.map(id => pack.examples[id]) : [];
    });
    $effect(() => {
        if (!showExamples || !word || wordlist.lang !== 'zh') return;
        let active = true;
        loadMandarinExamples().then(pack => {
            if (active) examplePack = pack;
        }).catch(() => {
            // Definitions are still available if the optional data cannot be loaded.
        });
        return () => { active = false; };
    });
    
    function reading(pinyin: string, zhReading: ChineseMandarinReading): string {
        if (zhReading === ChineseMandarinReading.Zhuyin) {
            return pinyinToZhuyin(pinyin);
        } else {
            return pinyin;
        }
    }
    function getComponentsFromDecomposition(decompStr: string): string[] {
        let str = stripIDC(decompStr);
        // remove full-width question mark '？' (U+FF1F)
        str = str.replace(/\uFF1F/gu, "");
        return str.split('');
    }
    function hasComponents(decompStr: string): boolean {
        return getComponentsFromDecomposition(decompStr).length > 0;
    }
    
    let childrenCharData: Props['charData'] | undefined = $state(undefined);
    let isNestedChildrenDictOpen = $state(false);
    function setChildrenChar(char: string) {
        if (char === word) return;
        const charData = wordlist.getCharDecompData(char);
        childrenCharData = {
            characters: char,
            tones: [toneFromPinyin(charData?.pinyin?.[0] ?? "")],
            meaning: charData?.definition ?? "",
        }
        isOpenChildrenDict = true;
    }
    function removeChildrenChar() {
        childrenCharData = undefined;
        isOpenChildrenDict = false;
    }
    
    function getTone(char: string): number {
        const charData = wordlist.getCharDecompData(char);
        return toneFromPinyin(charData?.pinyin?.[0] ?? "");
    }
    function getToneBasedColor(char: string): string {
        const tone = getTone(char);
        return toneColors[tone-1];
    }
    function openExternal(url: string) {
        if (isTauri()) {
            openUrl(url);
        } else {
            open(url, '_blank');
        }
    }
    function openCredit(event: MouseEvent & { currentTarget: HTMLAnchorElement }) {
        if (!isTauri()) return;
        event.preventDefault();
        openExternal(event.currentTarget.href);
    }

</script>

<div class="dict-container">
    {#if childrenCharData}
        {#if !isNestedChildrenDictOpen}
            <button onclick={() => removeChildrenChar()} class="dict-back-button">
                <i class="fa-solid fa-angle-left"></i>
                {word}
            </button>
        {/if}
        <ZhDict
            charData={childrenCharData} 
            wordlist={wordlist}
            toneColors={toneColors}
            zhReading={zhReading}
            isShowPlecoLink={isShowPlecoLink}
            isShowDongLink={isShowDongLink}
            {showExamples}
            {showExampleSentencePinyin}
            {exampleToneColors}
            {exampleScript}
            bind:isOpenChildrenDict={isNestedChildrenDictOpen}
        />
    {:else}
        {@render DictMainContent()}
    {/if}
</div>
    
{#snippet DictMainContent()}
    {#if isShowPlecoLink}
        <button class="extern-a-button pleco"
            onclick={() => openExternal(`plecoapi://x-callback-url/s?q=${word}`)}>
            <img src="/assets/imgs/pleco-favicon.ico" alt="Pleco">
            <span>Pleco</span>
        </button>
    {/if}
    {#if isShowDongLink}
        <button class="extern-a-button dong"
            onclick={() => openExternal(`https://www.dong-chinese.com/wiki/${word}`)}>
            <img src="/assets/imgs/dong-favicon.png" alt="Dong Chinese">
            <span>Dong-Chinese</span>
        </button>
    {/if}
    {#if isComposite}
        <div class="row">
            <div class="label">Simplified</div>
            <div class="value chinese-font">
                {@render ColoredString(wordlist.toSimplified(word), wordColors)}
            </div>
        </div>
        <div class="row">
            <div class="label">Traditional</div>
            <div class="value chinese-font">
                {@render ColoredString(wordlist.toTraditional(word), wordColors)}
            </div>
        </div>
        <div class="row">
            <div class="label">Definition</div>
            <div class="value">{charData.meaning ?? ''}</div>
        </div>
        {@render ExampleSentences()}
        <div class="sep"></div>
        <div style="margin-bottom: 0.5em">
            <b>Components</b> :
        </div>
    {/if}
    {#each wordData as data}
        <div class="char-decomp" style="--tone-color: {toneColors[toneFromPinyin(data.pinyin?.[0] ?? '')-1]}">
            <div class="char-container">
                <div class="char chinese-font">
                    {data.character}
                </div>
                <div class="char-pinyin">
                    {reading(data.pinyin?.[0] ?? '', zhReading)}
                </div>
            </div>
            <div class="char-info">
                <div class="row">
                    <div class="label">Simplified</div>
                    <div class="value chinese-font colored">
                        {@render ClickableChar(wordlist.toSimplified(data.character))}
                    </div>
                </div>
                <div class="row">
                    <div class="label">Traditional</div>
                    <div class="value chinese-font colored">
                        {@render ClickableChar(wordlist.toTraditional(data.character))}
                    </div>
                </div>
                <div class="sep"></div>
                <div class="row">
                    <div class="label">Definition</div>
                    <div class="value">{data.definition ?? ''}</div>
                </div>
                {#if wordlist.getCustomNote(word)}
                    <div class="row">
                        <div class="label">Note</div>
                        <div class="value">
                            {@render TaggedChunkSpans(tagChineseChars(wordlist.getCustomNote(word) ?? ''))}
                        </div>
                    </div>
                {/if}
                <!-- <div class="row">
                    <div class="label">Radical</div>
                    <div class="value">{@render SimpleExpand(wordlist.getCharDecompData(data.radical))}</div>
                </div>
                <div class="sep"></div> -->
                {#if data.etymology}
                    <div class="sep"></div>
                    <div class="row">
                        <div class="label">Etymology</div>
                        <div class="value">{data.etymology.type}</div>
                    </div>
                    {#if data.etymology.hint && data.etymology.type !== 'pictophonetic'}
                        <div class="row">
                            <div class="label">Hint</div>
                            <div class="value">
                                {@render TaggedChunkSpans(tagChineseChars(data.etymology.hint))}
                            </div>
                        </div>
                    {/if}
                    {#if data.etymology.semantic}
                        <div class="row">
                            <div class="label">Semantic</div>
                            <div class="value">{@render SimpleExpand(wordlist.getCharDecompData(data.etymology.semantic))}</div>
                        </div>
                    {/if}
                    {#if data.etymology.phonetic}
                        <div class="row">
                            <div class="label">Phonetic</div>
                            <div class="value">{@render SimpleExpand(wordlist.getCharDecompData(data.etymology.phonetic))}</div>
                        </div>
                    {/if}
                {/if}
                {#if hasComponents(data.decomposition)}
                    <div class="sep"></div>
                    <div class="row">
                        <div class="label">Components</div>
                        <div class="value">
                            {#each getComponentsFromDecomposition(data.decomposition) as char}
                                {@render SimpleExpand(wordlist.getCharDecompData(char))}
                            {/each}
                        </div>
                    </div>
                {/if}
            </div>
        </div>
    {/each}
    {#if !isComposite}
        {@render ExampleSentences()}
    {/if}
{/snippet}

{#snippet ExampleSentences()}
    {#if showExamples && examplePack && examples.length}
        <section class="example-sentences" aria-label="Mandarin examples">
            <div><strong>Examples :</strong></div>
            <ul>
                {#each examples as [mandarin, english] (mandarin[0])}
                    {@const sentence = exampleSentenceText(mandarin[2], exampleScript, wordlist)}
                    {@const annotation = (showExampleSentencePinyin || exampleToneColors)
                        ? annotateMandarinExample(sentence, wordlist.toSimplified(sentence))
                        : undefined}
                    <li>
                        <div class="chinese-font example-mandarin" lang="zh">
                            {#if exampleToneColors && annotation}
                                {#each annotation.chunks as { character, tone }}<span style:color={tone === undefined ? undefined : exampleToneColors[tone - 1]}>{character}</span>{/each}
                            {:else}
                                {sentence}
                            {/if}
                        </div>
                        {#if showExampleSentencePinyin && annotation}
                            <div class="example-pinyin" lang="zh-Latn-pinyin">{annotation.transcription}</div>
                        {/if}
                        <div lang="en">{english[2]}</div>
                    </li>
                {/each}
            </ul>
            {#key word}
                <details class="example-credits">
                    <summary>Sources</summary>
                    <ol>
                        {#each examples as [mandarin, english] (mandarin[0])}
                            <li>Tatoeba · {@render SentenceCredit(mandarin, 'Mandarin')} · {@render SentenceCredit(english, 'English')}</li>
                        {/each}
                    </ol>
                </details>
            {/key}
        </section>
    {/if}
{/snippet}

{#snippet SentenceCredit(sentence: MandarinExamples['examples'][number][number], language: string)}
    {@const source = `${examplePack?.source}en/sentences/show/${sentence[0]}`}
    <a href={source} target="_blank" rel="noopener noreferrer" aria-label={`${language} sentence by ${sentence[1]} on Tatoeba`} onclick={openCredit}>{sentence[1]}</a>
    (<a href={examplePack?.licenses[sentence[3]]} target="_blank" rel="noopener noreferrer" onclick={openCredit}>{sentence[3]}</a>)
{/snippet}

{#snippet SimpleExpand(decomp?: IChineseCharDecomposition)}
    {#if decomp}
        <div class="simple-decomp" style="--tone-color: {toneColors[toneFromPinyin(decomp.pinyin?.[0] ?? '')-1]}">
            <button onclick={() => setChildrenChar(decomp.character)} class="simple-char-button">
                <span class="simple-char chinese-font">{decomp.character}</span>
                <span class="simple-pinyin">{reading(decomp.pinyin?.[0] ?? '', zhReading)}</span>
            </button>
            <span class="simple-sep">&mdash;</span>
            <span class="simple-def">{decomp.definition ?? ''}</span>
        </div>
    {/if}
{/snippet}

{#snippet ColoredString(string: string, colors: string[])}
    {#each string as char, i}
        <span style="color: {colors[i]}">
            {@render ClickableChar(char)}
        </span>
    {/each}
{/snippet}

{#snippet TaggedChunkSpans(chunks: TaggedChunk[])}
    {#each chunks as c}
        {#if c.isChineseChar}
            <span style="color: {getToneBasedColor(c.text)}" class="chinese-font">
                {@render ClickableChar(c.text)}
            </span>
        {:else}
            <span>{c.text}</span>
        {/if}
    {/each}
{/snippet}

{#snippet ClickableChar(char: string)}
    <button onclick={() => setChildrenChar(char)} class="simple-char-button">{char}</button>
{/snippet}

<style>
    .example-sentences {
        margin: 1em 0;
    }
    .example-sentences ul {
        display: grid;
        gap: 0.75em;
        margin: 0.4em 0 0;
        padding: 0;
        list-style: none;
    }
    .chinese-font.example-mandarin {
        font-size: 1.2em;
    }
    .example-pinyin {
        color: var(--theme-muted, #666);
        font-size: 0.875em;
        margin-bottom: 0.15em;
    }
    .example-credits {
        color: var(--theme-muted, #666);
        margin-top: 0.6em;
        font-size: 0.75em;
        overflow-wrap: anywhere;
    }
    .example-credits summary {
        width: fit-content;
        cursor: pointer;
    }
    .example-credits ol {
        display: grid;
        gap: 0.25em;
        margin: 0.35em 0 0;
        padding-inline-start: 1.4em;
    }
    .example-credits a {
        color: inherit;
        text-decoration-color: color-mix(in srgb, currentColor 40%, transparent);
        text-underline-offset: 0.15em;
    }
    .example-credits a:is(:hover, :focus-visible) {
        text-decoration-color: currentColor;
    }
    .char-decomp {
        display: flex;
        flex-direction: row;
        gap: 1em;
        margin-bottom: 2em;
    }
    .char-container {
        display: flex;
        flex-direction: column;
        align-items: center;
        background-color: var(--theme-dictionary-character-surface, var(--theme-surface-alt, #E0E0E0));
        border-radius: 0.5rem;
        padding: 0.2em;
        min-width: 4em;
    }
    .char {
        font-size: 2em !important;
    }
    .char-info {
        flex-grow: 1;
    }
    .row {
        display: flex;
        .label {
            color: var(--theme-dictionary-label-text, var(--theme-muted, gray));
            margin-right: 0.5em;
            font-size: 0.8em;
            min-width: 7em;
        }
    }
    .sep {
        width: 100%;
        height: 1px;
        background-color: var(--theme-dictionary-divider, var(--theme-border, gray));
        margin: 0.5em 0;
    }
    .chinese-font {
        font-size: 1.1em;
    }
    .colored {
        color: var(--tone-color);
    }
    .simple-decomp {
        .simple-char {
            color: var(--tone-color);
        }
        .simple-pinyin {
            color: var(--tone-color);
        }
        .simple-sep {
            color: var(--theme-dictionary-separator-text, var(--theme-muted, gray));
        }
    }
    
    .simple-char-button {
        all: unset;
        cursor: pointer;
        &:hover {
            opacity: 0.5;
        }
    }
    .dict-back-button {
        all: unset;
        margin-bottom: 0.5em;
        background-color: var(--theme-dictionary-back-button-surface, var(--theme-surface-alt, #E0E0E0));
        border-radius: 0.5rem;
        cursor: pointer;
        padding: 0.2em 0.5em;
        &:hover {
            opacity: 0.5;
        }
    }
    
    .extern-a-button {
        all: unset;
        cursor: pointer;
        display: flex;
        align-items: center;
        gap: 0.2em;
        width: fit-content;
        color: var(--theme-dictionary-external-link-text, var(--theme-on-accent, white));
        text-decoration: none;
        padding: 0.4em 0.6em;
        border-radius: 0.5em;
        margin-bottom: 0.5em;
        span {
            font-size: 0.8em;
        }
        img {
            height: 1em;
        }
        &.pleco {
            background-color: #0078C3;
        }
        &.dong {
            background-color: #AC0045;
        }
    }
    
</style>

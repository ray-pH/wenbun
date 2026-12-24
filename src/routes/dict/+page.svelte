<script lang="ts">
    import ZhDict from "$lib/components/ZhDict.svelte";
    import { App } from "$lib/app";
    import { onMount } from "svelte";
    import { ChineseCharacterWordlist, toneFromPinyin } from "$lib/chinese";
    
    export let data: {char?: string, deckId?: string|null};
    
    const app = new App();
    const wordlist = new ChineseCharacterWordlist();
    let isReady = false;
    onMount(async () => {
        await app.init(data.deckId ?? null);
        await wordlist.init('zh', false);
        isReady = true;
    })
    
    function getDictCharData(char: string) {
        const charData = wordlist.getCharDecompData(char);
        return {
            characters: char,
            tones: [toneFromPinyin(charData?.pinyin?.[0] ?? "")],
            meaning: charData?.definition ?? "",
        }
    }

</script>

<div class="container">
    {#if isReady}
        <ZhDict
            charData={getDictCharData(data.char ?? "")} 
            wordlist={wordlist}
            toneColors={app.getChineseToneColorArray()}
            zhReading={app.getConfig(data.deckId ?? null).zh.mandarinReading}
        ></ZhDict>
    {/if}
</div>

<style>
    .container {
        width: 100%;
    }
</style>

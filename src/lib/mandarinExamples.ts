import { CHINESE_EXAMPLES_SRC } from "./constants";
import { pinyin } from "pinyin-pro";

type Sentence = [id: number, author: string, text: string, license: string];

export interface MandarinExamples {
    source: string;
    licenses: Record<string, string>;
    words: Record<string, number[]>;
    examples: Record<number, [mandarin: Sentence, english: Sentence]>;
}

export function annotateMandarinExample(text: string, simplified: string) {
    const characters = Array.from(text);
    // Use simplified input for phrase recognition while displaying Tatoeba's original text.
    const input = characters.length === Array.from(simplified).length ? simplified : text;
    const readings = pinyin(input, { type: "all" });
    const chunks = characters.map((character, index) => {
        const reading = readings[index];
        return {
            character,
            tone: reading?.isZh ? reading.num || 5 : undefined,
            pinyin: reading?.isZh ? reading.pinyin : character,
        };
    });
    const transcription = chunks.map(chunk => chunk.pinyin).join(" ")
        .replace(/ +([，。！？、；：”’）…])/gu, "$1")
        .replace(/([“‘（]) +/gu, "$1");
    return { chunks, transcription };
}

let pending: Promise<MandarinExamples> | undefined;

export function loadMandarinExamples(): Promise<MandarinExamples> {
    pending ??= fetch(CHINESE_EXAMPLES_SRC).then(async response => {
        if (!response.ok) throw new Error(`Failed to load Mandarin examples: ${response.status}`);
        return await response.json() as MandarinExamples;
    }).catch(error => {
        pending = undefined;
        throw error;
    });
    return pending;
}

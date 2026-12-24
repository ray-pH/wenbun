import { CHINESE_EXAMPLES_SRC } from "./constants";

type Sentence = [id: number, author: string, text: string, license: string];

export interface MandarinExamples {
    source: string;
    licenses: Record<string, string>;
    words: Record<string, number[]>;
    examples: Record<number, [mandarin: Sentence, english: Sentence]>;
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

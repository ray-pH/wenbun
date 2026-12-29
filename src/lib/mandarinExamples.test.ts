import { describe, expect, it } from 'vitest';
import { ChineseCharacterConverter } from './chinese';
import { annotateMandarinExample, exampleSentenceText } from './mandarinExamples';

describe('example sentence script', () => {
    const simplified = new ChineseCharacterConverter('tw', 'cn');
    const traditional = new ChineseCharacterConverter('cn', 'tw');
    const converters = {toSimplified: (text: string) => simplified.convert(text), toTraditional: (text: string) => traditional.convert(text)};
    const original = '因為是星期天，超市非常擁擠。';

    it('uses the requested script and preserves the source without a deck', () => {
        expect(exampleSentenceText(original, 'simplified', converters)).toBe('因为是星期天，超市非常拥挤。');
        expect(exampleSentenceText('我老婆在附近的超市买蔬菜。', 'traditional', converters)).toBe('我老婆在附近的超市買蔬菜。');
        expect(exampleSentenceText(original, undefined, converters)).toBe(original);
    });

    it('keeps displayed characters aligned with pinyin and tone annotations', () => {
        for (const script of ['simplified', 'traditional'] as const) {
            const sentence = exampleSentenceText(original, script, converters);
            const annotation = annotateMandarinExample(sentence, converters.toSimplified(sentence));
            expect(annotation.chunks.map(chunk => chunk.character).join('')).toBe(sentence);
            expect(annotation.chunks.filter(chunk => chunk.tone).length).toBeGreaterThan(0);
            expect(annotation.transcription).toContain('yīn wèi');
        }
    });
});

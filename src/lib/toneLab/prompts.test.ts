import { describe, expect, it } from 'vitest';
import { parsePrompt } from './prompts';

describe('custom speaking prompts', () => {
    it('accepts compact and separated tone patterns', () => {
        for (const value of ['43', '4 3', '4,3']) expect(parsePrompt(value)).toMatchObject({ tones: [4, 3], toneOnly: true });
        expect(parsePrompt('150').tones).toEqual([1, 0, 0]);
        expect(parsePrompt('33').tones).toEqual([2, 3]);
    });
    it('accepts marked and numbered pinyin, including compact phrases and ü', () => {
        for (const value of ['nǐ hǎo', 'nǐhǎo', 'ni3 hao3', 'ni3hao3']) expect(parsePrompt(value).tones).toEqual([2, 3]);
        expect(parsePrompt('lǚ xíng').tones).toEqual([3, 2]);
        expect(parsePrompt('lu:e4duo2').tones).toEqual([4, 2]);
        expect(parsePrompt('nǚ’ér').tones).toEqual([3, 2]);
        expect(parsePrompt('ma ma5 ma0').tones).toEqual([0, 0, 0]);
    });
    it('rejects empty, invalid, and oversized prompts rather than inventing a key', () => {
        for (const value of ['', '46', '你好', 'ni3 !!!', '1'.repeat(25)]) expect(() => parsePrompt(value)).toThrow();
    });
});

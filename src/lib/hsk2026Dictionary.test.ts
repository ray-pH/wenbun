import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChineseCharacterWordlist } from './chinese';
import { MainDeckInfo, SLUG_NO_DATA_IN_DICT } from './constants';

describe('HSK 2026 core dictionary coverage', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('resolves every built-in word in both scripts without the optional dictionary', async () => {
        const root = resolve('static/wenbun-assets');
        const dictionary = JSON.parse(readFileSync(resolve(root, 'zh/zh_dict.json'), 'utf8'));
        const fetchMock = vi.fn(async () => ({ ok: true, json: async () => dictionary }));
        vi.stubGlobal('fetch', fetchMock);
        const wordlist = new ChineseCharacterWordlist();
        await wordlist.initDictionary(false);
        expect(fetchMock).toHaveBeenCalledTimes(1);

        const decks = MainDeckInfo.filter(deck => deck.edition === 2026);
        expect(decks).toHaveLength(7);
        const missing: string[] = [];
        for (const deck of decks) {
            const words = readFileSync(resolve(root, 'decks', deck.src), 'utf8').split(/\r?\n/).filter(Boolean);
            expect(words.length).toBeGreaterThan(0);
            for (const word of words) {
                for (const spelling of [word, wordlist.toTraditional(word)]) {
                    const entry = wordlist.getWordData(spelling);
                    if (!entry || !entry.meaning?.trim() || !entry.pinyin?.trim() || !entry.pinyin_num?.trim() || !entry.jyutping?.trim()) {
                        missing.push(`${deck.id}: ${spelling}`);
                    }
                }
            }
        }
        expect(missing).toEqual([]);
        expect(wordlist.getCharacterWriterData('没事')?.meanings).not.toContain(SLUG_NO_DATA_IN_DICT);
        expect(wordlist.getCharacterWriterData('没事')?.reading).toBe('méi shì');
    });
});

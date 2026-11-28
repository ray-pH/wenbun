import { splitPinyinSyllables, toneFromPinyin } from '../chinese';
import { spokenTones } from './pitch';

export function parsePrompt(input: string) {
    const text = input.trim().normalize('NFC');
    if (!text) throw new Error('Enter pinyin or a tone sequence, such as nǐ hǎo, ni3hao3, 4 3, or 43.');
    const toneOnly = /^[0-5\s,]+$/.test(text);
    let syllables: string[], tones: number[];
    if (toneOnly) {
        tones = [...text.replace(/[\s,]/g, '')].map(Number).map(n => n === 5 ? 0 : n);
        syllables = tones.map(String);
    } else {
        if (!/^[a-züv:\u00c0-\u024f\u0300-\u036f0-5\s'’]+$/i.test(text)) throw new Error('Use pinyin or tones 0–5. Separate syllables with spaces if needed.');
        syllables = splitPinyinSyllables(text.replace(/’/g, "'")).split(/\s+/).filter(Boolean);
        const compact = (value: string) => value.replace(/[\s'’]/g, '').toLowerCase();
        if (!syllables.length || compact(syllables.join('')) !== compact(text) || syllables.some(s => !/^[a-z]+[0-5]?$/i.test(s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/u:|v/gi, 'u')))) {
            throw new Error('Could not split that pinyin. Try syllables separated by spaces, such as nǐ hǎo or ni3 hao3.');
        }
        tones = syllables.map(s => /0$/.test(s) ? 0 : toneFromPinyin(s)).map(n => n === 5 ? 0 : n);
    }
    if (!tones.length || tones.length > 24) throw new Error('Use between 1 and 24 syllables.');
    return { syllables, tones: spokenTones(tones), toneOnly };
}

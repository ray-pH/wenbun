import type { Card } from 'ts-fsrs';
import type { DeckData } from './app';
import { DECK_TAGS } from './constants';
import _ from 'lodash';

export interface WordCopy {
    deckId: string;
    cardId: number;
    data: DeckData;
}

export function wordKey(data: DeckData, id: number) {
    return JSON.stringify([
        data.tags.includes(DECK_TAGS.ZH_YUE),
        data.tags.includes(DECK_TAGS.ZH_TRAD),
        data.deck[id].trim(),
    ]);
}

// The index lives only in memory. Ignored copies remain legitimate sources and targets.
export function indexWords(decks: Record<string, DeckData>) {
    const index = new Map<string, WordCopy[]>();
    for (const [deckId, data] of Object.entries(decks)) {
        if (!data.wordSync || data.isMetaDeck) continue;
        data.deck.forEach((word, cardId) => {
            if (!word.trim() || data.independentWords?.includes(cardId)) return;
            const key = wordKey(data, cardId);
            const copy = {deckId, cardId, data};
            const copies = index.get(key);
            if (copies) copies.push(copy);
            else index.set(key, [copy]);
        });
    }
    return index;
}

export function hasDifferentSenses(copies: WordCopy[]) {
    const senses = copies.map(({data, cardId}) => {
        const custom = data.customEntry?.[cardId];
        return JSON.stringify([custom?.r?.trim() || '', custom?.m?.trim() || '']);
    });
    return new Set(senses).size > 1;
}

export function assignSchedule(copy: WordCopy, card: Card) {
    copy.data.schedule[copy.cardId] = _.cloneDeep(card);
    if (copy.data.warmUpIds) delete copy.data.warmUpIds[copy.cardId];
    copy.data.previouslyStudied = copy.data.previouslyStudied.filter(id => id !== copy.cardId);
}

export function scheduleChoices(copies: WordCopy[]) {
    return copies.filter(({data, cardId}) => !!data.schedule[cardId]);
}

export function needsChoice(copies: WordCopy[]) {
    const studied = scheduleChoices(copies);
    return hasDifferentSenses(copies) || studied.some(copy =>
        !_.isEqual(copy.data.schedule[copy.cardId], studied[0].data.schedule[studied[0].cardId]));
}

export function reconcileWord(copies: WordCopy[], chosen?: WordCopy | 'independent') {
    if (!chosen && needsChoice(copies)) throw new Error('Choose progress for this word first.');
    if (chosen === 'independent') {
        for (const {data, cardId} of copies) {
            data.independentWords ??= [];
            if (!data.independentWords.includes(cardId)) data.independentWords.push(cardId);
        }
        return;
    }
    const source = chosen ?? scheduleChoices(copies)[0];
    if (!source) return;
    const card = source.data.schedule[source.cardId];
    if (card) for (const copy of copies) assignSchedule(copy, card);
}

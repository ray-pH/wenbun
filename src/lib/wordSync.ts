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

function sense(copy: WordCopy) {
    const custom = copy.data.customEntry?.[copy.cardId];
    return JSON.stringify([custom?.r?.trim() ?? '',custom?.m?.trim() ?? '',copy.data.syllabusSenses?.[copy.cardId]?.entry ?? null]);
}

export function compatibleCopies(source: WordCopy, copies: WordCopy[]) {
    const sourceSense = sense(source);
    const approved = source.data.linkedWordSenses?.[source.cardId] === sourceSense;
    return copies.filter(copy => sense(copy) === sourceSense ||
        (approved && copy.data.linkedWordSenses?.[copy.cardId] === sense(copy)));
}

export function hasDifferentSenses(copies: WordCopy[]) {
    return compatibleCopies(copies[0],copies).length !== copies.length;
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
    if (hasDifferentSenses(copies)) return true;
    if (studied.length < 2) return false;
    const first = JSON.parse(JSON.stringify(studied[0].data.schedule[studied[0].cardId]));
    return studied.slice(1).some(copy =>
        !_.isEqual(JSON.parse(JSON.stringify(copy.data.schedule[copy.cardId])), first));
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
    if (chosen && hasDifferentSenses(copies)) {
        for (const copy of copies) (copy.data.linkedWordSenses ??= {})[copy.cardId] = sense(copy);
    }
    const source = chosen ?? scheduleChoices(copies)[0];
    if (!source) return;
    const card = source.data.schedule[source.cardId];
    if (card) for (const copy of copies) assignSchedule(copy, card);
}

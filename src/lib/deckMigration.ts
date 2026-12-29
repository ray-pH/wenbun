import _ from 'lodash';
import type { DeckData } from './app';

export interface MigrationConflict {
    oldId: number;
    targetId: number;
    word: string;
}

export function mapOldCards(old: DeckData, target: DeckData) {
    const available = new Map<string, number[]>();
    target.deck.forEach((word, id) => {
        const list = available.get(word.trim());
        if (list) list.push(id);
        else available.set(word.trim(), [id]);
    });
    const mapping = old.deck.map(word => available.get(word.trim())?.shift());
    const conflicts: MigrationConflict[] = [];
    mapping.forEach((id, oldId) => {
        if (id === undefined) return;
        const a = old.schedule[oldId], b = target.schedule[id];
        if ((target.syllabusSenses?.[id] && (a || old.customEntry?.[oldId]) &&
                old.syllabusSenses?.[oldId]?.entry !== target.syllabusSenses[id].entry) ||
            (a && b && !_.isEqual(a,b)) ||
            (target.customEntry?.[id] && old.customEntry?.[oldId] &&
                !_.isEqual(target.customEntry[id], old.customEntry[oldId]))) {
            conflicts.push({oldId,targetId:id,word:old.deck[oldId]});
        }
    });
    return {mapping, conflicts};
}

export type MergeChoice = 'previous' | 'current' | 'both';

export function mergeEdition(old: DeckData, destination: DeckData, oldWords: Set<string>, newWords: Set<string>,
    installed: boolean, choices: Record<number, MergeChoice>) {
    const target = _.cloneDeep(destination);
    const {mapping, conflicts} = mapOldCards(old, target);
    if (conflicts.some(c => !choices[c.oldId])) throw new Error('Resolve the migration conflicts first.');
    const ids: number[] = [];
    const removedIds = new Set<number>();
    const ignored = new Set(target.ignoredIds);
    const independent = new Set(target.independentWords);
    const studied = new Set(target.previouslyStudied);
    const warmUps = {...target.warmUpIds};
    old.deck.forEach((word, oldId) => {
        const matched = mapping[oldId];
        const split = choices[oldId] === 'both';
        const id = matched === undefined || split ? target.deck.push(word) - 1 : matched;
        ids.push(id);
        if (split && matched !== undefined) { independent.add(id); independent.add(matched); }
        if (old.independentWords?.includes(oldId)) independent.add(id);
        if (old.linkedWordSenses?.[oldId]) (target.linkedWordSenses ??= {})[id] = old.linkedWordSenses[oldId];
        if ((split || matched === undefined) && old.syllabusSenses?.[oldId]) (target.syllabusSenses ??= {})[id] = old.syllabusSenses[oldId];
        if (oldWords.has(word) && !newWords.has(word)) removedIds.add(id);
        if (old.ignoredIds?.includes(oldId) || removedIds.has(id)) ignored.add(id);
        if (choices[oldId] !== 'current') {
            if (old.schedule[oldId]) target.schedule[id] = _.cloneDeep(old.schedule[oldId]);
            if (old.customEntry?.[oldId]) (target.customEntry ??= {})[id] = {...old.customEntry[oldId]};
            if (!target.schedule[id]) {
                if (old.previouslyStudied.includes(oldId)) studied.add(id);
                if (old.warmUpIds?.[oldId] !== undefined) warmUps[id] = old.warmUpIds[oldId];
            }
        }
        if (target.schedule[id]) {studied.delete(id); delete warmUps[id];}
    });
    target.ignoredIds = [...ignored]; target.independentWords = [...independent];
    for (const id of ignored) { studied.delete(id); delete warmUps[id]; }
    target.previouslyStudied = [...studied]; target.warmUpIds = warmUps;
    if (!installed) {
        target.wordSync = old.wordSync ?? true;
        target.deckConfig = _.cloneDeep(old.deckConfig);
        target.lastScheduleCheckDate = old.lastScheduleCheckDate;
        target.doneTodayNewCardCount = old.doneTodayNewCardCount;
        target.doneTodayPreviouslyStudiedCardCount = old.doneTodayPreviouslyStudiedCardCount;
        target.doneTodayReviewCount = old.doneTodayReviewCount;
        target.groups = [];
    }
    // A removed card belongs to one dedicated group, even if it appeared in
    // several custom groups or in a previously installed successor.
    for (const group of target.groups) {
        group.cardIds = group.cardIds.filter(id => !removedIds.has(id));
    }
    target.groups = target.groups.filter(group => group.cardIds.length > 0);
    for (const group of old.groups) {
        const cardIds = group.cardIds.flatMap(id => ids[id] === undefined || removedIds.has(ids[id]) ? [] : [ids[id]]);
        if (!cardIds.length) continue;
        let label = group.label;
        if (target.groups.some(g => g.label === label && _.isEqual(g.cardIds, cardIds))) continue;
        if (target.groups.some(g => g.label === label)) {
            label += ' (2021 standard)';
            let n = 2;
            while (target.groups.some(g => g.label === label)) label = group.label + ' (2021 standard ' + n++ + ')';
        }
        target.groups.push({label,cardIds});
    }
    const grouped = new Set(target.groups.flatMap(g => g.cardIds));
    const remaining = target.deck.map((_,i) => i).filter(i => !grouped.has(i) && !removedIds.has(i));
    if (remaining.length) target.groups.push({label:'2026 syllabus', cardIds:remaining});
    if (removedIds.size) {
        let label = 'Ignored cards from previous version';
        let suffix = 2;
        while (target.groups.some(group => group.label === label)) {
            label = `Ignored cards from previous version (${suffix++})`;
        }
        target.groups.push({label, cardIds: [...removedIds]});
    }
    return {target, ids};
}

import _ from 'lodash';
import type {ProfileData, ReviewLog} from './app';
import {indexWords, assignSchedule, compatibleCopies} from './wordSync';

export function combineReviewEvents(...histories: ReviewLog[][]) {
    const events = new Map<string,ReviewLog>();
    for (const history of histories) for (const entry of history) {
        const key = entry.eventId ?? JSON.stringify([entry.deckId,entry.cardId,entry.log.review,entry.log.rating]);
        const previous = events.get(key);
        const revision = entry.undoRevision ?? 0;
        const previousRevision = previous?.undoRevision ?? 0;
        if (!previous || revision > previousRevision ||
            (revision === previousRevision && !previous.undone)) events.set(key,entry);
    }
    return [...events.values()].sort((a,b) => +new Date(a.log.review) - +new Date(b.log.review));
}

// Profile-level settings and content follow the selected device. Schedules of shared
// words are reconciled separately; callers must explicitly resolve divergent histories.
export function deviceWordDifferences(local: ProfileData, remote: ProfileData) {
    const remoteIndex = indexWords(remote.deckData);
    return [...indexWords(local.deckData)].flatMap(([key,copies]) => {
        const others = remoteIndex.get(key);
        if (!others) return [];
        const remaining = new Set(copies);
        const differences = [];
        for (const source of copies) {
            if (!remaining.has(source)) continue;
            const family = compatibleCopies(source,copies);
            family.forEach(c => remaining.delete(c));
            const remoteFamily = compatibleCopies(source,others);
            if (!remoteFamily.length) continue;
            const a = family.find(c => c.data.schedule[c.cardId]);
            const b = remoteFamily.find(c => c.data.schedule[c.cardId]);
            const left = a?.data.schedule[a.cardId], right = b?.data.schedule[b.cardId];
            if (_.isEqual(JSON.parse(JSON.stringify(left ?? null)),JSON.parse(JSON.stringify(right ?? null)))) continue;
            differences.push({key:JSON.stringify([key,source.deckId,source.cardId]),word:source.data.deck[source.cardId],
                family,remoteFamily,left,right});
        }
        return differences;
    });
}

export function mergeDeviceProgress(local: ProfileData, remote: ProfileData, base: 'local'|'remote', choices: Record<string,'local'|'remote'>) {
    const merged = _.cloneDeep(base === 'local' ? local : remote);
    for (const {key,left,right,family,remoteFamily} of deviceWordDifferences(local,remote)) {
        if (left && right && !choices[key]) throw new Error('Choose a schedule for every conflict.');
        const card = left && right ? (choices[key] === 'remote' ? right : left) : left ?? right;
        if (card) for (const copy of base === 'local' ? family : remoteFamily) {
            assignSchedule({...copy,data:merged.deckData[copy.deckId]},card);
        }
    }
    merged.reviewLogs = combineReviewEvents(local.reviewLogs,remote.reviewLogs ?? []);
    return merged;
}

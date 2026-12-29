import {describe, expect, it, vi} from 'vitest';
import {createEmptyCard, Rating} from 'ts-fsrs';
import {App} from './app';
import {DeckInfo, DECK_TAGS} from './constants';
import {indexWords, needsChoice, reconcileWord, wordKey} from './wordSync';
import {mapOldCards,mergeEdition} from './deckMigration';

describe('HSK migration and shared progress', () => {
    it('shows edition years across levels and variants only when both editions are installed', () => {
        const app = new App();
        app.decks = ['hsk2-v3.0', 'hsk4-v3.0-trad', 'hsk3-v2.0'];
        expect(app.getDeckInfo('hsk2-v3.0').subtitle).toBe('(v3.0) - Simplified');

        app.decks.push('hsk3-v3.0_2026');
        expect(app.getDeckInfo('hsk2-v3.0').subtitle).toBe('(v3.0 · 2021) - Simplified');
        expect(app.getDeckInfo('hsk3-v3.0_2026').subtitle).toBe('(v3.0 · 2026) - Simplified');
        expect(app.getDeckInfo('hsk4-v3.0-trad').subtitle).toBe('(v3.0 · 2021) - Traditional');
        expect(app.getDeckInfo('hsk3-v2.0').subtitle).toBe('(v2.0) - Simplified');

        app.decks = ['hsk3-v3.0_2026'];
        expect(app.getDeckInfo('hsk3-v3.0_2026').subtitle).toBe('(v3.0) - Simplified');
    });

    it('resolves each of the 21 old level/variant combinations to its matching 2026 deck', () => {
        const older = DeckInfo.filter(d => d.new_version);
        expect(older).toHaveLength(21);
        for (const d of older) {
            const next = DeckInfo.find(n => n.id === d.new_version)!;
            expect([next.title,next.tags,next.src,next.new_version]).toEqual([d.title,d.tags,d.src!.replace('.txt','_2026.txt'),undefined]);
        }
    });
    it.each([Rating.Again, Rating.Hard, Rating.Good, Rating.Easy] as const)('keeps ignored card progress across migrations and grades %s', grade => {
        const app = new App(), old = app.getInitDeckData(['外卖','留','个人'],[]);
        old.wordSync = true;
        old.schedule[0] = createEmptyCard(new Date('2026-04-01'));
        old.customEntry = {2:{m:'personal gloss'}};
        const {target,ids} = mergeEdition(old,app.getInitDeckData(['留','新'],[]),new Set(['留','外卖']),new Set(['留','新']),false,{});
        expect(target.ignoredIds).toEqual([ids[0]]);
        expect(target.ignoredIds).not.toContain(ids[2]);
        expect(target.customEntry?.[ids[2]]?.m).toBe('personal gloss');
        app.deckData.two = structuredClone(target);
        const three = app.getInitDeckData(['外卖'],[]);
        app.deckData.three = three; three.wordSync = true;
        const copies = indexWords(app.deckData).get(wordKey(three,0))!;
        reconcileWord(copies);
        expect(three.schedule[0]).toEqual(old.schedule[0]);
        vi.spyOn(app.profile,'uploadReviewLog').mockResolvedValue(true);
        app.rateCard('three',0,grade,new Date('2026-05-01'));
        expect(app.deckData.two.schedule[ids[0]]).toEqual(three.schedule[0]);
        expect(app.deckData.two.ignoredIds).toContain(ids[0]);
        expect(app.reviewLogs.map(l => l.deckId)).toEqual(['three']);
        expect(app.deckData.two.doneTodayNewCardCount).toBe(0);
    });
    it('honors variant boundaries, opt-out, independent senses and global pause', () => {
        const app = new App();
        for (const [id,tags] of Object.entries({a:[],b:[DECK_TAGS.ZH_EXTRA_DICT],c:[DECK_TAGS.ZH_TRAD],d:[]})) {
            const data = app.getInitDeckData(['还'],tags); app.deckData[id] = data;
            data.wordSync = id !== 'd';
        }
        const copies = indexWords(app.deckData).get(wordKey(app.deckData.a,0))!;
        expect(copies.map(c => c.deckId)).toEqual(['a','b']);
        app.deckData.b.customEntry = {0:{r:'huán'}};
        expect(needsChoice(copies)).toBe(true);
        expect(() => reconcileWord(copies)).toThrow();
        reconcileWord(copies,'independent');
        expect(indexWords(app.deckData).has(wordKey(app.deckData.a,0))).toBe(false);
        app.deckData.a.independentWords = []; app.deckData.b.independentWords = [];
        app.meta.wordSyncPaused = true;
        vi.spyOn(app.profile,'uploadReviewLog').mockResolvedValue(true);
        app.rateCard('a',0,Rating.Good);
        expect(app.deckData.b.schedule[0]).toBeUndefined();
    });
    it('preserves different installed schedules and glosses as independent copies when requested', () => {
        const app = new App(), old = app.getInitDeckData(['还'],[]), dest = app.getInitDeckData(['还'],[]);
        old.customEntry = {0:{r:'hái'}}; dest.customEntry = {0:{r:'huán'}};
        expect(mapOldCards(old,dest).conflicts).toHaveLength(1);
        const result = mergeEdition(old,dest,new Set(['还']),new Set(['还']),true,{0:'both'});
        expect(new Set(result.target.independentWords)).toEqual(new Set([0,1]));
        expect(result.target.customEntry).toEqual({0:{r:'huán'},1:{r:'hái'}});
        expect(dest.deck).toEqual(['还']);
    });
});

describe('shared review lifecycle', () => {
    function fixture() {
        const app = new App();
        for (const id of ['first','second','custom']) {
            const d = app.getInitDeckData(['外卖','测试'],[]);
            d.wordSync = true; app.deckData[id] = d;
        }
        app.deckData.first.ignoredIds = [0];
        vi.spyOn(app.profile,'uploadReviewLog').mockResolvedValue(true);
        return app;
    }

    it('undo restores an ignored donor and local counters, and refuses a stale undo', () => {
        const a = fixture();
        a.rateCard('second',0,Rating.Good);
        expect(a.undoLastReview()).toBe(true);
        expect(a.deckData.first.ignoredIds).toEqual([0]);
        expect(a.deckData.first.schedule[0]).toBeUndefined();
        expect(a.deckData.second.doneTodayNewCardCount).toBe(0);
        expect(a.reviewLogs[0].undone).toBe(true);
        a.rateCard('second',0,Rating.Hard);
        a.deckData.custom.schedule[0].reps++;
        expect(a.undoLastReview()).toBe(false);
    });

    it('redo restores the exact shared schedules, counters and one review event across repeated cycles', () => {
        const a = fixture();
        a.deckData.second.previouslyStudied = [1,0];
        a.deckData.first.warmUpIds = {0:2};
        const before = structuredClone(a.deckData);
        a.rateCard('second',0,Rating.Good,new Date('2026-12-01T12:00:00Z'));
        const after = structuredClone(a.deckData), eventId = a.reviewLogs[0].eventId;
        for (let n = 1; n <= 2; n++) {
            expect(a.undoLastReview()).toBe(true);
            expect(a.deckData).toEqual(before);
            expect(a.reviewLogs[0]).toMatchObject({eventId,undone:true,undoRevision:n*2-1});
            expect(a.redoLastReview()).toBe(true);
            expect(a.deckData).toEqual(after);
            expect(a.reviewLogs).toHaveLength(1);
            expect(a.reviewLogs[0]).toMatchObject({eventId,undone:false,undoRevision:n*2});
        }
    });

    it('refuses stale redo without overwriting newer progress, and clears redo after a new rating', () => {
        const a = fixture();
        a.rateCard('second',0,Rating.Good);
        expect(a.undoLastReview()).toBe(true);
        a.deckData.first.warmUpIds = {0:3};
        const changed = structuredClone(a.deckData);
        expect(a.redoLastReview()).toBe(false);
        expect(a.deckData).toEqual(changed);
        expect(a.reviewLogs[0].undone).toBe(true);
        a.rateCard('second',0,Rating.Hard);
        expect(a.undoLastReview()).toBe(true);
        a.rateCard('second',1,Rating.Easy);
        expect(a.redoLastReview()).toBe(false);
    });

    it('merges the latest undo or redo state regardless of device order', async () => {
        const {combineReviewEvents} = await import('./deviceProgress');
        const a = fixture();
        a.rateCard('second',0,Rating.Good);
        const initial = structuredClone(a.reviewLogs[0]);
        expect(a.undoLastReview()).toBe(true);
        const undone = structuredClone(a.reviewLogs[0]);
        expect(a.redoLastReview()).toBe(true);
        const redone = structuredClone(a.reviewLogs[0]);
        for (const entries of [[initial,undone,redone],[redone,initial,undone]]) {
            expect(combineReviewEvents(...entries.map(entry => [entry]))).toEqual([redone]);
        }
        expect(combineReviewEvents([initial],[{...initial,undone:true}])[0].undone).toBe(true);
        expect(combineReviewEvents([{...initial,undone:true}],[initial])[0].undone).toBe(true);
    });

    it('resets schedules in participating decks while retaining log entries, ignored flags and excluded decks', () => {
        const a = fixture();
        a.rateCard('second',0,Rating.Easy);
        a.deckData.custom.wordSync = false; a.invalidateWordIndex();
        a.clearCardSchedules(a.matchingCopies('second',0));
        expect(a.reviewLogs).toHaveLength(1);
        expect(a.deckData.first.ignoredIds).toEqual([0]);
        expect(a.deckData.first.schedule[0]).toBeUndefined();
        expect(a.deckData.custom.schedule[0]).toBeDefined();
    });

    it('preserves both simultaneous offline reviews and the selected schedule after JSON round trips', async () => {
        const {mergeDeviceProgress,deviceWordDifferences} = await import('./deviceProgress');
        const a = fixture(), b = fixture(), at = new Date('2026-12-01T00:00:00Z');
        a.decks = b.decks = ['first','second','custom'];
        a.rateCard('second',0,Rating.Hard,at);
        b.rateCard('custom',0,Rating.Easy,at);
        const local = a.exportProfile(), remote = JSON.parse(JSON.stringify(b.exportProfile()));
        const [diff] = deviceWordDifferences(local,remote);
        expect(diff.word).toBe('外卖');
        expect(() => mergeDeviceProgress(local,remote,'local',{})).toThrow();
        const merged = mergeDeviceProgress(local,remote,'local',{[diff.key]:'remote'});
        expect(merged.reviewLogs).toHaveLength(2);
        expect(merged.deckData.first.schedule[0]).toEqual(remote.deckData.custom.schedule[0]);
        expect(merged.deckData.first.ignoredIds).toEqual([0]);
    });

    it('keeps new homographs independent until the learner explicitly links them', () => {
        const a = fixture(), left = a.deckData.first, right = a.deckData.second;
        left.syllabusSenses = {0:{entry:67,reading:'hái',usage:'副'}};
        right.syllabusSenses = {0:{entry:678,reading:'huán',usage:'动'}};
        a.rateCard('second',0,Rating.Easy);
        expect(left.schedule[0]).toBeUndefined();
        const copies = a.matchingCopies('second',0);
        expect(copies.map(c => c.deckId)).toEqual(['second']);
    });
});

describe('migration ordering and repeatability', () => {
    it('moves removed syllabus cards into one final ignored group and keeps their progress', () => {
        const app = new App();
        const old = app.getInitDeckData(['旧','留','个人'], []);
        old.groups = [{label:'First',cardIds:[0,1,2]},{label:'Second',cardIds:[0]}];
        old.schedule[0] = createEmptyCard(new Date('2026-12-01'));
        const destination = app.getInitDeckData(['留','旧'], []);
        destination.groups = [{label:'Existing',cardIds:[0,1]}];
        const {target, ids} = mergeEdition(old, destination, new Set(['旧','留']), new Set(['留']), true, {});
        const removed = target.groups.at(-1)!;
        expect(removed).toEqual({label:'Ignored cards from previous version',cardIds:[ids[0]]});
        expect(target.groups.slice(0,-1).every(group => !group.cardIds.includes(ids[0]))).toBe(true);
        expect(target.ignoredIds).toContain(ids[0]);
        expect(target.schedule[ids[0]]).toEqual(old.schedule[0]);
        expect(target.ignoredIds).not.toContain(ids[2]);
    });

    it.each([false,true])('carries progress when the destination level is installed first: %s', earlierDestination => {
        const app = new App();
        const old = app.getInitDeckData(['外卖','保留','废','个人'],[]);
        old.wordSync = true; old.schedule[0] = createEmptyCard(new Date('2026-08-10'));
        old.schedule[1] = createEmptyCard(new Date('2026-12-01')); old.ignoredIds = [1];
        old.customEntry = {3:{m:'personal'}};
        const upper = app.getInitDeckData(['新','外卖'],[]); upper.wordSync = true;
        app.deckData.old = old;
        if (earlierDestination) {
            app.deckData.upper = upper;
            reconcileWord(indexWords(app.deckData).get(wordKey(upper,1))!);
        }
        const {target,ids} = mergeEdition(old,app.getInitDeckData(['保留','新'],[]),new Set(old.deck.slice(0,3)),new Set(['保留','新']),false,{});
        delete app.deckData.old; app.deckData.lower = structuredClone(target); app.deckData.upper = upper;
        reconcileWord(indexWords(app.deckData).get(wordKey(upper,1))!);
        expect(upper.schedule[1]).toEqual(old.schedule[0]);
        expect(new Set(target.ignoredIds)).toEqual(new Set([ids[0],ids[1],ids[2]]));
        expect(target.customEntry?.[ids[3]]?.m).toBe('personal');
        expect(app.reviewLogs).toHaveLength(0);
    });

    it('keeps diverged group memberships while counting each new card once', () => {
        const app = new App(), old = app.getInitDeckData(['旧','新'],[]), dest = app.getInitDeckData(['新','书'],[]);
        old.groups=[{label:'Friday',cardIds:[0,1]}]; dest.groups=[{label:'Friday',cardIds:[0]}];
        const {target} = mergeEdition(old,dest,new Set(old.deck),new Set(dest.deck),true,{});
        app.deckData.merged=target;
        expect(target.groups.at(-1)?.label).toBe('Ignored cards from previous version');
        expect(app.getNewCards('merged')).toEqual([0,1]);
    });

    it('rejects broken chains and cycles, and returns the immediate valid successor', async () => {
        const {getDeckSuccessor} = await import('./constants');
        const create = (id:string,new_version?:string) => ({id,title:id,subtitle:'',new_version});
        expect(getDeckSuccessor('a',[create('a','b')])).toBeUndefined();
        expect(getDeckSuccessor('a',[create('a','a')])).toBeUndefined();
        expect(getDeckSuccessor('a',[create('a','b'),create('b','a')])).toBeUndefined();
        expect(getDeckSuccessor('a',[create('a','b'),create('b','c'),create('c')])?.id).toBe('b');
    });
});

import {describe, expect, it, vi} from 'vitest';
import {createEmptyCard, Rating} from 'ts-fsrs';
import {App} from './app';
import {DeckInfo, DECK_TAGS} from './constants';
import {indexWords, needsChoice, reconcileWord, wordKey} from './wordSync';
import {mapOldCards,mergeEdition} from './deckMigration';

describe('HSK migration and shared progress', () => {
    it('resolves each of the 21 old level/variant combinations to its matching 2026 deck', () => {
        const older = DeckInfo.filter(d => d.new_version);
        expect(older).toHaveLength(21);
        for (const d of older) {
            const next = DeckInfo.find(n => n.id === d.new_version)!;
            expect([next.title,next.tags,next.src,next.new_version]).toEqual([d.title,d.tags,d.src!.replace('.txt','_2026.txt'),undefined]);
        }
    });
    it.each([Rating.Again, Rating.Hard, Rating.Good, Rating.Easy])('keeps ignored card progress across migrations and grades %s', grade => {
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

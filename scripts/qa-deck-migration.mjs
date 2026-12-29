import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
// Run against a local Vite development server with the vocabulary submodule checked out.
const origin = new URL(process.env.WENBUN_QA_URL ?? 'http://127.0.0.1:5173');
assert(['127.0.0.1', 'localhost'].includes(origin.hostname), 'Use a local development server.');
const appUrl = path => new URL(path, origin).href;
const profile = mkdtempSync('/tmp/wenbun-chromium-');
const chrome = spawn(process.env.WENBUN_QA_CHROMIUM ?? 'chromium',['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'], {stdio:'ignore'});
let socket;
try {
    for(let i=0;i<100&&!existsSync(join(profile,'DevToolsActivePort'));i++) await delay(100);
    const port = readFileSync(join(profile,'DevToolsActivePort'),'utf8').split('\n')[0];
    const tabs = await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
    socket = new WebSocket(tabs.find(tab=>tab.type==='page').webSocketDebuggerUrl);
    await once(socket,'open');
    let sequence=0;
    const pending = new Map();
    socket.addEventListener('message',event=>{
        const message=JSON.parse(event.data);
        if (message.method === 'Runtime.exceptionThrown') {
            console.error('Browser exception:',message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
        }
        if (pending.has(message.id)) {
            pending.get(message.id)(message);
            pending.delete(message.id);
        }
    });
    function cdp(method,params={}) {
        return new Promise((resolve,reject)=>{
            const id=++sequence;
            const timer=setTimeout(()=>{ pending.delete(id); reject(new Error(method+' timed out')); },25000);
            pending.set(id,message=>{
                clearTimeout(timer);
                if (message.error) reject(new Error(JSON.stringify(message.error)));
                else resolve(message.result);
            });
            socket.send(JSON.stringify({id,method,params}));
        });
    }
    async function evaluate(expression) {
        const result=await cdp('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
        if(result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description??JSON.stringify(result.exceptionDetails));
        return result.result.value;
    }
    async function navigate(url) {
        await cdp('Page.navigate',{url});
        for (let i=0;i<120;i++) {
            try { if (await evaluate('location.href === '+JSON.stringify(url)+' && document.readyState === "complete"')) return; } catch {}
            await delay(100);
        }
        throw new Error('Navigation timed out: '+url);
    }
    await cdp('Runtime.enable');
    await cdp('Log.enable');
    await cdp('Network.enable');
    await cdp('Network.setBlockedURLs',{urls:['https://fonts.googleapis.com/*','https://fonts.gstatic.com/*']});

    async function until(expression) {
        for (let attempt = 0; attempt < 120; attempt++) {
            try { if (await evaluate(expression)) return; } catch {}
            await delay(100);
        }
        throw new Error('Expected UI did not appear: ' + expression);
    }

    async function click(label) {
        const button = `[...document.querySelectorAll('button')].find(
            button => button.textContent.trim() === ${JSON.stringify(label)} && !button.disabled)`;
        await until(button + ' !== undefined');
        await evaluate(button + '.click()');
    }

    async function withProfile(body) {
        await until("document.readyState === 'complete' && Boolean(globalThis.__sveltekit_dev)");
        return evaluate(`(async () => {
            const {App} = await import('/src/lib/app.ts');
            const app = new App();
            await app.load();
            ${body}
        })()`);
    }

    await navigate(appUrl('/faq'));
    await until("Boolean(globalThis.__sveltekit_dev && document.querySelector('#faq-search'))");
    const pairs = await evaluate(`import('/src/lib/constants.ts').then(({DeckInfo}) =>
        DeckInfo.filter(deck => deck.new_version).map(deck => [deck.id, deck.new_version]))`);
    assert.equal(pairs.length, 21);

    for (const [previous, successor] of pairs) {
        const source = await withProfile(`
            const previous = ${JSON.stringify(previous)}, successor = ${JSON.stringify(successor)};
            const old = await app.getInitDeckDataById(previous), next = await app.getInitDeckDataById(successor);
            const retained = old.deck.findIndex(word => next.deck.includes(word) && !next.syllabusSenses?.[next.deck.indexOf(word)]);
            const outgoing = old.deck.findIndex(word => !next.deck.includes(word));
            if (retained < 0 || outgoing < 0) throw new Error('Fixture requires a retained card and a card leaving the level.');
            const personal = old.deck.push('我的测试词') - 1;
            old.customEntry = {[personal]:{m:'Personal gloss'}};
            old.groups = [{label:'Personal group',cardIds:[retained,outgoing,personal]}];
            old.deckConfig = {newCardPerDay:4};
            old.wordSync = true;
            app.decks = [previous, 'qa-meta'];
            app.deckData = {[previous]:old, 'qa-meta':{...app.getInitDeckData([],[]), isMetaDeck:true, subDeckIds:[previous]}};
            app.meta.wordSyncIntroduced = true;
            app.meta.wordSyncPaused = false;
            app.reviewLogs = [];
            app.rateCard(previous,retained,3,new Date('2026-12-01T12:00:00Z'));
            app.rateCard(previous,outgoing,4,new Date('2026-12-02T12:00:00Z'));
            await app.save(true);
            return {
                retained:old.deck[retained], outgoing:old.deck[outgoing],
                retainedSchedule:old.schedule[retained], outgoingSchedule:old.schedule[outgoing],
                logIds:app.reviewLogs.map(log=>log.eventId),
            };
        `);

        await navigate(appUrl('/overview?id=' + previous));
        await click('Preview update');
        await click('Continue');
        await click('Confirm');
        await until('location.search === ' + JSON.stringify('?id=' + successor));

        // A fresh App reads the committed data back from real browser storage.
        const result = await withProfile(`
            const deck = app.deckData[${JSON.stringify(successor)}];
            if (!deck) throw new Error('The updated deck was not saved.');
            const retained = deck.deck.indexOf(${JSON.stringify(source.retained)});
            const outgoing = deck.deck.indexOf(${JSON.stringify(source.outgoing)});
            return {
                decks:app.decks, metaChildren:app.deckData['qa-meta'].subDeckIds,
                oldRemoved:!app.deckData[${JSON.stringify(previous)}],
                retainedSchedule:deck.schedule[retained], outgoingSchedule:deck.schedule[outgoing],
                retainedIgnored:deck.ignoredIds.includes(retained), outgoingIgnored:deck.ignoredIds.includes(outgoing),
                personal:deck.customEntry?.[deck.deck.indexOf('我的测试词')]?.m,
                group:deck.groups.find(group=>group.label==='Personal group')?.cardIds.map(id=>deck.deck[id]),
                removedGroupHasWord:deck.groups.at(-1)?.label === 'Ignored cards from previous version' &&
                    deck.groups.at(-1)?.cardIds.includes(outgoing),
                setting:deck.deckConfig?.newCardPerDay,
                logIds:app.reviewLogs.map(log=>log.eventId),
                history:app.reviewLogs.map(log=>[log.deckId,deck.deck[log.cardId]]),
            };
        `);
        assert.deepEqual(result, {
            decks:[successor,'qa-meta'], metaChildren:[successor], oldRemoved:true,
            retainedSchedule:source.retainedSchedule, outgoingSchedule:source.outgoingSchedule,
            retainedIgnored:false, outgoingIgnored:true, personal:'Personal gloss',
            group:[source.retained,'我的测试词'],
            removedGroupHasWord:true, setting:4, logIds:source.logIds,
            history:[[successor,source.retained],[successor,source.outgoing]],
        }, previous);
        console.log('PASS: migrate and reload ' + previous);
    }

    for (const choice of ['previous', 'current', 'both']) {
        await withProfile(`
            const old = app.getInitDeckData(['外卖','旧词'],[]);
            const next = app.getInitDeckData(['外卖'],[]);
            old.groups = [{label:'Favorites',cardIds:[0,1]}];
            next.groups = [{label:'Favorites',cardIds:[0]}];
            old.customEntry = {0:{m:'Previous gloss'}};
            next.customEntry = {0:{m:'Current gloss'}};
            next.deckConfig = {newCardPerDay:17};
            app.decks = ['hsk2-v3.0','hsk2-v3.0_2026','qa-meta'];
            app.deckData = {'hsk2-v3.0':old,'hsk2-v3.0_2026':next,
                'qa-meta':{...app.getInitDeckData([],[]),isMetaDeck:true,subDeckIds:app.decks.slice(0,2)}};
            app.reviewLogs = [];
            app.rateCard('hsk2-v3.0',0,3,new Date('2026-12-01T12:00:00Z'));
            app.rateCard('hsk2-v3.0_2026',0,4,new Date('2026-12-02T12:00:00Z'));
            await app.save(true);
        `);
        const snapshot = () => withProfile('return app.exportProfile();');
        await navigate(appUrl('/overview?id=hsk2-v3.0'));
        await click('Preview update');
        await until("document.querySelector('.modal-container select') !== null");
        const before = await snapshot();
        await click('Cancel');
        assert.deepEqual(await snapshot(), before, 'Cancel at the first preview');

        async function selectChoice() {
            await click('Preview update');
            await until("document.querySelector('.modal-container select') !== null");
            await evaluate(`(() => {
                const select = document.querySelector('.modal-container select');
                select.value = ${JSON.stringify(choice)};
                select.dispatchEvent(new Event('change', {bubbles:true}));
            })()`);
            await click('Continue');
        }
        await selectChoice();
        await click('Cancel');
        assert.deepEqual(await snapshot(), before, 'Cancel at the final confirmation');

        await selectChoice();
        await click('Confirm');
        await until("location.search === '?id=hsk2-v3.0_2026'");
        const result = await snapshot();
        const previousId = 'hsk2-v3.0', nextId = 'hsk2-v3.0_2026';
        const deck = result.deckData[nextId];
        const index = choice === 'both' ? deck.deck.lastIndexOf('外卖') : 0;
        const source = before.deckData[choice === 'current' ? nextId : previousId];
        assert.deepEqual(result.decks, [nextId,'qa-meta']);
        assert.deepEqual(result.deckData['qa-meta'].subDeckIds, [nextId]);
        assert.deepEqual(deck.schedule[index], source.schedule[0]);
        assert.deepEqual(deck.customEntry[index], source.customEntry[0]);
        assert.equal(deck.deckConfig.newCardPerDay,17);
        const personalGroups = deck.groups.filter(group => group.label.startsWith('Favorites'));
        assert(personalGroups.some(group => group.cardIds.some(id => deck.deck[id] === '旧词')));
        assert(deck.groups.at(-1).label.startsWith('Ignored cards from previous version'));
        assert.equal(result.reviewLogs.length,2);
        assert(result.reviewLogs.every(entry => entry.deckId === nextId && deck.deck[entry.cardId] === '外卖'));
        assert.deepEqual(result.reviewLogs.map(entry=>entry.cardId),[index,0]);
        if (choice === 'both') {
            assert.notEqual(index,0);
            assert.deepEqual(new Set(deck.independentWords),new Set([0,index]));
            assert.deepEqual(deck.schedule[0],before.deckData[nextId].schedule[0]);
            assert.deepEqual(deck.customEntry[0],before.deckData[nextId].customEntry[0]);
        }
        console.log('PASS: confirm ' + choice + ' and verify both cancel steps');
    }

    const previous = 'hsk2-v3.0';
    const successor = 'hsk2-v3.0_2026';
    await withProfile(`
        await app.addDeckById('${previous}');
        delete app.deckData['${successor}'];
        app.decks = ['${previous}'];
        await app.save(true);
    `);
    await navigate(appUrl('/overview?id=' + previous));
    await until("document.body.innerText.includes('New version available')");
    const snapshot = () => withProfile('return app.exportProfile();');
    const beforeFailure = await snapshot();
    await evaluate(`(() => {
        const original = window.fetch;
        window.fetch = (input, options) => String(input).includes('/decks/hsk2-v3.0_2026.txt')
            ? Promise.resolve(new Response('', {status:503}))
            : original(input, options);
        window.restoreMigrationFetch = () => { window.fetch = original; };
    })()`);
    await click('Preview update');
    await until("document.querySelector('[role=alert]')?.innerText.includes('Unable to load the syllabus')");
    assert.deepEqual(await snapshot(), beforeFailure, 'Failed vocabulary load leaves the profile unchanged');
    await evaluate('window.restoreMigrationFetch()');

    await click('Preview update');
    await click('Continue');
    await withProfile(`
        app.deckData['${previous}'].deckConfig = {newCardPerDay:23};
        await app.save(true);
    `);
    const newer = await snapshot();
    await click('Confirm');
    await until("document.querySelector('.modal-container [role=alert]')?.innerText.includes('profile changed')");
    assert.deepEqual(await snapshot(), newer, 'Rejected stale preview preserves the concurrent change');
    await click('Cancel');
    await click('Preview update');
    await click('Continue');
    await click('Confirm');
    await until('location.search === ' + JSON.stringify('?id=' + successor));
    const recovered = await snapshot();
    assert.deepEqual(recovered.decks, [successor]);
    assert.equal(recovered.deckData[successor].deckConfig.newCardPerDay,23);
    console.log('PASS: failed vocabulary load, stale preview rejection, and successful retry');
} finally {
    socket?.close();
    if (chrome.exitCode === null && chrome.signalCode === null) {
        const exited = once(chrome, 'exit');
        chrome.kill();
        await exited;
    }
    rmSync(profile,{force:true,recursive:true});
}

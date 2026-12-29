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

    const oldId='hsk2-v3.0', newId='hsk2-v3.0_2026';
    const before=await withProfile(`
        const old=await app.getInitDeckDataById('hsk2-v3.0'), next=await app.getInitDeckDataById('hsk2-v3.0_2026');
        const keep=old.deck.map((w,i)=>i).filter(i=>next.deck.includes(old.deck[i])&&!next.syllabusSenses?.[next.deck.indexOf(old.deck[i])]);
        const leave=old.deck.map((w,i)=>i).filter(i=>!next.deck.includes(old.deck[i]));
        const ids=[...keep.slice(0,4),...leave.slice(0,4)];
        if(ids.length!==8) throw Error('insufficient deck fixture');
        app.config={...app.config,enableShortTerm:true,enableFuzz:false};app.updateFSRS(null);app.decks=['hsk2-v3.0'];app.deckData={'hsk2-v3.0':old};app.meta.wordSyncIntroduced=true;app.meta.wordSyncPaused=false;old.wordSync=true;app.reviewLogs=[];
        app.rateCard('hsk2-v3.0',ids[0],1,new Date('2026-11-01T10:00:00Z'));
        app.rateCard('hsk2-v3.0',ids[1],4,new Date('2026-11-01T10:00:00Z'));
        app.rateCard('hsk2-v3.0',ids[1],3,new Date('2026-11-10T10:00:00Z'));
        app.rateCard('hsk2-v3.0',ids[2],4,new Date('2026-11-01T10:00:00Z'));
        app.rateCard('hsk2-v3.0',ids[2],1,new Date('2026-11-10T10:00:00Z'));
        app.rateCard('hsk2-v3.0',ids[4],4,new Date('2026-11-01T10:00:00Z'));
        app.rateCard('hsk2-v3.0',ids[5],1,new Date('2026-11-01T10:00:00Z'));
        old.ignoredIds.push(ids[3]);old.previouslyStudied.push(ids[6]);old.warmUpIds={[ids[7]]:2};
        await app.save(true);
        return JSON.parse(JSON.stringify({cards:ids.map((id,index)=>({label:['learning','review','relearning','ignored new','outgoing review','outgoing learning','outgoing previously studied','outgoing warm-up'][index],word:old.deck[id],schedule:old.schedule[id]??null,ignored:old.ignoredIds.includes(id),studied:old.previouslyStudied.includes(id),warm:old.warmUpIds[id]??null})),logs:app.reviewLogs}));
    `);
    await navigate(appUrl('/overview?id='+oldId));await click('Preview update');await click('Continue');await click('Confirm');
    await until('location.search === '+JSON.stringify('?id='+newId));
    const after=await withProfile(`
        const d=app.deckData['hsk2-v3.0_2026']; const words=${JSON.stringify(before.cards.map(c=>c.word))};
        return JSON.parse(JSON.stringify({cards:words.map(word=>{const id=d.deck.indexOf(word);return {word,schedule:d.schedule[id]??null,ignored:d.ignoredIds.includes(id),studied:d.previouslyStudied.includes(id),warm:d.warmUpIds?.[id]??null}}),logs:app.reviewLogs.map(l=>({word:d.deck[l.cardId],eventId:l.eventId,log:l.log}))}));
    `);
    const issues=[];for(let i=0;i<before.cards.length;i++){const a=before.cards[i],b=after.cards[i];assert.deepEqual(b.schedule,a.schedule,`schedule changed: ${a.word}`);if(a.studied!==b.studied)issues.push(`${a.word}: previously studied ${a.studied} -> ${b.studied}`);if(a.warm!==b.warm)issues.push(`${a.word}: warm-up ${a.warm} -> ${b.warm}`)}
    assert.equal(after.logs.length,before.logs.length);for(let i=0;i<before.logs.length;i++){assert.equal(after.logs[i].eventId,before.logs[i].eventId);assert.deepEqual(after.logs[i].log,before.logs[i].log)}
    console.log(JSON.stringify({before,after,issues},null,2));
    if (issues.length) process.exitCode = 1;
}finally {socket?.close();chrome.kill();rmSync(profile,{recursive:true,force:true});}

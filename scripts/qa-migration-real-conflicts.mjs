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

    const results=[];
    for(const choice of ['previous','current','both']) {
        const before=await withProfile(`
            const previous='hsk2-v3.0',current='hsk2-v3.0_2026';const old=await app.getInitDeckDataById(previous),next=await app.getInitDeckDataById(current);
            const oi=old.deck.findIndex(w=>next.deck.includes(w)&&!next.syllabusSenses?.[next.deck.indexOf(w)]),ni=next.deck.indexOf(old.deck[oi]);
            app.decks=[previous,current];app.deckData={[previous]:old,[current]:next};app.meta.wordSyncIntroduced=true;app.meta.wordSyncPaused=false;old.wordSync=false;next.wordSync=false;app.reviewLogs=[];
            app.rateCard(previous,oi,3,new Date('2026-11-01T10:00:00Z'));app.rateCard(current,ni,4,new Date('2026-12-01T10:00:00Z'));await app.save(true);
            return JSON.parse(JSON.stringify({word:old.deck[oi],previous:old.schedule[oi],current:next.schedule[ni],logs:app.reviewLogs.map(l=>l.eventId)}));
        `);
        await navigate(appUrl('/overview?id=hsk2-v3.0'));await click('Preview update');
        await until("document.querySelector('.modal-container select') !== null");
        await evaluate(`(()=>{const s=document.querySelector('.modal-container select');s.value=${JSON.stringify(choice)};s.dispatchEvent(new Event('change',{bubbles:true}))})()`);
        await click('Continue');await click('Confirm');await until("location.search === '?id=hsk2-v3.0_2026'");
        const after=await withProfile(`const d=app.deckData['hsk2-v3.0_2026'];const word=${JSON.stringify(before.word)};return JSON.parse(JSON.stringify({copies:d.deck.flatMap((w,i)=>w===word?[{schedule:d.schedule[i]??null,independent:d.independentWords?.includes(i)??false}]:[]),logs:app.reviewLogs.map(l=>l.eventId),sync:d.wordSync}));`);
        assert.deepEqual(after.logs,before.logs);if(choice==='both'){assert.equal(after.copies.length,2);assert(after.copies.every(c=>c.independent));assert.deepEqual(after.copies[0].schedule,before.current);assert.deepEqual(after.copies[1].schedule,before.previous)} else {assert.equal(after.copies.length,1);assert.deepEqual(after.copies[0].schedule,before[choice])};
        results.push({choice,word:before.word,oldDue:before.previous.due,currentDue:before.current.due,after});
    }
    console.log(JSON.stringify(results,null,2));
}finally{socket?.close();chrome.kill();rmSync(profile,{recursive:true,force:true});}

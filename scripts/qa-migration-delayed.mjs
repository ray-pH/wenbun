import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {existsSync,mkdtempSync,readFileSync,writeFileSync,mkdirSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
const origin=process.env.WENBUN_QA_URL ?? 'http://127.0.0.1:5173';
if (!['127.0.0.1','localhost'].includes(new URL(origin).hostname)) throw Error('Use a local development server.');
const profile = mkdtempSync('/tmp/wenbun-chromium-');
const chrome = spawn('chromium',['--headless','--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'], {stdio:'ignore'});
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
        if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
            console.error('Browser log:',message.params.entry.text);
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
    const shots='/tmp/wenbun-migration-evidence/';
    mkdirSync(shots,{recursive:true});
    async function until(expr) {
        for(let i=0;i<120;i++) {
            try {if(await evaluate(expr)) return;} catch{}
            await delay(100);
        }
        throw Error(expr+' | '+(await evaluate('document.body.innerText')).slice(0,1000));
    }
    async function click(label) {
        const expr='[...document.querySelectorAll("button")].find(e=>e.textContent.trim()==='+JSON.stringify(label)+' && !e.disabled)';
        await until(expr);
        await evaluate(expr+'.click()'); await delay(160);
    }
    async function shot(name) {await delay(350);writeFileSync(shots+name+'.png',Buffer.from((await cdp('Page.captureScreenshot',{format:'png'})).data,'base64'));}
    await cdp('Emulation.setDeviceMetricsOverride',{width:900,height:800,deviceScaleFactor:1,mobile:false});
    async function fixture(code) {
        await evaluate(`(async()=>{const {App}=await import('/src/lib/app.ts');const a=new App();await a.load();${code};await a.save(true)})()`);
    }
    async function checked(selector,value) {
        await until('document.querySelector('+JSON.stringify(selector)+')');
        await evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});if(input.checked!==${value})input.click()})()`);
        await delay(300);
    }
    const selects=[];
    async function optionShots(prefix) {
        const options=await evaluate(`Array.from(document.querySelector('.modal-container select').options).map(o=>({text:o.textContent.trim(),value:o.value,disabled:o.disabled}))`);
        selects.push({prefix,options});
        for(let i=0;i<options.length;i++) {
            if(options[i].disabled) continue;
            await until('document.querySelector(".modal-container select")');
            await evaluate(`(()=>{const s=document.querySelector('.modal-container select');s.value=${JSON.stringify(options[i].value)};s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
            await shot(prefix+'-'+i);
        }
    }

    await navigate(origin+'/faq');
    await until('document.querySelector("#faq-search")');
    const old='hsk2-v3.0', migrated='hsk2-v3.0_2026', destination='hsk3-v3.0_2026';
    const word='外卖';
    const read=async id=>await evaluate(`(async()=>{const {App}=await import('/src/lib/app.ts');const app=new App();await app.load();
        const d=app.deckData[${JSON.stringify(id)}];const index=d.deck.indexOf('外卖');
        return JSON.parse(JSON.stringify({deckId:${JSON.stringify(id)},label:app.getDeckInfo(${JSON.stringify(id)}).subtitle,index,word:d.deck[index],
        card:d.schedule[index],ignored:d.ignoredIds?.includes(index),group:d.groups.find(g=>g.cardIds.includes(index))?.label,
        sync:d.wordSync,logs:app.reviewLogs.filter(l=>!l.undone).map(l=>({deck:l.deckId,word:app.deckData[l.deckId]?.deck[l.cardId],review:l.log.review,rating:l.log.rating}))}));})()`);
    async function deckShot(id,name){
        const snapshot=await read(id);
        await navigate(origin+'/deck?id='+id);
        await until(`[...document.querySelectorAll('.group-header')].some(b=>b.innerText.includes(${JSON.stringify(snapshot.group)}))`);
        const group=`[...document.querySelectorAll('.group')].find(g=>g.querySelector('.group-header')?.innerText.includes(${JSON.stringify(snapshot.group)}))`;
        await evaluate(group+'.querySelector(".group-header").click()');
        await until(`${group}.innerText.includes('外卖')`);
        await evaluate(`(()=>{let group=${group};let card=[...group.querySelectorAll('.card')].find(c=>c.innerText.includes('外卖'));card.scrollIntoView({block:'center'});})()`);
        await shot(name);
        return snapshot;
    }
    await fixture(`app;const old='hsk2-v3.0';await a.addDeckById(old);const d=a.deckData[old], n=d.deck.indexOf('外卖');
       d.wordSync=true;a.meta.wordSyncIntroduced=true;a.meta.wordSyncPaused=false;
       d.groups=[{label:'Review example',cardIds:[n]},{label:'Other HSK 2 words',cardIds:d.deck.map((_,i)=>i).filter(i=>i!==n)}];
       localStorage.setItem('simulatedDateIso','2026-12-01T10:00:00.000Z');
       a.rateCard(old,n,3,new Date('2026-12-01T10:00:00.000Z'));
       a.rateCard(old,n,3,new Date('2026-12-04T10:00:00.000Z')); `.replace('app;',''));
    const before=await deckShot(old,'47-delay-old-schedule');
    await navigate(origin+'/overview?id='+old);await click('Preview update');await click('Continue');await click('Confirm');
    await until('location.search.includes("_2026")');
    const retained=await deckShot(migrated,'48-delay-ignored-schedule');
    await evaluate(`(()=>{const s=document.querySelector('.top-control-container select');s.value='Table';s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await until(`[...document.querySelectorAll('.accordion-button')].some(b=>b.innerText.includes('Ignored cards from previous version'))`);
    await evaluate(`if(![...document.querySelectorAll('tbody tr')].some(r=>r.innerText.includes('外卖')))[...document.querySelectorAll('.accordion-button')].find(b=>b.innerText.includes('Ignored cards from previous version')).click()`);
    await until(`[...document.querySelectorAll('tbody tr')].some(r=>r.innerText.includes('外卖'))`);
    await evaluate(`[...document.querySelectorAll('tbody tr')].find(r=>r.innerText.includes('外卖')).scrollIntoView({block:'center'})`);
    await shot('54-delay-ignored-table');
    await evaluate(`localStorage.setItem('deckView','Normal')`);
    assert(retained.ignored);assert.deepEqual(retained.card,before.card);
    await evaluate(`localStorage.setItem('simulatedDateIso','2026-12-25T10:00:00.000Z')`);
    await navigate(origin+'/deck-browser');
    const btn=`[...document.querySelectorAll('.deck-card-container')].find(e=>e.innerText.includes('HSK 3')&&e.innerText.includes('2026')&&e.innerText.includes('Simplified'))?.querySelector('button')`;
    await until(btn);await evaluate(btn+'.click()');
    await until('document.querySelector(".modal-container input[type=search]")');
    await evaluate(`(()=>{const input=document.querySelector('.modal-container input[type=search]');input.value='外卖';input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await until('document.querySelector(".modal-container li")?.innerText.includes("ignored")');await shot('49-delay-match-preview');await click('Confirm');
    const afterAdd=await read(destination);assert.deepEqual(afterAdd.card,before.card);assert.equal(afterAdd.ignored,false);
    await navigate(origin+'/overview?id='+destination);await shot('50-delay-hsk3-overview');
    const beforeReview=await deckShot(destination,'51-delay-hsk3-schedule');
    await fixture(`const d=a.deckData['${destination}'];a.rateCard('${destination}',d.deck.indexOf('外卖'),3,new Date('2026-12-25T10:00:00.000Z'));`);
    const afterReview=await deckShot(destination,'52-delay-hsk3-reviewed');
    const donorAfter=await deckShot(migrated,'53-delay-hsk2-after-review');
    assert.deepEqual(afterReview.card,donorAfter.card);assert(donorAfter.ignored);
    assert.equal(afterReview.logs.length,3);
    writeFileSync(shots+'delayed-transfer.json',JSON.stringify({before,retained,afterAdd,beforeReview,afterReview,donorAfter},null,2));
    console.log('PASS delayed transfer, matching full schedules and a single new review event');
}finally{socket?.close();chrome.kill();rmSync(profile,{recursive:true,force:true});}

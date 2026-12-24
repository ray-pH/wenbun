import { spawn } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Converter } from 'opencc-js';

const [exportsDir, assetsDir, snapshot] = process.argv.slice(2);
if (!exportsDir || !assetsDir || !/^\d{4}-\d{2}-\d{2}$/.test(snapshot ?? '')) {
    throw new Error('Usage: node scripts/generate-mandarin-examples.js EXPORTS_DIR ASSETS_DIR YYYY-MM-DD');
}

async function* readTsv(file) {
    const child = spawn('bzip2', ['-dc', join(exportsDir, `${file}.tsv.bz2`)], { stdio: ['ignore', 'pipe', 'inherit'] });
    const exitCode = new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('close', resolve);
    });
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    for await (const line of lines) yield line.split('\t');
    if (await exitCode !== 0) throw new Error(`Could not decompress ${file}`);
}

const licenses = {
    'CC BY 2.0 FR': 'https://creativecommons.org/licenses/by/2.0/fr/',
    CC0: 'https://creativecommons.org/publicdomain/zero/1.0/',
};

async function readSentences(lang, wanted) {
    const skip = new Set();
    const preferred = new Set();
    for await (const [id, tag] of readTsv(`${lang}_tags`)) {
        if (wanted && !wanted.has(id)) continue;
        if (/^@|quote|quotation|vulgar|offensive|profan|obscen|derogatory|explicit|archaic|copyright/i.test(tag)) skip.add(id);
        if (tag === 'OK' || tag === 'List 907') preferred.add(id);
    }
    const publicDomain = new Set();
    for await (const [id] of readTsv(`${lang}_sentences_CC0`)) {
        if (!wanted || wanted.has(id)) publicDomain.add(id);
    }
    const sentences = new Map();
    for await (const [id, , text, author] of readTsv(`${lang}_sentences_detailed`)) {
        if ((wanted && !wanted.has(id)) || skip.has(id) || !author || author === '\\N') continue;
        if (lang === 'eng' && (text.length > 180 || !/[.!?]$/.test(text))) continue;
        const license = publicDomain.has(id) ? 'CC0' : 'CC BY 2.0 FR';
        sentences.set(id, { text, author, license, preferred: preferred.has(id) });
    }
    return sentences;
}

const links = new Map();
const englishIds = new Set();
for await (const [zhId, enId] of readTsv('cmn-eng_links')) {
    if (!links.has(zhId)) links.set(zhId, []);
    links.get(zhId).push(enId);
    englishIds.add(enId);
}
const [mandarin, english] = await Promise.all([readSentences('cmn', links), readSentences('eng', englishIds)]);

const simplify = Converter({ from: 'tw', to: 'cn' });
const segmenter = new Intl.Segmenter('zh', { granularity: 'word' });
const headwords = new Set();
const deckWords = new Set();
for (const file of ['zh_dict.json', 'zh_cc_cedict_array.json']) {
    const dictionary = JSON.parse(readFileSync(join(assetsDir, 'zh', file), 'utf8'));
    for (const word of Object.keys(dictionary)) headwords.add(simplify(word));
}
for (const file of readdirSync(join(assetsDir, 'decks'))) {
    if (!/^hsk[1-7]-v[23]\.0\.txt$/.test(file)) continue;
    const words = readFileSync(join(assetsDir, 'decks', file), 'utf8').trim().split(/\r?\n/);
    for (const word of words) deckWords.add(simplify(word));
}
for (const word of deckWords) headwords.add(word);

const candidates = new Map();
const splitCandidates = new Map();
function addMatch(index, word, text, candidate) {
    if (!index.has(word)) index.set(word, new Map());
    const matches = index.get(word);
    if (!matches.has(text) || matches.get(text).score < candidate.score) matches.set(text, candidate);
}

for (const [zhId, zh] of mandarin) {
    const text = simplify(zh.text);
    if (!/^[\p{Script=Han}，。！？、；：“”‘’（）…—]+[。！？]$/u.test(text)) continue;
    const length = [...text.matchAll(/\p{Script=Han}/gu)].length;
    if (length < 4 || length > 28) continue;

    const enId = links.get(zhId)
        .filter(id => english.has(id))
        .sort((a, b) => Number(english.get(b).preferred) - Number(english.get(a).preferred) || Number(a) - Number(b))[0];
    if (!enId) continue;
    const en = english.get(enId);
    const score = (zh.preferred ? 4 : 0) + (en.preferred ? 2 : 0) - Math.abs(length - 12);
    const candidate = { zhId, enId, score };
    const tokens = [...segmenter.segment(text)];
    for (const { segment, isWordLike } of tokens) {
        if (isWordLike && headwords.has(segment)) addMatch(candidates, segment, text, candidate);
    }
    // ICU splits some compounds, including 图书馆. Allow adjacent tokens for known deck words.
    for (let start = 0; start < tokens.length; start++) {
        let compound = '';
        for (const token of tokens.slice(start, start + 3)) {
            if (!token.isWordLike) break;
            compound += token.segment;
            if (compound !== token.segment && deckWords.has(compound)) addMatch(splitCandidates, compound, text, candidate);
        }
    }
}
for (const [word, matches] of splitCandidates) {
    if (!candidates.has(word)) candidates.set(word, matches);
}

const words = Object.create(null);
const examples = Object.create(null);
function credit(id, sentence) {
    return [Number(id), sentence.author, sentence.text, sentence.license];
}
for (const word of [...candidates.keys()].sort()) {
    const selected = [...candidates.get(word).values()]
        .sort((a, b) => b.score - a.score || Number(a.zhId) - Number(b.zhId))
        .slice(0, 2);
    words[word] = selected.map(({ zhId }) => Number(zhId));
    for (const { zhId, enId } of selected) {
        examples[zhId] ??= [credit(zhId, mandarin.get(zhId)), credit(enId, english.get(enId))];
    }
}

writeFileSync(join(assetsDir, 'zh', 'zh_example_sentences.json'), `${JSON.stringify({
    source: 'https://tatoeba.org/', snapshot, licenses, words, examples,
})}\n`);
console.log(`${Object.keys(words).length} headwords, ${Object.keys(examples).length} unique sentence pairs`);

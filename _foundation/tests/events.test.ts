import { test } from 'node:test';
import assert from 'node:assert/strict';
import { observe } from '../reading/analytics/observation.ts';
import { connect } from '../reading/analytics/browser.ts';
import { payload, type Goal } from '../reading/analytics/events.ts';
import { contract } from '../reading/analytics/contract.ts';
import { sample } from '../reading/data.ts';

const data = contract(sample());
const first = 'ST-001',
    second = 'ST-002';
const block = (id = first, ratio = 0.5, depth = 0.75, visible = 100) => ({ id, ratio, depth, visible });
function setup(storage?: Pick<Storage, 'getItem' | 'setItem'>, wall = 0) {
    const goals: Goal[] = [];
    const reader = observe((g) => !!goals.push(g), storage);
    reader.activity(wall, true);
    return {
        reader,
        goals,
        tick: (ms: number, ...items: ReturnType<typeof block>[]) => reader.sample(ms, wall + ms, items),
    };
}
test('continuous 50%, 2s and post-view 30s + 75%', () => {
    const { tick, goals } = setup();
    tick(0, block(first, 0.49));
    tick(2000, block());
    tick(3999, block());
    tick(4000);
    tick(5000, block());
    tick(6999, block());
    assert.equal(goals.length, 0);
    tick(7000, block(first, 0.5, 0.74));
    tick(36999, block(first, 0, 0.74));
    assert.deepEqual(goals, [{ name: 'story_view', story: first }]);
    tick(37000, block(first, 0, 0.74));
    assert.equal(goals.length, 1);
    tick(37001, block(first, 0, 0.75));
    tick(68000, block());
    assert.deepEqual(goals[1], { name: 'story_read_engaged', story: first });
    assert.equal(goals.length, 2);
});
test('hidden pauses, loss of article and return, no pre-view or background time', () => {
    const { tick, goals, reader } = setup();
    tick(0, block());
    reader.pause();
    tick(60000, block());
    tick(61999, block());
    assert.equal(goals.length, 0);
    tick(62000, block());
    tick(72000, block());
    reader.pause();
    tick(102000, block());
    tick(112000, block());
    tick(112001);
    tick(140000, block());
    tick(149999, block());
    assert.equal(goals.length, 1);
    tick(150000, block());
    assert.equal(goals.length, 2);
});
test('two articles, one active, restart progress on switch', () => {
    const { tick, goals } = setup();
    for (const ms of [0, 2000, 31000]) tick(ms, block(), block(second));
    tick(32000, block(second));
    tick(33000, block());
    tick(62999, block());
    assert.equal(goals.length, 2);
    tick(63000, block());
    assert.deepEqual(goals.at(-1), { name: 'story_read_engaged', story: first });
});
test('tab storage across documents, BFCache, idle boundary, W / WS', () => {
    let value: string | null = null;
    const storage = {
        getItem: () => value,
        setItem: (_: string, v: string) => {
            value = v;
        },
    };
    const a = setup(storage);
    const cards = [block('W-001'), block('WS-001')];
    a.tick(0, ...cards);
    a.tick(1999, ...cards);
    assert.equal(a.goals.length, 0);
    a.tick(2000, ...cards);
    assert.equal(a.goals.length, 2);
    const b = setup(storage, 3000);
    b.tick(0, ...cards, block());
    b.tick(2000, ...cards, block());
    b.tick(32000, block());
    assert.equal(b.goals.length, 2);
    a.reader.activity(40000, true);
    a.tick(40000, block());
    a.tick(80000, block());
    assert.equal(a.goals.length, 2);
    a.reader.activity(1839999);
    a.reader.activity(3639999);
    a.tick(3639999, ...cards);
    a.tick(3641998, ...cards);
    assert.equal(a.goals.length, 2);
    a.tick(3641999, ...cards);
    assert.equal(a.goals.length, 4);
});
test('blocked storage, failed goal, no phantom engaged', () => {
    const fail = () => {
        throw Error();
    };
    const { goals, tick } = setup({ getItem: fail, setItem: fail });
    tick(0, block());
    tick(2000, block());
    tick(32000, block());
    assert.equal(goals.length, 2);
    const r = observe((g) => {
        assert.equal(g.name, 'story_view');
        return false;
    });
    for (const t of [0, 2000, 34000]) r.sample(t, t, [block()]);
});
const site = 'https://levitatum.ru';
const ok = { counter: 123, approved: true, allowed: true, sdkVerified: true };
test('default off, strict runtime, errors contained', () => {
    let loads = 0;
    const load = () => {
        loads++;
        throw Error();
    };
    for (const url of [
        'https://levitatum.world',
        'https://www.levitatum.ru',
        'http://levitatum.ru',
        'http://localhost',
        site + ':444',
        site + '.evil',
        site + '@evil',
    ])
        connect(url, ok, data, load);
    for (const config of [
        undefined,
        { ...ok, allowed: false },
        { ...ok, approved: false },
        { ...ok, sdkVerified: false },
    ])
        connect(site, config, data, load);
    assert.equal(loads, 0);
    assert.equal(connect(site, ok, data, load), undefined);
    const send = connect(site, ok, data, () => load);
    assert.equal(send, undefined);
});
test('six goals, projection and synthetic serialized transport', async () => {
    const requests: Request[] = [];
    const send = connect(site, ok, data, () => (...args) => {
        requests.push(
            new Request('https://mock.invalid/', {
                method: 'POST',
                body: JSON.stringify(args),
                referrerPolicy: 'no-referrer',
            }),
        );
    })!;
    const pair = { story: first, work: 'W-001' };
    const goals: Goal[] = [
        { name: 'story_view', story: first },
        { name: 'story_read_engaged', story: first },
        { name: 'story_to_work', ...pair },
        { name: 'work_to_story', ...pair },
        { name: 'work_view', work: 'WS-001' },
        { name: 'contact_click', work: 'W-001' },
        { name: 'contact_click' },
    ];
    for (const goal of goals)
        assert(send(Object.assign({}, goal, { message: 'PRIVATE', query: 'PRIVATE', session: 'PRIVATE' })));
    for (const goal of [
        { name: 'other' },
        { name: 'story_view', story: 'ST-099' },
        { name: 'work_view', work: 'WS-999' },
        { name: 'story_to_work', story: first, work: 'W-002' },
        { name: 'work_to_story', story: first, work: 'WS-001' },
        { name: 'contact_click', work: 'I-001' },
    ])
        assert(!send(goal as Goal));
    assert.equal(requests.length, 8);
    for (const r of requests) assert(!/PRIVATE|http|session|referrer|message/.test(await r.text()));
    assert.deepEqual(payload(data, goals[4]), { locale: 'ru', section: 'workshop', work: 'WS-001' });
});

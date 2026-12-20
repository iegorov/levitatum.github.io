// Optional owner lab. Supply a local Puppeteer launcher with outbound DNS disabled.
// The HTML remains byte-for-byte untouched. Only the injected harness can use the mock.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { book } from '../reading/data.ts';
import { contract } from '../reading/analytics/contract.ts';

export async function exercise(browser, host, headers) {
    assert.match(host, /^http:\/\/127\.0\.0\.1:\d+$/);
    const data = contract(await book());
    const modules = ['events', 'observation', 'browser']
        .map((name) =>
            stripTypeScriptTypes(readFileSync('reading/analytics/' + name + '.ts', 'utf8'))
                .replace(/^import .*?;$/gm, '')
                .replace(/^export /gm, ''),
        )
        .join('\n');
    const p = await browser.newPage();
    await p.setViewport({ width: 390, height: 844, isMobile: true, deviceScaleFactor: 2 });
    await p.setBypassCSP(true);
    await p.setRequestInterception(true);
    const wire = [],
        errors = [];
    p.on('pageerror', (e) => errors.push(e.name));
    p.on('request', (r) => {
        if (r.url() === host + '/mock') {
            wire.push({ body: JSON.parse(r.postData()), ref: r.headers().referer, url: r.url() });
            return r.respond({ status: 204 });
        }
        if (r.url().startsWith(host + '/')) return r.continue({ headers: { ...r.headers(), ...headers } });
        if (r.url().startsWith('data:')) return r.continue();
        if (r.url() !== data.contact) errors.push('unexpected request');
        return r.abort();
    });
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const open = async (path, mode = 'mock') => {
        const [page, hash] = path.split('#');
        await p.goto(host + page + '?PRIVATE=message#' + (hash ?? 'PRIVATE'), { referer: host + '/PRIVATE' });
        await p.evaluate(() => document.fonts.ready);
        await p.evaluate(`(()=>{
            const origin=${JSON.stringify(mode === 'preview' ? 'https://levitatum.ru' : host)};
            ${modules}
            const input=${JSON.stringify(data)};
            const config={counter:123,approved:true,allowed:true,sdkVerified:true};
            const load=()=>{
                if('${mode}'==='blocked') throw Error();
                return (...args)=>fetch('/mock',{method:'POST',credentials:'omit',keepalive:true,
                    referrerPolicy:'no-referrer',body:JSON.stringify(args)});
            };
            install(input,load,config);
            install(input,load,config);
        })()`);
    };
    const goals = () => wire.map((r) => r.body).filter((row) => row[1] === 'reachGoal');
    const count = (name) => goals().filter((row) => row[2] === name).length;
    const work = Object.keys(data.works).find((id) => id.startsWith('W-'));
    const target = data.works[work],
        story = target.stories[0];
    for (const mode of ['preview', 'blocked']) {
        await open(target.href, mode);
        await Promise.all([p.waitForNavigation(), p.click('[data-story-link]')]);
        assert.equal(p.url(), host + data.stories[story]);
    }
    assert.equal(wire.length, 0);
    await open('/ru/works/');
    await p.evaluate((id) => document.querySelector('[data-card="' + id + '"] img').scrollIntoView(), work);
    await wait(2300);
    const views = () => goals().filter((r) => r[2] === 'work_view' && r[3].work === work).length;
    assert.equal(views(), 1);
    await open(target.href);
    await wait(2300);
    assert.equal(views(), 1);
    await p.focus('[data-story-link]');
    await Promise.all([p.waitForNavigation(), p.keyboard.press('Enter')]);
    assert.equal(p.url(), host + data.stories[story]);
    await open(data.stories[story]);
    await wait(2300);
    await Promise.all([p.waitForNavigation(), p.click('[data-work-link="' + work + '"]')]);
    await p.goBack();
    await wait(300);
    assert.equal(count('story_to_work'), 1);
    assert.equal(count('work_to_story'), 1);
    assert.equal(count('story_view'), 1);
    const archive = Object.entries(data.stories).filter(([, path]) => path.includes('#'));
    for (const [id, path] of [archive[0], archive.at(-1)]) {
        await open(path);
        await wait(2400);
        assert(goals().some((row) => row[2] === 'story_view' && row[3].story === id));
    }
    assert.equal(count('story_view'), 3, JSON.stringify(goals()));
    // Exercise Chromium lifecycle handlers, not just the timer state machine.
    await open(data.stories[story]);
    await p.evaluate(() => {
        window.states = [];
        document.addEventListener('visibilitychange', () => window.states.push(document.hidden));
        const body = document.querySelector('article');
        scrollTo(0, body.offsetTop + body.offsetHeight - innerHeight + 1);
    });
    const session = await p.createCDPSession();
    await wait(1200);
    await session.send('Page.setWebLifecycleState', { state: 'frozen' });
    await wait(4500);
    await session.send('Page.setWebLifecycleState', { state: 'active' });
    await session.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    assert.deepEqual(await p.evaluate(() => window.states), [true, false]);
    await wait(26500);
    assert.equal(count('story_read_engaged'), 0);
    await wait(3500);
    assert.equal(count('story_read_engaged'), 1);
    assert.equal(count('story_view'), 3, JSON.stringify(goals()));
    await open('/ru/workshop/');
    await wait(2300);
    assert(goals().some((r) => r[2] === 'work_view' && r[3].section === 'workshop'));
    for (const path of [target.href, '/ru/workshop/', '/ru/contact/']) {
        await open(path);
        await p.focus('[data-contact]');
        await p.keyboard.press('Enter');
        await wait(350);
    }
    assert.equal(count('contact_click'), 3);
    assert.deepEqual(errors, []);
    assert(
        wire.every(
            (r) =>
                !r.ref &&
                r.url === host + '/mock' &&
                !/PRIVATE|https?:|session|message|referrer/.test(JSON.stringify(r.body)),
        ),
    );
    console.log('Intercepted mock calls', JSON.stringify(wire.map((r) => r.body)));
    await session.detach();
    await p.close();
}

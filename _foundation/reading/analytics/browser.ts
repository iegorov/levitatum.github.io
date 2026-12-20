import { origin } from '../origin.ts';
import { payload, type Contract, type Goal } from './events.ts';
import { observe, type Block } from './observation.ts';

type Permission = { approved: boolean; allowed: boolean; sdkVerified: boolean; counter: number };
type Counter = (counter: number, method: 'init' | 'reachGoal', value: string | object, params?: object) => void;
const installed = Symbol.for('levitatum.analytics');
type ObservedDocument = Document & { [installed]?: boolean };

export function connect(
    site: string,
    permission: Permission | undefined,
    contract: Contract,
    load: () => Counter,
) {
    if (
        site !== origin ||
        permission?.approved !== true ||
        permission.allowed !== true ||
        permission.sdkVerified !== true ||
        !Number.isSafeInteger(permission.counter) ||
        permission.counter <= 0
    )
        return;
    const { counter } = permission;
    try {
        const ym = load();
        ym(counter, 'init', {
            defer: true,
            webvisor: false,
            clickmap: false,
            trackLinks: false,
            accurateTrackBounce: false,
            trackHash: false,
            sendTitle: false,
        });
        return (goal: Goal) => {
            const params = payload(contract, goal);
            if (!params) return false;
            try {
                ym(counter, 'reachGoal', goal.name, params);
                return true;
            } catch {
                return false;
            }
        };
    } catch {
        return;
    }
}

function measure(node: HTMLElement): Block {
    const story = node.dataset.story;
    const first = node.querySelector(story ? 'h1,h2' : 'img')!;
    const rect = first.getBoundingClientRect();
    const height = Math.min(160, rect.height);
    const width = Math.max(0, Math.min(innerWidth, rect.right) - Math.max(0, rect.left));
    const visibleHeight = (top: number, bottom: number) =>
        Math.max(0, Math.min(innerHeight, bottom) - Math.max(0, top));
    const ratio =
        height && rect.width ? (width * visibleHeight(rect.top, rect.top + height)) / (rect.width * height) : 0;
    const body = node.getBoundingClientRect();
    const top = story ? rect.bottom : body.top;
    return {
        id: story ?? node.dataset.card!,
        ratio,
        visible: visibleHeight(body.top, body.bottom),
        depth: body.bottom > top ? (innerHeight - top) / (body.bottom - top) : 0,
    };
}

export function activation(a: HTMLAnchorElement, path: string, c: Contract): Goal | undefined {
    const href = a.getAttribute('href');
    const work = a.closest<HTMLElement>('[data-card]')?.dataset.card;
    const story = a.closest<HTMLElement>('.related')?.dataset.story;
    if (
        story &&
        c.stories[story]?.split('#')[0] === path &&
        a.dataset.workLink &&
        c.works[a.dataset.workLink]?.href === href
    )
        return { name: 'story_to_work', story, work: a.dataset.workLink };
    if (work && c.works[work]?.href.split('#')[0] !== path) return;
    if (work && a.dataset.storyLink && c.stories[a.dataset.storyLink] === href)
        return { name: 'work_to_story', story: a.dataset.storyLink, work };
    if (a.hasAttribute('data-contact') && href === c.contact && (work || path === '/ru/contact/'))
        return { name: 'contact_click', work };
}

// No SDK or credentials are bundled. A reviewed loader must be supplied after approval.
export function install(contract: Contract, load: () => Counter, permission?: Permission) {
    if ((document as ObservedDocument)[installed]) return;
    const send = connect(location.origin, permission, contract, load);
    if (!send) return;
    (document as ObservedDocument)[installed] = true;
    let storage;
    try {
        storage = window.sessionStorage;
    } catch {
        storage = undefined;
    }
    const reader = observe(send, storage);
    const nodes = Array.from(
        document.querySelectorAll<HTMLElement>('article[data-story],section[data-card]'),
    ).filter((n) => {
        const { story, card } = n.dataset;
        const path = story ? contract.stories[story] : contract.works[card!]?.href;
        return (
            path?.split('#')[0] === location.pathname ||
            (!!path && card?.startsWith('W-') && location.pathname === '/ru/works/')
        );
    });
    let timer: number | undefined;
    let previousTick = 0;
    function sample() {
        if (document.visibilityState !== 'visible' || !document.hasFocus()) return reader.pause();
        const now = performance.now();
        if (now - previousTick > 500) reader.pause();
        previousTick = now;
        reader.sample(now, Date.now(), nodes.map(measure));
    }
    function activity() {
        if (document.visibilityState === 'visible' && document.hasFocus()) reader.activity(Date.now());
        sample();
    }
    let frame = 0;
    function stop() {
        cancelAnimationFrame(frame);
        frame = 0;
        reader.save();
        clearInterval(timer);
        timer = undefined;
        reader.pause();
    }
    function resume() {
        if (document.visibilityState !== 'visible' || !document.hasFocus()) return stop();
        if (timer !== undefined) return;
        activity();
        timer = window.setInterval(sample, 100);
    }
    function enter() {
        reader.activity(Date.now(), true);
        resume();
    }
    addEventListener('pagehide', stop);
    addEventListener('pageshow', (e) => {
        if (e.persisted) enter();
    });
    addEventListener('blur', stop);
    addEventListener('focus', resume);
    document.addEventListener('visibilitychange', resume);
    addEventListener(
        'scroll',
        () => {
            if (!frame)
                frame = requestAnimationFrame(() => {
                    frame = 0;
                    activity();
                });
        },
        { passive: true },
    );
    for (const name of ['pointerdown', 'keydown', 'resize', 'hashchange'])
        addEventListener(name, activity, { passive: true });
    document.addEventListener('click', (e) => {
        if (!e.isTrusted || e.defaultPrevented || !(e.target instanceof Element)) return;
        const link = e.target.closest('a');
        if (link) {
            const goal = activation(link, location.pathname, contract);
            if (goal) send(goal);
        }
    });
    enter();
}

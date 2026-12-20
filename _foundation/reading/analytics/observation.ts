import type { Goal } from './events.ts';
export type Block = { id: string; ratio: number; depth: number; visible: number };
type StoragePort = Pick<Storage, 'getItem' | 'setItem'>;
const key = 'reading:ru:1';
const timeout = 30 * 60 * 1000;

export function observe(emit: (goal: Goal) => boolean, storage?: StoragePort) {
    let last = 0;
    let seen = new Set<string>();
    const starts = new Map<string, number>();
    let active = '',
        elapsed = 0,
        deepest = 0,
        previous: number | undefined;

    function pause() {
        starts.clear();
        previous = undefined;
    }
    function reset() {
        pause();
        active = '';
        elapsed = deepest = 0;
    }
    function save() {
        try {
            storage?.setItem(key, JSON.stringify([last, ...seen]));
        } catch {
            storage = undefined;
        }
    }
    function activity(wall: number, restore = false) {
        if (restore) {
            reset();
            try {
                const raw = storage?.getItem(key);
                if (raw) {
                    const [time, ...flags] = JSON.parse(raw);
                    if (
                        Number.isFinite(time) &&
                        flags.every(
                            (f: unknown) => typeof f === 'string' && /^(view|read):(ST|WS?)-\d{3}$/.test(f),
                        )
                    ) {
                        last = time;
                        seen = new Set(flags);
                    }
                }
            } catch {
                storage = undefined;
            }
        }
        if (wall - last >= timeout || wall < last) {
            reset();
            seen.clear();
        }
        const persist = restore || wall - last >= 1000 || wall < last;
        last = wall;
        if (persist) save();
    }
    function once(flag: string, goal: Goal) {
        if (!seen.has(flag) && emit(goal)) {
            seen.add(flag);
            save();
        }
    }
    function sample(now: number, wall: number, blocks: Block[]) {
        if (wall - last >= timeout || wall < last) {
            reset();
            return;
        }
        const current = blocks.filter((b) => b.visible > 0);
        for (const id of starts.keys()) if (!current.some((b) => b.id === id && b.ratio >= 0.5)) starts.delete(id);
        const story = current.filter((b) => b.id.startsWith('ST-')).sort((a, b) => b.visible - a.visible)[0];
        if (story && active !== story.id) {
            active = story.id;
            elapsed = deepest = 0;
            previous = undefined;
        }
        for (const { id, ratio } of current) {
            if (id.startsWith('ST-') && id !== active) {
                starts.delete(id);
                continue;
            }
            if (ratio < 0.5 || seen.has('view:' + id)) continue;
            if (!starts.has(id)) starts.set(id, now);
            if (now - starts.get(id)! >= 2000) {
                once(
                    'view:' + id,
                    id.startsWith('ST-') ? { name: 'story_view', story: id } : { name: 'work_view', work: id },
                );
                starts.delete(id);
            }
        }
        if (!story || story.depth <= 0 || !seen.has('view:' + active)) {
            previous = undefined;
            return;
        }
        if (previous !== undefined) elapsed += now - previous;
        previous = now;
        deepest = Math.max(deepest, story.depth);
        if (elapsed >= 30000 && deepest >= 0.75)
            once('read:' + active, { name: 'story_read_engaged', story: active });
    }
    return { activity, sample, pause, save };
}

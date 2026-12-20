export type Contract = {
    stories: Record<string, string>;
    works: Record<string, { href: string; stories: string[] }>;
    contact: string;
};
export type Goal =
    | { name: 'story_view' | 'story_read_engaged'; story: string }
    | { name: 'story_to_work' | 'work_to_story'; story: string; work: string }
    | { name: 'work_view'; work: string }
    | { name: 'contact_click'; work?: string };

export function section(id: string) {
    return id.startsWith('WS-') ? 'workshop' : 'world';
}

// Project new objects at the last boundary. Never spread caller data into the payload.
export function payload(contract: Contract, goal: Goal) {
    const locale = 'ru';
    const story = 'story' in goal ? goal.story : undefined;
    const work = 'work' in goal ? goal.work : undefined;
    if (
        story !== undefined &&
        (typeof story !== 'string' || !/^ST-\d{3}$/.test(story) || !Object.hasOwn(contract.stories, story))
    )
        return;
    if (
        work !== undefined &&
        (typeof work !== 'string' || !/^WS?-\d{3}$/.test(work) || !Object.hasOwn(contract.works, work))
    )
        return;
    switch (goal.name) {
        case 'story_view':
        case 'story_read_engaged':
            if (story) return { locale, story };
            break;
        case 'work_view':
            if (work) return { locale, work, section: section(work) };
            break;
        case 'contact_click':
            return work ? { locale, work, section: section(work) } : { locale, section: 'contact' };
        case 'story_to_work':
        case 'work_to_story':
            if (story && work && work.startsWith('W-') && contract.works[work].stories.includes(story))
                return { locale, story, work, section: goal.name === 'story_to_work' ? 'story' : 'world' };
    }
}

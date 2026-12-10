/** Tags on work entries that are not part of a tech stack, so the stack lists leave them out. */
export const NOT_STACK: ReadonlySet<string> = new Set(['Team Leadership', 'Project Management']);

/** The most common skills across work entries, most common first, leaving out NOT_STACK. Each entry counts a skill once; ties break alphabetically, ignoring case. Shared by the home page and the terminal's `stack` command. */
export function topSkills(entries: { skills: readonly string[] }[], limit = 12): [skill: string, count: number][] {
	const counts = new Map<string, number>();
	for (const entry of entries) {
		for (const skill of new Set(entry.skills)) if (!NOT_STACK.has(skill)) counts.set(skill, (counts.get(skill) ?? 0) + 1);
	}
	return [...counts.entries()]
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en', { sensitivity: 'base' }) || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
		.slice(0, limit);
}

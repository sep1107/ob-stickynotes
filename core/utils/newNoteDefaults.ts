import type { IBackgroundColor } from "core/interfaces/BackgroundColorInterface";

const NEW_NOTE_COLOR_CYCLE = ["Base", "Yellow", "Blue"] as const;

export function getDefaultColorForNewNote(
	colors: IBackgroundColor[],
	noteIndex: number,
): IBackgroundColor | undefined {
	const preferred = NEW_NOTE_COLOR_CYCLE[noteIndex % NEW_NOTE_COLOR_CYCLE.length];
	const matched = colors.find((color) => color.value === (preferred as string));
	if (matched) return matched;
	return colors[noteIndex % colors.length];
}

const MAX_CASCADE_SLOTS = 8;

export function getCascadeOffset(noteIndex: number, step = 36): { x: number; y: number } {
	const slot = ((noteIndex % MAX_CASCADE_SLOTS) + MAX_CASCADE_SLOTS) % MAX_CASCADE_SLOTS;
	return { x: slot * step, y: slot * step };
}

export function formatStickyNoteDate(now: Date): string {
	const year = now.getFullYear();
	const month = String(now.getMonth() + 1).padStart(2, "0");
	const day = String(now.getDate()).padStart(2, "0");
	return `${year}-${month}-${day}`;
}

export function buildNewStickyNotePath(
	folder: string,
	now: Date,
	exists: (path: string) => boolean,
): string {
	const baseName = formatStickyNoteDate(now);
	const cleanFolder = folder.trim().replace(/^\/+|\/+$/g, "");
	const prefix = cleanFolder ? `${cleanFolder}/${baseName}` : baseName;
	let candidate = `${prefix}.md`;
	let suffix = 2;
	while (exists(candidate)) {
		candidate = `${prefix} ${suffix}.md`;
		suffix++;
	}
	return candidate;
}

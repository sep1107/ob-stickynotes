import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Colors } from "../../core/enums/colorEnum";
import { QuotaDisplayMode } from "../../core/enums/quotaDisplayModeEnum";
import { DEFAULT_COLORS } from "../../core/constants/defaultColorSettings";
import { DEFAULT_SETTINGS } from "../../core/interfaces/PluginSettingsInterface";
import { selectQuotaNoteKeys } from "../../core/services/DashboardQuota";
import {
	buildNewStickyNotePath,
	formatStickyNoteDate,
	getCascadeOffset,
	getDefaultColorForNewNote,
} from "../../core/utils/newNoteDefaults";

describe("e2e: multiple sticky notes", () => {
	it("assigns white, yellow, and blue defaults to the first three new notes", () => {
		expect(getDefaultColorForNewNote(DEFAULT_COLORS, 0)?.value).toBe(Colors.BASE);
		expect(getDefaultColorForNewNote(DEFAULT_COLORS, 1)?.value).toBe(Colors.YELLOW);
		expect(getDefaultColorForNewNote(DEFAULT_COLORS, 2)?.value).toBe(Colors.BLUE);
	});

	it("cascades each new note window so multiple notes stay visible", () => {
		expect(getCascadeOffset(0)).toEqual({ x: 0, y: 0 });
		expect(getCascadeOffset(1)).toEqual({ x: 36, y: 36 });
		expect(getCascadeOffset(2)).toEqual({ x: 72, y: 72 });
	});

	it("names new sticky notes YYYY-MM-DD in local time and appends 2, 3 on the same day", () => {
		const earlyLocalDate = new Date(2026, 11, 16, 0, 15, 5);
		expect(formatStickyNoteDate(earlyLocalDate)).toBe("2026-12-16");

		const existing = new Set<string>();

		const first = buildNewStickyNotePath(
			"/00.收集箱Inbox/06.便签StickyNotes/",
			earlyLocalDate,
			(candidate) => existing.has(candidate),
		);
		existing.add(first);

		const second = buildNewStickyNotePath(
			"/00.收集箱Inbox/06.便签StickyNotes/",
			earlyLocalDate,
			(candidate) => existing.has(candidate),
		);
		existing.add(second);

		const third = buildNewStickyNotePath(
			"/00.收集箱Inbox/06.便签StickyNotes/",
			earlyLocalDate,
			(candidate) => existing.has(candidate),
		);
		existing.add(third);

		const rootNote = buildNewStickyNotePath(
			"   ",
			earlyLocalDate,
			(candidate) => existing.has(candidate),
		);

		expect(first).toBe("00.收集箱Inbox/06.便签StickyNotes/2026-12-16.md");
		expect(second).toBe("00.收集箱Inbox/06.便签StickyNotes/2026-12-16 2.md");
		expect(third).toBe("00.收集箱Inbox/06.便签StickyNotes/2026-12-16 3.md");
		expect(rootNote).toBe("2026-12-16.md");
	});

	it("creates a fresh file before openStickyNotePopup so active notes do not block a 2nd sticky", () => {
		const main = readFileSync(join(process.cwd(), "main.ts"), "utf8");
		expect(main).toMatch(
			/createNewStickyNote\(\)\s*\{\s*const file = await this\.createStickyNoteFile\(\);\s*if \(!file\) return;\s*await this\.openStickyNotePopup\(file\);/,
		);
	});

	it("shows dashboard quota only on the first or designated sticky note by default", () => {
		expect(DEFAULT_SETTINGS.quotaDisplayMode).toBe(QuotaDisplayMode.FIRST);

		const openNotes = [
			{ key: "sticky-note-0", filePath: "00.收集箱Inbox/06.便签StickyNotes/主便签.md" },
			{ key: "sticky-note-1", filePath: "00.收集箱Inbox/06.便签StickyNotes/临时便签.md" },
			{ key: "sticky-note-2", filePath: "00.收集箱Inbox/06.便签StickyNotes/待办便签.md" },
		];

		expect(
			Array.from(selectQuotaNoteKeys(openNotes, QuotaDisplayMode.FIRST)),
		).toEqual(["sticky-note-0"]);

		expect(
			Array.from(
				selectQuotaNoteKeys(
					openNotes,
					QuotaDisplayMode.SPECIFIED,
					"/00.收集箱Inbox/06.便签StickyNotes/临时便签.md",
				),
			),
		).toEqual(["sticky-note-1"]);

		expect(
			Array.from(
				selectQuotaNoteKeys(
					openNotes,
					QuotaDisplayMode.SPECIFIED,
					"00.收集箱Inbox/06.便签StickyNotes/未打开.md",
				),
			),
		).toEqual([]);

		expect(
			Array.from(selectQuotaNoteKeys(openNotes, QuotaDisplayMode.SPECIFIED, "")),
		).toEqual(["sticky-note-0"]);

		expect(
			Array.from(selectQuotaNoteKeys(openNotes, QuotaDisplayMode.ALL)),
		).toEqual(["sticky-note-0", "sticky-note-1", "sticky-note-2"]);

		expect(
			Array.from(selectQuotaNoteKeys(openNotes, QuotaDisplayMode.OFF)),
		).toEqual([]);
	});
});

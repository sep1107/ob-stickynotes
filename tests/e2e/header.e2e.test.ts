import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formatDashboardQuota } from "../../core/services/DashboardQuota";

describe("e2e: header quota", () => {
	it("shows remaining quota in both windows for Codex and Antigravity", () => {
		const codex = { five_hour: { remaining: 100, reset: "12-20 11:30" }, seven_day: { remaining: 0 } };
		const ag = { five_hour: { used: 0, reset: "12-20 11:30" }, seven_day: { used: 100 } };
		const rows = formatDashboardQuota([
			{ source: "codex", name: "S", ...codex },
			{ source: "codex", name: "CODEX C", ...codex },
			{ source: "antigravity", name: "AG Gemini", ...ag },
			{ source: "antigravity", name: "AG 3P", ...ag },
		]);
		for (const [, short, weekly] of rows.slice(1)) {
			expect(short).toMatchObject({ period: "5H", percentage: "100%", reset: "12-20 11:30", color: "high" });
			expect(weekly).toMatchObject({ period: "7D", percentage: "0%", color: "critical" });
		}
	});

	it("reads legacy Codex used fields as remaining without inverting them", () => {
		const rows = formatDashboardQuota([
			{ source: "codex", name: "S", five_hour: { used: 80 }, seven_day: { used: 35 } },
		]);
		expect(rows[1][1]).toMatchObject({ percentage: "80%", color: "high" });
		expect(rows[1][2]).toMatchObject({ percentage: "35%", color: "low" });
	});

	it("honors explicit zero and null Codex readings over legacy values", () => {
		const rows = formatDashboardQuota([{
			source: "codex", name: "C",
			five_hour: { remaining: 0, used: 80 }, seven_day: { remaining: null, used: 35 },
		}]);
		expect(rows[2][1]).toMatchObject({ percentage: "0%", color: "critical" });
		expect(rows[2][2]).toEqual({ period: "7D", percentage: "—", reset: "—" });
	});

	it.each([[80, "high"], [79, "medium"], [40, "medium"], [39, "low"], [10, "low"], [9, "critical"]] as const)(
		"colors %i%% remaining as %s", (remaining, color) => {
			const rows = formatDashboardQuota([{ source: "codex", name: "C", five_hour: { remaining } }]);
			expect(rows[2][1]).toMatchObject({ percentage: `${remaining}%`, color });
		},
	);

	it("leaves missing and invalid quota uncolored", () => {
		const rows = formatDashboardQuota([{ source: "antigravity", name: "AG Gemini", five_hour: { used: 101 } }]);
		for (const cell of rows[3].slice(1)) {
			expect(cell).toEqual({ period: expect.any(String), percentage: "—", reset: "—" });
		}
	});
});

describe("e2e: header actions and layout", () => {
	const css = readFileSync(join(process.cwd(), "styles.css"), "utf8");
	const leaf = readFileSync(
		join(process.cwd(), "core/views/StickyNoteLeaf.ts"),
		"utf8",
	);

	it("does not ship minimize button", () => {
		expect(leaf).not.toMatch(/minimize-button/);
		expect(leaf).not.toMatch(/addAction\([^)]*minimize/i);
	});

	it("registers palette, edit, pin, and close actions", () => {
		expect(leaf).toMatch(/addAction\("palette"/);
		expect(leaf).toMatch(/addAction\("pen-line"/);
		expect(leaf).toMatch(/addAction\("pin"/);
		expect(leaf).not.toMatch(/view-mode-button/);
		expect(leaf).toMatch(/addAction\("x"/);
		expect(leaf).toMatch(/closeStickyNote/);
		expect(leaf).toMatch(/setupDoubleClickToEdit/);
		expect(leaf).toMatch(/formatHeaderTitle/);
		expect(leaf).toMatch(/replace\(\/_\/g,\s*" "\)/);
		expect(leaf).toMatch(/toUpperCase\(\)/);
	});

	it("keeps close button on the far right", () => {
		expect(css).toMatch(/\.close-button[\s\S]*order:\s*10/);
		expect(css).toMatch(/\.close-button[\s\S]*margin-left:\s*auto/);
		expect(css).toMatch(/\.view-actions[\s\S]*flex-direction:\s*row/);
	});

	it("centers title independently from action buttons", () => {
		expect(css).toMatch(/\.view-header-title-container[\s\S]*position:\s*absolute/);
		expect(css).toMatch(/\.view-header-title-container[\s\S]*justify-content:\s*center/);
		expect(css).toMatch(/\.view-header-title-container[\s\S]*-webkit-app-region:\s*drag/);
	});
});

describe("e2e: selection toolbar contract", () => {
	const css = readFileSync(join(process.cwd(), "styles.css"), "utf8");
	const toolbar = readFileSync(
		join(process.cwd(), "core/views/SelectionToolbar.ts"),
		"utf8",
	);

	it("supports heading, bold, italic, strike, underline, highlight, link", () => {
		expect(toolbar).toMatch(/toggleWrapSelection/);
		expect(toolbar).toMatch(/showHeadingMenu/);
		expect(toolbar).toMatch(/"highlight"/);
		expect(toolbar).toMatch(/"link"/);
		expect(css).toMatch(/\.sticky-note-selection-toolbar/);
	});
});

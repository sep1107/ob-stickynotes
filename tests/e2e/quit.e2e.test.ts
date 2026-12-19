import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { app } from "@electron/remote";
import StickyNotesPlugin from "../../main.ts";
import { SettingService } from "../../core/services/SettingService";
import { StickyNoteLeaf } from "../../core/views/StickyNoteLeaf";

vi.mock("obsidian", () => ({ Plugin: class {}, Platform: { isMacOS: true } }));
vi.mock("@electron/remote", async () => ({ app: new (await import("node:events")).EventEmitter() }));
vi.mock("core/views/StickyNotesSettingsTab", () => ({}));
vi.mock("core/views/StickyNoteLeaf", () => ({ StickyNoteLeaf: { leafsList: new Map() } }));

describe("sticky windows during shutdown", () => {
	const notes = StickyNoteLeaf.leafsList;
	const cleanup: Array<() => void> = [];

	afterEach(() => {
		notes.clear();
		for (const fn of cleanup.splice(0)) fn();
	});

	async function openTwoNotes() {
		const workspace = new EventEmitter();
		const plugin = Object.assign(new StickyNotesPlugin(), {
			app: { workspace },
			loadData: async () => ({}),
			saveData: vi.fn(),
			registerEvent: vi.fn(),
			register: (fn: () => void) => cleanup.push(fn),
			syncDashboardQuota: vi.fn(),
		});
		const service = plugin.settingsService = new SettingService(plugin);
		await service.initSettings();
		plugin["addPopoutClosedListener"]();
		for (const id of ["a", "b"]) {
			notes.set(id, {
				leaf: { id }, title: id, activeFile: { path: id + ".md" },
				getWindowBounds: () => ({ x: 1, y: 2, width: 300, height: 320 }),
				cleanupOnClose: vi.fn(),
			} as unknown as StickyNoteLeaf);
		}
		await service.updateWorkspaceNotes(notes);
		const close = (id: string) => workspace.emit("window-close", {
			doc: { documentElement: { getAttribute: () => id } },
		});
		return { plugin, workspace, close, service };
	}

	it.each(["quit", "before-quit"])("keeps all saved windows after %s", async event => {
		const { plugin, workspace, close, service } = await openTwoNotes();
		const saved = service.settings.workspaceNotes;
		expect(saved).toHaveLength(2);
		(event === "quit" ? workspace : app).emit(event);
		close("a");
		close("b");
		plugin.onunload();
		expect(service.settings.workspaceNotes).toEqual(saved);
	});

	it("persists manual closes including the last window", async () => {
		const { close, service } = await openTwoNotes();
		close("a");
		expect(service.settings.workspaceNotes.map(n => n.filePath)).toEqual(["b.md"]);
		close("b");
		expect(service.settings.workspaceNotes).toEqual([]);
	});
});

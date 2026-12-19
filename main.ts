import {
	Menu,
	MarkdownView,
	Platform,
	Plugin,
	TFile,
	WorkspaceLeaf,
	WorkspaceWindow,
	getLanguage,
	setTooltip,
} from "obsidian";
import { app as electronApp, globalShortcut, powerMonitor } from "@electron/remote";
import { clearTimeout as clearNodeTimeout, setTimeout as setNodeTimeout } from "timers";
import { IPluginSettings } from "core/interfaces/PluginSettingsInterface";
import { type IBackgroundColor } from "core/interfaces/BackgroundColorInterface";
import { QuotaDisplayMode } from "core/enums/quotaDisplayModeEnum";
import { LoggingService } from "core/services/LogginService";
import { SettingService } from "core/services/SettingService";
import { StickyNoteLeaf } from "core/views/StickyNoteLeaf";
import { StickyNotesSettingsTab } from "core/views/StickyNotesSettingsTab";
import { MarkdownService } from "core/services/MarkdownService";
import { buildNewStickyNotePath } from "core/utils/newNoteDefaults";
import {
	findPopoutLeafForFile,
	isStickyNoteAlreadyOpen as isFileAlreadyOpen,
} from "core/utils/restoreLogic";
import type { IStickyNoteBounds } from "core/interfaces/WorkspaceStickyNoteInterface";

import {
	DashboardQuotaRow,
	DEFAULT_REFRESH_MINUTES,
	normalizeVaultNotePath,
	readDashboardQuota,
	selectQuotaNoteKeys,
} from "core/services/DashboardQuota";

const EDIT_PASSTHROUGH_SHORTCUT = "Control+Alt+Command+E";

export default class StickyNotesPlugin extends Plugin {
	markdownService!: MarkdownService;
	settingsService!: SettingService;
	globalSettings!: IPluginSettings;
	private quitting = false;
	private restoreInProgress = false;
	private restorePass = 0;
	private dashboardQuota: DashboardQuotaRow[] = [];
	private quotaRequest?: Promise<void>;
	private quotaTimer?: ReturnType<typeof setNodeTimeout>;
	private quotaRefreshMinutes = DEFAULT_REFRESH_MINUTES;
	private unloaded = false;

	async onload() {
		LoggingService.disable();
		LoggingService.info("Sticky Notes : plugin loading....");
		this.addServices();
		void this.addSettings();
		this.addStickyNoteRibbonAction();
		this.addStickyNoteCommand();
		if (Platform.isMacOS) this.registerPassThroughControls();
		this.addStickyNoteMenuOptions();
		this.addLeafChangeListener();
		this.addPopoutClosedListener();
		this.addVaultRenameListener();
		if (process.platform === "darwin") {
			const refreshQuota = () => this.refreshDashboardQuota();
			// The main workspace can be hidden while a pinned sticky stays visible.
			this.scheduleDashboardQuota();
			this.register(() => clearNodeTimeout(this.quotaTimer));
			powerMonitor.on("resume", refreshQuota);
			this.register(() => powerMonitor.removeListener("resume", refreshQuota));
		}
	}

	private scheduleDashboardQuota() {
		clearNodeTimeout(this.quotaTimer);
		this.quotaTimer = setNodeTimeout(() => {
			this.scheduleDashboardQuota();
			this.refreshDashboardQuota();
		}, this.quotaRefreshMinutes * 60_000);
	}

	canSaveWorkspace(): boolean {
		return !this.restoreInProgress && !this.quitting;
	}

	private getQuotaTargetKeys(): Set<string> {
		if (!this.settingsService?.settings) return new Set();
		const notes = Array.from(StickyNoteLeaf.leafsList.entries()).map(
			([key, note]) => ({
				key,
				filePath: note.activeFile?.path,
			}),
		);
		const { quotaDisplayMode, quotaNotePath } = this.settingsService.settings;
		return selectQuotaNoteKeys(notes, quotaDisplayMode, quotaNotePath);
	}

	syncDashboardQuota() {
		if (process.platform !== "darwin") return;
		const targetKeys = this.getQuotaTargetKeys();
		StickyNoteLeaf.leafsList.forEach((note, key) => {
			note.setDashboardQuota(
				targetKeys.has(key) ? this.dashboardQuota : [],
			);
		});
		if (targetKeys.size > 0 && !this.dashboardQuota.length) {
			this.refreshDashboardQuota();
		}
	}

	private refreshDashboardQuota() {
		if (
			process.platform !== "darwin" ||
			this.unloaded ||
			this.quotaRequest ||
			!this.getQuotaTargetKeys().size
		) {
			return;
		}
		this.quotaRequest = readDashboardQuota()
			.then(({ rows, refreshMinutes }) => {
				if (this.unloaded) return;
				this.quotaRefreshMinutes = refreshMinutes;
				this.scheduleDashboardQuota();
				this.dashboardQuota = rows;
				this.syncDashboardQuota();
			})
			.catch(() => {})
			.finally(() => {
				this.quotaRequest = undefined;
			});
	}

	private registerPassThroughControls() {
		const resumeEditing = () => {
			let lastNote: StickyNoteLeaf | undefined;
			for (const note of StickyNoteLeaf.leafsList.values()) {
				if (note.exitReadOnlyPassThrough(true)) lastNote = note;
			}
			lastNote?.focusStickyWindow();
		};
		this.addCommand({
			id: "exit-read-only-passthrough",
			name: "Exit read-only click-through",
			callback: resumeEditing,
		});
		try {
			if (globalShortcut.register(EDIT_PASSTHROUGH_SHORTCUT, resumeEditing)) {
				this.register(() => globalShortcut.unregister(EDIT_PASSTHROUGH_SHORTCUT));
			}
		} catch (error) {
			LoggingService.warn(`Sticky note click-through shortcut unavailable: ${String(error)}`);
		}
	}

	onunload() {
		this.unloaded = true;
		StickyNoteLeaf.leafsList.forEach(note => {
			note.exitReadOnlyPassThrough();
			note.setDashboardQuota([]);
		});
		LoggingService.info("Stiky Notes : plugin UN-loading ....");
		void this.settingsService.updateWorkspaceNotes(StickyNoteLeaf.leafsList);
	}

	private destroyAllStickyNotes() {
		StickyNoteLeaf.leafsList.forEach((l) => {
			l.cleanupOnClose();
			l.leaf.detach();
		});
		StickyNoteLeaf.leafsList.clear();
		void this.settingsService.updateWorkspaceNotes(StickyNoteLeaf.leafsList);
	}

	private addStickyNoteCommand() {
		this.addCommand({
			id: "open-sticky-note-view",
			name: "Open note",
			icon: "sticky-note",
			callback: () => void this.openStickyNotePopup(),
		});
		this.addCommand({
			id: "create-sticky-note",
			name: "Create note",
			icon: "sticky-note-plus",
			callback: () => void this.createNewStickyNote(),
		});
		this.addCommand({
			id: "destroy-sticky-note-views",
			name: "Close all",
			icon: "copy-x",
			callback: () => this.destroyAllStickyNotes(),
		});
		if (Platform.isMacOS) {
			this.addCommand({
				id: "set-quota-sticky-note",
				name: "Set active note as quota sticky note",
				icon: "gauge",
				checkCallback: (checking) => {
					const file = this.app.workspace.getActiveFile();
					if (!file) return false;
					if (!checking) {
						void this.toggleDesignatedQuotaNote(file);
					}
					return true;
				},
			});
		}
	}

	private addStickyNoteRibbonAction() {
		const stickyNoteRibbon = this.addRibbonIcon(
			"sticky-note",
			"New sticky note",
			() => void this.createNewStickyNote(),
		);

		setTooltip(stickyNoteRibbon, "New sticky note");
	}

	private addStickyNoteMenuOptions() {
		const fileMenuEvent = this.app.workspace.on(
			"file-menu",
			(menu, file) =>
				file instanceof TFile && this.addStickyNoteMenuItem(menu, file),
		);
		const editorMenuEvent = this.app.workspace.on(
			"editor-menu",
			(menu, _editor, view) =>
				this.addStickyNoteMenuItem(menu, view.file),
		);
		this.registerEvent(fileMenuEvent);
		this.registerEvent(editorMenuEvent);
	}

	private addStickyNoteMenuItem(menu: Menu, file: TFile | null) {
		menu.addItem((item) => {
			item.setTitle("Open as sticky note")
				.setIcon("sticky-note")
				.onClick(() => void this.openStickyNotePopup(file));
		});
		if (Platform.isMacOS && file) {
			const chinese = getLanguage().startsWith("zh");
			const isDesignated =
				this.settingsService.settings.quotaDisplayMode ===
					QuotaDisplayMode.SPECIFIED &&
				normalizeVaultNotePath(this.settingsService.settings.quotaNotePath) ===
					file.path;
			menu.addItem((item) => {
				item.setTitle(
					isDesignated
						? chinese
							? "取消指定额度看板（恢复仅首张显示）"
							: "Reset dashboard quota to first sticky note"
						: chinese
							? "设为额度看板便签"
							: "Set as quota sticky note",
				)
					.setIcon("gauge")
					.onClick(() => void this.toggleDesignatedQuotaNote(file));
			});
		}
	}

	private async toggleDesignatedQuotaNote(file: TFile) {
		const isDesignated =
			this.settingsService.settings.quotaDisplayMode ===
				QuotaDisplayMode.SPECIFIED &&
			normalizeVaultNotePath(this.settingsService.settings.quotaNotePath) ===
				file.path;
		if (isDesignated) {
			await this.settingsService.updateSettings({
				quotaDisplayMode: QuotaDisplayMode.FIRST,
			});
			this.syncDashboardQuota();
			return;
		}

		await this.settingsService.updateSettings({
			quotaDisplayMode: QuotaDisplayMode.SPECIFIED,
			quotaNotePath: file.path,
		});
		if (this.isStickyNoteLive(file.path)) {
			this.syncDashboardQuota();
		} else {
			await this.openStickyNotePopup(file);
		}
	}

	private addServices() {
		this.markdownService = new MarkdownService(this);
	}

	private async addSettings() {
		this.settingsService = new SettingService(this);
		await this.settingsService.initSettings();
		this.addSettingTab(
			new StickyNotesSettingsTab(this.app, this, this.settingsService),
		);
		this.addOnLayoutReadListener();
	}

	private addPopoutClosedListener() {
		// During app shutdown, window-close events must not erase the restore list.
		const onQuit = () => { this.quitting = true; };
		this.registerEvent(this.app.workspace.on("quit", onQuit));
		if (Platform.isMacOS) {
			electronApp.on("before-quit", onQuit);
			this.register(() => electronApp.removeListener("before-quit", onQuit));
		}

		const closeEvent = this.app.workspace.on(
			"window-close",
			(win: WorkspaceWindow, _window: Window) => {
				const noteId = win.doc.documentElement.getAttribute("note-id");
				if (noteId && StickyNoteLeaf.leafsList.has(noteId)) {
					const closed = StickyNoteLeaf.leafsList.get(noteId);
					closed?.cleanupOnClose();
					StickyNoteLeaf.leafsList.delete(noteId);
					void this.settingsService.updateWorkspaceNotes(
						StickyNoteLeaf.leafsList,
					);
					this.syncDashboardQuota();
				}
			},
		);
		this.registerEvent(closeEvent);
	}

	private addVaultRenameListener() {
		const renameEvent = this.app.vault.on("rename", (file, oldPath) => {
			if (!(file instanceof TFile)) return;
			for (const note of StickyNoteLeaf.leafsList.values()) {
				if (note.activeFile === file || note.activeFile?.path === file.path) {
					note.refreshHeaderForFile();
				}
			}
			const savedQuotaPath = normalizeVaultNotePath(
				this.settingsService.settings.quotaNotePath,
			);
			if (savedQuotaPath && savedQuotaPath === normalizeVaultNotePath(oldPath)) {
				void this.settingsService
					.updateSettings({ quotaNotePath: file.path })
					.then(() => this.syncDashboardQuota());
			} else {
				this.syncDashboardQuota();
			}
			if (StickyNoteLeaf.leafsList.size > 0) {
				void this.settingsService.updateWorkspaceNotes(
					StickyNoteLeaf.leafsList,
				);
			}
		});
		this.registerEvent(renameEvent);
	}

	private addOnLayoutReadListener() {
		this.app.workspace.onLayoutReady(async () => {
			await this.restoreStickyNotes(300);
			window.setTimeout(() => void this.restoreStickyNotes(0), 2000);
			window.setTimeout(() => void this.restoreStickyNotes(0), 5000);
			window.setTimeout(() => void this.restoreStickyNotes(0), 10000);
		});

		let layoutRestoreTimer: number | undefined;
		const layoutEvent = this.app.workspace.on("layout-change", () => {
			if (layoutRestoreTimer) {
				window.clearTimeout(layoutRestoreTimer);
			}
			layoutRestoreTimer = window.setTimeout(() => {
				void this.restoreStickyNotes(0);
			}, 750);
		});
		this.registerEvent(layoutEvent);
	}

	private getRegisteredNoteIds(): Set<string> {
		return new Set(StickyNoteLeaf.leafsList.keys());
	}

	private async restoreStickyNotes(initialDelayMs = 0) {
		if (this.quitting || !this.settingsService.settings.saveWorkspace) return;

		const savedWorkspaceNotes =
			this.settingsService.settings.workspaceNotes;
		if (!savedWorkspaceNotes.length) return;

		if (this.restoreInProgress) return;

		this.restoreInProgress = true;
		this.restorePass++;
		let restoredAny = false;

		try {
			if (initialDelayMs > 0) {
				await new Promise((resolve) =>
					window.setTimeout(resolve, initialDelayMs),
				);
			}

			const seenPaths = new Set<string>();

			for (const savedNote of savedWorkspaceNotes) {
				const path = savedNote.filePath;
				if (!path) continue;
				if (seenPaths.has(path)) continue;
				seenPaths.add(path);

				if (this.isStickyNoteLive(path)) continue;

				const file = this.app.vault.getAbstractFileByPath(path);
				const noteFile = file instanceof TFile ? file : null;
				if (!noteFile) {
					LoggingService.warn(
						`Skipping restore for missing file ${path}`,
					);
					continue;
				}

				const existingPopout = await this.findPopoutLeafForFileWithRetry(
					noteFile.path,
					this.restorePass === 1 ? 12 : 6,
				);

				if (existingPopout && process.platform !== "darwin") {
					const noteId =
						existingPopout
							.getContainer()
							?.doc.documentElement.getAttribute("note-id");
					if (noteId && StickyNoteLeaf.leafsList.has(noteId)) {
						continue;
					}

					await this.attachStickyNoteToLeaf(
						existingPopout,
						noteFile,
						savedNote.color,
						false,
						savedNote.textColor ?? null,
						savedNote.opacity ?? null,
						savedNote.bounds ?? null,
						true,
					);
					restoredAny = true;
					await new Promise((resolve) => window.setTimeout(resolve, 250));
					continue;
				}

				await this.openStickyNotePopup(
					noteFile,
					savedNote.color,
					!savedNote.bounds,
					savedNote.textColor ?? null,
					savedNote.opacity ?? null,
					savedNote.bounds ?? null,
					true,
				);
				restoredAny = true;
				// Obsidian restores an opaque popout before the plugin starts.
				if (existingPopout && this.isStickyNoteLive(path)) existingPopout.detach();
				await new Promise((resolve) => window.setTimeout(resolve, 250));
			}
		} finally {
			this.restoreInProgress = false;
			if (restoredAny && StickyNoteLeaf.leafsList.size > 0) {
				await this.settingsService.updateWorkspaceNotes(
					StickyNoteLeaf.leafsList,
				);
			}
			this.syncDashboardQuota();
		}
	}

	private findPopoutLeafForFile(filePath: string): WorkspaceLeaf | null {
		const leaves: WorkspaceLeaf[] = [];
		this.app.workspace.iterateAllLeaves((leaf) => leaves.push(leaf));

		return findPopoutLeafForFile(
			leaves,
			filePath,
			this.app.workspace.rootSplit,
			this.app.workspace.leftSplit,
			this.app.workspace.rightSplit,
			(leaf) =>
				leaf.view instanceof MarkdownView ? leaf.view.file?.path : undefined,
			(leaf) =>
				leaf.getContainer()?.doc.documentElement.getAttribute("note-id"),
			this.getRegisteredNoteIds(),
		);
	}

	private async findPopoutLeafForFileWithRetry(
		filePath: string,
		attempts = 12,
	): Promise<WorkspaceLeaf | null> {
		for (let attempt = 0; attempt < attempts; attempt++) {
			const leaf = this.findPopoutLeafForFile(filePath);
			if (leaf) return leaf;
			await new Promise((resolve) => window.setTimeout(resolve, 150));
		}
		return null;
	}

	private async attachStickyNoteToLeaf(
		popoutLeaf: WorkspaceLeaf,
		file: TFile | null,
		explicitColor: IBackgroundColor | null = null,
		resize = true,
		explicitTextColor: string | null = null,
		explicitOpacity: number | null = null,
		savedBounds: IStickyNoteBounds | null = null,
		isStartupRestore = false,
	) {
		const stickNoteLeaf = new StickyNoteLeaf(
			popoutLeaf,
			this.settingsService,
			this.markdownService,
		);
		await stickNoteLeaf.initStickyNote(
			file,
			explicitColor,
			resize,
			explicitTextColor,
			explicitOpacity,
			savedBounds,
			isStartupRestore,
		);
		this.syncDashboardQuota();
		this.refreshDashboardQuota();
	}

	private isStickyNoteLive(filePath?: string): boolean {
		if (!filePath) return false;
		// Registered in this session = already ours (don't require Electron window yet).
		return !!StickyNoteLeaf.findByFilePath(filePath);
	}

	private isStickyNoteAlreadyOpen(filePath?: string): boolean {
		const openPaths = Array.from(StickyNoteLeaf.leafsList.values())
			.map((note) => note.activeFile?.path)
			.filter((path): path is string => !!path);
		return isFileAlreadyOpen(openPaths, filePath);
	}

	private addLeafChangeListener() {
		const leafChangeEvent = this.app.workspace.on(
			"active-leaf-change",
			(leaf: WorkspaceLeaf | null) => {
				const noteId = leaf?.getContainer()?.doc.documentElement.getAttribute(
					"note-id",
				);

				if (noteId) {
					const stickyLeaf = StickyNoteLeaf.leafsList.get(noteId);
					stickyLeaf?.initView();
				}
			},
		);
		this.registerEvent(leafChangeEvent);
	}

	private async createNewStickyNote() {
		const file = await this.createStickyNoteFile();
		if (!file) return;
		await this.openStickyNotePopup(file);
	}

	private async createStickyNoteFile(): Promise<TFile | null> {
		const folder = this.settingsService.settings.newStickyNotePath
			.trim()
			.replace(/^\/+|\/+$/g, "");
		const vault = this.markdownService.plugin.app.vault;
		if (folder && !vault.getAbstractFileByPath(folder)) {
			try {
				await vault.createFolder(folder);
			} catch {
				// Folder may already exist.
			}
		}

		const notePath = buildNewStickyNotePath(
			folder,
			new Date(),
			(candidate) => !!vault.getAbstractFileByPath(candidate),
		);

		try {
			return await vault.create(notePath, "");
		} catch {
			LoggingService.warn(`Unable to create sticky note file at ${notePath}`);
			return null;
		}
	}

	private async ensureNoteFile(file: TFile | null): Promise<TFile | null> {
		if (file) return file;
		return this.createStickyNoteFile();
	}

	private async waitForPopoutReady(
		leaf: WorkspaceLeaf,
		maxAttempts = 80,
	): Promise<void> {
		for (let attempt = 0; attempt < maxAttempts; attempt++) {
			const doc = leaf.getContainer()?.doc;
			if (
				doc?.querySelector(".app-container .workspace-leaf") &&
				leaf.view?.containerEl?.isConnected
			) {
				return;
			}
			await new Promise((resolve) => window.setTimeout(resolve, 50));
		}

		LoggingService.warn("Popout leaf did not finish loading before sticky init");
	}

	private async openStickyNotePopup(
		file: TFile | null = null,
		explicitColor: IBackgroundColor | null = null,
		resize = true,
		explicitTextColor: string | null = null,
		explicitOpacity: number | null = null,
		savedBounds: IStickyNoteBounds | null = null,
		isStartupRestore = false,
	) {
		LoggingService.info("Opened Sticky Note Popup");
		file = file ?? this.app.workspace.getActiveFile();
		if (file && this.isStickyNoteLive(file.path)) {
			const existingNote = StickyNoteLeaf.findByFilePath(file.path);
			if (existingNote) {
				existingNote.focusStickyWindow();
				return;
			}
		}
		file = await this.ensureNoteFile(file);

		// Never open a second popout for a file that already has one — adopt it.
		if (file) {
			const existingPopout = this.findPopoutLeafForFile(file.path);
			if (existingPopout && process.platform !== "darwin") {
				const noteId = existingPopout
					.getContainer()
					?.doc.documentElement.getAttribute("note-id");
				if (noteId && StickyNoteLeaf.leafsList.has(noteId)) {
					StickyNoteLeaf.leafsList.get(noteId)?.focusStickyWindow();
					return;
				}
				await this.attachStickyNoteToLeaf(
					existingPopout,
					file,
					explicitColor,
					resize,
					explicitTextColor,
					explicitOpacity,
					savedBounds,
					isStartupRestore,
				);
				return;
			}
		}

		const [width, height] = this.settingsService.getWindowDimensions();
		const popoutLeaf = this.openStickyPopout({width, height});
		await this.waitForPopoutReady(popoutLeaf);
		await this.attachStickyNoteToLeaf(
			popoutLeaf,
			file,
			explicitColor,
			resize,
			explicitTextColor,
			explicitOpacity,
			savedBounds,
			isStartupRestore,
		);
	}
	private openStickyPopout(size: {width: number; height: number}): WorkspaceLeaf {
		if (process.platform !== "darwin") return this.app.workspace.openPopoutLeaf({size});

		// Electron needs the transparent option at native window creation.
		const windows = new Set<Window>([window]);
		if (typeof activeWindow !== "undefined" && activeWindow) {
			windows.add(activeWindow);
		}
		const originals = new Map<Window, Window["open"]>();
		for (const host of windows) {
			const open = host.open;
			originals.set(host, open);
			host.open = function (url, target, features) {
				if (url === "about:blank" && features?.startsWith("token=")) {
					const options = features.split(",").filter(option => !option.startsWith("background="));
					features = [...options, "background=#00000000", "transparent=true"].join(",");
				}
				return open.call(this, url, target, features);
			};
		}
		try {
			return this.app.workspace.openPopoutLeaf({size});
		} finally {
			for (const [host, open] of originals) {
				host.open = open;
			}
		}
	}

}

import { AbstractInputSuggest, App, TFile, TFolder } from "obsidian";

//This file was made by the assistance of Claude

export class FolderSuggest extends AbstractInputSuggest<TFolder> {
	constructor(
		app: App,
		private inputEl: HTMLInputElement,
		private onSelectCb: (folder: TFolder) => void,
	) {
		super(app, inputEl);
	}

	getSuggestions(query: string): TFolder[] {
		const lowerQuery = query.toLowerCase();
		const folders: TFolder[] = [];

		const walk = (folder: TFolder) => {
			folders.push(folder);
			for (const child of folder.children) {
				if (child instanceof TFolder) walk(child);
			}
		};
		walk(this.app.vault.getRoot());

		return folders.filter((folder) =>
			folder.path.toLowerCase().contains(lowerQuery),
		);
	}

	renderSuggestion(folder: TFolder, el: HTMLElement): void {
		el.setText(folder.path);
	}

	selectSuggestion(folder: TFolder): void {
		this.inputEl.value = folder.path;
		this.inputEl.trigger("input"); 
		this.onSelectCb(folder);
		this.close();
	}
}

export class MarkdownFileSuggest extends AbstractInputSuggest<TFile> {
	constructor(
		app: App,
		private inputEl: HTMLInputElement,
		private onSelectCb: (file: TFile) => void,
		private getPreferredFolder?: () => string,
	) {
		super(app, inputEl);
	}

	getSuggestions(query: string): TFile[] {
		const lowerQuery = query.toLowerCase();
		const preferred = this.getPreferredFolder?.()
			.trim()
			.replace(/^\/+|\/+$/g, "");
		return this.app.vault
			.getMarkdownFiles()
			.filter((file) => file.path.toLowerCase().includes(lowerQuery))
			.sort((a, b) => {
				const aPreferred =
					preferred && a.path.startsWith(`${preferred}/`) ? 0 : 1;
				const bPreferred =
					preferred && b.path.startsWith(`${preferred}/`) ? 0 : 1;
				if (aPreferred !== bPreferred) return aPreferred - bPreferred;
				return a.path.localeCompare(b.path);
			})
			.slice(0, 50);
	}

	renderSuggestion(file: TFile, el: HTMLElement): void {
		el.setText(file.path);
	}

	selectSuggestion(file: TFile): void {
		this.inputEl.value = file.path;
		this.inputEl.trigger("input");
		this.onSelectCb(file);
		this.close();
	}
}
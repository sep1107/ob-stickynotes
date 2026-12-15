import { execFile } from "child_process";
import { promisify } from "util";
import { promises as fs } from "fs";
import { homedir } from "os";
import { join } from "path";
import { QuotaDisplayMode } from "core/enums/quotaDisplayModeEnum";

type Metric = { used?: number | null; reset?: string | null };
type Account = {
	source?: string;
	name?: string;
	summary?: string;
	five_hour?: Metric;
	seven_day?: Metric;
};

type QuotaWindow = { period: "5H" | "7D"; percentage: string; reset: string };
export type DashboardQuotaRow = [label: string, summary: { balance: string; build: string; web: string }] |
	[label: string, short: QuotaWindow, weekly: QuotaWindow];

export interface QuotaCandidateNote {
	key: string;
	filePath?: string;
}

export function normalizeVaultNotePath(path: string): string {
	return path.trim().replace(/^\/+/, "");
}

export function selectQuotaNoteKeys(
	notes: ReadonlyArray<QuotaCandidateNote>,
	mode: QuotaDisplayMode,
	quotaNotePath = "",
): Set<string> {
	if (mode === QuotaDisplayMode.OFF || !notes.length) {
		return new Set();
	}
	if (mode === QuotaDisplayMode.ALL) {
		return new Set(notes.map((note) => note.key));
	}
	if (mode === QuotaDisplayMode.SPECIFIED) {
		const targetPath = normalizeVaultNotePath(quotaNotePath);
		if (!targetPath) {
			return new Set([notes[0].key]);
		}
		const matched = notes.find(
			(note) =>
				note.filePath !== undefined &&
				normalizeVaultNotePath(note.filePath) === targetPath,
		);
		return matched ? new Set([matched.key]) : new Set();
	}
	return new Set([notes[0].key]);
}

function quotaWindow(period: QuotaWindow["period"], percentage: string, metric?: Metric): QuotaWindow {
	const reset = metric?.reset;
	return { period, percentage, reset: typeof reset === "string" && /^\d{2}-\d{2} \d{2}:\d{2}$/.test(reset) ? reset : "—" };
}

function used(metric?: Metric): string {
	const value = metric?.used;
	return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100
		? `${value}%` : "—";
}

export function dashboardQuotaColor(label: string, displayedPercent: number): string {
	if (label.startsWith("Codex ")) {
		const remaining = 100 - displayedPercent;
		if (remaining >= 80) return "high";
		if (remaining >= 40) return "medium";
		if (remaining >= 10) return "low";
		return "critical";
	}

	if (displayedPercent >= 70) return "high";
	if (displayedPercent >= 30) return "medium";
	return "low";
}

export function formatDashboardQuota(accounts: Account[]): DashboardQuotaRow[] {
	const codex = (label: string): DashboardQuotaRow => {
		const account = accounts.find(a => a.source === "codex" &&
			[label, `CODEX ${label}`].includes(a.name?.trim().toUpperCase() ?? ""));
		return [`Codex ${label}`,
			quotaWindow("5H", used(account?.five_hour), account?.five_hour),
			quotaWindow("7D", used(account?.seven_day), account?.seven_day)];
	};
	const ds = accounts.find(a => a.source === "deepseek")?.summary?.replace(/^Balance\s*/i, "").trim();
	const balance = ds && /^[¥￥$€]?\s*[\d,.]+(?:\s*(?:CNY|USD|EUR|元))?$/i.test(ds) ? ds : "—";
	const remaining = (metric?: Metric) =>
		typeof metric?.used === "number" ? used({ used: 100 - metric.used }) : "—";
	const antigravity = (name: string): DashboardQuotaRow => {
		const row = accounts.find(a => a.source === "antigravity" && a.name === name);
		return [name,
			quotaWindow("5H", remaining(row?.five_hour), row?.five_hour),
			quotaWindow("7D", remaining(row?.seven_day), row?.seven_day)];
	};
	const grok = accounts.find(a => a.source === "grok2api")?.summary;
	const pools = typeof grok === "string" ? /^Build (\d+\/\d+) · Web (\d+\/\d+)$/.exec(grok) : null;
	return [
		["DeepSeek", { balance, build: pools?.[1] ?? "—", web: pools?.[2] ?? "—" }],
		codex("S"),
		codex("C"),
		antigravity("AG Gemini"),
		antigravity("AG 3P"),
	];
}

export const DEFAULT_REFRESH_MINUTES = 15;

export function widgetRefreshMinutes(value: unknown): number {
	return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 1440
		? value : DEFAULT_REFRESH_MINUTES;
}

export async function readDashboardQuota(): Promise<{ rows: DashboardQuotaRow[]; refreshMinutes: number }> {
	const config = join(homedir(), "Library", "Application Support", "ob-stickynotes-widget-url");
	const url = new URL((await fs.readFile(config, "utf8")).trim());
	if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
		!/^\/widget\/[a-z0-9_-]+\/[a-f0-9]+\.json$/.test(url.pathname)) return { rows: [], refreshMinutes: DEFAULT_REFRESH_MINUTES };

	// Pass the private URL over stdin so it never appears in the process arguments.
	const request = promisify(execFile)("/usr/bin/curl", [
		"-q", "--silent", "--fail", "--max-time", "8", "--proto", "=https",
		"--header", "Accept: application/json",
		"--user-agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
		"--config", "-",
	], { timeout: 10_000, killSignal: "SIGKILL", maxBuffer: 256_000 });
	const stdin = request.child.stdin;
	stdin?.on("error", () => {});
	stdin?.end(`url = "${url.href}"\n`);
	const { stdout } = await request;
	if (!stdout) return { rows: [], refreshMinutes: DEFAULT_REFRESH_MINUTES };
	const data = JSON.parse(stdout) as { accounts?: Account[]; refresh_minutes?: unknown };
	return {
		rows: Array.isArray(data.accounts) && data.accounts.length ? formatDashboardQuota(data.accounts) : [],
		refreshMinutes: widgetRefreshMinutes(data.refresh_minutes),
	};
}

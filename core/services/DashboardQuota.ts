import { execFile } from "child_process";
import { promisify } from "util";
import { promises as fs } from "fs";
import { get } from "https";
import { homedir } from "os";
import { join } from "path";

type Metric = { used?: number | null };
type Account = {
	source?: string;
	name?: string;
	summary?: string;
	five_hour?: Metric;
	seven_day?: Metric;
};

function used(metric?: Metric): string {
	const value = metric?.used;
	return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100
		? `${value}%` : "—";
}

export function formatDashboardQuota(accounts: Account[], antigravity: string[][]): string[][] {
	const codex = (label: string) => {
		const account = accounts.find(a => a.source === "codex" &&
			[label, `CODEX ${label}`].includes(a.name?.trim().toUpperCase() ?? ""));
		return [`CODEX ${label}`, `5H ${used(account?.five_hour)}`, `7D ${used(account?.seven_day)}`];
	};
	const ds = accounts.find(a => a.source === "deepseek")?.summary?.replace(/^Balance\s*/i, "").trim();
	const balance = ds && /^[¥￥$€]?\s*[\d,.]+(?:\s*(?:CNY|USD|EUR|元))?$/i.test(ds) ? ds : "—";
	const cursor = accounts.find(a => a.source === "cursor");
	const cursorSummary = cursor?.summary?.match(/^已用\s*(\d+(?:\.\d+)?)%$/);
	return [
		[`DS ${balance}`, `CURSOR 7D ${used(cursorSummary ? { used: Number(cursorSummary[1]) } : cursor?.seven_day)}`],
		codex("S"),
		codex("C"),
		...antigravity,
	];
}

async function readDashboardAccounts(): Promise<Account[]> {
	const config = join(homedir(), "Library", "Application Support", "ob-stickynotes-widget-url");
	const url = new URL((await fs.readFile(config, "utf8")).trim());
	if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
		!/^\/widget\/[a-z0-9_-]+\/[a-f0-9]+\.json$/.test(url.pathname)) return [];

	const data = await new Promise<{ accounts?: Account[] }>((resolve, reject) => {
		const request = get(url, {
			headers: {
				Accept: "application/json",
				"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
			},
		}, response => {
			if (response.statusCode !== 200) {
				response.resume();
				reject(new Error("Widget request failed"));
				return;
			}
			let body = "";
			response.setEncoding("utf8");
			response.on("data", chunk => {
				body += chunk;
				if (body.length > 256_000) request.destroy(new Error("Widget response too large"));
			});
			response.on("error", reject);
			response.on("end", () => {
				try { resolve(JSON.parse(body)); }
				catch { reject(new Error("Invalid Widget response")); }
			});
		});
		const timeout = setTimeout(() => request.destroy(new Error("Widget request timed out")), 10_000);
		request.on("close", () => clearTimeout(timeout));
		request.on("error", reject);
	});
	return Array.isArray(data.accounts) ? data.accounts : [];
}

const run = promisify(execFile);

type AntigravityModel = { name?: string; percentage?: number };

export function formatAntigravityQuota(models: AntigravityModel[]): string[][] {
	const remaining = (name: string) => used({ used: models.find(model => model?.name === name)?.percentage });
	return [
		["AG Gemini", `5H ${remaining("gemini-5h")}`, `7D ${remaining("gemini-weekly")}`],
		["AG 3P", `5H ${remaining("3p-5h")}`, `7D ${remaining("3p-weekly")}`],
	];
}

async function readAntigravity(): Promise<AntigravityModel[]> {
	const cli = "/Applications/Cockpit Tools.app/Contents/MacOS/cockpit-cli-bundled";
	const read = async (...args: string[]) => {
		const { stdout } = await run(cli, ["account", ...args, "--json"], { timeout: 5000, killSignal: "SIGKILL", maxBuffer: 65536 });
		return JSON.parse(stdout);
	};
	const accounts = await read("list", "antigravity");
	if (!Array.isArray(accounts) || accounts.length !== 1 || typeof accounts[0]?.id !== "string") return [];

	const { quota } = await read("quota", "antigravity", accounts[0].id);
	return quota?.status === "available" && Array.isArray(quota.data?.models) ? quota.data.models : [];
}

export async function readDashboardQuota(): Promise<string[][]> {
	const [accounts, antigravity] = await Promise.all([
		readDashboardAccounts().catch(() => []),
		readAntigravity().catch(() => []),
	]);
	return accounts.length || antigravity.length
		? formatDashboardQuota(accounts, formatAntigravityQuota(antigravity)) : [];
}

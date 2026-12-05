import { execFile } from "child_process";
import { promisify } from "util";

const run = promisify(execFile);
const cli = "/Applications/Cockpit Tools.app/Contents/MacOS/cockpit-cli-bundled";

async function read<T>(...args: string[]): Promise<T> {
	const { stdout } = await run(cli, ["account", ...args, "--json"], {
		timeout: 5000,
		maxBuffer: 64 * 1024,
	});
	return JSON.parse(stdout) as T;
}

export async function readCockpitQuota(): Promise<string> {
	const { boundAccountId } = await read<{ boundAccountId?: string }>("codex-status");
	if (!boundAccountId) return "";

	type Window = { remainingPercent?: number; windowMinutes?: number };
	const { quota } = await read<{
		quota?: { status?: string; data?: { hourly?: Window; weekly?: Window } };
	}>("quota", "codex", boundAccountId);
	if (quota?.status !== "available" || !quota.data) return "";

	const format = (window: Window | undefined, label: string) => {
		const value = window?.remainingPercent;
		return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100
			? `${label} ${Math.round(value)}%`
			: "";
	};
	const minutes = quota.data.hourly?.windowMinutes;
	const shortLabel = minutes && minutes > 0
		? (minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes}m`)
		: "Short";
	return [format(quota.data.hourly, shortLabel), format(quota.data.weekly, "7d")]
		.filter(Boolean).join(" · ");
}

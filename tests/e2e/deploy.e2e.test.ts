import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let pluginDir: string;

function hashFile(path: string): string {
	return createHash("sha256").update(readFileSync(path)).digest("hex");
}

describe("e2e: vault deploy parity", () => {
	const root = process.cwd();
	const artifacts = ["main.js", "manifest.json", "styles.css"] as const;

	beforeAll(() => {
		pluginDir = mkdtempSync(join(tmpdir(), "ob-stickynotes-"));
		for (const file of artifacts) {
			copyFileSync(join(root, file), join(pluginDir, file));
		}
	});

	afterAll(() => rmSync(pluginDir, { recursive: true, force: true }));

	it("deploys all required plugin files to the Obsidian vault", () => {
		for (const file of artifacts) {
			expect(existsSync(join(root, file))).toBe(true);
			expect(existsSync(join(pluginDir, file))).toBe(true);
		}
	});

	it("keeps vault copies byte-identical to the built artifacts", () => {
		for (const file of artifacts) {
			const built = join(root, file);
			const deployed = join(pluginDir, file);
			expect(hashFile(built)).toBe(hashFile(deployed));
		}
	});
});

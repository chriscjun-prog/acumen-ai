/** Actual packaged core loader/asset/storage gate. Call ONLY with the smoke's
 * disposable profile; no model calls, real learner data, or app installation. */
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { createHash } from "node:crypto";
import { readCoreCatalog } from "./build-core-plugins.mjs";

function hashes(root) {
	const result = {};
	function walk(directory) {
		for (const name of fs.readdirSync(directory).sort()) {
			const file = path.join(directory, name), stat = fs.lstatSync(file);
			assert.equal(stat.isSymbolicLink(), false, file);
			if (stat.isDirectory()) walk(file);
			else result[path.relative(root, file)] = createHash("sha256").update(fs.readFileSync(file)).digest("hex");
		}
	}
	walk(root); return result;
}
// Mirrors `enabledByDefault` in src/server/plugins.ts.
const ENABLED_BY_DEFAULT = new Set(["ib", "ib-charts"]);
export async function verifyCorePlugins({ root, standalone, dataDirectory, url }) {
	const ids = readCoreCatalog(root), code = path.join(standalone, "core-plugins"), before = hashes(code);
	const request = async (route, body) => {
		const response = await fetch(`${url}${route}`, body === undefined ? undefined : { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
		const value = await response.json(); assert.equal(response.status, 200, JSON.stringify(value)); return value;
	};
	const initial = await request("/api/plugins");
	assert.deepEqual(initial.plugins.filter(p => p.origin === "core").map(p => p.id).sort(), [...ids].sort());
	for (const id of ids) {
		const info = initial.plugins.find(p => p.id === id);
		const on = ENABLED_BY_DEFAULT.has(id);
		assert.equal(info.enabled, on, id); assert.equal(info.status, on ? "active" : "disabled", JSON.stringify(info));
		assert.equal(fs.existsSync(path.join(dataDirectory, "plugins", id)), false, "core code must not be installed into user data");
	}
	for (const id of ids) if (!ENABLED_BY_DEFAULT.has(id)) assert.equal(fs.existsSync(path.join(dataDirectory, "core-plugin-data", id)), false, `disabled fresh discovery creates no core records: ${id}`);
	const shadow = path.join(dataDirectory, "plugins", ids[0]);
	fs.mkdirSync(path.join(shadow, "dist"), { recursive: true });
	fs.writeFileSync(path.join(shadow, "dist", "manifest.json"), "{invalid shadow must never substitute for core}");
	const dataMarker = path.join(shadow, "data", "private.txt"); fs.mkdirSync(path.dirname(dataMarker)); fs.writeFileSync(dataMarker, "do not migrate or change");
	try {
		// No refresh route (Acumen): enabling a plugin rediscovers, so the
		// first enable reports the reserved-ID shadow as a conflict.
		const refresh = await fetch(`${url}/api/plugins`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "refresh" }) });
		await refresh.text(); assert.equal(refresh.status, 405, "the community refresh route is gone");
		for (const id of ids) {
			const catalog = await request(`/api/plugins/${id}`, { enabled: true });
			if (id === ids[0]) assert.ok(catalog.conflicts.some(conflict => conflict.id === ids[0] && /reserved/i.test(conflict.error)));
			const info = catalog.plugins.find(p => p.id === id); assert.equal(info.origin, "core"); assert.equal(info.status, "active", JSON.stringify(info));
			assert.ok(fs.statSync(path.join(dataDirectory, "core-plugin-data", id)).isDirectory());
			for (const entry of [info.manifest.main, info.manifest.styles].filter(Boolean)) {
				const response = await fetch(`${url}/api/plugins/${id}/assets/${entry}`);
				const bytes = Buffer.from(await response.arrayBuffer()); assert.equal(response.status, 200, `${id}/${entry}`);
				assert.deepEqual(bytes, fs.readFileSync(path.join(code, id, entry)));
			}
			for (const privateFile of ["backend.cjs", "data/private.txt"]) {
				const response = await fetch(`${url}/api/plugins/${id}/assets/${privateFile}`); await response.text(); assert.equal(response.status, 404);
			}
		}
		assert.equal(fs.readFileSync(dataMarker, "utf8"), "do not migrate or change");
		for (const id of ids) await request(`/api/plugins/${id}`, { enabled: false });
		assert.deepEqual(hashes(code), before, "core activation/settings/storage must not change app-owned code");
	} finally {
		for (const id of ids) await request(`/api/plugins/${id}`, { enabled: false });
		fs.rmSync(shadow, { recursive: true });
	}
	console.log("[smoke-core-plugins] defaults → direct core activation/assets/private-file refusal → separate data → reserved-ID collision → cooperative disable; code byte-identical");
}

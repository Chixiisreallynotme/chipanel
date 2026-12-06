import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createContext, runInContext } from 'node:vm';

const page = await readFile(new URL('../src/routes/dashboard/+page.svelte', import.meta.url), 'utf8');
const resources = await readFile(new URL('../src/lib/components/dashboard/ResourceProgressList.svelte', import.meta.url), 'utf8');
const hero = await readFile(new URL('../src/lib/components/dashboard/ServerHeroCard.svelte', import.meta.url), 'utf8');
const feed = await readFile(new URL('../src/lib/components/dashboard/RecentActivityFeed.svelte', import.meta.url), 'utf8');
const refreshCode = page.match(/async function refreshSource\(key, path, apply, force\) \{[\s\S]*?\n\t\}/)?.[0];
const fetchCode = page.match(/function fetchServerInfo\(force = false\) \{[\s\S]*?\n\t\}/)?.[0];
const modeCode = page.match(/async function runMode\(mode\) \{[\s\S]*?\n\t\}/)?.[0];
const copyCode = hero.match(/async function copyToClipboard\(text\) \{[\s\S]*?\n\t\}/)?.[0];
const rearmCode = page.match(/function rearmMode\(\) \{[\s\S]*?\n\t\}/)?.[0];
const clearCode = page.match(/function clearModeLock\(\) \{[\s\S]*?\n\t\}/)?.[0];
const restoreCode = page.match(/function restoreModeLock\(storage\) \{[\s\S]*?\n\t\}/)?.[0];

function storage() {
	const values = new Map();
	return {
		getItem: (key) => values.get(key) ?? null,
		setItem: (key, value) => values.set(key, value),
		removeItem: (key) => values.delete(key)
	};
}

function deferred() {
	let resolve;
	const promise = new Promise((done) => { resolve = done; });
	return { promise, resolve };
}

test('sources update independently, pending polls coalesce, forced refresh rejects old results', async () => {
	assert.ok(fetchCode);
	const calls = Array.from({ length: 6 }, deferred);
	let index = 0;
	const context = createContext({ apiFetch: () => calls[index++].promise, AbortController, setTimeout, clearTimeout });
	runInContext(`
		const pending = {}; let disposed = false;
		let engineType, engineVersion, engineError, uptimeSeconds, metricsHistory, historyState;
		const EMPTY_HISTORY = { timestamps: [] };
		${refreshCode}
		${fetchCode}
	`, context);
	runInContext('fetchServerInfo()', context);
	runInContext('fetchServerInfo()', context);
	assert.equal(index, 3);
	const response = (value) => ({ ok: true, json: async () => value });
	calls[1].resolve(response({ current_type: 'first' }));
	await new Promise(setImmediate);
	assert.equal(runInContext('engineType', context), 'first');
	assert.equal(runInContext('historyState', context), undefined);
	runInContext('fetchServerInfo(true)', context);
	assert.equal(index, 6);
	calls[3].resolve(response({ container: { uptime_seconds: 42 } }));
	calls[4].resolve(response({ current_type: 'new' }));
	calls[5].resolve(response({ timestamps: [] }));
	await new Promise(setImmediate);
	calls[0].resolve(response({ container: { uptime_seconds: 1 } }));
	calls[2].resolve({ ok: false });
	await new Promise(setImmediate);
	assert.equal(runInContext('engineType', context), 'new');
	assert.equal(runInContext('uptimeSeconds', context), 42);
	assert.equal(runInContext('historyState', context), 'ready');
});

test('accepted request is session intent, not an observed mode', async () => {
	assert.ok(modeCode);
	let ok = true;
	const context = createContext({
		fetch: async () => ({ ok, status: 500, json: async () => ({ mode: 'on', lazymc_active: false, minecraft_running: false }) }),
		fetchServerInfo: () => {},
		auth: { user: { role: 'admin' }, token: 'tok', logout: () => {} }, AbortController, setTimeout, clearTimeout, sessionStorage: storage()
	});
	runInContext(`
		let loadingMode = null, modeError = null, acceptedMode = null;
		let disposed = false, modeController = null, modeLocked = false, lockStorageAvailable = true, rearmOpen = false;
		const MODE_LOCK_KEY = 'mode';
		const MODE_LABELS = { on: 'error', off: 'error' }, MODE_ERRORS = {};
		${modeCode}
		${clearCode}
		${rearmCode}
	`, context);
	await runInContext("runMode('on')", context);
	assert.equal(runInContext('acceptedMode', context), 'on');
	assert.equal(runInContext('modeLocked', context), false);
	assert.equal(context.sessionStorage.getItem('mode'), null);
	ok = false;
	await runInContext("runMode('off')", context);
	assert.equal(runInContext('acceptedMode', context), 'on');
	assert.ok(runInContext('modeError', context));
	// A 500 can follow partial unit actions: the refusal is not certain, so the lock stays.
	assert.equal(context.sessionStorage.getItem('mode'), '1');
	assert.equal(runInContext('modeLocked', context), true);
	context.auth.user.role = 'viewer';
	ok = true;
	await runInContext("runMode('off')", context);
	assert.equal(runInContext('acceptedMode', context), 'on');
	assert.match(page, /Dernière demande acceptée dans cette session/);
	assert.doesNotMatch(page, /powerMode ===/);
});

test('mode timeout retains lock until explicit rearm without retry', async () => {
	let timeout;
	let requests = 0;
	const context = createContext({
		auth: { user: { role: 'admin' }, token: 'tok', logout: () => {} }, AbortController, sessionStorage: storage(),
		setTimeout: (callback) => { timeout = callback; return 1; }, clearTimeout: () => {},
		fetch: (_path, { signal }) => {
			requests++;
			return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
		},
		fetchServerInfo: () => { throw new Error('unexpected refresh'); }
	});
	runInContext(`
		let loadingMode = null, modeError = null, acceptedMode = null, disposed = false, modeController = null, modeLocked = false, lockStorageAvailable = true, rearmOpen = false;
		const MODE_LOCK_KEY = 'mode';
		const MODE_LABELS = { on: 'non confirmé' }, MODE_ERRORS = {};
		${modeCode}
		${clearCode}
		${rearmCode}
	`, context);
	const action = runInContext("runMode('on')", context);
	timeout();
	await action;
	assert.equal(runInContext('loadingMode', context), null);
	assert.match(runInContext('modeError.detail', context), /peut avoir été exécutée/);
	assert.equal(requests, 1);
	await runInContext("runMode('on')", context);
	assert.equal(requests, 1);
	assert.equal(context.sessionStorage.getItem('mode'), '1');
	runInContext('rearmMode()', context);
	assert.equal(runInContext('modeLocked', context), false);
	assert.equal(context.sessionStorage.getItem('mode'), null);
});

test('unavailable session storage permits POST while keeping an in-memory uncertainty lock', async () => {
	let requests = 0;
	const context = createContext({
		auth: { user: { role: 'admin' }, token: 'tok', logout: () => {} }, AbortController, setTimeout, clearTimeout,
		sessionStorage: { setItem: () => { throw new Error('denied'); } },
		fetch: async () => { requests++; throw new Error('network'); }, fetchServerInfo: () => {}
	});
	runInContext(`
		let loadingMode = null, modeError = null, acceptedMode = null, disposed = false, modeController = null, modeLocked = false, lockStorageAvailable = true;
		const MODE_LOCK_KEY = 'mode', MODE_LABELS = {}, MODE_ERRORS = {};
		${modeCode}
		${clearCode}
	`, context);
	await runInContext("runMode('on')", context);
	assert.equal(requests, 1);
	assert.equal(runInContext('modeLocked', context), true);
	assert.equal(runInContext('lockStorageAvailable', context), false);
});

test('a POST resolving after unmount never starts reads', async () => {
	const response = deferred();
	let reads = 0;
	const context = createContext({
		auth: { user: { role: 'admin' }, token: 'tok', logout: () => {} }, AbortController, setTimeout, clearTimeout, sessionStorage: storage(),
		fetch: () => response.promise,
		fetchServerInfo: () => reads++
	});
	runInContext(`
		let loadingMode = null, modeError = null, acceptedMode = null, disposed = false, modeController = null, modeLocked = false, lockStorageAvailable = true;
		const MODE_LOCK_KEY = 'mode';
		const MODE_LABELS = { on: 'non confirmé' }, MODE_ERRORS = {};
		${modeCode}
		${clearCode}
	`, context);
	const action = runInContext("runMode('on')", context);
	runInContext('disposed = true; modeController.abort()', context);
	response.resolve({ ok: true });
	await action;
	assert.equal(reads, 0);
	assert.equal(runInContext('acceptedMode', context), null);
	assert.equal(context.sessionStorage.getItem('mode'), '1');
});

test('HTTP 500 explicitly warns about partial effects', () => {
	assert.match(page, /Erreur interne du serveur\. L'action peut avoir eu des effets partiels/);
	assert.doesNotMatch(page, /l'action n'a pas pu être exécutée/);
});

test('403 clears lock, whereas malformed success leaves it locked', async () => {
	let response = { ok: false, status: 403, json: async () => ({}) };
	const context = createContext({
		auth: { user: { role: 'admin' }, token: 'tok', logout: () => {} }, AbortController, setTimeout, clearTimeout,
		sessionStorage: storage(), fetch: async () => response, fetchServerInfo: () => {}
	});
	runInContext(`
		let loadingMode = null, modeError = null, acceptedMode = null, disposed = false, modeController = null, modeLocked = false, lockStorageAvailable = true;
		const MODE_LOCK_KEY = 'mode', MODE_LABELS = { on: 'non confirmé' }, MODE_ERRORS = {};
		${modeCode}
		${clearCode}
	`, context);
	await runInContext("runMode('on')", context);
	assert.equal(runInContext('modeLocked', context), false);
	assert.equal(context.sessionStorage.getItem('mode'), null);
	response = { ok: true, json: async () => ({ mode: 'off' }) };
	await runInContext("runMode('on')", context);
	assert.equal(runInContext('modeLocked', context), true);
	assert.equal(context.sessionStorage.getItem('mode'), '1');
});

test('a 401 refusal is a certain rejection: lock cleared, session invalidated, no uncertainty reported', async () => {
	assert.ok(modeCode);
	let logouts = 0;
	let bodyReads = 0;
	let reads = 0;
	const context = createContext({
		auth: {
			user: { role: 'admin' }, token: 'tok',
			logout: () => { logouts++; context.auth.token = null; }
		},
		AbortController, setTimeout, clearTimeout, sessionStorage: storage(),
		fetch: async () => ({ ok: false, status: 401, json: async () => { bodyReads++; return { error: 'Token has expired' }; } }),
		fetchServerInfo: () => reads++
	});
	runInContext(`
		let loadingMode = null, modeError = null, acceptedMode = null, disposed = false, modeController = null, modeLocked = false, lockStorageAvailable = true;
		const MODE_LOCK_KEY = 'mode', MODE_LABELS = { on: 'non confirmé' }, MODE_ERRORS = {};
		${modeCode}
		${clearCode}
	`, context);
	await runInContext("runMode('on')", context);
	assert.equal(context.sessionStorage.getItem('mode'), null);
	assert.equal(runInContext('modeLocked', context), false);
	assert.equal(runInContext('modeError', context), null);
	assert.equal(runInContext('acceptedMode', context), null);
	assert.equal(runInContext('loadingMode', context), null);
	assert.equal(logouts, 1);
	assert.equal(bodyReads, 0);
	assert.equal(reads, 0);
});

test('a 401 refusal clears the lock even when the page is already unmounted', async () => {
	assert.ok(modeCode);
	const response = deferred();
	let logouts = 0;
	let reads = 0;
	const context = createContext({
		auth: {
			user: { role: 'admin' }, token: 'tok',
			logout: () => { logouts++; context.auth.token = null; }
		},
		AbortController, setTimeout, clearTimeout, sessionStorage: storage(),
		fetch: () => response.promise,
		fetchServerInfo: () => reads++
	});
	runInContext(`
		let loadingMode = null, modeError = null, acceptedMode = null, disposed = false, modeController = null, modeLocked = false, lockStorageAvailable = true;
		const MODE_LOCK_KEY = 'mode', MODE_LABELS = { on: 'non confirmé' }, MODE_ERRORS = {};
		${modeCode}
		${clearCode}
	`, context);
	const action = runInContext("runMode('on')", context);
	assert.equal(context.sessionStorage.getItem('mode'), '1');
	// A 401 on another in-flight request logs out and unmounts this page before our answer lands.
	runInContext('disposed = true; modeController.abort()', context);
	response.resolve({ ok: false, status: 401 });
	await action;
	assert.equal(context.sessionStorage.getItem('mode'), null);
	assert.equal(runInContext('modeLocked', context), false);
	assert.equal(runInContext('modeError', context), null);
	assert.equal(runInContext('acceptedMode', context), null);
	assert.equal(reads, 0);
	assert.equal(logouts, 1);
});

test('a 401 refusal never logs out a session re-established while the request was in flight', async () => {
	assert.ok(modeCode);
	const response = deferred();
	let logouts = 0;
	const context = createContext({
		auth: { user: { role: 'admin' }, token: 'old', logout: () => { logouts++; } },
		AbortController, setTimeout, clearTimeout, sessionStorage: storage(),
		fetch: () => response.promise, fetchServerInfo: () => {}
	});
	runInContext(`
		let loadingMode = null, modeError = null, acceptedMode = null, disposed = false, modeController = null, modeLocked = false, lockStorageAvailable = true;
		const MODE_LOCK_KEY = 'mode', MODE_LABELS = { on: 'non confirmé' }, MODE_ERRORS = {};
		${modeCode}
		${clearCode}
	`, context);
	const action = runInContext("runMode('on')", context);
	context.auth.token = 'new';
	response.resolve({ ok: false, status: 401 });
	await action;
	assert.equal(logouts, 0);
	assert.equal(context.sessionStorage.getItem('mode'), null);
	assert.equal(runInContext('modeLocked', context), false);
});

test('the direct POST mirrors the shared client contract', async () => {
	assert.ok(modeCode);
	let seen = null;
	const context = createContext({
		auth: { user: { role: 'admin' }, token: 'tok', logout: () => {} },
		AbortController, setTimeout, clearTimeout, sessionStorage: storage(),
		fetch: (path, options) => {
			seen = { path, options };
			return Promise.resolve({ ok: true, status: 200, json: async () => ({ mode: 'on', lazymc_active: false, minecraft_running: true }) });
		},
		fetchServerInfo: () => {}
	});
	runInContext(`
		let loadingMode = null, modeError = null, acceptedMode = null, disposed = false, modeController = null, modeLocked = false, lockStorageAvailable = true;
		const MODE_LOCK_KEY = 'mode', MODE_LABELS = { on: 'non confirmé' }, MODE_ERRORS = {};
		${modeCode}
		${clearCode}
	`, context);
	await runInContext("runMode('on')", context);
	assert.equal(seen.path, '/api/server/mode');
	assert.equal(seen.options.method, 'POST');
	assert.equal(seen.options.headers.Authorization, 'Bearer tok');
	assert.equal(seen.options.headers['Content-Type'], 'application/json');
	assert.deepEqual(JSON.parse(seen.options.body), { action: 'on' });
	assert.ok(seen.options.signal instanceof AbortSignal);
	assert.equal(runInContext('acceptedMode', context), 'on');
});

test('clipboard feedback follows the write result', async () => {
	assert.ok(copyCode);
	const write = deferred();
	const context = createContext({ navigator: { clipboard: { writeText: () => write.promise } }, setTimeout: () => {} });
	runInContext(`let copiedTag = false, copyError = '', copySequence = 0; ${copyCode}`, context);
	const result = runInContext("copyToClipboard('engine')", context);
	assert.equal(runInContext('copiedTag', context), false);
	write.resolve();
	await result;
	assert.equal(runInContext('copiedTag', context), true);
	context.navigator.clipboard.writeText = () => Promise.reject(new Error('denied'));
	await runInContext("copyToClipboard('engine')", context);
	assert.equal(runInContext('copiedTag', context), false);
	assert.match(runInContext('copyError', context), /Copie impossible/);
	context.navigator.clipboard = undefined;
	await runInContext("copyToClipboard('engine')", context);
	assert.match(runInContext('copyError', context), /Copie impossible/);
});

test('actions explain admin restriction and events do not imply continuity', () => {
	assert.equal((page.match(/disabled=\{!isAdmin \|\| modeLocked !== false \|\| loadingMode !== null\}/g) ?? []).length, 3);
	assert.match(page, /réservées aux administrateurs/);
	assert.doesNotMatch(feed, /en direct/i);
	assert.match(feed, /messages peuvent manquer après une interruption/);
});

test('unknown freshness and history loading or failure remain explicit', () => {
	assert.doesNotMatch(page, /lastTelemetryUpdate\s*<|now\s*-\s*wsStore\.lastTelemetryUpdate/);
	assert.match(page, /Son actualité n'est pas garantie/);
	assert.doesNotMatch(resources, /Temps réel/);
	assert.equal((page.match(/\{@render historyPlaceholder\(/g) ?? []).length, 3);
	assert.equal((page.match(/\{#if historyState === 'ready'\}/g) ?? []).length, 3);
});

test('history loading, failure and retry live in the placeholder, announced once', () => {
	// The separate status line and its Callout are gone: nothing is inserted
	// above the grid when the history state changes.
	assert.doesNotMatch(page, /<p role="status">Chargement de l'historique…<\/p>/);
	assert.doesNotMatch(page, /title="Historique indisponible"/);

	const snippet = page.match(/\{#snippet historyPlaceholder[\s\S]*?\{\/snippet\}/)?.[0];
	assert.ok(snippet);
	assert.match(snippet, /<p>Chargement de l'historique…<\/p>/);
	assert.match(snippet, /<p>Historique indisponible : le chargement a échoué\.<\/p>/);
	assert.match(snippet, /onclick=\{retryHistory\}/);
	assert.match(snippet, /aria-label="Réessayer le chargement de l'historique \(\{title\}\)"/);
	// The message is shown in the cards; the announcement is not repeated per card.
	assert.doesNotMatch(snippet, /role="status"/);

	// One live region for the one shared history request, plus the mode notice.
	assert.equal((page.match(/role="status"/g) ?? []).length, 2);
	assert.match(page, /<p class="sr-only" role="status">\{historyAnnouncement\}<\/p>/);
	assert.match(page, /"Historique indisponible : le chargement a échoué\. Un bouton Réessayer est disponible\."/);
	// No empty state claimed here: the chart's own empty state is neither copied
	// nor confused with this failure message.
	assert.doesNotMatch(page, /En attente de télémétrie/);
	assert.match(page, /historyState = history\?\.timestamps \? 'ready' : 'error';/);
});

test('the retry shows the loading state and forces the shared refresh', () => {
	const retryCode = page.match(/function retryHistory\(\) \{[\s\S]*?\n\t\}/)?.[0];
	assert.ok(retryCode);
	let forced = 0;
	const context = createContext({
		fetchServerInfo: (force) => { forced++; assert.equal(force, true); }
	});
	runInContext(`let historyState = 'error'; let disposed = false; ${retryCode}`, context);
	runInContext('retryHistory()', context);
	assert.equal(runInContext('historyState', context), 'loading');
	assert.equal(forced, 1);
	runInContext("historyState = 'error'; disposed = true;", context);
	runInContext('retryHistory()', context);
	assert.equal(runInContext('historyState', context), 'error');
	assert.equal(forced, 1);
});

test('the uncertainty lock starts unknown, so no warning fires before the probe', () => {
	// `null` is the only honest pre-probe value: the page has not read the tab yet.
	assert.match(page, /let modeLocked = \$state\(null\);/);
	assert.match(page, /let lockStorageAvailable = \$state\(null\);/);
	assert.match(page, /\{#if modeLocked === true\}/);
	assert.match(page, /\{#if lockStorageAvailable === false\}/);
	assert.doesNotMatch(page, /\{#if modeLocked\}/);
	assert.doesNotMatch(page, /\{#if !lockStorageAvailable\}/);
	// Unknown blocks the action too: only an observed `false` unlocks the buttons.
	assert.equal((page.match(/\|\| modeLocked !== false \|\|/g) ?? []).length, 5);
});

test('restoring the lock reads the stored value and only trusts it once verified', () => {
	assert.ok(restoreCode);
	const context = createContext({});
	runInContext(`const MODE_LOCK_KEY = 'mode';\n${restoreCode}\n`, context);
	const run = (store) => {
		context.store = store;
		return {
			locked: runInContext('restoreModeLock(store).locked', context),
			storageAvailable: runInContext('restoreModeLock(store).storageAvailable', context)
		};
	};

	const locked = storage();
	locked.setItem('mode', '1');
	assert.deepEqual(run(locked), { locked: true, storageAvailable: true });

	const unlocked = storage();
	unlocked.setItem('mode', '0');
	assert.deepEqual(run(unlocked), { locked: false, storageAvailable: true });

	assert.deepEqual(run(storage()), { locked: false, storageAvailable: true });

	// A read failure keeps the historical fallback and reports the storage as unusable.
	const readDenied = { getItem: () => { throw new Error('denied'); }, setItem: () => {}, removeItem: () => {} };
	assert.deepEqual(run(readDenied), { locked: false, storageAvailable: false });

	// A write failure keeps the value read before it failed.
	const writeDenied = storage();
	writeDenied.setItem = () => { throw new Error('denied'); };
	assert.deepEqual(run(writeDenied), { locked: false, storageAvailable: false });
	const lockedWriteDenied = storage();
	lockedWriteDenied.setItem('mode', '1');
	lockedWriteDenied.setItem = () => { throw new Error('denied'); };
	assert.deepEqual(run(lockedWriteDenied), { locked: true, storageAvailable: false });

	// Silent write drops must not pass for an available storage.
	const silent = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
	assert.deepEqual(run(silent), { locked: false, storageAvailable: false });
});

test('the telemetry band reserves its taller state from the real Callout box', () => {
	const band = page.match(/\.telemetry-status-band \{[\s\S]*?\n\t\}/)?.[0];
	assert.ok(band);
	assert.match(band, /min-height: calc\(/);
	for (const token of ['--space-3', '--font-size-sm', '--line-height-normal', '--space-1']) {
		assert.ok(band.includes(`var(${token})`), `band floor must derive from ${token}`);
	}
	// No invented pixel budget: the floor is computed from the Callout's own geometry.
	assert.doesNotMatch(band, /min-height:\s*\d+px/);
	assert.match(page, /<div class="telemetry-status-band">/);
	assert.equal((page.match(/<div class="telemetry-status-band">/g) ?? []).length, 1);
});

test('the history placeholder reserves the MetricsChart card geometry', async () => {
	const chart = await readFile(new URL('../src/lib/components/metrics/MetricsChart.svelte', import.meta.url), 'utf8');
	const chartHeader = chart.match(/\.chart-card-header \{([\s\S]*?)\n\t\}/)?.[1] ?? '';
	const chartBody = chart.match(/\.chart-card-body \{([\s\S]*?)\n\t\}/)?.[1] ?? '';
	assert.match(chartHeader, /padding: var\(--space-4\) var\(--space-6\);/);
	assert.match(chartBody, /padding: var\(--space-4\);/);

	// One height for both boxes: change the chart height, the placeholder follows.
	assert.match(page, /const HISTORY_CHART_HEIGHT = 160;/);
	assert.equal((page.match(/height=\{HISTORY_CHART_HEIGHT\}/g) ?? []).length, 3);
	assert.match(page, /style="min-height: \{HISTORY_CHART_HEIGHT\}px"/);

	// Same global header, same body padding as the chart's own card.
	assert.match(page, /class="card-header history-placeholder-header"/);
	assert.match(page, /<h3 class="card-title">\{title\}<\/h3>/);
	assert.match(page, /<span class="badge" aria-hidden="true">n\/a<\/span>/);
	assert.match(page, /\.history-placeholder-body \{[^}]*padding: var\(--space-4\);/);
	assert.doesNotMatch(page, /min-height: 240px/);
});

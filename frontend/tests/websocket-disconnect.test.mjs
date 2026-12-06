import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const source = await readFile(new URL('../src/lib/stores/websocket.svelte.js', import.meta.url), 'utf8');

function createStore() {
	const sockets = [];
	class FakeWebSocket {
		static OPEN = 1;
		static CONNECTING = 0;
		readyState = FakeWebSocket.CONNECTING;
		constructor() { sockets.push(this); }
		close() {}
	}
	const context = {
		$state: (value) => value,
		browser: true,
		window: { location: { protocol: 'http:', host: 'example.invalid' } },
		WebSocket: FakeWebSocket,
		setTimeout: () => 1,
		clearTimeout: () => {},
		console
	};
	const code = source.replace("import { browser } from '$app/environment';", '')
		.replace('export const wsStore = new WebSocketStore();', 'globalThis.store = new WebSocketStore();');
	runInNewContext(code, context);
	return { store: context.store, sockets };
}

function populate(store) {
	store.handleMessage({ data: JSON.stringify({ type: 'telemetry', cpu_percent: 42 }) });
	store.handleMessage({ data: JSON.stringify({ type: 'pending_commands_executed', player_name: 'player', commands_count: 1 }) });
}

function assertCleared(store) {
	assert.equal(store.consoleLogs.length, 0);
	assert.equal(store.lastPendingExecution, null);
	assert.equal(store.telemetry.cpu, null);
	assert.equal(store.lastTelemetryUpdate, 0);
	assert.equal(store.connected, false);
}

test('intentional disconnect clears session and cannot reconnect without a token', () => {
	const { store, sockets } = createStore();
	store.connect('first');
	sockets[0].onopen();
	populate(store);
	const lateMessage = sockets[0].onmessage;
	const lateClose = sockets[0].onclose;
	store.disconnect();
	lateMessage({ data: 'old log' });
	lateClose();
	assertCleared(store);
	assert.equal(store.authToken, null);
	store.connect();
	assert.equal(sockets.length, 1);
	assert.equal(store.status, 'unauthenticated');
});

test('token rotation clears session data and ignores callbacks from the old socket', () => {
	const { store, sockets } = createStore();
	store.connect('first');
	const old = sockets[0];
	old.onopen();
	populate(store);
	const lateOpen = old.onopen;
	const lateMessage = old.onmessage;
	const lateClose = old.onclose;
	store.connect('second');
	assertCleared(store);
	assert.equal(store.authToken, 'second');
	lateOpen();
	lateMessage({ data: 'old log' });
	lateClose();
	assertCleared(store);
	assert.equal(store.ws, sockets[1]);
	assert.equal(store.status, 'connecting');
});

test('network close and reconnect preserve console logs', () => {
	const { store, sockets } = createStore();
	store.connect('first');
	populate(store);
	store.connect('first');
	assert.equal(store.consoleLogs.length, 1);
	assert.equal(sockets.length, 1);
	sockets[0].onclose();
	store.connect();
	assert.equal(store.consoleLogs.length, 1);
	assert.equal(store.lastPendingExecution.playerName, 'player');
	assert.equal(store.authToken, 'first');
	assert.equal(sockets.length, 2);
});

<script>
	import { onMount } from 'svelte';
	import { apiFetch } from '$lib/api/client.js';
	import { auth } from '$lib/stores/auth.svelte.js';
	import { serverState } from '$lib/components/dashboard/serverState.js';
	import { wsStore } from '$lib/stores/websocket.svelte.js';
	import ServerHeroCard from '$lib/components/dashboard/ServerHeroCard.svelte';
	import TelemetryGauges from '$lib/components/dashboard/TelemetryGauges.svelte';
	import ResourceProgressList from '$lib/components/dashboard/ResourceProgressList.svelte';
	import RecentActivityFeed from '$lib/components/dashboard/RecentActivityFeed.svelte';
	import VersionsCard from '$lib/components/dashboard/VersionsCard.svelte';
	import MetricsChart from '$lib/components/metrics/MetricsChart.svelte';
	import ConfirmDialog from '$lib/components/ui/ConfirmDialog.svelte';
	import Callout from '$lib/components/ui/Callout.svelte';
	import { localizeServerError } from '$lib/utils/apiMessages.js';
	import PageHeader from '$lib/components/ui/PageHeader.svelte';
	import { Play, Moon, Power, RotateCw, X, Sparkles, Gauge, HardDrive, Users } from '$lib/icons.js';

	const EMPTY_HISTORY = { timestamps: [], tps: [], cpu: [], ram_mb: [], players: [] };
	/** Handed to every MetricsChart and to its placeholder, so both reserve the same body. */
	const HISTORY_CHART_HEIGHT = 160;

	/** Every status shown on this page derives from here, so none can contradict another (B1). */
	let srv = $derived(serverState());

	/** @type {'off' | 'on' | 'hibernate' | null} */
	let loadingMode = $state(null);
	/** @type {{ title: string, detail: string, serverMessage: string } | null} */
	let modeError = $state(null);

	/** @type {'off' | 'on' | 'hibernate' | null} */
	let acceptedMode = $state(null);
	const MODE_LOCK_KEY = 'chipanel_dashboard_mode_uncertain';
	/**
	 * `null` until the session probe in `onMount` has actually read the storage:
	 * the lock is a claim about this tab, so it must not read as `false` (free to
	 * act) or `true` (already sent) before anything was checked.
	 * @type {boolean | null}
	 */
	let modeLocked = $state(null);
	/** `null` until the probe reports whether the session storage keeps writes. @type {boolean | null} */
	let lockStorageAvailable = $state(null);
	let rearmOpen = $state(false);

	let engineType = $state(null);
	let engineVersion = $state(null);
	let engineError = $state(null);
	let uptimeSeconds = $state(null);
	let metricsHistory = $state(EMPTY_HISTORY);
	let historyState = $state('loading');
	/**
	 * One message for the single live region below: the three cards share one
	 * history read, so announcing it per card would say the same thing three times.
	 * Empty when the history is ready, exactly as before this status moved into the
	 * placeholder (the charts appearing are the confirmation).
	 */
	let historyAnnouncement = $derived.by(() => {
		if (historyState === 'error') return "Historique indisponible : le chargement a échoué. Un bouton Réessayer est disponible.";
		if (historyState === 'loading') return "Chargement de l'historique…";
		return '';
	});
	let telemetryReceived = $derived.by(() => {
		void wsStore.telemetry;
		return wsStore.connected && wsStore.lastTelemetryUpdate > 0;
	});
	/** @type {Record<string, AbortController>} */
	const pending = {};
	/** @type {AbortController | null} */
	let modeController = null;
	let disposed = false;
	let isAdmin = $derived(auth.user?.role === 'admin');

	let engineLabel = $derived([engineType, engineVersion].filter(Boolean).join(' ') || null);

	/** Short human label for the current live state, shown next to the title. */
	let liveStateLabel = $derived.by(() => {
		if (!telemetryReceived) return 'État indisponible';
		if (srv.containerRunning === true) return 'Conteneur en cours';
		if (srv.containerRunning === false) return 'Conteneur non actif';
		return 'État indisponible';
	});

	/** @param {string} key @param {string} path @param {(value: any) => void} apply @param {boolean} force */
	async function refreshSource(key, path, apply, force) {
		if (disposed) return;
		if (pending[key] && !force) return;
		pending[key]?.abort();
		const controller = new AbortController();
		pending[key] = controller;
		const timeout = setTimeout(() => controller.abort(), 15000);
		try {
			const response = await apiFetch(path, { signal: controller.signal });
			if (!response.ok) throw new Error('HTTP error');
			const value = await response.json();
			if (!disposed && pending[key] === controller && !controller.signal.aborted) apply(value);
		} catch {
			if (!disposed && pending[key] === controller) apply(null);
		} finally {
			clearTimeout(timeout);
			if (pending[key] === controller) delete pending[key];
		}
	}

	/** @param {boolean} [force] */
	function fetchServerInfo(force = false) {
		if (disposed) return;
		void refreshSource('status', '/api/server/status', (status) => {
			uptimeSeconds = status?.container?.uptime_seconds ?? null;
		}, force);
		void refreshSource('engine', '/api/server/engine', (engine) => {
			engineType = engine?.current_type ?? null;
			engineVersion = engine?.current_version ?? null;
			engineError = engine?.config_error ?? null;
		}, force);
		void refreshSource('history', '/api/metrics/history?range=1h', (history) => {
			metricsHistory = history?.timestamps ? history : EMPTY_HISTORY;
			historyState = history?.timestamps ? 'ready' : 'error';
		}, force);
	}

	/** Same placeholder box, so retrying cannot move the grid; the live region reports the retry. */
	function retryHistory() {
		if (disposed) return;
		historyState = 'loading';
		fetchServerInfo(true);
	}

	/** @type {Record<number, string>} */
	const MODE_ERRORS = {
		403: "Accès refusé : cette action est réservée à l'administrateur.",
		500: "Erreur interne du serveur. L'action peut avoir eu des effets partiels ; vérifiez l'état du serveur avant de réessayer."
	};

	const MODE_LABELS = {
		off: "Demande d'extinction non confirmée",
		on: "Demande d'allumage non confirmée",
		hibernate: 'Demande de mise en veille non confirmée'
	};
	const MODE_REQUESTS = {
		off: "extinction",
		on: "allumage",
		hibernate: "mise en veille"
	};

	let offConfirmOpen = $state(false);

	/** @param {'off' | 'on' | 'hibernate'} mode */
	function requestMode(mode) {
		// `modeLocked !== false` also blocks while the lock is still unknown.
		if (disposed || loadingMode || modeLocked !== false || auth.user?.role !== 'admin') return;
		if (mode === 'off') {
			offConfirmOpen = true;
			return;
		}
		runMode(mode);
	}

	function confirmOff() {
		offConfirmOpen = false;
		runMode('off');
	}

	/** @param {'off' | 'on' | 'hibernate'} mode */
	async function runMode(mode) {
		if (disposed || loadingMode || modeLocked !== false || auth.user?.role !== 'admin') return;

		try {
			sessionStorage.setItem(MODE_LOCK_KEY, '1');
			if (sessionStorage.getItem(MODE_LOCK_KEY) !== '1') throw new Error('Storage unavailable');
		} catch {
			lockStorageAvailable = false;
		}
		modeLocked = true;

		loadingMode = mode;
		modeError = null;
		const controller = new AbortController();
		modeController = controller;
		const timeout = setTimeout(() => controller.abort(), 15000);
		try {
			// `apiFetch` invalidates the session and then throws without exposing the status, so
			// this POST goes out directly to keep the 401 observable. Header and body mirror the
			// shared client; the session invalidation is re-done below from the observed status.
			const token = auth.token;
			const res = await fetch('/api/server/mode', {
				method: 'POST',
				signal: controller.signal,
				headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
				body: JSON.stringify({ action: mode })
			});
			// A 401 is a certain refusal: `RequireAdmin` rejects in the extractor, before the handler
			// body drives any unit or writes the mode file, so nothing ran. Read it before the unmount
			// guard: a 401 on another in-flight request can already have logged out and unmounted this
			// page, and keeping the lock then would force a rearm for an action that never started.
			if (res.status === 401) {
				clearModeLock();
				if (auth.token === token) auth.logout();
				return;
			}
			if (disposed) return;
			if (controller.signal.aborted) throw new Error('Délai dépassé');
			if (!res.ok) {
				if (res.status === 403) clearModeLock();
				const data = await res.json().catch(() => ({}));
				if (disposed) return;
				modeError = {
					title: MODE_LABELS[mode],
					detail: MODE_ERRORS[res.status] ?? `Réponse HTTP ${res.status}. L'état final est incertain ; vérifiez le serveur avant de réessayer.`,
					serverMessage: data?.error || data?.message || ''
				};
				return;
			}
			const data = await res.json();
			if (disposed) return;
			if (controller.signal.aborted || data?.mode !== mode || typeof data?.lazymc_active !== 'boolean' || typeof data?.minecraft_running !== 'boolean') {
				throw new Error('Réponse de commande non confirmée');
			}
			clearModeLock();
			acceptedMode = mode;
			fetchServerInfo(true);
		} catch (err) {
			if (disposed) return;
			modeError = {
				title: MODE_LABELS[mode],
				detail: "Réponse non reçue. L'action peut avoir été exécutée ; vérifiez l'état du serveur avant de réessayer.",
				serverMessage: err instanceof Error ? err.message : ''
			};
		} finally {
			clearTimeout(timeout);
			if (modeController === controller) modeController = null;
			loadingMode = null;
		}
	}

	function clearModeLock() {
		try {
			sessionStorage.removeItem(MODE_LOCK_KEY);
			if (sessionStorage.getItem(MODE_LOCK_KEY) !== null) throw new Error('Storage unavailable');
		} catch {
			lockStorageAvailable = false;
		}
		modeLocked = false;
	}

	function rearmMode() {
		rearmOpen = false;
		if (disposed || loadingMode || auth.user?.role !== 'admin') return;
		clearModeLock();
	}

	/**
	 * Reads the uncertain-command lock out of a session storage and writes the
	 * probed value straight back, so a storage that silently drops writes is
	 * detected. Behaviour is the historical one: a storage that throws keeps the
	 * value read before the failure (`null` when the read itself failed) and is
	 * reported as unavailable.
	 * @param {Storage} storage
	 * @returns {{ locked: boolean, storageAvailable: boolean }}
	 */
	function restoreModeLock(storage) {
		let previous = null;
		try {
			previous = storage.getItem(MODE_LOCK_KEY);
			storage.setItem(MODE_LOCK_KEY, previous ?? '0');
			if (storage.getItem(MODE_LOCK_KEY) !== (previous ?? '0')) throw new Error('Storage unavailable');
			return { locked: previous === '1', storageAvailable: true };
		} catch {
			return { locked: previous === '1', storageAvailable: false };
		}
	}

	onMount(() => {
		const restored = restoreModeLock(sessionStorage);
		modeLocked = restored.locked;
		lockStorageAvailable = restored.storageAvailable;
		fetchServerInfo();
		const interval = setInterval(() => fetchServerInfo(), 10000);
		return () => {
			disposed = true;
			clearInterval(interval);
			modeController?.abort();
			for (const controller of Object.values(pending)) controller.abort();
		};
	});
</script>

<svelte:head>
	<title>Vue d'ensemble | ChiPanel</title>
</svelte:head>

<ConfirmDialog
	open={offConfirmOpen}
	title="Éteindre le serveur"
	message="Voulez-vous demander l'extinction du serveur ? Les joueurs peuvent être déconnectés."
	confirmLabel="Éteindre"
	onconfirm={confirmOff}
	oncancel={() => (offConfirmOpen = false)}
/>
<ConfirmDialog
	open={rearmOpen}
	title="Réactiver les commandes"
	message="Vérifiez l'état du serveur avant de continuer. La commande précédente peut encore être en cours ; la réactivation ne vérifie pas son résultat et une nouvelle commande peut se chevaucher avec elle."
	confirmLabel="Réactiver malgré le risque"
	onconfirm={rearmMode}
	oncancel={() => (rearmOpen = false)}
/>

<!-- One placeholder per history chart. It mirrors MetricsChart's card box (same
     header, same body padding, same plot height) so the swap to the real chart
     cannot move the grid below. -->
{#snippet historyPlaceholder(chartType, title)}
	<div class="card history-placeholder">
		<div class="card-header history-placeholder-header">
			<div class="history-placeholder-title">
				{#if chartType === 'players'}
					<Users size={18} />
				{:else if chartType === 'ram'}
					<HardDrive size={18} />
				{:else}
					<Gauge size={18} />
				{/if}
				<h3 class="card-title">{title}</h3>
			</div>
			<span class="badge" aria-hidden="true">n/a</span>
		</div>
		<div class="card-body history-placeholder-body">
			<div class="history-placeholder-state" style="min-height: {HISTORY_CHART_HEIGHT}px">
				{#if historyState === 'loading'}
					<p>Chargement de l'historique…</p>
				{:else}
					<p>Historique indisponible : le chargement a échoué.</p>
					<button
						class="btn btn-secondary btn-sm"
						type="button"
						onclick={retryHistory}
						aria-label="Réessayer le chargement de l'historique ({title})"
					>Réessayer</button>
				{/if}
			</div>
		</div>
	</div>
{/snippet}

<div class="page-stack">
	<!-- Top Main Header & Controls -->
	<PageHeader title="Vue d'ensemble" subtitle="Surveillez votre serveur et choisissez une action.">
		{#snippet badge()}
			<span class="mode-badge">{liveStateLabel}</span>
		{/snippet}
		<a href="/setup" class="btn btn-secondary header-action-btn" title="Lancer l'assistant de configuration">
			<Sparkles size={16} class="text-blue" />
			<span>Assistant</span>
		</a>
		<button class="btn btn-secondary header-action-btn" onclick={() => fetchServerInfo(true)} title="Actualiser les informations" type="button">
			<RotateCw size={16} />
			<span>Actualiser</span>
		</button>
	</PageHeader>

	<ServerHeroCard containerId={engineLabel} {uptimeSeconds} fresh={telemetryReceived} />
	<section class="situation-actions" aria-label="Actions du serveur">
		<div>
			<strong>Actions du serveur</strong>
			<p>La veille dépend de la configuration disponible.</p>
			{#if !isAdmin}<p>Ces actions sont réservées aux administrateurs.</p>{/if}
			{#if lockStorageAvailable === false}
				<p>Stockage de session inaccessible : en quittant cette page, le verrou d'une commande incertaine peut être perdu.</p>
			{/if}
			{#if modeLocked === true}
				<p>Une commande a été envoyée dans cet onglet. Son résultat ou sa fin ne sont pas garantis. Vérifiez l'état du serveur avant de réactiver les commandes.</p>
				{#if isAdmin}<button class="btn btn-secondary" type="button" disabled={loadingMode !== null} onclick={() => (rearmOpen = true)}>Réactiver les commandes</button>{/if}
			{/if}
		</div>
		<div class="mode-selector" role="group" aria-label="Mode du serveur">
			<button
				class="btn mode-btn mode-off {loadingMode === 'off' ? 'btn-loading' : ''}"
				onclick={() => requestMode('off')}
				disabled={!isAdmin || modeLocked !== false || loadingMode !== null}
				type="button"
			>
				<Power size={15} />
				<span>Éteindre</span>
			</button>

			<button
				class="btn mode-btn mode-on {loadingMode === 'on' ? 'btn-loading' : ''}"
				onclick={() => requestMode('on')}
				disabled={!isAdmin || modeLocked !== false || loadingMode !== null}
				type="button"
			>
				<Play size={15} />
				<span>Allumer</span>
			</button>

			<button
				class="btn mode-btn mode-hibernate {loadingMode === 'hibernate' ? 'btn-loading' : ''}"
				onclick={() => requestMode('hibernate')}
				disabled={!isAdmin || modeLocked !== false || loadingMode !== null}
				type="button"
			>
				<Moon size={15} />
				<span>Mettre en veille</span>
			</button>
		</div>

	</section>
	{#if acceptedMode}<p role="status">Dernière demande acceptée dans cette session : {MODE_REQUESTS[acceptedMode]}. L’état final reste à vérifier.</p>{/if}
	<div class="telemetry-status-band">
		{#if telemetryReceived}
			<p class="telemetry-note">Dernier relevé reçu. Son actualité n'est pas garantie par la liaison.</p>
		{:else}
			<Callout tone="warning" title="Télémétrie indisponible">
				{wsStore.connected ? 'En attente du premier relevé.' : 'Liaison interrompue ou en cours de connexion.'}
			</Callout>
		{/if}
	</div>
	<p class="sr-only" role="status">{historyAnnouncement}</p>

	{#if modeError}
		<Callout tone="danger" title={modeError.title}>
			{modeError.detail}
			{#if modeError.serverMessage}
				<span class="callout-server">Réponse du serveur : {modeError.serverMessage}</span>
			{/if}
			{#snippet action()}
				<button
					class="btn btn-ghost btn-icon btn-sm"
					onclick={() => (modeError = null)}
					aria-label="Masquer l'erreur"
					type="button"
				>
					<X size={14} />
				</button>
			{/snippet}
		</Callout>
	{/if}

	{#if engineError}
		<Callout tone="warning" title="Configuration du moteur illisible">
			{localizeServerError(engineError)}
		</Callout>
	{/if}

	<!-- 2. KPI Cards Row (5 Cards - Real Live Metrics) -->
	<TelemetryGauges fresh={telemetryReceived} />

	<!-- 3. Middle Section (3 Grid Columns - Bento Grid) -->
	<div class="middle-grid">
		<!-- Left Column: Joueurs en ligne (real history, uPlot) -->
		{#if historyState === 'ready'}<MetricsChart
			historyData={metricsHistory}
			title="Joueurs en ligne (historique)"
			chartType="players"
			height={HISTORY_CHART_HEIGHT}
		/>{:else}{@render historyPlaceholder('players', 'Joueurs en ligne (historique)')}{/if}

		<!-- Middle Column: Ressources Progress List -->
		<ResourceProgressList fresh={telemetryReceived} />

		<!-- Right Column: Événements Console RCON -->
		<RecentActivityFeed />
	</div>

	<!-- 4. Bottom Section (3 Grid Columns - Bento Grid) -->
	<div class="bottom-grid">
		{#if historyState === 'ready'}<MetricsChart
			historyData={metricsHistory}
			title="TPS (stabilité)"
			chartType="tps"
			height={HISTORY_CHART_HEIGHT}
		/>{:else}{@render historyPlaceholder('tps', 'TPS (stabilité)')}{/if}

		{#if historyState === 'ready'}<MetricsChart
			historyData={metricsHistory}
			title="Mémoire hôte (Mo)"
			chartType="ram"
			height={HISTORY_CHART_HEIGHT}
		/>{:else}{@render historyPlaceholder('ram', 'Mémoire hôte (Mo)')}{/if}

		<!-- Right Column: Versions Card -->
		<VersionsCard {engineType} {engineVersion} fresh={telemetryReceived} />
	</div>
</div>

<style>
	/*
	 * The status band always keeps the height of its tallest state (the warning
	 * Callout), so switching to the one-line note cannot push the grid down. The
	 * floor is the Callout's own box model, not an invented number: block padding,
	 * both 1px borders, two text lines at the global line-height, and the copy gap.
	 */
	.telemetry-status-band {
		display: flex;
		flex-direction: column;
		justify-content: center;
		min-height: calc(
			2 * var(--space-3) + 2px + 2 * var(--font-size-sm) * var(--line-height-normal) + var(--space-1)
		);
	}

	/* Header and body mirror MetricsChart's `.chart-card-header` / `.chart-card-body`
	   (global `.card-header` padding matches, `.card-body` padding is tightened). */
	.history-placeholder-title {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-width: 0;
		/* The icon inherits this muted tone; `.card-title` keeps its own colour. */
		color: var(--text-muted);
	}

	.history-placeholder-body {
		padding: var(--space-4);
	}

	.history-placeholder-state {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--space-3);
		text-align: center;
	}

	.history-placeholder p, .telemetry-note {
		color: var(--text-secondary);
		font-size: var(--font-size-sm);
	}
	.situation-actions {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: var(--space-4);
		padding: var(--space-4) var(--space-6);
		background: var(--bg-surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-card);
	}
	.situation-actions p {
		color: var(--text-secondary);
		font-size: var(--font-size-sm);
		margin-top: var(--space-1);
	}

	.mode-selector {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		padding: 3px;
		background: var(--bg-base);
		border: 1px solid var(--border);
		border-radius: var(--radius-btn);
		box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.3);
	}

	.mode-btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 32px;
		padding: 0 var(--space-3);
		background: transparent;
		color: var(--text-secondary);
		border: 1px solid transparent;
		border-radius: calc(var(--radius-btn) - 3px);
		font-size: var(--font-size-sm);
		font-weight: var(--font-weight-semibold);
		cursor: pointer;
		transition: transform var(--transition-fast), background-color var(--transition-fast), border-color var(--transition-fast), color var(--transition-fast);
	}

	.mode-btn:hover:not(:disabled) {
		color: var(--text-primary);
		background: rgba(255, 255, 255, 0.04);
	}

	.mode-btn:active:not(:disabled) {
		transform: scale(0.97);
	}

	.mode-badge {
		display: inline-flex;
		align-items: center;
		padding: 1px 8px;
		border-radius: var(--radius-badge);
		font-size: var(--font-size-xs);
		font-weight: var(--font-weight-semibold);
		border: 1px solid transparent;
		vertical-align: middle;
	}

	.header-action-btn {
		transition: transform var(--transition-fast), background-color var(--transition-fast), border-color var(--transition-fast), color var(--transition-fast);
	}

	.header-action-btn:active:not(:disabled) {
		transform: scale(0.97);
	}

	/* Persistent inline alerts */
	.callout-server {
		display: block;
		margin-top: var(--space-1);
		font-size: var(--font-size-xs);
		font-family: var(--font-mono);
		color: var(--text-muted);
		word-break: break-word;
	}

	/* Middle & Bottom Bento Grids */
	.middle-grid,
	.bottom-grid {
		display: grid;
		grid-auto-flow: dense;
		grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr) minmax(0, 1fr);
		gap: var(--space-6);
	}

	.middle-grid > :global(*),
	.bottom-grid > :global(*) {
		min-width: 0;
		height: 100%;
		display: flex;
		flex-direction: column;
	}

	.text-blue {
		color: var(--accent-blue-text);
	}

	@media (max-width: 1100px) {
		.middle-grid,
		.bottom-grid {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>

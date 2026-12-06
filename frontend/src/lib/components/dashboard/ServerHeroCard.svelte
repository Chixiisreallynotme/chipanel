<script>
	import { serverState, UNAVAILABLE } from './serverState.js';
	import { Copy, Check, Clock, Server } from '$lib/icons.js';

	let {
		containerId = null,
		/** Zero can mean an unavailable start time, not necessarily a stopped container. */
		uptimeSeconds = null,
		fresh = true
	} = $props();

	let copiedTag = $state(false);
	let copyError = $state('');
	let copySequence = 0;

	let srv = $derived(serverState(fresh));
	let playerPct = $derived(
		srv.onlinePlayers != null && srv.maxPlayers ? (srv.onlinePlayers / srv.maxPlayers) * 100 : 0
	);

	let ledState = $derived.by(() => {
		if (srv.containerRunning === true) return 'active';
		if (srv.containerRunning === false) return 'stopped';
		return null;
	});

	let formattedUptime = $derived.by(() => {
		if (uptimeSeconds == null || uptimeSeconds <= 0) return UNAVAILABLE;
		const days = Math.floor(uptimeSeconds / 86400);
		const hrs = Math.floor((uptimeSeconds % 86400) / 3600);
		const mins = Math.floor((uptimeSeconds % 3600) / 60);
		const secs = uptimeSeconds % 60;
		if (days > 0) return `${days}j ${hrs}h ${mins}m`;
		if (hrs > 0) return `${hrs}h ${mins}m`;
		return `${mins}m ${secs}s`;
	});

	async function copyToClipboard(text) {
		const sequence = ++copySequence;
		copiedTag = false;
		copyError = '';
		try {
			if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
			await navigator.clipboard.writeText(text);
			if (sequence !== copySequence) return;
			copiedTag = true;
			setTimeout(() => { if (sequence === copySequence) copiedTag = false; }, 2000);
		} catch {
			if (sequence === copySequence) copyError = 'Copie impossible. Sélectionnez le texte pour le copier.';
		}
	}
</script>

<div class="hardware-shell hero-banner-shell">
	<div class="hardware-core hero-banner-core">
		<div class="hero-banner-content">
			<div class="hero-left-section">
				<div class="server-avatar-badge">
					<Server size={24} />
					{#if ledState}
						<span
							class="hero-led telemetry-led telemetry-led-{ledState}"
							title="État du conteneur : {srv.containerRunning ? 'En cours' : 'Non actif'}"
						></span>
					{/if}
				</div>
				<div class="hero-server-meta">
					<div class="hero-title-row">
						<h2 class="hero-server-name">Serveur</h2>
						{#if containerId}
							<button
								class="copy-pill-badge"
								onclick={() => copyToClipboard(containerId)}
								title="Cliquer pour copier le moteur"
								type="button"
							>
								<span>{containerId}</span>
								{#if copiedTag}
									<Check size={12} class="text-green" />
								{:else}
									<Copy size={12} />
								{/if}
							</button>
						{/if}
					</div>
					{#if copyError}<span role="alert">{copyError}</span>{/if}
				</div>
			</div>

			<div class="hero-right-metrics">
				<!-- Online Players Metric -->
				<div class="hero-metric-box">
					<span class="hero-metric-label">Joueurs en ligne</span>
					<div class="hero-metric-val tabular-nums">
						{srv.onlinePlayers ?? UNAVAILABLE}
						<span class="val-slash">/</span>
						{srv.maxPlayers ?? UNAVAILABLE}
					</div>
					{#if srv.onlinePlayers != null && srv.maxPlayers != null && srv.maxPlayers > 0}
						<div class="hero-progress-track">
							<div
								class="hero-progress-fill"
								style="--pct: {playerPct}; transform: scaleX(calc(var(--pct) / 100));"
							></div>
						</div>
					{/if}
				</div>

				<!-- Real Uptime Metric -->
				<div class="hero-metric-box">
					<span class="hero-metric-label">Durée de fonctionnement (dernier relevé)</span>
					<div class="hero-metric-val-row tabular-nums">
						<Clock size={15} class="text-green" />
						<span class="hero-metric-val">{formattedUptime}</span>
					</div>
				</div>
			</div>
		</div>
	</div>
</div>

<style>
	.hero-banner-shell {
		width: 100%;
		background-color: rgba(255, 255, 255, 0.02);
		border: 1px solid var(--border-subtle);
		border-radius: var(--radius-card);
		padding: 6px;
		box-shadow: 0 4px 16px rgba(0, 0, 0, 0.3);
	}

	.hero-banner-core {
		position: relative;
		min-height: 110px;
		border-radius: calc(var(--radius-card) - 6px);
		background-color: var(--bg-surface);
		border: 1px solid rgba(255, 255, 255, 0.04);
		box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.09), 0 2px 8px rgba(0, 0, 0, 0.2);
		overflow: hidden;
		padding: var(--space-5) var(--space-6);
	}

	.hero-banner-content {
		position: relative;
		z-index: 2;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-6);
		flex-wrap: wrap;
	}

	.hero-left-section {
		display: flex;
		align-items: center;
		gap: var(--space-4);
	}

	.server-avatar-badge {
		position: relative;
		width: 48px;
		height: 48px;
		border-radius: var(--radius-input);
		background: var(--bg-base);
		border: 1px solid var(--border);
		box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
		color: var(--accent-green-text);
		display: flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
	}

	.hero-led {
		position: absolute;
		top: -2px;
		right: -2px;
		border: 2px solid var(--bg-surface);
	}

	.hero-server-meta {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.hero-title-row {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}

	.hero-server-name {
		font-size: 1.25rem;
		font-weight: var(--font-weight-bold);
		color: var(--text-primary);
		letter-spacing: -0.02em;
	}

	.copy-pill-badge {
		background: rgba(255, 255, 255, 0.04);
		border: 1px solid var(--border-subtle);
		border-radius: var(--radius-badge);
		padding: 2px 10px;
		font-size: var(--font-size-xs);
		font-family: var(--font-mono);
		font-variant-numeric: tabular-nums;
		color: var(--text-secondary);
		display: inline-flex;
		align-items: center;
		gap: 6px;
		cursor: pointer;
		transition: transform var(--transition-fast), background-color var(--transition-fast), border-color var(--transition-fast), color var(--transition-fast);
	}

	.copy-pill-badge:hover {
		background: rgba(255, 255, 255, 0.08);
		border-color: var(--border-focus);
		color: var(--text-primary);
	}

	.copy-pill-badge:active {
		transform: scale(0.97);
	}

	.hero-right-metrics {
		display: flex;
		align-items: center;
		gap: var(--space-8);
	}

	.hero-metric-box {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}

	.hero-metric-label {
		font-size: 0.6875rem;
		font-weight: var(--font-weight-semibold);
		color: var(--text-muted);
		letter-spacing: 0.05em;
	}

	.hero-metric-val {
		font-size: 1.125rem;
		font-weight: var(--font-weight-bold);
		color: var(--text-primary);
		font-family: var(--font-mono);
	}

	.val-slash {
		color: var(--text-muted);
		font-weight: var(--font-weight-normal);
		margin: 0 1px;
	}

	.hero-progress-track {
		width: 120px;
		height: 4px;
		background: var(--bg-base);
		border-radius: var(--radius-badge);
		overflow: hidden;
		border: 1px solid var(--border-subtle);
		margin-top: 2px;
	}

	.hero-progress-fill {
		height: 100%;
		width: 100%;
		background: var(--accent-green);
		border-radius: var(--radius-badge);
		transform-origin: left;
		transition: transform var(--transition-fast);
	}

	.hero-metric-val-row {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		font-family: var(--font-mono);
	}



	.text-green { color: var(--accent-green-text); }

	@media (max-width: 768px) {
		.hero-banner-content {
			flex-direction: column;
			align-items: flex-start;
		}

		.hero-right-metrics {
			width: 100%;
			justify-content: space-between;
		}
	}
</style>

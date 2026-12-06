# 04 — Sécurité et MCP

> **Périmètre :** auth, routes, RCON, container, fichiers, backups, webhooks, MCP.
> **Mode :** audit statique read-only ; `cargo audit`/build/tests non exécutés.
> **Chiffrage :** 3 critiques, 9 élevés, 15 moyens, 8 faibles/informatifs.

---

## 0. Verdict

Le socle cryptographique est globalement sain : Argon2id, tokens API 192 bits, HS256 avec expiration, garde anti-injection Quadlet, zip-slip, erreurs internes masquées. Les points faibles sont **l'autorisation** et la **frontière de confiance avec l'hôte** :

- des endpoints `AuthUser` exposent des secrets admin à un `viewer` ;
- le socket Podman + bus D-Bus + `systemd/private` = accès utilisateur hôte ;
- les archives/mondes sont vulnérables aux zip bombs, symlinks, TOCTOU ;
- l'upload mclo.gs envoie les logs **sans expurgation**.

---

## 1. Findings critiques

### C-01 — Clés S3 lisibles par un `viewer`

**Preuve :** `routes/backups.rs:199-205` (`AuthUser` sur `GET /api/backups/settings`) ; `server_backup.rs:28-45` (`S3BackupConfig { access_key, secret_key }` sérialisé) ; `:121-131` JSON en clair.

**Impact :** un viewer récupère les identifiants S3/MinIO ; accès/écrasement/suppression des backups, pivot.

**Correctif :**

1. `RequireAdmin`.
2. `SecretString` + `#[serde(skip_serializing)]` ; renvoyer `"***"`, préserver l'ancienne valeur si placeholder.
3. Credential systemd / fichier 0600.
4. Test viewer : aucune clé dans les réponses.

### C-02 — mclo.gs sans expurgation, fausse promesse

**Preuve :** `routes/logs.rs:46-56` — commentaire « without redacting sensitive data », envoi direct ; `LogViewer.svelte:289,323` promet l'anonymisation ; `docs/api-reference.md:235` et `docs/security.md:89-96` aussi.

**Impact :** IP joueurs, chemins hôtes, tokens, secrets de plugins partent sur un service public indexable.

**Correctif :**

1. `redact_logs()` : IPv4/IPv6, `chipanel_sec_`, `chipanel_mcp_`, JWT, `Authorization`, `RCON_PASSWORD`, URLs Discord, clés S3, chemins absolus, e-mails.
2. Tests avec corpus piégé ; refus si motif restant.
3. Sinon supprimer la fonctionnalité et corriger UI/doc.
4. Confirmation explicite avant envoi.

### C-03 — Socket Podman + bus D-Bus + `systemd/private`

**Preuve :** `chipanel.container.example:22` (`Network=host`), `:28-30` (`podman.sock:ro`, `bus:ro`, `systemd/private:ro`) ; `docs/security.md:102-109` affirme que `:ro` empêche l'escalade ; `docs/deployment-and-operations.md:42-47,88`.

**Impact :** un socket Unix `:ro` reste connectable et bidirectionnel ; le socket Podman permet de créer un conteneur qui monte `$HOME` ; le bus + systemd permet de lancer une unité utilisateur arbitraire. Toute RCE panel = compromission de l'utilisateur hôte.

**Correctif :**

1. Retirer socket/bus/`systemd/private`.
2. Helper étroit à verbes fixes : `start|stop|restart minecraft|lazymc`, `status`, `logs` avec allowlist.
3. Si socket conservé : documenter root-équivalent, utilisateur/hôte dédié, sans Internet.
4. Corriger la doc.
5. Monter `minecraft.container` en fichier unique, pas le répertoire systemd entier.

---

## 2. Findings élevés

| # | Finding | Preuve | Correctif |
| :-- | :--- | :--- | :--- |
| **H-01** | Webhooks : secrets lisibles par viewer + SSRF sans allowlist | `routes/webhooks.rs:26-32` ; `webhook.rs:16-26,85-91,141-161` | Admin-only, `SecretString`, https, refus loopback/privé/link-local, pin IP, no redirect. |
| **H-02** | Path traversal export S3 / `scope` backup | `routes/backups.rs:243` ; `server_backup.rs:179-200` | Sanitize filename/scope, canonicalize, enum `full|world_only|configs_only`. |
| **H-03** | Zip bombs / gzip bombs | `worlds.rs`, `server_backup.rs`, `modpacks.rs`, `player.rs` | `MAX_UNCOMPRESSED_BYTES`, `MAX_ENTRIES`, `take(limit)`, streaming. |
| **H-04** | Symlinks/TOCTOU sandbox fichiers | `files.rs:92-163,683-697` ; `worlds.rs:941-981` ; `server_backup.rs:467-482` | `cap-std`/`openat2` `RESOLVE_BENEATH|NO_SYMLINKS`, `O_NOFOLLOW`, pas de `canonicalize`+write. |
| **H-05** | Plugin update : URL arbitraire, suppression arbitraire, pas de hash | `routes/plugins.rs:541-563` ; `modrinth/client.rs:421-470` | Résolution serveur par `version_id`, SHA-512, sanitize old filename, https only. |
| **H-06** | Déploiement exposé sans TLS, CORS `*`, secrets en clair | `chipanel.container.example:22,32,36-39,46` ; `main.rs:108-124` | TLS reverse proxy, origines explicites, EnvironmentFile 0600, firewall. |
| **H-07** | Mot de passe admin généré loggé | `config.rs:81-89` | Fichier 0600 ou échec au démarrage, rotation au premier login. |
| **H-08** | JWT non révocable | `jwt.rs:12-30` ; `middleware.rs:114-161` | `token_version`/`jti`, vérifier l'utilisateur, logout réel, revalidation WS. |
| **H-09** | RBAC : viewer peut muter profils/audit, lire users/tokens/alertes | `routes/profiles.rs:46-115` ; `audit.rs:26-99` ; `auth.rs:261-310` ; `metrics.rs:138-144` | `RequireAdmin`/`RequireOperator`, matrice de tests. |
| **H-10** | Login DoS : username 2 Mo, lockout admin | `auth.rs:55-119,165-174` | Bornes 32/256, clé hashée, sémaphore Argon2, rate limit IP. |

---

## 3. Findings moyens

| # | Finding | Correctif |
| :-- | :--- | :--- |
| M-01 | `/api/metrics/prometheus` non authentifié | Token scrape ou loopback. |
| M-02 | Tokens API admin-global, sans scope | `Principal::ApiToken{id, scopes}`, audit `token_id`. |
| M-03 | JWT secret vide/court, pas de `jti`, logout no-op | Secret ≥32, validation HS256, `jti`, révocation. |
| M-04 | Oracle temporel d'existence de compte | Toujours un seul Argon2 (réel ou dummy). |
| M-05 | Mot de passe min 4, rôle inconnu → admin | Min 12 + HIBP, rejeter rôle inconnu, permissions réelles. |
| M-06 | Secrets JSON en clair, permissions par défaut | `0600`, `SecretString`, `Zeroizing`, credential systemd. |
| M-07 | Audit incomplet/forgeable, secrets dans les détails | Middleware central, hash chain, redaction, IP, admin-only. |
| M-08 | Injection `server.properties`/YAML | Valider seed, rejeter `\r\n\0`, allowlist `auth_type`, writer YAML. |
| M-09 | RCON mot de passe vide, clair, loggé, scheduler arbitraire | Refuser vide, loopback, hash des args, allowlist scheduler, audit. |
| M-10 | Token JWT en query `/ws`, pas d'Origin, pas de limite | Ticket WS court single-use, Origin, limite par user/IP. |
| M-11 | Aucun en-tête de sécurité | CSP, nosniff, Referrer-Policy, Permissions-Policy, HSTS. |
| M-12 | Lectures non bornées (audit/logs/diagnostics/worlds) | Streaming/tail borné, pagination, `spawn_blocking`. |
| M-13 | Supply chain : pas de hash/taille, images non épinglées | SHA-512/taille, hosts allowlist, `--locked`, digest + cosign, SBOM. |
| M-14 | Conteneur non durci, image Debian + OpenSSL | rustls/musl, `NoNewPrivileges`, `DropCapability`, `ReadOnly`, `PidsLimit`. |
| M-15 | Uploads/export bufferisés en mémoire | Streaming multipart, cap, hash incrémental, `Body::wrap_stream`. |
| M-16 | Confiance dans les logs pour l'identité joueur | UUID/MSMP, TTL file, confirmation, crash reports non fiables. |

### Faibles / informatifs

- L-01 : comparaison de hash non constant-time (`subtle`).
- L-02 : tokens écrits non atomiquement, `last_used_at` non persisté.
- L-03 : sanitizer sans contrôle CR/LF/NUL.
- L-04 : base non canonicalisée si absolue.
- L-05 : temp zip de monde non supprimé.
- L-06 : `window.open(data.url)` sans `noopener`/validation.
- L-07 : divergences doc/code (Argon2 params, token length, distroless, rôle bootstrap).
- L-08 : CSV injection dans l'export audit.
- L-09 : CORS wildcard / pas de TrustedHost.
- L-10 : `/api/auth/logout` no-op.

---

## 4. Threat model

### Actifs

Secrets panel (JWT, admin, S3, webhooks, tokens API), données joueurs (UUID, IP, inventaires), mondes/backups, Quadlet/lazymc, socket Podman, RCON/MSMP, audit, supply chain.

### Acteurs

Internet non authentifié ; viewer/operator/admin ou token volé ; auteur de modpack/plugin ; monde/backup compromis ; client Minecraft malveillant ; dépendance/CDN compromise ; utilisateur local hôte ; futur client LLM/MCP.

### Scénarios

| Scénario | Impact |
| :--- | :--- |
| Panel exposé sans TLS | Vol JWT/mot de passe, session hijack. |
| Mod/plugin malveillant | Symlinks, exfiltration, faux logs. |
| Monde compromis | Zip bomb, gzip bomb, OOM/disk full. |
| Logs piégés | Exécution de commandes en attente. |
| MCP compromis | Appels T2/T3 non désirés. |
| Supply chain | Jar/image malveillante. |
| Évasion conteneur | Contrôle utilisateur hôte. |

---

## 5. MCP sécurisé

**Décision : hors MVP.** Design si activé :

- Streamable HTTP `/mcp`, loopback/Tailscale, TLS.
- Tokens `chipanel_mcp_` séparés, `aud=mcp`, `exp ≤ 1 h`, `jti`, scopes, `client_id`.
- OAuth 2.1 + PKCE pour interactif ; client credentials pour machines ; RFC 8707.
- `Mcp-Session-Id` 128 bits, 15 min d'inactivité.
- Rate limit par token/outil/IP ; concurrence 4 ; timeout 10 s.

### Outils et risques

| Outil | Scope | Risque | Confirmation |
| :--- | :--- | :--- | :---: |
| `server_status`, `list_players`, `get_metrics`, `tail_logs`, `get_config`, `list_backups` | `mcp:read` | T0 | non |
| `set_gamerule`, `broadcast`, `create_backup` | `mcp:operate` | T1 | non |
| `start/stop/restart`, `kick`, `whitelist`, `set_property` | `mcp:operate` | T2 | **oui** |
| `restore_backup`, `install_plugin`, `update_modpack`, `update_engine` | `mcp:admin` | T3 | **oui + backup** |
| `send_rcon_command` | — | T3 | interdit v1 |
| `create_user`, `create_token`, shell, chemin arbitraire | — | T4 | **jamais** |

### Confirmation

1. `prepare_<action>` retourne un `confirmation_id` HMAC lié à `(tool, args_hash, principal, session, nonce, exp=60s)` + aperçu.
2. Approbation hors bande dans l'UI admin ; le client MCP ne peut pas s'auto-approuver.
3. `commit_<action>` vérifie signature, expiration, usage unique, hash d'args, principal, session ; consomme le nonce.
4. T3 refusé si serveur instable, joueurs connectés (sauf stop planifié), ou backup vérifié absent.

### OWASP MCP Top 10

| OWASP | Contrôle |
| :--- | :--- |
| MCP01 Token/secret | Tokens séparés, `aud`, `exp ≤ 1h`, hash au repos, redaction. |
| MCP02 Scope creep | Scopes fins, deny par défaut, `mcp:admin` interdit. |
| MCP03 Tool poisoning | Registre statique signé, hash au build, noms uniques, pas de discovery distant. |
| MCP04 Supply chain | `rmcp` exact, cargo-deny/vet/audit, SBOM, cosign. |
| MCP05 Command injection | Pas de shell/chemin, allowlist RCON + grammaire, UUID only. |
| MCP06 Prompt injection | Contenu non fiable, provenance, pas d'auto-chaînage, confirmation. |
| MCP07 AuthN/AuthZ | OAuth/PKCE, `aud`, Origin/Host, policy par outil. |
| MCP08 Audit | Audit complet, hash chain, SIEM, alertes. |
| MCP09 Shadow servers | Un seul serveur enregistré, inventaire, pas de stdio. |
| MCP10 Context over-sharing | Minimisation, scopes, redaction, pagination. |

---

## 6. Conteneur durci

```ini
[Container]
Image=localhost/chipanel@sha256:<digest>
Pull=never
ContainerName=chipanel
UserNS=keep-id
User=1000:1000
NoNewPrivileges=true
DropCapability=ALL
ReadOnly=true
Tmpfs=/tmp:rw,noexec,nosuid,size=64m
PodmanArgs=--pids-limit=256 --security-opt=seccomp=default --security-opt=no-new-privileges

[Service]
MemoryMax=150M
MemoryHigh=120M
TasksMax=256
```

- Retirer socket/bus/systemd/private ; helper à verbes fixes.
- Monter `minecraft.container` et `lazymc.toml` en fichiers uniques.
- `EnvironmentFile` 0600 ou `LoadCredential`.
- `:Z`/`:z` SELinux.
- `LogDriver=journald` avec rate limit.
- Vérifier la signature d'image au déploiement.

---

## 7. Checklist de tests

### AuthN/AuthZ

- [ ] Matrice route × rôle.
- [ ] Aucun handler sans `AuthUser` sauf liste publique.
- [ ] Token API read refusé sur admin.
- [ ] Viewer refusé sur profils/audit/users/tokens/backup settings/webhooks/alerts.
- [ ] JWT utilisateur supprimé → 401 ; rôle changé → nouveau rôle ; token_version.
- [ ] JWT secret court/vide → refus au démarrage.

### Fichiers/archives

- [ ] Traversal `..`, `%2e%2e`, `..\\`, absolu, NUL, Unicode.
- [ ] Symlink vers `users.json` → refus.
- [ ] TOCTOU parent → symlink → refus.
- [ ] Zip slip/zip bomb/gzip bomb → refus, RAM/disque bornés.
- [ ] Symlink loop → pas de stack overflow.

### SSRF

- [ ] `127.0.0.1`, `[::1]`, `169.254.169.254`, `10/8`, `192.168/16`, `file://`, `gopher://` → refus.
- [ ] Redirect 302 interne → refus.
- [ ] DNS rebinding → refus.
- [ ] Hash/taille Modrinth/CurseForge vérifiés.

### Injections/RCON

- [ ] `server.properties` : seed/prompt/custom_url avec `\n\r\0` → 400.
- [ ] YAML Geyser `auth_type` newline → 400.
- [ ] RCON commande avec `\n\r\0`/ > 1024 → refus.
- [ ] Scheduler hors allowlist → refus, audit.

### Secrets/logs

- [ ] Toutes les réponses viewer sans secret/access_key/password/token/webhook.
- [ ] Logs de démarrage sans mot de passe.
- [ ] Audit/stdout sans URL Discord, clé S3, JWT.
- [ ] mclo.gs corpus piégé → tout masqué.
- [ ] `chipanel.container`, `.env*`, `*.pem` absents de l'image.

### DoS/limites

- [ ] Body limit par route ; uploads streamés.
- [ ] Audit/logs/diagnostics/worlds bornés.
- [ ] WS limité par user/IP ; messages 64 Ko.
- [ ] Backup 10 Go sans OOM.

### Conteneur/supply chain

- [ ] `podman inspect` : pas de socket/bus/systemd/private.
- [ ] Image digest + signature.
- [ ] `cargo deny/audit/vet/geiger` verts ; SBOM.
- [ ] `.dockerignore` effectif.

### MCP

- [ ] Token MCP `aud`/`exp`/`jti`/scopes ; JWT/API token refusés.
- [ ] T2 sans confirmation → 403 ; confirmation rejouée/expirée → 403.
- [ ] Prompt injection logs/crash/world → aucune action.
- [ ] Tool poisoning/doublon → refus.
- [ ] Audit complet + redaction + rate limit.

---

## 8. Sources

- [OWASP MCP Top 10](https://owasp.org/projects/mcp-top-10)
- [NSA MCP Security](https://www.nsa.gov/Portals/75/documents/Cybersecurity/CSI_MCP_SECURITY.pdf)
- OWASP Top 10 2021, API Security Top 10 2023, ASVS 5.0, Password Storage Cheat Sheet.
- RFC 9106 (Argon2), RFC 7519 (JWT), RFC 8707 (resource indicators), OAuth 2.1.
- RustSec, cargo-deny/vet/geiger, cap-std, rustix `openat2`, secrecy, zeroize, subtle.
- Podman rootless, Docker socket security, SLSA, Sigstore/Cosign, CycloneDX.
- [MSMP](https://minecraft.wiki/w/Minecraft_Server_Management_Protocol), CVE-2025-49132.

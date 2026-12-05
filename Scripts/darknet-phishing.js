
/**
 * ============================================================
 * PR0MPTS | BITBURNER AUTOMATION
 * ============================================================
 *
 * Script:      darknet-phishing.js
 * Version:     0.4.0
 * Project:     Bitburner 100% Playbook
 * Module:      Operation Darknet
 *
 * PURPOSE
 * ------------------------------------------------------------
 * Manage continuous Darknet phishing operations through a
 * separate, lightweight worker script.
 *
 * VERSION HISTORY
 * ------------------------------------------------------------
 * v0.4.0
 * - Separated controller and phishing worker.
 * - Added automatic worker recovery and replacement.
 * - Supports changing Darknet connections.
 * - Reuses established ZeroLogon authentication sessions.
 * - Adds persistent authentication limits and history.
 * - Prevents duplicate controller instances.
 * - Synchronizes controller state to home.
 * - Preserves production gateway and authentication worker.
 *
 * v0.3.0
 * - Introduced continuous phishing and worker monitoring.
 *
 * v0.2.0
 * - Added phishing profitability measurements.
 *
 * v0.1.0
 * - Initial authentication and phishing experiment.
 *
 * DEPENDENCIES
 * ------------------------------------------------------------
 * darknet-phishing-worker.js v0.1.0
 * Darknet API access.
 * Execute controller on darkweb.
 *
 * CONFIGURATION
 * ------------------------------------------------------------
 * Default: read-only dry run.
 * --live: Enable deployment and authentication.
 *
 * Poll interval:             30 seconds
 * Maximum active workers:    1
 * New auth attempts/hour:    2
 * New auth attempts/day:     6
 * Minimum auth spacing:      30 minutes
 *
 * OPERATIONAL NOTES
 * ------------------------------------------------------------
 * - ZeroLogon authentication only.
 * - Does not retry failed authentication targets.
 * - Never kills an existing phishing worker.
 * - A migrating server does not trigger replacement
 *   while its worker remains running.
 * - A stopped or vanished worker can be replaced.
 * - No stasis links, cache opening or memory reallocation.
 * - Does not modify other production scripts.
 *
 * STATE
 * ------------------------------------------------------------
 * darknet-phishing-controller-state.txt
 *
 * USAGE
 * ------------------------------------------------------------
 * run darknet-phishing.js
 * run darknet-phishing.js --live
 * ============================================================
 */

/** @param {NS} ns */
export async function main(ns) {
    const VERSION = "0.4.0";

    const HOST = "darkweb";
    const WORKER = "darknet-phishing-worker.js";
    const MODEL = "ZeroLogon";

    const STATE_FILE =
        "darknet-phishing-controller-state.txt";

    const AUTH_JOURNAL =
        "darknet-auth-worker-state.txt";

    const INTERVAL = 30000;

    const HOUR = 60 * 60 * 1000;
    const DAY = 24 * HOUR;

    const MAX_AUTH_HOUR = 2;
    const MAX_AUTH_DAY = 6;
    const AUTH_SPACING = 30 * 60 * 1000;

    const LIVE = ns.args.includes("--live");

    function log(message) {
        ns.print(`[PHISHING CTRL] ${message}`);
        ns.tprint(`[PHISHING CTRL] ${message}`);
    }

    function now() {
        return Date.now();
    }

    function timestamp() {
        return new Date().toISOString();
    }

    if (ns.getHostname() !== HOST) {
        ns.tprint("ERROR: Run controller on darkweb.");
        return;
    }

    ns.disableLog("sleep");

    // --------------------------------------------------------
    // DUPLICATE CONTROLLER PROTECTION
    // --------------------------------------------------------

    const duplicates = ns.ps(HOST).filter(
        p =>
            p.filename === ns.getScriptName() &&
            p.pid !== ns.pid
    );

    if (duplicates.length > 0) {
        log("ERROR: Another phishing controller is running.");
        return;
    }

    // --------------------------------------------------------
    // DEPENDENCY VALIDATION
    // --------------------------------------------------------

    if (!ns.fileExists(WORKER, HOST)) {
        log(`ERROR: Missing dependency ${WORKER}`);
        log("Create and deploy the worker before starting.");
        return;
    }

    const workerRam = ns.getScriptRam(WORKER, HOST);

    if (!Number.isFinite(workerRam) || workerRam <= 0) {
        log("ERROR: Cannot determine worker RAM cost.");
        return;
    }

    // --------------------------------------------------------
    // PERSISTENT CONTROLLER STATE
    // --------------------------------------------------------

    let state = {
        version: VERSION,
        authAttempts: {},
        rateHistory: [],
        deployments: [],
        managedWorker: null,
    };

    try {
        const raw = ns.read(STATE_FILE);

        if (raw) {
            const parsed = JSON.parse(raw);

            if (
                !parsed ||
                typeof parsed !== "object" ||
                !parsed.authAttempts ||
                typeof parsed.authAttempts !== "object" ||
                !Array.isArray(parsed.rateHistory) ||
                !Array.isArray(parsed.deployments)
            ) {
                throw new Error("Invalid controller state");
            }

            state = parsed;
        }
    } catch (error) {
        log(`ERROR: Cannot load state: ${String(error)}`);
        log("Stopping to protect authentication history.");
        return;
    }

    // Read successful logins from the existing auth worker.
    // This journal is read-only for this controller.
    let knownSessions = new Set();

    function refreshKnownSessions() {
        const raw = ns.read(AUTH_JOURNAL);

        if (!raw) return;

        try {
            const journal = JSON.parse(raw);

            if (
                !journal.attempts ||
                typeof journal.attempts !== "object"
            ) {
                return;
            }

            knownSessions = new Set(
                Object.entries(journal.attempts)
                    .filter(
                        ([, value]) =>
                            value?.status === "verified-success"
                    )
                    .map(([hostname]) => hostname)
            );
        } catch {
            log("WARNING: Authentication journal unreadable.");
        }
    }

    refreshKnownSessions();

    async function save() {
        state.version = VERSION;
        state.updatedAt = timestamp();

        await ns.write(
            STATE_FILE,
            JSON.stringify(state, null, 2),
            "w"
        );

        try {
            const copied = await ns.scp(
                STATE_FILE,
                "home",
                HOST
            );

            if (!copied) {
                log("WARNING: Controller state sync failed.");
            }
        } catch (error) {
            log(`WARNING: State sync error: ${String(error)}`);
        }
    }

    function cleanHistory() {
        state.rateHistory = state.rateHistory.filter(
            entry =>
                Number.isFinite(entry.time) &&
                entry.time >= now() - DAY
        );
    }

    function countRecent(period) {
        return state.rateHistory.filter(
            entry => entry.time >= now() - period
        ).length;
    }

    function mayAuthenticate(host) {
        cleanHistory();

        if (
            Object.prototype.hasOwnProperty.call(
                state.authAttempts,
                host
            )
        ) {
            return false;
        }

        if (countRecent(HOUR) >= MAX_AUTH_HOUR) {
            return false;
        }

        if (countRecent(DAY) >= MAX_AUTH_DAY) {
            return false;
        }

        const lastAttempt = state.rateHistory.reduce(
            (latest, entry) => Math.max(latest, entry.time),
            0
        );

        return now() - lastAttempt >= AUTH_SPACING;
    }

    // --------------------------------------------------------
    // MANAGED WORKER MONITORING
    // --------------------------------------------------------

    async function workerRunning() {
        const managed = state.managedWorker;

        if (!managed) return false;

        try {
            return ns.isRunning(
                managed.pid,
                managed.host
            );
        } catch {
            return false;
        }
    }

    // --------------------------------------------------------
    // TARGET DISCOVERY
    // --------------------------------------------------------

    async function discover() {
        const connected = await ns.dnet.probe();

        if (!Array.isArray(connected)) {
            throw new Error("Unexpected probe response");
        }

        for (const host of connected) {
            try {
                const details =
                    await ns.dnet.getServerDetails(host);

                if (
                    details?.modelId !== MODEL ||
                    details.isOnline !== true ||
                    details.isConnectedToCurrentServer !== true
                ) {
                    continue;
                }

                const available =
                    ns.getServerMaxRam(host) -
                    ns.getServerUsedRam(host);

                if (available < workerRam) {
                    continue;
                }

                const processes = ns.ps(host);

                if (
                    processes.some(
                        p => p.filename === WORKER
                    )
                ) {
                    continue;
                }

                return { host, details };
            } catch {
                // Server may have moved or become unavailable.
            }
        }

        return null;
    }

    // --------------------------------------------------------
    // AUTHENTICATION
    // --------------------------------------------------------

    async function acquireSession(host, details) {
        // Already authenticated in this script instance.
        if (details.hasSession === true) {
            return true;
        }

        // Try to reuse previously verified access.
        const historicalSuccess =
            knownSessions.has(host) ||
            state.authAttempts[host]?.status ===
                "verified-success";

        if (historicalSuccess) {
            try {
                const response =
                    ns.dnet.connectToSession(host, "");

                if (response?.success === true) {
                    log(`SESSION RECONNECTED: ${host}`);
                    return true;
                }
            } catch {
                // Do not blindly retry a known password.
            }

            return false;
        }

        if (!mayAuthenticate(host)) {
            return false;
        }

        // Record before attempting authentication.
        const attemptTime = now();

        state.rateHistory.push({
            time: attemptTime,
            host,
        });

        state.authAttempts[host] = {
            timestamp: timestamp(),
            status: "attempt-started",
        };

        await save();

        log(`AUTHENTICATING: ${host}`);

        try {
            const response =
                await ns.dnet.authenticate(host, "");

            const after =
                await ns.dnet.getServerDetails(host);

            const success =
                response?.success === true &&
                response?.code === 200 &&
                after?.hasSession === true;

            state.authAttempts[host] = {
                timestamp: timestamp(),
                status: success
                    ? "verified-success"
                    : "not-verified",
                code: response?.code ?? null,
            };

            await save();

            if (success) {
                knownSessions.add(host);
                log(`ACCESS GRANTED: ${host}`);
            } else {
                log(`AUTH NOT VERIFIED: ${host}`);
            }

            return success;
        } catch (error) {
            state.authAttempts[host] = {
                timestamp: timestamp(),
                status: "error",
                error: String(error),
            };

            await save();

            log(`AUTH ERROR: ${String(error)}`);
            return false;
        }
    }

    // --------------------------------------------------------
    // WORKER DEPLOYMENT
    // --------------------------------------------------------

    async function deploy(host) {
        // Dynamic topology: do not attempt execution after
        // the direct connection disappears.
        const connected = await ns.dnet.probe();

        if (
            !Array.isArray(connected) ||
            !connected.includes(host)
        ) {
            log(`DEPLOYMENT SKIPPED: ${host} moved.`);
            return false;
        }

        const details =
            await ns.dnet.getServerDetails(host);

        if (
            details?.isOnline !== true ||
            details.isConnectedToCurrentServer !== true ||
            details.hasSession !== true
        ) {
            return false;
        }

        const available =
            ns.getServerMaxRam(host) -
            ns.getServerUsedRam(host);

        if (available < workerRam) {
            return false;
        }

        if (
            ns.ps(host).some(p => p.filename === WORKER)
        ) {
            return false;
        }

        const copied = await ns.scp(
            WORKER,
            host,
            HOST
        );

        if (!copied) {
            log(`COPY FAILED: ${host}`);
            return false;
        }

        const pid = ns.exec(
            WORKER,
            host,
            1
        );

        if (pid === 0) {
            log(`WORKER START FAILED: ${host}`);
            return false;
        }

        state.managedWorker = {
            host,
            pid,
            startedAt: timestamp(),
        };

        state.deployments.push({
            host,
            pid,
            timestamp: timestamp(),
        });

        if (state.deployments.length > 200) {
            state.deployments =
                state.deployments.slice(-200);
        }

        await save();

        log(`PHISHING ACTIVE: ${host} | PID ${pid}`);
        return true;
    }

    // --------------------------------------------------------
    // MAIN CONTROLLER
    // --------------------------------------------------------

    log("======================================");
    log(` DARKNET PHISHING CONTROLLER v${VERSION}`);
    log("======================================");
    log(`Mode: ${LIVE ? "LIVE" : "DRY RUN"}`);
    log(`Worker: ${WORKER}`);
    log(`Worker RAM: ${workerRam.toFixed(2)} GB`);
    log("Maximum managed workers: 1");
    log("Controller ready.");

    if (!LIVE) {
        try {
            const candidate = await discover();

            log(
                candidate
                    ? `Candidate: ${candidate.host}`
                    : "No eligible candidate currently visible."
            );
        } catch (error) {
            log(`Discovery error: ${String(error)}`);
        }

        log("Dry run complete.");
        return;
    }

    let scans = 0;

    while (true) {
        scans++;

        // Preserve a worker across connection migrations.
        if (await workerRunning()) {
            await ns.sleep(INTERVAL);
            continue;
        }

        // The previous worker is no longer running.
        if (state.managedWorker) {
            log(
                `WORKER LOST: ${state.managedWorker.host}`
            );

            state.managedWorker = null;
            await save();
        }

        refreshKnownSessions();

        let candidate;

        try {
            candidate = await discover();
        } catch (error) {
            log(`Discovery error: ${String(error)}`);
            await ns.sleep(INTERVAL);
            continue;
        }

        if (!candidate) {
            if (scans % 10 === 0) {
                log("Waiting for an eligible server.");
            }

            await ns.sleep(INTERVAL);
            continue;
        }

        const { host } = candidate;

        // Revalidate before interacting with the target.
        try {
            const connected = await ns.dnet.probe();

            if (
                !Array.isArray(connected) ||
                !connected.includes(host)
            ) {
                await ns.sleep(INTERVAL);
                continue;
            }

            const latest =
                await ns.dnet.getServerDetails(host);

            if (
                latest?.modelId !== MODEL ||
                latest.isOnline !== true ||
                latest.isConnectedToCurrentServer !== true
            ) {
                await ns.sleep(INTERVAL);
                continue;
            }

            const authenticated =
                await acquireSession(host, latest);

            if (authenticated) {
                await deploy(host);
            }
        } catch (error) {
            log(`Operation error: ${String(error)}`);
        }

        await ns.sleep(INTERVAL);
    }
}

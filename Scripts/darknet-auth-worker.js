
/**
 * ============================================================
 * PR0MPTS | BITBURNER AUTOMATION
 * ============================================================
 *
 * Script:      darknet-auth-worker.js
 * Version:     0.6.0
 * Project:     Bitburner 100% Playbook
 * Module:      Operation Darknet
 *
 * PURPOSE
 * ------------------------------------------------------------
 * Continuously discover and authenticate directly connected
 * ZeroLogon servers with conservative safety controls.
 *
 * VERSION HISTORY
 * ------------------------------------------------------------
 * v0.6.0
 * - Added continuous authentication capability (--max 0).
 * - Added hourly and daily authentication rate limits.
 * - Added controlled reauthentication after session loss.
 * - Added per-target cooldown and retry protections.
 * - Added persistent attempt history across restarts.
 * - Added journal synchronization to home.
 * - Improved tail-window and terminal logging.
 * - Preserved v0.5.0 journal compatibility.
 *
 * v0.5.0
 * - Added persistent monitoring and session tracking.
 * - Added activity journal and finite attempt limit.
 *
 * v0.4.0
 * - Verified autonomous ZeroLogon authentication.
 *
 * v0.3.0
 * - Added technical authentication inspection.
 *
 * v0.2.0
 * - Added read-only server inspection.
 *
 * v0.1.0
 * - Initial Darknet connectivity probe.
 *
 * DEPENDENCIES
 * ------------------------------------------------------------
 * Darknet API access.
 * Execute on darkweb.
 *
 * CONFIGURATION
 * ------------------------------------------------------------
 * --live          Enable actual authentication.
 * --max N         Maximum attempts this execution.
 *                 0 = continuous, subject to rate limits.
 * --interval N    Scan interval in milliseconds.
 *
 * DEFAULTS
 * ------------------------------------------------------------
 * Dry-run mode
 * 30000 ms scan interval
 * 3 maximum attempts
 * 3 attempts per rolling hour
 * 8 attempts per rolling day
 * 30 minute successful-target retry cooldown
 * 2 attempts per successful target per rolling day
 *
 * SAFETY
 * ------------------------------------------------------------
 * - ZeroLogon only.
 * - No password guessing.
 * - Maximum one authentication attempt per scan.
 * - Failed or uncertain attempts are never retried.
 * - Previous successful targets can be reauthenticated
 *   only if session is absent and cooldown has elapsed.
 * - No automatic network navigation.
 * - No reward collection or memory reallocation.
 * - Production gateway/controller are not modified.
 *
 * STATE
 * ------------------------------------------------------------
 * Local: darknet-auth-worker-state.txt
 * Copy:  home/darknet-auth-worker-state.txt
 *
 * USAGE
 * ------------------------------------------------------------
 * run darknet-auth-worker.js
 * run darknet-auth-worker.js --live --max 1
 * run darknet-auth-worker.js --live --max 3
 * run darknet-auth-worker.js --live --max 0
 * ============================================================
 */

/** @param {NS} ns */
export async function main(ns) {
    const VERSION = "0.6.0";
    const HOST = "darkweb";
    const MODEL = "ZeroLogon";
    const STATE_FILE = "darknet-auth-worker-state.txt";

    const HOUR = 60 * 60 * 1000;
    const DAY = 24 * HOUR;

    const HOURLY_LIMIT = 3;
    const DAILY_LIMIT = 8;
    const RETRY_COOLDOWN = 30 * 60 * 1000;
    const TARGET_DAILY_LIMIT = 2;
    const MAX_FAILURES_PER_RUN = 2;

    const LIVE = ns.args.includes("--live");

    function getNumberArg(flag, fallback, minimum) {
        const index = ns.args.indexOf(flag);

        if (index === -1) return fallback;

        if (index + 1 >= ns.args.length) {
            throw new Error(`Missing value for ${flag}`);
        }

        const value = Number(ns.args[index + 1]);

        if (!Number.isSafeInteger(value) || value < minimum) {
            throw new Error(
                `${flag} must be an integer >= ${minimum}`
            );
        }

        return value;
    }

    function log(message, terminal = false) {
        ns.print(message);

        if (terminal) {
            ns.tprint(message);
        }
    }

    const timestamp = () => new Date().toISOString();
    const currentTime = () => Date.now();

    if (ns.getHostname() !== HOST) {
        ns.tprint(`ERROR: Run on ${HOST}.`);
        return;
    }

    let interval;
    let maxAttempts;

    try {
        interval = getNumberArg("--interval", 30000, 5000);
        maxAttempts = getNumberArg("--max", 3, 0);
    } catch (error) {
        ns.tprint(`ERROR: ${String(error)}`);
        return;
    }

    // Prevent duplicate authentication workers.
    const duplicates = ns.ps(HOST).filter(
        p =>
            p.filename === ns.getScriptName() &&
            p.pid !== ns.pid
    );

    if (duplicates.length > 0) {
        ns.tprint("ERROR: Another auth worker is running.");
        return;
    }

    ns.disableLog("sleep");

    // Compatible with the v0.5.0 journal format.
    let journal = {
        version: VERSION,
        attempts: {},
        events: [],
    };

    try {
        const existing = ns.read(STATE_FILE);

        if (existing) {
            const parsed = JSON.parse(existing);

            if (
                !parsed ||
                typeof parsed !== "object" ||
                !parsed.attempts ||
                typeof parsed.attempts !== "object" ||
                Array.isArray(parsed.attempts) ||
                !Array.isArray(parsed.events)
            ) {
                throw new Error("Invalid journal structure");
            }

            journal = parsed;
        }
    } catch (error) {
        ns.tprint(`ERROR: Journal load failed: ${error}`);
        ns.tprint("Existing journal preserved.");
        ns.tprint("Authentication disabled; worker exiting.");
        return;
    }

    // Preserve historic events. Use a separate bounded
    // timeline for rate-limit accounting.
    if (!Array.isArray(journal.rateHistory)) {
        journal.rateHistory = [];
    }

    function save() {
        journal.version = VERSION;
        journal.updatedAt = timestamp();

        const saved = ns.write(
            STATE_FILE,
            JSON.stringify(journal, null, 2),
            "w"
        );

        return saved;
    }

    function syncHome() {
        try {
            const copied = ns.scp(
                STATE_FILE,
                "home",
                HOST
            );

            if (!copied) {
                log("WARNING: Journal sync to home failed.", true);
            }
        } catch (error) {
            log(
                `WARNING: Journal sync error: ${String(error)}`,
                true
            );
        }
    }

    function persist() {
        save();
        syncHome();
    }

    function event(type, target, extra = {}) {
        journal.events.push({
            timestamp: timestamp(),
            type,
            target,
            ...extra,
        });

        if (journal.events.length > 500) {
            journal.events =
                journal.events.slice(-500);
        }

        persist();
    }

    function cleanRateHistory() {
        const cutoff = currentTime() - DAY;

        journal.rateHistory =
            journal.rateHistory.filter(
                item =>
                    Number.isFinite(item.time) &&
                    item.time >= cutoff
            );
    }

    function countAttempts(windowMs, target = null) {
        const cutoff = currentTime() - windowMs;

        return journal.rateHistory.filter(
            item =>
                item.time >= cutoff &&
                (target === null || item.target === target)
        ).length;
    }

    function isEligible(details) {
        return (
            details &&
            details.modelId === MODEL &&
            details.isOnline === true &&
            details.isConnectedToCurrentServer === true &&
            details.hasSession === false
        );
    }

    function canAttempt(target) {
        if (countAttempts(HOUR) >= HOURLY_LIMIT) {
            return false;
        }

        if (countAttempts(DAY) >= DAILY_LIMIT) {
            return false;
        }

        if (
            countAttempts(DAY, target) >=
            TARGET_DAILY_LIMIT
        ) {
            return false;
        }

        const previous = Object.prototype.hasOwnProperty.call(
            journal.attempts,
            target
        ) ? journal.attempts[target] : null;

        if (!previous) {
            return true;
        }

        // Never retry failed, errored or uncertain attempts.
        if (previous.status !== "verified-success") {
            return false;
        }

        const previousTime = Date.parse(previous.timestamp);

        if (!Number.isFinite(previousTime)) {
            return false;
        }

        // A previous success is eligible only after cooldown.
        return (
            currentTime() - previousTime >= RETRY_COOLDOWN
        );
    }

    let scans = 0;
    let attemptsThisRun = 0;
    let successesThisRun = 0;
    let failuresThisRun = 0;

    let previousSessions = new Set();

    log("======================================", true);
    log(` PR0MPTS | DARKNET AUTH WORKER v${VERSION}`, true);
    log("======================================", true);
    log(`Mode: ${LIVE ? "LIVE" : "DRY RUN"}`, true);
    log(`Interval: ${interval} ms`, true);
    log(
        `Attempt limit: ${
            maxAttempts === 0 ? "Continuous" : maxAttempts
        }`,
        true
    );
    log(`Hourly limit: ${HOURLY_LIMIT}`, true);
    log(`Daily limit: ${DAILY_LIMIT}`, true);
    log(
        `Historical targets: ${
            Object.keys(journal.attempts).length
        }`,
        true
    );
    log("Worker started.", true);

    while (true) {
        scans++;

        let targets;

        try {
            targets = await ns.dnet.probe();

            if (!Array.isArray(targets)) {
                throw new Error("Invalid probe response");
            }
        } catch (error) {
            log(`PROBE ERROR: ${String(error)}`, true);
            await ns.sleep(interval);
            continue;
        }

        let eligibleCount = 0;
        let sessionCount = 0;

        const currentSessions = new Set();
        let attemptedThisScan = false;

        for (const target of targets) {
            let details;

            try {
                details = await ns.dnet.getServerDetails(target);
            } catch {
                continue;
            }

            if (
                !details ||
                details.modelId !== MODEL ||
                details.isOnline !== true ||
                details.isConnectedToCurrentServer !== true
            ) {
                continue;
            }

            eligibleCount++;

            if (details.hasSession === true) {
                currentSessions.add(target);
                sessionCount++;

                if (!previousSessions.has(target)) {
                    log(`SESSION OBSERVED: ${target}`, true);
                }

                continue;
            }

            if (!LIVE || attemptedThisScan) {
                continue;
            }

            if (
                maxAttempts !== 0 &&
                attemptsThisRun >= maxAttempts
            ) {
                continue;
            }

            if (
                failuresThisRun >= MAX_FAILURES_PER_RUN
            ) {
                continue;
            }

            cleanRateHistory();

            if (!canAttempt(target)) {
                continue;
            }

            // Dynamic topology: validate immediately before
            // attempting authentication.
            try {
                const reachable = await ns.dnet.probe();

                if (
                    !Array.isArray(reachable) ||
                    !reachable.includes(target)
                ) {
                    continue;
                }

                const latest =
                    await ns.dnet.getServerDetails(target);

                if (!isEligible(latest)) {
                    continue;
                }
            } catch {
                continue;
            }

            attemptedThisScan = true;
            attemptsThisRun++;

            // Record intent BEFORE authentication.
            // An interrupted attempt must never be
            // automatically repeated as if it never happened.
            const attemptTime = currentTime();

            journal.attempts[target] = {
                timestamp: new Date(attemptTime).toISOString(),
                model: MODEL,
                status: "attempt-started",
            };

            journal.rateHistory.push({
                time: attemptTime,
                target,
            });

            persist();

            log(
                `AUTH ATTEMPT ${attemptsThisRun}: ${target}`,
                true
            );

            try {
                const response =
                    await ns.dnet.authenticate(target, "");

                let sessionVerified = false;

                try {
                    const after =
                        await ns.dnet.getServerDetails(target);

                    sessionVerified =
                        after?.hasSession === true;
                } catch {
                    // Do not infer success from absent details.
                }

                const success =
                    response?.success === true &&
                    response?.code === 200 &&
                    sessionVerified;

                if (success) {
                    successesThisRun++;
                    currentSessions.add(target);
                    sessionCount++;

                    log(`ACCESS GRANTED: ${target}`, true);
                } else {
                    failuresThisRun++;

                    log(
                        `AUTHENTICATION NOT VERIFIED: ${target}`,
                        true
                    );
                }

                journal.attempts[target] = {
                    timestamp: timestamp(),
                    model: MODEL,
                    status: success
                        ? "verified-success"
                        : "not-verified",
                    responseCode: response?.code ?? null,
                    responseSuccess:
                        response?.success === true,
                    sessionVerified,
                };

                event(
                    success ? "auth-success" : "auth-not-verified",
                    target,
                    {
                        code: response?.code ?? null,
                        sessionVerified,
                    }
                );
            } catch (error) {
                failuresThisRun++;

                journal.attempts[target] = {
                    timestamp: timestamp(),
                    model: MODEL,
                    status: "error",
                    error: String(error),
                };

                event("auth-error", target, {
                    error: String(error),
                });

                log(
                    `AUTH ERROR: ${target}: ${String(error)}`,
                    true
                );
            }
        }

        for (const target of previousSessions) {
            if (!currentSessions.has(target)) {
                // The target may have migrated. Do not assume
                // its session expired merely because it vanished.
                log(
                    `SESSION NOT CURRENTLY VISIBLE: ${target}`,
                    true
                );
            }
        }

        previousSessions = currentSessions;

        cleanRateHistory();

        log(
            `[SCAN ${scans}] ` +
            `Connected=${targets.length} ` +
            `ZeroLogon=${eligibleCount} ` +
            `Sessions=${sessionCount} ` +
            `Attempts=${attemptsThisRun}` +
            `${maxAttempts === 0 ? "/continuous" : "/" + maxAttempts} ` +
            `Hourly=${countAttempts(HOUR)}/${HOURLY_LIMIT} ` +
            `Daily=${countAttempts(DAY)}/${DAILY_LIMIT} ` +
            `Success=${successesThisRun} ` +
            `Failed=${failuresThisRun}`
        );

        await ns.sleep(interval);
    }
}

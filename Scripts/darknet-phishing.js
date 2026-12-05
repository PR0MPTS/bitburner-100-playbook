
/**
 * ============================================================
 * PR0MPTS | BITBURNER AUTOMATION
 * ============================================================
 *
 * Script:      darknet-phishing.js
 * Version:     0.3.0
 * Project:     Bitburner 100% Playbook
 * Module:      Operation Darknet
 *
 * PURPOSE
 * ------------------------------------------------------------
 * Continuously operate a Darknet phishing worker.
 *
 * VERSION HISTORY
 * ------------------------------------------------------------
 * v0.3.0
 * - Continuous phishing instead of fixed attempts.
 * - Persistent launcher monitors worker deployment.
 * - Automatically finds and authenticates ZeroLogon targets.
 * - Redeploys if the managed worker stops.
 * - Records income, success rate and charisma experience.
 * - Periodically synchronizes reports to home.
 * - Limits authentication attempts and terminal logging.
 *
 * v0.2.0
 * - Measured phishing success and income.
 * - Verified 3 successes in 20 attempts.
 *
 * v0.1.0
 * - Initial authentication and deployment experiment.
 *
 * DEPENDENCIES
 * ------------------------------------------------------------
 * Darknet API access.
 * Launch on darkweb.
 *
 * CONFIGURATION
 * ------------------------------------------------------------
 * Default: one-shot dry run.
 * --live: start continuous launcher.
 * --worker: internal worker mode.
 *
 * SAFETY
 * ------------------------------------------------------------
 * - ZeroLogon authentication only.
 * - One worker, one thread.
 * - At most 3 authentication attempts per launcher run.
 * - No automatic retries against failed targets.
 * - No cache opening or resource reallocation.
 * - Does not modify production scripts.
 *
 * USAGE
 * ------------------------------------------------------------
 * run darknet-phishing.js
 * run darknet-phishing.js --live
 * ============================================================
 */

/** @param {NS} ns */
export async function main(ns) {
    const VERSION = "0.3.0";
    const MODEL = "ZeroLogon";
    const REPORT = "darknet-phishing-report.txt";

    const SCAN_INTERVAL = 60000;
    const REPORT_INTERVAL = 20;
    const MAX_AUTH_ATTEMPTS = 3;
    const ERROR_PAUSE = 60000;

    const workerMode = ns.args.includes("--worker");
    const live = ns.args.includes("--live");

    function log(message) {
        ns.print(`[PHISHING] ${message}`);
        ns.tprint(`[PHISHING] ${message}`);
    }

    function moneySource() {
        try {
            return Number(
                ns.getMoneySources().sinceStart.darknet ?? 0
            );
        } catch {
            return 0;
        }
    }

    // ========================================================
    // CONTINUOUS PHISHING WORKER
    // ========================================================

    if (workerMode) {
        const host = ns.getHostname();

        if (
            host === "home" ||
            host === "darkweb" ||
            !ns.dnet.isDarknetServer(host)
        ) {
            log("ERROR: Worker requires a Darknet server.");
            return;
        }

        const startedAt = Date.now();
        const startingIncome = moneySource();
        const startingCharisma = ns.getPlayer().exp.charisma;

        let attempts = 0;
        let successes = 0;
        let failures = 0;
        let consecutiveErrors = 0;

        const responseCodes = {};

        log(`v${VERSION} | Continuous worker on ${host}`);

        async function writeReport() {
            const elapsedSeconds =
                (Date.now() - startedAt) / 1000;

            const income = moneySource() - startingIncome;

            const report = {
                script: "darknet-phishing.js",
                version: VERSION,
                mode: "continuous",
                server: host,
                updatedAt: new Date().toISOString(),
                elapsedSeconds,
                attempts,
                successes,
                failures,
                successRate:
                    attempts > 0 ? successes / attempts : 0,
                responseCodes,
                darknetIncome: income,
                incomePerMinute:
                    elapsedSeconds > 0
                        ? income * 60 / elapsedSeconds
                        : 0,
                charismaExpGained:
                    ns.getPlayer().exp.charisma -
                    startingCharisma,
                note:
                    "Darknet income counter may include " +
                    "other concurrent Darknet activities.",
            };

            await ns.write(
                REPORT,
                JSON.stringify(report, null, 2),
                "w"
            );

            try {
                const copied = await ns.scp(
                    REPORT,
                    "home",
                    host
                );

                if (!copied) {
                    log("WARNING: Report sync failed.");
                }
            } catch (error) {
                log(`Report sync error: ${String(error)}`);
            }

            log(
                `STATUS | Attempts=${attempts} ` +
                `Success=${successes} ` +
                `Failed=${failures} ` +
                `Income=${ns.format.money(income)}`
            );
        }

        while (true) {
            let result;

            try {
                result = await ns.dnet.phishingAttack();
                consecutiveErrors = 0;
            } catch (error) {
                consecutiveErrors++;

                log(
                    `Phishing error (${consecutiveErrors}): ` +
                    String(error)
                );

                if (consecutiveErrors >= 3) {
                    log("Worker stopping after repeated errors.");
                    await writeReport();
                    return;
                }

                await ns.sleep(ERROR_PAUSE);
                continue;
            }

            attempts++;

            const code = String(result?.code ?? "unknown");

            responseCodes[code] =
                (responseCodes[code] ?? 0) + 1;

            if (result?.success === true) {
                successes++;

                log(
                    `SUCCESS | Attempt ${attempts} | ` +
                    `Code ${code}`
                );
            } else {
                failures++;

                if (result?.code !== 455) {
                    log(
                        `Unexpected response ${code}: ` +
                        `${result?.message ?? "unknown"}`
                    );

                    await writeReport();
                    return;
                }
            }

            if (attempts % REPORT_INTERVAL === 0) {
                await writeReport();
            }

            // phishingAttack already consumes time;
            // a short yield keeps the worker cooperative.
            await ns.sleep(100);
        }
    }

    // ========================================================
    // PERSISTENT LAUNCHER
    // ========================================================

    if (ns.getHostname() !== "darkweb") {
        log("ERROR: Launch from darkweb.");
        return;
    }

    const filename = ns.getScriptName();

    // Prevent duplicate phishing launchers.
    const launchers = ns.ps("darkweb").filter(
        p =>
            p.filename === filename &&
            p.pid !== ns.pid &&
            p.args.includes("--live")
    );

    if (launchers.length > 0) {
        log("ERROR: Another phishing launcher is active.");
        return;
    }

    log(
        `v${VERSION} | ${live ? "CONTINUOUS LIVE" : "DRY RUN"}`
    );

    const attemptedTargets = new Set();

    let authAttempts = 0;
    let managedHost = null;
    let managedPid = 0;
    let scanCount = 0;

    async function findTarget() {
        const connected = await ns.dnet.probe();

        if (!Array.isArray(connected)) {
            return null;
        }

        for (const host of connected) {
            if (attemptedTargets.has(host)) {
                continue;
            }

            // Avoid deploying a duplicate worker.
            try {
                const existing = ns.ps(host);

                if (
                    existing.some(
                        p =>
                            p.filename === filename &&
                            p.args.includes("--worker")
                    )
                ) {
                    continue;
                }
            } catch {
                continue;
            }

            try {
                const details =
                    await ns.dnet.getServerDetails(host);

                if (
                    details?.modelId !== MODEL ||
                    details.isOnline !== true ||
                    details.isConnectedToCurrentServer !== true ||
                    details.hasSession !== false
                ) {
                    continue;
                }

                const available =
                    ns.getServerMaxRam(host) -
                    ns.getServerUsedRam(host);

                const required = ns.getScriptRam(filename);

                if (available < required) {
                    continue;
                }

                return host;
            } catch {
                // Server may have migrated.
            }
        }

        return null;
    }

    if (!live) {
        try {
            const candidate = await findTarget();

            log(
                candidate
                    ? `Candidate: ${candidate}`
                    : "No suitable target currently available."
            );

            log("Dry run complete.");
        } catch (error) {
            log(`Probe error: ${String(error)}`);
        }

        return;
    }

    log("Continuous phishing launcher started.");
    log(`Maximum authentication attempts: ${MAX_AUTH_ATTEMPTS}`);

    while (true) {
        scanCount++;

        // Keep an existing worker running.
        if (managedPid !== 0 && managedHost !== null) {
            let running = false;

            try {
                running = ns.isRunning(
                    managedPid,
                    managedHost
                );
            } catch {
                running = false;
            }

            if (running) {
                await ns.sleep(SCAN_INTERVAL);
                continue;
            }

            log(`Managed worker stopped: ${managedHost}`);

            managedPid = 0;
            managedHost = null;
        }

        if (authAttempts >= MAX_AUTH_ATTEMPTS) {
            if (scanCount % 10 === 0) {
                log(
                    "Authentication attempt limit reached; " +
                    "monitoring only."
                );
            }

            await ns.sleep(SCAN_INTERVAL);
            continue;
        }

        let target;

        try {
            target = await findTarget();
        } catch (error) {
            log(`Discovery error: ${String(error)}`);

            await ns.sleep(SCAN_INTERVAL);
            continue;
        }

        if (!target) {
            if (scanCount % 10 === 0) {
                log("Waiting for eligible ZeroLogon target.");
            }

            await ns.sleep(SCAN_INTERVAL);
            continue;
        }

        // Revalidate immediately before authentication.
        try {
            const reachable = await ns.dnet.probe();

            const details =
                await ns.dnet.getServerDetails(target);

            if (
                !Array.isArray(reachable) ||
                !reachable.includes(target) ||
                details?.modelId !== MODEL ||
                details.isOnline !== true ||
                details.isConnectedToCurrentServer !== true ||
                details.hasSession !== false
            ) {
                await ns.sleep(SCAN_INTERVAL);
                continue;
            }
        } catch {
            await ns.sleep(SCAN_INTERVAL);
            continue;
        }

        attemptedTargets.add(target);
        authAttempts++;

        log(
            `AUTH ${authAttempts}/${MAX_AUTH_ATTEMPTS}: ${target}`
        );

        let authenticated = false;

        try {
            const auth =
                await ns.dnet.authenticate(target, "");

            authenticated =
                auth?.success === true &&
                auth?.code === 200;
        } catch (error) {
            log(`Authentication error: ${String(error)}`);
        }

        if (!authenticated) {
            log(`Authentication unsuccessful: ${target}`);

            await ns.sleep(SCAN_INTERVAL);
            continue;
        }

        log(`Authenticated: ${target}`);

        try {
            const copied = await ns.scp(
                filename,
                target,
                "darkweb"
            );

            if (!copied) {
                log(`Deployment copy failed: ${target}`);
                await ns.sleep(SCAN_INTERVAL);
                continue;
            }

            const pid = ns.exec(
                filename,
                target,
                1,
                "--worker"
            );

            if (pid === 0) {
                log(`Worker launch failed: ${target}`);
                await ns.sleep(SCAN_INTERVAL);
                continue;
            }

            managedHost = target;
            managedPid = pid;

            log(
                `PHISHING ACTIVE | ${target} | PID ${pid}`
            );
        } catch (error) {
            log(`Deployment error: ${String(error)}`);
        }

        await ns.sleep(SCAN_INTERVAL);
    }
}

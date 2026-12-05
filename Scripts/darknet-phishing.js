
/**
 * ============================================================
 * PR0MPTS | BITBURNER AUTOMATION
 * ============================================================
 *
 * Script:      darknet-phishing.js
 * Version:     0.1.0
 * Project:     Bitburner 100% Playbook
 * Module:      Operation Darknet
 *
 * PURPOSE
 * ------------------------------------------------------------
 * Authenticate one ZeroLogon target and deploy a temporary
 * phishing worker to measure potential Darknet income.
 *
 * VERSION HISTORY
 * ------------------------------------------------------------
 * v0.1.0 - Initial controlled phishing experiment.
 *
 * DEPENDENCIES
 * ------------------------------------------------------------
 * Darknet access; execution starts on darkweb.
 *
 * CONFIGURATION
 * ------------------------------------------------------------
 * Default: dry run.
 * --live: authenticate and deploy.
 * --worker: internal execution mode.
 *
 * OPERATIONAL NOTES
 * ------------------------------------------------------------
 * - Maximum one authentication attempt per launch.
 * - Maximum three phishing attempts.
 * - One thread; no automatic expansion.
 * - Does not modify existing production scripts.
 *
 * USAGE
 * ------------------------------------------------------------
 * run darknet-phishing.js
 * run darknet-phishing.js --live
 * ============================================================
 */

/** @param {NS} ns */
export async function main(ns) {
    const VERSION = "0.1.0";
    const CYCLES = 3;
    const REPORT = "darknet-phishing-report.txt";

    function log(message) {
        ns.tprint(`[PHISHING] ${message}`);
    }

    // Worker mode: runs directly on the target server.
    if (ns.args.includes("--worker")) {
        const host = ns.getHostname();

        log(`v${VERSION} | Worker on ${host}`);

        const startingMoney = ns.getPlayer().money;
        let successes = 0;
        let failures = 0;

        for (let i = 1; i <= CYCLES; i++) {
            try {
                const result = await ns.dnet.phishingAttack();

                if (result?.success === true) {
                    successes++;
                } else {
                    failures++;
                }

                log(
                    `Attempt ${i}/${CYCLES}: ` +
                    `success=${result?.success === true} ` +
                    `code=${result?.code ?? "unknown"}`
                );
            } catch (error) {
                failures++;
                log(`Attempt ${i} error: ${String(error)}`);
                break;
            }
        }

        const moneyDelta =
            ns.getPlayer().money - startingMoney;

        const summary = {
            version: VERSION,
            timestamp: new Date().toISOString(),
            server: host,
            attempts: successes + failures,
            successes,
            failures,
            observedMoneyChange: moneyDelta,
            note: "Money delta includes other income and spending.",
        };

        await ns.write(
            REPORT,
            JSON.stringify(summary, null, 2),
            "w"
        );

        try {
            const copied = await ns.scp(REPORT, "home", host);
            log(`Report copied to home: ${copied}`);
        } catch (error) {
            log(`Report sync failed: ${String(error)}`);
        }

        log(
            `Finished: ${successes} successes, ` +
            `${failures} failures.`
        );

        log(`Observed money change: ${ns.format.number(moneyDelta)}`);
        return;
    }

    // Launcher mode.
    if (ns.getHostname() !== "darkweb") {
        log("ERROR: Launch this script on darkweb.");
        return;
    }

    const live = ns.args.includes("--live");

    log(`v${VERSION} | ${live ? "LIVE" : "DRY RUN"}`);

    let connections;

    try {
        connections = await ns.dnet.probe();
    } catch (error) {
        log(`Probe failed: ${String(error)}`);
        return;
    }

    if (!Array.isArray(connections)) {
        log("Unexpected probe response.");
        return;
    }

    let target = null;

    for (const host of connections) {
        try {
            const details = await ns.dnet.getServerDetails(host);

            if (
                details?.modelId === "ZeroLogon" &&
                details.isOnline === true &&
                details.isConnectedToCurrentServer === true &&
                details.hasSession === false
            ) {
                target = host;
                break;
            }
        } catch {
            // Skip unavailable servers.
        }
    }

    if (!target) {
        log("No eligible ZeroLogon server currently connected.");
        return;
    }

    log(`Selected target: ${target}`);

    const ramRequired = ns.getScriptRam(ns.getScriptName());

    if (ns.getServerMaxRam(target) -
        ns.getServerUsedRam(target) < ramRequired) {
        log("Target has insufficient available RAM.");
        return;
    }

    if (!live) {
        log("Dry run complete. No authentication attempted.");
        return;
    }

    // Recheck connectivity immediately before authentication.
    const reachable = await ns.dnet.probe();
    const latest = await ns.dnet.getServerDetails(target);

    if (
        !Array.isArray(reachable) ||
        !reachable.includes(target) ||
        latest?.modelId !== "ZeroLogon" ||
        latest.isOnline !== true ||
        latest.isConnectedToCurrentServer !== true ||
        latest.hasSession !== false
    ) {
        log("Target changed. Aborting safely.");
        return;
    }

    log(`Authenticating: ${target}`);

    let response;

    try {
        response = await ns.dnet.authenticate(target, "");
    } catch (error) {
        log(`Authentication error: ${String(error)}`);
        return;
    }

    if (
        response?.success !== true ||
        response?.code !== 200
    ) {
        log(`Authentication failed: ${JSON.stringify(response)}`);
        return;
    }

    log("Authentication successful.");

    // The same authenticated launcher deploys the worker.
    const filename = ns.getScriptName();

    try {
        const copied = await ns.scp(
            filename,
            target,
            "darkweb"
        );

        if (!copied) {
            log("Script copy failed.");
            return;
        }

        const pid = ns.exec(
            filename,
            target,
            1,
            "--worker"
        );

        if (pid === 0) {
            log("Worker launch failed.");
            return;
        }

        log(`Worker launched on ${target}, PID ${pid}.`);
        log("Three phishing attempts authorized.");
        log(`Report destination: home/${REPORT}`);
    } catch (error) {
        log(`Deployment error: ${String(error)}`);
    }
}


/**
 * ============================================================
 * PR0MPTS | BITBURNER AUTOMATION
 * ============================================================
 *
 * Script:      darknet-phishing.js
 * Version:     0.2.0
 * Project:     Bitburner 100% Playbook
 * Module:      Operation Darknet
 *
 * PURPOSE
 * ------------------------------------------------------------
 * Measure Darknet phishing profitability and charisma gains.
 *
 * VERSION HISTORY
 * ------------------------------------------------------------
 * v0.2.0
 * - Configurable phishing attempt count.
 * - Track success rate and response codes.
 * - Measure Darknet-specific income.
 * - Measure charisma experience gains.
 * - Detect new cache files without opening them.
 * - Report elapsed time and income per minute.
 * - Stop on unexpected errors or response codes.
 *
 * v0.1.0
 * - Initial ZeroLogon authentication and deployment.
 * - First test: 0/3 successful, response code 455.
 *
 * DEPENDENCIES
 * ------------------------------------------------------------
 * Darknet API access.
 * Launch on darkweb.
 *
 * CONFIGURATION
 * ------------------------------------------------------------
 * Default: dry run.
 * --live: Execute the experiment.
 * --attempts N: Number of attempts (default 20, max 50).
 * --worker: Internal worker mode.
 *
 * OPERATIONAL NOTES
 * ------------------------------------------------------------
 * - ZeroLogon only.
 * - One authentication attempt per launch.
 * - One phishing thread.
 * - Does not open caches.
 * - Does not modify existing automation.
 * - Reports are written to home.
 *
 * USAGE
 * ------------------------------------------------------------
 * run darknet-phishing.js
 * run darknet-phishing.js --live --attempts 20
 * ============================================================
 */

/** @param {NS} ns */
export async function main(ns) {
    const VERSION = "0.2.0";
    const REPORT = "darknet-phishing-report.txt";
    const MODEL = "ZeroLogon";

    const workerMode = ns.args.includes("--worker");
    const live = ns.args.includes("--live");

    function log(message) {
        ns.tprint(`[PHISHING] ${message}`);
    }

    function readAttempts() {
        const index = ns.args.indexOf("--attempts");

        if (index < 0) return 20;

        const value = Number(ns.args[index + 1]);

        if (
            !Number.isSafeInteger(value) ||
            value < 1 ||
            value > 50
        ) {
            throw new Error(
                "--attempts must be an integer from 1 to 50"
            );
        }

        return value;
    }

    let attempts;

    try {
        attempts = readAttempts();
    } catch (error) {
        log(`ERROR: ${String(error)}`);
        return;
    }

    function snapshot() {
        const player = ns.getPlayer();
        const moneySources = ns.getMoneySources();

        return {
            money: player.money,
            charismaExp: player.exp.charisma,
            darknetIncome:
                moneySources.sinceStart.darknet,
        };
    }

    // ========================================================
    // WORKER MODE
    // ========================================================

    if (workerMode) {
        const host = ns.getHostname();

        if (
            host === "home" ||
            host === "darkweb" ||
            !ns.dnet.isDarknetServer(host)
        ) {
            log("ERROR: Worker must run on a Darknet server.");
            return;
        }

        log(`v${VERSION} | Worker: ${host}`);
        log(`Planned attempts: ${attempts}`);

        const startedAt = Date.now();
        const before = snapshot();

        const initialCaches = new Set(
            ns.ls(host, ".cache")
        );

        let successful = 0;
        let failed = 0;
        let aborted = false;

        const responseCodes = {};

        for (let i = 1; i <= attempts; i++) {
            let result;

            try {
                result = await ns.dnet.phishingAttack();
            } catch (error) {
                log(`ERROR on attempt ${i}: ${String(error)}`);
                aborted = true;
                break;
            }

            const code = String(
                result?.code ?? "unknown"
            );

            responseCodes[code] =
                (responseCodes[code] ?? 0) + 1;

            if (result?.success === true) {
                successful++;
            } else {
                failed++;
            }

            // 455 is our previously observed normal
            // phishing failure.
            // Abort on unfamiliar failures.
            if (
                result?.success !== true &&
                result?.code !== 455
            ) {
                log(
                    `Unexpected response ${code}: ` +
                    `${result?.message ?? "unknown"}`
                );

                aborted = true;
                break;
            }

            log(
                `Attempt ${i}/${attempts}: ` +
                `${result?.success ? "SUCCESS" : "FAILED"} ` +
                `(code ${code})`
            );
        }

        const after = snapshot();
        const finishedAt = Date.now();

        const elapsedSeconds =
            (finishedAt - startedAt) / 1000;

        const completed = successful + failed;

        const darknetIncome =
            after.darknetIncome - before.darknetIncome;

        const charismaExpGained =
            after.charismaExp - before.charismaExp;

        const finalCaches = ns.ls(host, ".cache");

        const newCaches = finalCaches.filter(
            name => !initialCaches.has(name)
        );

        const incomePerMinute =
            elapsedSeconds > 0
                ? darknetIncome * 60 / elapsedSeconds
                : 0;

        const report = {
            script: "darknet-phishing.js",
            version: VERSION,
            server: host,
            timestamp: new Date().toISOString(),
            plannedAttempts: attempts,
            completedAttempts: completed,
            successful,
            failed,
            aborted,
            successRate:
                completed > 0
                    ? successful / completed
                    : 0,
            responseCodes,
            elapsedSeconds,
            darknetIncome,
            incomePerMinute,
            charismaExpGained,
            newCacheCount: newCaches.length,
            observedTotalCashChange:
                after.money - before.money,
            measurementNote:
                "Darknet income is measured using " +
                "the game's darknet money-source counter. " +
                "Other simultaneous Darknet activities " +
                "may contribute. Total cash change is " +
                "not attributed to phishing.",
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

            log(`Report copied to home: ${copied}`);
        } catch (error) {
            log(`Report copy error: ${String(error)}`);
        }

        log("--------------------------------------");
        log(`Completed: ${completed}/${attempts}`);
        log(`Successful: ${successful}`);
        log(`Failed: ${failed}`);
        log(
            `Success rate: ${
                (report.successRate * 100).toFixed(1)
            }%`
        );
        log(
            `Darknet income: ${ns.format.money(darknetIncome)}`
        );
        log(
            `Income/min: ${ns.format.money(incomePerMinute)}`
        );
        log(
            `Charisma EXP gained: ${
                ns.format.number(charismaExpGained)
            }`
        );
        log(`New caches observed: ${newCaches.length}`);
        log(`Elapsed: ${elapsedSeconds.toFixed(1)} seconds`);
        log("--------------------------------------");

        return;
    }

    // ========================================================
    // LAUNCHER MODE
    // ========================================================

    if (ns.getHostname() !== "darkweb") {
        log("ERROR: Launch this script on darkweb.");
        return;
    }

    log(`v${VERSION} | ${live ? "LIVE" : "DRY RUN"}`);

    let connections;

    try {
        connections = await ns.dnet.probe();

        if (!Array.isArray(connections)) {
            throw new Error("Invalid probe response");
        }
    } catch (error) {
        log(`Probe failed: ${String(error)}`);
        return;
    }

    let target = null;

    for (const host of connections) {
        try {
            const details =
                await ns.dnet.getServerDetails(host);

            if (
                details?.modelId === MODEL &&
                details.isOnline === true &&
                details.isConnectedToCurrentServer === true &&
                details.hasSession === false
            ) {
                const availableRam =
                    ns.getServerMaxRam(host) -
                    ns.getServerUsedRam(host);

                const requiredRam =
                    ns.getScriptRam(ns.getScriptName());

                if (availableRam >= requiredRam) {
                    target = host;
                    break;
                }
            }
        } catch {
            // Ignore inaccessible or migrating servers.
        }
    }

    if (!target) {
        log("No eligible ZeroLogon target with enough RAM.");
        return;
    }

    log(`Selected target: ${target}`);
    log(`Planned phishing attempts: ${attempts}`);

    if (!live) {
        log("Dry run complete. No actions taken.");
        return;
    }

    // Revalidate network topology before authenticating.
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
            log("Target changed. Aborting.");
            return;
        }
    } catch (error) {
        log(`Revalidation failed: ${String(error)}`);
        return;
    }

    let auth;

    try {
        log(`Authenticating: ${target}`);

        auth = await ns.dnet.authenticate(
            target,
            ""
        );
    } catch (error) {
        log(`Authentication error: ${String(error)}`);
        return;
    }

    if (
        auth?.success !== true ||
        auth?.code !== 200
    ) {
        log(`Authentication unsuccessful: ${JSON.stringify(auth)}`);
        return;
    }

    log("Authentication successful.");

    const filename = ns.getScriptName();

    try {
        const copied = await ns.scp(
            filename,
            target,
            "darkweb"
        );

        if (!copied) {
            log("ERROR: Worker copy failed.");
            return;
        }

        const pid = ns.exec(
            filename,
            target,
            1,
            "--worker",
            "--attempts",
            attempts
        );

        if (pid === 0) {
            log("ERROR: Worker could not start.");
            return;
        }

        log(`Worker launched on ${target}, PID ${pid}.`);
        log(`Experiment: ${attempts} phishing attempts.`);
        log(`Report: home/${REPORT}`);
    } catch (error) {
        log(`Deployment error: ${String(error)}`);
    }
}

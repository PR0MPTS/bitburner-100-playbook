
/**
 * ============================================================
 * PR0MPTS | BITBURNER AUTOMATION
 * ============================================================
 *
 * Script:      darknet-phishing-worker.js
 * Version:     0.1.0
 * Project:     Bitburner 100% Playbook
 * Module:      Operation Darknet
 *
 * PURPOSE
 * ------------------------------------------------------------
 * Continuously perform phishing attacks on a Darknet server
 * and report operational statistics to home.
 *
 * VERSION HISTORY
 * ------------------------------------------------------------
 * v0.1.0
 * - Initial dedicated phishing worker.
 * - Continuous phishing execution.
 * - Track successful and failed attempts.
 * - Track Darknet income and charisma experience.
 * - Record response codes.
 * - Periodically synchronize reports to home.
 * - Handle transient errors with a recovery delay.
 * - Stop after repeated unexpected errors.
 *
 * DEPENDENCIES
 * ------------------------------------------------------------
 * darknet-phishing.js v0.4.0
 *
 * DEPLOYMENT
 * ------------------------------------------------------------
 * Automatically deployed by darknet-phishing.js.
 * Must run on a Darknet server.
 *
 * CONFIGURATION
 * ------------------------------------------------------------
 * Report every 20 phishing attempts.
 * Report at least every 60 seconds between attempts.
 * Pause 30 seconds after a transient API exception.
 * Stop after 3 consecutive exceptions.
 *
 * OPERATIONAL NOTES
 * ------------------------------------------------------------
 * - Runs continuously until stopped or host is lost.
 * - Ordinary phishing failure (455) is expected.
 * - Does not authenticate or navigate.
 * - Does not open reward caches.
 * - Does not perform memory reallocation.
 * - Does not deploy additional scripts.
 * - Does not modify production infrastructure.
 *
 * USAGE
 * ------------------------------------------------------------
 * Managed automatically by darknet-phishing.js.
 * ============================================================
 */

/** @param {NS} ns */
export async function main(ns) {
    const VERSION = "0.1.0";

    const REPORT_FILE = "darknet-phishing-report.txt";

    const REPORT_EVERY = 20;
    const REPORT_INTERVAL = 60000;

    const ERROR_DELAY = 30000;
    const MAX_CONSECUTIVE_ERRORS = 3;

    const host = ns.getHostname();

    function log(message, terminal = false) {
        ns.print(`[PHISHING WORKER] ${message}`);

        if (terminal) {
            ns.tprint(`[PHISHING WORKER] ${message}`);
        }
    }

    function getSnapshot() {
        const player = ns.getPlayer();

        const sources = ns.getMoneySources();

        return {
            money: player.money,
            charismaExp: player.exp.charisma,
            darknetIncome: Number(
                sources.sinceStart.darknet ?? 0
            ),
        };
    }

    // ========================================================
    // ENVIRONMENT VALIDATION
    // ========================================================

    if (host === "home" || host === "darkweb") {
        log(
            "ERROR: Worker must execute on a Darknet server.",
            true
        );
        return;
    }

    try {
        if (!ns.dnet.isDarknetServer(host)) {
            log(
                `ERROR: ${host} is not a Darknet server.`,
                true
            );
            return;
        }
    } catch (error) {
        log(
            `ERROR: Darknet validation failed: ${String(error)}`,
            true
        );
        return;
    }

    ns.disableLog("sleep");

    // ========================================================
    // INITIAL STATE
    // ========================================================

    const startedAt = Date.now();
    const startingSnapshot = getSnapshot();

    let attempts = 0;
    let successes = 0;
    let failures = 0;

    let consecutiveErrors = 0;
    let unexpectedErrors = 0;

    let lastReportAt = startedAt;

    const responseCodes = {};

    log("======================================", true);
    log(` PR0MPTS | PHISHING WORKER v${VERSION}`, true);
    log("======================================", true);
    log(`Host: ${host}`, true);
    log("Mode: CONTINUOUS", true);
    log("Worker started.", true);

    // ========================================================
    // REPORTING
    // ========================================================

    async function writeReport(status = "running") {
        const now = Date.now();

        const snapshot = getSnapshot();

        const elapsedSeconds =
            (now - startedAt) / 1000;

        const darknetIncome =
            snapshot.darknetIncome -
            startingSnapshot.darknetIncome;

        const charismaExpGained =
            snapshot.charismaExp -
            startingSnapshot.charismaExp;

        const successRate =
            attempts > 0
                ? successes / attempts
                : 0;

        const incomePerMinute =
            elapsedSeconds > 0
                ? darknetIncome * 60 / elapsedSeconds
                : 0;

        const report = {
            script: "darknet-phishing-worker.js",
            version: VERSION,
            status,

            server: host,
            pid: ns.pid,

            startedAt:
                new Date(startedAt).toISOString(),

            updatedAt:
                new Date(now).toISOString(),

            elapsedSeconds,

            attempts,
            successes,
            failures,
            successRate,

            consecutiveErrors,
            unexpectedErrors,

            responseCodes,

            darknetIncome,
            incomePerMinute,
            charismaExpGained,

            observedCashChange:
                snapshot.money -
                startingSnapshot.money,

            note:
                "Darknet income uses the game's " +
                "Darknet money-source counter. " +
                "Other concurrent Darknet operations " +
                "may contribute to this value.",
        };

        try {
            await ns.write(
                REPORT_FILE,
                JSON.stringify(report, null, 2),
                "w"
            );

            const copied = await ns.scp(
                REPORT_FILE,
                "home",
                host
            );

            if (!copied) {
                log("WARNING: Report sync to home failed.");
            }
        } catch (error) {
            log(
                `WARNING: Reporting error: ${String(error)}`
            );
        }

        lastReportAt = now;

        log(
            `STATUS | ` +
            `Attempts=${attempts} ` +
            `Success=${successes} ` +
            `Failed=${failures} ` +
            `Rate=${(successRate * 100).toFixed(1)}% ` +
            `Income=${ns.format.money(darknetIncome)}`,
            true
        );
    }

    // ========================================================
    // CONTINUOUS PHISHING LOOP
    // ========================================================

    while (true) {
        let result;

        try {
            result = await ns.dnet.phishingAttack();

            consecutiveErrors = 0;
        } catch (error) {
            consecutiveErrors++;
            unexpectedErrors++;

            log(
                `API ERROR ${consecutiveErrors}/` +
                `${MAX_CONSECUTIVE_ERRORS}: ` +
                String(error),
                true
            );

            if (
                consecutiveErrors >=
                MAX_CONSECUTIVE_ERRORS
            ) {
                log(
                    "Stopping after repeated API errors.",
                    true
                );

                await writeReport("stopped-error");
                return;
            }

            await ns.sleep(ERROR_DELAY);
            continue;
        }

        attempts++;

        const code = String(
            result?.code ?? "unknown"
        );

        responseCodes[code] =
            (responseCodes[code] ?? 0) + 1;

        // ----------------------------------------------------
        // SUCCESS
        // ----------------------------------------------------

        if (result?.success === true) {
            successes++;

            log(
                `SUCCESS | Attempt=${attempts} ` +
                `Code=${code}`,
                true
            );
        }

        // ----------------------------------------------------
        // NORMAL PHISHING FAILURE
        // ----------------------------------------------------

        else if (result?.code === 455) {
            failures++;
        }

        // ----------------------------------------------------
        // UNEXPECTED RESPONSE
        // ----------------------------------------------------

        else {
            failures++;
            unexpectedErrors++;

            log(
                `UNEXPECTED RESPONSE | ` +
                `Code=${code} ` +
                `Message=${result?.message ?? "unknown"}`,
                true
            );

            await writeReport("stopped-error");

            return;
        }

        // ----------------------------------------------------
        // PERIODIC REPORTING
        // ----------------------------------------------------

        if (
            attempts % REPORT_EVERY === 0 ||
            Date.now() - lastReportAt >= REPORT_INTERVAL
        ) {
            await writeReport();
        }

        // Yield execution without imposing a major delay.
        await ns.sleep(100);
    }
}

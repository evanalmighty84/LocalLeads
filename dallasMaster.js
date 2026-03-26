"use strict";

require("dotenv").config();
const path = require("path");
const { fork } = require("child_process");
const readline = require("readline");
const pool = require("./db");

const WORKER_COUNT = 3;
const WORKER_PATH = path.join(__dirname, "dallasWorker.js");

const PROXIES = [
    "204.77.129.233",
    "107.158.92.15",
    "204.77.129.243",
];

const USER_ID = 869;

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
});

function question(q) {
    return new Promise((resolve) =>
        rl.question(q, (ans) => resolve((ans || "").trim()))
    );
}

let prompting = false;
const decisionQueueResults = [];
const decisionQueueLeads = [];

async function processDecisionQueue() {
    if (prompting) return;
    prompting = true;

    try {
        while (decisionQueueResults.length || decisionQueueLeads.length) {
            const job = decisionQueueResults.length
                ? decisionQueueResults.shift()
                : decisionQueueLeads.shift();

            await handleDecisionJob(job);
        }
    } finally {
        prompting = false;
        if (decisionQueueResults.length || decisionQueueLeads.length)
            processDecisionQueue();
    }
}

async function handleDecisionJob({ child, reqId, stage, lead, meta, workerIndex }) {
    if (stage === "results") {
        console.log(`
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🧵 Worker ${workerIndex} | Proxy: ${PROXIES[workerIndex]}
🔎 Results for ${lead.owner_name}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
`);
        console.log(meta.searchUrl);

        const ans = (await question(
            "Results: (Enter=auto / s=skip / c=choose manually): "
        )).toLowerCase();

        let decision = { action: "auto" };

        if (ans === "s") decision.action = "skip";

        if (ans === "c") {
            console.log("🖱️ Click result manually.");
            await question("Press Enter once detail page is open...");
            decision.action = "choose-ready";
        }

        child.send({ type: "decision", reqId, decision });
        return;
    }

    console.log(`
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🧵 Worker ${workerIndex} | Proxy: ${PROXIES[workerIndex]}
👤 ${lead.owner_name}
📍 ${lead.property_address}
💰 ${lead.tot_val}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
`);

    const ans = (await question(
        "Skip? (y=skip / Enter=continue / t=type name): "
    )).toLowerCase();

    let decision = { action: "continue" };

    if (ans === "y") decision.action = "skip";
    else if (ans === "t") {
        decision.action = "type";
        decision.searchName = await question("Enter exact name: ");
    }

    child.send({ type: "decision", reqId, decision });
}

async function fetchDallasLeads() {
    const { rows } = await pool.query(`
        SELECT ai."ACCOUNT_NUM" AS account_num,
               ai."OWNER_NAME1" AS owner_name,
               ai."STREET_NUM" || ' ' || ai."FULL_STREET_NAME" AS property_address,
               INITCAP(LOWER(ai."PROPERTY_CITY")) AS property_city,
               ay."TOT_VAL" AS tot_val
        FROM dcad_desoto_account_info ai
                 JOIN dcad_desoto_apprl_year ay
                      ON ai."ACCOUNT_NUM" = ay."ACCOUNT_NUM"
                 LEFT JOIN dallas_central_appraisal_district d
                           ON d.account_num = ai."ACCOUNT_NUM"
                               AND d.user_id = 869
        WHERE ai."DIVISION_CD" = 'RES'
          AND ai."OWNER_NAME1" !~* '\\m(LLC|INC|CORP|TRUST|LP|LTD)\\M'
          AND d.account_num IS NULL
        ORDER BY ay."TOT_VAL"::NUMERIC DESC
            LIMIT 50;
    `);

    return rows;
}

function chunkRoundRobin(items, k) {
    const batches = Array.from({ length: k }, () => []);
    items.forEach((item, i) => batches[i % k].push(item));
    return batches;
}

(async function main() {
    console.log("🚀 Dallas Master starting...");

    const leads = await fetchDallasLeads();
    const batches = chunkRoundRobin(leads, WORKER_COUNT);

    let doneCount = 0;

    for (let i = 0; i < WORKER_COUNT; i++) {
        console.log(`🚀 Starting Worker ${i} with Proxy ${PROXIES[i]}`);

        const child = fork(WORKER_PATH, [], {
            env: {
                ...process.env,
                WORKER_INDEX: i,
                PROXY_IP: PROXIES[i],
                USER_ID,
            },
            stdio: ["ignore", "pipe", "pipe", "ipc"],
        });

        child.stdout.on("data", (d) =>
            console.log(`🧵 Worker ${i}: ${d.toString().trim()}`)
        );

        child.on("message", (msg) => {
            if (msg.type === "need-decision") {
                const job = {
                    child,
                    reqId: msg.reqId,
                    stage: msg.stage,
                    lead: msg.lead,
                    meta: msg.meta || {},
                    workerIndex: i, // ✅ Added worker index
                };

                if (msg.stage === "results")
                    decisionQueueResults.push(job);
                else
                    decisionQueueLeads.push(job);

                processDecisionQueue();
            }

            if (msg.type === "worker-done") {
                doneCount++;
                if (doneCount >= WORKER_COUNT) {
                    console.log("🏁 All workers done.");
                    process.exit(0);
                }
            }
        });

        child.send({ type: "start", leads: batches[i] });
    }
})();
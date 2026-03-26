"use strict";

require("dotenv").config();
const path = require("path");
const { fork } = require("child_process");
const readline = require("readline");
const pool = require("./db");

const WORKER_COUNT = Number(process.env.WORKER_COUNT || 3);
const WORKER_PATH = path.join(__dirname, "workerb.js");

// ✅ bake in your proxies here (same order as workers 0,1,2)
const PROXIES = [
    "207.228.200.157",
    "107.158.19.102",
    "104.234.48.146",
];

// -------------------- READLINE (SINGLE INSTANCE) --------------------
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

function question(q) {
    return new Promise((resolve) => rl.question(q, (ans) => resolve((ans || "").trim())));
}

// -------------------- BUFFER LOGS WHILE PROMPTING --------------------
let prompting = false;
const logBuffer = [];

function safeConsole(line) {
    if (prompting) logBuffer.push(line);
    else console.log(line);
}

function flushLogs() {
    while (logBuffer.length) console.log(logBuffer.shift());
}

// -------------------- PROMPT QUEUE --------------------
const decisionQueueResults = [];
const decisionQueueLeads = [];

async function processDecisionQueue() {
    if (prompting) return;
    prompting = true;

    try {
        while (decisionQueueResults.length || decisionQueueLeads.length) {
            // ✅ ALWAYS do results first so it feels like a “double prompt”
            const job = decisionQueueResults.length
                ? decisionQueueResults.shift()
                : decisionQueueLeads.shift();

            await handleDecisionJob(job);
        }
    } finally {
        prompting = false;
        flushLogs();
        if (decisionQueueResults.length || decisionQueueLeads.length) processDecisionQueue();
    }
}

// -------------------- RENDERING --------------------
function renderLead(lead, workerIndex) {
    const clean = (lead.description || "").replace(/\s+/g, " ").trim();
    console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
    console.log(`🧵 Worker: ${workerIndex}`);
    console.log(`🆔 Lead: ${lead.id}`);
    console.log(`👤 ${lead.author || "Unknown"}`);
    console.log(`📍 ${(lead.city || "Unknown")}${lead.state ? ", " + lead.state : ""}${lead.location ? " — " + lead.location : ""}`);
    console.log(`🏷️ Type: ${(lead.lead_type || "UNKNOWN").toUpperCase()}`);
    console.log(`💬 ${clean}`);
    console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n");
}

// -------------------- PROSPECT MENU IN MASTER --------------------
async function prospectMenu() {
    console.log("\n🧭 PROSPECT MODE");
    console.log("A) Find prospect via A.I. (PDF)");
    console.log("B) Assign to existing user (by name)");
    console.log("C) Enter manual prospect\n");

    const choice = (await question("Choose A / B / C: ")).trim().toLowerCase();

    if (choice === "a") {
        const { rows } = await pool.query(`
            SELECT id, name, company_name, phone, 'LeTip' AS source
            FROM letip

            UNION ALL

            SELECT id, name, company_name, phone, 'Plano Chamber' AS source
            FROM plano_chamber_of_commerce

            ORDER BY company_name
        `);

        if (!rows.length) {
            console.log("❌ No AI prospects found.");
            return null;
        }

        rows.slice(0, 25).forEach((p, i) => {
            console.log(`[${i}] ${p.name} — ${p.company_name} (${p.phone || "no phone"}) [${p.source}]`);
        });

        const idx = parseInt((await question("Choose prospect index: ")).trim(), 10);
        const p = rows[idx];
        if (!p) return null;

        return [{
            company_name: p.company_name || null,
            professionalNumberToCall: p.phone || null,
            source: p.source || null,
        }];
    }

    if (choice === "b") {
        const nameInput = (await question("Enter user name (partial ok): ")).trim().toLowerCase();
        const { rows } = await pool.query(`
            SELECT id, name, phone_number, company_name
            FROM users
            WHERE LOWER(name) LIKE $1
                LIMIT 10
        `, [`%${nameInput}%`]);

        if (!rows.length) {
            console.log("❌ No users matched that name.");
            return null;
        }

        rows.forEach((u, i) => console.log(`[${i}] ${u.name} — ${u.company_name} (${u.phone_number || "no phone"})`));
        const idx = parseInt((await question("Choose index: ")).trim(), 10);
        const u = rows[idx];
        if (!u) return null;

        return [{
            company_name: u.company_name || null,
            professionalNumberToCall: u.phone_number || null,
        }];
    }

    if (choice === "c") {
        const company = (await question("Company name: ")).trim();
        const phone = (await question("Phone number: ")).trim();

        return [{
            company_name: company || null,
            professionalNumberToCall: phone || null,
        }];
    }

    console.log("❌ Invalid choice — continuing without prospect override.");
    return null;
}

// -------------------- HANDLE DECISION JOBS --------------------
async function handleDecisionJob({ child, reqId, workerIndex, lead, stage, meta }) {
    // ----- STAGE: RESULTS PAGE -----
    if (stage === "results") {
        console.log(`\n🧵 Worker ${workerIndex}`);
        console.log(`🔎 Results for Lead ${lead.id}`);
        console.log(meta?.searchUrl || "");

        const ans = (await question(
            "Results: (Enter=auto / s=skip / c=choose manually): "
        )).trim().toLowerCase();

        const decision = { action: "auto" };

        if (ans === "s" || ans === "skip") {
            decision.action = "skip";
        } else if (ans === "c" || ans === "choose") {
            console.log("🖱️ Click the correct result in the worker Chrome window.");
            await question("↩️ Press Enter once the detail page is open...");
            decision.action = "choose-ready";
        }

        child.send({ type: "decision", reqId, decision });
        return;
    }

    // ----- STAGE: LEAD -----
    renderLead(lead, workerIndex);

    const ans = (await question(
        "Action: (Enter=continue / y=skip / b=bad / t=type name / p=prospect / or type new lead_type): "
    )).trim().toLowerCase();

    const decision = { action: "continue" };

    if (ans === "y" || ans === "yes") {
        decision.action = "skip";
    }
    else if (ans === "b" || ans === "bad") {
        decision.action = "bad";
    }
    else if (ans === "t" || ans === "type") {
        decision.action = "type";
        const typed = await question("Type exact name to search: ");
        decision.searchName = (typed || "").trim();
    }
    else if (ans === "p" || ans === "prospect") {
        decision.action = "prospect";
        const pros = await prospectMenu();
        decision.overrideProfessionals = pros || null;
        decision.forceLeadType = "prospect";
    }
    else if (ans) {
        console.log(`🔧 Manually overriding lead_type to: ${ans}`);
        decision.action = "overrideLeadType";
        decision.forceLeadType = ans.toLowerCase();
    }

    child.send({ type: "decision", reqId, decision });
}
// -------------------- FETCH + BATCH --------------------
async function fetchLeadsForMaster() {
    const { rows } = await pool.query(`
        SELECT id, state, city, description, timestamp, author, location, post_url, lead_type
        FROM nextdoor_messages
        WHERE state = 'TX'
          AND (
            LOWER(lead_type) LIKE '%roofer%' /*OR
            LOWER(lead_type) LIKE '%handyman%' */
            )
          AND (enrichment IS NULL OR enrichment = FALSE)
        ORDER BY "timestamp" DESC;
            
    `);
    return rows;
}

function chunkRoundRobin(items, k) {
    const batches = Array.from({ length: k }, () => []);
    items.forEach((item, i) => batches[i % k].push(item));
    return batches;
}

// -------------------- MAIN --------------------
async function main() {
    safeConsole("🚀 Master process starting...");

    const leads = await fetchLeadsForMaster();
    if (!leads.length) {
        safeConsole("⚠️ No leads found (enrichment IS NULL). Exiting.");
        rl.close();
        process.exit(0);
    }

    const batches = chunkRoundRobin(leads, WORKER_COUNT);
    safeConsole("📦 Lead batches created:");
    batches.forEach((b, i) => safeConsole(`Worker ${i} → ${b.length} leads`));

    let doneCount = 0;

    for (let i = 0; i < WORKER_COUNT; i++) {
        const proxyIp = PROXIES[i] || "";

        const child = fork(WORKER_PATH, [], {
            env: { ...process.env, WORKER_INDEX: String(i), PROXY_IP: proxyIp },
            stdio: ["ignore", "pipe", "pipe", "ipc"], // ✅ FIX: pipe so readline prompts don’t get swallowed
        });

        // ✅ Pipe worker logs through master so prompts always show cleanly
        child.stdout.on("data", (buf) => safeConsole(`🧵 Worker ${i}: ${String(buf).trimEnd()}`));
        child.stderr.on("data", (buf) => safeConsole(`🧵 Worker ${i} ❗ ${String(buf).trimEnd()}`));

        child.on("message", (msg) => {
            if (!msg || typeof msg !== "object") return;

            if (msg.type === "need-decision") {
                const job = {
                    child,
                    reqId: msg.reqId,
                    workerIndex: msg.workerIndex,
                    stage: msg.stage,
                    lead: msg.lead,
                    meta: msg.meta || {},
                };

                if (msg.stage === "results") decisionQueueResults.push(job);
                else decisionQueueLeads.push(job);

                processDecisionQueue();
                return;
            }

            if (msg.type === "worker-done") {
                doneCount += 1;
                safeConsole(`🧵 Worker ${msg.workerIndex}: ✅ done`);

                if (doneCount >= WORKER_COUNT) {
                    safeConsole("🏁 All workers finished.");
                    rl.close();
                    process.exit(0);
                }
            }
        });

        child.on("exit", (code, signal) => safeConsole(`🧵 Worker ${i}: exited (code=${code}, signal=${signal})`));
        child.on("error", (err) => safeConsole(`🧵 Worker ${i}: error: ${err.message}`));

        // start worker with its batch
        child.send({ type: "start", workerIndex: i, leads: batches[i] });
    }
}

main().catch((err) => {
    console.error("❌ Master fatal:", err);
    rl.close();
    process.exit(1);
});
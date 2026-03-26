"use strict";

require("dotenv").config();
const fs = require("fs/promises");
const path = require("path");
const pool = require("./db");
const { chromium } = require("playwright");

// ---- YOUR HELPERS (adjust paths/names if needed)
const {
    pickAndOpenDetail,
    scrapeWirelessDetail,
    scrapePhoneLinks,
} = require("./scrapeHelpers");

// If your insert is elsewhere, change this require.
// You can also inline your insertFamilyTreeNow here if needed.
const { insertFamilyTreeNow } = require("./insertFamilyTreeNow"); // <-- adjust if different

const WORKER_INDEX = Number(process.env.WORKER_INDEX || 0);
const PROXY_IP = process.env.PROXY_IP || "";

// ✅ If your proxy server requires auth, set these in env or hardcode
const PROXY_PORT = Number(process.env.PROXY_PORT || 6014);
const PROXY_USER = process.env.PROXY_USER || "smart-y63un4w88laj";
const PROXY_PASS = process.env.PROXY_PASS || "4cfTd3peT4OnzGNt";

// ---------------- IPC DECISION HANDSHAKE ----------------
let seq = 0;
const pending = new Map();

function askMaster(stage, lead, meta = {}) {
    const reqId = `${process.pid}-${Date.now()}-${++seq}`;
    process.send({
        type: "need-decision",
        reqId,
        workerIndex: WORKER_INDEX,
        stage,
        lead,
        meta,
    });
    return new Promise((resolve) => pending.set(reqId, resolve));
}

process.on("message", (msg) => {
    if (msg?.type === "decision" && msg.reqId) {
        const fn = pending.get(msg.reqId);
        if (fn) {
            pending.delete(msg.reqId);
            fn(msg.decision || {});
        }
    }
});

function log(text) {
    // send nothing special; stdout is piped by master
    console.log(text);
}

function buildFTNSearchUrl(searchName, city, state) {
    const cleaned = (searchName || "").replace(/\s+/g, " ").trim();
    const parts = cleaned.split(" ").filter(Boolean);
    const first = parts[0] || "";
    const last = parts.slice(1).join(" ") || "";

    return `https://www.familytreenow.com/search/genealogy/results?first=${encodeURIComponent(first)}&last=${encodeURIComponent(last)}&citystatezip=${encodeURIComponent(`${city || ""}, ${state || ""}`)}`;
}

async function scrapePhonesBestEffort(page) {
    // 1) fast phone-links scrape (if your helper exists)
    try {
        const phones = await scrapePhoneLinks(page);
        if (Array.isArray(phones) && phones.length) return phones;
    } catch (_) {}

    // 2) deeper detail scrape
    const detail = await scrapeWirelessDetail(page).catch(() => ({}));
    const all = [
        ...(detail.phones || []),
        ...(detail.mobile_phones || []),
    ].filter(Boolean);

    return all;
}

async function waitForDetailPage(page) {
    await page.waitForSelector("body", { timeout: 15000 }).catch(() => {});
    await page.waitForSelector(".recordTitleBox, .phones, .recordValue", { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(800);
}

async function autoOpenDetailFromResults(page) {
    // prefer /record/ permalinks when possible
    const forcedNav = await page.evaluate(() => {
        const sel = [
            'a[href*="/record/"]',
            'a[href*="/search/people/results?rid="]',
            'a[href*="rid="]',
            'a[href*="/search/people/detail"]',
            "a.btn-success.detail-link",
        ];
        for (const s of sel) {
            const a = document.querySelector(s);
            if (a && a.href) return a.href;
        }
        return null;
    });

    if (forcedNav) {
        await page.evaluate((u) => (window.location.href = u), forcedNav);
        await page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 90000 }).catch(() => {});
        await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
        return true;
    }

    // fallback to your picker helper
    await pickAndOpenDetail(page, "").catch(() => {});
    await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
    return true;
}

async function markNextdoorLead(id, enrichmentValue) {
    // enrichment = TRUE means "processed" in your world (even skip)
    await pool.query(`UPDATE nextdoor_messages SET enrichment = $1 WHERE id = $2`, [enrichmentValue, id]);
}

// -------------------- WORKER MAIN LOOP --------------------
async function runWorker(leads) {
    let context;
    let page;

    try {
        // --- launch browser per worker
        const userDataDir = path.join("/tmp", `ftn-worker-${WORKER_INDEX}-${Date.now()}`);

        const proxy =
            PROXY_IP
                ? {
                    server: `http://${PROXY_IP}:${PROXY_PORT}`,
                    username: PROXY_USER,
                    password: PROXY_PASS,
                }
                : undefined;

        log(`🌐 Worker ${WORKER_INDEX} launching Chrome (proxy=${PROXY_IP || "none"})`);

        context = await chromium.launchPersistentContext(userDataDir, {
            channel: "chrome",
            headless: false,
            viewport: null,
            proxy,
            args: [
                "--disable-blink-features=AutomationControlled",
                "--no-first-run",
                "--no-default-browser-check",
            ],
        });

        page = context.pages()[0] || (await context.newPage());
        await page.bringToFront();

// -------------------- WARM UP --------------------
        log(`🔥 Worker ${WORKER_INDEX}: warming up proxy...`);

        try {
            // 1️⃣ Check proxy IP
            await page.goto("https://ipinfo.io/json", {
                waitUntil: "domcontentloaded",
                timeout: 60000,
            });

            await page.waitForTimeout(2000 + Math.random() * 2000);
            await page.mouse.wheel(0, 800);
            await page.waitForTimeout(1000 + Math.random() * 1000);

            // 2️⃣ Visit normal retail site
            await page.goto("https://www.reebok.com/", {
                waitUntil: "domcontentloaded",
                timeout: 60000,
            });

            await page.waitForTimeout(3000 + Math.random() * 3000);
            await page.mouse.wheel(0, 1200);
            await page.waitForTimeout(1500 + Math.random() * 1500);

            log(`✅ Worker ${WORKER_INDEX}: warm-up complete`);
        } catch (err) {
            log(`⚠️ Worker ${WORKER_INDEX}: warm-up failed: ${err.message}`);
        }

        for (const lead of leads) {
            const { id, author, city, state, description, lead_type, location } = lead;

            // 1) Ask master: LEAD decision
            let searchName = (author || "").trim();
            let overrideProfessionals = null;
            let effectiveLeadType = lead_type;
            let skipLead = false;
            let badLead = false;

            while (true) {
                const leadDecision = await askMaster("lead", {
                    ...lead,
                    lead_type: effectiveLeadType,
                });

                if (leadDecision.action === "skip") {
                    log(`⏭️ Worker ${WORKER_INDEX}: skipping lead ${id}`);
                    await markNextdoorLead(id, true);
                    skipLead = true;
                    break;
                }

                if (leadDecision.action === "bad") {
                    log(`🚫 Worker ${WORKER_INDEX}: marking BAD lead ${id}`);
                    await markNextdoorLead(id, false);
                    badLead = true;
                    break;
                }

                if (leadDecision.action === "type" && leadDecision.searchName) {
                    searchName = leadDecision.searchName.trim();
                } else {
                    searchName = (author || "").trim();
                }

                if (leadDecision.overrideProfessionals) {
                    overrideProfessionals = leadDecision.overrideProfessionals;
                }

                if (leadDecision.forceLeadType) {
                    effectiveLeadType = leadDecision.forceLeadType.toLowerCase();
                    log(`🔧 Worker ${WORKER_INDEX}: lead_type overridden to ${effectiveLeadType}`);

                    if (leadDecision.action === "overrideLeadType") {
                        continue; // re-ask first prompt
                    }
                }

                break;
            }

            if (skipLead || badLead) {
                continue;
            }

            // 2) Build URL and go to results
            const searchUrl = buildFTNSearchUrl(searchName, city, state);
            log(`🔍 Worker ${WORKER_INDEX}: goto results ${searchUrl}`);

            await page.goto(searchUrl, { waitUntil: "domcontentloaded", timeout: 90000 });
            await page.waitForTimeout(500);

            // 3) Ask master: RESULTS decision (THIS is your missing 2nd prompt)
            const resultsDecision = await askMaster("results", lead, { searchUrl });

            if (resultsDecision.action === "skip") {
                log(`⏭️ Worker ${WORKER_INDEX}: skipping results for lead ${id}`);
                // You can decide whether to mark as processed or not; leaving it unmarked is fine.
                // await markNextdoorLead(id, true);
                continue;
            }

            if (resultsDecision.action === "choose-ready") {
                log(`🖱️ Worker ${WORKER_INDEX}: manual choose ready — scraping current page...`);
                await waitForDetailPage(page);

                const phones = await scrapePhonesBestEffort(page);

                await insertFamilyTreeNow({
                    lead_id: id,
                    author,
                    location,
                    description,
                    phones,
                    city,
                    state,
                    lead_type: effectiveLeadType,
                    overrideProfessionals,
                });

                await markNextdoorLead(id, true);
                log(`💾 Worker ${WORKER_INDEX}: saved (manual) lead ${id}`);
                await page.waitForTimeout(1200);
                continue;
            }

            // 4) AUTO open detail from results
            log(`➡️ Worker ${WORKER_INDEX}: auto-opening detail...`);
            await autoOpenDetailFromResults(page);
            await waitForDetailPage(page);

            const phones = await scrapePhonesBestEffort(page);

            await insertFamilyTreeNow({
                lead_id: id,
                author,
                location,
                description,
                phones,
                city,
                state,
                lead_type: effectiveLeadType,
                overrideProfessionals,
            });

            // optional debug output
            await fs.writeFile(
                `ftn_worker_${WORKER_INDEX}_output_${id}.json`,
                JSON.stringify({ id, author, city, state, phones }, null, 2)
            ).catch(() => {});

            await markNextdoorLead(id, true);
            log(`💾 Worker ${WORKER_INDEX}: saved (auto) lead ${id}`);
            await page.waitForTimeout(1200);
        }
    } catch (err) {
        log(`❌ Worker ${WORKER_INDEX} fatal: ${err?.message || err}`);
    } finally {
        try { await context?.close(); } catch (_) {}
        process.send?.({ type: "worker-done", workerIndex: WORKER_INDEX });
    }
}

// -------------------- START MSG --------------------
process.on("message", async (msg) => {
    if (!msg || typeof msg !== "object") return;

    if (msg.type === "start") {
        const leads = Array.isArray(msg.leads) ? msg.leads : [];
        await runWorker(leads);
    }
});
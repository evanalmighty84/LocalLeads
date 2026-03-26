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

const { insertFamilyTreeNow } = require("./insertFamilyTreeNow");

const WORKER_INDEX = Number(process.env.WORKER_INDEX || 0);
const PROXY_IP = process.env.PROXY_IP || "";

// ✅ Proxy config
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
    console.log(text);
}

// ---------------- NEW HELPER ----------------
async function getExistingFTN(author, city) {
    const first = (author || "").split(" ")[0]?.toLowerCase();
    const last = (author || "").split(" ")[1]?.toLowerCase();

    if (!first || !last) return null;

    const { rows } = await pool.query(`
        SELECT phones
        FROM familytreenow
        WHERE LOWER(split_part(author, ' ', 1)) = $1
          AND LOWER(split_part(author, ' ', 2)) = $2
          AND LOWER(city) = LOWER($3)
        LIMIT 1
    `, [first, last, city]);

    return rows[0] || null;
}
// --------------------------------------------------------

function buildFTNSearchUrl(searchName, city, state) {
    const cleaned = (searchName || "").replace(/\s+/g, " ").trim();
    const parts = cleaned.split(" ").filter(Boolean);
    const first = parts[0] || "";
    const last = parts.slice(1).join(" ") || "";

    return `https://www.familytreenow.com/search/genealogy/results?first=${encodeURIComponent(first)}&last=${encodeURIComponent(last)}&citystatezip=${encodeURIComponent(`${city || ""}, ${state || ""}`)}`;
}

async function scrapePhonesBestEffort(page) {
    try {
        const phones = await scrapePhoneLinks(page);
        if (Array.isArray(phones) && phones.length) return phones;
    } catch (_) {}

    const detail = await scrapeWirelessDetail(page).catch(() => ({}));
    return [
        ...(detail.phones || []),
        ...(detail.mobile_phones || []),
    ].filter(Boolean);
}

async function waitForDetailPage(page) {
    await page.waitForSelector("body", { timeout: 15000 }).catch(() => {});
    await page.waitForSelector(".recordTitleBox, .phones, .recordValue", { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(800);
}

async function autoOpenDetailFromResults(page) {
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

    await pickAndOpenDetail(page, "").catch(() => {});
    await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
    return true;
}

async function markNextdoorLead(id, enrichmentValue) {
    await pool.query(`UPDATE nextdoor_messages SET enrichment = $1 WHERE id = $2`, [enrichmentValue, id]);
}

// -------------------- WORKER MAIN LOOP --------------------
async function runWorker(leads) {
    let context;
    let page;

    try {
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
            await page.goto("https://ipinfo.io/json", { waitUntil: "domcontentloaded", timeout: 60000 });
            await page.waitForTimeout(2000);
            await page.goto("https://www.reebok.com/", { waitUntil: "domcontentloaded", timeout: 60000 });
            await page.waitForTimeout(3000);
            log(`✅ Worker ${WORKER_INDEX}: warm-up complete`);
        } catch (err) {
            log(`⚠️ Worker ${WORKER_INDEX}: warm-up failed: ${err.message}`);
        }

        for (const lead of leads) {
            const { id, author, city, state, description, lead_type, location } = lead;

            const leadDecision = await askMaster("lead", lead);

            if (leadDecision.action === "skip") {
                await markNextdoorLead(id, true);
                continue;
            }

            if (leadDecision.action === "bad") {
                await markNextdoorLead(id, false);
                continue;
            }

            let searchName = (author || "").trim();

            if (leadDecision.action === "type" && leadDecision.searchName) {
                searchName = leadDecision.searchName.trim();
            }

            let overrideProfessionals = leadDecision.overrideProfessionals || null;
            let effectiveLeadType = lead_type;

            if (leadDecision.forceLeadType) {
                effectiveLeadType = leadDecision.forceLeadType.toLowerCase();
            }

            // 🔥 NEW: reuse existing FTN data
            const resultsDecision = await askMaster("results", lead, { searchUrl });

            if (resultsDecision.action === "skip") continue;

// 🔥 NOW check AFTER user interaction
            const existing = await getExistingFTN(author, city);

// 🔍 Log result
            if (existing) {
                log(`🟢 Worker ${WORKER_INDEX}: customer already in familytreenow table → ${author} (${city})`);
            } else {
                log(`🔴 Worker ${WORKER_INDEX}: customer NOT in familytreenow table → ${author} (${city})`);
            }

// ♻️ Reuse path
            if (existing) {
                log(`⚡ Worker ${WORKER_INDEX}: reusing FTN data for lead ${id}`);

                await insertFamilyTreeNow({
                    lead_id: id,
                    author,
                    location,
                    description,
                    phones: existing.phones || [],
                    city,
                    state,
                    lead_type: effectiveLeadType,
                    overrideProfessionals,
                });

                await markNextdoorLead(id, true);
                continue;
            }
            // ---- ORIGINAL FLOW (UNCHANGED BELOW) ----
            const searchUrl = buildFTNSearchUrl(searchName, city, state);

            await page.goto(searchUrl, { waitUntil: "domcontentloaded", timeout: 90000 });
            await page.waitForTimeout(500);


            if (resultsDecision.action === "skip") continue;

            if (resultsDecision.action === "choose-ready") {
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
                continue;
            }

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

            await markNextdoorLead(id, true);
        }
    } catch (err) {
        log(`❌ Worker ${WORKER_INDEX} fatal: ${err?.message || err}`);
    } finally {
        try { await context?.close(); } catch (_) {}
        process.send?.({ type: "worker-done", workerIndex: WORKER_INDEX });
    }
}

process.on("message", async (msg) => {
    if (msg?.type === "start") {
        await runWorker(msg.leads || []);
    }
});
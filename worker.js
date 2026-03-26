"use strict";

require("dotenv").config();
const pool = require("./db");
const { chromium } = require("playwright");

const {
    pickAndOpenDetail,
    scrapeWirelessDetail,
    scrapePhoneLinks,
} = require("./scrapeHelpers");

// -------- logging via IPC only (prevents prompt desync) --------
function wlog(workerIndex, text) {
    try { process.send?.({ type: "log", workerIndex, text }); } catch {}
}

// -------- IPC ask master --------
function askMaster({ workerIndex, stage, lead, leadId, url }) {
    return new Promise((resolve) => {
        const reqId = `${workerIndex}-${stage}-${lead?.id || leadId}-${Date.now()}`;

        const onMsg = (msg) => {
            if (!msg || msg.type !== "decision") return;
            if (msg.reqId !== reqId) return;
            process.off("message", onMsg);
            resolve(msg.decision);
        };

        process.on("message", onMsg);

        process.send({
            type: "need-decision",
            reqId,
            workerIndex,
            stage,      // "lead" | "results"
            lead,       // for stage "lead"
            leadId,     // for stage "results"
            url,        // for stage "results"
        });
    });
}

// -------- retry phone scrape --------
async function scrapeWithRetry(page, maxRetries = 3) {
    let phones = [];
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        phones = await scrapePhoneLinks(page).catch(() => []);
        if (phones.length) return phones;
        await page.waitForTimeout(2500 * attempt);
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)).catch(() => {});
        await page.waitForTimeout(800);
    }
    return phones;
}

// -------- YOUR REAL insertFamilyTreeNow --------
// ✅ This is your fixed signature version (the bracket issue you hit was from mixing payload + destructuring)
async function insertFamilyTreeNow({
                                       lead_id,
                                       author,
                                       location,
                                       description,
                                       phones = [],
                                       email,
                                       physical_address,
                                       city,
                                       state,
                                       lead_type,
                                       overrideProfessionals = null,
                                   }) {
    try {
        const phoneStrings = (phones || [])
            .map((p) => {
                if (!p) return null;
                if (typeof p === "string") return p;
                if (typeof p === "object" && p.number) return String(p.number);
                return null;
            })
            .filter(Boolean);

        const primaryPhone = phoneStrings[0] || null;

        const { rows: pros } = await pool.query(`
      SELECT id, name, phone_number, company_name, industry, subscribed_areas
      FROM users
      WHERE phone_number IS NOT NULL
    `);

        const cityNorm = city?.trim().toLowerCase();

        const typeNorms = (lead_type || "")
            .split(",")
            .map((t) => t.trim().toLowerCase())
            .filter(Boolean);

        let matches = [];

        if (overrideProfessionals?.length) {
            matches = overrideProfessionals;
        } else {
            for (const u of pros) {
                const userIndustries = Array.isArray(u.industry)
                    ? u.industry.map((i) => i?.toLowerCase().trim()).filter(Boolean)
                    : (u.industry || "").split(",").map((i) => i.trim().toLowerCase()).filter(Boolean);

                const userAreas = Array.isArray(u.subscribed_areas)
                    ? u.subscribed_areas.map((a) => a?.toLowerCase().trim()).filter(Boolean)
                    : (u.subscribed_areas || "").split(",").map((a) => a.trim().toLowerCase()).filter(Boolean);

                const industryOK = userIndustries.some((ind) => typeNorms.includes(ind));
                const cityOK = userAreas.includes(cityNorm);

                if (industryOK && cityOK) {
                    matches.push({
                        company_name: u.company_name || null,
                        professionalNumberToCall: u.phone_number || null,
                    });
                }
            }
        }

        const companyNames = matches.map((m) => m.company_name).filter(Boolean);
        const proNumbers = matches.map((m) => m.professionalNumberToCall).filter(Boolean);

        const res = await pool.query(
            `
      INSERT INTO familytreenow
      (lead_id, author, location, description, phone, email,
       physical_address, city, lead_type, company_name,
       professionalnumbertocall, phones, state)
      VALUES
      ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
      RETURNING id;
      `,
            [
                lead_id || null,
                author || null,
                location || null,
                description || null,
                primaryPhone || null,
                email || null,
                physical_address || null,
                city || null,
                lead_type || null,
                companyNames.length ? companyNames : null,
                proNumbers.length ? proNumbers : null,
                phoneStrings.length ? phoneStrings : null,
                state || null,
            ]
        );

        await pool.query(`UPDATE nextdoor_messages SET enrichment = true WHERE id = $1`, [lead_id]);

        return res.rows[0]?.id;
    } catch (err) {
        throw err;
    }
}

// -------- worker main --------
(async () => {
    const workerIndex = Number(process.env.WORKER_INDEX || 0);
    const proxyIp = (process.env.PROXY_IP || "").trim();

    wlog(workerIndex, `🚀 Launching Chrome with proxy ${proxyIp ? `http://${proxyIp}:6014` : "none"}`);

    const userDataDir = `/tmp/chrome-worker-${workerIndex}-${Date.now()}`;

    const browser = await chromium.launchPersistentContext(userDataDir, {
        channel: "chrome",
        headless: false,
        viewport: null,
        proxy: proxyIp
            ? { server: `http://${proxyIp}:6014`, username: process.env.PROXY_USER, password: process.env.PROXY_PASS }
            : undefined,
        args: [
            "--disable-blink-features=AutomationControlled",
            "--no-first-run",
            "--no-default-browser-check",
        ],
    });

    const page = browser.pages()[0] || (await browser.newPage());
    await page.bringToFront();

    // quick IP sanity
    try {
        await page.goto("https://ipinfo.io/json", { waitUntil: "domcontentloaded", timeout: 60000 });
        const body = await page.textContent("body");
        wlog(workerIndex, `🌐 ipinfo: ${String(body).slice(0, 180)}...`);
    } catch (e) {
        wlog(workerIndex, `⚠️ ipinfo failed: ${e.message}`);
    }

    // receive start batch from master
    let leads = [];

    process.on("message", async (msg) => {
        if (!msg || msg.type !== "start") return;
        leads = msg.leads || [];
        wlog(workerIndex, `📦 received ${leads.length} leads`);
        run().catch((err) => wlog(workerIndex, `❌ fatal: ${err.message}`));
    });

    async function run() {
        for (const lead of leads) {
            // 1) LEAD PROMPT
            const leadDecision = await askMaster({
                workerIndex,
                stage: "lead",
                lead: {
                    id: lead.id,
                    author: lead.author,
                    city: lead.city,
                    state: lead.state,
                    location: lead.location,
                    description: lead.description,
                    lead_type: lead.lead_type,
                },
            });

            // apply lead-level actions
            if (leadDecision.action === "skip") {
                await pool.query(`UPDATE nextdoor_messages SET enrichment = TRUE WHERE id = $1`, [lead.id]);
                wlog(workerIndex, `⏭️ skipped lead ${lead.id}`);
                continue;
            }

            if (leadDecision.action === "bad") {
                await pool.query(`UPDATE nextdoor_messages SET enrichment = FALSE WHERE id = $1`, [lead.id]);
                wlog(workerIndex, `⛔ bad lead ${lead.id}`);
                continue;
            }

            const overrideProfessionals = leadDecision.overrideProfessionals || null;

            // pick search name
            const searchNameRaw = (leadDecision.searchName || lead.author || "")
                .trim()
                .replace(/\s+/g, " ");

            const parts = searchNameRaw.split(" ").filter(Boolean);
            const first = parts[0] || "";
            const last = parts.slice(1).join(" ") || "";

            const searchUrl =
                `https://www.familytreenow.com/search/genealogy/results?first=${encodeURIComponent(first)}` +
                `&last=${encodeURIComponent(last)}` +
                `&citystatezip=${encodeURIComponent(`${lead.city}, ${lead.state}`)}`;

            wlog(workerIndex, `🔎 Results for Lead ${lead.id} -> ${searchUrl}`);

            // 2) GO TO RESULTS PAGE
            try {
                await page.goto(searchUrl, { waitUntil: "domcontentloaded", timeout: 90000 });
            } catch (e) {
                wlog(workerIndex, `⚠️ failed goto results for ${lead.id}: ${e.message}`);
                continue;
            }

            // 3) RESULTS PROMPT (auto/skip/choose)
            const resultsDecision = await askMaster({
                workerIndex,
                stage: "results",
                leadId: lead.id,
                url: searchUrl,
            });

            if (resultsDecision.action === "skip") {
                // mark processed so it doesn't keep coming back
                await pool.query(`UPDATE nextdoor_messages SET enrichment = TRUE WHERE id = $1`, [lead.id]);
                wlog(workerIndex, `⏭️ skipped at results ${lead.id}`);
                continue;
            }

            // choose-ready means you manually clicked into the right detail page
            if (resultsDecision.action !== "choose-ready") {
                // AUTO OPEN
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
                } else {
                    await pickAndOpenDetail(page, "").catch(() => {});
                }
            }

            // 4) SCRAPE DETAIL
            await page.waitForSelector("body", { timeout: 15000 }).catch(() => {});
            const phones = await scrapeWithRetry(page, 3);

            try {
                if (phones.length) {
                    wlog(workerIndex, `📞 scrapePhoneLinks found ${phones.length} phones`);
                    const id = await insertFamilyTreeNow({
                        lead_id: lead.id,
                        author: lead.author,
                        location: lead.location,
                        description: lead.description,
                        phones,
                        city: lead.city,
                        state: lead.state,
                        lead_type: lead.lead_type,
                        overrideProfessionals,
                    });
                    wlog(workerIndex, `✅ DB insert success -> familytreenow.id = ${id}`);
                } else {
                    const detail = await scrapeWirelessDetail(page).catch(() => ({}));
                    const allPhones = [...(detail.phones || []), ...(detail.mobile_phones || [])];

                    const id = await insertFamilyTreeNow({
                        lead_id: lead.id,
                        author: lead.author,
                        location: lead.location,
                        description: lead.description,
                        phones: allPhones,
                        email: detail.email || null,
                        physical_address: detail.address || null,
                        city: lead.city,
                        state: lead.state,
                        lead_type: lead.lead_type,
                        overrideProfessionals,
                    });

                    wlog(workerIndex, `✅ DB insert success -> familytreenow.id = ${id}`);
                }

                wlog(workerIndex, `✅ completed lead ${lead.id}`);
            } catch (e) {
                wlog(workerIndex, `❌ insert failed for ${lead.id}: ${e.message}`);
            }

            await page.waitForTimeout(1200);
        }

        await browser.close();
        process.send?.({ type: "worker-done", workerIndex });
        process.exit(0);
    }
})();
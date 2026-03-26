"use strict";

require("dotenv").config();
const path = require("path");
const pool = require("./db");
const { chromium } = require("playwright");
const {
    scrapeWirelessDetail,
    scrapePhoneLinks,
} = require("./scrapeHelpers");

const WORKER_INDEX = Number(process.env.WORKER_INDEX || 0);
const PROXY_IP = process.env.PROXY_IP || "";
const USER_ID = Number(process.env.USER_ID);

const PROXY_PORT = 6014;
const PROXY_USER = "smart-y63un4w88laj";
const PROXY_PASS = "4cfTd3peT4OnzGNt";

let seq = 0;
const pending = new Map();

function askMaster(stage, lead, meta = {}) {
    const reqId = `${process.pid}-${Date.now()}-${++seq}`;
    process.send({
        type: "need-decision",
        reqId,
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

function buildFTNSearchUrl(name, city, state) {
    const parts = name.trim().split(/\s+/);
    const last = parts[0];
    const first = parts.slice(1).join(" ");

    return `https://www.familytreenow.com/search/genealogy/results?first=${encodeURIComponent(first)}&last=${encodeURIComponent(last)}&citystatezip=${encodeURIComponent(`${city}, ${state}`)}`;
}

async function warmup(page) {
    console.log("🔥 Warming up...");

    await page.goto("https://ipinfo.io/json", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000 + Math.random() * 2000);

    await page.goto("https://www.reebok.com", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3000 + Math.random() * 3000);

    await page.mouse.wheel(0, 800);
    await page.waitForTimeout(1500);

    await page.goto("https://www.familytreenow.com", {
        waitUntil: "domcontentloaded",
    });

    await page.waitForTimeout(5000 + Math.random() * 3000);
    console.log("✅ Warmup complete");
}

async function scrapePhones(page) {
    let phones = await scrapePhoneLinks(page).catch(() => []);
    if (phones.length) return phones;

    const detail = await scrapeWirelessDetail(page).catch(() => ({}));
    return [
        ...(detail.phones || []),
        ...(detail.mobile_phones || []),
    ].filter(Boolean);
}

async function insertDallas({
                                account_num,
                                owner_name,
                                property_address,
                                property_city,
                                tot_val,
                                phones,
                            }) {
    const phoneStrings = phones.map((p) =>
        typeof p === "string" ? p : p?.number
    ).filter(Boolean);

    const primaryPhone = phoneStrings[0] || null;

    await pool.query(
        `
    INSERT INTO dallas_central_appraisal_district
    (account_num, owner_name1, property_address,
     property_city, tot_val,
     user_id, phone, phones, enriched)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true)
    ON CONFLICT (user_id, account_num)
    DO UPDATE SET
      phone = EXCLUDED.phone,
      phones = EXCLUDED.phones,
      enriched = true;
    `,
        [
            account_num,
            owner_name,
            property_address,
            property_city,
            tot_val,
            USER_ID,
            primaryPhone,
            phoneStrings.length ? phoneStrings : null,
        ]
    );
}

async function runWorker(leads) {
    const userDataDir = `/tmp/dallas-${WORKER_INDEX}-${Date.now()}`;

    const proxy = PROXY_IP
        ? {
            server: `http://${PROXY_IP}:${PROXY_PORT}`,
            username: PROXY_USER,
            password: PROXY_PASS,
        }
        : undefined;

    const context = await chromium.launchPersistentContext(userDataDir, {
        channel: "chrome",
        headless: false,
        viewport: null,
        proxy,
    });

    const page = context.pages()[0] || (await context.newPage());
    await page.bringToFront();

    await warmup(page);

    for (const lead of leads) {
        const {
            ACCOUNT_NUM,
            owner_name,
            property_address,
            property_city,
            tot_val,
        } = lead;

        const decision = await askMaster("lead", {
            owner_name,
            property_address,
            tot_val,
        });

        if (decision.action === "skip") continue;

        let searchName = owner_name;
        if (decision.action === "type" && decision.searchName) {
            searchName = decision.searchName;
        }

        const searchUrl = buildFTNSearchUrl(
            searchName,
            property_city,
            "TX"
        );

        await page.goto(searchUrl, { waitUntil: "domcontentloaded" });

        const resultDecision = await askMaster(
            "results",
            { owner_name },
            { searchUrl }
        );

        if (resultDecision.action === "skip") continue;

        if (resultDecision.action === "choose-ready") {
            await page.waitForSelector("body");
        } else {
            const link = await page.evaluate(() => {
                const a = document.querySelector('a[href*="/record/"]');
                return a?.href || null;
            });

            if (link) {
                await page.goto(link, { waitUntil: "domcontentloaded" });
            }
        }

        const phones = await scrapePhones(page);

        await insertDallas({
            account_num: ACCOUNT_NUM,
            owner_name: searchName,
            property_address,
            property_city,
            tot_val,
            phones,
        });

        console.log(`💾 Saved ${searchName}`);
        await page.waitForTimeout(2000);
    }

    await context.close();
    process.send({ type: "worker-done" });
}

process.on("message", async (msg) => {
    if (msg.type === "start") {
        await runWorker(msg.leads || []);
    }
});
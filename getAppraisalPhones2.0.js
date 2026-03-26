require("dotenv").config();
const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const pool = require("./db");
const { chromium } = require("playwright");

const {
    pickAndOpenDetail,
    scrapeWirelessDetail,
    scrapeBasicResult,
    scrapePhoneLinks,
} = require("./scrapeHelpers");
const { solveTurnstile } = require("./solveTurnstileWith2Captcha");


const USER_ID = 869;
const PROFESSIONAL_NUMBER_TO_CALL = '4436313218';
const COMPANY_NAME = 'Novastar Construction';


// ------------------- Clubhouse Links Terminal Colors -------------------
const c = {
    reset: "\x1b[0m",
    bold: (t) => `\x1b[1m${t}\x1b[0m`,
    blue: (t) => `\x1b[38;2;102;197;255m${t}\x1b[0m`,   // light blue
    pink: (t) => `\x1b[38;2;255;105;180m${t}\x1b[0m`,   // pink
    orange: (t) => `\x1b[38;2;255;165;0m${t}\x1b[0m`,   // orange
    gradient: (t) => {
        const colors = [
            [102, 197, 255], // blue
            [255, 105, 180], // pink
            [255, 165, 0],   // orange
        ];
        return (
            t.split("")
                .map((ch, i) => {
                    const step = Math.floor((i / t.length) * (colors.length - 1));
                    const [r, g, b] = colors[step];
                    return `\x1b[38;2;${r};${g};${b}m${ch}`;
                })
                .join("") + c.reset
        );
    },
};

const readline = require("readline");

function askQuestion(query) {
    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
    });
    return new Promise(resolve => rl.question(query, ans => {
        rl.close();
        resolve(ans.trim());

    }));
}

async function confirmPrompt(question) {
    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
    });
    return new Promise((resolve) => {
        rl.question(`${question} (y=skip / Enter=continue): `, (answer) => {
            rl.close();
            resolve(answer.trim().toLowerCase());
        });
    });
}




// ------------------- Lead Filtering Logic -------------------


// ------------------- Helper functions -------------------



// --- Retry wrapper for phone scraping ---
async function scrapeWithRetry(page, maxRetries = 3) {
    let phones = [];
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        console.log(`📞 Attempt ${attempt} to scrape phone links...`);
        phones = await scrapePhoneLinks(page).catch(() => []);
        if (phones.length) {
            console.log(`✅ Found ${phones.length} phone links on attempt ${attempt}.`);
            return phones;
        }
        console.log(`⚠️ No phones found (attempt ${attempt}). Waiting longer...`);
        await page.waitForTimeout(3000 * attempt); // progressively longer waits
        // refresh DOM context (sometimes helps if JS is re-rendering late)
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await page.waitForTimeout(1500);
    }
    console.log("❌ No phones found after all retries.");
    return phones;
}


// Insert into DB
async function insertDallasCAD({
                                         account_num,
                                         owner_name,
                                         property_address,
                                         property_city,
                                         tot_val,
                                         phones = []
                                     }) {
    try {
        const phoneStrings = (phones || [])
            .map(p => {
                if (!p) return null;
                if (typeof p === 'string') return p;
                if (typeof p === 'object' && p.number) return String(p.number);
                return null;
            })
            .filter(Boolean);

        const primaryPhone = phoneStrings[0] || null;

        const res = await pool.query(
            `
            INSERT INTO dallas_central_appraisal_district
            (account_num, owner_name1, property_address,
             property_city, tot_val,
             user_id, company_name, professionalnumbertocall,
             phone, phones)
            VALUES
            ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
            ON CONFLICT (user_id, account_num)
            DO UPDATE SET
                phone = EXCLUDED.phone,
                phones = EXCLUDED.phones
            RETURNING id;
            `,
            [
                account_num,
                owner_name,
                property_address,
                property_city,
                tot_val,
                USER_ID,
                COMPANY_NAME,
                PROFESSIONAL_NUMBER_TO_CALL,
                primaryPhone,
                phoneStrings.length ? phoneStrings : null
            ]
        );

        console.log(`✅ Saved → dallas_central_appraisal_district.id = ${res.rows[0].id}`);

    } catch (err) {
        console.error("❌ Insert failed:", err.message);
    }
}




// ------------------- MAIN SCRIPT -------------------
(async () => {
    console.log("🚀 Script started...");
    const WS = process.env.MULTILOGIN_WS;

    let browser, context, page;

    if (WS) {
        console.log("🔌 Using Multilogin (CDP)");
        browser = await chromium.connectOverCDP(WS);

        context = browser.contexts()[0] || await browser.newContext();
        page = await context.newPage()
    }  else {
        console.log("🌐 Launching REAL Chrome with residential HTTP proxy (fresh profile)");

        // Always use a fresh profile to avoid Chrome corruption
        const userDataDir = `/tmp/chrome-automation-${Date.now()}`;

        browser = await chromium.launchPersistentContext(userDataDir, {
            channel: "chrome",          // REAL Chrome
            headless: false,
            viewport: null,

            proxy: {
                server: "207.228.203.160:6014",
                username: "smart-y63un4w88laj",
                password: "4cfTd3peT4OnzGNt",
            },







            args: [
                "--disable-blink-features=AutomationControlled",
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-background-networking",
                "--disable-background-timer-throttling",
                "--disable-renderer-backgrounding",
            ],
        });

        context = browser;
        page = context.pages()[0] || await context.newPage();
        await page.bringToFront();

        console.log("✅ Real Chrome launched WITH residential HTTP proxy");
    }

    await page.goto("https://ipinfo.io/json", {
        waitUntil: "domcontentloaded",
        timeout: 60000,
    });

    console.log(await page.textContent("body"));



    console.log("🌱 Starting warm-up from Nike");

// Step 1: Start at your own site
    await page.goto("https://www.reebok.com", {
        waitUntil: "domcontentloaded",
        timeout: 60000,
    });

// Light human dwell
    await page.waitForTimeout(3000 + Math.random() * 2000);

// Gentle scroll
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(1200);
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(1500);


// Step 2: Transition naturally to FTN
    console.log("➡️ Navigating to FamilyTreeNow");
    await page.goto("https://www.familytreenow.com", {
        waitUntil: "domcontentloaded",
        timeout: 60000,
    });

// Let FTN settle

    console.log("🔥 Warm-up complete — entering scrape loop");


// Light dwell only
    await page.waitForTimeout(5000 + Math.random() * 3000);
    await page.waitForSelector("body", { timeout: 15000 }).catch(() => {});
    console.log("🧭 Homepage loaded — starting human-like scrolling...");

// Randomized human-like scroll pattern
    const scrollSteps = Math.floor(6 + Math.random() * 3); // between 6–9 scrolls
    for (let i = 0; i < scrollSteps; i++) {
        const distance = 300 + Math.random() * 600; // varied scroll distance
        await page.mouse.wheel(0, distance);

        // Simulate thinking time / reading time
        const pause = 800 + Math.random() * 2200;
        await page.waitForTimeout(pause);

        // Occasionally move mouse slightly to mimic activity
        const x = 200 + Math.random() * 600;
        const y = 300 + Math.random() * 300;
        await page.mouse.move(x, y, { steps: 8 });
    }

// Sit idle for a realistic dwell time
    const idleTime = 8000 + Math.random() * 7000; // 8–15 seconds
    console.log(`💤 Letting the profile sit idle for ${(idleTime / 1000).toFixed(1)}s...`);
    await page.waitForTimeout(idleTime);





    // Fetch leads
    console.log("🧩 Fetching latest Nextdoor leads from database...");
    let { rows: leads } = await pool.query(`
        SELECT ai."ACCOUNT_NUM",
               ai."OWNER_NAME1",
               ai."STREET_NUM" || ' ' || ai."FULL_STREET_NAME" AS property_address,
               ai."PROPERTY_CITY",
               ay."TOT_VAL"
        FROM dcad_desoto_account_info ai
                 JOIN dcad_desoto_apprl_year ay
                      ON ai."ACCOUNT_NUM" = ay."ACCOUNT_NUM"
                 LEFT JOIN dallas_central_appraisal_district d
                           ON d.account_num = ai."ACCOUNT_NUM"
                               AND d.user_id = 869
        WHERE ai."DIVISION_CD" = 'RES'
          AND ai."OWNER_NAME1" !~* '\\\\m(LLC|INC|CORP|TRUST|LP|LTD)\\\\M'
AND (
    d.enriched IS NULL OR d.enriched = false
)
AND (
    d.skipped IS NULL OR d.skipped = false
)
        ORDER BY ay."TOT_VAL":: NUMERIC DESC;

    `);

    console.log("Fetched from DB:", leads.length, "rows BEFORE isTrueLead filter");
    console.log(leads);



    console.log(`📋 Filtered down to ${leads.length} true service leads.\n`);


    if (!leads.length) {
        console.warn("⚠️ No leads found in nextdoor_messages. Exiting early.");
        await browser.close();
        process.exit(0);
    }

    console.log(`📋 Found ${leads.length} lead(s).\n`);

    // Scrape loop
// ================= SCRAPE LOOP =================
    for (const lead of leads) {
        const {
            ACCOUNT_NUM,
            OWNER_NAME1,
            property_address,
            PROPERTY_CITY,
            TOT_VAL
        } = lead;
        // 🔥 Put it RIGHT HERE
        const name = OWNER_NAME1;
        const city = (PROPERTY_CITY || "").toLowerCase();
        const state = 'TX';
        const account_num = ACCOUNT_NUM;
        const tot_val = TOT_VAL;


        console.log(`
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
👤 Owner: ${name}
📍 Address: ${property_address}, ${city}
💰 Value: ${tot_val}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
`);



        // confirm validity
        // confirm validity
        let response = await confirmPrompt("Skip this lead?");




// SKIP logic (only if strictly y/yes)
        if (response === "y" || response === "yes") {
            console.log(`⏭️  Skipping ${name}\n`);

            await pool.query(
                `
        INSERT INTO dallas_central_appraisal_district
        (account_num, owner_name1, property_address,
         property_city, tot_val,
         user_id, company_name, professionalnumbertocall,
         skipped)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true)
        ON CONFLICT (user_id, account_num)
        DO UPDATE SET skipped = true;
        `,
                [
                    account_num,
                    name,
                    property_address,
                    city,
                    tot_val,
                    USER_ID,
                    COMPANY_NAME,
                    PROFESSIONAL_NUMBER_TO_CALL
                ]
            );

            continue;
        }

        let searchUrl = null;

        try {

            let searchName = name;

            // 🔥 SINGLE FIRST PROMPT
            const firstPrompt = (await askQuestion(
                "Skip this lead? (y=skip / Enter=continue / t=type name): "
            )).trim().toLowerCase();

            if (firstPrompt === "y" || firstPrompt === "yes") {
                console.log(`⏭️ Skipping ${name}\n`);
                continue;
            }



            if (firstPrompt === "t" || firstPrompt === "type") {
                const manual = await askQuestion("✍️  Enter the exact name to search: ");
                if (manual && manual.trim()) {
                    searchName = manual.trim();
                }
            }

            // 🔥 NOW build URL (after prompt logic)
            // Normalize spacing
            searchName = searchName.replace(/\s+/g, " ").trim();

// Split words
            const parts = searchName.split(" ");

// If name looks like "LAST FIRST", flip it
            let first, last;

            if (parts.length >= 2) {
                // assume appraisal format: LAST FIRST [MIDDLE]
                last = parts[0];
                first = parts.slice(1).join(" ");
            } else {
                // fallback safety
                first = parts[0];
                last = "";
            }

            searchUrl = `https://www.familytreenow.com/search/genealogy/results?first=${encodeURIComponent(first)}&last=${encodeURIComponent(last)}&citystatezip=${encodeURIComponent(`${city}, ${state}`)}`;

            console.log(`🔍 Navigating to ${searchUrl}`);
            await page.goto(searchUrl, { waitUntil: "domcontentloaded", timeout: 90000 });
            console.log("📄 Results page loaded.");

            // 🔥 SECOND PROMPT (AFTER results page)
            const detailChoice = (await askQuestion(
                "Open first result automatically? (Enter=yes / c=choose manually): "
            )).trim().toLowerCase();

            // ---------------- MANUAL CHOOSE ----------------
            if (detailChoice === "c" || detailChoice === "choose") {
                console.log("🖱️ Manual choose mode — click the result link yourself.");
                await askQuestion("↩️ Press Enter once the detail page has loaded...");

                await page.waitForSelector("body", { timeout: 15000 }).catch(() => {});
                await page.waitForSelector(".recordTitleBox, .phones, .recordValue", { timeout: 15000 }).catch(() => {});
                await page.waitForTimeout(1000);

                const phones = await scrapeWithRetry(page, 3);

                await insertDallasCAD({
                    account_num,
                    owner_name: searchName,
                    property_address,
                    property_city: city,
                    tot_val,
                    phones
                });

                console.log(`💾 Saved result for ${searchName}`);
                await page.waitForTimeout(2500);
                continue;
            }

            // ---------------- AUTO OPEN ----------------
            console.log("🔍 Proceeding automatically...");
            await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
            await page.waitForSelector("body", { timeout: 10000 }).catch(() => {});
            await page.waitForTimeout(3000);

            const forcedNav = await page.evaluate(() => {
                const sel = [
                    'a[href*="/record/"]',
                    'a[href*="rid="]',
                    "a.btn-success.detail-link",
                ];
                for (const s of sel) {
                    const a = document.querySelector(s);
                    if (a && a.href) return a.href;
                }
                return null;
            });

            if (forcedNav) {
                await page.evaluate(u => (window.location.href = u), forcedNav);
                await page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 90000 }).catch(() => {});
                await page.waitForTimeout(4000);
            }

            const phones = await scrapeWithRetry(page, 3);

            await insertDallasCAD({
                account_num,
                owner_name: searchName,
                property_address,
                property_city: city,
                tot_val,
                phones
            });

            console.log(`💾 Saved result for ${searchName}`);
            await page.waitForTimeout(2500);

        }
        catch (err) {
            console.warn(`⚠️ Navigation failed for ${searchUrl}: ${err.message}`);
            try {
                console.log("🔁 Retrying once...");
                await page.goto(searchUrl, { waitUntil: "domcontentloaded", timeout: 90000 });
                await page.waitForTimeout(9000);
            } catch (retryErr) {
                console.error(`🚫 Still failed to navigate: ${retryErr.message}`);
                continue;
            }
        }
    }



    console.log("✅ Done — all leads processed and stored.");
    //  await browser.close();
    process.exit(0);
})();

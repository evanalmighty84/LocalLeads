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

async function handleProspectOverride({ lead, city, state, description, location }) {
    console.log("\n🧭 PROSPECT MODE");
    console.log("A) Find prospect via A.I. (PDF)");
    console.log("B) Assign to existing user (by name)");
    console.log("C) Enter manual prospect\n");

    const choice = (await askQuestion("Choose A / B / C: "))
        .trim()
        .toLowerCase();

    if (choice === "a") {
        return await prospectFromAI();
    }

    if (choice === "b") {
        return await prospectFromUsers();
    }

    if (choice === "c") {
        return await prospectManualEntry();
    }

    console.log("❌ Invalid choice — continuing without override.");
    return null;
}

async function prospectFromUsers() {
    const nameInput = (await askQuestion("Enter user name (partial ok): "))
        .trim()
        .toLowerCase();

    const { rows } = await pool.query(`
        SELECT id, name, phone_number, company_name
        FROM users
        WHERE LOWER(name) LIKE $1
            LIMIT 5
    `, [`%${nameInput}%`]);

    if (!rows.length) {
        console.log("❌ No users matched that name.");
        return null;
    }

    console.log("\nMatched users:");
    rows.forEach((u, i) => {
        console.log(`[${i}] ${u.name} — ${u.company_name}`);
    });

    const idx = parseInt(await askQuestion("Choose index: "), 10);
    const user = rows[idx];

    if (!user) {
        console.log("❌ Invalid selection.");
        return null;
    }

    console.log(`✅ Prospect override set to ${user.company_name}`);

    return [{
        company_name: user.company_name,
        professionalNumberToCall: user.phone_number
    }];
}
async function prospectManualEntry() {
    const company = await askQuestion("Company name: ");
    const phone = await askQuestion("Phone number: ");

    console.log(`✅ Manual prospect override set to ${company}`);

    return [{
        company_name: company,
        professionalNumberToCall: phone
    }];
}
async function prospectFromAI() {
    const { rows } = await pool.query(`
        SELECT id, name, company_name, phone, networking_source
        FROM pdf_prospects
        ORDER BY company_name
    `);


    if (!rows.length) {
        console.log("❌ No AI prospects found.");
        return null;
    }

    rows.forEach((p, i) => {
        console.log(`[${i}] ${p.name} — ${p.company_name}`);
    });

    const idx = parseInt(await askQuestion("Choose prospect: "), 10);
    const p = rows[idx];

    if (!p) return null;

    console.log(`✅ AI Prospect override set to ${p.company_name}`);

    return [{
        company_name: p.company_name,
        professionalNumberToCall: p.phone,
        networking_source: p.networking_source
    }];

}

// ------------------- Lead Filtering Logic -------------------
function isTrueLead(lead) {
    const desc = (lead.description || "").toLowerCase();
    const type = (lead.lead_type || "").toLowerCase();

    // only match real service categories
    const validTypes = [
        "pool", "plumber", "handyman", "lawn_care",
        "electrician", "painter", "roofer", "pest_control",
        "general_contractor", "junk_removal", "house_cleaner",
        "pet_sitter", "realtor", "mover", "hvac","christmas_lights"
    ];

    const isValidType = validTypes.some(t => type.includes(t));
    if (!isValidType) return false;

    // looks like a request (lead-seeking)
    const requestKeywords = [
        "need", "help", "looking for", "seeking", "recommend",
        "anyone know",
        "anybody know",
        "is there",
        "help",
        "iso", "help me find",
        "knows anyone",
        "can anyone recommend",
        "can someone", "does anyone", "in search of"
    ];


    const offerKeywords = [
        "i can", "we do", "my company", "offering", "available for",
        "we provide", "call me", "dm me", "text me", "i offer"
    ];

    const looksLikeRequest = requestKeywords.some(k => desc.includes(k));
    const looksLikeOffer = offerKeywords.some(k => desc.includes(k));

    return isValidType && looksLikeRequest && !looksLikeOffer;
}


// ------------------- Helper functions -------------------
function formatNextdoorInfo(leadId, name, description, leadType, city, location) {
    const cleanDesc = (description || "").replace(/\s+/g, " ").trim();
    const typeLabel = leadType
        ? c.bold(c.orange(leadType.toUpperCase()))
        : "UNKNOWN";

    return `
${c.gradient("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")}
👤  Lead Name: ${c.pink(name || "Unknown")}
📍  Location: ${c.blue(
        [city, location].filter(Boolean).join(" — ") || "Unknown"
    )}
💬  ${c.blue(cleanDesc)}
🏷️  Type: ${typeLabel}
🆔  Lead ID: ${c.orange(leadId)}
${c.gradient("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")}
`;
}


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
async function insertFamilyTreeNow({
                                       lead_id,
                                       author,
                                       location,
                                       description,
                                       phones = [],              // full list (strings OR {number,type})
                                       email,
                                       physical_address,
                                       city,
                                       state,
                                       lead_type,
                                       overrideProfessionals = null
                                   }) {
    try {
        // Normalize phones to an array of strings
        const phoneStrings = (phones || [])
            .map(p => {
                if (!p) return null;
                if (typeof p === 'string') return p;
                if (typeof p === 'object' && p.number) return String(p.number);
                return null;
            })
            .filter(Boolean);

        // Choose a "primary" phone to store in the single phone column
        const primaryPhone =
            phoneStrings.find(n => /(^|\b)(cell|mobile|wireless)(\b|$)/i.test(n)) ||
            phoneStrings[0] ||
            null;

        // 🔎 Match a professional by industry + city from *users* table
        // =========================================
//  MULTI-MATCH PROFESSIONAL MATCHING LOGIC
//  Supports multiple company_name + phone
//  Puts results into text[] columns
// =========================================

        const { rows: pros } = await pool.query(`
    SELECT id, name, phone_number, company_name, industry, subscribed_areas
    FROM users
    WHERE phone_number IS NOT NULL
`);

        const cityNorm = city?.trim().toLowerCase();

// Normalize lead_type (supports comma-separated or array)
        const typeNorms = (lead_type || "")
            .split(",")
            .map(t => t.trim().toLowerCase())
            .filter(Boolean);

// -----------------------------------------
// 🚀 NEW: collect ALL matching professionals
// -----------------------------------------
        let matches = [];

        if (overrideProfessionals?.length) {
            matches = overrideProfessionals;
            console.log("🧭 Using MANUAL prospect override");
        } else {


            for (const u of pros) {
                // Normalize user's industry field
                const userIndustries = Array.isArray(u.industry)
                    ? u.industry.map(i => i?.toLowerCase().trim()).filter(Boolean)
                    : (u.industry || "")
                        .split(",")
                        .map(i => i.trim().toLowerCase())
                        .filter(Boolean);

                // Normalize user's subscribed areas
                const userAreas = Array.isArray(u.subscribed_areas)
                    ? u.subscribed_areas.map(a => a?.toLowerCase().trim()).filter(Boolean)
                    : (u.subscribed_areas || "")
                        .split(",")
                        .map(a => a.trim().toLowerCase())
                        .filter(Boolean);

                const industryOK = userIndustries.some(ind => typeNorms.includes(ind));
                const cityOK = userAreas.includes(cityNorm);

                console.log(
                    `🧩 Checking user ${u.company_name || u.name || u.id}:`,
                    "\n   User industries:", userIndustries,
                    "\n   User areas:", userAreas,
                    "\n   Lead types:", typeNorms,
                    "\n   Lead city:", cityNorm,
                    "\n   → Industry match:", industryOK,
                    " | City match:", cityOK
                );

                if (industryOK && cityOK) {
                    matches.push({
                        company_name: u.company_name || null,
                        professionalNumberToCall: u.phone_number || null,
                    });
                }
            }
        }

// -----------------------------------------
// 🚀 Convert matches → arrays
// -----------------------------------------
        const companyNames = matches.map(m => m.company_name);
        const proNumbers = matches.map(m => m.professionalNumberToCall);

        console.log("🔎 FINAL MATCHES FOUND:", matches);

// -----------------------------------------
// 🚀 Insert into familytreenow (arrays safe)
// -----------------------------------------
        console.log('🧠 Inserting into familytreenow with data:', {
            lead_id, author, city, state, primaryPhone, phoneStrings
        });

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

        console.log(`✅ DB insert success → familytreenow.id = ${res.rows[0].id}`);

        await pool.query(
            `UPDATE nextdoor_messages SET enrichment = true WHERE id = $1`,
            [lead_id]
        );

// -----------------------------------------
// 🚀 Improved logging summary
// -----------------------------------------
        if (matches.length > 0) {
            console.log(
                `📇 Saved lead for ${lead_type || 'UNKNOWN'} in ${city || 'UNKNOWN'} — matched:`
            );

            matches.forEach((m, i) => {
                console.log(`   → ${m.company_name} (${m.professionalNumberToCall})`);
            });
        } else {
            console.log(
                `💾 Saved lead for ${lead_type || 'UNKNOWN'} in ${city || 'UNKNOWN'} — no matching professional.`
            );
        }

    } catch (err) {
        console.error("❌ DB Insert failed:", err.message || err);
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
                server: "http://207.228.200.157:6014",
                username: "smart-y63un4w88laj",
                password: "4cfTd3peT4OnzGNt",
            },
            //207.228.203.160
            //207.228.200.157
            //75.75.255.53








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
        SELECT
            id,
            state,
            city,
            description,
            timestamp,
            author,
            location,
            post_url,
            lead_type
        FROM nextdoor_messages

        WHERE (
            lead_type ILIKE '%hvac%'
            OR lead_type ILIKE '%electrician%'
           OR lead_type ILIKE '%plumber%'
            )
           AND  state = 'VA'

         AND enrichment IS NULL
        ORDER BY timestamp DESC
            LIMIT 300;


    `);

    console.log("Fetched from DB:", leads.length, "rows BEFORE isTrueLead filter");
    console.log(leads);

    /*   leads = leads.filter(isTrueLead);*/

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
            id,
            author: name,   // <— FIXED
            city,
            state,
            description,
            lead_type,
            location
        } = lead;

        let searchName = name || "";

        let overrideProfessionals = null;
        console.log(
            formatNextdoorInfo(id, name, description, lead.lead_type, city, location)
        );
        const firstPrompt = (await askQuestion(
            "Skip? (y=skip / b=bad lead / Enter=continue / t=type / p=prospect): "
        )).trim().toLowerCase();


        if (firstPrompt === "y" || firstPrompt === "yes") {
            console.log(`⏭️ Skipping ${name}\n`);
            await pool.query(
                `UPDATE nextdoor_messages SET enrichment = TRUE WHERE id = $1;`,
                [id]
            );
            continue;
        }
        if (firstPrompt === "b" || firstPrompt === "bad") {
            console.log(`🚫 Marking ${name} as BAD lead.\n`);

            await pool.query(
                `UPDATE nextdoor_messages 
         SET enrichment = FALSE 
         WHERE id = $1;`,
                [id]
            );

            continue;
        }

        if (firstPrompt === "t" || firstPrompt === "type") {
            const manual = await askQuestion("✍️ Enter the exact name to search: ");
            if (manual && manual.trim()) {
                searchName = manual.trim();
            }
        }

        if (firstPrompt === "p" || firstPrompt === "prospect") {
            lead.lead_type = "prospect";
            overrideProfessionals = await handleProspectOverride({
                lead,
                city,
                state,
                description,
                location
            });
        }










        // 🔥 NOW build URL (after prompt logic)
        // Normalize spacing
        searchName = searchName.replace(/\s+/g, " ").trim();

        const parts = searchName.split(" ").filter(Boolean);

        let first = parts[0] || "";
        let last = parts.slice(1).join(" ") || "";
        const searchUrl = `https://www.familytreenow.com/search/genealogy/results?first=${encodeURIComponent(first)}&last=${encodeURIComponent(last)}&citystatezip=${encodeURIComponent(`${city}, ${state}`)}`;

        console.log(`🔍 Navigating to ${searchUrl}`);
        await page.waitForTimeout(500);

        try {
            await page.goto(searchUrl, { waitUntil: "domcontentloaded", timeout: 90000 });
            console.log("📄 Results page loaded.");

            const choice = (await askQuestion("➡️ Continue to details page? (Enter = yes, s = skip, c = choose): ")).trim().toLowerCase();

            // ---------------- OPTION: SKIP ----------------
            if (choice === "s" || choice === "skip") {
                console.log("⏭️ Skipping this lead.\n");
                continue;
            }

            // ---------------- OPTION: CHOOSE (MANUAL) ----------------
            if (choice === "c" || choice === "choose") {
                console.log("🖱️ Manual choose mode — click the result link yourself.");
                await askQuestion("   ↩️ Press Enter once the detail page has loaded and is ready to scrape...");

                // wait for detail page selectors
                await page.waitForSelector("body", { timeout: 15000 }).catch(() => {});
                await page.waitForSelector(".recordTitleBox, .phones, .recordValue", { timeout: 15000 }).catch(() => {});
                await page.waitForTimeout(1000);

                console.log("📞 Scraping phone links...");
                const phones = await scrapeWithRetry(page, 3);

                if (phones.length) {
                    console.log(`✅ Found ${phones.length} phone links.`);
                    await insertFamilyTreeNow({
                        lead_id: id,
                        author: name,
                        location,
                        description,
                        phones,
                        city,
                        state,
                        lead_type: lead.lead_type,
                        overrideProfessionals

                    });
                } else {
                    console.log("📞 No phone links — running deeper scrape...");
                    const detail = await scrapeWirelessDetail(page).catch(() => ({}));
                    const allPhones = [...(detail.phones || []), ...(detail.mobile_phones || [])];
                    await insertFamilyTreeNow({
                        lead_id: id,
                        author: name,
                        location,
                        description,
                        phones: allPhones,
                        email: detail.email || null,
                        physical_address: detail.address || null,
                        city,
                        state,
                        lead_type: lead.lead_type,
                        overrideProfessionals
                    });

                    await fsp.writeFile(
                        `ftn_output_${id}.json`,
                        JSON.stringify({ name, city, result: detail }, null, 2)
                    );
                }

                console.log(`💾 Saved result for ${name} (${city})`);
                await page.waitForTimeout(2500);
                continue; // go to next lead
            }

            // ---------------- OPTION: AUTO (ENTER / YES) ----------------
            console.log("🔍 Proceeding to details page automatically...");
            await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
            await page.waitForSelector("body", { timeout: 10000 }).catch(() => {});
            await page.waitForTimeout(3000);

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
                console.log("➡️ Found record link. Navigating safely...");
                await page.evaluate(u => (window.location.href = u), forcedNav);
                await page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 90000 }).catch(() => {});
                await page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
                await page.waitForSelector("body", { timeout: 15000 }).catch(() => {});
                await page.waitForTimeout(4000);
            } else {
                console.log("⚠️ No direct record link found — trying pickAndOpenDetail()");
                await pickAndOpenDetail(page, "").catch(() => {});
            }

            await page.waitForSelector("body", { timeout: 15000 }).catch(() => {});
            await page.waitForSelector(".recordTitleBox, .phones, .recordValue", { timeout: 15000 }).catch(() => {});
            await page.waitForTimeout(1000);

            console.log("📞 Scraping phone links...");
            const phones = await scrapeWithRetry(page, 3);

            if (phones.length) {
                console.log(`✅ Found ${phones.length} phone links.`);
                await insertFamilyTreeNow({
                    lead_id: id,
                    author: name,
                    location,
                    description,
                    phones,
                    city,
                    state,
                    lead_type: lead.lead_type,
                    overrideProfessionals
                });
            } else {
                console.log("📞 No phone links — running deeper scrape...");
                const detail = await scrapeWirelessDetail(page).catch(() => ({}));
                const allPhones = [...(detail.phones || []), ...(detail.mobile_phones || [])];
                await insertFamilyTreeNow({
                    lead_id: id,
                    author: name,
                    location,
                    description,
                    phones: allPhones,
                    email: detail.email || null,
                    physical_address: detail.address || null,
                    city,
                    state,
                    lead_type: lead.lead_type,
                    overrideProfessionals
                });

                await fsp.writeFile(
                    `ftn_output_${id}.json`,
                    JSON.stringify({ name, city, result: detail }, null, 2)
                );
            }

            console.log(`💾 Saved result for ${name} (${city})`);
            await page.waitForTimeout(2500);
        } catch (err) {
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

    console.log("✅ Done — all leads processed and stored.\n");
    // await browser.close();
    process.exit(0);


    console.log("✅ Done — all leads processed and stored.");
    //  await browser.close();
    process.exit(0);
})();

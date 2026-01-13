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
function isTrueLead(lead) {
    const desc = (lead.description || "").toLowerCase();
    const type = (lead.lead_type || "").toLowerCase();

    // only match real service categories
    const validTypes = [
        "pool", "plumber", "handyman", "lawn_care",
        "electrician", "painter", "roofer", "pest_control",
        "general_contractor", "junk_removal", "house_cleaner",
        "pet_sitter", "realtor", "mover", "hvac"
    ];

    const isValidType = validTypes.some(t => type.includes(t));
    if (!isValidType) return false;

    // looks like a request (lead-seeking)
    const requestKeywords = [
        "need", "looking for", "seeking", "recommend", "anyone know",
        "iso", "help me find", "can someone", "does anyone", "in search of"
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
function formatNextdoorInfo(leadId, name, description, leadType) {
    const cleanDesc = (description || "").replace(/\s+/g, " ").trim();
    const typeLabel = leadType
        ? c.bold(c.orange(leadType.toUpperCase()))
        : "UNKNOWN";

    return `
${c.gradient("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")}
👤  Lead Name: ${c.pink(name || "Unknown")}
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
        const { rows: pros } = await pool.query(`
            SELECT id, name, phone_number, company_name, industry, subscribed_areas
            FROM users
            WHERE phone_number IS NOT NULL
        `);


        const cityNorm = city?.trim().toLowerCase();
        const typeNorms = (lead_type || "")
            .split(",")
            .map(t => t.trim().toLowerCase())
            .filter(Boolean);

        let match = null;

        for (const u of pros) {
            // 🧩 Normalize user's industry and subscribed areas
            // Support both array and comma-separated string formats
            const userIndustries = Array.isArray(u.industry)
                ? u.industry.map(i => i?.toLowerCase().trim()).filter(Boolean)
                : (u.industry || "")
                    .split(",")
                    .map(i => i.trim().toLowerCase())
                    .filter(Boolean);

            const userAreas = Array.isArray(u.subscribed_areas)
                ? u.subscribed_areas.map(a => a?.toLowerCase().trim()).filter(Boolean)
                : (u.subscribed_areas || "")
                    .split(",")
                    .map(a => a.trim().toLowerCase())
                    .filter(Boolean);

            // ✅ Match if *any* of the lead types overlap a user's industries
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
                match = {
                    company_name: u.company_name || null,
                    professionalNumberToCall: u.phone_number || null,
                };
                break;
            }
        }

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
                match ? match.company_name : null,
                match ? match.professionalNumberToCall : null,
                phoneStrings.length ? phoneStrings : null,
                state || null,
            ]
        );

        console.log(`✅ DB insert success → familytreenow.id = ${res.rows[0].id}`);
        await pool.query(`UPDATE nextdoor_messages SET enrichment = true WHERE id = $1`, [lead_id]);


        if (match) {
            console.log(
                `📇 Saved lead for ${lead_type || 'UNKNOWN'} in ${city || 'UNKNOWN'} — ` +
                `matched ${match.company_name} (${match.professionalNumberToCall}).`
            );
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
    console.log(`🔍 Checking MULTILOGIN_WS = ${WS ? "✅ found" : "❌ missing"}`);

    if (!WS) {
        console.error("❌ MULTILOGIN_WS not set.");
        process.exit(1);
    }

    console.log("🔌 Connecting to Multilogin CDP...");
    const browser = await chromium.connectOverCDP(WS).catch((e) => {
        console.error("⚠️ Could not connect:", e.message);
        process.exit(1);
    });

    const context = browser.contexts()[0];
    const page = context.pages()[0] || (await context.newPage());
    await page.bringToFront();
    console.log("✅ Connected. Continuing scrape setup...\n");
    // 🧊 Warm-up Phase — simulate a human browsing FamilyTreeNow before scraping
    console.log("🔥 Warming up FamilyTreeNow profile...");
    await page.goto("https://www.familytreenow.com", { waitUntil: "domcontentloaded" });

// Ensure the page is fully loaded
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

    console.log("✅ Warm-up complete. Proceeding to first search...\n");


    // Fetch leads
    console.log("🧩 Fetching latest Nextdoor leads from database...");
    let { rows: leads } = await pool.query(`
        SELECT id, author AS name, city, state, lead_type, description, location
        FROM nextdoor_messages
        WHERE enrichment = false
          AND state = 'TX'
          AND DATE(timestamp) >= CURRENT_DATE - INTERVAL '1 day'
        ORDER BY timestamp DESC
            LIMIT 100;
    `);

    leads = leads.filter(isTrueLead);

    console.log(`📋 Filtered down to ${leads.length} true service leads.\n`);











    if (!leads.length) {
        console.warn("⚠️ No leads found in nextdoor_messages. Exiting early.");
        await browser.close();
        process.exit(0);
    }

    console.log(`📋 Found ${leads.length} lead(s).\n`);

    // Scrape loop
    for (const lead of leads) {
        const { id, name, city, state, description, lead_type, location } = lead;

        console.log(formatNextdoorInfo(id, name, description, lead_type));
        // 🟡 Ask if this looks like a valid lead before continuing
        const response = await confirmPrompt("Skip this lead?");
        if (response === "y" || response === "yes") {
            console.log(`⏭️  Skipping lead ID ${id} (${name})\n`);

            // 🧩 Optional: mark as enriched so it doesn't get reprocessed
            await pool.query(
                `UPDATE nextdoor_messages SET enrichment = TRUE WHERE id = $1;`,
                [id]
            );

            continue; // move on to the next lead
        }



        const [first, ...rest] = (name || "").split(" ");
        const last = rest.join(" ");
        const searchUrl = `https://www.familytreenow.com/search/genealogy/results?first=${encodeURIComponent(first)}&last=${encodeURIComponent(last)}&citystatezip=${encodeURIComponent(`${city}, ${state}`)}`;

        console.log(`🔍 Navigating to ${searchUrl}`);
        await page.waitForTimeout(500); // small pause before navigation

        try {
            await page.goto(searchUrl, {
                waitUntil: "domcontentloaded",
                timeout: 90000,
            });

            // wait for network to calm down, just to be sure the page is fully ready
            await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
            await page.waitForSelector("body", { timeout: 10000 }).catch(() => {});
            await page.waitForTimeout(3000); // give the DOM a bit more time

        } catch (err) {
            console.warn(`⚠️ Navigation failed for ${searchUrl}: ${err.message}`);
            // Optional retry logic:
            try {
                console.log("🔁 Retrying once...");
                await page.goto(searchUrl, {
                    waitUntil: "domcontentloaded",
                    timeout: 90000,
                });
                await page.waitForTimeout(3000);
            } catch (retryErr) {
                console.error(`🚫 Still failed to navigate: ${retryErr.message}`);
                continue; // skip this lead instead of freezing
            }
        }


        // Look for detail link
        // at office with low internet speeds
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
// at home with high internet this probably works fine like 2.0 did
        if (forcedNav) {
            console.log("➡️ Found record link. Navigating safely...");

            await page.evaluate(u => (window.location.href = u), forcedNav);
            await page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 90000 }).catch(() => {});
            await page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
            await page.waitForSelector("body", { timeout: 15000 }).catch(() => {});
            await page.waitForTimeout(4000); // extra grace period before scraping
        } else {
            console.log("⚠️ No detail link found — trying pickAndOpenDetail()");
            await pickAndOpenDetail(page, "").catch(() => {});
        }


        await page.waitForSelector("body", { timeout: 15000 }).catch(() => {});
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
                lead_type,
            });
            continue;
        }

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
            lead_type,
        });

        await fsp.writeFile(
            `ftn_output_${id}.json`,
            JSON.stringify({ name, city, result: detail }, null, 2)
        );

        console.log(`💾 Saved result for ${name} (${city})`);
        await page.waitForTimeout(2500);
    }

    console.log("✅ Done — all leads processed and stored.\n");
    await browser.close();
    process.exit(0);
})();

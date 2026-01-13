require("dotenv").config();
const fs = require("fs");
const path = require("path");
const fsp = require("fs/promises");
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
    blue: (t) => `\x1b[38;2;102;197;255m${t}\x1b[0m`,
    pink: (t) => `\x1b[38;2;255;105;180m${t}\x1b[0m`,
    orange: (t) => `\x1b[38;2;255;165;0m${t}\x1b[0m`,
    gradient: (t) => {
        const colors = [
            [102, 197, 255], [255, 105, 180], [255, 165, 0],
        ];
        return (
            t.split("").map((ch, i) => {
                const step = Math.floor((i / t.length) * (colors.length - 1));
                const [r, g, b] = colors[step];
                return `\x1b[38;2;${r};${g};${b}m${ch}`;
            }).join("") + c.reset
        );
    },
};

function formatNextdoorInfo(leadId, description, leadType) {
    const cleanDesc = (description || "").replace(/\s+/g, " ").trim();
    const typeLabel = leadType ? c.bold(c.orange(leadType.toUpperCase())) : "UNKNOWN";
    return `
${c.gradient("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")}
💬  ${c.blue(cleanDesc)}
🏷️  Type: ${typeLabel}
🆔  Lead ID: ${c.orange(leadId)}
${c.gradient("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")}
`;
}

// ------------------- DB Insert Helper -------------------
async function insertFamilyTreeNow({
                                       lead_id,
                                       author,
                                       location,
                                       description,
                                       phones = [],
                                       email,
                                       physical_address,
                                       city,
                                       lead_type,
                                   }) {
    try {
        // 🧩 Match a professional by city + industry
        const { rows: users } = await pool.query(`
            SELECT id, name, phone_number, company_name, industry, subscribed_areas
            FROM basicusers
            WHERE text_queue_enabled = true
              AND phone_number IS NOT NULL
        `);

        const cityNorm = city?.trim().toLowerCase();
        const typeNorm = lead_type?.trim().toLowerCase();

        let match = null;
        for (const user of users) {
            const industryMatch =
                Array.isArray(user.industry) &&
                user.industry.some(ind => ind && ind.toLowerCase() === typeNorm);

            const cityMatch =
                Array.isArray(user.subscribed_areas) &&
                user.subscribed_areas.some(a => a && a.toLowerCase() === cityNorm);

            if (industryMatch && cityMatch) {
                match = {
                    company_name: user.company_name || null,
                    professionalNumberToCall: user.phone_number,
                };
                break;
            }
        }

        await pool.query(
            `
            INSERT INTO familytreenow
              (lead_id, author, location, description, phones, email,
               physical_address, city, lead_type, company_name, professionalNumberToCall)
            VALUES
              ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        `,
            [
                lead_id || null,
                author || null,
                location || null,
                description || null,
                phones.length ? phones : null,
                email || null,
                physical_address || null,
                city || null,
                lead_type || null,
                match ? match.company_name : null,
                match ? match.professionalNumberToCall : null,
            ]
        );

        if (match) {
            console.log(
                `📇 Saved lead for ${c.orange(lead_type)} in ${c.blue(city)} — matched ${c.pink(match.company_name)} (${c.orange(match.professionalNumberToCall)}).`
            );
        } else {
            console.log(
                `💾 Saved lead for ${c.orange(lead_type)} in ${c.blue(city)} — ${c.pink("no matching professional")}.`
            );
        }
    } catch (err) {
        console.error("❌ DB Insert failed:", err.message || err);
    }
}

// ------------------- MAIN SCRAPER -------------------
(async () => {
    const WS = process.env.MULTILOGIN_WS;
    if (!WS) {
        console.error("❌ MULTILOGIN_WS not set.");
        process.exit(1);
    }

    console.log(`🔌 Connecting to Multilogin CDP: ${WS}`);
    const browser = await chromium.connectOverCDP(WS);
    const context = browser.contexts()[0];
    const page = context.pages()[0] || (await context.newPage());
    await page.bringToFront();
    console.log("✅ Connected to Multilogin session.\n");

    const { rows: leads } = await pool.query(`
        SELECT id, author AS name, city, lead_type, description
        FROM nextdoor_messages
        ORDER BY timestamp DESC
            LIMIT 5;
    `);

    console.log(`📋 Found ${leads.length} leads.\n`);

    for (const lead of leads) {
        const { id, name, city, description, lead_type } = lead;
        console.log(formatNextdoorInfo(id, description, lead_type));

        const [first, ...rest] = (name || "").split(" ");
        const last = rest.join(" ");
        const target = `https://www.familytreenow.com/search/genealogy/results?first=${encodeURIComponent(first)}&last=${encodeURIComponent(last)}&citystatezip=${encodeURIComponent(city)}`;

        console.log(`🔍 Searching for ${name} (${city})`);
        await page.evaluate((u) => (window.location.href = u), target);
        await page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 90000 }).catch(() => {});
        await page.waitForTimeout(4000);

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
            console.log("➡️ Navigating to detail page...");
            await page.evaluate((u) => (window.location.href = u), forcedNav);
            await page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
            await page.waitForTimeout(2000);
        } else {
            console.log("⚠️ No detail link found — fallback to pickAndOpenDetail()");
            await pickAndOpenDetail(page, "").catch(() => {});
        }

        console.log("📞 Checking for phone links...");
        const phones = await scrapePhoneLinks(page).catch(() => []);
        if (phones.length) {
            await insertFamilyTreeNow({ lead_id: id, author: name, description, phones, city, lead_type });
            continue;
        }

        console.log("📞 Running deeper scrape...");
        const detail = await scrapeWirelessDetail(page).catch(() => ({}));
        const allPhones = [...(detail.phones || []), ...(detail.mobile_phones || [])];
        await insertFamilyTreeNow({
            lead_id: id,
            author: name,
            description,
            phones: allPhones,
            email: detail.email || null,
            physical_address: detail.address || null,
            city,
            lead_type,
        });

        await page.waitForTimeout(2500);
    }

    console.log("✅ Done — all leads processed and stored.");
})();

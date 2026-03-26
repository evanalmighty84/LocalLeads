require("dotenv").config();
const pool = require("./db");
const { chromium } = require("playwright");

const {
    pickAndOpenDetail,
    scrapeWirelessDetail,
    scrapePhoneLinks,
} = require("./scrapeHelpers");

const USER_ID = 869;

// ---------------- PROXY ----------------
const PROXY_CONFIG = {
    server: "http://207.228.200.157:6014",
    username: "smart-y63un4w88laj",
    password: "4cfTd3peT4OnzGNt",
};

// ---------------- INSERT ----------------
async function insertDallasCAD(data) {
    try {
        const phoneStrings = (data.phones || [])
            .map(p => (typeof p === "object" ? p.number : p))
            .filter(Boolean);

        const primaryPhone = phoneStrings[0] || null;

        await pool.query(
            `
            INSERT INTO DallasCentralAppraisalDistrict
            (user_id, account_number, owner_name, owner_address,
             property_address, city, state, total_value,
             phone, phones)
            VALUES
            ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
            ON CONFLICT (account_number) DO NOTHING;
            `,
            [
                USER_ID,
                data.account_number,
                data.owner_name,
                data.owner_address,
                data.property_address,
                data.city,
                data.state,
                data.total_value,
                primaryPhone,
                phoneStrings.length ? phoneStrings : null
            ]
        );

        console.log(`✅ Inserted ${data.owner_name}`);
    } catch (err) {
        console.error("❌ Insert failed:", err.message);
    }
}

// ---------------- SCRAPE RETRY ----------------
async function scrapeWithRetry(page) {
    let phones = [];

    for (let i = 1; i <= 3; i++) {
        phones = await scrapePhoneLinks(page).catch(() => []);
        if (phones.length) return phones;
        await page.waitForTimeout(2500 * i);
    }

    return phones;
}

// ---------------- WARMUP ----------------
async function warmupBrowser(page) {
    console.log("🌡 Warming up browser...");

    await page.goto("https://www.clubhouselinks.com", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3000);

    await page.mouse.wheel(0, 3000);
    await page.waitForTimeout(2000);

    await page.goto("https://www.familytreenow.com", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(4000);
}

// ---------------- MAIN ----------------
(async () => {
    console.log("🚀 Starting DCAD → FTN → Insert Worker");

    // Pull luxury DCAD records
    const { rows } = await pool.query(`
        SELECT ai."ACCOUNT_NUM",
               ai."OWNER_NAME1",
               ai."STREET_NUM" || ' ' || ai."FULL_STREET_NAME" AS property_address,
               ai."PROPERTY_CITY",
               ay."TOT_VAL"
        FROM dcad_desoto_account_info ai
                 JOIN dcad_desoto_apprl_year ay
                      ON ai."ACCOUNT_NUM" = ay."ACCOUNT_NUM"
        WHERE ai."DIVISION_CD" = 'RES'
          AND ai."OWNER_NAME1" !~* '\\m(LLC|INC|CORP|TRUST|LP|LTD)\\M'
        ORDER BY ay."TOT_VAL":: NUMERIC DESC;


    `);

    if (!rows.length) {
        console.log("⚠ No DCAD records found.");
        process.exit(0);
    }

    const browser = await chromium.launch({
        channel: "chrome",
        headless: false,
        proxy: PROXY_CONFIG
    });

    const context = await browser.newContext();
    const page = await context.newPage();

    await warmupBrowser(page);

    for (const record of rows) {
        const name = record.OWNER_NAME1;
        const city = record.PROPERTY_CITY;
        const state = record.OWNER_STATE;
        const account = record.ACCOUNT_NUM;

        if (!name || !city) continue;

        console.log(`\n🔎 Searching ${name} — ${city}`);

        const [first, ...rest] = name.split(" ");
        const last = rest.join(" ");

        const searchUrl =
            `https://www.familytreenow.com/search/genealogy/results?first=${encodeURIComponent(first)}&last=${encodeURIComponent(last)}&citystatezip=${encodeURIComponent(`${city}, ${state}`)}`;

        try {
            await page.goto(searchUrl, { waitUntil: "domcontentloaded", timeout: 60000 });

            await pickAndOpenDetail(page, state).catch(() => {});
            await page.waitForTimeout(3000);

            let phones = await scrapeWithRetry(page);

            if (!phones.length) {
                const detail = await scrapeWirelessDetail(page).catch(() => ({}));
                phones = detail.phones || [];
            }

            await insertDallasCAD({
                account_number: account,
                owner_name: name,
                owner_address: record.OWNER_ADDRESS_LINE1,
                property_address: `${record.STREET_NUM} ${record.FULL_STREET_NAME}`,
                city,
                state,
                total_value: record.TOT_VAL,
                phones
            });

        } catch (err) {
            console.warn(`⚠ Failed for ${name}: ${err.message}`);
        }

        await page.waitForTimeout(3000);
    }

    console.log("🏁 Finished DCAD enrichment.");
    await browser.close();
    process.exit(0);
})();

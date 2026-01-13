// fixHVACMislabels.js
require("dotenv").config();
const { Pool } = require("pg");

const pool = new Pool({
    user: process.env.DB_USER || "u33njb102j0u34",
    host: process.env.DB_HOST || "cd27da2sn4hj7h.cluster-czrs8kj4isg7.us-east-1.rds.amazonaws.com",
    database: process.env.DB_NAME || "d65u30168cmrfd",
    password: process.env.DB_PASSWORD || "p5b557ec255a19888a4da1ae53d1408d0167f02c01e289c9f74f54af2515419e8",
    port: process.env.DB_PORT || 5432,
    ssl: { rejectUnauthorized: false },
});

// ✅ fixed version of your keywordClassifier
function fixedKeywordClassifier(text = "") {
    const lower = text.toLowerCase();

    if (lower.includes("paint") || lower.includes("drywall") || lower.includes("stain") || lower.includes("texture"))
        return "painter";
    if (lower.includes("pool") || lower.includes("spa"))
        return "pool";
    if (lower.includes("plumb") || lower.includes("toilet") || lower.includes("faucet") || lower.includes("leak") || lower.includes("drain"))
        return "plumber";
    if (lower.includes("roof") || lower.includes("shingle") || lower.includes("gutter"))
        return "roofer";
    if (
        lower.includes("mow") || lower.includes("yard") || lower.includes("lawn") ||
        lower.includes("landscap") || lower.includes("hedge") || lower.includes("bush") ||
        lower.includes("tree") || lower.includes("trim") || lower.includes("mulch") ||
        lower.includes("weeds") || lower.includes("grass") || lower.includes("sprinkler") ||
        lower.includes("garden") || lower.includes("leaf") || lower.includes("cleanup")
    )
        return "lawn_care";

    // 🧠 fixed HVAC logic: avoids matching "background" etc.
    if (
        /\bhvac\b/.test(lower) ||
        /\b(a\/c|a-c|air\s*condition|aircondition|heating|cooling)\b/.test(lower)
    )
        return "hvac";

    if (lower.includes("clean") || lower.includes("maid") || lower.includes("housekeeper"))
        return "house_cleaner";
    if (lower.includes("dog") || lower.includes("cat") || lower.includes("pet") || lower.includes("boarding") || lower.includes("walk"))
        return "pet_sitter";
    if (lower.includes("junk") || lower.includes("haul") || lower.includes("debris") || lower.includes("trash") || lower.includes("dump") || lower.includes("pickup"))
        return "junk_removal";
    if (lower.includes("handyman") || lower.includes("fix") || lower.includes("repair") || lower.includes("install") || lower.includes("mount") || lower.includes("assemble"))
        return "handyman";
    if (
        lower.includes("realtor") || lower.includes("real estate") || lower.includes("agent") || lower.includes("broker") ||
        (lower.includes("buy") && lower.includes("house")) || (lower.includes("sell") && lower.includes("home"))
    )
        return "realtor";
    if (lower.includes("electric") || lower.includes("outlet") || lower.includes("light") || lower.includes("wiring") || lower.includes("breaker") || lower.includes("fan") || lower.includes("fixture"))
        return "electrician";
    if (
        lower.includes("kitchen") || lower.includes("bathroom") || lower.includes("remodel") ||
        lower.includes("countertop") || lower.includes("cabinets") || lower.includes("backsplash") ||
        lower.includes("renovation") || lower.includes("flooring") || lower.includes("tile") ||
        lower.includes("interior design") || lower.includes("home design")
    )
        return "interior_designer";

    return "general_contractor"; // catch-all
}

async function run() {
    console.log("🔍 Fetching HVAC entries to review...");
    const { rows } = await pool.query(`
    SELECT id, description
    FROM nextdoor_messages
    WHERE lead_type = 'hvac';
  `);

    console.log(`Found ${rows.length} HVAC rows to recheck.\n`);

    let fixed = 0;
    for (const row of rows) {
        const newType = fixedKeywordClassifier(row.description || "");
        if (newType !== "hvac") {
            await pool.query(
                `UPDATE nextdoor_messages
         SET lead_type = $1
         WHERE id = $2`,
                [newType, row.id]
            );
            console.log(`✅ ID ${row.id} fixed → ${newType}`);
            fixed++;
        }
    }

    console.log(`\n🏁 Done. ${fixed} misclassified HVAC entries were corrected.`);
    await pool.end();
}

run().catch((err) => {
    console.error("❌ Fix script failed:", err);
    process.exit(1);
});

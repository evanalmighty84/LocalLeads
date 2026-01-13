// industryEnrichmentCron.js
require("dotenv").config();
const { Pool } = require("pg");
const OpenAI = require("openai");

// ---- PostgreSQL connection ----
const pool = new Pool({
    user: process.env.DB_USER || "u33njb102j0u34",
    host: process.env.DB_HOST || "cd27da2sn4hj7h.cluster-czrs8kj4isg7.us-east-1.rds.amazonaws.com",
    database: process.env.DB_NAME || "d65u30168cmrfd",
    password: process.env.DB_PASSWORD || "p5b557ec255a19888a4da1ae53d1408d0167f02c01e289c9f74f54af2515419e8",
    port: process.env.DB_PORT || 5432,
    ssl: { rejectUnauthorized: false },
});

// ---- OpenAI optional enrichment ----
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY || "" });

// ---- keywordClassifier from our latest version ----
function keywordClassifier(text = "") {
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
    if (
        /\bhvac\b/.test(lower) ||
        /\b(a\/c|a-c|air\s*condition|aircondition|heating|cooling)\b/.test(lower)
    ) return "hvac";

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

// ---- GPT classification (optional) ----
async function classifyWithOpenAI(text) {
    try {
        const completion = await openai.chat.completions.create({
            model: "gpt-4o-mini",
            response_format: { type: "json_object" },
            messages: [
                {
                    role: "system",
                    content: `Classify neighborhood posts as {"label":"lead"|"not_lead","lead_type":"category"}.
Categories: painter, pool, plumber, roofer, hvac, lawn_care, junk_removal, house_cleaner, pet_sitter, handyman, electrician, realtor, interior_designer, general_contractor.`,
                },
                { role: "user", content: text || "" },
            ],
        });
        return JSON.parse(completion.choices[0].message.content);
    } catch (err) {
        const type = keywordClassifier(text);
        return { label: "lead", lead_type: type };
    }
}

// ---- Main enrichment run ----
async function run() {
    console.log("🌱 Enriching Nextdoor messages (last 7 days)...");
    const { rows } = await pool.query(`
    SELECT id, description
    FROM nextdoor_messages
    WHERE timestamp >= NOW() - INTERVAL '7 days';
  `);

    console.log(`Found ${rows.length} recent messages.`);

    for (const row of rows) {
        const classification = await classifyWithOpenAI(row.description || "");
        await pool.query(
            `UPDATE nextdoor_messages
             SET lead_type = $1
             WHERE id = $2`,
            [classification.lead_type, row.id]
        );

        console.log(`✅ Updated ID ${row.id}: ${classification.lead_type} [${classification.label}]`);
    }

    await pool.end();
    console.log("🏁 All recent leads enriched and updated.");
}

run().catch(err => {
    console.error("❌ Enrichment failed:", err);
    process.exit(1);
});

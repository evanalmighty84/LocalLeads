
require("dotenv").config();
const { Pool } = require("pg");
const OpenAI = require("openai");

const pool = new Pool({
    user: process.env.DB_USER || "u33njb102j0u34",
    host: process.env.DB_HOST || "cd27da2sn4hj7h.cluster-czrs8kj4isg7.us-east-1.rds.amazonaws.com",
    database: process.env.DB_NAME || "d65u30168cmrfd",
    password: process.env.DB_PASSWORD || "p5b557ec255a19888a4da1ae53d1408d0167f02c01e289c9f74f54af2515419e8",
    port: process.env.DB_PORT || 5432,
    ssl: { rejectUnauthorized: false },
});

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY || "" });

// ✅ Simple deterministic fallback classifier
// ✅ Simple deterministic fallback classifier (expanded for better accuracy)
// ✅ Smart deterministic fallback classifier (fully expanded)
function keywordClassifier(text = "") {
    const lower = text.toLowerCase();

    // 🎨 Painter
    if (
        lower.includes("paint") ||
        lower.includes("drywall") ||
        lower.includes("stain") ||
        lower.includes("texture")
    )
        return "painter";

    // 🏊 Pool
    if (lower.includes("pool") || lower.includes("spa"))
        return "pool";

    // 🔧 Plumber
    if (
        lower.includes("plumb") ||
        lower.includes("toilet") ||
        lower.includes("faucet") ||
        lower.includes("leak") ||
        lower.includes("drain")
    )
        return "plumber";

    // 🏠 Roofer
    if (lower.includes("roof") || lower.includes("shingle") || lower.includes("gutter"))
        return "roofer";

    // 🌿 Lawn Care / Landscaping
    if (
        lower.includes("mow") ||
        lower.includes("yard") ||
        lower.includes("lawn") ||
        lower.includes("landscap") ||
        lower.includes("hedge") ||
        lower.includes("bush") ||
        lower.includes("tree") ||
        lower.includes("trim") ||
        lower.includes("mulch") ||
        lower.includes("weeds") ||
        lower.includes("grass") ||
        lower.includes("sprinkler") ||
        lower.includes("garden") ||
        lower.includes("leaf") ||
        lower.includes("cleanup")
    )
        return "lawn_care";

    // ❄️ HVAC
    if (
        lower.includes("ac") ||
        lower.includes("hvac") ||
        lower.includes("air conditioning") ||
        lower.includes("furnace") ||
        lower.includes("heater") ||
        lower.includes("vent")
    )
        return "hvac";

    // 🧹 House Cleaner
    if (lower.includes("clean") || lower.includes("maid") || lower.includes("housekeeper"))
        return "house_cleaner";

    // 🐕 Pet Sitter
    if (
        lower.includes("dog") ||
        lower.includes("cat") ||
        lower.includes("pet") ||
        lower.includes("boarding") ||
        lower.includes("walk")
    )
        return "pet_sitter";

    // 🗑 Junk Removal
    if (
        lower.includes("junk") ||
        lower.includes("haul") ||
        lower.includes("debris") ||
        lower.includes("trash") ||
        lower.includes("dump") ||
        lower.includes("pickup")
    )
        return "junk_removal";

    // 🧰 Handyman
    if (
        lower.includes("handyman") ||
        lower.includes("fix") ||
        lower.includes("repair") ||
        lower.includes("install") ||
        lower.includes("mount") ||
        lower.includes("assemble")
    )
        return "handyman";

    // 🧑‍💼 Realtor / Real Estate
    if (
        lower.includes("realtor") ||
        lower.includes("real estate") ||
        lower.includes("agent") ||
        lower.includes("broker") ||
        lower.includes("buy") && lower.includes("house") ||
        lower.includes("sell") && lower.includes("home")
    )
        return "realtor";

    // 💡 Electrician
    if (
        lower.includes("electric") ||
        lower.includes("outlet") ||
        lower.includes("light") ||
        lower.includes("wiring") ||
        lower.includes("breaker") ||
        lower.includes("fan") ||
        lower.includes("fixture")
    )
        return "electrician";

    // 🪄 Interior Designer / Remodeler
    if (
        lower.includes("kitchen") ||
        lower.includes("bathroom") ||
        lower.includes("remodel") ||
        lower.includes("countertop") ||
        lower.includes("cabinets") ||
        lower.includes("backsplash") ||
        lower.includes("renovation") ||
        lower.includes("flooring") ||
        lower.includes("tile") ||
        lower.includes("interior design") ||
        lower.includes("home design")
    )
        return "interior_designer";

    // 👷 General Contractor (catch-all)
    return "general_contractor";
}


// 🧠 Classify with GPT-4o-mini (with strict JSON response)
async function classifyWithOpenAI(description) {
    try {
        const completion = await openai.chat.completions.create({
            model: "gpt-4o-mini",
            response_format: { type: "json_object" },
            messages: [
                {
                    role: "system",
                    content: `You are classifying neighborhood posts from Nextdoor.
Return ONLY JSON like {"label":"lead"|"not_lead","lead_type":"category"}.
Categories: painter, pool, plumber, roofer, hvac, lawn_care, junk_removal, house_cleaner, pet_sitter, general_contractor, handyman, electrician, realtor.`,
                },
                { role: "user", content: description || "" },
            ],
        });
        return JSON.parse(completion.choices[0].message.content);
    } catch (err) {
        console.error("⚠️ OpenAI classification failed, fallback used:", err.message);
        return { label: "lead", lead_type: keywordClassifier(description) };
    }
}

async function run() {
    console.log("🧩 Fetching 20 most recent Nextdoor posts...");
    const { rows } = await pool.query(`
    SELECT id, author, city, description, timestamp
    FROM nextdoor_messages
    ORDER BY timestamp DESC
    LIMIT 20;
  `);

    console.log(`Fetched ${rows.length} rows.`);

    const results = [];
    for (const row of rows) {
        const classification = await classifyWithOpenAI(row.description);
        results.push({
            id: row.id,
            author: row.author,
            city: row.city,
            description: row.description?.slice(0, 100) || "(no text)",
            classified_type: classification.lead_type,
            label: classification.label,
        });
        console.log(
            `✅ ID ${row.id} (${row.city}) → ${classification.lead_type} [${classification.label}]`
        );
    }

    console.log("\n=== Classification Summary ===");
    console.table(results.map((r) => ({
        ID: r.id,
        City: r.city,
        Lead_Type: r.classified_type,
        Label: r.label
    })));

    await pool.end();
    console.log("🏁 Done.");
}

run().catch((err) => {
    console.error("❌ Script failed:", err);
    process.exit(1);
});

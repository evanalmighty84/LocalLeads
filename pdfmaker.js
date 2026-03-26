require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");
const OpenAI = require("openai");
const pool = require("./db/db");

const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
});

// 🔥 Set networking source here
// Change to "Plano Chamber" when processing that PDF


function safeJsonParse(text) {
    if (!text) throw new Error("Empty response from model");

    const cleaned = text
        .replace(/```json/gi, "")
        .replace(/```/g, "")
        .trim();

    return JSON.parse(cleaned);
}

const PDF_PATH = path.resolve(__dirname, "FMFebruary20.pdf");
const IMAGE_DIR = path.resolve(__dirname, "./pdf_pages");
const PREVIEW_PATH = path.resolve(__dirname, "pdf_prospects_preview.json");

console.log("📄 Using PDF:", PDF_PATH);


fs.mkdirSync(IMAGE_DIR, { recursive: true });

/**
 * Step 1: Convert PDF → images (only if needed)
 */
if (!fs.readdirSync(IMAGE_DIR).some(f => f.endsWith(".png"))) {
    console.log("📄 Converting PDF to images...");
    execSync(
        `pdftoppm -png "${PDF_PATH}" "${IMAGE_DIR}/page"`,
        { stdio: "inherit" }
    );
} else {
    console.log("🖼️ Images already exist — skipping PDF conversion");
}

const images = fs
    .readdirSync(IMAGE_DIR)
    .filter(f => f.endsWith(".png"))
    .sort();

console.log(`🖼️ Found ${images.length} pages`);

/**
 * Step 2: Extract cards with Vision
 */
async function extractCardsFromImage(imagePath) {
    const base64 = fs.readFileSync(imagePath, "base64");

    const response = await openai.chat.completions.create({
        model: "gpt-4.1-mini",
        messages: [
            {
                role: "system",
                content: `
You extract business cards from a scanned image.

RULES:
- Each card = one object
- Do NOT guess missing info
- Omit fields if not present
- Phone numbers: digits only
- Return RAW JSON ONLY (no markdown, no commentary)

Schema:
{
  "cards": [
    {
      "name": string,
      "company_name": string,
      "phone": string,
      "email": string,
      "industry_guess": string
    }
  ]
}
                `.trim()
            },
            {
                role: "user",
                content: [
                    { type: "text", text: "Extract all business cards from this image." },
                    {
                        type: "image_url",
                        image_url: { url: `data:image/png;base64,${base64}` }
                    }
                ]
            }
        ],
        temperature: 0
    });

    return safeJsonParse(response.choices[0].message.content);
}

/**
 * Step 3: Run extraction
 */
(async () => {
    let allCards = [];

    if (fs.existsSync(PREVIEW_PATH)) {
        console.log("📝 Using existing pdf_prospects_preview.json");
        allCards = JSON.parse(fs.readFileSync(PREVIEW_PATH, "utf8"));
    } else {
        for (const img of images) {
            console.log(`🔍 Processing ${img}`);
            try {
                const pageCards = await extractCardsFromImage(
                    path.join(IMAGE_DIR, img)
                );

                if (pageCards.cards?.length) {
                    allCards.push(...pageCards.cards);
                }
            } catch (err) {
                console.error(`⚠️ Failed on ${img}:`, err.message);
            }
        }

        console.log(`✅ Extracted ${allCards.length} cards total`);

        fs.writeFileSync(
            PREVIEW_PATH,
            JSON.stringify(allCards, null, 2)
        );

        console.log("📝 Saved pdf_prospects_preview.json — REVIEW THIS FILE FIRST");
    }

    /**
     * Step 4: Insert into DB
     */
    console.log("📥 Inserting PDF prospects into database...");

    let inserted = 0;

    for (const c of allCards) {
        if (!c.company_name) {
            console.warn(
                `⚠️ Skipping card without company_name: ${c.name || "Unknown"}`
            );
            continue;
        }

        const res = await pool.query(
            `
                INSERT INTO plano_chamber_of_commerce
                    (name, company_name, phone, email, industry_guess)
                VALUES
                    ($1, $2, $3, $4, $5)
                    ON CONFLICT (company_name, phone) DO NOTHING
    RETURNING id;
            `,
            [
                c.name || null,
                c.company_name,
                c.phone || null,
                c.email || null,
                c.industry_guess || null
            ]
        );

        if (res.rowCount > 0) inserted++;
    }

    console.log(`✅ Insert complete — ${inserted} new prospects added`);
    process.exit(0);
})();

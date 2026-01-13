/**
 * 🔁 USER SWAP SEED SCRIPT
 *
 * HOW TO USE:
 * 1. Comment / uncomment PREVIOUS_NAME
 * 2. Update CURRENT_USER
 * 3. Run: node scripts/swapUserSeed.js
 */

require("dotenv").config();
const pool = require("../db"); // 👈 USE EXISTING POOL

/**
 * ⬇️⬇️⬇️ EDIT ONLY THIS SECTION ⬇️⬇️⬇️
 */

// const PREVIOUS_NAME = "John Smith";
const PREVIOUS_NAME = "Paladio2";
const CURRENT_USER = {
    name: "Tricia LittleJohn",
    email: "tricia.littlejohn@hotmail.com",
    phone_number: "9723309798",
    company_name: "TriMark Home Construction Roofing",
    industry: ["roofer"],
    subscribed_areas: ["Celina", "The colony", "Melissa", "Richardson", "Garland"]

};

/**
 * ⬆️⬆️⬆️ STOP EDITING HERE ⬆️⬆️⬆️
 */

async function run() {
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        // 🔍 Find existing user by previous name
        const { rows } = await client.query(
            `
                SELECT id
                FROM users
                WHERE name = $1
                ORDER BY id DESC
                    LIMIT 1
            `,
            [PREVIOUS_NAME]
        );

        let userId;

        if (rows.length) {
            userId = rows[0].id;

            // ♻️ Reuse same ID
            await client.query(
                `
                    UPDATE users
                    SET
                        name = $1,
                        email = $2,
                        phone_number = $3,
                        company_name = $4,
                        industry = $5,
                        subscribed_areas = $6,
                        updated_at = NOW()
                    WHERE id = $7
                `,
                [
                    CURRENT_USER.name,
                    CURRENT_USER.email,
                    CURRENT_USER.phone_number,
                    CURRENT_USER.company_name,
                    CURRENT_USER.industry,
                    CURRENT_USER.subscribed_areas,
                    userId,
                ]
            );

            console.log(`♻️ Updated user ID ${userId}`);
        } else {
            // 🆕 First run only
            const insert = await client.query(
                `
                    INSERT INTO users
                        (name, email, phone_number, company_name, industry, subscribed_areas)
                    VALUES
                        ($1, $2, $3, $4, $5, $6)
                        RETURNING id
                `,
                [
                    CURRENT_USER.name,
                    CURRENT_USER.email,
                    CURRENT_USER.phone_number,
                    CURRENT_USER.company_name,
                    CURRENT_USER.industry,
                    CURRENT_USER.subscribed_areas,
                ]
            );

            userId = insert.rows[0].id;
            console.log(`🆕 Created user ID ${userId}`);
        }

        await client.query("COMMIT");
    } catch (err) {
        await client.query("ROLLBACK");
        console.error("❌ swapUserSeed failed:", err);
    } finally {
        client.release();
        // ⛔ DO NOT pool.end() — reused app-wide
    }
}

run();

require("dotenv").config();
const pool = require("./db/db");

function canonText(v) {
    if (!v) return null;
    return v.trim().toLowerCase();
}

(async () => {
    try {
        console.log("🚀 Backfilling FamilyTreeNow overrides");

        const { rows: leads } = await pool.query(`
            SELECT id, lead_type, city
            FROM familytreenow
            WHERE id BETWEEN 1 AND 10
            ORDER BY id ASC
        `);

        if (!leads.length) {
            console.log("No leads found.");
            process.exit(0);
        }

        for (const lead of leads) {

            const leadType = canonText(lead.lead_type);
            const city = canonText(lead.city);

            console.log(`🔎 Checking FTN ${lead.id} (${leadType} in ${city})`);

            const { rows: users } = await pool.query(`
                SELECT id, company_name, phone_number
                FROM users
                WHERE phone_number IS NOT NULL
                  AND EXISTS (
                    SELECT 1
                    FROM unnest(coalesce(industry, ARRAY[]::text[])) i
                    WHERE lower(i) = $1
                  )
                  AND EXISTS (
                    SELECT 1
                    FROM unnest(coalesce(subscribed_areas, ARRAY[]::text[])) a
                    WHERE lower(a) = $2
                  )
            `, [leadType, city]);

            if (!users.length) {
                console.log(`⚠️ No users matched for FTN ${lead.id}`);
                continue;
            }

            for (const u of users) {

                await pool.query(`
                    UPDATE familytreenow
                    SET
                        company_name = array_append(
                            coalesce(company_name, '{}'),
                            $1
                        ),
                        professionalnumbertocall = array_append(
                            coalesce(professionalnumbertocall, '{}'),
                            $2
                        )
                    WHERE id = $3
                `, [u.company_name, u.phone_number, lead.id]);

                console.log(
                    `✅ FTN ${lead.id} ← ${u.company_name} (${u.phone_number})`
                );
            }
        }

        console.log("🏁 Backfill complete");
        process.exit(0);

    } catch (err) {
        console.error("❌ Backfill error:", err);
        process.exit(1);
    }
})();
"use strict";

const pool = require("./db");

async function insertFamilyTreeNow({
                                       lead_id,
                                       author,
                                       location,
                                       description,
                                       phones = [],
                                       email = null,
                                       physical_address = null,
                                       city,
                                       state,
                                       lead_type,
                                       overrideProfessionals = null,
                                   }) {

    try {

        console.log("\n================ MATCHING DEBUG ================");
        console.log("Lead:", author);
        console.log("City:", city);
        console.log("Lead Type:", lead_type);
        console.log("================================================\n");

        // ---------------- PHONE NORMALIZATION ----------------
        const phoneStrings = (phones || [])
            .map((p) => {
                if (!p) return null;
                if (typeof p === "string") return p;
                if (typeof p === "object" && p.number) return String(p.number);
                return null;
            })
            .filter(Boolean);

        const primaryPhone = phoneStrings[0] || null;

        // ---------------- NORMALIZE CITY ----------------
        const cityNorm = (city || "").trim().toLowerCase();

        // normalize lead types
        const typeNorms = (lead_type || "")
            .split(",")
            .map((t) => t.trim().toLowerCase())
            .filter(Boolean);

        console.log("Normalized lead types:", typeNorms);

        // ---------------- GET PROFESSIONAL USERS ----------------
        const { rows: pros } = await pool.query(`
            SELECT id, name, phone_number, company_name, industry, subscribed_areas
            FROM users
            WHERE phone_number IS NOT NULL
        `);

        console.log(`Loaded ${pros.length} professionals\n`);

        let matches = [];

        if (Array.isArray(overrideProfessionals) && overrideProfessionals.length) {

            console.log("🧠 Using override professionals");

            matches = overrideProfessionals;

        } else {

            for (const u of pros) {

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

                console.log("\n--------------------------------------");
                console.log(`Checking: ${u.company_name || u.name}`);
                console.log("Industries:", userIndustries);
                console.log("Areas:", userAreas);

                // -------- INDUSTRY MATCH (partial match allowed) --------
                let industryOK = false;

                for (const leadType of typeNorms) {
                    for (const ind of userIndustries) {

                        if (
                            leadType.includes(ind) ||
                            ind.includes(leadType)
                        ) {
                            industryOK = true;
                        }

                    }
                }

                // -------- CITY MATCH --------
                const cityOK = userAreas.includes(cityNorm);

                console.log("Industry Match:", industryOK);
                console.log("City Match:", cityOK);

                if (industryOK && cityOK) {

                    console.log("✅ MATCH FOUND");

                    matches.push({
                        company_name: u.company_name || null,
                        professionalNumberToCall: u.phone_number || null,
                    });

                }

            }
        }

        // ---------------- CONVERT MATCHES → ARRAYS ----------------
        const companyNames = [...new Set(matches.map(m => m.company_name).filter(Boolean))];
        const proNumbers = [...new Set(matches.map(m => m.professionalNumberToCall).filter(Boolean))];

        console.log("\nFINAL MATCHES:", matches);
        console.log("=====================================\n");

        // ---------------- INSERT ----------------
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

        const insertedId = res.rows[0]?.id ?? null;

        console.log(`✅ Inserted familytreenow row ${insertedId}`);

        await pool.query(
            `UPDATE nextdoor_messages SET enrichment = true WHERE id = $1`,
            [lead_id]
        );

        return insertedId;

    } catch (err) {

        console.error("❌ DB Insert failed:", err.message || err);
        throw err;

    }
}

module.exports = { insertFamilyTreeNow };
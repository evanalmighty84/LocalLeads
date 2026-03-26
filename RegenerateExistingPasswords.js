const { Pool } = require('pg');
const { encryptPassword } = require('./encryption');
require('dotenv').config();

const pool = new Pool({
    user: process.env.DB_USER || 'u7muruj2vbt8hd',
    host: process.env.DB_HOST || 'cet8r1hlj0mlnt.cluster-czrs8kj4isg7.us-east-1.rds.amazonaws.com',
    database: process.env.DB_NAME || 'd76ltqhsvgublb',
    password: process.env.DB_PASSWORD || 'p86422e1e6c223a2bac5c595aa748a2d3398003bdab10653f42ffa9345c0cc556',
    port: process.env.DB_PORT || 5432,
    ssl: { rejectUnauthorized: false },
});


const updateAllUserPasswords = async () => {
    try {

        const { rows: users } = await pool.query(`
            SELECT id, company_name
            FROM users
            WHERE company_name IS NOT NULL
        `);

        for (const user of users) {

            // company_name is an array in your schema
            const company = Array.isArray(user.company_name)
                ? user.company_name[0]
                : user.company_name;

            if (!company) continue;

            // take first word
            const mainWord = company.split(' ')[0];

            const plainPassword = `${mainWord}24!`;

            const encrypted = encryptPassword(plainPassword);

            await pool.query(
                `UPDATE users SET password_hash = $1 WHERE id = $2`,
                [encrypted, user.id]
            );

            console.log(`✅ Updated user ${user.id} password → ${plainPassword}`);
        }

        console.log("🎉 All passwords generated.");

    } catch (err) {
        console.error("❌ Error updating passwords:", err);
    } finally {
        await pool.end();
    }
};

updateAllUserPasswords();
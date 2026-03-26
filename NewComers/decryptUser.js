const crypto = require("crypto");
const pool = require("../db"); // adjust path if needed

const ENCRYPTION_KEY = Buffer.from(
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    "hex"
);

function decryptPassword(encryptedValue) {
    const [ivHex, encryptedHex] = encryptedValue.split(":");

    const iv = Buffer.from(ivHex, "hex");
    const decipher = crypto.createDecipheriv("aes-256-cbc", ENCRYPTION_KEY, iv);

    let decrypted = decipher.update(encryptedHex, "hex", "utf8");
    decrypted += decipher.final("utf8");

    return decrypted;
}

async function run() {
    const userId = process.argv[2];

    if (!userId) {
        console.log("Usage: node decryptUser.js <userId>");
        process.exit();
    }

    const { rows } = await pool.query(
        "SELECT email, password_hash FROM users WHERE id = $1",
        [userId]
    );

    if (!rows.length) {
        console.log("User not found");
        process.exit();
    }

    const encrypted = rows[0].password_hash;
    const decrypted = decryptPassword(encrypted);

    console.log("User:", rows[0].email);
    console.log("Encrypted:", encrypted);
    console.log("Decrypted password:", decrypted);

    process.exit();
}

run();
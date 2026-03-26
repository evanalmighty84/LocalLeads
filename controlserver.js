import express from "express";
import open from "open";
import { spawn } from "child_process";

const app = express();
app.use(express.json());

let lastDecision = null;



let scraperProcess = null;

app.post("/start", (req, res) => {
    if (scraperProcess) {
        return res.json({ ok: false, error: "Scraper already running" });
    }

    console.log("🚀 Starting scraper…");

    scraperProcess = spawn("node", ["getLeadPhones7.0.Mobile.js"], {
       // 👈 VERY IMPORTANT
        stdio: "inherit",
        env: process.env,
    });

    scraperProcess.on("exit", (code) => {
        console.log("🛑 Scraper exited with code", code);
        scraperProcess = null;
    });

    res.json({ ok: true });
});


/**
 * STEP 3A
 * Scraper calls this to open a URL on your phone / desktop browser
 */
app.post("/review", async (req, res) => {
    const { url } = req.body;

    if (!url) {
        return res.status(400).json({ ok: false, error: "Missing url" });
    }

    console.log("🔗 Review requested:", url);

    // Opens default browser (phone, desktop, etc.)
    await open(url);

    res.json({ ok: true });
});

/**
 * STEP 3B
 * Phone / UI sends decision here
 * Example body:
 * { "action": "approve" } OR { "action": "skip" }
 */
app.post("/decision", (req, res) => {
    lastDecision = req.body;
    console.log("✅ Decision received:", lastDecision);
    res.json({ ok: true });
});

/**
 * STEP 3C
 * Scraper polls this endpoint waiting for your decision
 */
app.get("/decision", (req, res) => {
    if (!lastDecision) {
        return res.json({ pending: true });
    }

    const decision = lastDecision;
    lastDecision = null;

    res.json({ pending: false, decision });
});

/**
 * OPTIONAL: helper endpoint to verify server is alive
 */
app.get("/", (_, res) => {
    res.send("📡 Control server running");
});

app.listen(3333, () => {
    console.log("📡 Control server listening on port 3333");
});

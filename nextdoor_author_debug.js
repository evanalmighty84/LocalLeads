// nextdoor_author_debug.js

require('dotenv').config();
const { chromium } = require('playwright');
const path = require('path');
const os = require('os');
const { getLatestVerificationCodeFromEmail } = require('./iMap2fa');

const PROFILE_DIR = path.join(os.tmpdir(), 'nd-author-debug-profile');

(async () => {
    console.log('🔍 Author Debug Script Starting...');

    const context = await chromium.launchPersistentContext(PROFILE_DIR, {
        headless: false,
        channel: 'chrome',
        viewport: { width: 1400, height: 900 },
        args: ['--disable-blink-features=AutomationControlled']
    });

    const page = await context.newPage();
    page.setDefaultTimeout(45000);

    // ================= LOGIN (FORCED) =================

    console.log('🔐 Forcing login...');

    await page.goto(
        'https://nextdoor.com/login/?allow_login=true&next=/news_feed/',
        { waitUntil: 'domcontentloaded' }
    );

    // Cookie popup (safe)
    try {
        await page.locator('button:has-text("Accept")').first().click({ timeout: 2000 });
    } catch {}

    // Wait for login form
    await page.waitForSelector('input[type="email"]', { timeout: 30000 });

    await page.fill('input[type="email"]', process.env.NEXTDOOR_USERNAME);
    await page.fill('input[type="password"]', process.env.NEXTDOOR_PASSWORD);

    await Promise.all([
        page.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}),
        page.click('button[type="submit"]')
    ]);

    console.log('🔄 Login submitted...');

    // ================= HANDLE 2FA =================

    try {
        const codeInput = page.locator('input[type="tel"], input[name="verification_code"]');
        if (await codeInput.count()) {
            console.log('📨 2FA detected — fetching email code...');

            const code = await getLatestVerificationCodeFromEmail({
                pollIntervalMs: 2500,
                pollTimeoutMs: 120000
            });

            if (!code) throw new Error('No 2FA code received.');

            await codeInput.first().fill(code);

            await Promise.all([
                page.waitForNavigation({ waitUntil: 'domcontentloaded' }).catch(() => {}),
                page.click('button:has-text("Continue"), button:has-text("Verify")')
            ]);

            console.log('✅ 2FA complete.');
        }
    } catch (e) {
        console.log('ℹ️ No 2FA step.');
    }

    console.log('⏳ Waiting for feed...');
    await page.waitForTimeout(4000);

    // ================= SEARCH (PLUMBER ONLY) =================

    console.log('🔍 Searching for plumber...');

    await page.fill('input[aria-label="Search Nextdoor"]', 'plumber');
    await page.keyboard.press('Enter');
    await page.waitForLoadState('domcontentloaded');
    await page.waitForTimeout(4000);

    // Force posts tab
    const postsTab = page.getByRole('tab', { name: /^Posts$/i });
    if (await postsTab.count()) {
        await postsTab.first().click();
        await page.waitForTimeout(3000);
    }

    console.log('🧭 Waiting for feed cards...');
    await page.waitForSelector('[data-testid="feed-item-card"]', {
        timeout: 20000
    });

    const cards = await page.$$('[data-testid="feed-item-card"]');

    console.log(`🧾 Found ${cards.length} cards`);

    if (!cards.length) {
        console.log('❌ No cards found — stopping.');
        return;
    }

    // ================= OPEN FIRST POST =================

    const firstLink = await cards[0].$('a[href*="/p/"]');
    if (!firstLink) {
        console.log('❌ No post link found.');
        return;
    }

    const href = await firstLink.getAttribute('href');
    const fullUrl = href.startsWith('http')
        ? href
        : `https://www.nextdoor.com${href}`;

    console.log(`🧭 Opening detail page: ${fullUrl}`);

    await page.goto(fullUrl, {
        waitUntil: 'domcontentloaded'
    });

    await page.waitForTimeout(2500);

    // ================= AUTHOR EXTRACTION (FINAL FIX) =================

    let author = '';

    try {
        const authorCard = page.locator('[data-testid="author-test"]').first();
        await authorCard.waitFor({ timeout: 10000 });

        const nameSpan = authorCard
            .locator('.Main__wq1yk00')
            .locator('a[href*="/profile/"]')
            .first();

        author = (await nameSpan.innerText()).trim();
    } catch (e) {
        console.log('⚠️ Failed primary author extraction');
    }

    // Hard fallback: extract second div text
    if (!author) {
        try {
            author = await page.evaluate(() => {
                const card = document.querySelector('[data-testid="author-test"]');
                if (!card) return '';
                const main = card.querySelector('.Main__wq1yk00');
                if (!main) return '';
                const link = main.querySelector('a[href*="/profile/"]');
                return link?.innerText?.trim() || '';
            });
        } catch {}
    }

    console.log('==============================');
    console.log('👤 AUTHOR EXTRACTED:', author);
    console.log('==============================');

})();

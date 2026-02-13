const { chromium } = require('playwright');

(async () => {
    try {
        console.log('Launching browser...');
        const browser = await chromium.launch({ headless: false, slowMo: 1000 });
        const page = await browser.newPage();
        await page.goto('https://google.com');
        const title = await page.title();
        console.log(`Page title: ${title}`);
        await browser.close();
        console.log('Playwright setup verified successfully!');
    } catch (error) {
        console.error('Error verifying Playwright setup:', error);
        process.exit(1);
    }
})();

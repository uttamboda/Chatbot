const { chromium } = require('playwright-extra');
const stealth = require('puppeteer-extra-plugin-stealth')();
const path = require('path');

chromium.use(stealth);

let context = null;
let page = null;

async function getPage() {
    if (page && !page.isClosed()) {
        return page;
    }

    const userDataDir = path.join(__dirname, '../user_data');
    context = await chromium.launchPersistentContext(userDataDir, {
        headless: false, // Stealth works best with headless: false, even on server
        args: [
            '--start-maximized',
            '--disable-blink-features=AutomationControlled', // Critical flag
            '--no-sandbox', // Often needed for VPS
            '--disable-setuid-sandbox'
        ],
        viewport: null // Uses window size
    });

    page = await context.pages()[0] || await context.newPage();

    // Randomize User Agent slightly (optional but helpful)
    const userAgent = await page.evaluate(() => navigator.userAgent);
    await page.setExtraHTTPHeaders({
        'User-Agent': userAgent.replace('Headless', '') // Ensure no Headless signature
    });

    // Check if we are on the right page
    if (!page.url().includes('gemini.google.com')) {
        await page.goto('https://gemini.google.com/app');
    }

    return page;
}

// Helper for random delay
const randomDelay = (min, max) => new Promise(resolve => setTimeout(resolve, Math.random() * (max - min) + min));

async function humanType(page, text) {
    for (const char of text) {
        await page.keyboard.type(char);
        await randomDelay(30, 100); // Random delay between keystrokes
    }
}

async function generateWithGemini(prompt) {
    try {
        const page = await getPage();

        const textAreaSelector = 'div[aria-label="Enter a prompt for Gemini"]';

        // Ensure the element is there
        try {
            await page.waitForSelector(textAreaSelector, { timeout: 10000 });
        } catch (e) {
            console.log("Input box not found, reloading...");
            await page.reload();
            await page.waitForSelector(textAreaSelector, { timeout: 30000 });
        }

        // Get the initial count of message containers
        const responseSelector = 'model-response';
        const initialCount = await page.$$eval(responseSelector, els => els.length);

        // Human-like pause before interaction
        await randomDelay(1000, 3000);

        // Fill the prompt
        await page.click(textAreaSelector);

        await randomDelay(500, 1500);

        // Strict prompt addition
        const strictPrompt = prompt + " \n\nOutput only valid JSON. Do not include markdown formatting (like ```json) if possible, but if you do, I will parse it. Do not include any explanations. Just the raw JSON data.";

        // Use human-like typing with built-in delay
        // 50-75ms per character is a reasonable human speed
        await page.keyboard.type(strictPrompt, { delay: 50 });

        await randomDelay(500, 1000);
        await page.keyboard.press('Enter');

        console.log('Prompt sent. Waiting for new response...');

        // Wait for a new response element to appear
        const newResponseElement = await page.waitForFunction(
            ({ selector, count }) => {
                const elements = document.querySelectorAll(selector);
                return elements.length > count ? elements[elements.length - 1] : null;
            },
            { selector: responseSelector, count: initialCount },
            { timeout: 30000 }
        );

        console.log('New response element detected. Waiting for text stability...');

        // Wait for stability
        await page.evaluate(async ({ selector, index }) => {
            const getElement = () => document.querySelectorAll(selector)[index];

            return new Promise((resolve) => {
                let lastText = '';
                let stabilityCount = 0;
                const checkInterval = setInterval(() => {
                    const element = getElement();
                    if (!element) return;

                    const currentText = element.innerText;

                    if (currentText === lastText && currentText.trim().length > 0) {
                        stabilityCount++;
                    } else {
                        stabilityCount = 0;
                        lastText = currentText;
                    }

                    if (stabilityCount >= 4) { // 2 seconds stable
                        clearInterval(checkInterval);
                        resolve();
                    }
                }, 500);
            });
        }, { selector: responseSelector, index: initialCount });

        console.log('Response stabilized. Extracting content...');

        const pageText = await page.evaluate((selector) => {
            const elements = document.querySelectorAll(selector);
            return elements[elements.length - 1].innerText;
        }, responseSelector);

        // Extract JSON
        let jsonString = null;

        const jsonMatch = pageText.match(/```json\n([\s\S]*?)\n```/);
        if (jsonMatch && jsonMatch[1]) {
            jsonString = jsonMatch[1];
        } else {
            const startIndex = pageText.indexOf('{');
            const startArrIndex = pageText.indexOf('[');

            // Determine if object or array comes first/exists
            let useArray = false;
            // logic to pick the first one that looks like the start of our JSON
            if (startArrIndex !== -1 && (startIndex === -1 || startArrIndex < startIndex)) {
                useArray = true; // It's an array
            }

            if (useArray) {
                let braceCount = 0;
                let endArrIndex = -1;
                for (let i = startArrIndex; i < pageText.length; i++) {
                    if (pageText[i] === '[') {
                        braceCount++;
                    } else if (pageText[i] === ']') {
                        braceCount--;
                        if (braceCount === 0) {
                            endArrIndex = i;
                            break;
                        }
                    }
                }
                if (endArrIndex !== -1) {
                    jsonString = pageText.substring(startArrIndex, endArrIndex + 1);
                }
            } else if (startIndex !== -1) {
                let braceCount = 0;
                let endIndex = -1;
                for (let i = startIndex; i < pageText.length; i++) {
                    if (pageText[i] === '{') {
                        braceCount++;
                    } else if (pageText[i] === '}') {
                        braceCount--;
                        if (braceCount === 0) {
                            endIndex = i;
                            break;
                        }
                    }
                }

                if (endIndex !== -1) {
                    jsonString = pageText.substring(startIndex, endIndex + 1);
                }
            }
        }

        if (!jsonString) {
            return { error: 'No JSON found in response', raw: pageText };
        }

        try {
            jsonString = jsonString.replace(/```json/g, '').replace(/```/g, '');
            return JSON.parse(jsonString);
        } catch (e) {
            console.error("Failed to parse extracted JSON", e);
            try {
                // Attempt to repair common JSON errors (unescaped newlines)
                const repaired = jsonString.replace(/(?<=: ")([\s\S]*?)(?=")/g, (match) => {
                    // This simple regex is risky for nested quotes, but handles simple cases.
                    // Better approach: Replace literal newlines/tabs with escaped versions.
                    return match.replace(/\n/g, "\\n").replace(/\t/g, "\\t");
                });
                return JSON.parse(repaired);
            } catch (e2) {
                // Final fallback: aggressive cleaning
                try {
                    // Replace all literal newlines with \n, assuming they are mostly inside strings if structure is maintained
                    // This is a hail mary.
                    const aggressiveRepair = jsonString.replace(/\n/g, "\\n").replace(/\r/g, "").replace(/\t/g, "\\t");
                    return JSON.parse(aggressiveRepair);
                } catch (e3) {
                    return { error: 'Failed to parse JSON', raw: jsonString || pageText };
                }
            }
        }

    } catch (error) {
        console.error('Error in Playwright script:', error);
        throw error;
    }
}

module.exports = { generateWithGemini };

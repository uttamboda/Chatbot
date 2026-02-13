const express = require('express');
const bodyParser = require('body-parser');
const cors = require('cors');
const { generateWithGemini } = require('./scripts/gemini_gen');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(bodyParser.json());

// Request process queue
const requestQueue = [];
let isProcessing = false;
const MIN_DELAY_BETWEEN_REQUESTS = 5000; // 5 seconds wait between requests

async function processQueue() {
    if (isProcessing) return;
    if (requestQueue.length === 0) return;

    isProcessing = true;
    const { prompt, resolve, reject } = requestQueue.shift();

    try {
        console.log(`Processing request. Queue size: ${requestQueue.length}`);
        const result = await generateWithGemini(prompt);
        resolve(result);
    } catch (error) {
        console.error('Error generating content:', error);
        reject(error);
    } finally {
        console.log(`Request completed. Waiting ${MIN_DELAY_BETWEEN_REQUESTS}ms before next request...`);
        // Rate limiting delay
        setTimeout(() => {
            isProcessing = false;
            processQueue();
        }, MIN_DELAY_BETWEEN_REQUESTS);
    }
}

function addToQueue(prompt) {
    return new Promise((resolve, reject) => {
        requestQueue.push({ prompt, resolve, reject });
        console.log(`Request queued. Queue size: ${requestQueue.length}`);
        processQueue();
    });
}

app.post('/api/gemini', async (req, res) => {
    const { prompt } = req.body;

    if (!prompt) {
        return res.status(400).json({ error: 'Prompt is required' });
    }

    try {
        console.log('Received prompt, adding to queue:', prompt.substring(0, 50) + '...');
        const result = await addToQueue(prompt);
        res.json(result);
    } catch (error) {
        res.status(500).json({ error: 'Failed to generate content' });
    }
});

app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});

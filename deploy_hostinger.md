# Deploying Stealth Playwright to Hostinger VPS

## Prerequisites
- A Hostinger VPS (Ubuntu/Debian recommended).
- SSH access to your VPS.
- Valid Gemini account credentials (you will need to log in manually once).

## Step-by-Step Deployment

### 1. Update System & Install Node.js
Connect to your VPS and run:
```bash
sudo apt update && sudo apt upgrade -y
# Install curl if missing
sudo apt install curl -y
# Install Node.js (LTS version)
curl -fsSL https://deb.nodesource.com/setup_lts.x | sudo -E bash -
sudo apt install -y nodejs
```

### 2. Upload Project Files
You can use `scp`, FileZilla, or `git clone` to get your project files onto the server.
Recommended path: `/var/www/json-chatbot` or `~/json-chatbot`.

### 3. Install Dependencies
Navigate to your project directory:
```bash
cd ~/json-chatbot
npm install
```

### 4. Install Playwright Browsers & System Deps
This is crucial for VPS environments.
```bash
# Install required system libraries for Chromium
npx playwright install-deps chromium
# Install the browser binary itself
npx playwright install chromium
```

### 5. Setup Virtual Display (Xvfb)
Since the VPS has no screen, and we are running `headless: false` (for stealth), we need a virtual display.
```bash
sudo apt install xvfb -y
```

### 6. First-Time Login (Manual Interaction)
1. Run the script manually with a virtual display to generate the `user_data` folder (cookies).
2. Since you can't see the browser, you have two options:
    *   **Option A (Recommended):** Run the script locally on your PC first, log in to Gemini, then copy the entire `user_data` folder to the VPS.
    *   **Option B (Hard):** Use X11 forwarding or VNC to see the remote browser and log in.

**Copying `user_data` from Local to VPS:**
```bash
# Run on your LOCAL machine
scp -r ./user_data root@your_vps_ip:~/json-chatbot/
```

### 7. Run with PM2 (Process Manager)
Keep the bot running in the background.
```bash
sudo npm install -g pm2
# Start the app using xvfb-run
pm2 start "xvfb-run -a npm start" --name json-chatbot
# Save the process list to restart on reboot
pm2 save
pm2 startup
```

## Monitoring & Debugging
- **Check Status:** `pm2 status`
- **View Logs:** `pm2 logs json-chatbot`
- **Restart:** `pm2 restart json-chatbot`

## Troubleshooting
- **"Browser closed" error:** Usually missing system deps (`npx playwright install-deps`).
- **Google Block:** If logs show constant errors finding elements, Google may have presented a CAPTCHA. You will need to rotate the IP or wait.

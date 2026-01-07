const { test, expect } = require('@playwright/test');

test.describe('Google Web Components Functional Tests', () => {
    test.beforeEach(async ({ page }) => {
        // Log console messages from the browser
        page.on('console', msg => console.log(`BROWSER [${msg.type()}]: ${msg.text()}`));
        page.on('pageerror', err => console.error(`BROWSER ERROR: ${err.message}`));

        // Mock Google Identity Services and Tesseract.js
        await page.addInitScript(() => {
            window.google = {
                accounts: {
                    id: {
                        initialize: (config) => { window._google_id_config = config; },
                        renderButton: (container) => { container.innerHTML = '<button id="mock-google-btn">Sign in</button>'; },
                        prompt: () => { }
                    },
                    oauth2: {
                        initTokenClient: (config) => {
                            return { requestAccessToken: () => { config.callback({ access_token: 'mock-token', scope: 'drive' }); } };
                        }
                    }
                }
            };

            // Mock Tesseract.js
            window.Tesseract = {
                createWorker: async () => ({
                    recognize: async () => ({
                        data: { text: "NETTO\nTotal DKK 125,50\n20. August 2025" }
                    }),
                    terminate: async () => { }
                })
            };

            // Mock pdfjs
            window.pdfjsLib = {
                GlobalWorkerOptions: {},
                getDocument: () => ({ promise: Promise.resolve({ getPage: () => Promise.resolve({ getViewport: () => ({}), render: () => ({ promise: Promise.resolve() }) }) }) })
            };
        });

        // Block real scripts
        await page.route('https://accounts.google.com/gsi/client', route => route.abort());

        // Mock Google Drive API (Folder List)
        await page.route('**/drive/v3/files?q=**', async route => {
            const url = route.request().url();
            if (url.includes('folder-1')) {
                // Return files in folder
                await route.fulfill({
                    contentType: 'application/json',
                    body: JSON.stringify({
                        files: [{ id: 'file-1', name: 'netto_receipt.png', mimeType: 'image/png' }]
                    })
                });
            } else {
                // Return folder list
                await route.fulfill({
                    contentType: 'application/json',
                    body: JSON.stringify({
                        files: [{ id: 'folder-1', name: 'Receipts', mimeType: 'application/vnd.google-apps.folder' }]
                    })
                });
            }
        });

        // Mock File Download
        await page.route('**/drive/v3/files/*?alt=media', async route => {
            await route.fulfill({
                contentType: 'image/png',
                body: Buffer.from('fake-image-content')
            });
        });

        await page.goto('/tests/manual-test.html');
    });

    test('should render components and handle login', async ({ page }) => {
        await expect(page.locator('google-auth')).toBeVisible();
        await expect(page.locator('#explorer-panel')).toBeHidden();

        await page.evaluate(() => {
            document.querySelector('google-auth').dispatchEvent(new CustomEvent('token-success', {
                detail: { accessToken: 'mock-token' },
                bubbles: true,
                composed: true
            }));
        });

        await expect(page.locator('#explorer-panel')).toBeVisible();
    });

    test('should progress through full pipeline (Login -> Folder -> Scan -> Gemini)', async ({ page }) => {
        // 1. Auth
        await page.evaluate(() => {
            document.querySelector('google-auth').dispatchEvent(new CustomEvent('token-success', {
                detail: { accessToken: 'mock-token' },
                bubbles: true,
                composed: true
            }));
        });

        // 2. Select Folder
        const selector = page.locator('google-folder-selector');
        await expect(selector).toBeVisible();
        await selector.locator('.folder-item').filter({ hasText: 'Receipts' }).click();
        await selector.locator('#confirm-btn').click();

        // 3. Mock Gemini API
        await page.route('**/generativelanguage.googleapis.com/**', async route => {
            await route.fulfill({
                contentType: 'application/json',
                body: JSON.stringify({
                    candidates: [{
                        content: { parts: [{ text: '{"description": "AI Parsed Netto", "amount": 125.5, "currency": "DKK"}' }] }
                    }]
                })
            });
        });

        // 4. Run Scan
        await page.locator('#processReceiptsBtn').click();

        // 5. Verify log area has the AI parsed result
        try {
            await expect(page.locator('#log-area')).toContainText('SUCCESS (Gemini ✨): AI Parsed Netto - 125.5 DKK', { timeout: 15000 });
        } catch (e) {
            console.log('LOG AREA CONTENT:', await page.locator('#log-area').innerText());
            throw e;
        }
    });

    test('should fallback to Regex parsing when Gemini fails', async ({ page }) => {
        // 1. Setup session and folder
        await page.evaluate(() => {
            const auth = document.querySelector('google-auth');
            auth.dispatchEvent(new CustomEvent('token-success', { detail: { accessToken: 'mock-token' }, bubbles: true, composed: true }));
        });
        const selector = page.locator('google-folder-selector');
        await selector.locator('.folder-item').filter({ hasText: 'Receipts' }).click();
        await selector.locator('#confirm-btn').click();

        // 2. Mock Gemini API Failure (500)
        await page.route('**/generativelanguage.googleapis.com/**', async route => {
            await route.fulfill({ status: 500, body: 'Internal Error' });
        });

        // 3. Run Scan
        await page.locator('#processReceiptsBtn').click();

        // 4. Verify log area has the Regex parsed result (Parsed from "NETTO\nTotal DKK 125,50")
        try {
            await expect(page.locator('#log-area')).toContainText('SUCCESS (Regex Fallback 🛠️): NETTO - 125.50 DKK', { timeout: 15000 });
        } catch (e) {
            console.log('LOG AREA CONTENT:', await page.locator('#log-area').innerText());
            throw e;
        }
    });

    test('should correctly parse complex Nordic formats via Regex', async ({ page }) => {
        const result = await page.evaluate(() => {
            const service = new ReceiptProcessorService();
            const complexText = `
                BILKA ISHØJ
                Dato: 15.12.23 14:30
                
                MÆLK         12,95
                BRØD         25,00
                POSE          4,00
                ------------------
                TOTALBELØB  41,95
                ------------------
                BETALT DKK  41,95
                
                Moms: 8,39
            `;
            return service.parseReceiptText(complexText);
        });

        expect(result.amount).toBe('41.95');
        expect(result.currency).toBe('DKK');
        expect(result.description).toBe('BILKA ISHØJ');
    });

    test('should progress through PDF processing pipeline', async ({ page }) => {
        // 1. Mock PDF file in folder
        await page.route('**/drive/v3/files?q=%27folder-1%27**', async route => {
            await route.fulfill({
                contentType: 'application/json',
                body: JSON.stringify({
                    files: [
                        { id: 'file-pdf', name: 'invoice.pdf', mimeType: 'application/pdf' }
                    ]
                })
            });
        });

        // 2. Auth and Select Folder
        await page.evaluate(() => {
            document.querySelector('google-auth').dispatchEvent(new CustomEvent('token-success', {
                detail: { accessToken: 'mock-token' },
                bubbles: true,
                composed: true
            }));
        });
        const selector = page.locator('google-folder-selector');
        await selector.locator('.folder-item').filter({ hasText: 'Receipts' }).click();
        await selector.locator('#confirm-btn').click();

        // 3. Mock Gemini OK
        await page.route('**/generativelanguage.googleapis.com/**', async route => {
            await route.fulfill({
                contentType: 'application/json',
                body: JSON.stringify({
                    candidates: [{
                        content: { parts: [{ text: '{"description": "PDF Invoice", "amount": 500, "currency": "USD"}' }] }
                    }]
                })
            });
        });

        // 4. Run Scan
        await page.locator('#processReceiptsBtn').click();

        // 5. Verify success
        await expect(page.locator('#log-area')).toContainText('SUCCESS (Gemini ✨): PDF Invoice - 500 USD', { timeout: 15000 });
    });

    test('should handle logout', async ({ page }) => {
        await page.evaluate(() => {
            const auth = document.querySelector('google-auth');
            auth._user = { name: 'Test User', email: 'test@example.com', picture: 'https://via.placeholder.com/150' };
            auth._accessToken = 'mock-token';
            auth.render();
            auth.dispatchEvent(new CustomEvent('token-success', { detail: { accessToken: 'mock-token' }, bubbles: true, composed: true }));
        });

        const auth = page.locator('google-auth');
        const explorer = page.locator('#explorer-panel');
        await expect(explorer).toBeVisible();

        await page.evaluate(() => {
            document.querySelector('google-auth').shadowRoot.getElementById('logout-btn').click();
        });

        await expect(auth.locator('#google-btn-container')).toBeVisible();
        await expect(explorer).toBeHidden();
    });
});

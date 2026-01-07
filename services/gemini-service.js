/**
 * Service to interact with Google Gemini API
 * Updated to use the stable v1 endpoint and explicit model path.
 */
class GeminiService {
    constructor(projectId, accessToken) {
        this.projectId = projectId;
        this.accessToken = accessToken;
        // The most stable model name for Gemini
        this.model = 'gemini-2.5-flash';
    }

    /**
     * Parse messy OCR text into structured receipt JSON using Gemini
     * @param {string} ocrText - The raw text from Tesseract/OCR
     * @returns {Promise<Object>} Structured receipt data
     */
    async parseReceipt(ocrText) {
        // Use v1 endpoint with fixed snake_case parameters
        const url = `https://generativelanguage.googleapis.com/v1/models/${this.model}:generateContent`;

        const prompt = `
            You are an expert receipt and invoice parser. 
            Extract the following information from the OCR text provided below:
            - invoiceDate (Format: YYYY-MM-DD or DD.MM.YYYY as found)
            - amount (The total amount, as a number)
            - description (Vendor name or brief summary)
            - currency (ISO code like DKK, EUR, USD, etc.)

            Guidelines:
            - If a year is missing in a date, infer it from the context of the rest of the text.
            - Handle Scandinavian/Nordic formats (e.g., dots for thousands, commas for decimals).
            - Respond ONLY with a valid JSON object. No markdown, no triple backticks.
            - convert all dates to danish format before outputting

            OCR TEXT:
            ${ocrText}
        `;

        try {
            const response = await fetch(url, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${this.accessToken}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    contents: [{
                        parts: [{ text: prompt }]
                    }],
                    generationConfig: {
                        temperature: 0.1,
                        topP: 0.95,
                        maxOutputTokens: 1024
                    }
                })
            });

            if (!response.ok) {
                const error = await response.json();
                console.error('Gemini API Error Detail:', error);
                const msg = error.error?.message || JSON.stringify(error);
                throw new Error(msg);
            }

            const data = await response.json();
            const content = data.candidates?.[0]?.content?.parts?.[0]?.text;

            if (!content) {
                throw new Error('Empty response from Gemini');
            }

            return JSON.parse(content);
        } catch (error) {
            console.error('Gemini Parsing Error:', error);
            throw error;
        }
    }
}

// Export for global use in browser
window.GeminiService = GeminiService;

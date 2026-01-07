/**
 * ReceiptProcessorService
 * Downloads files from Google Drive and uses OCR to extract receipt data.
 */
class ReceiptProcessorService {
    constructor(accessToken) {
        this.accessToken = accessToken;
        this.worker = null;
    }

    /**
     * Initializes the Tesseract worker for OCR.
     */
    async init() {
        if (this.worker) return;
        if (typeof Tesseract === 'undefined') {
            throw new Error('Tesseract.js not found.');
        }
        this.worker = await Tesseract.createWorker('eng');
    }

    /**
     * Performs OCR on a given blob.
     * @param {Blob} blob 
     * @param {string} fileName Used to determine mimeType if needed
     * @returns {Promise<string>} The extracted text.
     */
    async performOCR(blob, fileName = '') {
        await this.init();
        let imageSource = blob;
        const mimeType = blob.type || (fileName.endsWith('.pdf') ? 'application/pdf' : 'image/png');

        if (mimeType === 'application/pdf') {
            imageSource = await this.convertPdfToImage(blob);
        }

        const { data: { text } } = await this.worker.recognize(imageSource);
        return text;
    }

    /**
     * Processes a fileId from Google Drive.
     * @param {string} fileId 
     * @param {string} mimeType 
     * @returns {Promise<Object>} The extracted receipt data.
     */
    async processFile(fileId, mimeType) {
        try {
            // 1. Download the file content
            const blob = await this.downloadFile(fileId);

            // 2. Perform OCR
            const text = await this.performOCR(blob, mimeType === 'application/pdf' ? 'file.pdf' : 'file.png');

            // 3. Extract data using regex/heuristics
            const extractedData = this.parseReceiptText(text);

            return {
                fileId,
                rawText: text,
                ...extractedData
            };
        } catch (e) {
            console.error(`Error processing file ${fileId}:`, e);
            return { fileId, error: e.message };
        }
    }

    async downloadFile(fileId) {
        const response = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, {
            headers: { 'Authorization': `Bearer ${this.accessToken}` }
        });
        if (!response.ok) throw new Error(`Failed to download file: ${response.statusText}`);
        return await response.blob();
    }

    async convertPdfToImage(pdfBlob) {
        if (typeof pdfjsLib === 'undefined') {
            throw new Error('pdf.js not found. Please include <script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>');
        }

        // Configure pdf.js
        pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

        const arrayBuffer = await pdfBlob.arrayBuffer();
        const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        const page = await pdf.getPage(1); // Process the first page

        const viewport = page.getViewport({ scale: 2.0 }); // Higher scale for better OCR
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        canvas.height = viewport.height;
        canvas.width = viewport.width;

        await page.render({ canvasContext: context, viewport: viewport }).promise;
        return canvas.toDataURL('image/png');
    }

    parseReceiptText(text) {
        const data = {
            invoiceDate: null,
            amount: null,
            description: 'Unknown Receipt',
            currency: null
        };

        const cleanText = text.toLowerCase();

        // 0. Dynamic Year Guessing
        // Assume the most common 4-digit number between 1980 and 2100 is the year
        const yearMatches = text.match(/\b(19|20)\d{2}\b/g) || [];
        const yearCounts = {};
        yearMatches.forEach(y => {
            const year = parseInt(y);
            if (year >= 1980 && year <= 2100) {
                yearCounts[y] = (yearCounts[y] || 0) + 1;
            }
        });

        const sortedYears = Object.entries(yearCounts).sort((a, b) => b[1] - a[1]);
        const dominantYear = sortedYears.length > 0 ? sortedYears[0][0] : '2025';

        // 1. Extract Date
        const months = {
            'jan': 1, 'januar': 1, 'january': 1, 'feb': 2, 'februar': 2, 'february': 2,
            'mar': 3, 'marts': 3, 'march': 3, 'apr': 4, 'april': 4, 'maj': 5, 'may': 5,
            'jun': 6, 'juni': 6, 'june': 6, 'jul': 7, 'juli': 7, 'july': 7, 'aug': 8, 'august': 8,
            'sep': 9, 'september': 9, 'okt': 10, 'oct': 10, 'oktober': 10, 'october': 10,
            'nov': 11, 'november': 11, 'dec': 12, 'december': 12
        };

        const monthPattern = Object.keys(months).join('|');
        const dateRegexes = [
            /(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})/g,
            /(\d{4}[./-]\d{1,2}[./-]\d{1,2})/g,
            new RegExp(`(\\d{1,2})[.\\s]*(${monthPattern})[.\\s]*(\\d{2,4})`, 'gi')
        ];

        let foundDates = [];
        for (const regex of dateRegexes) {
            let match;
            while ((match = regex.exec(text)) !== null) {
                foundDates.push(match[0]);
            }
        }

        if (foundDates.length > 0) {
            const preferredDates = foundDates.filter(d => d.includes(dominantYear));
            data.invoiceDate = preferredDates.length > 0 ? preferredDates[0] : foundDates[0];
        }

        // 2. Extract Amount
        const totalKeywords = ['total', 'i alt', 'beløb', 'sum', 'totaal', 'paid', 'betalt', 'inkl. moms', 'salgspris', 'totalpris'];
        const amountPatterns = [
            new RegExp(`(?:${totalKeywords.join('|')})\\s*[:=]?\\s*(?:dkk|usd|eur|€|\\$|kr|nok)?\\s*([\\d\\s.']+,\\d{2}|[\\d\\s,']+[.]\\d{2})`, 'gi'),
            /([\d\s.']+,\\d{2}|[\\d\s,']+[.]\\d{2})/g
        ];

        const parseAmount = (str) => {
            if (!str) return null;
            const hasCommaDecimal = /,\d{2}$/.test(str);
            let cleaned = str.replace(/[\s.']/g, '');
            if (hasCommaDecimal) cleaned = cleaned.replace(',', '.');
            else cleaned = cleaned.replace(',', '');
            return parseFloat(cleaned);
        };

        let candidateAmounts = [];
        for (const pattern of amountPatterns) {
            let match;
            while ((match = pattern.exec(text)) !== null) {
                const val = parseAmount(match[1] || match[0]);
                if (!isNaN(val) && val > 0 && val !== parseInt(dominantYear)) {
                    candidateAmounts.push(val);
                }
            }
            if (candidateAmounts.length > 0 && pattern === amountPatterns[0]) break;
        }

        if (candidateAmounts.length > 0) {
            data.amount = Math.max(...candidateAmounts).toFixed(2);
        }

        // 3. Extract Description
        const validLines = text.split('\n')
            .map(l => l.trim())
            .filter(l => l.length > 3 && !l.match(/^\d+$/) && !totalKeywords.some(k => l.toLowerCase().startsWith(k)));

        if (validLines.length > 0) {
            data.description = validLines[0].substring(0, 60);
        }

        // 4. Currency
        if (cleanText.match(/dkk|kr\.|[.\s]kr/)) data.currency = 'DKK';
        else if (cleanText.match(/eur|€/)) data.currency = 'EUR';
        else if (cleanText.match(/usd|\$/)) data.currency = 'USD';
        else if (cleanText.match(/nok/)) data.currency = 'NOK';

        return data;
    }

    async termintate() {
        if (this.worker) {
            await this.worker.terminate();
            this.worker = null;
        }
    }
}

window.ReceiptProcessorService = ReceiptProcessorService;

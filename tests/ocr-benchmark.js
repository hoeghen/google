const fs = require('fs');
const path = require('path');

// Ported exactly from ReceiptProcessorService.js
function parseReceiptText(text) {
    const data = {
        invoiceDate: null,
        amount: null,
        description: 'Unknown Receipt',
        currency: null
    };

    const cleanText = text.toLowerCase();

    // 0. Dynamic Year Guessing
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

    // Currency
    if (cleanText.match(/dkk|kr\.|[.\s]kr/)) data.currency = 'DKK';
    else if (cleanText.match(/eur|€/)) data.currency = 'EUR';
    else if (cleanText.match(/usd|\$/)) data.currency = 'USD';
    else if (cleanText.match(/nok/)) data.currency = 'NOK';

    return { ...data, dominantYear };
}

// Main Test Runner
const resultsPath = path.join(__dirname, '../testdata/invoiceresults.json');

// Check if file exists and has content
if (!fs.existsSync(resultsPath) || fs.statSync(resultsPath).size === 0) {
    console.log(`❌ Error: ${resultsPath} is empty or missing. Please run the OCR in the browser first to populate it.`);
    process.exit(1);
}

const results = JSON.parse(fs.readFileSync(resultsPath, 'utf8'));

console.log(`\n🚀 BENCHMARKING OCR EXTRACTION (${results.length} files)\n`);
console.log(`Legend: ✅ Pass | ❌ Fail | ⚠️ Warning\n`);

let passed = 0;
let totalProcessed = 0;

results.forEach(item => {
    if (!item.rawText) return;
    totalProcessed++;

    const extracted = parseReceiptText(item.rawText);

    // Validation Rules
    const hasYear = extracted.dominantYear !== null;
    const dateMatchesYear = extracted.invoiceDate && extracted.invoiceDate.includes(extracted.dominantYear);
    const amountValid = extracted.amount !== null && parseFloat(extracted.amount) > 0;
    const dateValid = extracted.invoiceDate !== null;

    const isSuccess = hasYear && dateMatchesYear && amountValid && dateValid;
    const status = isSuccess ? '✅' : '❌';

    console.log(`${status} ${item.fileName.padEnd(35)} | Year: ${extracted.dominantYear.padEnd(4)} | Date: ${(extracted.invoiceDate || 'MISSING').padEnd(15)} | Amt: ${(extracted.amount || 'MISSING').padStart(10)} ${extracted.currency || '???'}`);

    if (isSuccess) passed++;
    else {
        if (!dateValid) console.log(`   └─ ❌ Missing Date`);
        else if (!dateMatchesYear) console.log(`   └─ ⚠️ Date Consistency: Date ${extracted.invoiceDate} does not match dominant year ${extracted.dominantYear}`);
        if (!amountValid) console.log(`   └─ ❌ Invalid/Missing Amount`);
    }
});

console.log(`\n📊 FINAL SCORE: ${passed}/${totalProcessed} files verified (${Math.round((passed / totalProcessed || 0) * 100)}%)`);
if (passed < totalProcessed) {
    process.exit(1);
}

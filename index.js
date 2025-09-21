const puppeteer = require('puppeteer');
const cheerio = require('cheerio');
const pocketbase = require('pocketbase/cjs');
const chalk = require("chalk")
const fs = require('fs').promises


const pb = new pocketbase('http://127.0.0.1:8090');

pb.autoCancellation(false)

//ADDRESSES FOR EACH ELEMENT
const COIN_NAME = "#coin-content-container > div:nth-child(1) > div > div > div.flex.items-center.gap-4 > div.flex.min-w-0.flex-1.flex-col > div.flex.items-center > div > div > h1"
const COIN_TICKER = "#coin-content-container > div:nth-child(1) > div > div > div.flex.items-center.gap-4 > div.flex.min-w-0.flex-1.flex-col > div.flex.items-center > div > div > div.flex.items-center.gap-2 > p"
const COIN_IMAGE = "#coin-content-container > div:nth-child(1) > div > div > div.flex.items-center.gap-4 > div.group.relative.cursor-pointer.h-\\[72px\\].w-\\[72px\\].flex-shrink-0.sm\\:h-\\[108px\\].sm\\:w-\\[108px\\] > div > div.relative.aspect-square.w-\\[84\\%\\].overflow-hidden.rounded-\\[7px\\].transition-transform.duration-300.group-hover\\:scale-105 > div.absolute.inset-0.z-10.flex.items-center.justify-center > img"
const COIN_X = "#coin-content-container > div:nth-child(5) > div > div.order-1.flex.flex-col.justify-between.space-y-2.md\\:mb-3.lg\\:flex-row > div:nth-child(1) > div:nth-child(1) > a"
const TRADES_BTN = "#coin-content-container > div.sm\\:rounded-lg.sm\\:border.sm\\:border-border.sm\\:bg-card.sm\\:p-4.sm\\:pt-2 > div.mb-4.flex.h-fit.items-center.gap-2.text-white.md\\:gap-12 > div.relative.cursor-pointer.pb-3.pt-2.text-sm.font-semibold.border-b-2.border-\\[rgba\\(0\\,0\\,0\\,0\\)\\].text-\\[\\#9DA3AE\\].hover\\:text-white"
const TABLE_TRADES = "#coin-content-container > div.sm\\:rounded-lg.sm\\:border.sm\\:border-border.sm\\:bg-card.sm\\:p-4.sm\\:pt-2 > div.w-full.rounded-lg.bg-transparent.text-xs.text-gray-400.sm\\:text-sm > div.overflow-x-auto.rounded-lg > table > tbody"

const maxStoredTrades = 1000;
const logFile = 'trades.jsonl';
const TRANSACTIONS = []
let TRANSACTIONS_TO_BE_STORED = []

function getTime() {
    const now = new Date();
    const h = String(now.getHours()).padStart(2, '0');
    const m = String(now.getMinutes()).padStart(2, '0');
    const s = String(now.getSeconds()).padStart(2, '0');
    return `${h}:${m}:${s}`;
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

const logger = {
    log: (name, type, amount, txid) => {
        const timestamp = chalk.gray("[" + getTime() + "]");
        let tag
        if (type === 'Buy') {
            tag = chalk.gray('[') + chalk.green('BUY') + chalk.gray(']');
        } else {
            tag = chalk.gray('[') + chalk.red('SELL') + chalk.gray(']');
        }
        const text = chalk.white(`${name} ${amount} - ${txid}`);
        console.log(`${timestamp} ${tag} ${text}`);
    },

};

(async () => {
    const tokenAddress = process.argv[2]

    const browser = await puppeteer.launch({ headless: false, userDataDir: './mydata' });
    const page = await browser.newPage();
    await page.goto(`https://pump.fun/coin/${tokenAddress}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector(COIN_NAME);
    const coinName = await page.$eval(COIN_NAME, el => el.textContent);
    const coinTicker = await page.$eval(COIN_TICKER, el => el.textContent);
    const coinImage = await page.$eval(COIN_IMAGE, el => el.src);
    const coinX = await page.$eval(COIN_X, el => el.href);

    console.log(`Coin Name: ${coinName}`)
    console.log(`Coin Ticker: ${coinTicker}`)
    console.log(`Coin Image Src: ${coinImage}`)
    console.log(`Coin X: ${coinX}`)

    await sleep(4000);

    await page.click(TRADES_BTN);
    await sleep(4000);

    async function getTrades() {
        try {
            const content = await page.content();

            const $ = cheerio.load(content);

            const table = $(TABLE_TRADES).find('tr').get().reverse();


            table.forEach((element) => {
                const row = $(element)
                const tradeData = {
                    name: row.find('td').eq(0).text().trim(),
                    type: row.find('td').eq(1).text().trim(),
                    amount: row.find('td').eq(3).text().trim(),
                    txn: row.find('td').eq(6).text().trim(),
                };
                const key = `${tradeData.name}-${tradeData.type}-${tradeData.amount}-${tradeData.txn}`;
                if (!TRANSACTIONS.includes(key)) {
                    TRANSACTIONS.push(key);
                    TRANSACTIONS_TO_BE_STORED.push(key);
                    logger.log(tradeData.name, tradeData.type, tradeData.amount, tradeData.txn);
                }

            })
            await saveTradesToDb();
        } catch (error) {
            console.error('Error fetching trades:', error);
        } finally {
            setTimeout(getTrades, 1000);
        }
    }

    async function saveTradesToDb() {
        if (TRANSACTIONS_TO_BE_STORED.length === 0) return;
        const batch = pb.createBatch();
        TRANSACTIONS_TO_BE_STORED.forEach((tx, index) => {
            const arr = tx.split('-');
            batch.collection('trades').create({
                name: arr[0],
                type: arr[1],
                amount: arr[2],
                txn: arr[3]
            })
        })
        
        const result = await batch.send();
        TRANSACTIONS_TO_BE_STORED = []
        console.log('Saved trades to DB');
    }

    await getTrades();

})();
// Amounts of money in plain text or JSON, and exact sums of them in cents.
const SIGNS = { $: "USD", "€": "EUR", "£": "GBP", "₦": "NGN", "¥": "JPY", "₹": "INR" };
const CODES = "USD|EUR|GBP|NGN|JPY|CAD|AUD|CHF|INR|CNY|ZAR|KES|GHS|SGD|USDC|USDT|AED|SEK|NOK|DKK|BRL|MXN";
const FIGURE = "-?\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|-?\\d+(?:\\.\\d+)?";
const MONEY = new RegExp(`(?:(US\\$|[$€£₦¥₹])|\\b(${CODES})\\b)\\s?(${FIGURE})(k\\b|m\\b)?|(?<![\\w-])(${FIGURE})(k|m)?\\s?(?:([€£₦¥])(?!\\s?\\d)|\\b(${CODES}|dollars?|euros?|pounds?|naira)\\b(?!\\s?\\d))`, "gi");
const WORDS = { dollar: "USD", euro: "EUR", pound: "GBP", naira: "NGN" };

export const toCents = (value) => Math.round(Number(String(value).replaceAll(",", "")) * 100);
export const addUp = (amounts) => amounts.reduce((sum, amount) => sum + toCents(amount), 0) / 100;
export const sayMoney = (amount, currency) => {
  const figure = Math.abs(amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sign = Object.keys(SIGNS).find((key) => SIGNS[key] === currency);
  return `${amount < 0 ? "-" : ""}${sign ? `${sign}${figure}` : `${figure}${currency ? ` ${currency}` : ""}`}`;
};

// Every amount that carries a currency, as [amount, currency], in the order written.
export function findMoney(text) {
  return [...text.matchAll(MONEY)].map(([, sign, code, before, big, after, bigAfter, signAfter, word]) => {
    const scale = { k: 1000, m: 1_000_000 }[(big ?? bigAfter)?.toLowerCase()] ?? 1;
    const unit = (word ?? "").toLowerCase().replace(/s$/, "");
    return [(toCents(before ?? after) * scale) / 100, SIGNS[sign === "US$" ? "$" : sign ?? signAfter] ?? WORDS[unit] ?? (code ?? word)?.toUpperCase()];
  });
}

// Every plain figure in the text, so a figure a model gives can be checked against it.
export const figuresIn = (text) => new Set([...text.matchAll(new RegExp(FIGURE, "g"))].map(([figure]) => Math.abs(toCents(figure))));

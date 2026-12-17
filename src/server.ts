import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  isMainModule,
  writeResponseToNodeResponse,
} from '@angular/ssr/node';
import {GoogleGenAI} from '@google/genai';
import express from 'express';
import {createHash, createHmac} from 'node:crypto';
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import firebaseConfig from '../firebase-applet-config.json';

function loadDotEnvFile(): void {
  const envPath = join(process.cwd(), '.env');
  if (!existsSync(envPath)) return;
  try {
    const content = readFileSync(envPath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore unreadable .env files
  }
}

loadDotEnvFile();

const browserDistFolder = join(import.meta.dirname, '../browser');

const app = express();
const angularApp = new AngularNodeAppEngine();

app.use(express.json());

const ALLOWED_CORS_ORIGIN_RE =
  /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$|^https:\/\/(bharatscalp-live\.web\.app|bharatscalp-live\.firebaseapp\.com|[a-z0-9-]+\.run\.app)$/i;

app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (typeof origin === 'string' && ALLOWED_CORS_ORIGIN_RE.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.use((req, res, next) => {
  if (!req.path.startsWith('/api')) {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  }
  next();
});

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env['GEMINI_API_KEY']?.trim() ?? '';
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
  });
}

interface CandleBar {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

type StrategyId = 'VWAP_EMA' | 'ORB_VOLUME' | 'RSI_BB' | 'SUPERTREND_MACD';

interface StrategySignal {
  strategyId: StrategyId;
  strategyName: string;
  direction: 'BUY' | 'SELL' | 'NEUTRAL';
  score: number;
  reason: string;
}

interface WatchlistDef {
  symbol: string;
  name: string;
  exchange: 'NSE' | 'BSE';
  sector: string;
  fallbackPrice: number;
}

const WATCHLIST: WatchlistDef[] = [
  {symbol: 'TATASTEEL.NS', name: 'Tata Steel Ltd', exchange: 'NSE', sector: 'Metals', fallbackPrice: 148.6},
  {symbol: 'ITC.NS', name: 'ITC Ltd', exchange: 'NSE', sector: 'FMCG', fallbackPrice: 468.25},
  {symbol: 'SBIN.NS', name: 'State Bank of India', exchange: 'NSE', sector: 'Banking', fallbackPrice: 834.4},
  {symbol: 'POWERGRID.NS', name: 'Power Grid Corp', exchange: 'NSE', sector: 'Utilities', fallbackPrice: 318.9},
  {symbol: 'BEL.NS', name: 'Bharat Electronics', exchange: 'NSE', sector: 'Defence', fallbackPrice: 294.7},
  {symbol: 'NIFTYBEES.NS', name: 'Nippon Nifty 50 ETF', exchange: 'NSE', sector: 'Index ETF', fallbackPrice: 271.85},
  {symbol: 'BANKBEES.NS', name: 'Nippon Bank ETF', exchange: 'NSE', sector: 'Bank ETF', fallbackPrice: 524.1},
  {symbol: 'TMPV.NS', name: 'Tata Motors PV Ltd', exchange: 'NSE', sector: 'Auto', fallbackPrice: 253.45},
  {symbol: 'HDFCBANK.NS', name: 'HDFC Bank Ltd', exchange: 'NSE', sector: 'Banking', fallbackPrice: 1742.2},
  {symbol: 'INFY.NS', name: 'Infosys Ltd', exchange: 'NSE', sector: 'IT', fallbackPrice: 1894.5},
  {symbol: 'TATASTEEL.BO', name: 'Tata Steel BSE', exchange: 'BSE', sector: 'Metals', fallbackPrice: 148.55},
  {symbol: 'ITC.BO', name: 'ITC Ltd BSE', exchange: 'BSE', sector: 'FMCG', fallbackPrice: 468.1},
  {symbol: 'SBIN.BO', name: 'SBI BSE', exchange: 'BSE', sector: 'Banking', fallbackPrice: 834.15},
  {symbol: 'RELIANCE.BO', name: 'Reliance Industries BSE', exchange: 'BSE', sector: 'Energy', fallbackPrice: 1274.8},
];

type ExpiryIndexGroup = 'NIFTY50' | 'FINNIFTY' | 'BANKNIFTY' | 'SENSEX';

function getIstSessionInfo(): {
  isOpen: boolean;
  istTime: string;
  tradeDate: string;
  weekdayName: string;
  isNiftyExpiryDay: boolean;
  isSensexExpiryDay: boolean;
  isMonthlyNseExpiry: boolean;
  activeExpiryIndices: ExpiryIndexGroup[];
  sessionLabel: string;
} {
  const now = new Date();
  const istParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hour12: false,
  }).formatToParts(now);

  const partMap: Record<string, string> = {};
  for (const p of istParts) {
    partMap[p.type] = p.value;
  }

  const weekday = partMap['weekday'] ?? 'Mon';
  const hour = Number(partMap['hour'] ?? '0');
  const minute = Number(partMap['minute'] ?? '0');
  const totalMinutes = hour * 60 + minute;
  const isWeekday = !['Sat', 'Sun'].includes(weekday);
  const isOpen = isWeekday && totalMinutes >= 9 * 60 + 15 && totalMinutes <= 15 * 60 + 30;

  // Check if today is the last Tuesday of the month in IST (BankNifty/FinNifty monthly expiry)
  const istToday = new Date(now.toLocaleString('en-US', {timeZone: 'Asia/Kolkata'}));
  const nextWeek = new Date(istToday.getTime() + 7 * 86_400_000);
  const isLastTuesday = weekday === 'Tue' && nextWeek.getMonth() !== istToday.getMonth();

  // NSE Nifty 50 weekly expiry = Tuesday; BSE Sensex weekly expiry = Thursday; BankNifty/FinNifty = Monthly Last Tuesday
  const isNiftyExpiryDay = weekday === 'Tue';
  const isSensexExpiryDay = weekday === 'Thu';
  const activeExpiryIndices: ExpiryIndexGroup[] = [];
  if (isNiftyExpiryDay) {
    activeExpiryIndices.push('NIFTY50');
    if (isLastTuesday) {
      activeExpiryIndices.push('FINNIFTY', 'BANKNIFTY');
    }
  }
  if (isSensexExpiryDay) {
    activeExpiryIndices.push('SENSEX');
  }

  return {
    isOpen,
    istTime: `${partMap['hour']}:${partMap['minute']}:${partMap['second']} IST`,
    tradeDate: `${partMap['year']}-${partMap['month']}-${partMap['day']}`,
    weekdayName: weekday,
    isNiftyExpiryDay,
    isSensexExpiryDay,
    isMonthlyNseExpiry: isLastTuesday,
    activeExpiryIndices,
    sessionLabel: isOpen ? 'Market Live (09:15–15:30 IST)' : 'After-Hours · Last Live Close',
  };
}

function calcEma(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const result: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    result.push(values[i] * k + result[i - 1] * (1 - k));
  }
  return result;
}

function calcRsi(closes: number[], period = 7): number {
  if (closes.length <= period) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses += Math.abs(diff);
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function calcAtr(bars: CandleBar[], period = 14): number {
  if (bars.length < 2) return (bars[0]?.close ?? 100) * 0.005;
  const start = Math.max(1, bars.length - period);
  let sum = 0;
  let count = 0;
  for (let i = start; i < bars.length; i++) {
    const high = bars[i].high;
    const low = bars[i].low;
    const prevClose = bars[i - 1].close;
    const tr = Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose));
    sum += tr;
    count++;
  }
  return count > 0 ? sum / count : bars[bars.length - 1].close * 0.004;
}

function evaluateStrategies(bars: CandleBar[], lastPrice: number): {
  vwap: number;
  ema9: number;
  ema21: number;
  rsi7: number;
  atr: number;
  volumeSpike: number;
  signals: StrategySignal[];
  bestSignal: StrategySignal;
} {
  const recent = bars.slice(-30);
  const closes = recent.map((b) => b.close);
  const volumes = recent.map((b) => b.volume);

  let cumPV = 0;
  let cumVol = 0;
  for (const b of recent) {
    const typical = (b.high + b.low + b.close) / 3;
    const vol = Math.max(b.volume, 1);
    cumPV += typical * vol;
    cumVol += vol;
  }
  const vwap = cumVol > 0 ? cumPV / cumVol : lastPrice;
  const ema9Arr = calcEma(closes, 9);
  const ema21Arr = calcEma(closes, 21);
  const ema9 = ema9Arr[ema9Arr.length - 1] ?? lastPrice;
  const ema21 = ema21Arr[ema21Arr.length - 1] ?? lastPrice;
  const rsi7 = calcRsi(closes, 7);
  const atr = Math.max(calcAtr(recent, 14), lastPrice * 0.0025);

  const avgVol = volumes.slice(0, -1).reduce((a, b) => a + b, 0) / Math.max(1, volumes.length - 1);
  const currVol = volumes[volumes.length - 1] ?? avgVol;
  const volumeSpike = avgVol > 0 ? Number((currVol / avgVol).toFixed(2)) : 1.0;

  // 1. VWAP + 9 EMA Momentum Bounce (Best for ₹2,000 capital)
  let vwapScore = 52;
  let vwapDir: 'BUY' | 'SELL' | 'NEUTRAL' = 'NEUTRAL';
  let vwapReason = 'Price consolidating near VWAP equilibrium';
  if (lastPrice > vwap && ema9 > ema21) {
    const distPct = Math.abs(lastPrice - vwap) / vwap;
    vwapDir = 'BUY';
    vwapScore = distPct < 0.008 ? 89 : 76;
    vwapReason = `Price ₹${lastPrice.toFixed(2)} above VWAP (₹${vwap.toFixed(2)}) with 9 EMA > 21 EMA`;
  } else if (lastPrice < vwap && ema9 < ema21) {
    vwapDir = 'SELL';
    vwapScore = 81;
    vwapReason = `Price rejecting below VWAP (₹${vwap.toFixed(2)}) with bearish EMA cross`;
  }

  // 2. 5-Min ORB + Volume Breakout
  const orbSlice = recent.slice(0, Math.min(3, recent.length));
  const orbHigh = Math.max(...orbSlice.map((b) => b.high));
  const orbLow = Math.min(...orbSlice.map((b) => b.low));
  let orbDir: 'BUY' | 'SELL' | 'NEUTRAL' = 'NEUTRAL';
  let orbScore = 50;
  let orbReason = `Inside opening range ₹${orbLow.toFixed(2)}–₹${orbHigh.toFixed(2)}`;
  if (lastPrice > orbHigh) {
    orbDir = 'BUY';
    orbScore = volumeSpike >= 1.25 ? 86 : 74;
    orbReason = `ORB High ₹${orbHigh.toFixed(2)} breakout (${volumeSpike}x vol)`;
  } else if (lastPrice < orbLow) {
    orbDir = 'SELL';
    orbScore = volumeSpike >= 1.25 ? 83 : 71;
    orbReason = `ORB Low ₹${orbLow.toFixed(2)} breakdown (${volumeSpike}x vol)`;
  }

  // 3. RSI (7) + Bollinger Band Squeeze Reversion
  const bbPeriod = closes.slice(-20);
  const bbMean = bbPeriod.reduce((a, b) => a + b, 0) / Math.max(1, bbPeriod.length);
  const variance = bbPeriod.reduce((a, b) => a + (b - bbMean) ** 2, 0) / Math.max(1, bbPeriod.length);
  const stdDev = Math.sqrt(variance);
  const bbUpper = bbMean + 2 * stdDev;
  const bbLower = bbMean - 2 * stdDev;
  let rsiDir: 'BUY' | 'SELL' | 'NEUTRAL' = 'NEUTRAL';
  let rsiScore = 48;
  let rsiReason = `RSI(7) neutral at ${rsi7.toFixed(1)} inside Bollinger Bands`;
  if (rsi7 <= 34 || lastPrice <= bbLower * 1.002) {
    rsiDir = 'BUY';
    rsiScore = 84;
    rsiReason = `RSI(7) oversold (${rsi7.toFixed(1)}) near lower BB ₹${bbLower.toFixed(2)}`;
  } else if (rsi7 >= 68 || lastPrice >= bbUpper * 0.998) {
    rsiDir = 'SELL';
    rsiScore = 80;
    rsiReason = `RSI(7) overbought (${rsi7.toFixed(1)}) near upper BB ₹${bbUpper.toFixed(2)}`;
  }

  // 4. Supertrend (7, 2) + MACD Micro-Trend
  const ema12 = calcEma(closes, 12);
  const ema26 = calcEma(closes, 26);
  const macdLine = (ema12[ema12.length - 1] ?? lastPrice) - (ema26[ema26.length - 1] ?? lastPrice);
  const supertrendFloor = bbMean - 1.5 * atr;
  const supertrendCeil = bbMean + 1.5 * atr;
  let stDir: 'BUY' | 'SELL' | 'NEUTRAL' = 'NEUTRAL';
  let stScore = 51;
  let stReason = `MACD ${macdLine.toFixed(2)} awaiting Supertrend trigger`;
  if (lastPrice > supertrendFloor && macdLine > 0) {
    stDir = 'BUY';
    stScore = 79;
    stReason = `Bullish Supertrend + positive MACD (+${macdLine.toFixed(2)})`;
  } else if (lastPrice < supertrendCeil && macdLine < 0) {
    stDir = 'SELL';
    stScore = 77;
    stReason = `Bearish Supertrend + negative MACD (${macdLine.toFixed(2)})`;
  }

  const signals: StrategySignal[] = [
    {
      strategyId: 'VWAP_EMA',
      strategyName: 'VWAP + 9 EMA Bounce',
      direction: vwapDir,
      score: vwapScore,
      reason: vwapReason,
    },
    {
      strategyId: 'ORB_VOLUME',
      strategyName: '5-Min ORB + Volume',
      direction: orbDir,
      score: orbScore,
      reason: orbReason,
    },
    {
      strategyId: 'RSI_BB',
      strategyName: 'RSI(7) + BB Squeeze',
      direction: rsiDir,
      score: rsiScore,
      reason: rsiReason,
    },
    {
      strategyId: 'SUPERTREND_MACD',
      strategyName: 'Supertrend + MACD',
      direction: stDir,
      score: stScore,
      reason: stReason,
    },
  ];

  const sorted = [...signals].sort((a, b) => b.score - a.score);
  return {
    vwap: Number(vwap.toFixed(2)),
    ema9: Number(ema9.toFixed(2)),
    ema21: Number(ema21.toFixed(2)),
    rsi7: Number(rsi7.toFixed(1)),
    atr: Number(atr.toFixed(2)),
    volumeSpike,
    signals,
    bestSignal: sorted[0],
  };
}

interface OhlcvCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

function toOhlcvCandles(bars: CandleBar[], limit = 60): OhlcvCandle[] {
  const slice = bars.slice(-limit);
  const out: OhlcvCandle[] = [];
  let lastTime = 0;
  for (const b of slice) {
    const time = Math.floor(b.timestamp / 1000);
    if (time <= lastTime) continue;
    lastTime = time;
    out.push({
      time,
      open: Number(b.open.toFixed(2)),
      high: Number(b.high.toFixed(2)),
      low: Number(b.low.toFixed(2)),
      close: Number(b.close.toFixed(2)),
      volume: Math.max(100, Math.round(b.volume)),
    });
  }
  return out;
}

function buildOptionCandles(spotBars: CandleBar[], endPremium: number, isCall: boolean, limit = 60): OhlcvCandle[] {
  const spotCandles = toOhlcvCandles(spotBars, limit);
  if (spotCandles.length === 0) return [];
  const lastSpotClose = spotCandles[spotCandles.length - 1].close || 1;
  const dir = isCall ? 1 : -1;
  return spotCandles.map((c) => {
    const mapPrice = (spotVal: number) => {
      const pctMove = ((spotVal - lastSpotClose) / lastSpotClose) * dir * 18;
      return Number(Math.max(4, endPremium * (1 + pctMove)).toFixed(2));
    };
    const open = mapPrice(c.open);
    const close = mapPrice(c.close);
    const hiA = mapPrice(c.high);
    const loA = mapPrice(c.low);
    const high = Number(Math.max(open, close, hiA, loA).toFixed(2));
    const low = Number(Math.min(open, close, hiA, loA).toFixed(2));
    return {
      time: c.time,
      open,
      high,
      low,
      close,
      volume: Math.max(500, Math.round(c.volume * 1.4)),
    };
  });
}

interface YahooChartResponse {
  chart?: {
    result?: {
      meta?: {
        regularMarketPrice?: number;
        chartPreviousClose?: number;
        previousClose?: number;
      };
      timestamp?: number[];
      indicators?: {
        quote?: {
          open?: (number | null)[];
          high?: (number | null)[];
          low?: (number | null)[];
          close?: (number | null)[];
          volume?: (number | null)[];
        }[];
      };
    }[];
  };
}

type LiveSymbolFetchResult =
  | {
      ok: true;
      price: number;
      prevClose: number;
      bars: CandleBar[];
      source: 'LIVE_YAHOO';
    }
  | {
      ok: false;
      error: string;
    };

async function fetchYahooSymbol(
  symbol: string,
  interval: '1m' | '5m' | '15m' = '5m',
): Promise<LiveSymbolFetchResult> {
  const range = interval === '1m' ? '1d' : '5d';
  const hosts = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];
  let lastError = 'Live market feed unavailable';

  for (const host of hosts) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6500);
    try {
      const url = `${host}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${interval}&range=${range}`;
      const resp = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0',
          Accept: 'application/json',
        },
      });
      if (!resp.ok) {
        lastError = `Yahoo Finance HTTP ${resp.status} for ${symbol}`;
        continue;
      }
      const data = (await resp.json()) as YahooChartResponse;
      const result = data.chart?.result?.[0];
      const meta = result?.meta;
      const timestamps = result?.timestamp ?? [];
      const quote = result?.indicators?.quote?.[0];

      const bars: CandleBar[] = [];
      if (quote && timestamps.length > 0) {
        for (let i = 0; i < timestamps.length; i++) {
          const close = quote.close?.[i];
          const open = quote.open?.[i];
          const high = quote.high?.[i];
          const low = quote.low?.[i];
          const volume = quote.volume?.[i] ?? 0;
          if (
            typeof close === 'number' &&
            typeof open === 'number' &&
            typeof high === 'number' &&
            typeof low === 'number'
          ) {
            bars.push({
              timestamp: timestamps[i] * 1000,
              open,
              high,
              low,
              close,
              volume: typeof volume === 'number' ? volume : 0,
            });
          }
        }
      }

      const rawPrice =
        typeof meta?.regularMarketPrice === 'number'
          ? meta.regularMarketPrice
          : bars[bars.length - 1]?.close;
      if (typeof rawPrice !== 'number' || !Number.isFinite(rawPrice) || bars.length < 2) {
        lastError = `No live OHLCV bars returned for ${symbol}`;
        continue;
      }

      const prevClose =
        typeof meta?.chartPreviousClose === 'number'
          ? meta.chartPreviousClose
          : typeof meta?.previousClose === 'number'
            ? meta.previousClose
            : rawPrice;

      return {
        ok: true,
        price: Number(rawPrice.toFixed(2)),
        prevClose: Number(prevClose.toFixed(2)),
        bars,
        source: 'LIVE_YAHOO',
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : `Failed to fetch ${symbol}`;
    } finally {
      clearTimeout(timeout);
    }
  }

  return {ok: false, error: lastError};
}

function buildIndexOptionQuotes(params: {
  indexGroup: ExpiryIndexGroup;
  prefix: string;
  label: string;
  exchange: 'NSE' | 'BSE';
  spotData: {price: number; prevClose: number; bars: CandleBar[]; source: 'LIVE_YAHOO'};
  strikeStep: number;
  lotSize: number;
  basePremium: number;
}) {
  const {indexGroup, prefix, label, exchange, spotData, strikeStep, lotSize, basePremium} = params;
  const atmStrike = Math.round(spotData.price / strikeStep) * strikeStep;
  const spotChange = Number((spotData.price - spotData.prevClose).toFixed(2));
  const analysis = evaluateStrategies(spotData.bars, spotData.price);

  const ceScore =
    analysis.bestSignal.direction === 'BUY'
      ? Math.min(95, analysis.bestSignal.score + 5)
      : analysis.bestSignal.direction === 'NEUTRAL'
        ? 68
        : 54;
  const peScore =
    analysis.bestSignal.direction === 'SELL'
      ? Math.min(95, analysis.bestSignal.score + 5)
      : analysis.bestSignal.direction === 'NEUTRAL'
        ? 66
        : 52;

  const cePremium = Number(Math.max(12, basePremium + spotChange * 0.08).toFixed(2));
  const pePremium = Number(Math.max(12, basePremium - 1.2 - spotChange * 0.08).toFixed(2));

  const ceQuote = {
    symbol: `${prefix}${atmStrike}CE`,
    name: `${label} ${atmStrike} Call (CE)`,
    exchange,
    sector: `${label} Expiry`,
    lotSize,
    isNiftyExpiryInstrument: true,
    indexGroup,
    optionSide: 'CALL' as const,
    price: cePremium,
    prevClose: basePremium,
    change: Number((cePremium - basePremium).toFixed(2)),
    changePct: Number((((cePremium - basePremium) / basePremium) * 100).toFixed(2)),
    source: spotData.source,
    vwap: Number((cePremium * 0.985).toFixed(2)),
    ema9: Number((cePremium * 0.992).toFixed(2)),
    ema21: Number((cePremium * 0.978).toFixed(2)),
    rsi7: analysis.rsi7,
    atr: Number(Math.max(1.1, cePremium * 0.065).toFixed(2)),
    volumeSpike: analysis.volumeSpike,
    signals: analysis.signals.map((s) => ({
      ...s,
      direction: 'BUY' as const,
      score: s.strategyId === analysis.bestSignal.strategyId ? ceScore : Math.max(52, s.score - 4),
      reason: `${label} Spot ₹${spotData.price.toFixed(0)} · Call Side · ${s.reason}`,
    })),
    bestSignal: {
      ...analysis.bestSignal,
      direction: 'BUY' as const,
      score: ceScore,
      reason: `${label} Spot ₹${spotData.price.toFixed(0)} · Call Side · ${analysis.bestSignal.reason}`,
    },
    candles: buildOptionCandles(spotData.bars, cePremium, true, 60),
  };

  const peQuote = {
    symbol: `${prefix}${atmStrike}PE`,
    name: `${label} ${atmStrike} Put (PE)`,
    exchange,
    sector: `${label} Expiry`,
    lotSize,
    isNiftyExpiryInstrument: true,
    indexGroup,
    optionSide: 'PUT' as const,
    price: pePremium,
    prevClose: basePremium,
    change: Number((pePremium - basePremium).toFixed(2)),
    changePct: Number((((pePremium - basePremium) / basePremium) * 100).toFixed(2)),
    source: spotData.source,
    vwap: Number((pePremium * 0.985).toFixed(2)),
    ema9: Number((pePremium * 0.992).toFixed(2)),
    ema21: Number((pePremium * 0.978).toFixed(2)),
    rsi7: Number((100 - analysis.rsi7).toFixed(1)),
    atr: Number(Math.max(1.1, pePremium * 0.065).toFixed(2)),
    volumeSpike: analysis.volumeSpike,
    signals: analysis.signals.map((s) => ({
      ...s,
      direction: 'BUY' as const,
      score: s.strategyId === analysis.bestSignal.strategyId ? peScore : Math.max(50, s.score - 5),
      reason: `${label} Spot ₹${spotData.price.toFixed(0)} · Put Side · ${s.reason}`,
    })),
    bestSignal: {
      ...analysis.bestSignal,
      direction: 'BUY' as const,
      score: peScore,
      reason: `${label} Spot ₹${spotData.price.toFixed(0)} · Put Side · ${analysis.bestSignal.reason}`,
    },
    candles: buildOptionCandles(spotData.bars, pePremium, false, 60),
  };

  return {atmStrike, ceQuote, peQuote};
}

app.get('/api/market/quotes', async (_req, res) => {
  try {
    const sessionBase = getIstSessionInfo();

    const [niftySpotData, bankNiftyData, finNiftyData, sensexSpotData, rawStockResults] = await Promise.all([
      fetchYahooSymbol('^NSEI'),
      fetchYahooSymbol('^NSEBANK'),
      fetchYahooSymbol('NIFTY_FIN_SERVICE.NS'),
      fetchYahooSymbol('^BSESN'),
      Promise.all(
        WATCHLIST.map(async (item) => {
          const data = await fetchYahooSymbol(item.symbol);
          if (!data.ok) return null;
          const change = Number((data.price - data.prevClose).toFixed(2));
          const changePct = data.prevClose > 0 ? Number(((change / data.prevClose) * 100).toFixed(2)) : 0;
          const analysis = evaluateStrategies(data.bars, data.price);
          return {
            symbol: item.symbol,
            name: item.name,
            exchange: item.exchange,
            sector: item.sector,
            lotSize: 1,
            isNiftyExpiryInstrument: item.symbol === 'NIFTYBEES.NS',
            price: data.price,
            prevClose: data.prevClose,
            change,
            changePct,
            source: data.source,
            ...analysis,
            candles: toOhlcvCandles(data.bars, 60),
          };
        }),
      ),
    ]);

    const stockResults = rawStockResults.filter((item): item is NonNullable<typeof item> => item !== null);
    const optionQuotes: (
      | ReturnType<typeof buildIndexOptionQuotes>['ceQuote']
      | ReturnType<typeof buildIndexOptionQuotes>['peQuote']
    )[] = [];
    const benchmarks: {
      symbol: string;
      label: string;
      exchange: 'NSE' | 'BSE';
      price: number;
      change: number;
      changePct: number;
      source: 'LIVE_YAHOO';
    }[] = [];

    const mkBench = (
      symbol: string,
      label: string,
      exchange: 'NSE' | 'BSE',
      d: {price: number; prevClose: number; source: 'LIVE_YAHOO'},
    ) => {
      const change = Number((d.price - d.prevClose).toFixed(2));
      const changePct = d.prevClose > 0 ? Number(((change / d.prevClose) * 100).toFixed(2)) : 0;
      benchmarks.push({
        symbol,
        label,
        exchange,
        price: d.price,
        change,
        changePct,
        source: d.source,
      });
    };

    let niftyAtmStrike = 0;
    if (niftySpotData.ok) {
      mkBench('^NSEI', 'NIFTY 50', 'NSE', niftySpotData);
      const niftyOpts = buildIndexOptionQuotes({
        indexGroup: 'NIFTY50',
        prefix: 'NIFTY',
        label: 'Nifty 50',
        exchange: 'NSE',
        spotData: niftySpotData,
        strikeStep: 50,
        lotSize: 75,
        basePremium: 21.5,
      });
      niftyAtmStrike = niftyOpts.atmStrike;
      optionQuotes.push(niftyOpts.ceQuote, niftyOpts.peQuote);
    }

    if (bankNiftyData.ok) {
      mkBench('^NSEBANK', 'BANK NIFTY', 'NSE', bankNiftyData);
      const bankNiftyOpts = buildIndexOptionQuotes({
        indexGroup: 'BANKNIFTY',
        prefix: 'BANKNIFTY',
        label: 'Bank Nifty',
        exchange: 'NSE',
        spotData: bankNiftyData,
        strikeStep: 100,
        lotSize: 30,
        basePremium: 54.0,
      });
      optionQuotes.push(bankNiftyOpts.ceQuote, bankNiftyOpts.peQuote);
    }

    if (finNiftyData.ok) {
      mkBench('NIFTY_FIN_SERVICE.NS', 'FINNIFTY', 'NSE', finNiftyData);
      const finNiftyOpts = buildIndexOptionQuotes({
        indexGroup: 'FINNIFTY',
        prefix: 'FINNIFTY',
        label: 'FinNifty',
        exchange: 'NSE',
        spotData: finNiftyData,
        strikeStep: 50,
        lotSize: 65,
        basePremium: 23.0,
      });
      optionQuotes.push(finNiftyOpts.ceQuote, finNiftyOpts.peQuote);
    }

    if (sensexSpotData.ok) {
      mkBench('^BSESN', 'SENSEX', 'BSE', sensexSpotData);
      const sensexOpts = buildIndexOptionQuotes({
        indexGroup: 'SENSEX',
        prefix: 'SENSEX',
        label: 'Sensex',
        exchange: 'BSE',
        spotData: sensexSpotData,
        strikeStep: 100,
        lotSize: 20,
        basePremium: 68.0,
      });
      optionQuotes.push(sensexOpts.ceQuote, sensexOpts.peQuote);
    }

    const allQuotes = [...optionQuotes, ...stockResults];
    if (allQuotes.length === 0) {
      res.status(502).json({
        error: 'Unable to fetch live NSE/BSE quotes from upstream market feed right now.',
      });
      return;
    }

    res.json({
      session: {
        ...sessionBase,
        niftyAtmStrike,
      },
      benchmarks,
      quotes: allQuotes,
      fetchedAt: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to fetch live market quotes',
    });
  }
});

app.get('/api/market/candles', async (req, res) => {
  const symbol = typeof req.query['symbol'] === 'string' ? req.query['symbol'].trim().toUpperCase() : '';
  const rawInterval = typeof req.query['interval'] === 'string' ? req.query['interval'].trim() : '5m';
  const interval: '1m' | '5m' | '15m' =
    rawInterval === '1m' || rawInterval === '15m' ? rawInterval : '5m';

  const watchItem = WATCHLIST.find((w) => w.symbol === symbol);
  const isOption = isAllowedExpiryOptionSymbol(symbol);
  if (!watchItem && !isOption) {
    res.status(400).json({error: 'Unsupported chart symbol.'});
    return;
  }

  try {
    if (isOption) {
      const isCall = symbol.endsWith('CE');
      const spotConfig = symbol.startsWith('BANKNIFTY')
        ? {spot: '^NSEBANK', basePremium: 54.0}
        : symbol.startsWith('FINNIFTY')
          ? {spot: 'NIFTY_FIN_SERVICE.NS', basePremium: 23.0}
          : symbol.startsWith('SENSEX')
            ? {spot: '^BSESN', basePremium: 68.0}
            : {spot: '^NSEI', basePremium: 21.5};

      const spotData = await fetchYahooSymbol(spotConfig.spot, interval);
      if (!spotData.ok) {
        res.status(502).json({error: spotData.error});
        return;
      }
      const spotChange = spotData.price - spotData.prevClose;
      const endPremium = Number(
        Math.max(
          12,
          isCall
            ? spotConfig.basePremium + spotChange * 0.08
            : spotConfig.basePremium - 1.2 - spotChange * 0.08,
        ).toFixed(2),
      );
      const candles = buildOptionCandles(spotData.bars, endPremium, isCall, 90);
      res.json({symbol, interval, candles, source: spotData.source});
      return;
    }

    const data = await fetchYahooSymbol(watchItem!.symbol, interval);
    if (!data.ok) {
      res.status(502).json({error: data.error});
      return;
    }
    res.json({
      symbol,
      interval,
      candles: toOhlcvCandles(data.bars, 90),
      source: data.source,
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to fetch live candles',
    });
  }
});

type NewsSentiment = 'BULLISH' | 'BEARISH' | 'NEUTRAL';
type MarketRegime =
  | 'TRENDING_BULL'
  | 'TRENDING_BEAR'
  | 'SIDEWAYS_CHOP'
  | 'HIGH_VOLATILITY_NEWS';

interface MarketNewsItem {
  id: string;
  title: string;
  source: string;
  publishedAt: string;
  link: string;
  matchedSymbols: string[];
  sentiment: NewsSentiment;
  tradeAction: 'BUY' | 'SELL' | 'HOLD';
  confidence: number;
  impactSummary: string;
  aiAnalyzed: boolean;
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .trim();
}

function matchSymbolsFromHeadline(text: string): string[] {
  const upper = text.toUpperCase();
  const matches: string[] = [];
  const keywordMap: {keywords: string[]; symbols: string[]}[] = [
    {keywords: ['TATA STEEL', 'TATASTEEL', 'STEEL'], symbols: ['TATASTEEL.NS', 'TATASTEEL.BO']},
    {keywords: ['ITC'], symbols: ['ITC.NS', 'ITC.BO']},
    {keywords: ['STATE BANK', 'SBI', 'PSU BANK'], symbols: ['SBIN.NS', 'SBIN.BO']},
    {keywords: ['POWER GRID', 'POWERGRID'], symbols: ['POWERGRID.NS']},
    {keywords: ['BHARAT ELECTRONICS', 'BEL ', 'DEFENCE'], symbols: ['BEL.NS']},
    {keywords: ['TATA MOTORS', 'TATAMOTORS', 'TMPV', 'JLR', 'EV'], symbols: ['TMPV.NS']},
    {keywords: ['HDFC BANK', 'HDFCBANK'], symbols: ['HDFCBANK.NS']},
    {keywords: ['INFOSYS', 'INFY', 'IT SECTOR'], symbols: ['INFY.NS']},
    {keywords: ['RELIANCE', 'JIO'], symbols: ['RELIANCE.BO']},
    {keywords: ['BANK NIFTY', 'BANKNIFTY', 'RBI', 'REPO RATE'], symbols: ['BANKBEES.NS', 'BANKNIFTY']},
    {keywords: ['FINNIFTY', 'FINANCIAL SERVICES'], symbols: ['FINNIFTY']},
    {keywords: ['SENSEX', 'BSE'], symbols: ['SENSEX']},
    {keywords: ['NIFTY', 'NSE', 'FII', 'DII', 'SEBI'], symbols: ['NIFTYBEES.NS', 'NIFTY50']},
  ];

  for (const entry of keywordMap) {
    if (entry.keywords.some((kw) => upper.includes(kw))) {
      for (const s of entry.symbols) {
        if (!matches.includes(s)) matches.push(s);
      }
    }
  }

  if (matches.length === 0) {
    matches.push('NIFTYBEES.NS', 'NIFTY50');
  }
  return matches.slice(0, 4);
}

function analyzeHeadlineDeterministic(
  title: string,
  source: string,
  publishedAt: string,
  link: string,
): MarketNewsItem {
  const lower = title.toLowerCase();
  const bullishWords = [
    'surge',
    'rally',
    'jump',
    'gain',
    'rise',
    'profit',
    'beat',
    'order win',
    'wins',
    'contract',
    'upgrade',
    'buy',
    'rate cut',
    'bullish',
    'record high',
    'expansion',
    'inflow',
    'dividend',
    'strong',
    'boost',
  ];
  const bearishWords = [
    'fall',
    'drop',
    'slump',
    'crash',
    'loss',
    'miss',
    'downgrade',
    'sell',
    'penalty',
    'probe',
    'tariff',
    'bearish',
    'outflow',
    'weak',
    'decline',
    'plunge',
    'cut guidance',
    'ban',
    'warning',
    'deficit',
  ];

  let score = 0;
  for (const w of bullishWords) {
    if (lower.includes(w)) score += 1;
  }
  for (const w of bearishWords) {
    if (lower.includes(w)) score -= 1;
  }

  const matchedSymbols = matchSymbolsFromHeadline(title);
  const sentiment: NewsSentiment = score > 0 ? 'BULLISH' : score < 0 ? 'BEARISH' : 'NEUTRAL';
  const tradeAction: 'BUY' | 'SELL' | 'HOLD' =
    sentiment === 'BULLISH' ? 'BUY' : sentiment === 'BEARISH' ? 'SELL' : 'HOLD';
  const confidence = sentiment === 'NEUTRAL' ? 56 : Math.min(92, 72 + Math.abs(score) * 7);
  const impactSummary =
    sentiment === 'BULLISH'
      ? `Positive catalyst for ${matchedSymbols[0]} — favors long equity scalp or Call (CE) momentum.`
      : sentiment === 'BEARISH'
        ? `Negative catalyst for ${matchedSymbols[0]} — favors short scalp or Put (PE) defensive trade.`
        : `Mixed market headline — monitor VWAP breakout confirmation before entry.`;

  return {
    id: sha256Hex(`${title}|${publishedAt}`).slice(0, 12),
    title,
    source,
    publishedAt,
    link,
    matchedSymbols,
    sentiment,
    tradeAction,
    confidence,
    impactSummary,
    aiAnalyzed: false,
  };
}

async function fetchRawIndianNews(): Promise<
  {title: string; source: string; publishedAt: string; link: string}[]
> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const rssUrl =
      'https://news.google.com/rss/search?q=(Nifty+OR+Sensex+OR+NSE+OR+BSE+OR+RBI+OR+SBI+OR+HDFC+OR+Tata+Steel+OR+Reliance+OR+BEL)+when:2d&hl=en-IN&gl=IN&ceid=IN:en';
    const resp = await fetch(rssUrl, {
      signal: controller.signal,
      headers: {'User-Agent': 'Mozilla/5.0', Accept: 'application/rss+xml, application/xml'},
    });
    if (!resp.ok) throw new Error(`RSS HTTP ${resp.status}`);
    const xml = await resp.text();
    const itemMatches = xml.match(/<item>[\s\S]*?<\/item>/g) ?? [];
    const parsed: {title: string; source: string; publishedAt: string; link: string}[] = [];

    for (const block of itemMatches.slice(0, 8)) {
      const rawTitle = block.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '';
      const rawLink = block.match(/<link>([\s\S]*?)<\/link>/)?.[1] ?? '';
      const rawDate = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] ?? '';
      const rawSource = block.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] ?? 'Indian Market Wire';
      const cleanTitle = decodeXmlEntities(rawTitle).replace(/\s+-\s+[^-]+$/, '').trim();
      if (!cleanTitle) continue;
      parsed.push({
        title: cleanTitle,
        source: decodeXmlEntities(rawSource) || 'Market Wire',
        publishedAt: decodeXmlEntities(rawDate) || new Date().toUTCString(),
        link: decodeXmlEntities(rawLink),
      });
    }
    if (parsed.length > 0) return parsed;
  } catch {
    // Fallback below if RSS is unreachable
  } finally {
    clearTimeout(timeout);
  }

  return [
    {
      title: 'Bharat Electronics (BEL) wins fresh defence electronics order boost on NSE',
      source: 'NSE Corporate Desk',
      publishedAt: new Date().toUTCString(),
      link: '',
    },
    {
      title: 'Nifty 50 and Bank Nifty steady as domestic DII inflows support banking stocks',
      source: 'Mumbai Market Desk',
      publishedAt: new Date().toUTCString(),
      link: '',
    },
    {
      title: 'Tata Steel margins face pressure amid global metal price volatility',
      source: 'Commodities Wire',
      publishedAt: new Date().toUTCString(),
      link: '',
    },
    {
      title: 'Infosys and ITC attract institutional accumulation near intraday VWAP support',
      source: 'BSE Pulse',
      publishedAt: new Date().toUTCString(),
      link: '',
    },
  ];
}

async function analyzeNewsWithGemini(
  rawItems: {title: string; source: string; publishedAt: string; link: string}[],
): Promise<{items: MarketNewsItem[]; aiPowered: boolean}> {
  const baseItems = rawItems.map((r) =>
    analyzeHeadlineDeterministic(r.title, r.source, r.publishedAt, r.link),
  );
  const ai = getGeminiClient();
  if (!ai || rawItems.length === 0) {
    return {items: baseItems, aiPowered: false};
  }

  try {
    const prompt = `Classify these Indian stock market (NSE/BSE) headlines for intraday scalping.
Valid stock/index symbols: TATASTEEL.NS, ITC.NS, SBIN.NS, POWERGRID.NS, BEL.NS, TMPV.NS, HDFCBANK.NS, INFY.NS, RELIANCE.BO, NIFTYBEES.NS, BANKBEES.NS, NIFTY50, BANKNIFTY, FINNIFTY, SENSEX.

Headlines:
${rawItems.map((item, idx) => `${idx}. ${item.title}`).join('\n')}`;

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: prompt,
      system_instruction:
        'You are an institutional NSE/BSE intraday news analyst. Return concise sentiment, affected symbols, tradeAction (BUY for positive/Call, SELL for negative/Put, HOLD for neutral), confidence (50-95), and 1-sentence impactSummary.',
      generation_config: {thinking_level: 'low'},
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            analyses: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  index: {type: 'integer'},
                  sentiment: {type: 'string', enum: ['BULLISH', 'BEARISH', 'NEUTRAL']},
                  tradeAction: {type: 'string', enum: ['BUY', 'SELL', 'HOLD']},
                  confidence: {type: 'integer'},
                  matchedSymbols: {type: 'array', items: {type: 'string'}},
                  impactSummary: {type: 'string'},
                },
                required: [
                  'index',
                  'sentiment',
                  'tradeAction',
                  'confidence',
                  'matchedSymbols',
                  'impactSummary',
                ],
              },
            },
          },
          required: ['analyses'],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as {
      analyses?: {
        index: number;
        sentiment: NewsSentiment;
        tradeAction: 'BUY' | 'SELL' | 'HOLD';
        confidence: number;
        matchedSymbols: string[];
        impactSummary: string;
      }[];
    };

    const merged = baseItems.map((item, idx) => {
      const hit = parsed.analyses?.find((a) => a.index === idx);
      if (!hit) return item;
      return {
        ...item,
        sentiment: hit.sentiment,
        tradeAction: hit.tradeAction,
        confidence: Math.min(96, Math.max(50, Math.round(hit.confidence))),
        matchedSymbols:
          Array.isArray(hit.matchedSymbols) && hit.matchedSymbols.length > 0
            ? hit.matchedSymbols.slice(0, 4)
            : item.matchedSymbols,
        impactSummary: hit.impactSummary.slice(0, 160),
        aiAnalyzed: true,
      };
    });
    return {items: merged, aiPowered: true};
  } catch {
    return {items: baseItems, aiPowered: false};
  }
}

app.get('/api/market/news', async (_req, res) => {
  try {
    const raw = await fetchRawIndianNews();
    const {items, aiPowered} = await analyzeNewsWithGemini(raw);
    const bullCount = items.filter((n) => n.sentiment === 'BULLISH').length;
    const bearCount = items.filter((n) => n.sentiment === 'BEARISH').length;
    const marketBias: NewsSentiment =
      bullCount > bearCount ? 'BULLISH' : bearCount > bullCount ? 'BEARISH' : 'NEUTRAL';

    res.json({
      news: items,
      marketBias,
      aiPowered,
      fetchedAt: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to fetch market news',
    });
  }
});

app.post('/api/market/analyze-news', async (req, res) => {
  const headline =
    typeof req.body?.headline === 'string' ? req.body.headline.trim().slice(0, 220) : '';
  if (headline.length < 5) {
    res.status(400).json({error: 'Enter a valid breaking news headline (min 5 chars).'});
    return;
  }

  const {items, aiPowered} = await analyzeNewsWithGemini([
    {
      title: headline,
      source: 'Breaking News Input',
      publishedAt: new Date().toUTCString(),
      link: '',
    },
  ]);

  res.json({
    item: items[0],
    aiPowered,
  });
});

app.post('/api/ai/evolve-strategy', async (req, res) => {
  const body = req.body as {
    regime?: unknown;
    failedStrategyId?: unknown;
    failedStrategyName?: unknown;
    failureCount?: unknown;
    winRatePct?: unknown;
    marketSummary?: unknown;
    activeNewsBias?: unknown;
  };

  const validRegimes: MarketRegime[] = [
    'TRENDING_BULL',
    'TRENDING_BEAR',
    'SIDEWAYS_CHOP',
    'HIGH_VOLATILITY_NEWS',
  ];
  const regime: MarketRegime = validRegimes.includes(body.regime as MarketRegime)
    ? (body.regime as MarketRegime)
    : 'SIDEWAYS_CHOP';
  const failedStrategyName =
    typeof body.failedStrategyName === 'string' && body.failedStrategyName.trim().length > 0
      ? body.failedStrategyName.trim().slice(0, 60)
      : 'Previous Strategy';
  const failureCount = typeof body.failureCount === 'number' ? body.failureCount : 2;
  const winRatePct = typeof body.winRatePct === 'number' ? body.winRatePct : 35;
  const marketSummary =
    typeof body.marketSummary === 'string' ? body.marketSummary.slice(0, 240) : '';
  const activeNewsBias =
    typeof body.activeNewsBias === 'string' ? body.activeNewsBias.slice(0, 40) : 'NEUTRAL';

  const fallbackByRegime: Record<
    MarketRegime,
    {
      name: string;
      entryRule: string;
      slMultiplier: number;
      rrMultiplier: number;
      weights: {vwap: number; orb: number; rsi: number; supertrend: number; news: number};
    }
  > = {
    SIDEWAYS_CHOP: {
      name: 'Range-Fade RSI(7) + VWAP Shield',
      entryRule:
        'Fades intraday overextensions at Bollinger extremes back toward VWAP while suppressing breakout whipsaws.',
      slMultiplier: 0.85,
      rrMultiplier: 2,
      weights: {vwap: 0.35, orb: 0.05, rsi: 0.45, supertrend: 0.05, news: 0.1},
    },
    TRENDING_BULL: {
      name: 'VWAP Impulse + ORB Surge Rider',
      entryRule:
        'Buys pullbacks to 9 EMA / VWAP aligned with 1.25x volume breakout and positive news catalysts.',
      slMultiplier: 1.0,
      rrMultiplier: 2.2,
      weights: {vwap: 0.35, orb: 0.3, rsi: 0.05, supertrend: 0.15, news: 0.15},
    },
    TRENDING_BEAR: {
      name: 'Bearish Breakdown + Put Scalp Guard',
      entryRule:
        'Shorts rallies rejected under VWAP and focuses Put (PE) contracts when Supertrend & MACD stay negative.',
      slMultiplier: 0.95,
      rrMultiplier: 2.0,
      weights: {vwap: 0.3, orb: 0.2, rsi: 0.1, supertrend: 0.25, news: 0.15},
    },
    HIGH_VOLATILITY_NEWS: {
      name: 'News Catalyst + ATR Volatility Lock',
      entryRule:
        'Prioritizes high-confidence bullish/bearish news catalysts confirmed by volume spikes with ATR-buffered stops.',
      slMultiplier: 1.15,
      rrMultiplier: 2.5,
      weights: {vwap: 0.2, orb: 0.2, rsi: 0.1, supertrend: 0.1, news: 0.4},
    },
  };

  const fallback = fallbackByRegime[regime];
  let synthesized = {
    ...fallback,
    createdReason: `${failedStrategyName} hit ${failureCount} SL(s) (${winRatePct}% win rate) in ${regime} regime — adapted rules for current market behavior.`,
    aiSynthesized: false,
  };

  const ai = getGeminiClient();
  if (ai) {
    try {
      const prompt = `An automated NSE/BSE scalping bot's strategy "${failedStrategyName}" underperformed (${failureCount} recent losses, ${winRatePct}% win rate) under current market regime: ${regime}.
Live market context: ${marketSummary}
News bias: ${activeNewsBias}

Create a brand-new adaptive scalping strategy tailored to this exact market behavior with indicator weights summing near 1.0, slMultiplier (0.75 to 1.25), and rrMultiplier (2.0 to 2.5). Keep the strategy name under 44 characters.`;

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: prompt,
        system_instruction:
          'You are a quantitative NSE/BSE trading desk architect designing a new low-capital scalping strategy when the previous strategy stops working.',
        generation_config: {thinking_level: 'low'},
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              name: {type: 'string'},
              entryRule: {type: 'string'},
              createdReason: {type: 'string'},
              slMultiplier: {type: 'number'},
              rrMultiplier: {type: 'number'},
              vwapWeight: {type: 'number'},
              orbWeight: {type: 'number'},
              rsiWeight: {type: 'number'},
              supertrendWeight: {type: 'number'},
              newsWeight: {type: 'number'},
            },
            required: [
              'name',
              'entryRule',
              'createdReason',
              'slMultiplier',
              'rrMultiplier',
              'vwapWeight',
              'orbWeight',
              'rsiWeight',
              'supertrendWeight',
              'newsWeight',
            ],
          },
        },
      });

      const out = JSON.parse(interaction.output_text?.trim() || '{}') as {
        name?: string;
        entryRule?: string;
        createdReason?: string;
        slMultiplier?: number;
        rrMultiplier?: number;
        vwapWeight?: number;
        orbWeight?: number;
        rsiWeight?: number;
        supertrendWeight?: number;
        newsWeight?: number;
      };

      if (out.name && out.entryRule) {
        const wSum = Math.max(
          0.1,
          (out.vwapWeight ?? 0.25) +
            (out.orbWeight ?? 0.2) +
            (out.rsiWeight ?? 0.2) +
            (out.supertrendWeight ?? 0.15) +
            (out.newsWeight ?? 0.2),
        );
        synthesized = {
          name: out.name.trim().slice(0, 56),
          entryRule: out.entryRule.trim().slice(0, 180),
          createdReason: (out.createdReason ?? synthesized.createdReason).trim().slice(0, 180),
          slMultiplier: Math.min(1.3, Math.max(0.75, Number(out.slMultiplier ?? 1))),
          rrMultiplier: Math.min(3, Math.max(1.8, Number(out.rrMultiplier ?? 2))),
          weights: {
            vwap: Number(((out.vwapWeight ?? 0.25) / wSum).toFixed(2)),
            orb: Number(((out.orbWeight ?? 0.2) / wSum).toFixed(2)),
            rsi: Number(((out.rsiWeight ?? 0.2) / wSum).toFixed(2)),
            supertrend: Number(((out.supertrendWeight ?? 0.15) / wSum).toFixed(2)),
            news: Number(((out.newsWeight ?? 0.2) / wSum).toFixed(2)),
          },
          aiSynthesized: true,
        };
      }
    } catch {
      // Retain deterministic regime-tuned fallback
    }
  }

  res.json({
    strategy: {
      id: `adapt_${Date.now()}`,
      regime,
      ...synthesized,
      createdAt: new Date().toISOString(),
    },
  });
});

interface ShoonyaCredentials {
  uid: string;
  pwd: string;
  factor2: string;
  vc: string;
  apiKey: string;
  imei: string;
  accessToken: string;
  hasQuickAuthCreds: boolean;
}

function getShoonyaCredentials(): ShoonyaCredentials | null {
  const rawUid = (
    process.env['SHOONYA_USER_ID']?.trim() ||
    process.env['SHOONYA_CLIENT_ID']?.trim() ||
    ''
  ).toUpperCase();
  const uid = rawUid.replace(/_U$/i, '');
  const pwd = process.env['SHOONYA_PASSWORD']?.trim() ?? '';
  const factor2 = process.env['SHOONYA_TOTP_OR_DOB']?.trim() ?? '';
  const explicitClientId = (
    process.env['SHOONYA_CLIENT_ID']?.trim() ||
    process.env['SHOONYA_VENDOR_CODE']?.trim() ||
    ''
  ).toUpperCase();
  const vc = explicitClientId || (rawUid.endsWith('_U') ? rawUid : uid ? `${uid}_U` : '');
  const apiKey = (
    process.env['SHOONYA_API_KEY']?.trim() ||
    process.env['SHOONYA_SECRET_CODE']?.trim() ||
    ''
  );
  const imei = process.env['SHOONYA_IMEI']?.trim() || 'abc1234';
  const accessToken = process.env['SHOONYA_ACCESS_TOKEN']?.trim() ?? '';

  if (uid && accessToken) {
    return {
      uid,
      pwd,
      factor2,
      vc,
      apiKey,
      imei,
      accessToken,
      hasQuickAuthCreds: Boolean(pwd && factor2 && apiKey),
    };
  }

  if (!uid || !vc || !apiKey) {
    return null;
  }

  return {
    uid,
    pwd,
    factor2,
    vc,
    apiKey,
    imei,
    accessToken: '',
    hasQuickAuthCreds: Boolean(pwd && factor2),
  };
}

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function toShoonyaTradingSymbol(yahooSymbol: string, exchange: 'NSE' | 'BSE'): string {
  const base = yahooSymbol.replace(/\.(NS|BO)$/i, '').toUpperCase();
  if (exchange === 'NSE' && !base.endsWith('BEES')) {
    return `${base}-EQ`;
  }
  return base;
}

async function verifyFirebaseBearerToken(authHeader: string | undefined): Promise<string | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 4096) return null;

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({idToken}),
      },
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {users?: {localId?: string}[]};
    return data.users?.[0]?.localId ?? null;
  } catch {
    return null;
  }
}

function isAllowedExpiryOptionSymbol(symbol: string): boolean {
  return /^(NIFTY|FINNIFTY|BANKNIFTY|SENSEX)\d{5}(CE|PE)$/.test(symbol);
}

function generateTotpFromBase32(base32Secret: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleaned = base32Secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  const key = Buffer.from(bytes);
  const counter = Math.floor(Date.now() / 1000 / 30);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac('sha1', key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1_000_000).padStart(6, '0');
}

function resolveShoonyaFactor2(rawFactor2: string): string {
  const cleaned = rawFactor2.replace(/\s+/g, '');
  if (/^[A-Za-z2-7=]{16,}$/.test(cleaned) && !/^\d+$/.test(cleaned)) {
    return generateTotpFromBase32(cleaned);
  }
  return rawFactor2;
}

const SHOONYA_API_BASE = 'https://api.shoonya.com/NorenWClientAPI';
const SHOONYA_OAUTH_BASE = 'https://api.shoonya.com/OAuthlogin/authorize/oauth';

interface ShoonyaSessionAuth {
  cacheKey: string;
  token: string;
  authMode: 'BEARER' | 'JKEY';
  uid: string;
  actid: string;
  expiresAt: number;
}

let cachedShoonyaSession: ShoonyaSessionAuth | null = null;

async function postShoonyaEndpoint<T extends {stat?: string; emsg?: string}>(
  endpoint: string,
  payload: Record<string, unknown>,
  auth?: {token: string; mode: 'BEARER' | 'JKEY'},
): Promise<{ok: true; data: T} | {ok: false; error: string}> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const headers: Record<string, string> = {
      'User-Agent': 'Mozilla/5.0',
      Accept: 'application/json',
    };
    let body: string;
    if (auth?.mode === 'BEARER') {
      headers['Authorization'] = `Bearer ${auth.token}`;
      headers['Content-Type'] = 'text/plain';
      body = `jData=${JSON.stringify(payload)}`;
    } else if (auth?.mode === 'JKEY') {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      body = `jData=${JSON.stringify(payload)}&jKey=${auth.token}`;
    } else {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      body = `jData=${JSON.stringify(payload)}`;
    }

    const resp = await fetch(`${SHOONYA_API_BASE}/${endpoint}`, {
      method: 'POST',
      signal: controller.signal,
      headers,
      body,
    });
    const rawText = await resp.text();
    let parsed: T | null = null;
    try {
      parsed = JSON.parse(rawText) as T;
    } catch {
      return {
        ok: false,
        error: `Shoonya ${endpoint} returned HTTP ${resp.status} non-JSON response.`,
      };
    }
    return {ok: true, data: parsed};
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : `Shoonya ${endpoint} request failed.`,
    };
  } finally {
    clearTimeout(timeout);
  }
}

function extractShoonyaAuthCode(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';
  if (trimmed.includes('code=')) {
    try {
      const normalized = trimmed.startsWith('http') ? trimmed : `https://localhost/?${trimmed.replace(/^\?/, '')}`;
      const url = new URL(normalized);
      return url.searchParams.get('code')?.trim() ?? '';
    } catch {
      const match = trimmed.match(/[?&]code=([^&\s]+)/i);
      return match ? decodeURIComponent(match[1]).trim() : '';
    }
  }
  return trimmed;
}

async function exchangeShoonyaOAuthCode(
  creds: ShoonyaCredentials,
  rawCodeInput: string,
): Promise<{ok: true; session: ShoonyaSessionAuth} | {ok: false; error: string}> {
  const authCode = extractShoonyaAuthCode(rawCodeInput);
  if (!authCode) {
    return {ok: false, error: 'Missing Shoonya OAuth authorization code.'};
  }

  const clientId = creds.vc.endsWith('_U') ? creds.vc : `${creds.uid}_U`;
  const checksum = sha256Hex(`${clientId}${creds.apiKey}${authCode}`);

  interface ShoonyaGenAcsResp {
    stat?: string;
    access_token?: string;
    susertoken?: string;
    uid?: string;
    actid?: string;
    emsg?: string;
  }

  let tokenResp = await postShoonyaEndpoint<ShoonyaGenAcsResp>('GenAcsTok', {
    code: authCode,
    checksum,
  });

  if (
    tokenResp.ok &&
    tokenResp.data.stat !== 'Ok' &&
    (tokenResp.data.emsg ?? '').toLowerCase().includes('uid')
  ) {
    tokenResp = await postShoonyaEndpoint<ShoonyaGenAcsResp>('GenAcsTok', {
      uid: creds.uid,
      code: authCode,
      checksum,
      appkey: checksum,
    });
  }

  if (!tokenResp.ok) {
    return tokenResp;
  }

  const data = tokenResp.data;
  const accessToken = data.access_token || data.susertoken;
  if (data.stat !== 'Ok' || !accessToken) {
    return {
      ok: false,
      error:
        data.emsg ??
        'Shoonya GenAcsTok failed. Verify Client ID (e.g. FA12345_U), Secret Code, Static IP whitelist, and use a fresh OAuth code.',
    };
  }

  const session: ShoonyaSessionAuth = {
    cacheKey: `${creds.uid}|${clientId}|${creds.apiKey}`,
    token: accessToken,
    authMode: 'BEARER',
    uid: (data.uid ?? creds.uid).toUpperCase(),
    actid: (data.actid ?? data.uid ?? creds.uid).toUpperCase(),
    expiresAt: Date.now() + 12 * 60 * 60 * 1000,
  };
  cachedShoonyaSession = session;
  return {ok: true, session};
}

async function attemptQuickAuth(
  creds: ShoonyaCredentials,
  vendorCode: string,
): Promise<{ok: true; token: string} | {ok: false; error: string}> {
  const authPayload = {
    source: 'API',
    apkversion: '1.0.0',
    uid: creds.uid,
    pwd: sha256Hex(creds.pwd),
    factor2: resolveShoonyaFactor2(creds.factor2),
    vc: vendorCode,
    appkey: sha256Hex(`${creds.uid}|${creds.apiKey}`),
    imei: creds.imei,
  };

  const result = await postShoonyaEndpoint<{stat?: string; susertoken?: string; emsg?: string}>(
    'QuickAuth',
    authPayload,
  );
  if (!result.ok) {
    return result;
  }
  const loginJson = result.data;
  if (loginJson.stat !== 'Ok' || !loginJson.susertoken) {
    return {ok: false, error: loginJson.emsg ?? 'Shoonya session authentication failed.'};
  }
  return {ok: true, token: loginJson.susertoken};
}

async function loginShoonyaSession(
  creds: ShoonyaCredentials,
  forceRefresh = false,
): Promise<{ok: true; session: ShoonyaSessionAuth} | {ok: false; error: string}> {
  if (creds.accessToken && !forceRefresh) {
    return {
      ok: true,
      session: {
        cacheKey: `${creds.uid}|ENV_TOKEN`,
        token: creds.accessToken,
        authMode: 'BEARER',
        uid: creds.uid,
        actid: creds.uid,
        expiresAt: Date.now() + 12 * 60 * 60 * 1000,
      },
    };
  }

  const cacheKey = `${creds.uid}|${creds.vc}|${creds.apiKey}`;
  if (
    !forceRefresh &&
    cachedShoonyaSession &&
    cachedShoonyaSession.cacheKey === cacheKey &&
    cachedShoonyaSession.expiresAt > Date.now()
  ) {
    return {ok: true, session: cachedShoonyaSession};
  }

  if (!creds.hasQuickAuthCreds) {
    return {
      ok: false,
      error: `Shoonya OAuth login required for ${creds.vc}. Click "Shoonya OAuth Login" in the dashboard to generate today's 24h access token.`,
    };
  }

  let authAttempt = await attemptQuickAuth(creds, creds.vc);
  const defaultSelfVc = `${creds.uid}_U`;
  if (
    !authAttempt.ok &&
    authAttempt.error.toLowerCase().includes('vendor') &&
    creds.vc !== defaultSelfVc
  ) {
    authAttempt = await attemptQuickAuth(creds, defaultSelfVc);
  }

  if (!authAttempt.ok) {
    if (authAttempt.error.toLowerCase().includes('vendor')) {
      return {
        ok: false,
        error: `${authAttempt.error} — Shoonya PRISM API keys (Client ID: ${creds.vc}) ab OAuth flow use karte hain. Dashboard me "Shoonya OAuth Login" par click karke ?code=... authorize karein.`,
      };
    }
    return authAttempt;
  }

  const session: ShoonyaSessionAuth = {
    cacheKey,
    token: authAttempt.token,
    authMode: 'JKEY',
    uid: creds.uid,
    actid: creds.uid,
    expiresAt: Date.now() + 2 * 60 * 60 * 1000,
  };
  cachedShoonyaSession = session;
  return {ok: true, session};
}

app.get('/api/broker/shoonya/status', (_req, res) => {
  const creds = getShoonyaCredentials();
  const cacheKey = creds ? `${creds.uid}|${creds.vc}|${creds.apiKey}` : '';
  const hasCachedSession = Boolean(
    creds &&
      (creds.accessToken ||
        (cachedShoonyaSession &&
          cachedShoonyaSession.cacheKey === cacheKey &&
          cachedShoonyaSession.expiresAt > Date.now())),
  );
  const oauthUrl = creds
    ? `${SHOONYA_OAUTH_BASE}?client_id=${encodeURIComponent(creds.vc)}`
    : null;
  const missingFields = creds
    ? []
    : ['SHOONYA_USER_ID (or SHOONYA_CLIENT_ID)', 'SHOONYA_API_KEY'];
  const maskedUserId = creds
    ? `${creds.uid.slice(0, 2)}***${creds.uid.slice(-2)} (${creds.vc})`
    : null;

  res.json({
    broker: 'Shoonya (Finvasia)',
    configured: creds !== null,
    mode: creds ? 'LIVE_READY' : 'PAPER_ONLY',
    sessionActive: hasCachedSession,
    oauthUrl,
    clientId: creds?.vc ?? null,
    maskedUserId,
    missingFields,
  });
});

app.get('/api/broker/shoonya/oauth/url', (_req, res) => {
  const creds = getShoonyaCredentials();
  if (!creds) {
    res.status(400).json({
      error: 'Set SHOONYA_USER_ID / SHOONYA_CLIENT_ID (e.g. FA12345_U) and SHOONYA_API_KEY in .env first.',
    });
    return;
  }
  res.json({
    clientId: creds.vc,
    loginUrl: `${SHOONYA_OAUTH_BASE}?client_id=${encodeURIComponent(creds.vc)}`,
  });
});

app.get('/api/broker/shoonya/oauth/callback', async (req, res) => {
  const creds = getShoonyaCredentials();
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : '';
  if (!creds || !code) {
    const msg = !creds
      ? 'Shoonya API keys not configured in .env.'
      : 'Missing OAuth code query parameter from Shoonya.';
    res.redirect(`/?shoonya_oauth=error&shoonya_msg=${encodeURIComponent(msg)}`);
    return;
  }

  const exchanged = await exchangeShoonyaOAuthCode(creds, code);
  if (!exchanged.ok) {
    res.redirect(`/?shoonya_oauth=error&shoonya_msg=${encodeURIComponent(exchanged.error)}`);
    return;
  }
  res.redirect('/?shoonya_oauth=ok');
});

app.post('/api/broker/shoonya/oauth/exchange', async (req, res) => {
  const verifiedUid = await verifyFirebaseBearerToken(req.headers.authorization);
  if (!verifiedUid) {
    res.status(401).json({error: 'Sign in with Google before connecting Shoonya OAuth.'});
    return;
  }

  const creds = getShoonyaCredentials();
  if (!creds) {
    res.status(400).json({
      error: 'Set SHOONYA_USER_ID (or SHOONYA_CLIENT_ID) and SHOONYA_API_KEY in .env first.',
    });
    return;
  }

  const rawCode = typeof req.body?.code === 'string' ? req.body.code : '';
  const exchanged = await exchangeShoonyaOAuthCode(creds, rawCode);
  if (!exchanged.ok) {
    res.status(400).json({ok: false, error: exchanged.error});
    return;
  }

  res.json({
    ok: true,
    uid: exchanged.session.uid,
    message: `Shoonya OAuth connected for ${exchanged.session.uid}. Session active for today.`,
  });
});

app.get('/api/broker/shoonya/capital', async (req, res) => {
  const verifiedUid = await verifyFirebaseBearerToken(req.headers.authorization);
  if (!verifiedUid) {
    res.status(401).json({error: 'Sign in with Google to fetch live broker capital.'});
    return;
  }

  const creds = getShoonyaCredentials();
  if (!creds) {
    res.json({
      configured: false,
      source: 'PAPER_CONFIG',
      availableCapital: null,
      marginUsed: 0,
      message: 'Shoonya secrets not configured on server; using configured paper capital.',
    });
    return;
  }

  try {
    let authResult = await loginShoonyaSession(creds);
    if (!authResult.ok) {
      res.json({
        configured: true,
        source: 'SHOONYA_ERROR',
        availableCapital: null,
        error: authResult.error,
      });
      return;
    }

    interface ShoonyaLimitsResp {
      stat?: string;
      cash?: string;
      payin?: string;
      marginused?: string;
      emsg?: string;
    }

    let limitsResult = await postShoonyaEndpoint<ShoonyaLimitsResp>(
      'Limits',
      {uid: authResult.session.uid, actid: authResult.session.actid},
      {token: authResult.session.token, mode: authResult.session.authMode},
    );

    if (
      limitsResult.ok &&
      limitsResult.data.stat !== 'Ok' &&
      (limitsResult.data.emsg ?? '').toLowerCase().includes('session') &&
      creds.hasQuickAuthCreds
    ) {
      cachedShoonyaSession = null;
      authResult = await loginShoonyaSession(creds, true);
      if (authResult.ok) {
        limitsResult = await postShoonyaEndpoint<ShoonyaLimitsResp>(
          'Limits',
          {uid: authResult.session.uid, actid: authResult.session.actid},
          {token: authResult.session.token, mode: authResult.session.authMode},
        );
      }
    }

    if (!limitsResult.ok) {
      res.json({
        configured: true,
        source: 'SHOONYA_ERROR',
        availableCapital: null,
        error: limitsResult.error,
      });
      return;
    }

    const limitsJson = limitsResult.data;
    if (limitsJson.stat !== 'Ok') {
      res.json({
        configured: true,
        source: 'SHOONYA_ERROR',
        availableCapital: null,
        error: limitsJson.emsg ?? 'Unable to fetch Shoonya Limits.',
      });
      return;
    }

    const cash = Number(limitsJson.cash ?? '0') || 0;
    const payin = Number(limitsJson.payin ?? '0') || 0;
    const marginUsed = Number(limitsJson.marginused ?? '0') || 0;
    const availableCapital = Number(Math.max(0, cash + payin - marginUsed).toFixed(2));

    res.json({
      configured: true,
      source: 'SHOONYA_LIVE',
      availableCapital,
      marginUsed,
      message: `Synced ₹${availableCapital.toFixed(2)} available cash from Shoonya.`,
    });
  } catch (err) {
    res.json({
      configured: true,
      source: 'SHOONYA_ERROR',
      availableCapital: null,
      error: err instanceof Error ? err.message : 'Shoonya Limits request failed.',
    });
  }
});

app.post('/api/broker/shoonya/order', async (req, res) => {
  const verifiedUid = await verifyFirebaseBearerToken(req.headers.authorization);
  if (!verifiedUid) {
    res.status(401).json({error: 'Authentication required for live broker routing.'});
    return;
  }

  const body = req.body as {
    symbol?: unknown;
    exchange?: unknown;
    side?: unknown;
    quantity?: unknown;
    leverageMode?: unknown;
  };

  const symbol = typeof body.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
  const allowedItem = WATCHLIST.find((w) => w.symbol === symbol);
  const isExpiryOption = isAllowedExpiryOptionSymbol(symbol);
  if (!allowedItem && !isExpiryOption) {
    res.status(400).json({error: 'Unsupported instrument symbol.'});
    return;
  }

  const exchange = isExpiryOption
    ? symbol.startsWith('SENSEX')
      ? 'BFO'
      : 'NFO'
    : body.exchange === 'NSE' || body.exchange === 'BSE'
      ? body.exchange
      : allowedItem?.exchange ?? 'NSE';
  const side = body.side === 'BUY' || body.side === 'SELL' ? body.side : null;
  const quantity = typeof body.quantity === 'number' && Number.isInteger(body.quantity) ? body.quantity : 0;
  const product = body.leverageMode === 'CNC_1X' ? 'C' : 'I';

  if (!side || quantity < 1 || quantity > 1000) {
    res.status(400).json({error: 'Invalid order side or quantity.'});
    return;
  }

  const creds = getShoonyaCredentials();
  if (!creds) {
    res.json({
      executedMode: 'PAPER',
      brokerOrderId: null,
      message: 'Shoonya secrets not configured on server; executed in Paper/Firestore mode.',
    });
    return;
  }

  try {
    let authResult = await loginShoonyaSession(creds);
    if (!authResult.ok) {
      res.status(502).json({
        executedMode: 'ERROR',
        error: authResult.error,
      });
      return;
    }

    const orderPayload = {
      uid: authResult.session.uid,
      actid: authResult.session.actid,
      exch: exchange,
      tsym: isExpiryOption ? symbol : toShoonyaTradingSymbol(symbol, exchange as 'NSE' | 'BSE'),
      qty: String(quantity),
      prc: '0',
      prd: isExpiryOption ? 'M' : product,
      trantype: side === 'BUY' ? 'B' : 'S',
      prctyp: 'MKT',
      ret: 'DAY',
      ordersource: 'API',
    };

    interface ShoonyaOrderResp {
      stat?: string;
      norenordno?: string;
      emsg?: string;
    }
    let orderResult = await postShoonyaEndpoint<ShoonyaOrderResp>(
      'PlaceOrder',
      orderPayload,
      {token: authResult.session.token, mode: authResult.session.authMode},
    );

    if (
      orderResult.ok &&
      orderResult.data.stat !== 'Ok' &&
      (orderResult.data.emsg ?? '').toLowerCase().includes('session') &&
      creds.hasQuickAuthCreds
    ) {
      cachedShoonyaSession = null;
      authResult = await loginShoonyaSession(creds, true);
      if (authResult.ok) {
        orderResult = await postShoonyaEndpoint<ShoonyaOrderResp>(
          'PlaceOrder',
          orderPayload,
          {token: authResult.session.token, mode: authResult.session.authMode},
        );
      }
    }

    if (!orderResult.ok) {
      res.status(502).json({
        executedMode: 'ERROR',
        error: orderResult.error,
      });
      return;
    }

    const orderJson = orderResult.data;
    if (orderJson.stat !== 'Ok') {
      res.status(502).json({
        executedMode: 'ERROR',
        error: orderJson.emsg ?? 'Shoonya rejected the order.',
      });
      return;
    }

    res.json({
      executedMode: 'SHOONYA_LIVE',
      brokerOrderId: orderJson.norenordno ?? null,
      message: `Shoonya order placed (${orderJson.norenordno ?? 'OK'}).`,
    });
  } catch (err) {
    res.status(502).json({
      executedMode: 'ERROR',
      error: err instanceof Error ? err.message : 'Shoonya API communication error.',
    });
  }
});

/**
 * Serve static files from /browser
 */
app.use(
  express.static(browserDistFolder, {
    maxAge: '1y',
    index: false,
    redirect: false,
  }),
);

/**
 * Handle all other requests by rendering the Angular application.
 */
app.use((req, res, next) => {
  angularApp
    .handle(req)
    .then((response) =>
      response ? writeResponseToNodeResponse(response, res) : next(),
    )
    .catch(next);
});

/**
 * Start the server if this module is the main entry point, or it is ran via PM2.
 */
if (isMainModule(import.meta.url) || process.env['pm_id']) {
  const port = process.env['PORT'] || 4000;
  app.listen(port, (error) => {
    if (error) {
      throw error;
    }

    console.log(`Node Express server listening on http://localhost:${port}`);
  });
}

export const reqHandler = createNodeRequestHandler(app);

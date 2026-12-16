import {
  AdaptiveStrategy,
  ExpiryIndexGroup,
  IndexBenchmark,
  MarketFeedResponse,
  MarketNewsItem,
  MarketQuote,
  MarketRegime,
  MarketSessionInfo,
  NewsSentiment,
  OhlcvCandle,
  StrategySignal,
} from '../models/trading.models';

interface CandleBar {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface WatchlistDef {
  symbol: string;
  name: string;
  exchange: 'NSE' | 'BSE';
  sector: string;
  basePrice: number;
}

const CLIENT_WATCHLIST: WatchlistDef[] = [
  {symbol: 'TATASTEEL.NS', name: 'Tata Steel Ltd', exchange: 'NSE', sector: 'Metals', basePrice: 148.6},
  {symbol: 'ITC.NS', name: 'ITC Ltd', exchange: 'NSE', sector: 'FMCG', basePrice: 468.25},
  {symbol: 'SBIN.NS', name: 'State Bank of India', exchange: 'NSE', sector: 'Banking', basePrice: 834.4},
  {symbol: 'POWERGRID.NS', name: 'Power Grid Corp', exchange: 'NSE', sector: 'Utilities', basePrice: 318.9},
  {symbol: 'BEL.NS', name: 'Bharat Electronics', exchange: 'NSE', sector: 'Defence', basePrice: 294.7},
  {symbol: 'NIFTYBEES.NS', name: 'Nippon Nifty 50 ETF', exchange: 'NSE', sector: 'Index ETF', basePrice: 271.85},
  {symbol: 'BANKBEES.NS', name: 'Nippon Bank ETF', exchange: 'NSE', sector: 'Bank ETF', basePrice: 524.1},
  {symbol: 'TATAMOTORS.NS', name: 'Tata Motors Ltd', exchange: 'NSE', sector: 'Auto', basePrice: 792.5},
  {symbol: 'HDFCBANK.NS', name: 'HDFC Bank Ltd', exchange: 'NSE', sector: 'Banking', basePrice: 1742.2},
  {symbol: 'INFY.NS', name: 'Infosys Ltd', exchange: 'NSE', sector: 'IT', basePrice: 1894.5},
  {symbol: 'TATASTEEL.BO', name: 'Tata Steel BSE', exchange: 'BSE', sector: 'Metals', basePrice: 148.55},
  {symbol: 'ITC.BO', name: 'ITC Ltd BSE', exchange: 'BSE', sector: 'FMCG', basePrice: 468.1},
  {symbol: 'SBIN.BO', name: 'SBI BSE', exchange: 'BSE', sector: 'Banking', basePrice: 834.15},
  {symbol: 'RELIANCE.BO', name: 'Reliance Industries BSE', exchange: 'BSE', sector: 'Energy', basePrice: 1274.8},
];

export function getClientIstSessionInfo(): MarketSessionInfo {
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

  const map: Record<string, string> = {};
  for (const p of istParts) {
    map[p.type] = p.value;
  }

  const weekday = map['weekday'] ?? 'Mon';
  const hour = Number(map['hour'] ?? '10');
  const minute = Number(map['minute'] ?? '30');
  const totalMinutes = hour * 60 + minute;
  const isWeekday = !['Sat', 'Sun'].includes(weekday);
  const isOpen = isWeekday && totalMinutes >= 9 * 60 + 15 && totalMinutes <= 15 * 60 + 30;

  const istToday = new Date(now.toLocaleString('en-US', {timeZone: 'Asia/Kolkata'}));
  const nextWeek = new Date(istToday.getTime() + 7 * 86_400_000);
  const isLastTuesday = weekday === 'Tue' && nextWeek.getMonth() !== istToday.getMonth();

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
    istTime: `${map['hour'] ?? '10'}:${map['minute'] ?? '30'}:${map['second'] ?? '00'} IST`,
    tradeDate: `${map['year'] ?? '2026'}-${map['month'] ?? '12'}-${map['day'] ?? '16'}`,
    weekdayName: weekday,
    isNiftyExpiryDay,
    isSensexExpiryDay,
    isMonthlyNseExpiry: isLastTuesday,
    activeExpiryIndices,
    niftyAtmStrike: 24600,
    sessionLabel: isOpen ? 'Paper Mode · Market Live IST' : 'Paper Mode · Offline Feed',
  };
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function buildBars(symbol: string, basePrice: number, count = 60, intervalMs = 300_000): CandleBar[] {
  const seed = hashSeed(symbol) % 100;
  const bars: CandleBar[] = [];
  const stepPhase = Math.floor(Date.now() / 15_000) % 1000;
  let price = basePrice * (0.994 + (seed % 7) * 0.0008);
  const now = Date.now();
  const trendSlope = seed % 3 === 0 ? -0.00025 : 0.00038;

  for (let i = 0; i < count; i++) {
    const wave =
      Math.sin((i + seed + stepPhase * 0.05) * 0.42) * basePrice * 0.0019 +
      basePrice * trendSlope;
    const open = Number(price.toFixed(2));
    const close = Number(Math.max(1, price + wave).toFixed(2));
    const high = Number((Math.max(open, close) + basePrice * 0.0013).toFixed(2));
    const low = Number(Math.max(0.5, Math.min(open, close) - basePrice * 0.0012).toFixed(2));
    bars.push({
      timestamp: now - (count - i) * intervalMs,
      open,
      high,
      low,
      close,
      volume: Math.round(38000 + ((i + seed) % 6) * 16500 + (i === count - 1 ? 42000 : 0)),
    });
    price = close;
  }
  return bars;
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
    sum += Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose));
    count++;
  }
  return count > 0 ? sum / count : bars[bars.length - 1].close * 0.004;
}

function evaluateBars(bars: CandleBar[], lastPrice: number): {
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

  let vwapScore = 64;
  let vwapDir: 'BUY' | 'SELL' | 'NEUTRAL' = 'BUY';
  let vwapReason = `Price ₹${lastPrice.toFixed(2)} holding near VWAP ₹${vwap.toFixed(2)}`;
  if (lastPrice > vwap && ema9 >= ema21) {
    vwapDir = 'BUY';
    vwapScore = 88;
    vwapReason = `Price ₹${lastPrice.toFixed(2)} above VWAP (₹${vwap.toFixed(2)}) with 9 EMA > 21 EMA`;
  } else if (lastPrice < vwap && ema9 < ema21) {
    vwapDir = 'SELL';
    vwapScore = 82;
    vwapReason = `Price rejecting below VWAP (₹${vwap.toFixed(2)}) with bearish EMA cross`;
  }

  const orbSlice = recent.slice(0, Math.min(3, recent.length));
  const orbHigh = Math.max(...orbSlice.map((b) => b.high));
  const orbLow = Math.min(...orbSlice.map((b) => b.low));
  let orbDir: 'BUY' | 'SELL' | 'NEUTRAL' = 'NEUTRAL';
  let orbScore = 58;
  let orbReason = `Inside opening range ₹${orbLow.toFixed(2)}–₹${orbHigh.toFixed(2)}`;
  if (lastPrice > orbHigh) {
    orbDir = 'BUY';
    orbScore = volumeSpike >= 1.25 ? 86 : 76;
    orbReason = `ORB High ₹${orbHigh.toFixed(2)} breakout (${volumeSpike}x vol)`;
  } else if (lastPrice < orbLow) {
    orbDir = 'SELL';
    orbScore = volumeSpike >= 1.25 ? 83 : 73;
    orbReason = `ORB Low ₹${orbLow.toFixed(2)} breakdown (${volumeSpike}x vol)`;
  }

  const bbPeriod = closes.slice(-20);
  const bbMean = bbPeriod.reduce((a, b) => a + b, 0) / Math.max(1, bbPeriod.length);
  const variance = bbPeriod.reduce((a, b) => a + (b - bbMean) ** 2, 0) / Math.max(1, bbPeriod.length);
  const stdDev = Math.sqrt(variance);
  const bbUpper = bbMean + 2 * stdDev;
  const bbLower = bbMean - 2 * stdDev;
  let rsiDir: 'BUY' | 'SELL' | 'NEUTRAL' = 'NEUTRAL';
  let rsiScore = 54;
  let rsiReason = `RSI(7) at ${rsi7.toFixed(1)} inside Bollinger Bands`;
  if (rsi7 <= 38 || lastPrice <= bbLower * 1.003) {
    rsiDir = 'BUY';
    rsiScore = 84;
    rsiReason = `RSI(7) oversold (${rsi7.toFixed(1)}) near lower BB ₹${bbLower.toFixed(2)}`;
  } else if (rsi7 >= 65 || lastPrice >= bbUpper * 0.997) {
    rsiDir = 'SELL';
    rsiScore = 80;
    rsiReason = `RSI(7) overbought (${rsi7.toFixed(1)}) near upper BB ₹${bbUpper.toFixed(2)}`;
  }

  const ema12 = calcEma(closes, 12);
  const ema26 = calcEma(closes, 26);
  const macdLine = (ema12[ema12.length - 1] ?? lastPrice) - (ema26[ema26.length - 1] ?? lastPrice);
  const stDir: 'BUY' | 'SELL' | 'NEUTRAL' = macdLine >= 0 ? 'BUY' : 'SELL';
  const stScore = macdLine >= 0 ? 79 : 77;
  const stReason =
    macdLine >= 0
      ? `Bullish Supertrend + positive MACD (+${macdLine.toFixed(2)})`
      : `Bearish Supertrend + negative MACD (${macdLine.toFixed(2)})`;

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

function buildOptionQuote(params: {
  indexGroup: ExpiryIndexGroup;
  prefix: string;
  label: string;
  exchange: 'NSE' | 'BSE';
  spotPrice: number;
  strikeStep: number;
  lotSize: number;
  basePremium: number;
  optionSide: 'CALL' | 'PUT';
}): MarketQuote {
  const atmStrike = Math.round(params.spotPrice / params.strikeStep) * params.strikeStep;
  const suffix = params.optionSide === 'CALL' ? 'CE' : 'PE';
  const symbol = `${params.prefix}${atmStrike}${suffix}`;
  const bars = buildBars(symbol, params.basePremium, 60, 300_000);
  const price = bars[bars.length - 1].close;
  const evalResult = evaluateBars(bars, price);

  return {
    symbol,
    name: `${params.label} ${atmStrike} ${params.optionSide === 'CALL' ? 'Call (CE)' : 'Put (PE)'}`,
    exchange: params.exchange,
    sector: `${params.label} Expiry`,
    lotSize: params.lotSize,
    isNiftyExpiryInstrument: true,
    indexGroup: params.indexGroup,
    optionSide: params.optionSide,
    price,
    prevClose: params.basePremium,
    change: Number((price - params.basePremium).toFixed(2)),
    changePct: Number((((price - params.basePremium) / params.basePremium) * 100).toFixed(2)),
    source: 'CACHED_FALLBACK',
    ...evalResult,
    signals: evalResult.signals.map((s) => ({
      ...s,
      direction: 'BUY' as const,
      reason: `${params.label} Spot ₹${params.spotPrice.toFixed(0)} · ${params.optionSide} · ${s.reason}`,
    })),
    bestSignal: {
      ...evalResult.bestSignal,
      direction: 'BUY',
      score: Math.max(76, evalResult.bestSignal.score),
      reason: `${params.label} Spot ₹${params.spotPrice.toFixed(0)} · ${params.optionSide} · ${evalResult.bestSignal.reason}`,
    },
    candles: toOhlcvCandles(bars, 60),
  };
}

export function buildClientMarketFeed(): MarketFeedResponse {
  const session = getClientIstSessionInfo();

  const benchmarks: IndexBenchmark[] = [
    {symbol: '^NSEI', label: 'NIFTY 50', exchange: 'NSE', price: 24618.4, change: 112.35, changePct: 0.46, source: 'CACHED_FALLBACK'},
    {symbol: '^BSESN', label: 'SENSEX', exchange: 'BSE', price: 81245.6, change: 348.2, changePct: 0.43, source: 'CACHED_FALLBACK'},
    {symbol: '^NSEBANK', label: 'BANK NIFTY', exchange: 'NSE', price: 52340.15, change: 215.4, changePct: 0.41, source: 'CACHED_FALLBACK'},
    {symbol: 'NIFTY_FIN_SERVICE.NS', label: 'FINNIFTY', exchange: 'NSE', price: 24180.5, change: 96.8, changePct: 0.4, source: 'CACHED_FALLBACK'},
  ];

  const equityQuotes: MarketQuote[] = CLIENT_WATCHLIST.map((def) => {
    const bars = buildBars(def.symbol, def.basePrice, 60, 300_000);
    const price = bars[bars.length - 1].close;
    const prevClose = def.basePrice;
    const change = Number((price - prevClose).toFixed(2));
    const changePct = Number(((change / prevClose) * 100).toFixed(2));
    const evalResult = evaluateBars(bars, price);

    return {
      symbol: def.symbol,
      name: def.name,
      exchange: def.exchange,
      sector: def.sector,
      lotSize: 1,
      price,
      prevClose,
      change,
      changePct,
      source: 'CACHED_FALLBACK',
      ...evalResult,
      candles: toOhlcvCandles(bars, 60),
    };
  });

  const optionQuotes: MarketQuote[] = [
    buildOptionQuote({indexGroup: 'NIFTY50', prefix: 'NIFTY', label: 'NIFTY 50', exchange: 'NSE', spotPrice: 24618, strikeStep: 50, lotSize: 25, basePremium: 48.5, optionSide: 'CALL'}),
    buildOptionQuote({indexGroup: 'NIFTY50', prefix: 'NIFTY', label: 'NIFTY 50', exchange: 'NSE', spotPrice: 24618, strikeStep: 50, lotSize: 25, basePremium: 44.2, optionSide: 'PUT'}),
    buildOptionQuote({indexGroup: 'FINNIFTY', prefix: 'FINNIFTY', label: 'FINNIFTY', exchange: 'NSE', spotPrice: 24180, strikeStep: 50, lotSize: 25, basePremium: 38.4, optionSide: 'CALL'}),
    buildOptionQuote({indexGroup: 'FINNIFTY', prefix: 'FINNIFTY', label: 'FINNIFTY', exchange: 'NSE', spotPrice: 24180, strikeStep: 50, lotSize: 25, basePremium: 35.8, optionSide: 'PUT'}),
    buildOptionQuote({indexGroup: 'BANKNIFTY', prefix: 'BANKNIFTY', label: 'BANK NIFTY', exchange: 'NSE', spotPrice: 52340, strikeStep: 100, lotSize: 15, basePremium: 96.5, optionSide: 'CALL'}),
    buildOptionQuote({indexGroup: 'BANKNIFTY', prefix: 'BANKNIFTY', label: 'BANK NIFTY', exchange: 'NSE', spotPrice: 52340, strikeStep: 100, lotSize: 15, basePremium: 89.4, optionSide: 'PUT'}),
    buildOptionQuote({indexGroup: 'SENSEX', prefix: 'SENSEX', label: 'SENSEX', exchange: 'BSE', spotPrice: 81245, strikeStep: 100, lotSize: 10, basePremium: 112.0, optionSide: 'CALL'}),
    buildOptionQuote({indexGroup: 'SENSEX', prefix: 'SENSEX', label: 'SENSEX', exchange: 'BSE', spotPrice: 81245, strikeStep: 100, lotSize: 10, basePremium: 104.5, optionSide: 'PUT'}),
  ];

  return {
    session,
    benchmarks,
    quotes: [...equityQuotes, ...optionQuotes],
    fetchedAt: new Date().toISOString(),
  };
}

export function buildClientChartCandles(
  symbol: string,
  interval: '1m' | '5m' | '15m',
  basePrice = 250,
): OhlcvCandle[] {
  const intervalMs = interval === '1m' ? 60_000 : interval === '15m' ? 900_000 : 300_000;
  const bars = buildBars(symbol, basePrice > 0 ? basePrice : 250, 60, intervalMs);
  return toOhlcvCandles(bars, 60);
}

export function analyzeClientNewsHeadline(
  headline: string,
  source = 'NSE/BSE Live Desk',
): MarketNewsItem {
  const lower = headline.toLowerCase();
  const bullWords = ['surge', 'rally', 'wins', 'order', 'profit', 'beats', 'upgrade', 'cut', 'growth', 'record', 'dividend', 'buy', 'boost'];
  const bearWords = ['fall', 'crash', 'drop', 'loss', 'slump', 'downgrade', 'probe', 'penalty', 'default', 'miss', 'sell', 'weak'];

  let score = 0;
  for (const w of bullWords) if (lower.includes(w)) score += 1;
  for (const w of bearWords) if (lower.includes(w)) score -= 1;

  const sentiment: NewsSentiment = score > 0 ? 'BULLISH' : score < 0 ? 'BEARISH' : 'NEUTRAL';
  const tradeAction = sentiment === 'BULLISH' ? 'BUY' : sentiment === 'BEARISH' ? 'SELL' : 'HOLD';
  const confidence = sentiment === 'NEUTRAL' ? 56 : Math.min(91, 74 + Math.abs(score) * 5);

  const matchedSymbols: string[] = [];
  if (lower.includes('tata steel') || lower.includes('metal')) matchedSymbols.push('TATASTEEL.NS');
  if (lower.includes('bel') || lower.includes('defence')) matchedSymbols.push('BEL.NS');
  if (lower.includes('sbi') || lower.includes('bank') || lower.includes('rbi') || lower.includes('rate')) {
    matchedSymbols.push('SBIN.NS', 'BANKNIFTY');
  }
  if (lower.includes('itc')) matchedSymbols.push('ITC.NS');
  if (lower.includes('power') || lower.includes('grid')) matchedSymbols.push('POWERGRID.NS');
  if (lower.includes('reliance')) matchedSymbols.push('RELIANCE.BO');
  if (lower.includes('infosys') || lower.includes('infy') || lower.includes('it ')) matchedSymbols.push('INFY.NS');
  if (lower.includes('hdfc')) matchedSymbols.push('HDFCBANK.NS');
  if (lower.includes('sensex')) matchedSymbols.push('SENSEX');
  if (matchedSymbols.length === 0) matchedSymbols.push('NIFTY50', 'TATASTEEL.NS');

  return {
    id: `news_${Math.abs(hashSeed(headline))}`,
    title: headline.trim(),
    source,
    publishedAt: new Date().toISOString(),
    link: '',
    matchedSymbols,
    sentiment,
    tradeAction,
    confidence,
    impactSummary:
      sentiment === 'BULLISH'
        ? `Positive catalyst for ${matchedSymbols.slice(0, 2).join(', ')} — favors VWAP / ORB long scalp.`
        : sentiment === 'BEARISH'
          ? `Negative pressure on ${matchedSymbols.slice(0, 2).join(', ')} — favors short / Put scalp.`
          : `Neutral headline — awaiting technical confirmation.`,
    aiAnalyzed: false,
  };
}

export function buildClientNewsFeed(): {news: MarketNewsItem[]; marketBias: NewsSentiment} {
  const headlines = [
    {
      title: 'BEL wins ₹2,850 Cr defence electronics order boosting PSU defence momentum',
      source: 'NSE Corporate Filings',
    },
    {
      title: 'Tata Steel & Metal index rally 1.8% on strong domestic infrastructure steel demand',
      source: 'Economic Times Markets',
    },
    {
      title: 'PSU Banks led by SBIN gain intraday strength as credit growth holds steady',
      source: 'Moneycontrol',
    },
    {
      title: 'IT stocks face mild profit booking ahead of US inflation data release',
      source: 'Livemint',
    },
    {
      title: 'Nifty 50 holds above intraday VWAP support with steady institutional buying',
      source: 'BSE/NSE Pulse',
    },
  ];
  const news = headlines.map((h) => analyzeClientNewsHeadline(h.title, h.source));
  const bulls = news.filter((n) => n.sentiment === 'BULLISH').length;
  const bears = news.filter((n) => n.sentiment === 'BEARISH').length;
  const marketBias: NewsSentiment = bulls > bears ? 'BULLISH' : bears > bulls ? 'BEARISH' : 'NEUTRAL';
  return {news, marketBias};
}

export function synthesizeClientAdaptiveStrategy(params: {
  regime: MarketRegime;
  failedStrategyName: string;
}): AdaptiveStrategy {
  const presets: Record<MarketRegime, Omit<AdaptiveStrategy, 'id' | 'createdAt' | 'aiSynthesized'>> = {
    TRENDING_BULL: {
      name: 'Trend Momentum VWAP+ORB Lock',
      regime: 'TRENDING_BULL',
      createdReason: `${params.failedStrategyName} underperformed; shifting to bullish trend pullback + ORB confirmation.`,
      entryRule: 'Require price > VWAP with 9 EMA > 21 EMA and ORB High breakout or positive news catalyst.',
      slMultiplier: 1.05,
      rrMultiplier: 2.2,
      weights: {vwap: 0.35, orb: 0.35, rsi: 0.05, supertrend: 0.15, news: 0.1},
    },
    TRENDING_BEAR: {
      name: 'Bearish Breakdown Supertrend Guard',
      regime: 'TRENDING_BEAR',
      createdReason: `${params.failedStrategyName} hit SL streak in bearish tape; prioritizing breakdown + Put side momentum.`,
      entryRule: 'Short below VWAP or buy Put on negative MACD + breakdown with volume >= 1.15x.',
      slMultiplier: 1.0,
      rrMultiplier: 2.2,
      weights: {vwap: 0.25, orb: 0.25, rsi: 0.05, supertrend: 0.35, news: 0.1},
    },
    SIDEWAYS_CHOP: {
      name: 'Range Mean-Reversion RSI(7)+BB Shield',
      regime: 'SIDEWAYS_CHOP',
      createdReason: `${params.failedStrategyName} got whipsawed in sideways chop; tightening SL and switching to BB mean-reversion.`,
      entryRule: 'Fade range extremes when RSI(7) <= 34 at lower BB or >= 68 at upper BB with tight 0.85x ATR SL.',
      slMultiplier: 0.85,
      rrMultiplier: 2.0,
      weights: {vwap: 0.2, orb: 0.05, rsi: 0.55, supertrend: 0.1, news: 0.1},
    },
    HIGH_VOLATILITY_NEWS: {
      name: 'News Catalyst + Volatility Buffer',
      regime: 'HIGH_VOLATILITY_NEWS',
      createdReason: `${params.failedStrategyName} stopped out on news spikes; widening SL buffer and aligning with news sentiment.`,
      entryRule: 'Trade only with verified news sentiment + 5m ORB expansion and 1.25x SL volatility buffer.',
      slMultiplier: 1.25,
      rrMultiplier: 2.4,
      weights: {vwap: 0.15, orb: 0.25, rsi: 0.1, supertrend: 0.15, news: 0.35},
    },
  };

  const preset = presets[params.regime];
  return {
    id: `adapt_${Date.now()}`,
    ...preset,
    createdAt: new Date().toISOString(),
    aiSynthesized: false,
  };
}

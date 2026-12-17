export type BaseStrategyId = 'VWAP_EMA' | 'ORB_VOLUME' | 'RSI_BB' | 'SUPERTREND_MACD';
export type StrategyId = BaseStrategyId | 'NEWS_CATALYST' | 'ADAPTIVE_SYNTH';
export type PreferredStrategy = 'AUTO_BEST_4' | BaseStrategyId;
export type ExpiryRoutingMode = 'AUTO_TUE' | 'FORCE_NIFTY_EXPIRY' | 'FORCE_BEST_MARKET';
export type ExchangePreference = 'BOTH' | 'NSE' | 'BSE';
export type Exchange = 'NSE' | 'BSE';
export type LeverageMode = 'MIS_5X' | 'CNC_1X';
export type TradeSide = 'BUY' | 'SELL';
export type TradeStatus = 'OPEN' | 'TARGET_HIT' | 'SL_HIT' | 'CLOSED_MANUAL';
export type TradingMode = 'PAPER' | 'LIVE';

export type ExpiryIndexGroup = 'NIFTY50' | 'FINNIFTY' | 'BANKNIFTY' | 'SENSEX';
export type ChartInterval = '1m' | '5m' | '15m';
export type NewsSentiment = 'BULLISH' | 'BEARISH' | 'NEUTRAL';
export type MarketRegime =
  | 'TRENDING_BULL'
  | 'TRENDING_BEAR'
  | 'SIDEWAYS_CHOP'
  | 'HIGH_VOLATILITY_NEWS';

export interface OhlcvCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface MarketNewsItem {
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

export interface AdaptiveStrategy {
  id: string;
  name: string;
  regime: MarketRegime;
  createdReason: string;
  entryRule: string;
  slMultiplier: number;
  rrMultiplier: number;
  weights: {
    vwap: number;
    orb: number;
    rsi: number;
    supertrend: number;
    news: number;
  };
  createdAt: string;
  aiSynthesized: boolean;
}

export interface Challenge50DayState {
  startCapital: number;
  targetCapital: number;
  totalDays: number;
  autoCompoundCapital: boolean;
  newsAutoTrade: boolean;
  autoEvolveOnSlStreak: boolean;
}

export interface StrategySignal {
  strategyId: StrategyId;
  strategyName: string;
  direction: 'BUY' | 'SELL' | 'NEUTRAL';
  score: number;
  reason: string;
}

export interface MarketQuote {
  symbol: string;
  name: string;
  exchange: Exchange;
  sector: string;
  lotSize: number;
  isNiftyExpiryInstrument?: boolean;
  indexGroup?: ExpiryIndexGroup;
  optionSide?: 'CALL' | 'PUT';
  price: number;
  prevClose: number;
  change: number;
  changePct: number;
  source: 'LIVE_YAHOO' | 'SHOONYA_LIVE' | 'CACHED_FALLBACK';
  vwap: number;
  ema9: number;
  ema21: number;
  rsi7: number;
  atr: number;
  volumeSpike: number;
  signals: StrategySignal[];
  bestSignal: StrategySignal;
  candles?: OhlcvCandle[];
}

export interface IndexBenchmark {
  symbol: string;
  label: string;
  exchange: Exchange;
  price: number;
  change: number;
  changePct: number;
  source: 'LIVE_YAHOO' | 'SHOONYA_LIVE' | 'CACHED_FALLBACK';
}

export interface MarketSessionInfo {
  isOpen: boolean;
  istTime: string;
  tradeDate: string;
  weekdayName: string;
  isNiftyExpiryDay: boolean;
  isSensexExpiryDay: boolean;
  isMonthlyNseExpiry: boolean;
  activeExpiryIndices: ExpiryIndexGroup[];
  niftyAtmStrike: number;
  sessionLabel: string;
}

export interface MarketFeedResponse {
  session: MarketSessionInfo;
  benchmarks: IndexBenchmark[];
  quotes: MarketQuote[];
  fetchedAt: string;
}

export interface UserBotConfig {
  uid: string;
  displayName: string;
  capital: number;
  maxDailyTrades: number;
  riskRewardRatio: number;
  riskPerTradePct: number;
  exchangePreference: ExchangePreference;
  leverageMode: LeverageMode;
  botConnected: boolean;
  autoTradeEnabled: boolean;
  preferredStrategy: PreferredStrategy;
  expiryRoutingMode: ExpiryRoutingMode;
  totalRealizedPnl: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ScalpTrade {
  id: string;
  ownerId: string;
  symbol: string;
  exchange: Exchange;
  strategyId: StrategyId;
  strategyName: string;
  side: TradeSide;
  quantity: number;
  entryPrice: number;
  exitPrice: number;
  stopLoss: number;
  targetPrice: number;
  riskAmount: number;
  rewardAmount: number;
  realizedPnl: number;
  status: TradeStatus;
  tradeDate: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StrategyGuideMeta {
  id: BaseStrategyId;
  rank: number;
  recommendedForLowCapital: boolean;
  name: string;
  subtitle: string;
  idealWindow: string;
  winRateProfile: string;
  entryRule: string;
  stopLossRule: string;
  targetRule: string;
  whyLowCapital: string;
}

export const SCALPING_STRATEGIES: StrategyGuideMeta[] = [
  {
    id: 'VWAP_EMA',
    rank: 1,
    recommendedForLowCapital: true,
    name: 'VWAP + 9 EMA Momentum Bounce',
    subtitle: 'Best Overall for ₹2,000 Capital',
    idealWindow: '09:30–11:30 AM & 1:45–2:55 PM IST',
    winRateProfile: 'High Precision · Low Brokerage Burn',
    entryRule:
      'Enter BUY when price pulls back to VWAP while 9 EMA stays above 21 EMA (or SELL below VWAP on bearish cross).',
    stopLossRule:
      'Tight Stop-Loss placed 0.45%–0.65% away (below VWAP / 1x ATR) keeping max risk at ~₹30 per trade.',
    targetRule:
      'Strict 1:2 Risk-to-Reward Target (+0.9% to +1.3% move) booking ~₹60–₹80 profit per winning scalp.',
    whyLowCapital:
      'Requires minimal margin, avoids choppy mid-day whipsaws, and delivers clean institutional order-flow bounces on liquid stocks under ₹500 (Tata Steel, ITC, NIFTYBEES).',
  },
  {
    id: 'ORB_VOLUME',
    rank: 2,
    recommendedForLowCapital: false,
    name: '5-Min Opening Range Breakout + Volume',
    subtitle: 'Morning Institutional Momentum',
    idealWindow: '09:20–10:30 AM IST',
    winRateProfile: 'Fast Momentum · 1.25x+ Volume Filter',
    entryRule:
      'Marks the first 5-minute candle High/Low after 09:15 AM and triggers when a 5m bar closes outside the range with >=1.25x average volume.',
    stopLossRule:
      'Stop-Loss anchored at the opposite mid-range or 1x ATR to cap losses immediately if the breakout fails.',
    targetRule:
      'Auto-calculates 2x Stop-Loss distance (1:2 RR) to capture rapid opening momentum.',
    whyLowCapital:
      'Catches the highest liquidity window of NSE/BSE so ₹2,000 MIS 5x orders fill with near-zero slippage.',
  },
  {
    id: 'RSI_BB',
    rank: 3,
    recommendedForLowCapital: false,
    name: 'RSI (7) + Bollinger Band Squeeze',
    subtitle: 'Range-Bound Mean Reversion',
    idealWindow: '11:30 AM–1:30 PM IST (Sideways)',
    winRateProfile: 'High Frequency · Mean Reversion',
    entryRule:
      'Buys extreme short-term dips when fast RSI(7) drops <=34 near the lower Bollinger Band (20,2) and shorts overextensions >=68 near the upper band.',
    stopLossRule:
      'Fixed ATR-buffered Stop-Loss outside the band extreme to protect capital against sudden trend breakouts.',
    targetRule:
      'Scales out at 2x Stop-Loss distance targeting the opposite Bollinger Band expansion.',
    whyLowCapital:
      'Works reliably on range-bound ETFs like NIFTYBEES and BANKBEES when directional breakouts pause mid-day.',
  },
  {
    id: 'SUPERTREND_MACD',
    rank: 4,
    recommendedForLowCapital: false,
    name: 'Supertrend (7, 2) + MACD Micro-Trend',
    subtitle: 'Intraday Trend Confirmation',
    idealWindow: '10:00 AM–3:00 PM IST',
    winRateProfile: 'Trend-Following · Double Confirmation',
    entryRule:
      'Requires both Supertrend (7, 2) directional flip and MACD histogram alignment before opening a position.',
    stopLossRule:
      'Stop-Loss locked to ATR trailing floor / ceiling matching the user risk budget.',
    targetRule:
      'Automatically projects exact 1:2 RR exit level so winners outpace losers 2-to-1.',
    whyLowCapital:
      'Double confirmation prevents overtrading inside the 3-trades/day cap on trending NSE/BSE days.',
  },
];

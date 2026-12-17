import {computed, DestroyRef, inject, Injectable, PLATFORM_ID, signal} from '@angular/core';
import {isPlatformBrowser} from '@angular/common';
import {HttpClient, HttpErrorResponse, HttpHeaders} from '@angular/common/http';
import {firstValueFrom} from 'rxjs';
import {
  AdaptiveStrategy,
  Challenge50DayState,
  ChartInterval,
  ExpiryIndexGroup,
  IndexBenchmark,
  MarketFeedResponse,
  MarketNewsItem,
  MarketQuote,
  MarketRegime,
  MarketSessionInfo,
  NewsSentiment,
  OhlcvCandle,
  ScalpTrade,
  StrategyId,
  StrategySignal,
  TradingMode,
} from '../models/trading.models';
import {FirebaseTradingService} from './firebase-trading.service';
import {
  analyzeClientNewsHeadline,
  buildClientChartCandles,
  buildClientMarketFeed,
  buildClientNewsFeed,
  getClientIstSessionInfo,
  synthesizeClientAdaptiveStrategy,
} from './client-market-fallback';

@Injectable({providedIn: 'root'})
export class ScalpingEngineService {
  private readonly http = inject(HttpClient);
  private readonly fb = inject(FirebaseTradingService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  readonly quotes = signal<MarketQuote[]>([]);
  readonly benchmarks = signal<IndexBenchmark[]>([]);
  readonly session = signal<MarketSessionInfo>(getClientIstSessionInfo());
  readonly liveTickPrices = signal<Record<string, number>>({});
  readonly lastFetchedAt = signal<string | null>(null);
  readonly loadingFeed = signal<boolean>(false);
  readonly feedError = signal<string | null>(null);
  readonly liveFeedReady = signal<boolean>(false);
  readonly paperSimulatorActive = signal<boolean>(false);
  readonly chartFeedError = signal<string | null>(null);
  readonly tradingMode = signal<TradingMode>('PAPER');
  readonly backendBaseUrl = signal<string>('');
  readonly isExecutingTrade = signal<boolean>(false);
  readonly syncingCapital = signal<boolean>(false);
  readonly brokerCapitalMessage = signal<string | null>(null);
  readonly lastBotActionMessage = signal<string>(
    'Select Paper or Live Mode, verify live NSE/BSE feed, then press Start Auto-Bot to monitor setups.',
  );
  readonly exchangingShoonyaOAuth = signal<boolean>(false);
  readonly pendingOAuthCode = signal<string | null>(null);
  readonly shoonyaStatus = signal<{
    broker: string;
    configured: boolean;
    mode: 'LIVE_READY' | 'PAPER_ONLY';
    sessionActive?: boolean;
    oauthUrl?: string | null;
    clientId?: string | null;
    maskedUserId: string | null;
    missingFields?: string[];
  }>({
    broker: 'Shoonya (Finvasia)',
    configured: false,
    mode: 'PAPER_ONLY',
    sessionActive: false,
    oauthUrl: null,
    clientId: null,
    maskedUserId: null,
    missingFields: [],
  });

  readonly selectedChartSymbol = signal<string>('');
  readonly selectedChartInterval = signal<ChartInterval>('5m');

  readonly marketNews = signal<MarketNewsItem[]>([]);
  readonly marketNewsBias = signal<NewsSentiment>('NEUTRAL');
  readonly newsAiPowered = signal<boolean>(false);
  readonly loadingNews = signal<boolean>(false);
  readonly analyzingCustomNews = signal<boolean>(false);

  readonly evolvedStrategies = signal<AdaptiveStrategy[]>([]);
  readonly activeAdaptiveStrategy = signal<AdaptiveStrategy | null>(null);
  readonly evolvingStrategy = signal<boolean>(false);
  readonly lastEvolutionEvent = signal<string | null>(null);

  readonly challengeState = signal<Challenge50DayState>({
    startCapital: 2000,
    targetCapital: 25000,
    totalDays: 50,
    autoCompoundCapital: true,
    newsAutoTrade: true,
    autoEvolveOnSlStreak: true,
  });

  private pollHandle: ReturnType<typeof setInterval> | null = null;
  private newsPollHandle: ReturnType<typeof setInterval> | null = null;
  private tickHandle: ReturnType<typeof setInterval> | null = null;
  private tickCounter = 0;

  readonly todayTrades = computed(() => {
    const today = this.session().tradeDate;
    return this.fb.trades().filter((t) => t.tradeDate === today);
  });

  readonly openTrades = computed(() => {
    return this.fb.trades().filter((t) => t.status === 'OPEN');
  });

  readonly closedTrades = computed(() => {
    return this.fb.trades().filter((t) => t.status !== 'OPEN');
  });

  readonly todayTradeCount = computed(() => this.todayTrades().length);

  readonly dailyCapReached = computed(
    () => this.todayTradeCount() >= this.fb.botConfig().maxDailyTrades,
  );

  readonly unrealizedPnl = computed(() => {
    const prices = this.liveTickPrices();
    return this.openTrades().reduce((sum, trade) => {
      const ltp = prices[trade.symbol] ?? trade.entryPrice;
      const diff = trade.side === 'BUY' ? ltp - trade.entryPrice : trade.entryPrice - ltp;
      return sum + diff * trade.quantity;
    }, 0);
  });

  readonly todayRealizedPnl = computed(() => {
    return this.todayTrades()
      .filter((t) => t.status !== 'OPEN')
      .reduce((sum, t) => sum + t.realizedPnl, 0);
  });

  readonly netTodayPnl = computed(() =>
    Number((this.todayRealizedPnl() + this.unrealizedPnl()).toFixed(2)),
  );

  readonly winRatePct = computed(() => {
    const closed = this.closedTrades();
    if (closed.length === 0) return 0;
    const wins = closed.filter((t) => t.realizedPnl > 0).length;
    return Math.round((wins / closed.length) * 100);
  });

  readonly effectiveCapital = computed(() => {
    const cfg = this.fb.botConfig();
    if (this.challengeState().autoCompoundCapital) {
      return Math.max(500, Math.round(cfg.capital + cfg.totalRealizedPnl));
    }
    return cfg.capital;
  });

  readonly buyingPower = computed(() => {
    const cfg = this.fb.botConfig();
    const cap = this.effectiveCapital();
    return cfg.leverageMode === 'MIS_5X' ? cap * 5 : cap;
  });

  readonly challengeProgress = computed(() => {
    const cfg = this.fb.botConfig();
    const ch = this.challengeState();
    const startCapital = Math.max(500, ch.startCapital || cfg.capital);
    const targetCapital = Math.max(startCapital * 2, ch.targetCapital || 25000);
    const currentEquity = Number(Math.max(0, cfg.capital + cfg.totalRealizedPnl).toFixed(2));
    const uniqueDays = new Set(this.fb.trades().map((t) => t.tradeDate)).size;
    const currentDay = Math.min(ch.totalDays, Math.max(1, uniqueDays));

    const ratio = targetCapital / startCapital;
    const dailyRate = Math.pow(ratio, 1 / ch.totalDays) - 1;
    const prevTarget = startCapital * Math.pow(1 + dailyRate, currentDay - 1);
    const dayTarget = startCapital * Math.pow(1 + dailyRate, currentDay);
    const todayMilestoneInr = Number(Math.max(10, dayTarget - prevTarget).toFixed(2));
    const todayPnl = this.netTodayPnl();
    const progressPct = Math.min(
      100,
      Math.max(0, Math.round(((currentEquity - startCapital) / Math.max(1, targetCapital - startCapital)) * 100)),
    );

    return {
      currentDay,
      totalDays: ch.totalDays,
      startCapital,
      targetCapital,
      currentEquity,
      progressPct,
      dailyCompoundRatePct: Number((dailyRate * 100).toFixed(2)),
      todayMilestoneInr,
      todayPnl,
      milestoneMetToday: todayPnl >= todayMilestoneInr,
      multiplierLabel: `${(currentEquity / startCapital).toFixed(2)}x`,
    };
  });

  readonly marketRegime = computed<MarketRegime>(() => {
    const equities = this.quotes().filter((q) => !q.optionSide);
    if (equities.length === 0) return 'SIDEWAYS_CHOP';

    const aboveVwap = equities.filter((q) => q.price >= q.vwap).length / equities.length;
    const avgVol = equities.reduce((sum, q) => sum + q.volumeSpike, 0) / equities.length;
    const avgAtrPct =
      equities.reduce((sum, q) => sum + (q.atr / Math.max(1, q.price)) * 100, 0) / equities.length;
    const highImpactNews = this.marketNews().filter(
      (n) => n.confidence >= 78 && n.sentiment !== 'NEUTRAL',
    ).length;

    if (highImpactNews >= 2 || avgAtrPct >= 0.95) {
      return 'HIGH_VOLATILITY_NEWS';
    }
    if (aboveVwap >= 0.64 && avgVol >= 1.08) {
      return 'TRENDING_BULL';
    }
    if (aboveVwap <= 0.36 && avgVol >= 1.08) {
      return 'TRENDING_BEAR';
    }
    return 'SIDEWAYS_CHOP';
  });

  readonly marketRegimeLabel = computed(() => {
    const map: Record<MarketRegime, string> = {
      TRENDING_BULL: 'Trending Bullish Momentum',
      TRENDING_BEAR: 'Trending Bearish Pressure',
      SIDEWAYS_CHOP: 'Sideways / Range-Bound Chop',
      HIGH_VOLATILITY_NEWS: 'High-Volatility News Catalyst',
    };
    return map[this.marketRegime()];
  });

  readonly strategyHealthList = computed(() => {
    const closed = this.closedTrades();
    const groups = new Map<
      string,
      {
        strategyId: StrategyId;
        strategyName: string;
        tradesCount: number;
        wins: number;
        losses: number;
        consecutiveSls: number;
        netPnl: number;
      }
    >();

    for (const trade of closed) {
      const existing = groups.get(trade.strategyId) ?? {
        strategyId: trade.strategyId,
        strategyName: trade.strategyName,
        tradesCount: 0,
        wins: 0,
        losses: 0,
        consecutiveSls: 0,
        netPnl: 0,
      };
      existing.tradesCount += 1;
      if (trade.realizedPnl > 0) existing.wins += 1;
      else existing.losses += 1;
      existing.netPnl = Number((existing.netPnl + trade.realizedPnl).toFixed(2));
      groups.set(trade.strategyId, existing);
    }

    // Calculate consecutive SL hits from most recent trades first
    for (const entry of groups.values()) {
      let streak = 0;
      for (const trade of closed) {
        if (trade.strategyId !== entry.strategyId) continue;
        if (trade.status === 'SL_HIT' || trade.realizedPnl < 0) streak += 1;
        else break;
      }
      entry.consecutiveSls = streak;
    }

    return Array.from(groups.values()).map((g) => {
      const winRatePct = g.tradesCount > 0 ? Math.round((g.wins / g.tradesCount) * 100) : 0;
      const needsEvolution =
        g.consecutiveSls >= 2 || (g.tradesCount >= 3 && winRatePct < 45 && g.netPnl < 0);
      return {...g, winRatePct, needsEvolution};
    });
  });

  readonly activeExpiryIndices = computed<ExpiryIndexGroup[]>(() => {
    const mode = this.fb.botConfig().expiryRoutingMode;
    if (mode === 'FORCE_NIFTY_EXPIRY') {
      return ['NIFTY50', 'FINNIFTY', 'BANKNIFTY', 'SENSEX'];
    }
    if (mode === 'FORCE_BEST_MARKET') {
      return [];
    }
    return this.session().activeExpiryIndices;
  });

  readonly activeExpiryLabel = computed(() => {
    const labels: Record<ExpiryIndexGroup, string> = {
      NIFTY50: 'NIFTY 50',
      FINNIFTY: 'FINNIFTY',
      BANKNIFTY: 'BANK NIFTY',
      SENSEX: 'SENSEX',
    };
    return this.activeExpiryIndices()
      .map((idx) => labels[idx])
      .join(' · ');
  });

  readonly activeExpiryMode = computed(() => this.activeExpiryIndices().length > 0);

  readonly top5EquityPicks = computed(() => {
    const cfg = this.fb.botConfig();
    const equities = this.quotes().filter((q) => {
      const isOptionSymbol =
        q.optionSide !== undefined || q.symbol.endsWith('CE') || q.symbol.endsWith('PE');
      if (isOptionSymbol) return false;
      return cfg.exchangePreference === 'BOTH' || q.exchange === cfg.exchangePreference;
    });

    return equities
      .map((quote) => {
        const chosen = this.evaluateQuoteSignal(quote);
        const plan = this.computeTradePlan(
          quote,
          chosen.direction === 'NEUTRAL' ? 'BUY' : chosen.direction,
        );
        return {quote, signal: chosen, plan};
      })
      .sort((a, b) => {
        if (a.plan.affordableInCapital !== b.plan.affordableInCapital) {
          return a.plan.affordableInCapital ? -1 : 1;
        }
        const aDir = a.signal.direction === 'NEUTRAL' ? 0 : 1;
        const bDir = b.signal.direction === 'NEUTRAL' ? 0 : 1;
        if (aDir !== bDir) return bDir - aDir;
        if (b.signal.score !== a.signal.score) return b.signal.score - a.signal.score;
        return b.quote.volumeSpike - a.quote.volumeSpike;
      })
      .slice(0, 5);
  });

  readonly rankedSetups = computed(() => {
    const cfg = this.fb.botConfig();
    const activeIndices = this.activeExpiryIndices();
    const isExpiry = activeIndices.length > 0;

    if (!isExpiry) {
      return this.top5EquityPicks();
    }

    const optionQuotes = this.quotes().filter((q) => {
      const isOption = q.optionSide !== undefined || q.symbol.endsWith('CE') || q.symbol.endsWith('PE');
      if (!isOption) return false;
      if (q.indexGroup && !activeIndices.includes(q.indexGroup)) return false;
      return cfg.exchangePreference === 'BOTH' || q.exchange === cfg.exchangePreference;
    });

    return optionQuotes
      .map((quote) => {
        const chosen = this.evaluateQuoteSignal(quote);
        const plan = this.computeTradePlan(
          quote,
          chosen.direction === 'NEUTRAL' ? 'BUY' : chosen.direction,
        );
        return {quote, signal: chosen, plan};
      })
      .sort((a, b) => {
        if (a.plan.affordableInCapital !== b.plan.affordableInCapital) {
          return a.plan.affordableInCapital ? -1 : 1;
        }
        return b.signal.score - a.signal.score;
      });
  });

  readonly activeChartSymbol = computed(() => {
    const manual = this.selectedChartSymbol();
    const list = this.quotes();
    if (manual && list.some((q) => q.symbol === manual)) {
      return manual;
    }
    const open = this.openTrades();
    if (open.length > 0 && list.some((q) => q.symbol === open[0].symbol)) {
      return open[0].symbol;
    }
    return (
      this.rankedSetups()[0]?.quote.symbol ??
      this.top5EquityPicks()[0]?.quote.symbol ??
      list[0]?.symbol ??
      ''
    );
  });

  readonly activeChartQuote = computed(() => {
    const sym = this.activeChartSymbol();
    return this.quotes().find((q) => q.symbol === sym) ?? null;
  });

  constructor() {
    if (this.isBrowser) {
      this.restoreLocalState();
      this.handleShoonyaOAuthRedirectParams();
      void this.refreshMarketFeed();
      void this.refreshMarketNews();
      void this.refreshBrokerStatus();
      this.startLoops();
      this.destroyRef.onDestroy(() => {
        if (this.pollHandle) clearInterval(this.pollHandle);
        if (this.newsPollHandle) clearInterval(this.newsPollHandle);
        if (this.tickHandle) clearInterval(this.tickHandle);
      });
    }
  }

  private apiUrl(path: string): string {
    const base = this.backendBaseUrl().trim().replace(/\/+$/, '');
    return base ? `${base}${path}` : path;
  }

  private extractHttpError(err: unknown, contextLabel: string): string {
    if (err instanceof HttpErrorResponse) {
      if (err.status === 0) {
        return `${contextLabel} unreachable (network/CORS or backend offline). Start Express server ("npm run dev" on localhost:3000) or set Backend URL.`;
      }
      if (typeof err.error === 'string' && err.error.trim().startsWith('<')) {
        return `${contextLabel} hit static hosting HTML instead of Express API (404/SPA fallback). Set Backend URL to your Express server (e.g. http://localhost:3000 or Cloud Run URL).`;
      }
      if (err.status === 404) {
        return `${contextLabel} returned 404 (no backend /api route on this host). Configure Backend Server URL below.`;
      }
      if (err.error && typeof err.error === 'object' && 'error' in err.error) {
        const msg = (err.error as {error?: unknown}).error;
        if (typeof msg === 'string' && msg.trim().length > 0) {
          return msg.trim();
        }
      }
      if (typeof err.message === 'string' && err.message.trim().length > 0) {
        return `${contextLabel}: ${err.message}`;
      }
    }
    if (err instanceof Error && err.message.trim().length > 0) {
      return err.message;
    }
    return `${contextLabel} failed.`;
  }

  setTradingMode(mode: TradingMode): void {
    this.tradingMode.set(mode);
    if (this.isBrowser) {
      try {
        localStorage.setItem('bharatscalp_trading_mode', mode);
      } catch {
        // Ignore storage quota errors
      }
    }
    if (mode === 'LIVE') {
      this.paperSimulatorActive.set(false);
      if (!this.liveFeedReady()) {
        void this.refreshMarketFeed();
      }
      void this.refreshBrokerStatus();
      const status = this.shoonyaStatus();
      if (!status.configured) {
        this.lastBotActionMessage.set(
          'LIVE Mode selected — Shoonya API keys not detected on active backend. Connect your Express backend with .env keys first.',
        );
      } else if (!this.fb.isAuthenticated()) {
        this.lastBotActionMessage.set(
          'LIVE Mode selected — Sign in with Google to authorize live Shoonya order execution.',
        );
      } else {
        this.lastBotActionMessage.set(
          `LIVE Mode (Shoonya ${status.maskedUserId}) armed-ready. Real orders will route directly via Shoonya API.`,
        );
      }
    } else {
      this.lastBotActionMessage.set(
        'PAPER Mode selected — Zero real broker orders will be placed. Using live NSE/BSE prices for virtual scalping.',
      );
    }
  }

  async setBackendBaseUrl(rawUrl: string): Promise<void> {
    const cleaned = rawUrl.trim().replace(/\/+$/, '');
    this.backendBaseUrl.set(cleaned);
    if (this.isBrowser) {
      try {
        if (cleaned) {
          localStorage.setItem('bharatscalp_backend_url', cleaned);
        } else {
          localStorage.removeItem('bharatscalp_backend_url');
        }
      } catch {
        // Ignore storage quota errors
      }
    }
    await Promise.all([this.refreshBrokerStatus(), this.refreshMarketFeed(), this.refreshMarketNews()]);
  }

  enableOfflinePaperSimulator(): void {
    if (this.tradingMode() !== 'PAPER') {
      this.lastBotActionMessage.set(
        'Offline simulator is disabled in LIVE mode. Switch to Paper Mode or connect live NSE/BSE backend.',
      );
      return;
    }
    this.paperSimulatorActive.set(true);
    this.liveFeedReady.set(false);
    this.feedError.set(null);
    this.chartFeedError.set(null);
    this.applyMarketFeed(buildClientMarketFeed());
    const fbNews = buildClientNewsFeed();
    this.marketNews.set(fbNews.news);
    this.marketNewsBias.set(fbNews.marketBias);
    this.lastBotActionMessage.set(
      'Offline Paper Simulator activated manually (virtual demo quotes/candles). Sync Live Feed anytime for real NSE/BSE prices.',
    );
  }

  async refreshBrokerStatus(): Promise<void> {
    try {
      const status = await firstValueFrom(
        this.http.get<{
          broker: string;
          configured: boolean;
          mode: 'LIVE_READY' | 'PAPER_ONLY';
          sessionActive?: boolean;
          oauthUrl?: string | null;
          clientId?: string | null;
          maskedUserId: string | null;
          missingFields?: string[];
        }>(this.apiUrl('/api/broker/shoonya/status')),
      );
      this.shoonyaStatus.set(status);
      const pending = this.pendingOAuthCode();
      if (status.configured && pending && this.fb.isAuthenticated()) {
        this.pendingOAuthCode.set(null);
        await this.exchangeShoonyaOAuthCode(pending);
        return;
      }
      if (status.configured) {
        if (this.fb.isAuthenticated()) {
          await this.syncCapitalFromBroker();
        } else {
          this.brokerCapitalMessage.set(
            `Shoonya bridge detected (${status.maskedUserId}). Sign in with Google to sync live Limits/capital.`,
          );
        }
      } else if (status.missingFields && status.missingFields.length > 0) {
        this.brokerCapitalMessage.set(
          `Backend connected, missing .env keys: ${status.missingFields.join(', ')}.`,
        );
      }
    } catch (err) {
      this.shoonyaStatus.set({
        broker: 'Shoonya (Finvasia)',
        configured: false,
        mode: 'PAPER_ONLY',
        sessionActive: false,
        oauthUrl: null,
        clientId: null,
        maskedUserId: null,
        missingFields: [],
      });
      this.brokerCapitalMessage.set(this.extractHttpError(err, 'Shoonya Status Bridge'));
    }
  }

  private handleShoonyaOAuthRedirectParams(): void {
    if (!this.isBrowser) return;
    try {
      const url = new URL(window.location.href);
      const code = url.searchParams.get('code')?.trim() ?? '';
      const oauthFlag = url.searchParams.get('shoonya_oauth');
      const oauthMsg = url.searchParams.get('shoonya_msg');
      let modified = false;

      if (code) {
        this.pendingOAuthCode.set(code);
        this.brokerCapitalMessage.set(
          'Shoonya OAuth ?code=... detected! Sign in with Google (or wait a moment) to complete token exchange.',
        );
        url.searchParams.delete('code');
        modified = true;
      }
      if (oauthFlag === 'ok') {
        this.brokerCapitalMessage.set('Shoonya OAuth connected! Syncing live capital...');
        url.searchParams.delete('shoonya_oauth');
        modified = true;
      } else if (oauthFlag === 'error') {
        this.brokerCapitalMessage.set(oauthMsg ?? 'Shoonya OAuth authorization failed.');
        url.searchParams.delete('shoonya_oauth');
        url.searchParams.delete('shoonya_msg');
        modified = true;
      }

      if (modified) {
        window.history.replaceState({}, document.title, url.pathname + (url.search || '') + url.hash);
      }
    } catch {
      // Ignore malformed URLs
    }
  }

  async exchangeShoonyaOAuthCode(codeOrUrl: string): Promise<void> {
    const cleaned = codeOrUrl.trim();
    if (!cleaned || this.exchangingShoonyaOAuth()) return;

    const token = await this.fb.getIdToken();
    if (!token) {
      this.pendingOAuthCode.set(cleaned);
      this.brokerCapitalMessage.set(
        'Sign in with Google first to authorize Shoonya OAuth token exchange.',
      );
      return;
    }

    this.exchangingShoonyaOAuth.set(true);
    this.brokerCapitalMessage.set(null);
    try {
      const resp = await firstValueFrom(
        this.http.post<{ok: boolean; uid?: string; message?: string; error?: string}>(
          this.apiUrl('/api/broker/shoonya/oauth/exchange'),
          {code: cleaned},
          {headers: new HttpHeaders({Authorization: `Bearer ${token}`})},
        ),
      );
      this.pendingOAuthCode.set(null);
      this.brokerCapitalMessage.set(resp.message ?? 'Shoonya OAuth connected.');
      await this.refreshBrokerStatus();
    } catch (err) {
      this.brokerCapitalMessage.set(this.extractHttpError(err, 'Shoonya OAuth Exchange'));
    } finally {
      this.exchangingShoonyaOAuth.set(false);
    }
  }

  async syncCapitalFromBroker(): Promise<void> {
    if (this.syncingCapital()) return;
    const token = await this.fb.getIdToken();
    if (!token) {
      this.brokerCapitalMessage.set('Sign in with Google first to fetch capital from Shoonya.');
      return;
    }

    this.syncingCapital.set(true);
    this.brokerCapitalMessage.set(null);
    try {
      const resp = await firstValueFrom(
        this.http.get<{
          configured: boolean;
          source: string;
          availableCapital: number | null;
          message?: string;
          error?: string;
        }>(this.apiUrl('/api/broker/shoonya/capital'), {
          headers: new HttpHeaders({Authorization: `Bearer ${token}`}),
        }),
      );

      if (resp.availableCapital !== null && resp.availableCapital >= 500) {
        await this.fb.updateBotSettings({capital: Math.round(resp.availableCapital)});
        this.brokerCapitalMessage.set(`Synced ₹${resp.availableCapital.toFixed(0)} from Shoonya.`);
      } else if (!resp.configured) {
        this.brokerCapitalMessage.set(
          'Shoonya .env secrets not loaded on active backend — check Backend URL or .env.',
        );
      } else {
        this.brokerCapitalMessage.set(
          resp.error ?? `Shoonya balance ₹${resp.availableCapital ?? 0} fetched (min ₹500 to auto-apply).`,
        );
      }
    } catch (err) {
      this.brokerCapitalMessage.set(this.extractHttpError(err, 'Shoonya Limits API'));
    } finally {
      this.syncingCapital.set(false);
    }
  }

  private startLoops(): void {
    this.pollHandle = setInterval(() => {
      void this.refreshMarketFeed();
    }, 8000);

    this.newsPollHandle = setInterval(() => {
      void this.refreshMarketNews();
    }, 60000);

    this.tickHandle = setInterval(() => {
      this.runAutomationTick();
    }, 2000);
  }

  private restoreLocalState(): void {
    if (!this.isBrowser) return;
    try {
      const modeRaw = localStorage.getItem('bharatscalp_trading_mode');
      if (modeRaw === 'PAPER' || modeRaw === 'LIVE') {
        this.tradingMode.set(modeRaw);
      }
      const urlRaw = localStorage.getItem('bharatscalp_backend_url');
      if (typeof urlRaw === 'string' && urlRaw.trim().length > 0) {
        this.backendBaseUrl.set(urlRaw.trim().replace(/\/+$/, ''));
      }
      const chRaw = localStorage.getItem('bharatscalp_50day_challenge');
      if (chRaw) {
        const parsed = JSON.parse(chRaw) as Partial<Challenge50DayState>;
        this.challengeState.update((prev) => ({...prev, ...parsed}));
      }
      const stratRaw = localStorage.getItem('bharatscalp_adaptive_strategies');
      if (stratRaw) {
        const parsed = JSON.parse(stratRaw) as {
          history?: AdaptiveStrategy[];
          activeId?: string | null;
        };
        if (Array.isArray(parsed.history)) {
          this.evolvedStrategies.set(parsed.history.slice(0, 8));
          const active = parsed.history.find((s) => s.id === parsed.activeId) ?? null;
          this.activeAdaptiveStrategy.set(active);
        }
      }
    } catch {
      // Ignore malformed localStorage entries
    }
  }

  private persistChallengeState(): void {
    if (!this.isBrowser) return;
    try {
      localStorage.setItem('bharatscalp_50day_challenge', JSON.stringify(this.challengeState()));
    } catch {
      // Ignore storage quota errors
    }
  }

  private persistAdaptiveStrategies(): void {
    if (!this.isBrowser) return;
    try {
      localStorage.setItem(
        'bharatscalp_adaptive_strategies',
        JSON.stringify({
          history: this.evolvedStrategies(),
          activeId: this.activeAdaptiveStrategy()?.id ?? null,
        }),
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  updateChallengeSettings(patch: Partial<Challenge50DayState>): void {
    this.challengeState.update((prev) => ({
      ...prev,
      ...patch,
      startCapital: Math.max(500, Math.round(patch.startCapital ?? prev.startCapital)),
      targetCapital: Math.max(2000, Math.round(patch.targetCapital ?? prev.targetCapital)),
      totalDays: 50,
    }));
    this.persistChallengeState();
  }

  async refreshMarketNews(): Promise<void> {
    if (this.loadingNews()) return;
    this.loadingNews.set(true);
    try {
      const resp = await firstValueFrom(
        this.http.get<{
          news: MarketNewsItem[];
          marketBias: NewsSentiment;
          aiPowered: boolean;
        }>(this.apiUrl('/api/market/news')),
      );
      if (Array.isArray(resp?.news) && resp.news.length > 0) {
        this.marketNews.set(resp.news);
        this.marketNewsBias.set(resp.marketBias ?? 'NEUTRAL');
        this.newsAiPowered.set(Boolean(resp.aiPowered));
      }
    } catch {
      if (this.paperSimulatorActive() && this.marketNews().length === 0) {
        const fbNews = buildClientNewsFeed();
        this.marketNews.set(fbNews.news);
        this.marketNewsBias.set(fbNews.marketBias);
      }
    } finally {
      this.loadingNews.set(false);
    }
  }

  async submitBreakingNews(headline: string, executeIfActionable: boolean): Promise<void> {
    const clean = headline.trim();
    if (clean.length < 5 || this.analyzingCustomNews()) return;
    this.analyzingCustomNews.set(true);
    try {
      let item: MarketNewsItem | null = null;
      let aiPowered = false;
      try {
        const resp = await firstValueFrom(
          this.http.post<{item: MarketNewsItem; aiPowered: boolean}>(
            this.apiUrl('/api/market/analyze-news'),
            {headline: clean},
          ),
        );
        if (resp?.item?.title) {
          item = resp.item;
          aiPowered = Boolean(resp.aiPowered);
        }
      } catch {
        // Fallback to local headline classifier if backend /api route isn't reachable
      }

      if (!item) {
        item = analyzeClientNewsHeadline(clean, 'Breaking News Desk');
      }

      this.marketNews.update((prev) => [item, ...prev].slice(0, 10));
      if (aiPowered) this.newsAiPowered.set(true);
      this.lastBotActionMessage.set(
        `News Analyzed (${item.sentiment} · ${item.confidence}%): ${item.impactSummary}`,
      );
      if (executeIfActionable && item.tradeAction !== 'HOLD') {
        await this.executeNewsCatalystTrade(item);
      }
    } finally {
      this.analyzingCustomNews.set(false);
    }
  }

  async executeNewsCatalystTrade(newsItem: MarketNewsItem): Promise<void> {
    if (newsItem.tradeAction === 'HOLD') {
      this.lastBotActionMessage.set('News is neutral — holding fire until clear catalyst.');
      return;
    }

    const candidates = this.quotes();
    const isExpiry = this.activeExpiryMode();
    let targetQuote: MarketQuote | undefined;

    if (isExpiry) {
      const desiredSide = newsItem.sentiment === 'BULLISH' ? 'CALL' : 'PUT';
      const activeIndices = this.activeExpiryIndices();
      targetQuote = candidates.find(
        (q) =>
          q.optionSide === desiredSide &&
          q.indexGroup &&
          activeIndices.includes(q.indexGroup) &&
          (newsItem.matchedSymbols.includes(q.indexGroup) || newsItem.matchedSymbols.includes('NIFTY50')),
      );
      if (!targetQuote) {
        targetQuote = candidates.find(
          (q) => q.optionSide === desiredSide && q.indexGroup && activeIndices.includes(q.indexGroup),
        );
      }
    }

    if (!targetQuote) {
      targetQuote = candidates.find(
        (q) =>
          !q.optionSide &&
          newsItem.matchedSymbols.some(
            (m) => q.symbol === m || q.symbol.startsWith(m.replace(/\.(NS|BO)$/i, '')),
          ),
      );
    }

    if (!targetQuote) {
      targetQuote = this.rankedSetups().find((r) => r.plan.affordableInCapital)?.quote;
    }

    if (!targetQuote) {
      this.lastBotActionMessage.set('No matching affordable NSE/BSE instrument found for this news.');
      return;
    }

    this.selectedChartSymbol.set(targetQuote.symbol);
    await this.executeBestSetupNow(targetQuote.symbol, 'NEWS_CATALYST');
  }

  async evolveAdaptiveStrategy(
    failedId: StrategyId = 'VWAP_EMA',
    failedName = 'Current Strategy',
  ): Promise<void> {
    if (this.evolvingStrategy()) return;
    this.evolvingStrategy.set(true);
    try {
      const health = this.strategyHealthList().find((h) => h.strategyId === failedId);
      const regime = this.marketRegime();
      const benchSummary = this.benchmarks()
        .map((b) => `${b.label} ${b.changePct >= 0 ? '+' : ''}${b.changePct}%`)
        .join(', ');

      let evolved: AdaptiveStrategy | null = null;
      try {
        const resp = await firstValueFrom(
          this.http.post<{strategy: AdaptiveStrategy}>(this.apiUrl('/api/ai/evolve-strategy'), {
            regime,
            failedStrategyId: failedId,
            failedStrategyName: failedName,
            failureCount: health?.consecutiveSls ?? 2,
            winRatePct: health?.winRatePct ?? this.winRatePct(),
            marketSummary: benchSummary || 'NSE/BSE intraday session',
            activeNewsBias: this.marketNewsBias(),
          }),
        );
        if (resp?.strategy?.name) {
          evolved = resp.strategy;
        }
      } catch {
        // Fallback to local regime-adaptive strategy synthesizer on static hosting
      }

      if (!evolved) {
        evolved = synthesizeClientAdaptiveStrategy({regime, failedStrategyName: failedName});
      }

      this.activeAdaptiveStrategy.set(evolved);
      this.evolvedStrategies.update((prev) => [evolved, ...prev].slice(0, 8));
      this.persistAdaptiveStrategies();
      this.lastEvolutionEvent.set(
        `Evolved "${evolved.name}" for ${this.marketRegimeLabel()}: ${evolved.createdReason}`,
      );
      this.lastBotActionMessage.set(
        `Strategy Auto-Evolved -> ${evolved.name} (${this.marketRegimeLabel()}). Applied immediately to next scan.`,
      );
    } finally {
      this.evolvingStrategy.set(false);
    }
  }

  clearAdaptiveStrategy(): void {
    this.activeAdaptiveStrategy.set(null);
    this.persistAdaptiveStrategies();
    this.lastBotActionMessage.set('Switched back to standard Best-4 quantitative strategies.');
  }

  private getNewsMatchForQuote(quote: MarketQuote): MarketNewsItem | null {
    const news = this.marketNews();
    if (news.length === 0) return null;
    const baseTicker = quote.symbol.replace(/\.(NS|BO)$/i, '').replace(/\d{5}(CE|PE)$/, '');
    return (
      news.find(
        (n) =>
          n.sentiment !== 'NEUTRAL' &&
          n.confidence >= 68 &&
          (n.matchedSymbols.includes(quote.symbol) ||
            (quote.indexGroup && n.matchedSymbols.includes(quote.indexGroup)) ||
            n.matchedSymbols.some((m) => m.startsWith(baseTicker))),
      ) ?? null
    );
  }

  evaluateQuoteSignal(quote: MarketQuote): StrategySignal {
    const cfg = this.fb.botConfig();
    const adaptive = this.activeAdaptiveStrategy();
    const matchedNews = this.getNewsMatchForQuote(quote);

    if (
      this.challengeState().newsAutoTrade &&
      matchedNews &&
      matchedNews.confidence >= 80 &&
      matchedNews.tradeAction !== 'HOLD'
    ) {
      const newsDir: 'BUY' | 'SELL' = quote.optionSide
        ? (quote.optionSide === 'CALL' && matchedNews.sentiment === 'BULLISH') ||
          (quote.optionSide === 'PUT' && matchedNews.sentiment === 'BEARISH')
          ? 'BUY'
          : 'SELL'
        : matchedNews.tradeAction === 'BUY'
          ? 'BUY'
          : 'SELL';

      if (!quote.optionSide || newsDir === 'BUY') {
        return {
          strategyId: 'NEWS_CATALYST',
          strategyName: `News: ${matchedNews.sentiment === 'BULLISH' ? 'Positive' : 'Negative'} Catalyst`,
          direction: newsDir,
          score: Math.min(96, matchedNews.confidence + 4),
          reason: `${matchedNews.title.slice(0, 72)}`,
        };
      }
    }

    if (adaptive) {
      const vwap = quote.signals.find((s) => s.strategyId === 'VWAP_EMA')?.score ?? 60;
      const orb = quote.signals.find((s) => s.strategyId === 'ORB_VOLUME')?.score ?? 60;
      const rsi = quote.signals.find((s) => s.strategyId === 'RSI_BB')?.score ?? 60;
      const st = quote.signals.find((s) => s.strategyId === 'SUPERTREND_MACD')?.score ?? 60;
      const newsBoost = matchedNews ? matchedNews.confidence : 55;
      const weightedScore = Math.round(
        vwap * adaptive.weights.vwap +
          orb * adaptive.weights.orb +
          rsi * adaptive.weights.rsi +
          st * adaptive.weights.supertrend +
          newsBoost * adaptive.weights.news,
      );

      let dir = quote.bestSignal.direction;
      if (quote.optionSide) {
        dir = 'BUY';
      } else if (adaptive.regime === 'TRENDING_BEAR' && dir === 'NEUTRAL') {
        dir = 'SELL';
      } else if (matchedNews && matchedNews.sentiment === 'BULLISH') {
        dir = 'BUY';
      } else if (matchedNews && matchedNews.sentiment === 'BEARISH') {
        dir = 'SELL';
      }

      return {
        strategyId: 'ADAPTIVE_SYNTH',
        strategyName: adaptive.name.slice(0, 56),
        direction: dir,
        score: Math.min(96, Math.max(50, weightedScore)),
        reason: `${adaptive.regime} Adaptive · ${adaptive.entryRule.slice(0, 65)}`,
      };
    }

    const base =
      cfg.preferredStrategy === 'AUTO_BEST_4'
        ? quote.bestSignal
        : quote.signals.find((s) => s.strategyId === cfg.preferredStrategy) ?? quote.bestSignal;

    if (matchedNews && matchedNews.sentiment !== 'NEUTRAL') {
      const newsAligned =
        (quote.optionSide === 'CALL' && matchedNews.sentiment === 'BULLISH') ||
        (quote.optionSide === 'PUT' && matchedNews.sentiment === 'BEARISH') ||
        (!quote.optionSide &&
          ((matchedNews.sentiment === 'BULLISH' && base.direction === 'BUY') ||
            (matchedNews.sentiment === 'BEARISH' && base.direction === 'SELL')));
      if (newsAligned) {
        return {
          ...base,
          score: Math.min(96, base.score + 7),
          reason: `${base.reason} · News +7 (${matchedNews.sentiment})`,
        };
      }
    }

    return base;
  }

  private applyMarketFeed(data: MarketFeedResponse): void {
    this.session.set(data.session);
    this.benchmarks.set(data.benchmarks);
    this.quotes.set(data.quotes);
    this.lastFetchedAt.set(data.fetchedAt);

    const priceMap: Record<string, number> = {...this.liveTickPrices()};
    for (const q of data.quotes) {
      if (priceMap[q.symbol] === undefined) {
        priceMap[q.symbol] = q.price;
      }
    }
    this.liveTickPrices.set(priceMap);
  }

  async refreshMarketFeed(): Promise<void> {
    if (this.loadingFeed()) return;
    this.loadingFeed.set(true);
    this.feedError.set(null);
    try {
      const data = await firstValueFrom(
        this.http.get<MarketFeedResponse>(this.apiUrl('/api/market/quotes')),
      );
      if (Array.isArray(data?.quotes) && data.quotes.length > 0 && data.session) {
        this.liveFeedReady.set(true);
        this.paperSimulatorActive.set(false);
        this.applyMarketFeed(data);
        const updatedPrices: Record<string, number> = {...this.liveTickPrices()};
        for (const q of data.quotes) {
          updatedPrices[q.symbol] = q.price;
        }
        this.liveTickPrices.set(updatedPrices);
      } else {
        this.liveFeedReady.set(false);
        this.feedError.set('Upstream feed returned empty NSE/BSE quotes.');
      }
    } catch (err) {
      this.liveFeedReady.set(false);
      this.feedError.set(this.extractHttpError(err, 'Live NSE/BSE Feed'));
    } finally {
      this.loadingFeed.set(false);
    }
  }

  selectChartSymbol(symbol: string): void {
    this.selectedChartSymbol.set(symbol);
  }

  async fetchChartCandles(symbol: string, interval: ChartInterval): Promise<OhlcvCandle[]> {
    this.chartFeedError.set(null);
    try {
      const resp = await firstValueFrom(
        this.http.get<{candles: OhlcvCandle[]}>(
          this.apiUrl(`/api/market/candles?symbol=${encodeURIComponent(symbol)}&interval=${interval}`),
        ),
      );
      if (Array.isArray(resp?.candles) && resp.candles.length > 0) {
        return resp.candles;
      }
      this.chartFeedError.set(`No live ${interval} OHLCV candles returned for ${symbol}.`);
    } catch (err) {
      if (this.tradingMode() === 'PAPER' && this.paperSimulatorActive()) {
        const quote = this.quotes().find((q) => q.symbol === symbol);
        if (interval === '5m' && quote?.candles && quote.candles.length > 0) {
          return quote.candles;
        }
        return buildClientChartCandles(symbol, interval, quote?.price ?? 250);
      }
      this.chartFeedError.set(this.extractHttpError(err, `${symbol} ${interval} Chart Feed`));
    }
    return [];
  }

  computeTradePlan(
    quote: MarketQuote,
    direction: 'BUY' | 'SELL',
  ): {
    side: 'BUY' | 'SELL';
    quantity: number;
    lotSize: number;
    entryPrice: number;
    stopLoss: number;
    targetPrice: number;
    riskAmount: number;
    rewardAmount: number;
    capitalRequired: number;
    lotCost: number;
    affordableInCapital: boolean;
    isOption: boolean;
  } {
    const cfg = this.fb.botConfig();
    const tradingCap = this.effectiveCapital();
    const adaptive = this.activeAdaptiveStrategy();
    const slMult = adaptive?.slMultiplier ?? 1;
    const rrRatio = adaptive ? Math.max(cfg.riskRewardRatio, adaptive.rrMultiplier) : cfg.riskRewardRatio;

    const entryPrice = this.liveTickPrices()[quote.symbol] ?? quote.price;
    const maxRiskInr = (tradingCap * cfg.riskPerTradePct) / 100;
    const isOption =
      quote.optionSide !== undefined || quote.symbol.endsWith('CE') || quote.symbol.endsWith('PE');
    const lotSize = Math.max(1, quote.lotSize || 1);

    // Intraday scalping stop distance scaled by adaptive market regime multiplier
    const rawStopDist = isOption
      ? Math.max(quote.atr * 0.35 * slMult, entryPrice * 0.008)
      : Math.max(quote.atr * 0.75 * slMult, entryPrice * 0.004);
    const stopDist = isOption
      ? Math.min(entryPrice * 0.035, Math.max(entryPrice * 0.006, rawStopDist))
      : Math.min(entryPrice * 0.0095, Math.max(entryPrice * 0.0035, rawStopDist));
    const targetDist = stopDist * rrRatio;

    let quantity: number;
    let capitalRequired: number;
    let lotCost: number;
    let affordableInCapital: boolean;

    if (isOption) {
      // Option buyers pay full 1-lot cash premium upfront (no MIS 5x leverage)
      lotCost = Number((entryPrice * lotSize).toFixed(2));
      affordableInCapital = lotCost <= tradingCap;
      const maxLotsByCapital = Math.max(1, Math.floor(tradingCap / Math.max(1, lotCost)));
      const idealLotsByRisk = Math.max(1, Math.floor(maxRiskInr / Math.max(1, stopDist * lotSize)));
      const lots = affordableInCapital ? Math.max(1, Math.min(maxLotsByCapital, idealLotsByRisk)) : 1;
      quantity = lots * lotSize;
      capitalRequired = Number((entryPrice * quantity).toFixed(2));
    } else {
      const marginDivisor = cfg.leverageMode === 'MIS_5X' ? 5 : 1;
      lotCost = Number((entryPrice / marginDivisor).toFixed(2));
      affordableInCapital = lotCost <= tradingCap;
      const affordablePower = tradingCap * marginDivisor;
      const maxQtyByCapital = Math.max(1, Math.floor((affordablePower * 0.9) / entryPrice));
      const idealQtyByRisk = Math.max(1, Math.floor(maxRiskInr / stopDist));
      quantity = Math.max(1, Math.min(maxQtyByCapital, idealQtyByRisk));
      capitalRequired = Number(((entryPrice * quantity) / marginDivisor).toFixed(2));
    }

    const stopLoss =
      direction === 'BUY'
        ? Number((entryPrice - stopDist).toFixed(2))
        : Number((entryPrice + stopDist).toFixed(2));
    const targetPrice =
      direction === 'BUY'
        ? Number((entryPrice + targetDist).toFixed(2))
        : Number((entryPrice - targetDist).toFixed(2));

    const actualRisk = Number((stopDist * quantity).toFixed(2));
    const actualReward = Number((targetDist * quantity).toFixed(2));

    return {
      side: direction,
      quantity,
      lotSize,
      entryPrice: Number(entryPrice.toFixed(2)),
      stopLoss,
      targetPrice,
      riskAmount: Math.max(1, actualRisk),
      rewardAmount: Math.max(2, actualReward),
      capitalRequired,
      lotCost,
      affordableInCapital,
      isOption,
    };
  }

  async toggleOneClickAutoBot(): Promise<void> {
    const cfg = this.fb.botConfig();
    const nextState = !(cfg.botConnected && cfg.autoTradeEnabled);

    if (nextState) {
      if (this.tradingMode() === 'LIVE') {
        if (!this.liveFeedReady()) {
          await this.refreshMarketFeed();
        }
        if (!this.liveFeedReady()) {
          this.lastBotActionMessage.set(
            `Cannot start LIVE Auto-Bot: ${this.feedError() ?? 'Live NSE/BSE feed not connected.'}`,
          );
          return;
        }
        if (!this.shoonyaStatus().configured) {
          this.lastBotActionMessage.set(
            'Cannot start LIVE Auto-Bot: Shoonya API credentials are not configured on backend. Check Shoonya Bridge or switch to Paper Mode.',
          );
          return;
        }
        if (!this.fb.isAuthenticated()) {
          this.lastBotActionMessage.set(
            'Cannot start LIVE Auto-Bot: Sign in with Google first to authorize Shoonya order execution.',
          );
          return;
        }
      } else if (!this.liveFeedReady() && !this.paperSimulatorActive()) {
        await this.refreshMarketFeed();
        if (!this.liveFeedReady()) {
          this.lastBotActionMessage.set(
            'Live market feed offline. Connect your Express backend or click "Use Offline Simulator" in Paper Mode.',
          );
          return;
        }
      }
    }

    try {
      await this.fb.updateBotSettings({
        botConnected: nextState,
        autoTradeEnabled: nextState,
      });
    } catch {
      // Keep local Paper Mode bot state running even if Firestore write fails
    }

    if (nextState) {
      await Promise.all([this.refreshMarketFeed(), this.refreshMarketNews()]);
      const tradingCap = this.effectiveCapital();
      const modeTag = this.tradingMode() === 'LIVE' ? 'LIVE Shoonya' : 'PAPER';
      if (this.activeExpiryMode()) {
        this.lastBotActionMessage.set(
          `Auto-Bot Armed [${modeTag}] (Day ${this.challengeProgress().currentDay}/50 · ₹${tradingCap}). Monitoring ${this.activeExpiryLabel()} for Score >= 80 BUY/SELL breakout (no blind entry).`,
        );
      } else {
        const topSymbols = this.top5EquityPicks()
          .map((p) => p.quote.symbol.replace('.NS', '').replace('.BO', ''))
          .join(', ');
        this.lastBotActionMessage.set(
          `Auto-Bot Armed [${modeTag}] (Day ${this.challengeProgress().currentDay}/50 · ₹${tradingCap}). Scanning ${topSymbols || 'NSE/BSE'} — waiting for Score >= 80 BUY/SELL signal (use Execute 1:2 Setup for manual entry).`,
        );
      }
    } else {
      this.lastBotActionMessage.set(
        'Auto-Bot paused. Open positions continue monitoring live LTP until Stop-Loss, 1:2 Target, or manual Square Off.',
      );
    }
  }

  async executeBestSetupNow(symbolOverride?: string, strategyOverride?: StrategyId): Promise<void> {
    if (this.isExecutingTrade()) return;
    if (this.dailyCapReached()) {
      this.lastBotActionMessage.set(
        `Daily limit reached (${this.todayTradeCount()}/${this.fb.botConfig().maxDailyTrades} scalps executed today). Risk lock active.`,
      );
      return;
    }

    if (!this.liveFeedReady() && !(this.tradingMode() === 'PAPER' && this.paperSimulatorActive())) {
      this.lastBotActionMessage.set(
        'Live NSE/BSE feed is not connected yet. Connect Express backend or enable Offline Paper Simulator.',
      );
      return;
    }

    if (this.tradingMode() === 'LIVE') {
      if (!this.shoonyaStatus().configured) {
        this.lastBotActionMessage.set(
          'LIVE Mode blocked: Shoonya API credentials not active on backend. Switch to Paper Mode or connect .env backend.',
        );
        return;
      }
      if (!this.fb.isAuthenticated()) {
        this.lastBotActionMessage.set(
          'LIVE Mode blocked: Sign in with Google first to authorize real Shoonya execution.',
        );
        return;
      }
    }

    const tradingCap = this.effectiveCapital();
    const activeCandidates = this.rankedSetups();
    const allTop5 = this.top5EquityPicks();
    const quotePool = this.quotes();

    if (quotePool.length === 0) {
      this.lastBotActionMessage.set('Waiting for live NSE/BSE market quotes before placing a trade.');
      return;
    }

    let selected = symbolOverride
      ? activeCandidates.find((c) => c.quote.symbol === symbolOverride) ??
        allTop5.find((c) => c.quote.symbol === symbolOverride)
      : activeCandidates.find((c) => c.plan.affordableInCapital);

    if (!selected && symbolOverride) {
      const rawQuote = quotePool.find((q) => q.symbol === symbolOverride);
      if (rawQuote) {
        const sig = this.evaluateQuoteSignal(rawQuote);
        const plan = this.computeTradePlan(
          rawQuote,
          sig.direction === 'NEUTRAL' ? 'BUY' : sig.direction,
        );
        selected = {quote: rawQuote, signal: sig, plan};
      }
    }

    if (!selected && !symbolOverride) {
      this.lastBotActionMessage.set(
        this.activeExpiryMode()
          ? `No Call/Put lot across ${this.activeExpiryLabel()} fits inside your ₹${tradingCap} capital range right now. Standing by safely.`
          : `No Top-5 NSE/BSE stock fits inside your ₹${tradingCap} capital range right now.`,
      );
      return;
    }

    if (!selected) {
      selected = activeCandidates[0] ?? allTop5[0];
    }

    let chosenSignal = selected.signal;
    if (strategyOverride === 'NEWS_CATALYST') {
      const news = this.getNewsMatchForQuote(selected.quote) ?? this.marketNews()[0];
      const newsDir: 'BUY' | 'SELL' = selected.quote.optionSide
        ? 'BUY'
        : news?.sentiment === 'BEARISH'
          ? 'SELL'
          : 'BUY';
      chosenSignal = {
        strategyId: 'NEWS_CATALYST',
        strategyName: news
          ? `News: ${news.sentiment === 'BULLISH' ? 'Positive' : 'Negative'} Catalyst`
          : 'News Catalyst Scalp',
        direction: newsDir,
        score: news?.confidence ?? 84,
        reason: news?.title.slice(0, 72) ?? 'Live market news trigger',
      };
    } else if (strategyOverride === 'ADAPTIVE_SYNTH' && this.activeAdaptiveStrategy()) {
      chosenSignal = {
        ...selected.signal,
        strategyId: 'ADAPTIVE_SYNTH',
        strategyName: this.activeAdaptiveStrategy()!.name.slice(0, 56),
      };
    } else if (strategyOverride) {
      chosenSignal =
        selected.quote.signals.find((s) => s.strategyId === strategyOverride) ?? selected.signal;
    }

    const side = chosenSignal.direction === 'NEUTRAL' ? 'BUY' : chosenSignal.direction;
    const plan = this.computeTradePlan(selected.quote, side);

    if (!plan.affordableInCapital) {
      this.lastBotActionMessage.set(
        `Skipped ${selected.quote.symbol}: 1-lot/unit cost ₹${plan.lotCost.toFixed(0)} exceeds your ₹${tradingCap} capital range.`,
      );
      return;
    }

    this.isExecutingTrade.set(true);
    try {
      let brokerNote = 'Paper Mode (Virtual)';
      if (this.tradingMode() === 'LIVE') {
        const token = await this.fb.getIdToken();
        if (!token) {
          this.lastBotActionMessage.set(
            'LIVE Order blocked: Google authentication token missing. Sign in again.',
          );
          return;
        }
        try {
          const brokerResp = await firstValueFrom(
            this.http.post<{
              executedMode: string;
              brokerOrderId: string | null;
              message?: string;
              error?: string;
            }>(
              this.apiUrl('/api/broker/shoonya/order'),
              {
                symbol: selected.quote.symbol,
                exchange: selected.quote.exchange,
                side: plan.side,
                quantity: plan.quantity,
                leverageMode: this.fb.botConfig().leverageMode,
              },
              {headers: new HttpHeaders({Authorization: `Bearer ${token}`})},
            ),
          );
          if (brokerResp.executedMode !== 'SHOONYA_LIVE') {
            this.lastBotActionMessage.set(
              `LIVE Order rejected: ${brokerResp.error ?? brokerResp.message ?? 'Backend is running in Paper mode.'}`,
            );
            return;
          }
          brokerNote = brokerResp.brokerOrderId
            ? `Shoonya Live #${brokerResp.brokerOrderId}`
            : 'Shoonya Live';
        } catch (err) {
          this.lastBotActionMessage.set(
            `LIVE Shoonya Order Failed (not placed in Paper): ${this.extractHttpError(err, 'Shoonya Order API')}`,
          );
          return;
        }
      }

      const opened = await this.fb.createTrade({
        symbol: selected.quote.symbol,
        exchange: selected.quote.exchange,
        strategyId: chosenSignal.strategyId,
        strategyName: chosenSignal.strategyName,
        side: plan.side,
        quantity: plan.quantity,
        entryPrice: plan.entryPrice,
        exitPrice: 0,
        stopLoss: plan.stopLoss,
        targetPrice: plan.targetPrice,
        riskAmount: plan.riskAmount,
        rewardAmount: plan.rewardAmount,
        realizedPnl: 0,
        status: 'OPEN',
        tradeDate: this.session().tradeDate,
      });

      this.selectedChartSymbol.set(opened.symbol);
      this.lastBotActionMessage.set(
        `Executed ${opened.side} ${opened.quantity} ${opened.symbol} (${opened.exchange}) @ ₹${opened.entryPrice.toFixed(2)} · Margin ₹${plan.capitalRequired.toFixed(0)} · SL ₹${opened.stopLoss.toFixed(2)} · Target ₹${opened.targetPrice.toFixed(2)} (${brokerNote}).`,
      );
    } finally {
      this.isExecutingTrade.set(false);
    }
  }

  async manualSquareOff(trade: ScalpTrade): Promise<void> {
    const ltp = this.liveTickPrices()[trade.symbol] ?? trade.entryPrice;
    await this.fb.closeTrade(trade, ltp, 'CLOSED_MANUAL');
    this.lastBotActionMessage.set(
      `Squared off ${trade.symbol} manually @ ₹${ltp.toFixed(2)}.`,
    );
  }

  private async tryAutoExecuteBestSetup(): Promise<void> {
    const cfg = this.fb.botConfig();
    if (!cfg.botConnected || !cfg.autoTradeEnabled) return;
    if (this.dailyCapReached()) return;
    if (this.openTrades().length > 0) return;

    const qualified = this.rankedSetups().find(
      (item) =>
        item.plan.affordableInCapital &&
        item.signal.direction !== 'NEUTRAL' &&
        item.signal.score >= 80,
    );
    if (!qualified) return;

    await this.executeBestSetupNow(qualified.quote.symbol, qualified.signal.strategyId);
  }

  private runAutomationTick(): void {
    const cfg = this.fb.botConfig();
    const open = this.openTrades();
    const chartSym = this.activeChartSymbol();
    if (open.length === 0 && !chartSym && (!cfg.botConnected || !cfg.autoTradeEnabled)) return;

    this.tickCounter++;

    const updatedPrices: Record<string, number> = {...this.liveTickPrices()};
    if (this.tradingMode() === 'PAPER' && this.paperSimulatorActive()) {
      for (const trade of open) {
        const current = updatedPrices[trade.symbol] ?? trade.entryPrice;
        const quote = this.quotes().find((q) => q.symbol === trade.symbol);
        const stepScale = Math.max(0.05, (quote?.atr ?? current * 0.003) * 0.18);
        const bestScore = quote?.bestSignal.score ?? 75;
        const bias = trade.side === 'BUY' ? (bestScore > 72 ? 0.58 : 0.45) : bestScore > 72 ? 0.42 : 0.55;
        const rand = (Math.sin(this.tickCounter * 1.7 + current) + 1) / 2;
        const delta = (rand < bias ? 1 : -1) * stepScale;
        const nextPrice = Number(Math.max(1, current + delta).toFixed(2));
        updatedPrices[trade.symbol] = nextPrice;
      }

      if (chartSym && !open.some((t) => t.symbol === chartSym)) {
        const chartQuote = this.quotes().find((q) => q.symbol === chartSym);
        if (chartQuote) {
          const current = updatedPrices[chartSym] ?? chartQuote.price;
          const step = Math.max(0.05, chartQuote.price * 0.0006);
          const wave = Math.sin(this.tickCounter * 1.3 + chartQuote.price) * step;
          const bounded = Math.min(
            chartQuote.price * 1.0035,
            Math.max(chartQuote.price * 0.9965, current + wave),
          );
          updatedPrices[chartSym] = Number(Math.max(1, bounded).toFixed(2));
        }
      }
      this.liveTickPrices.set(updatedPrices);
    }

    // Check Auto Stop-Loss and Auto 1:2 Target execution against live LTP
    for (const trade of open) {
      const ltp = updatedPrices[trade.symbol] ?? trade.entryPrice;
      if (trade.side === 'BUY') {
        if (ltp >= trade.targetPrice) {
          void this.handleAutoExit(trade, trade.targetPrice, 'TARGET_HIT');
        } else if (ltp <= trade.stopLoss) {
          void this.handleAutoExit(trade, trade.stopLoss, 'SL_HIT');
        }
      } else {
        if (ltp <= trade.targetPrice) {
          void this.handleAutoExit(trade, trade.targetPrice, 'TARGET_HIT');
        } else if (ltp >= trade.stopLoss) {
          void this.handleAutoExit(trade, trade.stopLoss, 'SL_HIT');
        }
      }
    }

    // If auto-mode is armed, no open trade, and daily cap not hit, scan for Score >= 80 BUY/SELL setup
    if (
      cfg.botConnected &&
      cfg.autoTradeEnabled &&
      open.length === 0 &&
      !this.dailyCapReached() &&
      this.tickCounter % 3 === 0
    ) {
      void this.tryAutoExecuteBestSetup();
    }
  }

  private async handleAutoExit(
    trade: ScalpTrade,
    exitPrice: number,
    status: 'TARGET_HIT' | 'SL_HIT',
  ): Promise<void> {
    if (this.isExecutingTrade()) return;
    this.isExecutingTrade.set(true);
    try {
      await this.fb.closeTrade(trade, exitPrice, status);
      const label = status === 'TARGET_HIT' ? '1:2 Target Hit' : 'Stop-Loss Triggered';
      this.lastBotActionMessage.set(
        `${label} on ${trade.symbol} @ ₹${exitPrice.toFixed(2)}. ${
          this.dailyCapReached()
            ? `Daily cap (${this.fb.botConfig().maxDailyTrades} trades) completed.`
            : 'Scanning for next high-probability scalp...'
        }`,
      );

      if (status === 'SL_HIT' && this.challengeState().autoEvolveOnSlStreak) {
        const health = this.strategyHealthList().find((h) => h.strategyId === trade.strategyId);
        if (health?.needsEvolution) {
          void this.evolveAdaptiveStrategy(trade.strategyId, trade.strategyName);
        }
      }
    } finally {
      this.isExecutingTrade.set(false);
    }
  }
}

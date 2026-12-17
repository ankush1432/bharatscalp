import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  PLATFORM_ID,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import {DecimalPipe, isPlatformBrowser} from '@angular/common';
import {MatIconModule} from '@angular/material/icon';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  IChartApi,
  IPriceLine,
  ISeriesApi,
  ISeriesMarkersPluginApi,
  LineSeries,
  LineStyle,
  SeriesMarker,
  Time,
  UTCTimestamp,
  createChart,
  createSeriesMarkers,
} from 'lightweight-charts';
import {ChartInterval, OhlcvCandle, ScalpTrade} from '../models/trading.models';
import {ScalpingEngineService} from '../services/scalping-engine.service';
import {FirebaseTradingService} from '../services/firebase-trading.service';

interface CrosshairOhlc {
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  vwap: number;
  ema9: number;
  ema21: number;
}

@Component({
  selector: 'app-tradingview-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, DecimalPipe],
  template: `
    <section class="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <!-- Pro Broker Chart Toolbar -->
      <div class="px-5 py-3.5 border-b border-slate-200 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div class="flex flex-wrap items-center gap-3 min-w-0">
          <div class="flex items-center gap-2 min-w-0">
            <label for="tv-symbol-select" class="sr-only">Select Chart Symbol</label>
            <select
              id="tv-symbol-select"
              [value]="engine.activeChartSymbol()"
              (change)="onSymbolChange($event)"
              class="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 font-display text-xs font-bold text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none cursor-pointer"
            >
              @for (item of chartSymbolOptions(); track item.symbol) {
                <option [value]="item.symbol">
                  {{ item.label }}
                </option>
              }
            </select>
          </div>

          @if (activeQuote(); as q) {
            @let ltp = currentLtp();
            <div class="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 font-mono tabular-nums">
              <span class="text-base font-bold text-slate-900">
                ₹{{ ltp | number: '1.2-2' }}
              </span>
              <span
                class="text-xs font-semibold"
                [class]="q.change >= 0 ? 'text-emerald-600' : 'text-red-600'"
              >
                {{ q.change >= 0 ? '+' : '' }}{{ q.changePct | number: '1.2-2' }}%
              </span>
              <span class="text-[11px] text-slate-500">
                {{ q.exchange }} · {{ q.sector }} ·
                {{
                  q.source === 'SHOONYA_LIVE'
                    ? 'Shoonya Live'
                    : q.source === 'LIVE_YAHOO'
                      ? 'Live Market Feed'
                      : 'Offline Simulator'
                }}
              </span>
            </div>
          } @else {
            <span class="text-xs text-amber-700 font-medium">
              Awaiting Live NSE/BSE Chart Feed
            </span>
          }
        </div>

        <div class="flex flex-wrap items-center gap-2 shrink-0">
          <!-- Timeframes -->
          <div class="inline-flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5">
            @for (tf of timeframes; track tf) {
              <button
                type="button"
                (click)="setTimeframe(tf)"
                class="rounded-md px-2.5 py-1 font-mono text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                [class]="
                  interval() === tf
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                "
              >
                {{ tf }}
              </button>
            }
          </div>

          <!-- Indicator Toggles -->
          <div class="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              (click)="showVwap.set(!showVwap())"
              class="rounded px-2 py-1 font-mono text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              [class]="showVwap() ? 'bg-amber-100 text-amber-900' : 'text-slate-500 hover:text-slate-800'"
            >
              VWAP
            </button>
            <button
              type="button"
              (click)="showEma9.set(!showEma9())"
              class="rounded px-2 py-1 font-mono text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              [class]="showEma9() ? 'bg-sky-100 text-sky-900' : 'text-slate-500 hover:text-slate-800'"
            >
              EMA9
            </button>
            <button
              type="button"
              (click)="showEma21.set(!showEma21())"
              class="rounded px-2 py-1 font-mono text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              [class]="showEma21() ? 'bg-violet-100 text-violet-900' : 'text-slate-500 hover:text-slate-800'"
            >
              EMA21
            </button>
            <button
              type="button"
              (click)="showPreviewLevels.set(!showPreviewLevels())"
              class="rounded px-2 py-1 font-mono text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              [class]="showPreviewLevels() ? 'bg-emerald-100 text-emerald-900' : 'text-slate-500 hover:text-slate-800'"
            >
              SL/TP
            </button>
          </div>

          <!-- Theme & Action -->
          <button
            type="button"
            (click)="darkTheme.set(!darkTheme())"
            class="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            [title]="darkTheme() ? 'Switch to Light Chart' : 'Switch to Dark Pro Chart'"
          >
            <mat-icon class="!text-[14px] !w-3.5 !h-3.5">{{ darkTheme() ? 'light_mode' : 'dark_mode' }}</mat-icon>
            <span>{{ darkTheme() ? 'Light' : 'Dark Pro' }}</span>
          </button>

          @if (activeOpenTrade(); as openTrade) {
            <button
              type="button"
              (click)="engine.manualSquareOff(openTrade)"
              class="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-red-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <mat-icon class="!text-[14px] !w-3.5 !h-3.5">close</mat-icon>
              <span>Square Off</span>
            </button>
          } @else if (activeQuote(); as q) {
            @let plan = activePlan();
            <button
              type="button"
              (click)="engine.executeBestSetupNow(q.symbol, q.bestSignal.strategyId)"
              [disabled]="engine.dailyCapReached() || engine.isExecutingTrade() || !(plan?.affordableInCapital ?? false)"
              class="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
            >
              <mat-icon class="!text-[14px] !w-3.5 !h-3.5">bolt</mat-icon>
              <span>{{ (plan?.affordableInCapital ?? false) ? 'Scalp 1:2' : 'Exceeds Capital' }}</span>
            </button>
          }
        </div>
      </div>

      <!-- TradingView Candlestick Terminal Viewport -->
      <div
        class="relative w-full h-[430px] sm:h-[470px]"
        [class]="darkTheme() ? 'bg-[#0b1120]' : 'bg-white'"
      >
        <!-- OHLCV + Indicator Floating Readout (Top-Left) -->
        @if (hudOhlc(); as ohlc) {
          <div
            class="pointer-events-none absolute top-3 left-3 z-10 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-2.5 py-1.5 font-mono text-[11px] tabular-nums"
            [class]="darkTheme() ? 'bg-slate-900/85 text-slate-200 border border-slate-800' : 'bg-white/90 text-slate-800 border border-slate-200'"
          >
            <span class="font-bold">{{ engine.activeChartSymbol() }} · {{ interval() }}</span>
            <span>O <strong [class]="ohlc.close >= ohlc.open ? 'text-emerald-500' : 'text-red-500'">{{ ohlc.open | number: '1.2-2' }}</strong></span>
            <span>H <strong [class]="ohlc.close >= ohlc.open ? 'text-emerald-500' : 'text-red-500'">{{ ohlc.high | number: '1.2-2' }}</strong></span>
            <span>L <strong [class]="ohlc.close >= ohlc.open ? 'text-emerald-500' : 'text-red-500'">{{ ohlc.low | number: '1.2-2' }}</strong></span>
            <span>C <strong [class]="ohlc.close >= ohlc.open ? 'text-emerald-500' : 'text-red-500'">{{ ohlc.close | number: '1.2-2' }}</strong></span>
            <span class="text-slate-400">Vol {{ ohlc.volume | number: '1.0-0' }}</span>
            @if (showVwap()) {
              <span class="text-amber-400">VWAP {{ ohlc.vwap | number: '1.2-2' }}</span>
            }
            @if (showEma9()) {
              <span class="text-sky-400">E9 {{ ohlc.ema9 | number: '1.2-2' }}</span>
            }
            @if (showEma21()) {
              <span class="text-violet-400">E21 {{ ohlc.ema21 | number: '1.2-2' }}</span>
            }
          </div>
        }

        <!-- Active Position or 1:2 Setup Bracket Overlay (Bottom-Left above axis) -->
        @if (activeOpenTrade(); as trade) {
          @let livePnl = (trade.side === 'BUY' ? currentLtp() - trade.entryPrice : trade.entryPrice - currentLtp()) * trade.quantity;
          <div
            class="pointer-events-none absolute top-14 left-3 z-10 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-2.5 py-1.5 font-mono text-[11px] tabular-nums"
            [class]="darkTheme() ? 'bg-slate-900/90 text-slate-100 border border-slate-700' : 'bg-slate-50/95 text-slate-900 border border-slate-300'"
          >
            <span class="font-bold text-blue-400">LIVE {{ trade.side }} {{ trade.quantity }} qty</span>
            <span>Entry ₹{{ trade.entryPrice | number: '1.2-2' }}</span>
            <span class="text-red-400">SL ₹{{ trade.stopLoss | number: '1.2-2' }}</span>
            <span class="text-emerald-400">TP 1:2 ₹{{ trade.targetPrice | number: '1.2-2' }}</span>
            <span class="font-bold" [class]="livePnl >= 0 ? 'text-emerald-400' : 'text-red-400'">
              P&amp;L {{ livePnl >= 0 ? '+' : '' }}₹{{ livePnl | number: '1.2-2' }}
            </span>
          </div>
        } @else if (showPreviewLevels() && activePlan(); as plan) {
          <div
            class="pointer-events-none absolute top-14 left-3 z-10 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-2.5 py-1.5 font-mono text-[11px] tabular-nums"
            [class]="darkTheme() ? 'bg-slate-900/85 text-slate-300 border border-slate-800' : 'bg-white/90 text-slate-700 border border-slate-200'"
          >
            <span class="font-semibold">Bracket Preview ({{ plan.side }} {{ plan.quantity }} qty)</span>
            <span class="text-blue-400">Entry ₹{{ plan.entryPrice | number: '1.2-2' }}</span>
            <span class="text-red-400">Auto SL ₹{{ plan.stopLoss | number: '1.2-2' }}</span>
            <span class="text-emerald-400">1:2 TP ₹{{ plan.targetPrice | number: '1.2-2' }}</span>
          </div>
        }

        @if (loadingCandles()) {
          <div class="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-slate-950/30">
            <span class="rounded-md bg-slate-900 px-3 py-1.5 font-mono text-xs text-slate-200">
              Loading {{ interval() }} live candles...
            </span>
          </div>
        } @else if (!hasCandles()) {
          <div class="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 px-6 text-center bg-slate-950/80">
            <mat-icon class="!text-[28px] !w-7 !h-7 text-amber-400">signal_wifi_off</mat-icon>
            <div class="max-w-md space-y-1">
              <div class="text-xs font-semibold text-slate-100">
                Live NSE/BSE OHLCV Chart Unavailable
              </div>
              <p class="text-[11px] text-slate-400 leading-relaxed">
                {{
                  engine.chartFeedError() ||
                    engine.feedError() ||
                    'Waiting for Express backend (/api/market/candles) to stream real NSE/BSE prices.'
                }}
              </p>
            </div>
            <button
              type="button"
              (click)="retryLiveChart()"
              class="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
            >
              <mat-icon class="!text-[15px] !w-3.5 !h-3.5">refresh</mat-icon>
              <span>Retry Live Feed</span>
            </button>
          </div>
        }

        <div #chartHost class="w-full h-full"></div>
      </div>

      <!-- Pro Strategy & Execution Diagnostics Footer -->
      @if (activeQuote(); as q) {
        @let plan = activePlan();
        <div class="px-5 py-3 border-t border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-xs">
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600">
            <span>
              <strong class="text-slate-900">{{ q.bestSignal.strategyName }}</strong>
              ({{ q.bestSignal.direction }} · {{ q.bestSignal.score }}/100)
            </span>
            <span aria-hidden="true">·</span>
            <span class="font-mono tabular-nums">RSI(7) {{ q.rsi7 | number: '1.1-1' }}</span>
            <span aria-hidden="true">·</span>
            <span class="font-mono tabular-nums">ATR ₹{{ q.atr | number: '1.2-2' }}</span>
            <span aria-hidden="true">·</span>
            <span class="font-mono tabular-nums">Vol {{ q.volumeSpike | number: '1.2-2' }}x</span>
          </div>
          @if (plan) {
            <div class="font-mono text-[11px] tabular-nums text-slate-700">
              Margin ₹{{ plan.capitalRequired | number: '1.0-0' }} · Risk ₹{{ plan.riskAmount | number: '1.0-0' }} · Reward ₹{{ plan.rewardAmount | number: '1.0-0' }}
              <span aria-hidden="true"> · </span>
              <span [class]="plan.affordableInCapital ? 'text-emerald-700 font-semibold' : 'text-red-600 font-semibold'">
                {{ plan.affordableInCapital ? 'Within ₹' + (engine.effectiveCapital() | number: '1.0-0') + ' Capital' : 'Exceeds Capital' }}
              </span>
            </div>
          }
        </div>
      }
    </section>
  `,
})
export class TradingViewChart implements AfterViewInit {
  readonly engine = inject(ScalpingEngineService);
  readonly fb = inject(FirebaseTradingService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  @ViewChild('chartHost', {static: false}) chartHostRef?: ElementRef<HTMLDivElement>;

  readonly timeframes: ChartInterval[] = ['1m', '5m', '15m'];
  readonly interval = signal<ChartInterval>('5m');
  readonly showVwap = signal<boolean>(true);
  readonly showEma9 = signal<boolean>(true);
  readonly showEma21 = signal<boolean>(false);
  readonly showPreviewLevels = signal<boolean>(true);
  readonly darkTheme = signal<boolean>(true);
  readonly loadingCandles = signal<boolean>(false);
  readonly hudOhlc = signal<CrosshairOhlc | null>(null);

  private readonly loadedCandles = signal<OhlcvCandle[]>([]);
  private chart: IChartApi | null = null;
  private candleSeries: ISeriesApi<'Candlestick', Time> | null = null;
  private volumeSeries: ISeriesApi<'Histogram', Time> | null = null;
  private vwapSeries: ISeriesApi<'Line', Time> | null = null;
  private ema9Series: ISeriesApi<'Line', Time> | null = null;
  private ema21Series: ISeriesApi<'Line', Time> | null = null;
  private markersPlugin: ISeriesMarkersPluginApi<Time> | null = null;
  private activePriceLines: IPriceLine[] = [];
  private resizeObserver: ResizeObserver | null = null;
  private candleCache = new Map<string, OhlcvCandle[]>();
  private candlePollHandle: ReturnType<typeof setInterval> | null = null;

  readonly activeQuote = this.engine.activeChartQuote;
  readonly hasCandles = computed(() => this.loadedCandles().length > 0);

  readonly currentLtp = computed(() => {
    const sym = this.engine.activeChartSymbol();
    const q = this.activeQuote();
    return this.engine.liveTickPrices()[sym] ?? q?.price ?? 0;
  });

  readonly activeOpenTrade = computed<ScalpTrade | null>(() => {
    const sym = this.engine.activeChartSymbol();
    return this.engine.openTrades().find((t) => t.symbol === sym) ?? null;
  });

  readonly activeSymbolClosedTrades = computed<ScalpTrade[]>(() => {
    const sym = this.engine.activeChartSymbol();
    const today = this.engine.session().tradeDate;
    return this.engine
      .closedTrades()
      .filter((t) => t.symbol === sym && t.tradeDate === today);
  });

  readonly activePlan = computed(() => {
    const q = this.activeQuote();
    if (!q) return null;
    const cfg = this.fb.botConfig();
    const chosen =
      cfg.preferredStrategy === 'AUTO_BEST_4'
        ? q.bestSignal
        : q.signals.find((s) => s.strategyId === cfg.preferredStrategy) ?? q.bestSignal;
    return this.engine.computeTradePlan(q, chosen.direction === 'NEUTRAL' ? 'BUY' : chosen.direction);
  });

  readonly chartSymbolOptions = computed(() => {
    const seen = new Set<string>();
    const options: {symbol: string; label: string}[] = [];

    for (const t of this.engine.openTrades()) {
      if (!seen.has(t.symbol)) {
        seen.add(t.symbol);
        options.push({symbol: t.symbol, label: `${t.symbol} (LIVE ${t.side})`});
      }
    }
    for (const s of this.engine.rankedSetups()) {
      if (!seen.has(s.quote.symbol)) {
        seen.add(s.quote.symbol);
        options.push({
          symbol: s.quote.symbol,
          label: `${s.quote.symbol} · ${s.quote.exchange} (${s.signal.score}/100)`,
        });
      }
    }
    for (const q of this.engine.quotes()) {
      if (!seen.has(q.symbol)) {
        seen.add(q.symbol);
        options.push({symbol: q.symbol, label: `${q.symbol} · ${q.exchange}`});
      }
    }
    return options;
  });

  constructor() {
    // Load candles when symbol or timeframe changes
    effect(() => {
      const sym = this.engine.activeChartSymbol();
      const tf = this.interval();
      const quote = this.activeQuote();
      if (!this.isBrowser) return;

      if (!sym) {
        this.loadedCandles.set([]);
        return;
      }

      if (tf === '5m' && quote?.candles && quote.candles.length > 0) {
        this.candleCache.set(`${sym}:5m`, quote.candles);
        this.loadedCandles.set(quote.candles);
        return;
      }

      const key = `${sym}:${tf}`;
      const cached = this.candleCache.get(key);
      if (cached && cached.length > 0) {
        this.loadedCandles.set(cached);
      }

      this.loadingCandles.set(true);
      void this.engine.fetchChartCandles(sym, tf).then((candles) => {
        if (candles.length > 0) {
          this.candleCache.set(key, candles);
          if (this.engine.activeChartSymbol() === sym && this.interval() === tf) {
            this.loadedCandles.set(candles);
          }
        } else if (this.engine.activeChartSymbol() === sym && this.interval() === tf && !cached) {
          this.loadedCandles.set([]);
        }
        this.loadingCandles.set(false);
      });
    });

    // Apply theme updates cleanly
    effect(() => {
      const isDark = this.darkTheme();
      if (!this.chart) return;
      this.chart.applyOptions(this.buildChartThemeOptions(isDark));
    });

    // Toggle indicator visibility
    effect(() => {
      this.vwapSeries?.applyOptions({visible: this.showVwap()});
      this.ema9Series?.applyOptions({visible: this.showEma9()});
      this.ema21Series?.applyOptions({visible: this.showEma21()});
    });

    // Re-populate full candles + indicators when loadedCandles updates
    effect(() => {
      const candles = this.loadedCandles();
      if (!this.candleSeries) return;
      if (candles.length === 0) {
        this.clearChartData();
        return;
      }
      this.applyCandlesToChart(candles);
    });

    // Update live rightmost candle on 2-second price ticks
    effect(() => {
      const sym = this.engine.activeChartSymbol();
      const ltp = this.engine.liveTickPrices()[sym];
      const candles = this.loadedCandles();
      if (!this.candleSeries || !ltp || candles.length === 0) return;

      const last = candles[candles.length - 1];
      const updated: OhlcvCandle = {
        ...last,
        high: Number(Math.max(last.high, ltp).toFixed(2)),
        low: Number(Math.min(last.low, ltp).toFixed(2)),
        close: Number(ltp.toFixed(2)),
      };

      this.candleSeries.update({
        time: updated.time as UTCTimestamp,
        open: updated.open,
        high: updated.high,
        low: updated.low,
        close: updated.close,
      });

      this.volumeSeries?.update({
        time: updated.time as UTCTimestamp,
        value: updated.volume,
        color: updated.close >= updated.open ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)',
      });

      untracked(() => {
        const currentHud = this.hudOhlc();
        if (
          currentHud &&
          (currentHud.close !== updated.close ||
            currentHud.high !== updated.high ||
            currentHud.low !== updated.low)
        ) {
          this.hudOhlc.set({
            ...currentHud,
            open: updated.open,
            high: updated.high,
            low: updated.low,
            close: updated.close,
          });
        }
      });
    });

    // Sync Entry, SL, 1:2 Target price lines and candle markers
    effect(() => {
      const openTrade = this.activeOpenTrade();
      const closedToday = this.activeSymbolClosedTrades();
      const plan = this.activePlan();
      const previewOn = this.showPreviewLevels();
      const candles = this.loadedCandles();
      if (!this.candleSeries) return;

      this.clearPriceLines();

      if (openTrade) {
        this.addBracketPriceLines({
          entry: openTrade.entryPrice,
          stopLoss: openTrade.stopLoss,
          target: openTrade.targetPrice,
          entryTitle: `${openTrade.side} ${openTrade.quantity} @ ₹${openTrade.entryPrice.toFixed(2)}`,
          slTitle: `SL (-₹${openTrade.riskAmount.toFixed(0)})`,
          tpTitle: `TP 1:2 (+₹${openTrade.rewardAmount.toFixed(0)})`,
          dashedEntry: false,
        });
      } else if (previewOn && plan) {
        this.addBracketPriceLines({
          entry: plan.entryPrice,
          stopLoss: plan.stopLoss,
          target: plan.targetPrice,
          entryTitle: `PRE ${plan.side}`,
          slTitle: `PRE SL (-₹${plan.riskAmount.toFixed(0)})`,
          tpTitle: `PRE TP 1:2 (+₹${plan.rewardAmount.toFixed(0)})`,
          dashedEntry: true,
        });
      }

      if (this.markersPlugin && candles.length > 0) {
        const markers = this.buildTradeMarkers(candles, openTrade, closedToday);
        this.markersPlugin.setMarkers(markers);
      }
    });
  }

  ngAfterViewInit(): void {
    if (!this.isBrowser || !this.chartHostRef) return;
    this.initTradingViewChart(this.chartHostRef.nativeElement);
    this.candlePollHandle = setInterval(() => {
      const sym = this.engine.activeChartSymbol();
      const tf = this.interval();
      if (!sym || !this.engine.liveFeedReady()) return;
      void this.engine.fetchChartCandles(sym, tf).then((candles) => {
        if (candles.length > 0 && this.engine.activeChartSymbol() === sym && this.interval() === tf) {
          this.candleCache.set(`${sym}:${tf}`, candles);
          this.loadedCandles.set(candles);
        }
      });
    }, 12000);
    this.destroyRef.onDestroy(() => {
      if (this.candlePollHandle) clearInterval(this.candlePollHandle);
      this.resizeObserver?.disconnect();
      this.chart?.remove();
      this.chart = null;
    });
  }

  onSymbolChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    if (val) {
      this.engine.selectChartSymbol(val);
    }
  }

  setTimeframe(tf: ChartInterval): void {
    this.interval.set(tf);
  }

  retryLiveChart(): void {
    void this.engine.refreshMarketFeed();
    const sym = this.engine.activeChartSymbol();
    const tf = this.interval();
    if (sym) {
      this.loadingCandles.set(true);
      void this.engine.fetchChartCandles(sym, tf).then((candles) => {
        if (candles.length > 0) {
          this.candleCache.set(`${sym}:${tf}`, candles);
          this.loadedCandles.set(candles);
        }
        this.loadingCandles.set(false);
      });
    }
  }

  private initTradingViewChart(container: HTMLDivElement): void {
    const isDark = this.darkTheme();
    const chart = createChart(container, {
      width: container.clientWidth || 720,
      height: container.clientHeight || 450,
      ...this.buildChartThemeOptions(isDark),
      crosshair: {
        mode: CrosshairMode.Normal,
      },
      rightPriceScale: {
        borderColor: isDark ? '#1e293b' : '#e2e8f0',
        scaleMargins: {top: 0.12, bottom: 0.22},
      },
      timeScale: {
        timeVisible: true,
        secondsVisible: false,
        borderColor: isDark ? '#1e293b' : '#e2e8f0',
        rightOffset: 6,
        tickMarkFormatter: (time: number) => this.formatIstTime(time),
      },
      localization: {
        locale: 'en-IN',
        priceFormatter: (p: number) => `₹${p.toFixed(2)}`,
        timeFormatter: (time: number) => this.formatIstTime(time),
      },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#10b981',
      downColor: '#ef4444',
      borderUpColor: '#10b981',
      borderDownColor: '#ef4444',
      wickUpColor: '#10b981',
      wickDownColor: '#ef4444',
    });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: {type: 'volume'},
      priceScaleId: 'volume',
    });
    chart.priceScale('volume').applyOptions({
      scaleMargins: {top: 0.82, bottom: 0},
    });

    const vwapSeries = chart.addSeries(LineSeries, {
      color: '#f59e0b',
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      visible: this.showVwap(),
    });

    const ema9Series = chart.addSeries(LineSeries, {
      color: '#38bdf8',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      visible: this.showEma9(),
    });

    const ema21Series = chart.addSeries(LineSeries, {
      color: '#a78bfa',
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      visible: this.showEma21(),
    });

    this.markersPlugin = createSeriesMarkers(candleSeries, []);

    chart.subscribeCrosshairMove((param) => {
      const candles = this.loadedCandles();
      if (!param.time || candles.length === 0) {
        this.updateHudFromIndex(candles.length - 1);
        return;
      }
      const timeNum = typeof param.time === 'number' ? param.time : Number(param.time);
      const idx = candles.findIndex((c) => c.time === timeNum);
      if (idx >= 0) {
        this.updateHudFromIndex(idx);
      }
    });

    this.chart = chart;
    this.candleSeries = candleSeries;
    this.volumeSeries = volumeSeries;
    this.vwapSeries = vwapSeries;
    this.ema9Series = ema9Series;
    this.ema21Series = ema21Series;

    if (typeof ResizeObserver !== 'undefined') {
      let lastWidth = container.clientWidth || 720;
      let lastHeight = container.clientHeight || 450;
      this.resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const width = Math.round(entry.contentRect.width);
          const height = Math.round(entry.contentRect.height);
          if (
            width > 0 &&
            height > 0 &&
            (Math.abs(width - lastWidth) >= 2 || Math.abs(height - lastHeight) >= 2)
          ) {
            lastWidth = width;
            lastHeight = height;
            chart.applyOptions({width, height});
          }
        }
      });
      this.resizeObserver.observe(container);
    }

    const current = this.loadedCandles();
    if (current.length > 0) {
      this.applyCandlesToChart(current);
    }
  }

  private buildChartThemeOptions(isDark: boolean) {
    return {
      layout: {
        background: {type: ColorType.Solid, color: isDark ? '#0b1120' : '#ffffff'},
        textColor: isDark ? '#94a3b8' : '#475569',
        fontFamily: 'JetBrains Mono, ui-monospace, monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: {color: isDark ? 'rgba(30, 41, 59, 0.7)' : '#f1f5f9'},
        horzLines: {color: isDark ? 'rgba(30, 41, 59, 0.7)' : '#f1f5f9'},
      },
    };
  }

  private formatIstTime(unixSeconds: number): string {
    const d = new Date(unixSeconds * 1000);
    return d.toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }

  private seriesLookup: {vwap: number[]; ema9: number[]; ema21: number[]} = {
    vwap: [],
    ema9: [],
    ema21: [],
  };

  private clearChartData(): void {
    this.candleSeries?.setData([]);
    this.volumeSeries?.setData([]);
    this.vwapSeries?.setData([]);
    this.ema9Series?.setData([]);
    this.ema21Series?.setData([]);
    untracked(() => this.hudOhlc.set(null));
  }

  private applyCandlesToChart(candles: OhlcvCandle[]): void {
    if (!this.candleSeries || !this.chart) return;

    this.candleSeries.setData(
      candles.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      })),
    );

    this.volumeSeries?.setData(
      candles.map((c) => ({
        time: c.time as UTCTimestamp,
        value: c.volume,
        color: c.close >= c.open ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)',
      })),
    );

    const vwapVals: number[] = [];
    let cumPV = 0;
    let cumVol = 0;
    for (const c of candles) {
      const typical = (c.high + c.low + c.close) / 3;
      const vol = Math.max(1, c.volume);
      cumPV += typical * vol;
      cumVol += vol;
      vwapVals.push(Number((cumPV / cumVol).toFixed(2)));
    }

    const ema9Vals = this.calcEma(candles.map((c) => c.close), 9);
    const ema21Vals = this.calcEma(candles.map((c) => c.close), 21);
    this.seriesLookup = {vwap: vwapVals, ema9: ema9Vals, ema21: ema21Vals};

    this.vwapSeries?.setData(
      candles.map((c, i) => ({time: c.time as UTCTimestamp, value: vwapVals[i]})),
    );
    this.ema9Series?.setData(
      candles.map((c, i) => ({time: c.time as UTCTimestamp, value: ema9Vals[i]})),
    );
    this.ema21Series?.setData(
      candles.map((c, i) => ({time: c.time as UTCTimestamp, value: ema21Vals[i]})),
    );

    this.chart.timeScale().fitContent();
    this.updateHudFromIndex(candles.length - 1);
  }

  private updateHudFromIndex(idx: number): void {
    const candles = this.loadedCandles();
    if (idx < 0 || idx >= candles.length) return;
    const c = candles[idx];
    this.hudOhlc.set({
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: c.volume,
      vwap: this.seriesLookup.vwap[idx] ?? c.close,
      ema9: this.seriesLookup.ema9[idx] ?? c.close,
      ema21: this.seriesLookup.ema21[idx] ?? c.close,
    });
  }

  private calcEma(closes: number[], period: number): number[] {
    if (closes.length === 0) return [];
    const k = 2 / (period + 1);
    const out: number[] = [Number(closes[0].toFixed(2))];
    for (let i = 1; i < closes.length; i++) {
      out.push(Number((closes[i] * k + out[i - 1] * (1 - k)).toFixed(2)));
    }
    return out;
  }

  private clearPriceLines(): void {
    if (!this.candleSeries) return;
    for (const line of this.activePriceLines) {
      this.candleSeries.removePriceLine(line);
    }
    this.activePriceLines = [];
  }

  private addBracketPriceLines(params: {
    entry: number;
    stopLoss: number;
    target: number;
    entryTitle: string;
    slTitle: string;
    tpTitle: string;
    dashedEntry: boolean;
  }): void {
    if (!this.candleSeries) return;

    const entryLine = this.candleSeries.createPriceLine({
      price: params.entry,
      color: '#3b82f6',
      lineWidth: params.dashedEntry ? 1 : 2,
      lineStyle: params.dashedEntry ? LineStyle.Dotted : LineStyle.Solid,
      axisLabelVisible: true,
      title: params.entryTitle,
    });

    const slLine = this.candleSeries.createPriceLine({
      price: params.stopLoss,
      color: '#ef4444',
      lineWidth: 2,
      lineStyle: params.dashedEntry ? LineStyle.Dotted : LineStyle.Dashed,
      axisLabelVisible: true,
      title: params.slTitle,
    });

    const tpLine = this.candleSeries.createPriceLine({
      price: params.target,
      color: '#10b981',
      lineWidth: 2,
      lineStyle: params.dashedEntry ? LineStyle.Dotted : LineStyle.Dashed,
      axisLabelVisible: true,
      title: params.tpTitle,
    });

    this.activePriceLines = [entryLine, slLine, tpLine];
  }

  private buildTradeMarkers(
    candles: OhlcvCandle[],
    openTrade: ScalpTrade | null,
    closedTrades: ScalpTrade[],
  ): SeriesMarker<Time>[] {
    const markers: SeriesMarker<Time>[] = [];
    const lastTime = candles[candles.length - 1].time as UTCTimestamp;

    const findCandleTime = (createdAt: unknown, fallbackIdxOffset = 0): UTCTimestamp => {
      const sec = this.extractEpochSeconds(createdAt);
      if (sec !== null) {
        let match = candles[0].time;
        for (const c of candles) {
          if (c.time <= sec) match = c.time;
        }
        return match as UTCTimestamp;
      }
      const idx = Math.max(0, candles.length - 1 - fallbackIdxOffset);
      return candles[idx].time as UTCTimestamp;
    };

    if (openTrade) {
      markers.push({
        time: findCandleTime(openTrade.createdAt, 0),
        position: openTrade.side === 'BUY' ? 'belowBar' : 'aboveBar',
        color: '#3b82f6',
        shape: openTrade.side === 'BUY' ? 'arrowUp' : 'arrowDown',
        text: `${openTrade.side} @ ₹${openTrade.entryPrice.toFixed(1)}`,
      });
    }

    closedTrades.slice(0, 5).forEach((trade, i) => {
      const entryTime = findCandleTime(trade.createdAt, Math.min(candles.length - 1, (i + 1) * 3));
      const exitTime = findCandleTime(trade.updatedAt, Math.max(0, i * 2));
      markers.push({
        time: entryTime,
        position: trade.side === 'BUY' ? 'belowBar' : 'aboveBar',
        color: '#64748b',
        shape: trade.side === 'BUY' ? 'arrowUp' : 'arrowDown',
        text: `${trade.side} ₹${trade.entryPrice.toFixed(1)}`,
      });

      const isWin = trade.realizedPnl >= 0;
      const exitLabel =
        trade.status === 'TARGET_HIT'
          ? `TP +₹${trade.realizedPnl.toFixed(0)}`
          : trade.status === 'SL_HIT'
            ? `SL -₹${Math.abs(trade.realizedPnl).toFixed(0)}`
            : `EXIT ${isWin ? '+' : '-'}₹${Math.abs(trade.realizedPnl).toFixed(0)}`;

      markers.push({
        time: exitTime >= entryTime ? exitTime : lastTime,
        position: trade.side === 'BUY' ? 'aboveBar' : 'belowBar',
        color: isWin ? '#10b981' : '#ef4444',
        shape: 'circle',
        text: exitLabel,
      });
    });

    return markers.sort((a, b) => Number(a.time) - Number(b.time));
  }

  private extractEpochSeconds(ts: unknown): number | null {
    if (!ts) return null;
    if (typeof ts === 'object' && 'seconds' in ts && typeof (ts as {seconds: unknown}).seconds === 'number') {
      return (ts as {seconds: number}).seconds;
    }
    if (ts instanceof Date) {
      return Math.floor(ts.getTime() / 1000);
    }
    if (typeof ts === 'string' || typeof ts === 'number') {
      const parsed = new Date(ts).getTime();
      return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : null;
    }
    return null;
  }
}

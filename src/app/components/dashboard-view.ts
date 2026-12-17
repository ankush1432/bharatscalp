import {ChangeDetectionStrategy, Component, computed, effect, inject, output, signal} from '@angular/core';
import {DecimalPipe} from '@angular/common';
import {FormControl, FormGroup, ReactiveFormsModule, Validators} from '@angular/forms';
import {MatIconModule} from '@angular/material/icon';
import {
  ExchangePreference,
  ExpiryRoutingMode,
  LeverageMode,
  PreferredStrategy,
  SCALPING_STRATEGIES,
  ScalpTrade,
} from '../models/trading.models';
import {FirebaseTradingService} from '../services/firebase-trading.service';
import {ScalpingEngineService} from '../services/scalping-engine.service';
import {ActiveTab} from './top-bar';
import {TradingViewChart} from './tradingview-chart';

@Component({
  selector: 'app-dashboard-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, DecimalPipe, ReactiveFormsModule, TradingViewChart],
  template: `
    <div class="space-y-6">
      @if (fb.errorBanner()) {
        <div class="flex items-center justify-between gap-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          <span>{{ fb.errorBanner() }}</span>
          <button
            type="button"
            (click)="fb.errorBanner.set(null)"
            class="font-semibold underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      }

      @if (!fb.isAuthenticated() && fb.authReady()) {
        <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-slate-200 bg-white px-5 py-3.5 text-xs">
          <div class="text-slate-700">
            <strong class="font-semibold text-slate-900">Preview Mode Active:</strong>
            Sign in with Google to save your ₹2,000 capital settings, live trades, and daily P&amp;L securely in Firebase Firestore.
          </div>
          <button
            type="button"
            (click)="fb.signInWithGoogle()"
            class="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <mat-icon class="!text-[15px] !w-3.5 !h-3.5">login</mat-icon>
            <span>Connect Google Account</span>
          </button>
        </div>
      }

      <!-- Hero Automation Control Bar -->
      <section class="rounded-xl border border-slate-200 bg-white p-6">
        <div class="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div class="space-y-2 max-w-2xl">
            <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
              <span class="font-mono tabular-nums font-medium text-slate-700">
                {{ engine.session().weekdayName }} · {{ engine.session().istTime }}
              </span>
              <span aria-hidden="true">·</span>
              <span [class]="engine.session().isOpen ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-medium'">
                {{ engine.session().sessionLabel }}
              </span>
              <span aria-hidden="true">·</span>
              <span
                class="font-semibold"
                [class]="
                  engine.tradingMode() === 'LIVE'
                    ? 'text-red-700'
                    : engine.liveFeedReady()
                      ? 'text-emerald-700'
                      : 'text-amber-700'
                "
              >
                {{
                  engine.tradingMode() === 'LIVE'
                    ? 'LIVE Shoonya Mode'
                    : engine.liveFeedReady()
                      ? 'Paper Mode · Live NSE/BSE Feed'
                      : engine.paperSimulatorActive()
                        ? 'Paper Mode · Offline Simulator'
                        : 'Awaiting Live Market Feed'
                }}
              </span>
              <span aria-hidden="true">·</span>
              <span [class]="engine.activeExpiryMode() ? 'text-emerald-700 font-semibold' : 'text-slate-700 font-medium'">
                {{
                  engine.activeExpiryMode()
                    ? 'Expiry Active: ' + engine.activeExpiryLabel()
                    : 'Top 5 NSE & BSE Profit Picks Mode'
                }}
              </span>
              @for (b of engine.benchmarks(); track b.symbol) {
                <span aria-hidden="true">·</span>
                <span class="font-mono tabular-nums">
                  <strong class="text-slate-800">{{ b.label }}</strong>
                  {{ b.price | number: '1.2-2' }}
                  <span [class]="b.change >= 0 ? 'text-emerald-600' : 'text-red-600'">
                    ({{ b.change >= 0 ? '+' : '' }}{{ b.changePct | number: '1.2-2' }}%)
                  </span>
                </span>
              }
            </div>

            <div class="flex flex-wrap items-center gap-3 pt-1">
              <h1 class="font-display text-2xl md:text-[28px] font-bold tracking-tight text-slate-900">
                One-Click NSE &amp; BSE Scalping Bot
              </h1>

              <!-- Explicit Paper vs Live Mode Selector -->
              <div
                class="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs"
                role="group"
                aria-label="Trading Execution Mode"
              >
                <button
                  type="button"
                  (click)="engine.setTradingMode('PAPER')"
                  class="rounded-md px-3 py-1.5 font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  [class]="
                    engine.tradingMode() === 'PAPER'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  "
                >
                  Paper Mode
                </button>
                <button
                  type="button"
                  (click)="engine.setTradingMode('LIVE')"
                  class="rounded-md px-3 py-1.5 font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  [class]="
                    engine.tradingMode() === 'LIVE'
                      ? 'bg-red-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  "
                >
                  Live Mode (Shoonya)
                </button>
              </div>
            </div>

            <p class="text-sm text-slate-600 leading-relaxed">
              {{ engine.lastBotActionMessage() }}
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              (click)="engine.toggleOneClickAutoBot()"
              class="inline-flex items-center gap-2 rounded-lg px-5 py-3 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              [class]="
                isBotRunning()
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'bg-emerald-600 text-white hover:bg-emerald-700'
              "
            >
              <mat-icon class="!text-[18px] !w-[18px] !h-[18px]">
                {{ isBotRunning() ? 'stop_circle' : 'play_arrow' }}
              </mat-icon>
              <span>{{ isBotRunning() ? 'Stop Auto-Bot' : 'Start Auto-Bot' }}</span>
            </button>

            <button
              type="button"
              (click)="engine.executeBestSetupNow()"
              [disabled]="engine.dailyCapReached() || engine.isExecutingTrade()"
              class="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <mat-icon class="!text-[16px] !w-4 !h-4 text-emerald-700">bolt</mat-icon>
              <span>{{ engine.tradingMode() === 'LIVE' ? 'Execute LIVE 1:2' : 'Execute Paper 1:2' }}</span>
            </button>

            <button
              type="button"
              (click)="engine.refreshMarketFeed()"
              [disabled]="engine.loadingFeed()"
              class="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <mat-icon class="!text-[16px] !w-4 !h-4" [class.animate-spin]="engine.loadingFeed()">refresh</mat-icon>
              <span>Sync Live Feed</span>
            </button>
          </div>
        </div>

        @if (!engine.liveFeedReady()) {
          <div class="mt-4 pt-4 border-t border-slate-100 flex flex-col gap-3 md:flex-row md:items-center md:justify-between rounded-lg bg-amber-50/70 border border-amber-200 px-4 py-3 text-xs">
            <div class="text-amber-900 space-y-0.5">
              <div class="font-semibold">
                Live NSE/BSE &amp; Shoonya Backend Disconnected
              </div>
              <div class="text-[11px] text-amber-800">
                {{
                  engine.feedError() ||
                    'Static hosting does not run Express /api routes or .env secrets. Point Backend URL to your Express server (http://localhost:3000 or Cloud Run).'
                }}
              </div>
            </div>
            <div class="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                (click)="usePresetBackend('http://localhost:3000')"
                class="rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                Connect Local (:3000)
              </button>
              <button
                type="button"
                (click)="usePresetBackend('https://ais-pre-5bw76pi5fb5xluj44ev6cx-556557827372.asia-southeast1.run.app')"
                class="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                Connect Cloud Backend
              </button>
              @if (engine.tradingMode() === 'PAPER' && !engine.paperSimulatorActive()) {
                <button
                  type="button"
                  (click)="engine.enableOfflinePaperSimulator()"
                  class="rounded-lg border border-amber-300 bg-amber-100 px-3 py-1.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-200 cursor-pointer whitespace-nowrap"
                >
                  Use Offline Simulator
                </button>
              }
            </div>
          </div>
        }
      </section>

      <!-- 4-Column KPI Strip -->
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="rounded-xl border border-slate-200 bg-white p-5">
          <div class="text-xs font-medium text-slate-500">Net Today P&amp;L</div>
          <div
            class="mt-1.5 font-mono text-2xl font-bold tabular-nums"
            [class]="engine.netTodayPnl() >= 0 ? 'text-emerald-600' : 'text-red-600'"
          >
            {{ engine.netTodayPnl() >= 0 ? '+' : '' }}₹{{ engine.netTodayPnl() | number: '1.2-2' }}
          </div>
          <div class="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            Total Realized: {{ fb.botConfig().totalRealizedPnl >= 0 ? '+' : '' }}₹{{ fb.botConfig().totalRealizedPnl | number: '1.2-2' }}
          </div>
        </div>

        <div class="rounded-xl border border-slate-200 bg-white p-5">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-medium text-slate-500">
              {{ engine.challengeState().autoCompoundCapital ? 'Compounded Capital' : 'Capital & Buying Power' }}
            </span>
            <button
              type="button"
              (click)="engine.syncCapitalFromBroker()"
              [disabled]="engine.syncingCapital()"
              class="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:underline disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <mat-icon class="!text-[13px] !w-3.5 !h-3.5" [class.animate-spin]="engine.syncingCapital()">sync</mat-icon>
              <span>{{ engine.syncingCapital() ? 'Fetching...' : 'Fetch Broker' }}</span>
            </button>
          </div>
          <div class="mt-1.5 font-mono text-2xl font-bold tabular-nums text-slate-900">
            ₹{{ engine.effectiveCapital() | number: '1.0-0' }}
          </div>
          <div class="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            Base ₹{{ fb.botConfig().capital | number: '1.0-0' }} · {{ fb.botConfig().leverageMode === 'MIS_5X' ? 'MIS 5x Limit' : '1x Cash' }}: ₹{{ engine.buyingPower() | number: '1.0-0' }}
          </div>
          @if (engine.brokerCapitalMessage()) {
            <div class="mt-1 text-[11px] text-slate-600">{{ engine.brokerCapitalMessage() }}</div>
          }
        </div>

        <div class="rounded-xl border border-slate-200 bg-white p-5">
          <div class="text-xs font-medium text-slate-500">Daily Scalp Limit</div>
          <div class="mt-1.5 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {{ engine.todayTradeCount() }} / {{ fb.botConfig().maxDailyTrades }}
          </div>
          <div class="mt-1 text-xs" [class]="engine.dailyCapReached() ? 'text-amber-700 font-semibold' : 'text-slate-500'">
            {{ engine.dailyCapReached() ? 'Daily cap reached · Protected' : (fb.botConfig().maxDailyTrades - engine.todayTradeCount()) + ' scalps remaining today' }}
          </div>
        </div>

        <div class="rounded-xl border border-slate-200 bg-white p-5">
          <div class="text-xs font-medium text-slate-500">Win Rate &amp; Risk Rule</div>
          <div class="mt-1.5 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {{ engine.winRatePct() }}%
          </div>
          <div class="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            Fixed 1:{{ fb.botConfig().riskRewardRatio }} RR · {{ fb.botConfig().riskPerTradePct }}% Risk/Trade
          </div>
        </div>
      </div>

      <!-- 50-Day Small-to-Big Capital Compounding Challenge -->
      @let ch = engine.challengeProgress();
      <section class="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div class="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              <span class="font-mono font-semibold text-emerald-700">
                Day {{ ch.currentDay }} / {{ ch.totalDays }}
              </span>
              <span aria-hidden="true">·</span>
              <span class="font-mono tabular-nums">{{ ch.multiplierLabel }} Capital Growth</span>
              <span aria-hidden="true">·</span>
              <span>Target Rate +{{ ch.dailyCompoundRatePct }}%/day compounded</span>
            </div>
            <h2 class="font-display text-base font-bold text-slate-900 mt-0.5">
              50-Day Small-to-Big Capital Challenge
            </h2>
          </div>

          <div class="flex flex-wrap items-center gap-2 shrink-0">
            <span class="text-[11px] font-medium text-slate-500 mr-1">50-Day Goal:</span>
            <button
              type="button"
              (click)="setChallengeTarget(10000)"
              class="rounded-md px-2.5 py-1 font-mono text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              [class]="
                engine.challengeState().targetCapital === 10000
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              "
            >
              ₹10,000
            </button>
            <button
              type="button"
              (click)="setChallengeTarget(25000)"
              class="rounded-md px-2.5 py-1 font-mono text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              [class]="
                engine.challengeState().targetCapital === 25000
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              "
            >
              ₹25,000
            </button>
            <button
              type="button"
              (click)="setChallengeTarget(50000)"
              class="rounded-md px-2.5 py-1 font-mono text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              [class]="
                engine.challengeState().targetCapital === 50000
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              "
            >
              ₹50,000
            </button>
          </div>
        </div>

        <div class="space-y-1.5">
          <div class="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
            <div
              class="h-full bg-emerald-600 transition-all duration-300"
              [style.width.%]="ch.progressPct"
            ></div>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100 text-xs">
            <div>
              <div class="text-slate-500">Starting Capital</div>
              <div class="font-mono font-semibold tabular-nums text-slate-900">
                ₹{{ ch.startCapital | number: '1.0-0' }}
              </div>
            </div>
            <div>
              <div class="text-slate-500">Current Equity</div>
              <div class="font-mono font-semibold tabular-nums text-slate-900">
                ₹{{ ch.currentEquity | number: '1.2-2' }} ({{ ch.progressPct }}%)
              </div>
            </div>
            <div>
              <div class="text-slate-500">Today Compound Goal</div>
              <div class="font-mono font-semibold tabular-nums text-emerald-700">
                +₹{{ ch.todayMilestoneInr | number: '1.2-2' }}
              </div>
            </div>
            <div>
              <div class="text-slate-500">Today Milestone Status</div>
              <div
                class="font-mono font-semibold tabular-nums"
                [class]="ch.milestoneMetToday ? 'text-emerald-700' : (ch.todayPnl < 0 ? 'text-red-600' : 'text-slate-700')"
              >
                {{ ch.milestoneMetToday ? 'Target Met' : (ch.todayPnl >= 0 ? '+' : '') + '₹' + (ch.todayPnl | number: '1.2-2') }}
              </div>
            </div>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100">
          <button
            type="button"
            (click)="engine.updateChallengeSettings({ autoCompoundCapital: !engine.challengeState().autoCompoundCapital })"
            class="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            [class]="
              engine.challengeState().autoCompoundCapital
                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                : 'border-slate-200 bg-slate-50 text-slate-600'
            "
          >
            <mat-icon class="!text-[15px] !w-3.5 !h-3.5">trending_up</mat-icon>
            <span>Auto-Compound Capital: {{ engine.challengeState().autoCompoundCapital ? 'ON' : 'OFF' }}</span>
          </button>

          <button
            type="button"
            (click)="engine.updateChallengeSettings({ newsAutoTrade: !engine.challengeState().newsAutoTrade })"
            class="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            [class]="
              engine.challengeState().newsAutoTrade
                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                : 'border-slate-200 bg-slate-50 text-slate-600'
            "
          >
            <mat-icon class="!text-[15px] !w-3.5 !h-3.5">newspaper</mat-icon>
            <span>News Catalyst Auto-Trade: {{ engine.challengeState().newsAutoTrade ? 'ON' : 'OFF' }}</span>
          </button>

          <button
            type="button"
            (click)="engine.updateChallengeSettings({ autoEvolveOnSlStreak: !engine.challengeState().autoEvolveOnSlStreak })"
            class="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            [class]="
              engine.challengeState().autoEvolveOnSlStreak
                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                : 'border-slate-200 bg-slate-50 text-slate-600'
            "
          >
            <mat-icon class="!text-[15px] !w-3.5 !h-3.5">auto_awesome</mat-icon>
            <span>Auto-Evolve on SL Streak: {{ engine.challengeState().autoEvolveOnSlStreak ? 'ON' : 'OFF' }}</span>
          </button>
        </div>
      </section>

      <!-- Main Split Workspace -->
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <!-- Left 8 Columns: Pro TradingView Chart, Active Positions, P&L Curve, Market Scanner -->
        <div class="lg:col-span-8 space-y-6">
          <!-- Pro TradingView Broker Chart -->
          @defer (on immediate) {
            <app-tradingview-chart />
          } @placeholder {
            <div class="rounded-xl border border-slate-200 bg-[#0b1120] h-[560px] flex items-center justify-center">
              <span class="font-mono text-xs text-slate-400">Initializing TradingView Chart Terminal...</span>
            </div>
          }

          <!-- Open Positions -->
          <section class="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div class="flex items-center justify-between gap-4">
              <div>
                <h2 class="font-display text-base font-bold text-slate-900">Live Open Positions</h2>
                <p class="text-xs text-slate-500">
                  Auto Stop-Loss and 1:2 Target exit triggers monitor live price ticks every 2 seconds
                </p>
              </div>
              <span class="font-mono text-xs font-semibold tabular-nums text-slate-700">
                {{ engine.openTrades().length }} Active
              </span>
            </div>

            @if (engine.openTrades().length === 0) {
              <div class="border-t border-slate-100 pt-5 pb-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <p class="text-xs text-slate-500">
                  No open position right now. Start Auto-Bot or pick a live NSE/BSE setup below to auto-set SL and 1:2 Target.
                </p>
                <button
                  type="button"
                  (click)="engine.executeBestSetupNow()"
                  [disabled]="engine.dailyCapReached() || engine.isExecutingTrade()"
                  class="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <mat-icon class="!text-[15px] !w-3.5 !h-3.5">bolt</mat-icon>
                  <span>Take Best Setup</span>
                </button>
              </div>
            } @else {
              <div class="divide-y divide-slate-100 border-t border-slate-100">
                @for (trade of engine.openTrades(); track trade.id) {
                  @let ltp = engine.liveTickPrices()[trade.symbol] ?? trade.entryPrice;
                  @let pnl = (trade.side === 'BUY' ? ltp - trade.entryPrice : trade.entryPrice - ltp) * trade.quantity;
                  @let progress = calcTargetProgress(trade, ltp);
                  <div class="py-4 space-y-3">
                    <div class="flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <div class="flex items-center gap-2">
                          <span class="font-display text-sm font-bold text-slate-900">{{ trade.symbol }}</span>
                          <span class="text-xs font-medium text-slate-500">
                            {{ trade.exchange }} · {{ trade.side }} {{ trade.quantity }} qty · {{ trade.strategyName }}
                          </span>
                        </div>
                        <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs tabular-nums text-slate-600">
                          <span>Entry: ₹{{ trade.entryPrice | number: '1.2-2' }}</span>
                          <span>LTP: <strong class="text-slate-900">₹{{ ltp | number: '1.2-2' }}</strong></span>
                          <span class="text-red-600">Auto SL: ₹{{ trade.stopLoss | number: '1.2-2' }}</span>
                          <span class="text-emerald-600">1:2 Target: ₹{{ trade.targetPrice | number: '1.2-2' }}</span>
                        </div>
                      </div>

                      <div class="flex items-center gap-3">
                        <div class="text-right font-mono tabular-nums">
                          <div class="text-sm font-bold" [class]="pnl >= 0 ? 'text-emerald-600' : 'text-red-600'">
                            {{ pnl >= 0 ? '+' : '' }}₹{{ pnl | number: '1.2-2' }}
                          </div>
                          <div class="text-[11px] text-slate-500">
                            Risk ₹{{ trade.riskAmount | number: '1.0-0' }} · Target ₹{{ trade.rewardAmount | number: '1.0-0' }}
                          </div>
                        </div>
                        <button
                          type="button"
                          (click)="engine.selectChartSymbol(trade.symbol)"
                          class="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer whitespace-nowrap inline-flex items-center gap-1"
                        >
                          <mat-icon class="!text-[14px] !w-3.5 !h-3.5 text-emerald-700">candlestick_chart</mat-icon>
                          <span>Chart</span>
                        </button>
                        <button
                          type="button"
                          (click)="engine.manualSquareOff(trade)"
                          class="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                        >
                          Square Off
                        </button>
                      </div>
                    </div>

                    <div class="space-y-1">
                      <div class="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          class="h-full transition-all duration-300"
                          [class]="pnl >= 0 ? 'bg-emerald-600' : 'bg-red-500'"
                          [style.width.%]="progress"
                        ></div>
                      </div>
                      <div class="flex justify-between text-[11px] font-mono tabular-nums text-slate-400">
                        <span>SL ₹{{ trade.stopLoss | number: '1.2-2' }}</span>
                        <span>Entry ₹{{ trade.entryPrice | number: '1.2-2' }}</span>
                        <span>Target ₹{{ trade.targetPrice | number: '1.2-2' }}</span>
                      </div>
                    </div>
                  </div>
                }
              </div>
            }
          </section>

          <!-- Cumulative Equity Curve (SVG) -->
          <section class="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div class="flex items-center justify-between">
              <div>
                <h2 class="font-display text-base font-bold text-slate-900">P&amp;L Performance Curve</h2>
                <p class="text-xs text-slate-500">Cumulative realized equity progression from ₹{{ fb.botConfig().capital | number: '1.0-0' }}</p>
              </div>
              <button
                type="button"
                (click)="navigateTab.emit('ledger')"
                class="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer whitespace-nowrap"
              >
                View Full Ledger
              </button>
            </div>

            @if (equityChart().points.length <= 1) {
              <div class="h-32 flex items-center justify-center border-t border-slate-100 text-xs text-slate-500">
                Complete your first scalp trade to plot the live equity curve.
              </div>
            } @else {
              <div class="pt-2">
                <svg viewBox="0 0 600 140" class="w-full h-36 overflow-visible" aria-label="Equity P&L Chart">
                  <line
                    x1="0"
                    [attr.y1]="equityChart().baselineY"
                    x2="600"
                    [attr.y2]="equityChart().baselineY"
                    stroke="#e2e8f0"
                    stroke-dasharray="4 4"
                    stroke-width="1"
                  />
                  <polyline
                    fill="none"
                    [attr.stroke]="equityChart().isPositive ? '#059669' : '#dc2626'"
                    stroke-width="2.5"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    [attr.points]="equityChart().polyline"
                  />
                  @for (pt of equityChart().dots; track $index) {
                    <circle
                      [attr.cx]="pt.x"
                      [attr.cy]="pt.y"
                      r="3.5"
                      [attr.fill]="pt.pnl >= 0 ? '#059669' : '#dc2626'"
                    />
                  }
                </svg>
                <div class="flex justify-between text-[11px] font-mono tabular-nums text-slate-500 border-t border-slate-100 pt-2">
                  <span>Start: ₹{{ fb.botConfig().capital | number: '1.0-0' }}</span>
                  <span>Current Equity: ₹{{ (fb.botConfig().capital + fb.botConfig().totalRealizedPnl) | number: '1.2-2' }}</span>
                </div>
              </div>
            }
          </section>

          <!-- Live Indian Market News Catalyst Desk -->
          <section class="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div class="px-5 py-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200">
              <div>
                <div class="flex items-center gap-2">
                  <h2 class="font-display text-base font-bold text-slate-900">
                    Indian Market News Catalyst Desk
                  </h2>
                  <span
                    class="font-mono text-[11px] font-semibold"
                    [class]="
                      engine.marketNewsBias() === 'BULLISH'
                        ? 'text-emerald-700'
                        : engine.marketNewsBias() === 'BEARISH'
                          ? 'text-red-600'
                          : 'text-slate-600'
                    "
                  >
                    · Bias: {{ engine.marketNewsBias() }}
                  </span>
                </div>
                <p class="text-xs text-slate-500">
                  Real-time NSE/BSE news sentiment scanner — converts positive &amp; negative breaking news into 1:2 RR scalp setups
                </p>
              </div>

              <button
                type="button"
                (click)="engine.refreshMarketNews()"
                [disabled]="engine.loadingNews()"
                class="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer whitespace-nowrap self-start sm:self-auto"
              >
                <mat-icon class="!text-[15px] !w-3.5 !h-3.5" [class.animate-spin]="engine.loadingNews()">refresh</mat-icon>
                <span>Refresh News</span>
              </button>
            </div>

            <div class="p-5 space-y-4">
              <form [formGroup]="newsForm" (ngSubmit)="analyzeNews(false)" class="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  formControlName="headline"
                  placeholder="Enter breaking news (e.g. BEL wins ₹3,200 Cr Defence order or RBI cuts repo rate)..."
                  class="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none"
                />
                <div class="flex items-center gap-2 shrink-0">
                  <button
                    type="submit"
                    [disabled]="newsForm.invalid || engine.analyzingCustomNews()"
                    class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                  >
                    <mat-icon class="!text-[15px] !w-3.5 !h-3.5">psychology</mat-icon>
                    <span>{{ engine.analyzingCustomNews() ? 'Analyzing...' : 'Analyze' }}</span>
                  </button>
                  <button
                    type="button"
                    (click)="analyzeNews(true)"
                    [disabled]="newsForm.invalid || engine.analyzingCustomNews() || engine.dailyCapReached() || engine.isExecutingTrade()"
                    class="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                  >
                    <mat-icon class="!text-[15px] !w-3.5 !h-3.5">bolt</mat-icon>
                    <span>Analyze &amp; Trade</span>
                  </button>
                </div>
              </form>

              @if (engine.marketNews().length === 0) {
                <div class="border-t border-slate-100 pt-4 text-xs text-slate-500">
                  Fetching latest NSE &amp; BSE market headlines...
                </div>
              } @else {
                <div class="divide-y divide-slate-100 border-t border-slate-100">
                  @for (item of engine.marketNews().slice(0, 5); track item.id) {
                    <div class="py-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div class="space-y-1 min-w-0">
                        <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono">
                          <span
                            class="font-bold"
                            [class]="
                              item.sentiment === 'BULLISH'
                                ? 'text-emerald-700'
                                : item.sentiment === 'BEARISH'
                                  ? 'text-red-600'
                                  : 'text-slate-600'
                            "
                          >
                            {{ item.sentiment }} ({{ item.confidence }}%)
                          </span>
                          <span aria-hidden="true">·</span>
                          <span class="font-semibold text-slate-800">{{ formatSymbols(item.matchedSymbols) }}</span>
                          <span aria-hidden="true">·</span>
                          <span class="text-slate-500">{{ item.source }}</span>
                        </div>
                        <div class="text-xs font-semibold text-slate-900 leading-snug">
                          {{ item.title }}
                        </div>
                        <div class="text-[11px] text-slate-500">
                          {{ item.impactSummary }}
                        </div>
                      </div>

                      <button
                        type="button"
                        (click)="engine.executeNewsCatalystTrade(item)"
                        [disabled]="item.tradeAction === 'HOLD' || engine.dailyCapReached() || engine.isExecutingTrade()"
                        class="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed self-start sm:self-center"
                        [class]="
                          item.sentiment === 'BULLISH'
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                            : item.sentiment === 'BEARISH'
                              ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100'
                              : 'border-slate-200 bg-slate-50 text-slate-500'
                        "
                      >
                        <mat-icon class="!text-[14px] !w-3.5 !h-3.5">bolt</mat-icon>
                        <span>
                          {{
                            item.tradeAction === 'HOLD'
                              ? 'Neutral'
                              : item.tradeAction === 'BUY'
                                ? 'Trade Positive'
                                : 'Trade Negative'
                          }}
                        </span>
                      </button>
                    </div>
                  }
                </div>
              }
            </div>
          </section>

          <!-- Today's Top 5 Profitable NSE & BSE Picks -->
          <section class="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div class="px-5 py-4 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200">
              <div>
                <h2 class="font-display text-base font-bold text-slate-900">
                  Today's Top 5 Profitable NSE &amp; BSE Picks
                </h2>
                <p class="text-xs text-slate-500">
                  Auto-ranked on bot start across 14 NSE &amp; BSE stocks · Filtered for ₹{{ engine.effectiveCapital() | number: '1.0-0' }} capital
                </p>
              </div>
              <span class="font-mono text-[11px] font-semibold text-emerald-700 whitespace-nowrap">
                {{ engine.activeExpiryMode() ? 'Standby (Expiry Mode Active)' : 'Primary Auto-Bot Universe' }}
              </span>
            </div>

            @if (engine.top5EquityPicks().length === 0) {
              <div class="p-5 text-xs text-slate-500">
                {{
                  engine.loadingFeed()
                    ? 'Fetching live NSE & BSE quotes...'
                    : (engine.feedError() || 'Waiting for live NSE & BSE market feed. Hardcoded demo data is disabled.')
                }}
              </div>
            } @else {
              <div class="grid grid-cols-1 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-100">
                @for (pick of engine.top5EquityPicks(); track pick.quote.symbol; let idx = $index) {
                  <div class="p-4 flex flex-col justify-between gap-2.5">
                    <div class="space-y-1">
                      <div class="flex items-center justify-between gap-1 text-[11px] font-mono text-slate-500">
                        <span class="font-semibold text-slate-800">#{{ idx + 1 }} · {{ pick.quote.exchange }}</span>
                        <span [class]="pick.signal.score >= 78 ? 'text-emerald-700 font-semibold' : 'text-slate-600'">
                          {{ pick.signal.score }}/100
                        </span>
                      </div>
                      <button
                        type="button"
                        (click)="engine.selectChartSymbol(pick.quote.symbol)"
                        class="font-display text-xs font-bold text-left truncate hover:text-emerald-700 hover:underline cursor-pointer block w-full"
                        [class]="engine.activeChartSymbol() === pick.quote.symbol ? 'text-emerald-700 underline' : 'text-slate-900'"
                        [title]="'View ' + pick.quote.name + ' on TradingView Chart'"
                      >
                        {{ pick.quote.symbol }}
                      </button>
                      <div class="font-mono text-xs tabular-nums text-slate-700">
                        ₹{{ (engine.liveTickPrices()[pick.quote.symbol] ?? pick.quote.price) | number: '1.2-2' }}
                        <span [class]="pick.quote.change >= 0 ? 'text-emerald-600' : 'text-red-600'">
                          ({{ pick.quote.change >= 0 ? '+' : '' }}{{ pick.quote.changePct | number: '1.2-2' }}%)
                        </span>
                      </div>
                      <div class="text-[11px] text-slate-500 truncate" [title]="pick.signal.strategyName">
                        {{ pick.signal.direction }} · {{ pick.signal.strategyName }}
                      </div>
                    </div>

                    <div class="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                      <span class="font-mono text-[11px] tabular-nums text-slate-600">
                        ₹{{ pick.plan.capitalRequired | number: '1.0-0' }}
                      </span>
                      <button
                        type="button"
                        (click)="engine.executeBestSetupNow(pick.quote.symbol, pick.signal.strategyId)"
                        [disabled]="engine.dailyCapReached() || engine.isExecutingTrade() || !pick.plan.affordableInCapital"
                        class="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <mat-icon class="!text-[12px] !w-3 !h-3 text-emerald-700">bolt</mat-icon>
                        <span>Scalp</span>
                      </button>
                    </div>
                  </div>
                }
              </div>
            }
          </section>

          <!-- Live NSE & BSE 4-Strategy Scanner Table -->
          <section class="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div class="p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200">
              <div>
                <h2 class="font-display text-base font-bold text-slate-900">
                  {{
                    engine.activeExpiryMode()
                      ? 'Expiry Call & Put Scanner (' + engine.activeExpiryLabel() + ')'
                      : 'Top 5 NSE & BSE 4-Strategy Scanner'
                  }}
                </h2>
                <p class="text-xs text-slate-500">
                  {{
                    engine.activeExpiryMode()
                      ? 'Scans Call (CE) & Put (PE) across active expiry indices · Only executes contracts fitting ₹' + (engine.effectiveCapital() | number: '1.0-0') + ' capital'
                      : 'Top 5 daily picks evaluated across VWAP+9EMA, 5m ORB, RSI(7)+BB, and Supertrend+MACD for ₹' + (engine.effectiveCapital() | number: '1.0-0')
                  }}
                </p>
              </div>

              <div class="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 self-start">
                <button
                  type="button"
                  (click)="scannerExchange.set('ALL')"
                  class="rounded-md px-3 py-1 text-xs font-medium transition-colors cursor-pointer"
                  [class]="scannerExchange() === 'ALL' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'"
                >
                  All
                </button>
                <button
                  type="button"
                  (click)="scannerExchange.set('NSE')"
                  class="rounded-md px-3 py-1 text-xs font-medium transition-colors cursor-pointer"
                  [class]="scannerExchange() === 'NSE' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'"
                >
                  NSE
                </button>
                <button
                  type="button"
                  (click)="scannerExchange.set('BSE')"
                  class="rounded-md px-3 py-1 text-xs font-medium transition-colors cursor-pointer"
                  [class]="scannerExchange() === 'BSE' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'"
                >
                  BSE
                </button>
              </div>
            </div>

            @if (engine.loadingFeed() && engine.quotes().length === 0) {
              <div class="p-6 space-y-3">
                <div class="h-10 rounded bg-slate-100"></div>
                <div class="h-10 rounded bg-slate-100"></div>
                <div class="h-10 rounded bg-slate-100"></div>
              </div>
            } @else if (visibleScannerQuotes().length === 0) {
              <div class="p-6 text-xs text-slate-500">
                {{
                  engine.feedError() ||
                    'No live quotes loaded yet. Connect your Express backend or click Sync Live Feed.'
                }}
              </div>
            } @else {
              <div class="overflow-x-auto">
                <table class="w-full text-left border-collapse">
                  <thead>
                    <tr class="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                      <th class="py-2.5 px-4">Symbol</th>
                      <th class="py-2.5 px-4 text-right">LTP</th>
                      <th class="py-2.5 px-4">Best Strategy (of 4)</th>
                      <th class="py-2.5 px-4 text-right">Score</th>
                      <th class="py-2.5 px-4 text-right">Qty / Auto SL / 1:2 Target</th>
                      <th class="py-2.5 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100 text-xs">
                    @for (item of visibleScannerQuotes(); track item.quote.symbol) {
                      <tr class="hover:bg-slate-50/70 transition-colors">
                        <td class="py-3 px-4 whitespace-nowrap">
                          <button
                            type="button"
                            (click)="engine.selectChartSymbol(item.quote.symbol)"
                            class="font-semibold text-left hover:text-emerald-700 hover:underline cursor-pointer"
                            [class]="engine.activeChartSymbol() === item.quote.symbol ? 'text-emerald-700 underline' : 'text-slate-900'"
                          >
                            {{ item.quote.symbol }}
                          </button>
                          <div class="text-[11px] text-slate-500">
                            {{ item.quote.exchange }} · {{ item.quote.sector }}
                            @if (item.quote.optionSide) {
                              <span> · {{ item.quote.optionSide }} · Lot {{ item.quote.lotSize }}</span>
                            }
                          </div>
                        </td>
                        <td class="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                          <div class="font-semibold text-slate-900">
                            ₹{{ (engine.liveTickPrices()[item.quote.symbol] ?? item.quote.price) | number: '1.2-2' }}
                          </div>
                          <div class="text-[11px]" [class]="item.quote.change >= 0 ? 'text-emerald-600' : 'text-red-600'">
                            {{ item.quote.change >= 0 ? '+' : '' }}{{ item.quote.changePct | number: '1.2-2' }}%
                          </div>
                        </td>
                        <td class="py-3 px-4">
                          <div class="font-medium text-slate-900">{{ item.signal.strategyName }}</div>
                          <div class="text-[11px] text-slate-500 truncate max-w-[230px]" [title]="item.signal.reason">
                            {{ item.signal.direction }} · {{ item.signal.reason }}
                          </div>
                        </td>
                        <td class="py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                          <span [class]="item.signal.score >= 78 ? 'text-emerald-700' : 'text-slate-700'">
                            {{ item.signal.score }}/100
                          </span>
                        </td>
                        <td class="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                          <div class="text-slate-800">{{ item.plan.quantity }} qty (₹{{ item.plan.capitalRequired | number: '1.0-0' }})</div>
                          <div class="text-[11px]">
                            <span class="text-red-600">SL ₹{{ item.plan.stopLoss | number: '1.2-2' }}</span>
                            <span class="text-slate-400"> · </span>
                            <span class="text-emerald-600">T ₹{{ item.plan.targetPrice | number: '1.2-2' }}</span>
                          </div>
                          <div
                            class="text-[11px] font-semibold"
                            [class]="item.plan.affordableInCapital ? 'text-emerald-700' : 'text-red-600'"
                          >
                            {{
                              item.plan.affordableInCapital
                                ? 'Fits ₹' + (engine.effectiveCapital() | number: '1.0-0') + ' range'
                                : '1 Lot ₹' + (item.plan.lotCost | number: '1.0-0') + ' exceeds capital'
                            }}
                          </div>
                        </td>
                        <td class="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            (click)="engine.executeBestSetupNow(item.quote.symbol, item.signal.strategyId)"
                            [disabled]="engine.dailyCapReached() || engine.isExecutingTrade() || !item.plan.affordableInCapital"
                            class="inline-flex items-center gap-1 rounded-md border border-emerald-600/30 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                          >
                            <mat-icon class="!text-[14px] !w-3.5 !h-3.5">bolt</mat-icon>
                            <span>{{ item.plan.affordableInCapital ? 'Scalp' : 'Over Cap' }}</span>
                          </button>
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          </section>
        </div>

        <!-- Right 4 Columns: Risk Settings & 4-Strategy Check Panel -->
        <div class="lg:col-span-4 space-y-6">
          <section class="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div>
              <h2 class="font-display text-base font-bold text-slate-900">Risk &amp; Capital Rules</h2>
              <p class="text-xs text-slate-500">Auto Stop-Loss, Target (1:2 RR), and daily trade cap</p>
            </div>

            <form [formGroup]="settingsForm" (ngSubmit)="saveSettings()" class="space-y-3.5 text-xs">
              <div class="grid grid-cols-2 gap-3">
                <label class="block space-y-1">
                  <span class="font-medium text-slate-700">Capital (₹)</span>
                  <input
                    type="number"
                    formControlName="capital"
                    min="500"
                    max="10000000"
                    class="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono tabular-nums text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
                  />
                </label>

                <label class="block space-y-1">
                  <span class="font-medium text-slate-700">Max Trades / Day</span>
                  <input
                    type="number"
                    formControlName="maxDailyTrades"
                    min="1"
                    max="10"
                    class="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono tabular-nums text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
                  />
                </label>
              </div>

              <div class="grid grid-cols-2 gap-3">
                <label class="block space-y-1">
                  <span class="font-medium text-slate-700">Risk / Trade (%)</span>
                  <input
                    type="number"
                    step="0.5"
                    formControlName="riskPerTradePct"
                    min="0.5"
                    max="5"
                    class="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono tabular-nums text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
                  />
                </label>

                <label class="block space-y-1">
                  <span class="font-medium text-slate-700">Risk : Reward</span>
                  <select
                    formControlName="riskRewardRatio"
                    class="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
                  >
                    <option [ngValue]="1.5">1 : 1.5</option>
                    <option [ngValue]="2">1 : 2 (Recommended)</option>
                    <option [ngValue]="2.5">1 : 2.5</option>
                    <option [ngValue]="3">1 : 3</option>
                  </select>
                </label>
              </div>

              <div class="grid grid-cols-2 gap-3">
                <label class="block space-y-1">
                  <span class="font-medium text-slate-700">Exchange Feed</span>
                  <select
                    formControlName="exchangePreference"
                    class="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
                  >
                    <option value="BOTH">NSE + BSE</option>
                    <option value="NSE">NSE Only</option>
                    <option value="BSE">BSE Only</option>
                  </select>
                </label>

                <label class="block space-y-1">
                  <span class="font-medium text-slate-700">Margin Mode</span>
                  <select
                    formControlName="leverageMode"
                    class="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
                  >
                    <option value="MIS_5X">Intraday MIS (5x)</option>
                    <option value="CNC_1X">Cash Delivery (1x)</option>
                  </select>
                </label>
              </div>

              <label class="block space-y-1">
                <span class="font-medium text-slate-700">Strategy Selector</span>
                <select
                  formControlName="preferredStrategy"
                  class="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
                >
                  <option value="AUTO_BEST_4">Auto-Check Best of All 4 Strategies</option>
                  <option value="VWAP_EMA">1. VWAP + 9 EMA Bounce (Best for ₹2k)</option>
                  <option value="ORB_VOLUME">2. 5-Min ORB + Volume Breakout</option>
                  <option value="RSI_BB">3. RSI(7) + Bollinger Squeeze</option>
                  <option value="SUPERTREND_MACD">4. Supertrend + MACD Micro-Trend</option>
                </select>
              </label>

              <label class="block space-y-1">
                <span class="font-medium text-slate-700">Expiry Day Routing</span>
                <select
                  formControlName="expiryRoutingMode"
                  class="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
                >
                  <option value="AUTO_TUE">Auto: Index Expiry (NSE Tue / BSE Thu) &amp; Top-5 Stocks</option>
                  <option value="FORCE_NIFTY_EXPIRY">Force All-4 Expiry Scan (Nifty 50, FinNifty, BankNifty, Sensex)</option>
                  <option value="FORCE_BEST_MARKET">Force Top-5 NSE &amp; BSE Stocks Mode</option>
                </select>
              </label>

              <button
                type="submit"
                [disabled]="settingsForm.invalid || savingSettings()"
                class="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <mat-icon class="!text-[16px] !w-4 !h-4">save</mat-icon>
                <span>{{ savingSettings() ? 'Saving...' : (savedConfirm() ? 'Settings Saved' : 'Save Risk Settings') }}</span>
              </button>
            </form>

            <div class="border-t border-slate-100 pt-4 space-y-3 text-xs">
              <div class="flex items-center justify-between gap-2">
                <span class="font-semibold text-slate-800">Shoonya (Finvasia) API Bridge</span>
                <span
                  class="font-medium"
                  [class]="engine.shoonyaStatus().configured ? 'text-emerald-700' : 'text-amber-700'"
                >
                  {{ engine.shoonyaStatus().configured ? 'Live Ready' : 'Not Connected' }}
                </span>
              </div>
              <p class="text-[11px] text-slate-500 leading-relaxed">
                @if (engine.shoonyaStatus().configured) {
                  <span>Connected to Shoonya User {{ engine.shoonyaStatus().maskedUserId }}. Capital and orders sync via server-side API.</span>
                } @else {
                  <span>Requires an Express backend server running with <code class="font-mono bg-slate-100 px-1 rounded">SHOONYA_*</code> keys in <code class="font-mono bg-slate-100 px-1 rounded">.env</code>.</span>
                }
              </p>

              @if (engine.brokerCapitalMessage()) {
                <div class="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-700 leading-relaxed">
                  {{ engine.brokerCapitalMessage() }}
                </div>
              }

              <form [formGroup]="backendUrlForm" (ngSubmit)="saveBackendUrl()" class="space-y-1.5">
                <label
                  for="backend-server-url-input"
                  class="block text-[11px] font-medium text-slate-600"
                >
                  Backend Server URL (blank = same-origin /api)
                </label>
                <div class="flex items-center gap-2">
                  <input
                    id="backend-server-url-input"
                    type="text"
                    formControlName="url"
                    placeholder="http://localhost:3000"
                    class="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-[11px] text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none"
                  />
                  <button
                    type="submit"
                    class="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                  >
                    Connect
                  </button>
                </div>
              </form>

              <div class="flex flex-wrap items-center gap-4">
                @if (engine.shoonyaStatus().oauthUrl; as oauthUrl) {
                  <a
                    [href]="oauthUrl"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800 transition-colors whitespace-nowrap"
                  >
                    <mat-icon class="!text-[14px] !w-3.5 !h-3.5">login</mat-icon>
                    <span>{{ engine.shoonyaStatus().sessionActive ? 'Reconnect Shoonya OAuth' : 'Shoonya OAuth Login' }}</span>
                  </a>
                }
                <button
                  type="button"
                  (click)="engine.syncCapitalFromBroker()"
                  [disabled]="engine.syncingCapital()"
                  class="text-[11px] font-semibold text-slate-800 hover:underline cursor-pointer"
                >
                  {{ engine.syncingCapital() ? 'Syncing Capital...' : 'Sync Broker Capital' }}
                </button>
                <button
                  type="button"
                  (click)="engine.refreshBrokerStatus()"
                  class="text-[11px] font-semibold text-slate-600 hover:underline cursor-pointer"
                >
                  Check Bridge
                </button>
                <button
                  type="button"
                  (click)="navigateTab.emit('deploy')"
                  class="text-[11px] font-semibold text-emerald-700 hover:underline cursor-pointer"
                >
                  Secrets &amp; Hosting Guide
                </button>
              </div>

              @if (engine.shoonyaStatus().configured) {
                <form [formGroup]="shoonyaOAuthForm" (ngSubmit)="submitShoonyaOAuthCode()" class="space-y-1.5 pt-1">
                  <label
                    for="shoonya-oauth-code-input"
                    class="block text-[11px] font-medium text-slate-600"
                  >
                    Paste Shoonya Redirect URL or <code class="font-mono">?code=...</code> (after OAuth login)
                  </label>
                  <div class="flex items-center gap-2">
                    <input
                      id="shoonya-oauth-code-input"
                      type="text"
                      formControlName="code"
                      placeholder="http://localhost:3000/?code=... or code value"
                      class="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-[11px] text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      [disabled]="shoonyaOAuthForm.invalid || engine.exchangingShoonyaOAuth()"
                      class="rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      {{ engine.exchangingShoonyaOAuth() ? 'Connecting...' : 'Connect OAuth' }}
                    </button>
                  </div>
                </form>
              }
            </div>
          </section>

          <!-- Market Behavior & Self-Evolving Strategy Engine -->
          <section class="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div class="flex items-start justify-between gap-3">
              <div>
                <h2 class="font-display text-base font-bold text-slate-900">
                  Market Behavior &amp; Strategy Evolution
                </h2>
                <p class="text-xs text-slate-500 mt-0.5">
                  Regime: <strong class="font-semibold text-slate-800">{{ engine.marketRegimeLabel() }}</strong>
                </p>
              </div>
              <button
                type="button"
                (click)="engine.evolveAdaptiveStrategy()"
                [disabled]="engine.evolvingStrategy()"
                class="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                <mat-icon class="!text-[14px] !w-3.5 !h-3.5">auto_awesome</mat-icon>
                <span>{{ engine.evolvingStrategy() ? 'Evolving...' : 'Evolve New' }}</span>
              </button>
            </div>

            @if (engine.activeAdaptiveStrategy(); as adaptive) {
              <div class="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-2 text-xs">
                <div class="flex items-center justify-between gap-2">
                  <span class="font-display font-bold text-emerald-900">{{ adaptive.name }}</span>
                  <button
                    type="button"
                    (click)="engine.clearAdaptiveStrategy()"
                    class="text-[11px] font-semibold text-slate-600 hover:text-slate-900 underline cursor-pointer whitespace-nowrap"
                  >
                    Use Standard 4
                  </button>
                </div>
                <p class="text-[11px] text-slate-700 leading-relaxed">{{ adaptive.entryRule }}</p>
                <div class="font-mono text-[11px] tabular-nums text-emerald-800">
                  SL {{ adaptive.slMultiplier }}x · RR 1:{{ adaptive.rrMultiplier }} ·
                  VWAP {{ (adaptive.weights.vwap * 100) | number: '1.0-0' }}% ·
                  ORB {{ (adaptive.weights.orb * 100) | number: '1.0-0' }}% ·
                  RSI {{ (adaptive.weights.rsi * 100) | number: '1.0-0' }}% ·
                  ST {{ (adaptive.weights.supertrend * 100) | number: '1.0-0' }}% ·
                  News {{ (adaptive.weights.news * 100) | number: '1.0-0' }}%
                </div>
              </div>
            } @else {
              <div class="rounded-lg border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-[11px] text-slate-600 leading-relaxed">
                Standard Best-4 strategies active. If any strategy hits 2 consecutive Stop-Losses, the bot automatically builds a new adaptive strategy for <strong class="text-slate-800">{{ engine.marketRegimeLabel() }}</strong>.
              </div>
            }

            @if (engine.lastEvolutionEvent()) {
              <p class="text-[11px] text-emerald-700 leading-snug">{{ engine.lastEvolutionEvent() }}</p>
            }

            @if (engine.strategyHealthList().length > 0) {
              <div class="divide-y divide-slate-100 border-t border-slate-100">
                @for (h of engine.strategyHealthList(); track h.strategyId) {
                  <div class="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div class="min-w-0">
                      <div class="font-semibold text-slate-900 truncate">{{ h.strategyName }}</div>
                      <div class="text-[11px] font-mono tabular-nums text-slate-500">
                        {{ h.tradesCount }} trades · {{ h.winRatePct }}% win
                        @if (h.consecutiveSls > 0) {
                          <span class="text-red-600 font-semibold"> · {{ h.consecutiveSls }} SL streak</span>
                        }
                      </div>
                    </div>
                    @if (h.needsEvolution) {
                      <button
                        type="button"
                        (click)="engine.evolveAdaptiveStrategy(h.strategyId, h.strategyName)"
                        [disabled]="engine.evolvingStrategy()"
                        class="rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Replace
                      </button>
                    } @else {
                      <span
                        class="font-mono text-[11px] font-semibold tabular-nums shrink-0"
                        [class]="h.netPnl >= 0 ? 'text-emerald-700' : 'text-red-600'"
                      >
                        {{ h.netPnl >= 0 ? '+' : '' }}₹{{ h.netPnl | number: '1.0-0' }}
                      </span>
                    }
                  </div>
                }
              </div>
            }
          </section>

          <!-- 4 Strategies Live Check Summary -->
          <section class="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <div class="flex items-center justify-between">
              <h2 class="font-display text-base font-bold text-slate-900">Best 4 Strategies Status</h2>
              <button
                type="button"
                (click)="navigateTab.emit('strategies')"
                class="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
              >
                Details
              </button>
            </div>

            <div class="divide-y divide-slate-100 border-t border-slate-100">
              @for (strat of strategyMeta; track strat.id) {
                @let topMatch = getStrategyTopMatch(strat.id);
                <div class="py-3 flex items-center justify-between gap-3">
                  <div class="min-w-0">
                    <div class="text-xs font-semibold text-slate-900 truncate">
                      {{ strat.rank }}. {{ strat.name }}
                    </div>
                    <div class="text-[11px] text-slate-500 truncate">
                      {{ topMatch ? topMatch.symbol + ' · ' + topMatch.direction : 'Scanning NSE/BSE...' }}
                    </div>
                  </div>
                  <div class="font-mono text-xs font-semibold tabular-nums shrink-0"
                       [class]="(topMatch?.score ?? 0) >= 78 ? 'text-emerald-700' : 'text-slate-600'">
                    {{ topMatch ? topMatch.score + '/100' : '--' }}
                  </div>
                </div>
              }
            </div>
          </section>
        </div>
      </div>
    </div>
  `,
})
export class DashboardView {
  readonly fb = inject(FirebaseTradingService);
  readonly engine = inject(ScalpingEngineService);
  readonly navigateTab = output<ActiveTab>();

  readonly scannerExchange = signal<'ALL' | 'NSE' | 'BSE'>('ALL');
  readonly savingSettings = signal<boolean>(false);
  readonly savedConfirm = signal<boolean>(false);
  readonly strategyMeta = SCALPING_STRATEGIES;

  readonly isBotRunning = computed(
    () => this.fb.botConfig().botConnected && this.fb.botConfig().autoTradeEnabled,
  );

  readonly settingsForm = new FormGroup({
    capital: new FormControl<number>(2000, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(500), Validators.max(10000000)],
    }),
    maxDailyTrades: new FormControl<number>(3, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(1), Validators.max(10)],
    }),
    riskPerTradePct: new FormControl<number>(1.5, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(0.5), Validators.max(5)],
    }),
    riskRewardRatio: new FormControl<number>(2, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(1), Validators.max(5)],
    }),
    exchangePreference: new FormControl<ExchangePreference>('BOTH', {nonNullable: true}),
    leverageMode: new FormControl<LeverageMode>('MIS_5X', {nonNullable: true}),
    preferredStrategy: new FormControl<PreferredStrategy>('AUTO_BEST_4', {nonNullable: true}),
    expiryRoutingMode: new FormControl<ExpiryRoutingMode>('AUTO_TUE', {nonNullable: true}),
  });

  readonly newsForm = new FormGroup({
    headline: new FormControl<string>('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(5), Validators.maxLength(240)],
    }),
  });

  readonly backendUrlForm = new FormGroup({
    url: new FormControl<string>('', {nonNullable: true}),
  });

  readonly shoonyaOAuthForm = new FormGroup({
    code: new FormControl<string>('', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(4)],
    }),
  });

  readonly visibleScannerQuotes = computed(() => {
    const exch = this.scannerExchange();
    return this.engine.rankedSetups().filter((item) => exch === 'ALL' || item.quote.exchange === exch);
  });

  readonly equityChart = computed(() => {
    const closed = [...this.engine.closedTrades()].reverse();
    const points: {x: number; y: number; pnl: number}[] = [{x: 0, y: 0, pnl: 0}];
    let running = 0;
    for (const t of closed) {
      running += t.realizedPnl;
      points.push({x: points.length, y: running, pnl: t.realizedPnl});
    }

    const values = points.map((p) => p.y);
    const minVal = Math.min(0, ...values);
    const maxVal = Math.max(10, ...values);
    const span = Math.max(1, maxVal - minVal);
    const height = 120;
    const width = 580;

    const mapY = (v: number) => 10 + height - ((v - minVal) / span) * height;
    const stepX = points.length > 1 ? width / (points.length - 1) : width;

    const dots = points.map((p, idx) => ({
      x: Number((10 + idx * stepX).toFixed(1)),
      y: Number(mapY(p.y).toFixed(1)),
      pnl: p.pnl,
    }));

    return {
      points,
      dots,
      polyline: dots.map((d) => `${d.x},${d.y}`).join(' '),
      baselineY: Number(mapY(0).toFixed(1)),
      isPositive: running >= 0,
    };
  });

  constructor() {
    effect(() => {
      const cfg = this.fb.botConfig();
      this.settingsForm.patchValue(
        {
          capital: cfg.capital,
          maxDailyTrades: cfg.maxDailyTrades,
          riskPerTradePct: cfg.riskPerTradePct,
          riskRewardRatio: cfg.riskRewardRatio,
          exchangePreference: cfg.exchangePreference,
          leverageMode: cfg.leverageMode,
          preferredStrategy: cfg.preferredStrategy,
          expiryRoutingMode: cfg.expiryRoutingMode,
        },
        {emitEvent: false},
      );
    });
    effect(() => {
      const url = this.engine.backendBaseUrl();
      this.backendUrlForm.patchValue({url}, {emitEvent: false});
    });
  }

  async saveBackendUrl(): Promise<void> {
    await this.engine.setBackendBaseUrl(this.backendUrlForm.controls.url.getRawValue());
  }

  async usePresetBackend(url: string): Promise<void> {
    this.backendUrlForm.patchValue({url}, {emitEvent: false});
    await this.engine.setBackendBaseUrl(url);
  }

  async submitShoonyaOAuthCode(): Promise<void> {
    if (this.shoonyaOAuthForm.invalid) return;
    const raw = this.shoonyaOAuthForm.controls.code.getRawValue();
    await this.engine.exchangeShoonyaOAuthCode(raw);
    this.shoonyaOAuthForm.reset();
  }

  getStrategyTopMatch(strategyId: string): {symbol: string; direction: string; score: number} | null {
    let best: {symbol: string; direction: string; score: number} | null = null;
    for (const q of this.engine.quotes()) {
      const sig = q.signals.find((s) => s.strategyId === strategyId);
      if (sig && (!best || sig.score > best.score)) {
        best = {symbol: q.symbol, direction: sig.direction, score: sig.score};
      }
    }
    return best;
  }

  calcTargetProgress(trade: ScalpTrade, ltp: number): number {
    const totalDist = Math.abs(trade.targetPrice - trade.stopLoss);
    if (totalDist <= 0) return 50;
    const currentDist =
      trade.side === 'BUY' ? ltp - trade.stopLoss : trade.stopLoss - ltp;
    const pct = (currentDist / totalDist) * 100;
    return Math.min(100, Math.max(4, Math.round(pct)));
  }

  async saveSettings(): Promise<void> {
    if (this.settingsForm.invalid) return;
    this.savingSettings.set(true);
    try {
      const raw = this.settingsForm.getRawValue();
      await this.fb.updateBotSettings({
        capital: Number(raw.capital),
        maxDailyTrades: Number(raw.maxDailyTrades),
        riskPerTradePct: Number(raw.riskPerTradePct),
        riskRewardRatio: Number(raw.riskRewardRatio),
        exchangePreference: raw.exchangePreference,
        leverageMode: raw.leverageMode,
        preferredStrategy: raw.preferredStrategy,
        expiryRoutingMode: raw.expiryRoutingMode,
      });
      this.savedConfirm.set(true);
      setTimeout(() => this.savedConfirm.set(false), 2000);
    } finally {
      this.savingSettings.set(false);
    }
  }

  async analyzeNews(executeIfActionable: boolean): Promise<void> {
    if (this.newsForm.invalid) return;
    const headline = this.newsForm.controls.headline.getRawValue();
    await this.engine.submitBreakingNews(headline, executeIfActionable);
    this.newsForm.reset({headline: ''});
  }

  setChallengeTarget(targetCapital: number): void {
    this.engine.updateChallengeSettings({
      startCapital: this.fb.botConfig().capital,
      targetCapital,
    });
  }

  formatSymbols(symbols: string[]): string {
    return symbols.slice(0, 3).join(', ');
  }
}

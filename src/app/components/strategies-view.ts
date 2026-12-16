import {ChangeDetectionStrategy, Component, computed, inject} from '@angular/core';
import {DecimalPipe} from '@angular/common';
import {MatIconModule} from '@angular/material/icon';
import {BaseStrategyId, SCALPING_STRATEGIES, StrategyId} from '../models/trading.models';
import {FirebaseTradingService} from '../services/firebase-trading.service';
import {ScalpingEngineService} from '../services/scalping-engine.service';

@Component({
  selector: 'app-strategies-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, DecimalPipe],
  template: `
    <div class="space-y-8">
      <div class="flex flex-col gap-3 md:flex-row md:items-end md:justify-between border-b border-slate-200 pb-6">
        <div class="max-w-2xl space-y-2">
          <p class="text-xs font-medium text-emerald-700">
            Low-Capital Quantitative Blueprint · ₹2,000 Starting Capital · 1:2 Risk-to-Reward
          </p>
          <h1 class="font-display text-2xl md:text-3xl font-bold tracking-tight text-slate-900">
            Best 4 Scalping Strategies Checked by the Bot
          </h1>
          <p class="text-sm text-slate-600 leading-relaxed">
            Har cycle me bot in chaaron NSE/BSE strategies ko real-time score karta hai aur highest-probability 1:2 Risk-to-Reward setup auto-execute karta hai. Low capital (₹2,000) ke liye #1 VWAP + 9 EMA Momentum Bounce sabse reliable maana jata hai.
          </p>
        </div>

        <button
          type="button"
          (click)="selectAutoAll()"
          class="inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          [class]="
            fb.botConfig().preferredStrategy === 'AUTO_BEST_4'
              ? 'bg-emerald-600 text-white'
              : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
          "
        >
          <mat-icon class="!text-[16px] !w-4 !h-4">auto_awesome_motion</mat-icon>
          <span>
            {{
              fb.botConfig().preferredStrategy === 'AUTO_BEST_4'
                ? 'Auto-Check All 4 Active'
                : 'Enable Auto-Check All 4'
            }}
          </span>
        </button>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
        @for (strat of strategies; track strat.id) {
          @let liveTop = topSignalForStrategy(strat.id);
          @let isSelected = fb.botConfig().preferredStrategy === strat.id;
          <section
            class="rounded-xl border bg-white p-6 flex flex-col justify-between gap-5 transition-colors"
            [class]="
              strat.recommendedForLowCapital
                ? 'border-emerald-300'
                : 'border-slate-200'
            "
          >
            <div class="space-y-4">
              <div class="flex items-start justify-between gap-4">
                <div class="space-y-1">
                  <div class="text-xs font-medium text-slate-500">
                    <span>0{{ strat.rank }}. {{ strat.subtitle }}</span>
                    @if (strat.recommendedForLowCapital) {
                      <span aria-hidden="true"> · </span>
                      <span class="text-emerald-700 font-semibold">Recommended for ₹2,000</span>
                    }
                  </div>
                  <h2 class="font-display text-lg font-bold text-slate-900">
                    {{ strat.name }}
                  </h2>
                </div>

                <button
                  type="button"
                  (click)="pinStrategy(strat.id)"
                  class="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  [class]="
                    isSelected
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  "
                >
                  <mat-icon class="!text-[15px] !w-3.5 !h-3.5">
                    {{ isSelected ? 'check_circle' : 'tune' }}
                  </mat-icon>
                  <span>{{ isSelected ? 'Pinned' : 'Pin Strategy' }}</span>
                </button>
              </div>

              <div class="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>Window: {{ strat.idealWindow }}</span>
                <span aria-hidden="true">·</span>
                <span>{{ strat.winRateProfile }}</span>
              </div>

              <div class="border-t border-slate-100 pt-4 space-y-2.5 text-sm text-slate-700">
                <p><strong class="font-semibold text-slate-900">Entry Trigger:</strong> {{ strat.entryRule }}</p>
                <p><strong class="font-semibold text-slate-900">Auto Stop-Loss:</strong> {{ strat.stopLossRule }}</p>
                <p><strong class="font-semibold text-slate-900">Auto Target (1:2):</strong> {{ strat.targetRule }}</p>
                <p class="text-xs text-slate-600 pt-1">
                  <strong class="font-semibold text-slate-800">Why it works on ₹2,000:</strong> {{ strat.whyLowCapital }}
                </p>
              </div>
            </div>

            <div class="border-t border-slate-100 pt-4 flex items-center justify-between gap-4">
              @if (liveTop) {
                <div class="text-xs space-y-0.5">
                  <div class="text-slate-500">Top Live Scan Match</div>
                  <div class="font-mono tabular-nums font-semibold text-slate-900">
                    {{ liveTop.symbol }} · {{ liveTop.signal.direction }} · Score {{ liveTop.signal.score }}/100 · ₹{{ liveTop.price | number: '1.2-2' }}
                  </div>
                </div>
                <button
                  type="button"
                  (click)="engine.executeBestSetupNow(liveTop.symbol, strat.id)"
                  [disabled]="engine.dailyCapReached() || engine.isExecutingTrade()"
                  class="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <mat-icon class="!text-[15px] !w-3.5 !h-3.5">bolt</mat-icon>
                  <span>Trade Setup</span>
                </button>
              } @else {
                <div class="text-xs text-slate-500">Waiting for NSE/BSE market scan...</div>
              }
            </div>
          </section>
        }
      </div>

      <section class="rounded-xl border border-slate-200 bg-white p-6">
        <h3 class="font-display text-base font-bold text-slate-900 mb-3">
          ₹2,000 Capital Risk &amp; Math Breakdown (Daily 3-Trade Cap)
        </h3>
        <div class="grid grid-cols-1 md:grid-cols-4 gap-6 border-t border-slate-100 pt-4 text-sm">
          <div>
            <div class="text-xs text-slate-500">Allocated Capital</div>
            <div class="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">₹2,000.00</div>
            <div class="text-xs text-slate-500 mt-0.5">Up to ₹10,000 intraday MIS 5x</div>
          </div>
          <div>
            <div class="text-xs text-slate-500">Max Risk / Trade (1.5%)</div>
            <div class="mt-1 font-mono text-lg font-semibold tabular-nums text-red-600">₹30.00</div>
            <div class="text-xs text-slate-500 mt-0.5">Hard auto Stop-Loss enforced</div>
          </div>
          <div>
            <div class="text-xs text-slate-500">Target / Trade (1:2 RR)</div>
            <div class="mt-1 font-mono text-lg font-semibold tabular-nums text-emerald-600">+₹60.00</div>
            <div class="text-xs text-slate-500 mt-0.5">2x reward per winning scalp</div>
          </div>
          <div>
            <div class="text-xs text-slate-500">Daily Breakeven Edge</div>
            <div class="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900">1 Win / 2 Loss</div>
            <div class="text-xs text-slate-500 mt-0.5">Even 33% win rate stays net positive</div>
          </div>
        </div>
      </section>
    </div>
  `,
})
export class StrategiesView {
  readonly fb = inject(FirebaseTradingService);
  readonly engine = inject(ScalpingEngineService);
  readonly strategies = SCALPING_STRATEGIES;

  readonly bestByStrategy = computed(() => {
    const quotes = this.engine.quotes();
    const map = new Map<StrategyId, {symbol: string; price: number; signal: (typeof quotes)[0]['bestSignal']}>();
    for (const q of quotes) {
      for (const s of q.signals) {
        const existing = map.get(s.strategyId);
        if (!existing || s.score > existing.signal.score) {
          map.set(s.strategyId, {symbol: q.symbol, price: q.price, signal: s});
        }
      }
    }
    return map;
  });

  topSignalForStrategy(id: StrategyId) {
    return this.bestByStrategy().get(id) ?? null;
  }

  async pinStrategy(id: BaseStrategyId): Promise<void> {
    await this.fb.updateBotSettings({preferredStrategy: id});
  }

  async selectAutoAll(): Promise<void> {
    await this.fb.updateBotSettings({preferredStrategy: 'AUTO_BEST_4'});
  }
}

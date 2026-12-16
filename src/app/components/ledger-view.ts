import {ChangeDetectionStrategy, Component, computed, inject, signal} from '@angular/core';
import {DecimalPipe} from '@angular/common';
import {FormControl, ReactiveFormsModule} from '@angular/forms';
import {toSignal} from '@angular/core/rxjs-interop';
import {MatIconModule} from '@angular/material/icon';
import {FirebaseTradingService} from '../services/firebase-trading.service';
import {ScalpingEngineService} from '../services/scalping-engine.service';
import {TradeStatus} from '../models/trading.models';

type LedgerFilter = 'ALL' | TradeStatus;

@Component({
  selector: 'app-ledger-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, DecimalPipe, ReactiveFormsModule],
  template: `
    <div class="space-y-6">
      <div class="flex flex-col gap-4 md:flex-row md:items-end md:justify-between border-b border-slate-200 pb-5">
        <div>
          <p class="text-xs font-medium text-slate-500">
            {{ fb.isAuthenticated() ? 'Synced with Firebase Firestore' : 'Local Preview Ledger (Sign in to persist across devices)' }}
          </p>
          <h1 class="font-display text-2xl font-bold tracking-tight text-slate-900 mt-1">
            Scalping Trade Ledger &amp; Audit History
          </h1>
        </div>

        <button
          type="button"
          (click)="exportCsv()"
          [disabled]="filteredTrades().length === 0"
          class="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <mat-icon class="!text-[16px] !w-4 !h-4">download</mat-icon>
          <span>Download CSV</span>
        </button>
      </div>

      <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div class="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            (click)="statusFilter.set('ALL')"
            class="rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
            [class]="statusFilter() === 'ALL' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'"
          >
            All Trades
          </button>
          <button
            type="button"
            (click)="statusFilter.set('OPEN')"
            class="rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
            [class]="statusFilter() === 'OPEN' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'"
          >
            Open
          </button>
          <button
            type="button"
            (click)="statusFilter.set('TARGET_HIT')"
            class="rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
            [class]="statusFilter() === 'TARGET_HIT' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'"
          >
            Target Hit
          </button>
          <button
            type="button"
            (click)="statusFilter.set('SL_HIT')"
            class="rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
            [class]="statusFilter() === 'SL_HIT' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'"
          >
            SL Hit
          </button>
        </div>

        <div class="relative w-full sm:w-64">
          <mat-icon class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 !text-[16px] !w-4 !h-4 text-slate-400">
            search
          </mat-icon>
          <input
            type="text"
            [formControl]="searchControl"
            placeholder="Filter symbol or strategy..."
            class="w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
          />
        </div>
      </div>

      <div class="rounded-xl border border-slate-200 bg-white overflow-hidden">
        @if (fb.loadingData()) {
          <div class="p-8 space-y-3">
            <div class="h-9 w-full rounded bg-slate-100"></div>
            <div class="h-9 w-full rounded bg-slate-100"></div>
            <div class="h-9 w-full rounded bg-slate-100"></div>
          </div>
        } @else if (filteredTrades().length === 0) {
          <div class="p-12 text-center space-y-3">
            <p class="text-sm font-semibold text-slate-900">No scalping trades recorded yet</p>
            <p class="text-xs text-slate-500 max-w-md mx-auto">
              Start the Auto-Bot or trigger a 1:2 RR setup from the Dashboard to log live NSE/BSE trades here.
            </p>
            <button
              type="button"
              (click)="engine.executeBestSetupNow()"
              [disabled]="engine.dailyCapReached() || engine.isExecutingTrade()"
              class="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-45 cursor-pointer"
            >
              <mat-icon class="!text-[16px] !w-4 !h-4">bolt</mat-icon>
              <span>Execute First Scalp</span>
            </button>
          </div>
        } @else {
          <div class="overflow-x-auto">
            <table class="w-full text-left border-collapse">
              <thead>
                <tr class="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th class="py-3 px-4">Date</th>
                  <th class="py-3 px-4">Instrument</th>
                  <th class="py-3 px-4">Strategy</th>
                  <th class="py-3 px-4 text-right">Qty</th>
                  <th class="py-3 px-4 text-right">Entry</th>
                  <th class="py-3 px-4 text-right">SL / Target</th>
                  <th class="py-3 px-4 text-right">Exit / LTP</th>
                  <th class="py-3 px-4 text-right">P&amp;L (INR)</th>
                  <th class="py-3 px-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-100 text-xs">
                @for (t of filteredTrades(); track t.id) {
                  @let liveLtp = engine.liveTickPrices()[t.symbol] ?? t.entryPrice;
                  @let currentPnl =
                    t.status === 'OPEN'
                      ? (t.side === 'BUY' ? liveLtp - t.entryPrice : t.entryPrice - liveLtp) * t.quantity
                      : t.realizedPnl;
                  <tr class="hover:bg-slate-50/70 transition-colors">
                    <td class="py-3 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">{{ t.tradeDate }}</td>
                    <td class="py-3 px-4 whitespace-nowrap">
                      <div class="font-semibold text-slate-900">{{ t.symbol }}</div>
                      <div class="text-[11px] text-slate-500">{{ t.exchange }} · {{ t.side }}</div>
                    </td>
                    <td class="py-3 px-4 text-slate-700 whitespace-nowrap">{{ t.strategyName }}</td>
                    <td class="py-3 px-4 text-right font-mono tabular-nums text-slate-900">{{ t.quantity }}</td>
                    <td class="py-3 px-4 text-right font-mono tabular-nums text-slate-900">₹{{ t.entryPrice | number: '1.2-2' }}</td>
                    <td class="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      <span class="text-red-600">₹{{ t.stopLoss | number: '1.2-2' }}</span>
                      <span class="text-slate-400"> / </span>
                      <span class="text-emerald-600">₹{{ t.targetPrice | number: '1.2-2' }}</span>
                    </td>
                    <td class="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                      ₹{{ (t.status === 'OPEN' ? liveLtp : t.exitPrice) | number: '1.2-2' }}
                    </td>
                    <td
                      class="py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap"
                      [class]="currentPnl >= 0 ? 'text-emerald-600' : 'text-red-600'"
                    >
                      {{ currentPnl >= 0 ? '+' : '' }}₹{{ currentPnl | number: '1.2-2' }}
                    </td>
                    <td class="py-3 px-4 text-right whitespace-nowrap">
                      @if (t.status === 'OPEN') {
                        <button
                          type="button"
                          (click)="engine.manualSquareOff(t)"
                          class="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                        >
                          Square Off
                        </button>
                      } @else {
                        <span
                          class="font-medium"
                          [class]="
                            t.status === 'TARGET_HIT'
                              ? 'text-emerald-700'
                              : t.status === 'SL_HIT'
                                ? 'text-red-600'
                                : 'text-slate-600'
                          "
                        >
                          {{ formatStatus(t.status) }}
                        </span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </div>
    </div>
  `,
})
export class LedgerView {
  readonly fb = inject(FirebaseTradingService);
  readonly engine = inject(ScalpingEngineService);

  readonly statusFilter = signal<LedgerFilter>('ALL');
  readonly searchControl = new FormControl<string>('', {nonNullable: true});
  readonly searchTerm = toSignal(this.searchControl.valueChanges, {initialValue: ''});

  readonly filteredTrades = computed(() => {
    const filter = this.statusFilter();
    const q = this.searchTerm().trim().toLowerCase();
    return this.fb.trades().filter((t) => {
      if (filter !== 'ALL' && t.status !== filter) return false;
      if (q && !t.symbol.toLowerCase().includes(q) && !t.strategyName.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  });

  formatStatus(status: TradeStatus): string {
    switch (status) {
      case 'TARGET_HIT':
        return 'Target Hit (1:2)';
      case 'SL_HIT':
        return 'Stop-Loss Hit';
      case 'CLOSED_MANUAL':
        return 'Squared Off';
      default:
        return 'Open';
    }
  }

  exportCsv(): void {
    const rows = this.filteredTrades();
    if (rows.length === 0) return;
    const header = [
      'Date',
      'Symbol',
      'Exchange',
      'Strategy',
      'Side',
      'Qty',
      'Entry',
      'StopLoss',
      'Target',
      'Exit',
      'RealizedPnL',
      'Status',
    ];
    const csvLines = [
      header.join(','),
      ...rows.map((r) =>
        [
          r.tradeDate,
          r.symbol,
          r.exchange,
          `"${r.strategyName}"`,
          r.side,
          r.quantity,
          r.entryPrice,
          r.stopLoss,
          r.targetPrice,
          r.exitPrice,
          r.realizedPnl,
          r.status,
        ].join(','),
      ),
    ];
    const blob = new Blob([csvLines.join('\n')], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `bharatscalp-trades-${this.engine.session().tradeDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }
}

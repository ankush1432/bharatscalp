import {ChangeDetectionStrategy, Component, inject, input, output} from '@angular/core';
import {MatIconModule} from '@angular/material/icon';
import {FirebaseTradingService} from '../services/firebase-trading.service';

export type ActiveTab = 'dashboard' | 'strategies' | 'ledger' | 'deploy';

@Component({
  selector: 'app-top-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule],
  template: `
    <header class="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div class="mx-auto flex max-w-[1360px] items-center justify-between gap-8 px-6 py-3.5">
        <a
          href="#dashboard"
          (click)="onSelect($event, 'dashboard')"
          class="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded"
        >
          BharatScalp
        </a>

        <nav class="hidden md:flex items-center gap-7 text-sm font-medium">
          <button
            type="button"
            (click)="tabChange.emit('dashboard')"
            class="py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 cursor-pointer"
            [class]="
              activeTab() === 'dashboard'
                ? 'border-emerald-600 text-slate-900 font-semibold'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            "
          >
            Dashboard
          </button>
          <button
            type="button"
            (click)="tabChange.emit('strategies')"
            class="py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 cursor-pointer"
            [class]="
              activeTab() === 'strategies'
                ? 'border-emerald-600 text-slate-900 font-semibold'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            "
          >
            Strategies
          </button>
          <button
            type="button"
            (click)="tabChange.emit('ledger')"
            class="py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 cursor-pointer"
            [class]="
              activeTab() === 'ledger'
                ? 'border-emerald-600 text-slate-900 font-semibold'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            "
          >
            Trade Ledger
          </button>
          <button
            type="button"
            (click)="tabChange.emit('deploy')"
            class="py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 cursor-pointer"
            [class]="
              activeTab() === 'deploy'
                ? 'border-emerald-600 text-slate-900 font-semibold'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            "
          >
            Deploy Guide
          </button>
        </nav>

        <div class="flex items-center shrink-0">
          @if (fb.isAuthenticated()) {
            <button
              type="button"
              (click)="fb.logOut()"
              class="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <mat-icon class="!text-[16px] !w-4 !h-4 text-emerald-700">verified_user</mat-icon>
              <span>Sign Out ({{ fb.botConfig().displayName }})</span>
            </button>
          } @else {
            <button
              type="button"
              (click)="fb.signInWithGoogle()"
              class="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <mat-icon class="!text-[16px] !w-4 !h-4">login</mat-icon>
              <span>Sign In with Google</span>
            </button>
          }
        </div>
      </div>

      <div class="flex md:hidden items-center justify-around border-t border-slate-100 px-3 py-2 text-xs font-medium">
        <button
          type="button"
          (click)="tabChange.emit('dashboard')"
          class="px-2 py-1.5 whitespace-nowrap cursor-pointer"
          [class]="activeTab() === 'dashboard' ? 'text-emerald-700 font-semibold' : 'text-slate-600'"
        >
          Dashboard
        </button>
        <button
          type="button"
          (click)="tabChange.emit('strategies')"
          class="px-2 py-1.5 whitespace-nowrap cursor-pointer"
          [class]="activeTab() === 'strategies' ? 'text-emerald-700 font-semibold' : 'text-slate-600'"
        >
          Strategies
        </button>
        <button
          type="button"
          (click)="tabChange.emit('ledger')"
          class="px-2 py-1.5 whitespace-nowrap cursor-pointer"
          [class]="activeTab() === 'ledger' ? 'text-emerald-700 font-semibold' : 'text-slate-600'"
        >
          Ledger
        </button>
        <button
          type="button"
          (click)="tabChange.emit('deploy')"
          class="px-2 py-1.5 whitespace-nowrap cursor-pointer"
          [class]="activeTab() === 'deploy' ? 'text-emerald-700 font-semibold' : 'text-slate-600'"
        >
          Deploy
        </button>
      </div>
    </header>
  `,
})
export class TopBar {
  readonly fb = inject(FirebaseTradingService);
  readonly activeTab = input.required<ActiveTab>();
  readonly tabChange = output<ActiveTab>();

  onSelect(event: Event, tab: ActiveTab): void {
    event.preventDefault();
    this.tabChange.emit(tab);
  }
}

import {ChangeDetectionStrategy, Component, signal} from '@angular/core';
import {TopBar, ActiveTab} from './components/top-bar';
import {DashboardView} from './components/dashboard-view';
import {StrategiesView} from './components/strategies-view';
import {LedgerView} from './components/ledger-view';
import {DeployGuideView} from './components/deploy-guide-view';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TopBar, DashboardView, StrategiesView, LedgerView, DeployGuideView],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  readonly activeTab = signal<ActiveTab>('dashboard');
}

import {ChangeDetectionStrategy, Component, signal} from '@angular/core';
import {MatIconModule} from '@angular/material/icon';

interface DeployStep {
  number: string;
  title: string;
  summary: string;
  command: string;
}

@Component({
  selector: 'app-deploy-guide-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule],
  template: `
    <div class="space-y-8 max-w-4xl">
      <div class="border-b border-slate-200 pb-6 space-y-2">
        <p class="text-xs font-medium text-emerald-700">
          Firebase Project: macro-coder-mv85f · Shoonya API &amp; GitHub CI/CD Ready
        </p>
        <h1 class="font-display text-2xl md:text-3xl font-bold tracking-tight text-slate-900">
          Shoonya API Setup &amp; Step-by-Step Firebase Hosting Guide
        </h1>
        <p class="text-sm text-slate-600 leading-relaxed">
          Shoonya (Finvasia) API keys hamesha server-side environment variables me rakhi jaati hain (kabhi browser/frontend me nahi), aur Google Login aapke personal Firestore trades &amp; P&amp;L database ko dusre users se lock aur isolate karne ke liye zaroori hai.
        </p>
      </div>

      <!-- Shoonya Broker Credentials Section -->
      <section class="rounded-xl border border-emerald-200 bg-white p-6 space-y-4">
        <div class="flex items-start justify-between gap-4">
          <div>
            <div class="text-xs font-medium text-emerald-700">Broker Integration · ₹0 Brokerage</div>
            <h2 class="font-display text-lg font-bold text-slate-900 mt-0.5">
              Where to Insert Shoonya (Finvasia) API Credentials
            </h2>
          </div>
          <button
            type="button"
            (click)="copyCommand('shoonya', shoonyaEnvSnippet)"
            class="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <mat-icon class="!text-[15px] !w-3.5 !h-3.5">
              {{ copiedStep() === 'shoonya' ? 'check' : 'content_copy' }}
            </mat-icon>
            <span>{{ copiedStep() === 'shoonya' ? 'Copied' : 'Copy Env Keys' }}</span>
          </button>
        </div>

        <p class="text-sm text-slate-600 leading-relaxed">
          AI Studio ke <strong>Settings → Secrets</strong> panel (ya apni local <code class="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">.env</code> / Cloud Run server environment) me ye 6 variables add karein. Backend (<code class="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">src/server.ts</code>) automatically inhe SHA-256 hash karke Shoonya Noren API se connect karega:
        </p>

        <pre class="overflow-x-auto rounded-lg bg-slate-900 p-4 font-mono text-xs text-slate-100 leading-relaxed"><code>{{ shoonyaEnvSnippet }}</code></pre>

        <div class="text-xs text-slate-500">
          Note: Shoonya login ke liye Google Login se app me signed-in hona zaroori hai taaki sirf aap hi apne server route (<code class="font-mono">/api/broker/shoonya/order</code>) par order bhej sakein.
        </div>
      </section>

      <!-- Step-by-Step Firebase Hosting -->
      <div class="space-y-4">
        @for (step of steps; track step.number) {
          <section class="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
            <div class="flex items-start justify-between gap-4">
              <div>
                <div class="text-xs font-medium text-slate-500">Step {{ step.number }}</div>
                <h2 class="font-display text-base font-bold text-slate-900 mt-0.5">{{ step.title }}</h2>
              </div>
              <button
                type="button"
                (click)="copyCommand(step.number, step.command)"
                class="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <mat-icon class="!text-[15px] !w-3.5 !h-3.5">
                  {{ copiedStep() === step.number ? 'check' : 'content_copy' }}
                </mat-icon>
                <span>{{ copiedStep() === step.number ? 'Copied' : 'Copy' }}</span>
              </button>
            </div>
            <p class="text-sm text-slate-600 leading-relaxed">{{ step.summary }}</p>
            <pre class="overflow-x-auto rounded-lg bg-slate-900 p-4 font-mono text-xs text-slate-100 leading-relaxed"><code>{{ step.command }}</code></pre>
          </section>
        }
      </div>
    </div>
  `,
})
export class DeployGuideView {
  readonly copiedStep = signal<string | null>(null);

  readonly shoonyaEnvSnippet = [
    'SHOONYA_USER_ID=FA123456',
    'SHOONYA_PASSWORD=your_shoonya_password',
    'SHOONYA_TOTP_OR_DOB=your_totp_or_dob',
    'SHOONYA_VENDOR_CODE=FA123456_U',
    'SHOONYA_API_KEY=your_shoonya_api_secret_key',
    'SHOONYA_IMEI=abc1234',
  ].join('\n');

  readonly steps: DeployStep[] = [
    {
      number: '01',
      title: 'Node.js & Firebase CLI Install Karein',
      summary:
        'Apne computer/terminal me Firebase CLI install karein aur usi Google account se login karein jisme aapka project (macro-coder-mv85f) bana hai.',
      command: 'npm install -g firebase-tools\nfirebase login',
    },
    {
      number: '02',
      title: 'Code Build Karein (Angular Production Bundle)',
      summary:
        'Project folder ke andar dependencies install karke production build banayein. Yeh dist/app/browser folder generate karega.',
      command: 'npm install\nnpm run build',
    },
    {
      number: '03',
      title: 'Firebase Hosting par Live Deploy Karein',
      summary:
        'firebase.json aur .firebaserc pehle se ready hain. Sirf ye command chalate hi app https://macro-coder-mv85f.web.app par live ho jayegi:',
      command: 'firebase deploy --only hosting,firestore:rules --project macro-coder-mv85f',
    },
    {
      number: '04',
      title: 'GitHub Push se Automatic Deploy Setup Karein',
      summary:
        'Ek baar ye command chalayein aur code ko GitHub main branch par push karein. Uske baad har git push par GitHub Actions khud build aur deploy karega:',
      command:
        'firebase init hosting:github --project macro-coder-mv85f\ngit add .\ngit commit -m "Deploy BharatScalp"\ngit push -u origin main',
    },
    {
      number: '05',
      title: 'Google Login Domain Whitelist Karein',
      summary:
        'Firebase Console -> Authentication -> Settings -> Authorized domains me check karein ki macro-coder-mv85f.web.app added hai taaki live URL par Google Login kaam kare.',
      command: 'https://console.firebase.google.com/project/macro-coder-mv85f/authentication/settings',
    },
  ];

  copyCommand(stepNumber: string, text: string): void {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(text);
      this.copiedStep.set(stepNumber);
      setTimeout(() => {
        if (this.copiedStep() === stepNumber) {
          this.copiedStep.set(null);
        }
      }, 2000);
    }
  }
}

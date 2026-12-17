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
          Firebase Project: bharatscalp-live · Shoonya API &amp; GitHub CI/CD Ready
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

        <div class="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 space-y-1.5 leading-relaxed">
          <div>
            <strong>Shoonya Portal me IP Address &amp; URL kya daalein?</strong> Firebase Hosting (<code class="font-mono">bharatscalp-live.web.app</code>) sirf static frontend hai — iska koi fixed API IP nahi hota. Shoonya me uss <strong>backend server ka public IPv4</strong> whitelist karna hota hai jahan <code class="font-mono">src/server.ts</code> chal raha ho:
          </div>
          <div>
            • <strong>Local Mac (<code class="font-mono">localhost:3000</code>):</strong> Terminal me <code class="font-mono">curl -4 ifconfig.me</code> run karein aur jo public IPv4 mile woh Shoonya Primary IP me daalein (URL: <code class="font-mono">http://localhost:3000</code> ya <code class="font-mono">https://bharatscalp-live.web.app</code>).
          </div>
          <div>
            • <strong>24/7 Cloud Hosting:</strong> Backend ko Static IPv4 wale VPS ya Google Cloud Run + Cloud NAT Static IP par host karke uska IPv4 whitelist karein.
          </div>
          <div>
            • <strong>Client ID vs User ID (OAuth):</strong> Agar Shoonya PRISM ne aapko <code class="font-mono">Client ID = FA12345_U</code> aur <code class="font-mono">Secret Code</code> diya hai, toh sirf <code class="font-mono">SHOONYA_CLIENT_ID=FA12345_U</code> aur <code class="font-mono">SHOONYA_API_KEY=Secret_Code</code> kaafi hain — fir Dashboard me <strong>Shoonya OAuth Login</strong> button se daily token generate karein (Redirect URL: <code class="font-mono">http://localhost:3000/api/broker/shoonya/oauth/callback</code> ya <code class="font-mono">http://localhost:3000</code>).
          </div>
        </div>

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
    'SHOONYA_USER_ID=FA12345',
    'SHOONYA_CLIENT_ID=FA12345_U',
    'SHOONYA_API_KEY=your_shoonya_secret_code',
    '# Optional (only if using legacy QuickAuth instead of OAuth):',
    '# SHOONYA_PASSWORD=your_shoonya_password',
    '# SHOONYA_TOTP_OR_DOB=your_totp_or_dob',
  ].join('\n');

  readonly steps: DeployStep[] = [
    {
      number: '01',
      title: 'Node.js 22+ & Firebase CLI Install Karein',
      summary:
        'Firebase CLI v16+ ke liye Node.js >=22.0.0 zaroori hai. Apne computer/terminal me Firebase CLI install karein aur bharatscalp-live account se login karein.',
      command: 'node -v   # >= v22.0.0\nnpm install -g firebase-tools\nfirebase login',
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
        'firebase.json aur .firebaserc pehle se ready hain. Sirf ye command chalate hi app https://bharatscalp-live.web.app par live ho jayegi:',
      command: 'firebase deploy --only hosting,firestore:rules --project bharatscalp-live',
    },
    {
      number: '04',
      title: 'GitHub Push se Automatic Deploy (Node 22 Set Karein)',
      summary:
        '.github/workflows/firebase-hosting-*.yml me actions/setup-node@v4 ke saath node-version: "22" zaroor set karein taaki Firebase CLI v16 Node 20 par fail na ho:',
      command:
        'uses: actions/setup-node@v4\nwith:\n  node-version: "22"',
    },
    {
      number: '05',
      title: 'Google Login Domain Whitelist Karein',
      summary:
        'Firebase Console -> Authentication -> Settings -> Authorized domains me check karein ki bharatscalp-live.web.app added hai taaki live URL par Google Login kaam kare.',
      command: 'https://console.firebase.google.com/project/bharatscalp-live/authentication/settings',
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

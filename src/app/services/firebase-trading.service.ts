import {computed, DestroyRef, inject, Injectable, PLATFORM_ID, signal} from '@angular/core';
import {isPlatformBrowser} from '@angular/common';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testConnection,
} from '../firebase/firebase';
import {ScalpTrade, TradeStatus, UserBotConfig} from '../models/trading.models';

const DEFAULT_BOT_CONFIG: Omit<UserBotConfig, 'uid' | 'displayName'> = {
  capital: 2000,
  maxDailyTrades: 3,
  riskRewardRatio: 2,
  riskPerTradePct: 1.5,
  exchangePreference: 'BOTH',
  leverageMode: 'MIS_5X',
  botConnected: false,
  autoTradeEnabled: false,
  preferredStrategy: 'AUTO_BEST_4',
  expiryRoutingMode: 'AUTO_TUE',
  totalRealizedPnl: 0,
};

@Injectable({providedIn: 'root'})
export class FirebaseTradingService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly destroyRef = inject(DestroyRef);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  readonly user = signal<User | null>(null);
  readonly authReady = signal<boolean>(false);
  readonly firestoreOnline = signal<boolean>(true);
  readonly loadingData = signal<boolean>(false);
  readonly errorBanner = signal<string | null>(null);

  readonly botConfig = signal<UserBotConfig>({
    uid: 'guest_preview',
    displayName: 'Guest Trader',
    ...DEFAULT_BOT_CONFIG,
  });

  readonly trades = signal<ScalpTrade[]>([]);

  readonly isAuthenticated = computed(() => this.user() !== null);

  private authUnsub: Unsubscribe | null = null;
  private tradesUnsub: Unsubscribe | null = null;

  constructor() {
    if (this.isBrowser) {
      testConnection().then((ok) => this.firestoreOnline.set(ok));
      void getRedirectResult(auth).catch(() => {
        // Ignore empty or cancelled redirect state
      });
      this.authUnsub = onAuthStateChanged(auth, async (firebaseUser) => {
        this.user.set(firebaseUser);
        this.authReady.set(true);
        this.cleanupTradesListener();

        if (firebaseUser) {
          await this.loadOrInitUserConfig(firebaseUser);
          this.subscribeToTrades(firebaseUser.uid);
        } else {
          this.botConfig.set({
            uid: 'guest_preview',
            displayName: 'Guest Trader',
            ...DEFAULT_BOT_CONFIG,
          });
          this.trades.set([]);
        }
      });

      this.destroyRef.onDestroy(() => {
        this.authUnsub?.();
        this.cleanupTradesListener();
      });
    } else {
      this.authReady.set(true);
    }
  }

  private cleanupTradesListener(): void {
    if (this.tradesUnsub) {
      this.tradesUnsub();
      this.tradesUnsub = null;
    }
  }

  async signInWithGoogle(): Promise<void> {
    if (!this.isBrowser) return;
    this.errorBanner.set(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const code =
        error && typeof error === 'object' && 'code' in error
          ? String((error as {code?: unknown}).code)
          : '';
      if (code === 'auth/popup-blocked') {
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      this.errorBanner.set(
        error instanceof Error ? error.message : 'Google sign-in could not be completed.',
      );
    }
  }

  async logOut(): Promise<void> {
    if (!this.isBrowser) return;
    this.errorBanner.set(null);
    try {
      await signOut(auth);
    } catch (error) {
      this.errorBanner.set(error instanceof Error ? error.message : 'Sign-out failed.');
    }
  }

  async getIdToken(): Promise<string | null> {
    const currentUser = this.user();
    if (!currentUser) return null;
    try {
      return await currentUser.getIdToken();
    } catch {
      return null;
    }
  }

  private sanitizeDisplayName(name: string | null | undefined): string {
    const trimmed = (name ?? 'Trader').trim();
    return trimmed.length > 0 ? trimmed.slice(0, 80) : 'Trader';
  }

  private clampConfig(cfg: UserBotConfig): UserBotConfig {
    return {
      ...cfg,
      displayName: this.sanitizeDisplayName(cfg.displayName),
      capital: Math.min(10000000, Math.max(500, Math.round(cfg.capital))),
      maxDailyTrades: Math.min(10, Math.max(1, Math.round(cfg.maxDailyTrades))),
      riskRewardRatio: Math.min(5, Math.max(1, Number(cfg.riskRewardRatio.toFixed(1)))),
      riskPerTradePct: Math.min(5, Math.max(0.5, Number(cfg.riskPerTradePct.toFixed(1)))),
      expiryRoutingMode: cfg.expiryRoutingMode ?? 'AUTO_TUE',
    };
  }

  private async loadOrInitUserConfig(firebaseUser: User): Promise<void> {
    this.loadingData.set(true);
    const path = `users/${firebaseUser.uid}`;
    const docRef = doc(db, 'users', firebaseUser.uid);

    try {
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        const data = snap.data() as UserBotConfig;
        this.botConfig.set(this.clampConfig(data));
      } else {
        const initial: UserBotConfig = {
          uid: firebaseUser.uid,
          displayName: this.sanitizeDisplayName(firebaseUser.displayName),
          ...DEFAULT_BOT_CONFIG,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        try {
          await setDoc(docRef, initial);
          this.botConfig.set({
            ...initial,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          });
        } catch (writeErr) {
          handleFirestoreError(writeErr, OperationType.CREATE, path);
        }
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('{')) {
        this.errorBanner.set('Firestore permission issue while loading profile.');
      } else {
        handleFirestoreError(err, OperationType.GET, path);
      }
    } finally {
      this.loadingData.set(false);
    }
  }

  private subscribeToTrades(uid: string): void {
    const path = `users/${uid}/trades`;
    const q = query(
      collection(db, 'users', uid, 'trades'),
      where('ownerId', '==', uid),
      limit(100),
    );

    this.tradesUnsub = onSnapshot(
      q,
      (snapshot) => {
        const toMillis = (ts: unknown): number => {
          if (!ts) return 0;
          if (typeof ts === 'object' && 'seconds' in ts && typeof (ts as {seconds: unknown}).seconds === 'number') {
            return (ts as {seconds: number}).seconds * 1000;
          }
          if (ts instanceof Date) return ts.getTime();
          if (typeof ts === 'string' || typeof ts === 'number') {
            const parsed = new Date(ts).getTime();
            return Number.isFinite(parsed) ? parsed : 0;
          }
          return 0;
        };

        const items: ScalpTrade[] = snapshot.docs
          .map((d) => {
            const data = d.data() as Omit<ScalpTrade, 'id'>;
            return {
              id: d.id,
              ...data,
            };
          })
          .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));

        this.trades.set(items);
        if (this.errorBanner() === 'Unable to sync live trades from Firestore.') {
          this.errorBanner.set(null);
        }
      },
      (error) => {
        this.errorBanner.set('Unable to sync live trades from Firestore.');
        handleFirestoreError(error, OperationType.LIST, path);
      },
    );
  }

  async updateBotSettings(patch: Partial<UserBotConfig>): Promise<void> {
    const merged = this.clampConfig({
      ...this.botConfig(),
      ...patch,
    });
    this.botConfig.set(merged);

    const currentUser = this.user();
    if (!currentUser) return;

    const path = `users/${currentUser.uid}`;
    const docRef = doc(db, 'users', currentUser.uid);
    try {
      await updateDoc(docRef, {
        displayName: merged.displayName,
        capital: merged.capital,
        maxDailyTrades: merged.maxDailyTrades,
        riskRewardRatio: merged.riskRewardRatio,
        riskPerTradePct: merged.riskPerTradePct,
        exchangePreference: merged.exchangePreference,
        leverageMode: merged.leverageMode,
        botConnected: merged.botConnected,
        autoTradeEnabled: merged.autoTradeEnabled,
        preferredStrategy: merged.preferredStrategy,
        expiryRoutingMode: merged.expiryRoutingMode,
        totalRealizedPnl: Number(merged.totalRealizedPnl.toFixed(2)),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      this.errorBanner.set('Could not save settings to Firestore.');
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  async createTrade(tradeInput: Omit<ScalpTrade, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>): Promise<ScalpTrade> {
    const currentUser = this.user();
    const safeSymbol = tradeInput.symbol
      .toUpperCase()
      .replace(/[^A-Z0-9._\-&]/g, '')
      .slice(0, 24);
    const safeStrategyName = tradeInput.strategyName.trim().slice(0, 60);

    if (!currentUser) {
      const localTrade: ScalpTrade = {
        ...tradeInput,
        id: `local_${Date.now()}`,
        ownerId: 'guest_preview',
        symbol: safeSymbol,
        strategyName: safeStrategyName,
        status: 'OPEN',
        exitPrice: 0,
        realizedPnl: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      this.trades.update((prev) => [localTrade, ...prev].slice(0, 50));
      return localTrade;
    }

    const tradesCol = collection(db, 'users', currentUser.uid, 'trades');
    const newDocRef = doc(tradesCol);
    const path = `users/${currentUser.uid}/trades/${newDocRef.id}`;

    const payload = {
      ownerId: currentUser.uid,
      symbol: safeSymbol,
      exchange: tradeInput.exchange,
      strategyId: tradeInput.strategyId,
      strategyName: safeStrategyName,
      side: tradeInput.side,
      quantity: Math.max(1, Math.min(10000, Math.round(tradeInput.quantity))),
      entryPrice: Number(tradeInput.entryPrice.toFixed(2)),
      exitPrice: 0,
      stopLoss: Number(tradeInput.stopLoss.toFixed(2)),
      targetPrice: Number(tradeInput.targetPrice.toFixed(2)),
      riskAmount: Number(tradeInput.riskAmount.toFixed(2)),
      rewardAmount: Number(tradeInput.rewardAmount.toFixed(2)),
      realizedPnl: 0,
      status: 'OPEN' as const,
      tradeDate: tradeInput.tradeDate.slice(0, 10),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(newDocRef, payload);
      return {
        id: newDocRef.id,
        ...payload,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    } catch (error) {
      this.errorBanner.set('Failed to record trade in Firestore.');
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  async closeTrade(
    trade: ScalpTrade,
    exitPrice: number,
    status: Exclude<TradeStatus, 'OPEN'>,
  ): Promise<void> {
    if (trade.status !== 'OPEN') return;

    const rawPnl =
      trade.side === 'BUY'
        ? (exitPrice - trade.entryPrice) * trade.quantity
        : (trade.entryPrice - exitPrice) * trade.quantity;
    const realizedPnl = Number(rawPnl.toFixed(2));
    const safeExitPrice = Number(Math.max(0.05, exitPrice).toFixed(2));

    const currentUser = this.user();
    const updatedTotalPnl = Number((this.botConfig().totalRealizedPnl + realizedPnl).toFixed(2));

    if (!currentUser) {
      this.trades.update((list) =>
        list.map((t) =>
          t.id === trade.id
            ? {
                ...t,
                exitPrice: safeExitPrice,
                realizedPnl,
                status,
                updatedAt: new Date().toISOString(),
              }
            : t,
        ),
      );
      this.botConfig.update((c) => ({...c, totalRealizedPnl: updatedTotalPnl}));
      return;
    }

    const tradePath = `users/${currentUser.uid}/trades/${trade.id}`;
    const tradeRef = doc(db, 'users', currentUser.uid, 'trades', trade.id);

    try {
      await updateDoc(tradeRef, {
        exitPrice: safeExitPrice,
        realizedPnl,
        status,
        updatedAt: serverTimestamp(),
      });
      await this.updateBotSettings({totalRealizedPnl: updatedTotalPnl});
    } catch (error) {
      this.errorBanner.set('Failed to update trade closure in Firestore.');
      handleFirestoreError(error, OperationType.UPDATE, tradePath);
    }
  }
}

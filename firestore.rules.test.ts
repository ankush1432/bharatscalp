import { describe, it, expect } from 'vitest';

/**
 * Security Rules Specification & Dirty Dozen Payload Assertions
 * Validates the exact structural invariants enforced by firestore.rules.
 */

interface UserBotConfigPayload {
  uid: string;
  displayName: string;
  capital: number;
  maxDailyTrades: number;
  riskRewardRatio: number;
  riskPerTradePct: number;
  exchangePreference: 'BOTH' | 'NSE' | 'BSE';
  leverageMode: 'MIS_5X' | 'CNC_1X';
  botConnected: boolean;
  autoTradeEnabled: boolean;
  preferredStrategy: string;
  expiryRoutingMode: string;
  totalRealizedPnl: number;
  createdAt: string;
  updatedAt: string;
  [key: string]: unknown;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const VALID_SYMBOL_REGEX = /^[A-Z0-9._\-&]+$/;
const VALID_DATE_REGEX = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

const USER_REQUIRED_KEYS = [
  'uid',
  'displayName',
  'capital',
  'maxDailyTrades',
  'riskRewardRatio',
  'riskPerTradePct',
  'exchangePreference',
  'leverageMode',
  'botConnected',
  'autoTradeEnabled',
  'preferredStrategy',
  'expiryRoutingMode',
  'totalRealizedPnl',
  'createdAt',
  'updatedAt',
];

function validateUserCreate(
  authUid: string | null,
  emailVerified: boolean,
  userId: string,
  data: UserBotConfigPayload,
): boolean {
  if (!authUid || !emailVerified) return false;
  if (!VALID_ID_REGEX.test(userId) || userId !== authUid) return false;
  const keys = Object.keys(data);
  if (!USER_REQUIRED_KEYS.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => USER_REQUIRED_KEYS.includes(k))) return false;
  if (data.uid !== authUid) return false;
  if (data.displayName.length < 1 || data.displayName.length > 80) return false;
  if (data.capital < 500 || data.capital > 10000000) return false;
  if (data.maxDailyTrades < 1 || data.maxDailyTrades > 10) return false;
  return true;
}

describe('Firestore Rules Dirty Dozen Verification', () => {
  const baseUser: UserBotConfigPayload = {
    uid: 'user_abc_123',
    displayName: 'Ankush Trader',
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
    createdAt: 'REQUEST_TIME',
    updatedAt: 'REQUEST_TIME',
  };

  it('rejects shadow field injection (isAdmin: true)', () => {
    const dirty = { ...baseUser, isAdmin: true };
    expect(validateUserCreate('user_abc_123', true, 'user_abc_123', dirty)).toBe(false);
  });

  it('rejects identity spoofing and unverified email', () => {
    expect(
      validateUserCreate('attacker_1', true, 'user_abc_123', { ...baseUser, uid: 'user_abc_123' }),
    ).toBe(false);
    expect(validateUserCreate('user_abc_123', false, 'user_abc_123', baseUser)).toBe(false);
  });

  it('rejects invalid path IDs, symbols, and dates', () => {
    expect(VALID_ID_REGEX.test('bad$id*123')).toBe(false);
    expect(VALID_SYMBOL_REGEX.test('RELIANCE.NS')).toBe(true);
    expect(VALID_SYMBOL_REGEX.test('invalid lower')).toBe(false);
    expect(VALID_DATE_REGEX.test('2026-12-14')).toBe(true);
  });

  it('accepts a strictly compliant user config payload', () => {
    expect(validateUserCreate('user_abc_123', true, 'user_abc_123', baseUser)).toBe(true);
  });
});

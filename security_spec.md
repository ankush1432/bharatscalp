# Security Specification: NSE/BSE Scalping Bot Firestore Rules

## 1. Data Invariants
1. **User Isolation & Ownership**: Every `/users/{userId}` document belongs strictly to `request.auth.uid == userId`, with `uid == request.auth.uid` and `email_verified == true`.
2. **Master Gate on Trades Subcollection**: Every `/users/{userId}/trades/{tradeId}` document requires the parent `/users/{userId}` document to exist and belong to `request.auth.uid`, and `ownerId == request.auth.uid`.
3. **Immutable Audit Fields**: `uid`, `ownerId`, and `createdAt` cannot be modified after creation. Trade parameters (`symbol`, `exchange`, `strategyId`, `strategyName`, `side`, `quantity`, `entryPrice`, `stopLoss`, `targetPrice`, `riskAmount`, `rewardAmount`, `tradeDate`) are immutable once opened.
4. **Terminal State Locking**: Once a trade transitions from `OPEN` to `TARGET_HIT`, `SL_HIT`, or `CLOSED_MANUAL`, no further updates are permitted.
5. **Temporal Integrity**: `createdAt` on create and `updatedAt` on create/update must equal `request.time`.
6. **Strict Schema & Bounds**: All strings enforce `.size()` and regex checks; all keys are strictly allowlisted via `hasAll` + `hasOnly` on create and `affectedKeys().hasOnly()` on update.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Shadow Field Injection on User Create**: `{ ..., isAdmin: true }` -> Rejected by `keys().hasOnly(...)`.
2. **Identity Spoofing on User Create**: `uid: "other_user_123"` at `/users/attacker` -> Rejected by `data.uid == request.auth.uid && userId == request.auth.uid`.
3. **Unverified Email Write**: `request.auth.token.email_verified == false` -> Rejected by `isVerifiedUser()`.
4. **Path ID Poisoning**: Creating `/users/user1/trades/bad$id*123` -> Rejected by `isValidId(tradeId)`.
5. **Orphan Trade Creation**: Creating `/users/user1/trades/t1` when `/users/user1` does not exist -> Rejected by Master Gate `exists(...)` / `get(...)`.
6. **Client Timestamp Forgery**: `createdAt: "2020-01-01T00:00:00Z"` -> Rejected by `incoming().createdAt == request.time`.
7. **Post-Closure Trade Tampering**: Updating `realizedPnl` on a trade where `existing().status == "SL_HIT"` -> Rejected by Terminal State Lock (`existing().status == "OPEN"`).
8. **Trade Parameter Mutation**: Modifying `entryPrice` or `stopLoss` while closing an `OPEN` trade -> Rejected by `affectedKeys().hasOnly(['exitPrice', 'realizedPnl', 'status', 'updatedAt'])`.
9. **Capital Overflow / Negative Capital**: Setting `capital: -5000` or `maxDailyTrades: 999` -> Rejected by range validation (`capital >= 500 && capital <= 10000000`, `maxDailyTrades >= 1 && maxDailyTrades <= 10`).
10. **Cross-User Trade Read/List**: Reading or listing `/users/victim/trades` as `attacker` -> Rejected by `userId == request.auth.uid` and `resource.data.ownerId == request.auth.uid`.
11. **Oversized Symbol / Strategy Poisoning**: Injecting a 10KB string into `symbol` or `displayName` -> Rejected by `.size()` bounds.
12. **Ghost Status Creation**: Creating a trade directly with `status: "TARGET_HIT"` instead of `"OPEN"`? Wait: `OPEN` or valid initial status? Let's enforce initial `status == "OPEN"` on trade creation! -> Rejected if `status != "OPEN"`.

import type { BuildingType, ResourceKind, UnitType } from '@last-signal/game-core';

import { apiClient } from './client';
import type {
  AccountView,
  IncomingMovementsView,
  MapView,
  MarketExchangesView,
  MarketExchangeView,
  MovementView,
  RegisterInput,
  ReportsPageView,
  ReportView,
  SendMovementInput,
  SendScoutsInput,
  SettlementStateView,
  StationedContingentsView,
  TradeAcceptView,
  TradeOfferBoardView,
  TradeOfferCancelView,
  TradeOfferView,
} from './types';

export function fetchMe(signal?: AbortSignal): Promise<AccountView> {
  return apiClient.get<AccountView>('/auth/me', signal);
}

export function loginAsGuest(signal?: AbortSignal): Promise<AccountView> {
  return apiClient.post<AccountView>('/auth/guest', undefined, signal);
}

export function logout(signal?: AbortSignal): Promise<{ ok: true }> {
  return apiClient.post<{ ok: true }>('/auth/logout', undefined, signal);
}

export function register(input: RegisterInput, signal?: AbortSignal): Promise<AccountView> {
  return apiClient.post<AccountView>('/accounts/register', input, signal);
}

export function createSettlement(signal?: AbortSignal): Promise<SettlementStateView> {
  return apiClient.post<SettlementStateView>('/settlements', undefined, signal);
}

export function fetchMySettlements(signal?: AbortSignal): Promise<SettlementStateView[]> {
  return apiClient.get<SettlementStateView[]>('/settlements/mine', signal);
}

export function fetchSettlement(id: string, signal?: AbortSignal): Promise<SettlementStateView> {
  return apiClient.get<SettlementStateView>(`/settlements/${id}`, signal);
}

export function startBuild(
  id: string,
  type: BuildingType,
  signal?: AbortSignal,
): Promise<SettlementStateView> {
  return apiClient.post<SettlementStateView>(`/settlements/${id}/build`, { type }, signal);
}

export function cancelBuild(
  id: string,
  queueItemId: string,
  signal?: AbortSignal,
): Promise<SettlementStateView> {
  return apiClient.post<SettlementStateView>(
    `/settlements/${id}/build/${queueItemId}/cancel`,
    undefined,
    signal,
  );
}

// §7/§11/M3 §2: one route, `{unitType, count}` — the server resolves faction ownership against
// `account.faction` itself (`TrainUnitsDto`'s own comment), and already accepts any unit type
// at any of the three training buildings. Generalized from the M3a.5-era `trainScouts` when
// the Units tab (M3e.2) needed to train the whole roster, not just the Barracks card's own
// faction scout — same route, same body shape, just no longer scout-only in name.
export function trainUnits(
  id: string,
  unitType: UnitType,
  count: number,
  signal?: AbortSignal,
): Promise<SettlementStateView> {
  return apiClient.post<SettlementStateView>(
    `/settlements/${id}/train`,
    { unitType, count },
    signal,
  );
}

export function fetchMap(signal?: AbortSignal): Promise<MapView> {
  return apiClient.get<MapView>('/map', signal);
}

export function fetchMyMovements(signal?: AbortSignal): Promise<MovementView[]> {
  return apiClient.get<MovementView[]>('/movements/mine', signal);
}

export function sendScouts(input: SendScoutsInput, signal?: AbortSignal): Promise<MovementView> {
  return apiClient.post<MovementView>('/movements', input, signal);
}

// M3e.3 (§17/§9): the raid/assault/support form (`AttackForm`) posts to the exact same route
// as `sendScouts` — one endpoint, `MovementsService.sendMovement` dispatches on `type` — kept
// as its own function rather than widening `sendScouts` itself so every existing scout call
// site's input type stays exactly `SendScoutsInput`, never a union it has to narrow out of.
export function sendMovement(
  input: SendMovementInput,
  signal?: AbortSignal,
): Promise<MovementView> {
  return apiClient.post<MovementView>('/movements', input, signal);
}

export function cancelMovement(id: string, signal?: AbortSignal): Promise<MovementView> {
  return apiClient.post<MovementView>(`/movements/${id}/cancel`, undefined, signal);
}

/** Mirrors `RecallMovementDto` (§8, M3c.6): issued by the contingent's OWNER, naming their own origin settlement and the host that's currently holding it. */
export interface RecallContingentInput {
  hostSettlementId: string;
  fromSettlementId: string;
}

export function recallContingent(
  input: RecallContingentInput,
  signal?: AbortSignal,
): Promise<MovementView> {
  return apiClient.post<MovementView>('/movements/recall', input, signal);
}

/** Mirrors `EvictMovementDto` (§8, M3c.6): issued by the HOST (resolved server-side from the session), naming somebody else's contingent by its owner/origin pair. */
export interface EvictContingentInput {
  hostSettlementId: string;
  ownerAccountId: string;
  fromSettlementId: string;
}

export function evictContingent(
  input: EvictContingentInput,
  signal?: AbortSignal,
): Promise<MovementView> {
  return apiClient.post<MovementView>('/movements/evict', input, signal);
}

// M3c.8/§12: everything currently inbound to any of the caller's own settlements, tiered by
// each target's own Radio Tower level — see `IncomingMovementsView`'s own comment.
export function fetchIncomingMovements(signal?: AbortSignal): Promise<IncomingMovementsView> {
  return apiClient.get<IncomingMovementsView>('/movements/incoming', signal);
}

// M3e.4/§8: the caller's OWN contingents stationed at someone else's settlement — see
// `StationedContingentsView`'s own comment for why this is a genuinely separate,
// ownership-asymmetric view from a settlement's own `stationedTroops` field.
export function fetchStationedContingents(signal?: AbortSignal): Promise<StationedContingentsView> {
  return apiClient.get<StationedContingentsView>('/movements/stationed', signal);
}

export interface FetchReportsParams {
  cursor?: string;
  limit?: number;
}

export function fetchReports(
  params: FetchReportsParams = {},
  signal?: AbortSignal,
): Promise<ReportsPageView> {
  const query = new URLSearchParams();
  if (params.cursor) {
    query.set('cursor', params.cursor);
  }
  if (params.limit !== undefined) {
    query.set('limit', String(params.limit));
  }
  const queryString = query.toString();
  return apiClient.get<ReportsPageView>(`/reports${queryString ? `?${queryString}` : ''}`, signal);
}

// Read-on-open (§8): the server marks the report read as a side effect of this same GET — see
// `ReportsService.getAndMarkRead`'s own comment for why there is no separate mark-read route.
export function fetchReport(id: string, signal?: AbortSignal): Promise<ReportView> {
  return apiClient.get<ReportView>(`/reports/${id}`, signal);
}

/** One side of an offer's body (§14) — mirrors `TradeOfferSideDto`/`CreateOfferDto`'s shape exactly. */
export interface TradeOfferSideInput {
  resource: ResourceKind;
  amount: number;
}

export interface CreateOfferInput {
  fromSettlementId: string;
  give: TradeOfferSideInput;
  want: TradeOfferSideInput;
}

// The board (§14, M3e.6): every open offer, newest first, each already flagged as the
// caller's own — see `TradeOfferBoardView`'s own comment. Deliberately the one market route
// with no ownership check (`MarketController`'s own comment: "offers are public").
export function fetchMarketOffers(signal?: AbortSignal): Promise<TradeOfferBoardView> {
  return apiClient.get<TradeOfferBoardView>('/market/offers', signal);
}

export function createOffer(
  input: CreateOfferInput,
  signal?: AbortSignal,
): Promise<TradeOfferView> {
  return apiClient.post<TradeOfferView>('/market/offers', input, signal);
}

// Owner only (enforced server-side) — the response carries what was actually refunded and
// what was lost to the storage clamp (owner decision F), so a synchronous caller can show the
// clamp without a second round trip.
export function cancelOffer(id: string, signal?: AbortSignal): Promise<TradeOfferCancelView> {
  return apiClient.post<TradeOfferCancelView>(`/market/offers/${id}/cancel`, undefined, signal);
}

export interface AcceptOfferInput {
  fromSettlementId: string;
}

export function acceptOffer(
  id: string,
  input: AcceptOfferInput,
  signal?: AbortSignal,
): Promise<TradeAcceptView> {
  return apiClient.post<TradeAcceptView>(`/market/offers/${id}/accept`, input, signal);
}

export interface StartExchangeInput {
  fromSettlementId: string;
  from: ResourceKind;
  to: ResourceKind;
  amount: number;
}

// The world exchange (§14, M3d.4) — no counterparty, nothing travels the map.
export function startExchange(
  input: StartExchangeInput,
  signal?: AbortSignal,
): Promise<MarketExchangeView> {
  return apiClient.post<MarketExchangeView>('/market/exchange', input, signal);
}

// M3e.6, §14: the caller's own in-progress exchanges — what `ExchangeForm`'s countdown polls
// so a pending exchange survives a tab switch or a reload, rather than living only in the
// component state a `startExchange` mutation's own response would otherwise be held in.
export function fetchMarketExchanges(signal?: AbortSignal): Promise<MarketExchangesView> {
  return apiClient.get<MarketExchangesView>('/market/exchanges', signal);
}

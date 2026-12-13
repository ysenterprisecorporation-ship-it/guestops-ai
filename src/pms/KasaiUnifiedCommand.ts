import { requiredPublishedNightlyRate, satisfiesPriceFloor } from "./PriceFloor";

/** Read-only control plane for one Kasai property. Notifications never establish saleable inventory. */
export type BookingNoticeType = "NEW" | "CANCEL" | "CHANGE";
export interface BookingNotice {
  bookingId: string;
  type: BookingNoticeType;
  receivedAt: string; // ISO datetime, immutable email provider timestamp
  arrival?: string;
  departure?: string;
  source: "booking-com" | "airbnb" | "other";
}
export interface KasaiEvidence {
  otaLiveCalendarVerified: boolean;
  pmsAccountPaidAndActive: boolean;
  pmsPropertyAndChannelMappingVerified: boolean;
  existingBookingAndManualBlockReconciled: boolean;
  oldGasAndIcalOutboundDisconnected: boolean;
  monthlyImportedBlockExplained: boolean;
  monthlyLegalArrangementConfirmed: boolean;
  ownerApprovedLiveWrites: boolean;
}
export interface KasaiAlert {
  level: "P0" | "P1";
  code: string;
  note: string;
}
const validDay=(d:string)=>/^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d+"T00:00:00Z")) && new Date(d+"T00:00:00Z").toISOString().slice(0,10)===d;
const validatedNotice=(n:BookingNotice)=>{
 if(!/^\d{10}$/.test(n.bookingId))throw new Error("BOOKING_ID_INVALID");
 if(!Number.isFinite(Date.parse(n.receivedAt)))throw new Error("NOTICE_TIMESTAMP_INVALID");
 if(n.arrival&&!validDay(n.arrival))throw new Error("ARRIVAL_INVALID");
 if(n.departure&&!validDay(n.departure))throw new Error("DEPARTURE_INVALID");
 if(n.arrival&&n.departure&&n.arrival>=n.departure)throw new Error("STAY_INTERVAL_INVALID");
};
export function latestNoticeState(notices:BookingNotice[]) {
 const byId=new Map<string,BookingNotice>();
 for(const n of notices) {
  validatedNotice(n);
  const prev=byId.get(n.bookingId);
  if(!prev || Date.parse(n.receivedAt)>Date.parse(prev.receivedAt))byId.set(n.bookingId,n);
  else if(prev.receivedAt===n.receivedAt && prev.type!==n.type)throw new Error("CONFLICTING_NOTICE_AT_SAME_TIMESTAMP");
 }
 return [...byId.values()].sort((a,b)=>a.bookingId.localeCompare(b.bookingId)).map(n=>({
  bookingId:n.bookingId,
  lastNotice:n.type,
  evidenceOnly:true as const,
  sellable:false as const,
  departureKnown:!!n.departure,
 }));
}
export function evaluateKasaiOperationalSafety(e:KasaiEvidence,notices:BookingNotice[]) {
 const alerts:KasaiAlert[]=[];
 const add=(code:string,note:string,level:"P0"|"P1"="P0")=>alerts.push({code,note,level});
 const states=latestNoticeState(notices);
 if(!e.otaLiveCalendarVerified)add("OTA_LIVE_INVENTORY_UNVERIFIED","Gmail予約通知からOTA販売可能日を推定してはならない");
 if(!e.pmsAccountPaidAndActive)add("BEDS24_BILLING_UNVERIFIED","無料試用終了後の契約・支払状態を確認するまで切替禁止");
 if(!e.pmsPropertyAndChannelMappingVerified)add("PMS_MAPPING_UNVERIFIED","OTAチャネル・物件対応表の検証未了");
 if(!e.existingBookingAndManualBlockReconciled)add("EXISTING_STAYS_UNRECONCILED","既存予約・キャンセル・手動停止日が不一致の可能性");
 if(!e.oldGasAndIcalOutboundDisconnected)add("LEGACY_OUTBOUND_SYNC_UNVERIFIED","旧GAS/iCalからのOTA書込・同期経路が未検証");
 if(!e.monthlyImportedBlockExplained)add("MONTHLY_IMPORTED_BLOCK_UNEXPLAINED","Airbnb月額カレンダーの長期Not availableを売出可能とみなさない");
 if(!e.monthlyLegalArrangementConfirmed)add("MONTHLY_LEGAL_MODE_UNCONFIRMED","賃貸借か宿泊サービスかの契約・法令条件が未確定","P1");
 if(!e.ownerApprovedLiveWrites)add("OWNER_WRITE_APPROVAL_REQUIRED","OTA価格・在庫・予約への変更は重要承認が必要");
 for(const s of states)if(s.lastNotice==="NEW"&&!s.departureKnown)add("BOOKING_DEPARTURE_UNKNOWN","新着予約のチェックアウトが不明。空き日推定は禁止","P1");
 return {
  mode:"READ_ONLY" as const,
  canChangeOtaInventory:alerts.length===0,
  canChangeOtaPrices:alerts.length===0,
  canOfferJanuaryToMarchMonthly:e.monthlyLegalArrangementConfirmed&&e.monthlyImportedBlockExplained&&e.otaLiveCalendarVerified&&e.existingBookingAndManualBlockReconciled,
  notices:states,
  alerts
 };
}
export interface QuoteInput {
  minimumNetPerNightJPY:number;
  lastMinuteDiscount:number;
  stayDiscount:number;
  otaCommission:number;
  paymentFee:number;
}
export function calculateConservativePublishedRate(input:QuoteInput) {
 const rates=[input.lastMinuteDiscount,input.stayDiscount];
 const p={minimumNetPerNight:input.minimumNetPerNightJPY,discountRates:rates,commissionRate:input.otaCommission,paymentRate:input.paymentFee,currencyStep:100};
 const publishedNightlyJPY=requiredPublishedNightlyRate(p);
 if(!satisfiesPriceFloor(publishedNightlyJPY,p))throw new Error("PRICE_FLOOR_UNSATISFIED");
 return {publishedNightlyJPY,simulationOnly:true as const,otaWritePerformed:false as const};
}

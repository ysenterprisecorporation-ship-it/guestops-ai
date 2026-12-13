import assert from "node:assert/strict";
import test from "node:test";
import {calculateConservativePublishedRate,evaluateKasaiOperationalSafety,latestNoticeState,KasaiEvidence} from "../src/pms/KasaiUnifiedCommand";
const empty:KasaiEvidence={
 otaLiveCalendarVerified:false,pmsAccountPaidAndActive:false,pmsPropertyAndChannelMappingVerified:false,
 existingBookingAndManualBlockReconciled:false,oldGasAndIcalOutboundDisconnected:false,
 monthlyImportedBlockExplained:false,monthlyLegalArrangementConfirmed:false,ownerApprovedLiveWrites:false
};
const mail=[
 {bookingId:"9000000001",type:"NEW" as const,source:"booking-com" as const,receivedAt:"2026-12-01T10:00:00Z"},
 {bookingId:"9000000001",type:"CANCEL" as const,source:"booking-com" as const,receivedAt:"2026-12-06T10:00:00Z"},
 {bookingId:"9000000002",type:"NEW" as const,source:"booking-com" as const,receivedAt:"2026-12-10T10:00:00Z"}
];
test("cancellation supersedes older booking but cannot establish vacant inventory",()=>{
 const state=latestNoticeState(mail);
 assert.equal(state[0].lastNotice,"CANCEL");
 assert.equal(state[0].sellable,false);
 assert.equal(state[1].lastNotice,"NEW");
 assert.equal(state[1].departureKnown,false);
});
test("Kasai no-write gate blocks unverified OTA, legacy iCal, and monthly imports",()=>{
 const result=evaluateKasaiOperationalSafety(empty,mail);
 assert.equal(result.mode,"READ_ONLY");assert.equal(result.canChangeOtaInventory,false);
 assert.equal(result.canChangeOtaPrices,false);assert.equal(result.canOfferJanuaryToMarchMonthly,false);
 assert.ok(result.alerts.some(a=>a.code==="BEDS24_BILLING_UNVERIFIED"));
 assert.ok(result.alerts.some(a=>a.code==="MONTHLY_IMPORTED_BLOCK_UNEXPLAINED"));
 assert.ok(result.alerts.some(a=>a.code==="BOOKING_DEPARTURE_UNKNOWN"));
});
test("monthlies remain blocked even when OTA inventory is verified if rental law not confirmed",()=>{
 const result=evaluateKasaiOperationalSafety({...empty,otaLiveCalendarVerified:true,existingBookingAndManualBlockReconciled:true,monthlyImportedBlockExplained:true},[]);
 assert.equal(result.canOfferJanuaryToMarchMonthly,false);
});
test("late and length-of-stay discounts stack without breaching minimum net rate",()=>{
 const q=calculateConservativePublishedRate({minimumNetPerNightJPY:20000,lastMinuteDiscount:.15,stayDiscount:.1,otaCommission:.15,paymentFee:.03});
 assert.equal(q.simulationOnly,true);assert.equal(q.otaWritePerformed,false);
 const net=q.publishedNightlyJPY*.85*.9*.82;
 assert.ok(net>=20000);
});
test("reject invalid booking identifiers and impossible date intervals",()=>{
 assert.throws(()=>latestNoticeState([{bookingId:"0000",type:"NEW",receivedAt:"2026-12-01T00:00:00Z",source:"booking-com"}]));
 assert.throws(()=>latestNoticeState([{bookingId:"9000000004",type:"NEW",receivedAt:"2026-12-01T00:00:00Z",arrival:"2027-02-02",departure:"2027-02-01",source:"booking-com"}]));
});

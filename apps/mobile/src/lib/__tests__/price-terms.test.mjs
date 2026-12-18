import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eachPrice, introSpan, introTerms, isFreeTrial, reminderTime, renewalTerms, trialDays, trialTimeline, yearlySaving } from '../price-terms.ts';

const trial = { unit: 'DAY', units: 3, cycles: 1 };
const yearly = { price: '€39.99', amount: 39.99, currency: 'EUR', introPrice: '€0.00', introAmount: 0, intro: trial, period: 'year' };
const monthly = { price: '€4.99', amount: 4.99, currency: 'EUR', period: 'month' };

test('intro offer terms come from the store period, not a fixed "first year"', () => {
  const launch = { price: '€24.99', introPrice: '€14.99', introAmount: 14.99, intro: { unit: 'YEAR', units: 1, cycles: 1 }, period: 'year' };
  assert.equal(introTerms(launch), '€14.99 for the first year');
  assert.equal(introSpan(launch), 'first year');
  const paidIntro = { price: '$4.99', introPrice: '$0.99', introAmount: 0.99, intro: { unit: 'MONTH', units: 1, cycles: 3 }, period: 'month' };
  assert.equal(introTerms(paidIntro), '$0.99 a month for the first 3 months');
  assert.equal(renewalTerms(paidIntro), '$0.99 a month for the first 3 months, then $4.99 a month.');
  assert.equal(introTerms({ price: '€24.99' }), null);
});

test('a free trial reads as one, with the price after it', () => {
  assert.equal(isFreeTrial(yearly), true);
  assert.equal(trialDays(yearly), 3);
  assert.equal(renewalTerms(yearly), 'Free for 3 days, then €39.99 a year.');
  assert.equal(trialDays({ ...yearly, intro: { unit: 'WEEK', units: 1, cycles: 1 } }), 7);
  // No longer eligible (introPrice dropped by the store check): plain price.
  assert.equal(isFreeTrial({ ...yearly, introPrice: null }), false);
  assert.equal(renewalTerms({ ...yearly, introPrice: null }), '€39.99 a year.');
  assert.equal(renewalTerms(monthly), '€4.99 a month.');
});

test('yearly saving against 12 monthly payments uses the store numbers', () => {
  assert.equal(yearlySaving(yearly, monthly), 33);
  assert.equal(yearlySaving({ ...yearly, currency: 'USD' }, monthly), null);
  assert.equal(yearlySaving({ price: '€70', amount: 70 }, monthly), null);
});

test('trial reminder: a little over a day before the end, never at night', () => {
  const at = (h, m = 0) => new Date(2026, 11, 11, h, m).getTime();
  const evening = trialTimeline(3, at(19, 30));
  assert.equal(new Date(evening.endsAt).getDate(), 14);
  const r = new Date(evening.remindAt);
  assert.deepEqual([r.getDate(), r.getHours(), r.getMinutes()], [13, 17, 30]);
  // Started late at night: moved earlier to 20:00, not later.
  const late = new Date(trialTimeline(3, at(23, 15)).remindAt);
  assert.deepEqual([late.getDate(), late.getHours()], [13, 20]);
  // Started early morning: the evening before.
  const early = new Date(trialTimeline(3, at(7)).remindAt);
  assert.deepEqual([early.getDate(), early.getHours()], [12, 20]);
  // Always well before the end.
  for (const h of [0, 3, 8, 9, 12, 20, 21, 23]) {
    const t = trialTimeline(3, at(h));
    assert.ok(t.endsAt - t.remindAt >= 26 * 3_600_000 - 1, `start ${h}:00`);
  }
  assert.equal(reminderTime(at(20), at(19)), null, 'too short a trial gets no reminder');
});

test('price per workout is formatted in the store currency', () => {
  assert.match(eachPrice({ price: '€2.99', amount: 2.99, currency: 'EUR' }, 10), /0[.,]30.*each/);
  assert.match(eachPrice({ price: '¥1,500', amount: 1500, currency: 'JPY' }, 10), /150 each/);
  assert.equal(eachPrice({ price: '€2.99' }, 10), null);
});

test('the trial reminder names the right day (audit 21)', async () => {
  const { trialEndingTitle, reminderTime, cancelBy } = await import('../price-terms.ts');
  // Starts 1 Jan 08:00 local, ends 4 Jan 08:00: the reminder moves to 2 Jan 20:00, two days before.
  const start = new Date(2027, 0, 1, 8, 0).getTime();
  const ends = new Date(2027, 0, 4, 8, 0).getTime();
  const at = reminderTime(ends, start);
  assert.equal(new Date(at).getDate(), 2);
  assert.doesNotMatch(trialEndingTitle(at, ends), /tomorrow/);
  assert.match(trialEndingTitle(new Date(2027, 0, 3, 12).getTime(), ends), /tomorrow/);
  assert.equal(cancelBy(ends), ends - 24 * 3_600_000);
});

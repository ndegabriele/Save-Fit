import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eachPrice, introPercentOff, introSpan, introTerms } from '../price-terms.ts';

const yearly = { price: '€24.99', amount: 24.99, currency: 'EUR', introPrice: '€14.99', introAmount: 14.99, intro: { unit: 'YEAR', units: 1, cycles: 1 } };

test('intro offer terms come from the store period, not a fixed "first year"', () => {
  assert.equal(introTerms(yearly), '€14.99 for the first year');
  assert.equal(introSpan(yearly), 'first year');
  const monthly = { price: '$4.99', introPrice: '$0.99', intro: { unit: 'MONTH', units: 1, cycles: 3 } };
  assert.equal(introTerms(monthly), '$0.99 a month for the first 3 months');
  assert.equal(introTerms({ price: '€24.99' }), null);
});

test('percent off uses the store numbers, so thousands separators can’t fool it', () => {
  assert.equal(introPercentOff(yearly), 40);
  assert.equal(introPercentOff({ price: '¥3,000', amount: 3000, introPrice: '¥1,500', introAmount: 1500, intro: { unit: 'YEAR', units: 1, cycles: 1 } }), 50);
  assert.equal(introPercentOff({ ...yearly, intro: { unit: 'MONTH', units: 1, cycles: 3 } }), null);
});

test('price per workout is formatted in the store currency', () => {
  assert.match(eachPrice({ price: '€2.99', amount: 2.99, currency: 'EUR' }, 10), /0[.,]30.*each/);
  assert.match(eachPrice({ price: '¥1,500', amount: 1500, currency: 'JPY' }, 10), /150 each/);
  assert.equal(eachPrice({ price: '€2.99' }, 10), null);
});

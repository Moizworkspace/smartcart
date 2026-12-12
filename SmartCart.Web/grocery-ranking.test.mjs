import assert from 'node:assert/strict';
import test from 'node:test';
import { searchProducts } from './comparison.mjs';
import { matchesGroceryCategory } from './grocery-ranking.mjs';

test('grocery brochures exclude electronics even for a generic search', () => {
  const shouldExclude = ['Apple iPhone 15 Pro', 'Samsung Galaxy S23 Ultra', 'Lenovo ThinkPad E14', 'جوال سامسونج', 'Wireless charger'];
  for (const product of shouldExclude) assert.equal(matchesGroceryCategory({ product }, 'offer'), false, product);
  for (const product of ['Red apples', 'Galaxy Milk Chocolate', 'Panda milk 1 L']) {
    assert.equal(matchesGroceryCategory({ product }, 'offer'), true, product);
  }
});

test('grocery catalog keyword, photo, and barcode matches keep electronics separate', () => {
  const fruit = { name: 'Fresh apples', brand: 'Apple Farm', barcode: '2000000000015' };
  const phone = { name: 'iPhone 15 Pro', brand: 'Apple', barcode: '2000000000022' };
  assert.deepEqual(searchProducts([fruit, phone], 'apple'), [fruit]);
  assert.deepEqual(searchProducts([fruit, phone], 'Apple iPhone', true), [fruit]);
  assert.deepEqual(searchProducts([fruit, phone], phone.barcode), []);
  assert.deepEqual(searchProducts([fruit, phone], fruit.barcode), [fruit]);
});

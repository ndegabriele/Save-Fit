import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sameEquipment, standardEquipment, uniqueEquipment, workoutEquipment } from '../equipment.ts';

test('import names map to the standard list', () => {
  assert.equal(standardEquipment('dumbbell'), 'Dumbbells');
  assert.equal(standardEquipment(' Kettlebell '), 'Kettlebells');
  assert.equal(standardEquipment('Bench (optional)'), 'Bench');
  assert.equal(standardEquipment('Swiss ball'), 'Stability ball');
  assert.equal(standardEquipment('Parallettes'), 'Parallettes');
});

test('equipment de-duplicates ignoring case and matches aliases', () => {
  assert.deepEqual(uniqueEquipment(['Mat', 'mat', ' ', 'Bench']), ['Mat', 'Bench']);
  assert.ok(sameEquipment('DBs', 'Dumbbells'));
  assert.ok(!sameEquipment('Barbell', 'Dumbbells'));
});

test('a workout uses everything its moves use', () => {
  const blocks = [{ exercises: [{ equipment: ['Dumbbells'] }, { equipment: ['Mat', 'dumbbells'] }] }, { exercises: [{ equipment: [] }] }];
  assert.deepEqual(workoutEquipment(blocks), ['Dumbbells', 'Mat']);
});

test('an imported name and the picked standard name make one tag', () => {
  assert.deepEqual(uniqueEquipment(['Kettlebell', 'Kettlebells']), ['Kettlebells']);
  assert.deepEqual(uniqueEquipment(['Parallettes', 'parallettes', 'DBs']), ['Parallettes', 'Dumbbells']);
  const blocks = [{ exercises: [{ equipment: ['Kettlebell'] }] }, { exercises: [{ equipment: ['Kettlebells', 'Mat'] }] }];
  assert.deepEqual(workoutEquipment(blocks), ['Kettlebells', 'Mat']);
});

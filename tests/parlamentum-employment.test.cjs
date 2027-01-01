const test = require('node:test');
const assert = require('node:assert/strict');
const { calcEmploymentShift, workerStorageRoom } = require('../Parlamentum-Helper-NEL.user.js');

const standard = { energy: 300, worked: 0, threshold: 12500, scale: 6250,
  unitsPer10: 10, productionTaxBps: 0, incomeTaxBps: 1500, exportTaxBps: 200, energyCostGold: 0.1 };
const paid = { ...standard, mode: 'WAGE', wageCenti: '100', wageSkillMultX100: '150',
  economySkill: 177, fxLocalPerGold: 8 };
const shared = { ...standard, mode: 'SHARE', shareBps: 9000, salePriceGold: 0.5 };

test('a 90% contract pays 270 units from both raw and manufactured output', () => {
  for (const productionTaxBps of [0, 150]) {
    const shift = calcEmploymentShift({ ...shared, productionTaxBps });
    assert.deepEqual([shift.grossUnits, shift.netUnits, shift.actualEnergy, shift.valueGold], [300, 270, 300, 132.3]);
  }
  assert.equal(calcEmploymentShift({ ...shared, productionTaxBps: 2500 }).netUnits, 225);
});

test('an active money contract includes the current Economy bonus and withholds income tax', () => {
  const shift = calcEmploymentShift(paid);
  assert.deepEqual([shift.bonusCenti, shift.rateCenti, shift.grossCenti, shift.taxCenti, shift.netCenti],
    [265, 365, 10950, 1642, 9308]);
  assert.equal(shift.valueGold, 11.635);
  assert.equal(shift.profitGold, 11.635 - 30);
  assert.equal(calcEmploymentShift({ ...paid, fxLocalPerGold: null }).valueGold, null);
  assert.equal(calcEmploymentShift({ ...paid, incomeTaxBps: null }).netCenti, null);
  assert.equal(calcEmploymentShift({ ...paid, incomeTaxBps: 0 }).netCenti, shift.grossCenti);
});

test('a shift crossing into overtime pays for effective energy then rounds down to cents', () => {
  const shift = calcEmploymentShift({ ...paid, worked: 12400 });
  const effectiveCenti = Math.round((100 + 6250 * Math.log1p(200 / 6250)) * 100);
  assert.equal(shift.actualEnergy, 300);
  assert.equal(shift.effectiveCenti, effectiveCenti);
  assert.equal(shift.grossCenti, Math.floor(365 * effectiveCenti / 1000));
});

test('limited inputs pay for a shorter shift, and cash and storage can prevent a shift', () => {
  const partial = calcEmploymentShift({ ...paid, rawCapacity: 25 });
  assert.deepEqual([partial.grossUnits, partial.actualEnergy, partial.grossCenti], [25, 25, 912]);
  assert.equal(calcEmploymentShift({ ...paid, rawCapacity: 0 }).blocked, 'MATERIAL');
  assert.equal(calcEmploymentShift({ ...paid, employerBalance: '10949' }).blocked, 'BALANCE');
  assert.equal(calcEmploymentShift({ ...paid, employerBalance: '10950' }).blocked, null);
  const capped = calcEmploymentShift({ ...shared, storageRoom: 8 });
  assert.deepEqual([capped.grossUnits, capped.netUnits, capped.actualEnergy], [9, 8, 9]);
  assert.equal(calcEmploymentShift({ ...shared, storageRoom: 0 }).blocked, 'STORAGE');
});

test('a positive taxed wage has at least one cent withheld', () => {
  const shift = calcEmploymentShift({ ...paid, energy: 10, wageCenti: 1, wageSkillMultX100: 0, incomeTaxBps: 1 });
  assert.deepEqual([shift.grossCenti, shift.taxCenti, shift.netCenti], [1, 1, 0]);
});

test('inventory capacities are tier-specific and the old raw item aliases still match', () => {
  const me = { meta: { capacities: { GRAIN_RAW: 1000, WEAPON: { T1: 300, T5: 500 } } },
    inventory: [{ itemType: 'GRAIN_RAW', tier: 'T1', quantity: '972' },
      { itemType: 'WEAPON', tier: 'T1', quantity: '298' }, { itemType: 'WEAPON', tier: 'T5', quantity: '20' }] };
  assert.equal(workerStorageRoom(me, 'WHEAT_RAW', 'T1'), 28);
  assert.equal(workerStorageRoom(me, 'WEAPON', 'T1'), 2);
  assert.equal(workerStorageRoom(me, 'WEAPON', 'T5'), 480);
  assert.equal(workerStorageRoom(me, 'TICKET', 'T1'), null);
});

test('own factory output deducts material replacement and a worker pays for energy only', () => {
  const own = calcEmploymentShift({ ...shared, mode: 'OWNER', materialCostGold: 0.2 });
  const worker = calcEmploymentShift(shared);
  assert.equal(own.netUnits, 300);
  assert.equal(own.profitGold, 147 - 60 - 30);
  assert.equal(worker.profitGold, 132.3 - 30);
});

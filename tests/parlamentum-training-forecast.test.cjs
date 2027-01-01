const test = require('node:test');
const assert = require('node:assert/strict');
const { calcTrainingSleepPlan, calcTrainingForecast } = require('../Parlamentum-Helper.user.js');

const day = 86400000;
const rollout = Date.parse('2027-01-02T00:00:00+07:00');
const current = {
  nowMs: Date.parse('2027-01-01T09:36:45+07:00'),
  activeTraining: { key: 'economy', targetLv: 178, endsAtMs: Date.parse('2027-01-01T10:17:18+07:00') },
  tzOffsetMinutes: 420, strength: 158, economy: 177, education: 195,
  targetEco: 180, targetEdu: 190, dayFocus: 'strength_first', allowNightEdu: true,
  sleepTime: '22:00', wakeTime: '05:10',
  durEnv: { regionEducationIndex: 10, regionElectricityIndex: 10, cityRank: 1, convoyAcademyDiscount: 0.1, isPremium: true }
};
const tomorrow = { ...current, nowMs: Date.parse('2027-01-02T05:10:00+07:00'),
  activeTraining: null, economy: 180, education: 196 };

test('today keeps the schedule the player accepted and the change begins at the WIB date boundary', () => {
  const today = calcTrainingSleepPlan(current);
  assert.deepEqual(today.bestPlan.steps.map(({ key, targetLv }) => [key, targetLv]),
    [['economy', 179], ['economy', 180], ['education', 196]]);
  assert.equal(today.bestPlan.sleepIdleMin, 44);
  assert.equal(calcTrainingSleepPlan({ ...tomorrow, nowMs: rollout - 1 }).focusRuleActive, false);
  assert.equal(calcTrainingSleepPlan({ ...tomorrow, nowMs: rollout }).focusRuleActive, true);
});

test('Merc stops upgrading Economy at its target and can use Education before bedtime', () => {
  const plan = calcTrainingSleepPlan(tomorrow);
  assert.equal(plan.bestPlan.firstStep.key, 'strength');
  assert.ok(plan.bestPlan.steps.some(step => step.key === 'education' && !step.isOvernight));
  assert.ok(plan.bestPlan.steps.every(step => step.key !== 'economy'));
  const morningRefresh = calcTrainingSleepPlan({ ...tomorrow, nowMs: Date.parse('2027-01-02T09:36:45+07:00') });
  assert.equal(morningRefresh.bestPlan.firstStep.key, 'strength');
  assert.ok(morningRefresh.bestPlan.steps.every(step => step.key !== 'economy'));
  const noEducation = calcTrainingSleepPlan({ ...tomorrow, allowNightEdu: false });
  assert.ok(noEducation.bestPlan.steps.every(step => step.key === 'strength'));
  assert.ok(plan.bestPlan.sleepIdleMin < noEducation.bestPlan.sleepIdleMin);
});

test('changing the focus takes effect after reaching the Economy target, including an active level 180', () => {
  const finishingGoal = { ...tomorrow, economy: 179, activeTraining: {
    key: 'economy', targetLv: 180, endsAtMs: tomorrow.nowMs + 1800000
  } };
  assert.equal(calcTrainingSleepPlan(finishingGoal).bestPlan.firstStep.key, 'strength');
  assert.equal(calcTrainingSleepPlan({ ...finishingGoal, dayFocus: 'economy_first' }).bestPlan.firstStep.key, 'economy');
  assert.equal(calcTrainingSleepPlan({ ...finishingGoal, dayFocus: 'education_first' }).bestPlan.firstStep.key, 'education');
});

test('three future days carry the Economy target, Education bonuses, and training levels forward', () => {
  const days = calcTrainingForecast(current);
  assert.deepEqual(days.map(d => d.dateMs), [rollout, rollout + day, rollout + 2 * day]);
  assert.deepEqual(days.map(d => d.steps[0].targetLv), [159, 161, 163]);
  assert.deepEqual(days.map(d => d.projectedStats.economy), [180, 180, 180]);
  assert.deepEqual(days.map(d => d.projectedStats.education), [198, 200, 202]);
  assert.deepEqual(days.map(d => d.totalGold), [714, 722, 730]);
  assert.ok(days.every(d => d.steps.every((step, index) => index === 0 || d.steps[index - 1].endMs === step.startMs)));
});

test('a training still running after wake carries into the forecast without a second booking', () => {
  const endsAtMs = Date.parse('2027-01-02T07:34:00+07:00');
  const opts = { ...current, economy: 180, education: 195,
    activeTraining: { key: 'education', targetLv: 196, endsAtMs } };
  const forecast = calcTrainingForecast(opts);
  assert.equal(forecast[0].steps[0].startMs, endsAtMs);
  assert.equal(forecast[0].steps[0].key, 'strength');
  assert.ok(!forecast[0].steps.some(step => step.key === 'education' && step.targetLv === 196));
});

'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {cleanTaskMetric,summarizeTasks,taskModelUsage,taskDurationSeries}=require('../quality-metrics');
test('first action metrics exclude missing values and paused tasks',()=>{
  const metric=cleanTaskMetric({id:'a',status:'completed',elapsedMs:100,firstActionMs:25});
  const old=cleanTaskMetric({id:'b',status:'failed',elapsedMs:200});
  const summary=summarizeTasks([metric,old,{status:'paused',firstActionMs:999}]);
  assert.equal(old.firstActionMs,null);
  assert.equal(summary.firstActionCount,1);
  assert.equal(summary.firstActionMedianMs,25);
  assert.equal(summary.firstActionP95Ms,25);
});

test('cost per success includes failed-task spend and requires complete provider costs', () => {
  const rows = [{ status: 'completed', cost: 2, costComplete: true, calls: 2 },
    { status: 'completed', cost: 1, costComplete: true, calls: 1 },
    { status: 'failed', cost: 3, costComplete: true, calls: 1 }];
  assert.equal(summarizeTasks(rows).costPerSuccess, 3);
  assert.equal(summarizeTasks(rows).calls, 4);
  rows[2].costComplete = false;
  assert.equal(summarizeTasks(rows).costPerSuccess, null);
  assert.equal(summarizeTasks([{ status: 'failed', cost: 1, costComplete: true }]).costPerSuccess, null);
});

test('task usage includes workers without mixing unrelated tasks or assuming missing costs', () => {
  const usage = taskModelUsage('task-1', [
    { taskId: 'task-1', calls: 1, cost: 1, costComplete: true },
    { taskId: 'task-1-worker-a', calls: 2, retries: 1, cost: 2, costComplete: false },
    { taskId: 'task-10', calls: 5, cost: 99, costComplete: true }
  ]);
  assert.deepEqual(usage, { calls: 3, retries: 1, cost: 3, costComplete: false });
  assert.equal(taskModelUsage('missing', []).cost, null);
});

test('duration chart uses recent finished tasks in chronological order', () => {
  const series = taskDurationSeries([{ status: 'completed', elapsedMs: 20, updatedAt: 2 },
    { status: 'paused', elapsedMs: 999, updatedAt: 4 }, { status: 'failed', elapsedMs: 40, updatedAt: 3 },
    { status: 'completed', elapsedMs: 5, updatedAt: 1 }], 2);
  assert.equal(series.maxMs, 40);
  assert.deepEqual(series.points.map(p => [p.status, p.x, p.y]), [['completed', 0, .5], ['failed', 1, 0]]);
  assert.deepEqual(taskDurationSeries([]).points, []);
});

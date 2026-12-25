'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {cleanTaskMetric,summarizeTasks}=require('../quality-metrics');
test('first action metrics exclude missing values and paused tasks',()=>{
  const metric=cleanTaskMetric({id:'a',status:'completed',elapsedMs:100,firstActionMs:25});
  const old=cleanTaskMetric({id:'b',status:'failed',elapsedMs:200});
  const summary=summarizeTasks([metric,old,{status:'paused',firstActionMs:999}]);
  assert.equal(old.firstActionMs,null);
  assert.equal(summary.firstActionCount,1);
  assert.equal(summary.firstActionMedianMs,25);
  assert.equal(summary.firstActionP95Ms,25);
});

'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {ordinalControl,rankVisibleControls}=require('../desktop-context');
test('ordinal hints use visible order and leave absent targets unresolved',()=>{
  const items=[{id:3,name:'Result C',x:10,y:90},{id:1,name:'Result A',x:10,y:10},{id:2,name:'Result B',x:10,y:50}];
  assert.equal(ordinalControl('Open the second result',items),2);
  assert.equal(rankVisibleControls('Open the second result',items)[0].id,2);
  assert.equal(ordinalControl('Open the fourth result',items),null);
  assert.equal(ordinalControl('Open the second result',items.slice(0,1)),null);
});

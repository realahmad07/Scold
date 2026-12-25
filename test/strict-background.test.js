'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { strictBackgroundIssue } = require('../desktop-actions');
const { actionFor } = require('../desktop-workflow');

test('strict background plans require a matching supported control', () => {
  const action = {type:'uia_type',elementId:2,expectedName:'Search',text:'test'};
  const control = {id:2,name:'Search',role:'Edit',strictBackgroundSupported:true};
  assert.equal(strictBackgroundIssue([action],[control]), null);
  assert.match(strictBackgroundIssue([action],[{...control,strictBackgroundSupported:false}]), /Search/);
  assert.match(strictBackgroundIssue([action],[{...control,name:'Other'}]), /Search/);
  assert.match(strictBackgroundIssue([{type:'click',x:1,y:1}],[control]), /foreground/);
});
test('recorded workflows reject unsupported strict background controls before sending input', () => {
  const step = {type:'type',name:'Search',role:'Edit',parameter:'query'};
  const controls = [{id:2,name:'Search',role:'Edit',strictBackgroundSupported:false}];
  assert.throws(() => actionFor(step,controls,{query:'test'},true), /strict background/);
  assert.equal(actionFor(step,controls,{query:'test'}).text, 'test');
});

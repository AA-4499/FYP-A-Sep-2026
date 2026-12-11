import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import React from 'react';
import {act,create} from 'react-test-renderer';
import ts from 'typescript';
const require=createRequire(import.meta.url);
function module(path,mocks={}){const source=readFileSync(new URL(path,import.meta.url),'utf8');const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;const m={exports:{}};new Function('require','module','exports',js)(id=>Object.hasOwn(mocks,id)?mocks[id]:require(id),m,m.exports);return m.exports;}
const scenario=module('../src/lib/scenario.ts');
const origin='2021-01-01T23:45:00Z';
const meal={id:'meal',kind:'meal',at:'2021-01-02T00:15',description:'Meal',amount:'200',carbohydrate:'40',protein:'20',fat:'15',fiber:'6',carbohydrateSource:'manual',absorption:'45',intensity:'moderate'};
const walk={id:'walk',kind:'activity',at:'2021-01-02T00:45',description:'Walking',amount:'30',activityId:'17190',met:'3.8',carbohydrate:'',absorption:'',intensity:'moderate'};

test('chart bounds follow the recorded midnight window, include full activity duration and retain decoder endpoint rules',()=>{
 assert.deepEqual(scenario.eventTimeBounds(origin,6,'meal','200','integrated'),{min:'2021-01-01T23:46',max:'2021-01-02T05:45',end:'2021-01-02T05:45',durationKnown:false});
 assert.equal(scenario.eventTimeBounds(origin,6,'activity','30','integrated').max,'2021-01-02T05:15');
 assert.equal(scenario.eventTimeBounds(origin,6,'activity','60','integrated').max,'2021-01-02T04:45');
 assert.equal(scenario.eventTimeBounds(origin,6,'activity','','integrated').max,'2021-01-02T05:44');
 assert.equal(scenario.eventTimeBounds(origin,6,'meal','200','conditional').max,'2021-01-02T05:44');
 assert.equal(scenario.eventTimeBounds(origin,6,'activity','30','auxiliary').min,'2021-01-02T00:00');
 assert.equal(scenario.eventTimeBounds('',6,'meal','200','integrated').min,'');
 // The exact latest activity start is valid; one minute later is not.
 assert.doesNotThrow(()=>scenario.compileScenario([{...walk,at:'2021-01-02T05:15'}],origin,6,'integrated'));
 assert.throws(()=>scenario.compileScenario([{...walk,at:'2021-01-02T05:16'}],origin,6,'integrated'),/ending within six hours/);
});

test('relative time helpers anchor events to the patient origin and respect activity duration',()=>{
 assert.equal(scenario.defaultEventOffset('meal','integrated'),1);
 assert.equal(scenario.defaultEventOffset('insulin','integrated'),1);
 assert.equal(scenario.defaultEventOffset('activity','integrated'),1);
 assert.equal(scenario.defaultEventOffset('activity','auxiliary'),15);
 assert.equal(scenario.relativeEventTime(origin,1),'2021-01-01T23:46');
 assert.equal(scenario.relativeEventTime(origin,30),'2021-01-02T00:15');
 assert.equal(scenario.relativeEventTime(origin,60),'2021-01-02T00:45');
 assert.equal(scenario.relativeEventTime(origin,120),'2021-01-02T01:45');
 const act120=scenario.relativeTimeOptions(origin,6,'activity','120','integrated');
 assert.equal(act120.find(o=>o.minutes===240)?.disabled,false);
 assert.equal(act120.find(o=>o.minutes===300)?.disabled,true);
});

test('adding meal, insulin or activity defaults to Now and relative time selection updates all event types',async()=>{
 const {ScenarioBuilder}=module('../src/components/ScenarioBuilder.tsx',{'./ActivityPicker':{ActivityPicker:'activity-picker'},'./InsulinPicker':{InsulinPicker:'insulin-picker'},'./FoodCompositionPicker':{FoodCompositionPicker:'food-picker'},'../lib/scenario':scenario});
 let drafts=[],tree,submitted,start=origin;
 const render=()=>React.createElement(ScenarioBuilder,{value:drafts,onChange:next=>{drafts=next;tree.update(render());},start,hours:6,engine:'integrated',allowedKinds:['meal','insulin','activity'],onRun:c=>{submitted=c;return true;},onReset(){}});
 act(()=>{tree=create(render());});
 const addSelect=()=>tree.root.findByProps({'aria-label':'Add scenario event'});
 act(()=>addSelect().props.onChange({target:{value:'meal'}}));
 act(()=>addSelect().props.onChange({target:{value:'insulin'}}));
 act(()=>addSelect().props.onChange({target:{value:'activity'}}));
 assert.equal(drafts.length,3);
 assert.equal(drafts[0].at,'2021-01-01T23:46');
 assert.equal(drafts[1].at,'2021-01-01T23:46');
 assert.equal(drafts[2].at,'2021-01-01T23:46');

 // Quick preset "30 min" on insulin (Event 2) and "1 hr" on activity (Event 3).
 const quick2=tree.root.findByProps({'aria-label':'Event 2 quick time'}).findAllByType('button');
 act(()=>quick2.find(b=>b.children.includes('30 min')).props.onClick());
 assert.equal(drafts[1].at,'2021-01-02T00:15');

 const quick3=tree.root.findByProps({'aria-label':'Event 3 quick time'}).findAllByType('button');
 act(()=>quick3.find(b=>b.children.includes('1 hr')).props.onClick());
 assert.equal(drafts[2].at,'2021-01-02T00:45');

 // Select "In 5 hours" on activity, then set duration to 90 min (exceeds 6h window).
 const time3=()=>tree.root.findByProps({'aria-label':'Event 3 time'});
 const run=()=>tree.root.findAllByType('button').find(button=>button.props.type==='submit');
 act(()=>time3().props.onChange({target:{value:'2021-01-02T04:45'}}));
 assert.equal(drafts[2].at,'2021-01-02T04:45');
 act(()=>tree.root.findByProps({'aria-label':'Event 3 amount'}).props.onChange({target:{value:'90'}}));
 assert.equal(time3().props['aria-invalid'],true);
 assert.equal(run().props.disabled,true);

 // Choose "In 2 hours" on activity -> valid again.
 act(()=>quick3.find(b=>b.children.includes('2 hr')).props.onClick());
 assert.equal(drafts[2].at,'2021-01-02T01:45');
 assert.equal(time3().props['aria-invalid'],undefined);
 assert.equal(run().props.disabled,false);

 // Fill required insulin & activity fields and run.
 drafts[1]={...drafts[1],description:'Rapid analogue',amount:'4'};
 drafts[2]={...drafts[2],activityId:'17190',description:'Walking',met:'3.8'};
 act(()=>{tree.update(render());});
 await act(async()=>tree.root.findByType('form').props.onSubmit({preventDefault(){}}));
 assert.equal(submitted.schedule.length,3);

 // If origin shifts, stale event time is flagged until updated.
 act(()=>{start='2021-01-02T08:00:00Z';tree.update(render());});
 assert.equal(run().props.disabled,true);
 act(()=>tree.unmount());
});

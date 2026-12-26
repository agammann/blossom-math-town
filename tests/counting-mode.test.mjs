import test from 'node:test';
import assert from 'node:assert/strict';

test('switching from Watch back to My turn clears the previous basket’s wrong answer',async t=>{
  // Run the app's click handlers without a browser or audio device.
  const elements=new Map();
  function element(selector){
    if(!elements.has(selector))elements.set(selector,{
      classList:{toggle(){},remove(){},add(){}},setAttribute(){},focus(){},scrollIntoView(){},querySelector:element,removeEventListener(){},style:{removeProperty(){},setProperty(){}},
      addEventListener(type,handler){this['on'+type]=handler;},
    });
    return elements.get(selector);
  }
  const globals={
    location:{hash:'#count',search:''},
    window:{addEventListener(type,fn){this[type]=fn;},scrollTo(){}},
    document:{documentElement:{dataset:{}},body:element('body'),querySelector:element,addEventListener(){}},
    matchMedia:()=>({matches:false,addEventListener(){}}),
  };
  Object.assign(globalThis,globals);
  t.after(()=>{for(const key of Object.keys(globals))delete globalThis[key];});
  await import('../web/app.js');

  const work=()=>element('#work').innerHTML;
  const berries=()=>work().match(/class="berry-button/g)?.length;
  element('#practice-tab').onclick();
  assert.equal(berries(),3);
  element('#answer-3').onclick();
  assert.match(work(),/Next basket/);
  element('#next-round').onclick();
  assert.equal(berries(),5);
  element('#answer-3').onclick();
  assert.match(work(),/class="answer wrong[^"]*" id="answer-3"/);
  assert.match(work(),/feedback retry/);
  const secondBasket=work();
  element('#practice-tab').onclick();
  assert.equal(work(),secondBasket,'My turn must preserve active practice and feedback');

  element('#watch-tab').onclick();
  assert.match(work(),/Little lesson/);
  element('#practice-tab').onclick();
  assert.match(work(),/Basket 1 of 5/);
  assert.equal(berries(),3);
  assert.doesNotMatch(work(),/\bwrong\b|feedback retry/);
  element('#answer-3').onclick();
  assert.match(work(),/Yes! 3 berries/);

  location.hash='#snack';
  window.hashchange();
  element('#practice-tab').onclick();
  element('#hint').onclick();
  assert.match(work(),/frame-cell [^"]*hint/);
  element('#watch-tab').onclick();
  assert.doesNotMatch(work(),/frame-cell [^"]*hint/);
  element('#practice-tab').onclick();
  assert.doesNotMatch(work(),/frame-cell [^"]*hint/);
  // A town quick selector lists and routes every existing game, rather than duplicating activities.
  location.hash='';
  window.hashchange();
  const choices=[...element('#app').innerHTML.matchAll(/<option value="([^"]+)">/g)].map(m=>m[1]);
  assert.equal(choices.length,10);
  assert.equal(new Set(choices).size,10);
  for(const choice of choices){
    element('#quick-game').onchange({target:{value:choice}});
    assert.equal(location.hash,choice);
  }
  element('#quick-game').onchange({target:{value:'not-a-game'}});
  assert.equal(location.hash,choices.at(-1));

});

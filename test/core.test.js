'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { sanitize, fitBounds, detectDock, resolveDock, handleBounds, contains, isHttps, providerHost } = require('../src/core');

test('saved settings reject unknown platforms, invalid values and non-finite window coordinates', () => {
  const s = sanitize({ provider:'__proto__', theme:'custom', pinned:'yes', language:'xx', bounds:{ x:Infinity,y:0,width:100,height:100 } });
  assert.equal(s.provider,'deepseek'); assert.equal(s.theme,'system'); assert.equal(s.pinned,false); assert.equal(s.bounds,null);
  assert.deepEqual(sanitize({bounds:{x:-1200,y:20,width:1,height:90000}}).bounds, {x:-1200,y:20,width:420,height:2000});
});
test('all three docking edges snap precisely on a monitor with negative coordinates', () => {
  const area = {x:-1920,y:-200,width:1920,height:1040};
  const b = {x:-1900,y:50,width:520,height:700};
  for (const edge of ['left','right','top']) {
    const fitted = fitBounds(b,area,edge);
    assert.equal(detectDock(fitted,area),edge);
    const h = handleBounds(fitted,area,edge);
    assert.ok(h.x >= area.x && h.x+h.width <= area.x+area.width);
    assert.ok(h.y >= area.y && h.y+h.height <= area.y+area.height);
  }
});
test('a missing display and oversized saved window recover into a smaller work area', () => {
  assert.deepEqual(fitBounds({x:5000,y:-1000,width:1900,height:1200},{x:0,y:0,width:800,height:600},'right'),{x:0,y:0,width:800,height:600});
});
test('floating windows stay floating; top corners prefer top dock', () => {
  const area={x:0,y:0,width:1920,height:1040};
  assert.equal(detectDock({x:400,y:200,width:520,height:700},area),null);
  assert.equal(detectDock({x:0,y:0,width:520,height:700},area),'top');
});
test('hover hit testing includes the activation strip and excludes outside pixels', () => {
  const b={x:1916,y:200,width:4,height:780};
  assert.equal(contains(b,{x:1919,y:230}),true);
  assert.equal(contains(b,{x:1920,y:230}),false);
  assert.equal(contains(b,{x:1915,y:230}),false);
  assert.equal(contains(b,{x:1916,y:199}),false);
  assert.equal(contains(b,{x:1916,y:979}),true);
  assert.equal(contains(b,{x:1916,y:980}),false);
});
test('all strips cover the complete contact edge, flush against the monitor without gaps', () => {
  for (const area of [{x:0,y:0,width:1920,height:1040},{x:-1600,y:-400,width:1600,height:900}]) {
    for (const size of [{width:520,height:780},{width:700,height:520}]) {
      const b = {x:area.x+100,y:area.y+60,...size};
      const left=fitBounds(b,area,'left'),right=fitBounds(b,area,'right'),top=fitBounds(b,area,'top');
      assert.deepEqual(handleBounds(left,area,'left'),{x:area.x,y:left.y,width:4,height:left.height});
      assert.deepEqual(handleBounds(right,area,'right'),{x:area.x+area.width-4,y:right.y,width:4,height:right.height});
      assert.deepEqual(handleBounds(top,area,'top'),{x:top.x,y:area.y,width:top.width,height:4});
    }
  }
  assert.equal(handleBounds({x:100,y:100,width:520,height:700},{x:0,y:0,width:1920,height:1040},null),null);
});
test('auto docking releases when the window moves away from an edge', () => {
  const area={x:0,y:0,width:1920,height:1040};
  assert.equal(detectDock({x:12,y:100,width:520,height:700},area),'left');
  assert.equal(detectDock({x:1388,y:100,width:520,height:700},area),'right');
  assert.equal(detectDock({x:300,y:12,width:520,height:700},area),'top');
  assert.equal(detectDock({x:300,y:100,width:520,height:700},area),null);
});
test('docking mode defaults and older preferences migrate to auto; valid modes survive saving', () => {
  assert.equal(sanitize().dockMode,'auto');
  assert.equal(sanitize({dock:'left'}).dockMode,'auto');
  assert.equal(sanitize({dockMode:'invalid'}).dockMode,'auto');
  for(const mode of ['left','right','top','auto']) assert.equal(sanitize(JSON.parse(JSON.stringify({dockMode:mode}))).dockMode,mode);
});
test('explicit modes retain their chosen edge; auto detects the current position and releases floating windows', () => {
  const area={x:0,y:0,width:1920,height:1040};
  const floating={x:300,y:100,width:520,height:700};
  for(const mode of ['left','right','top']) {
    assert.equal(resolveDock(floating,area,mode),mode);
    assert.equal(resolveDock({x:0,y:0,width:520,height:700},area,mode),mode);
  }
  assert.equal(resolveDock(floating,area,'auto'),null);
  assert.equal(resolveDock({x:0,y:100,width:520,height:700},area,'auto'),'left');
});
test('remote navigation never executes local or executable URL schemes', () => {
  for (const url of ['javascript:alert(1)','file:///C:/secret','http://unsafe.test','data:text/html,test','https://user:pass@example.com','not a URL']) assert.equal(isHttps(url),false,url);
  assert.equal(isHttps('https://accounts.google.com/v3/signin'),true);
  assert.equal(providerHost('deepseek','https://chat.deepseek.com/'),true);
  assert.equal(providerHost('deepseek','https://chat.deepseek.com.attacker.test/'),false);
});

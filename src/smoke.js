'use strict';
// Isolated checks using real move/resize events and a local page, without personal accounts.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { screen } = require('electron');
const { fitBounds, handleBounds } = require('./core');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function smoke(api) {
  const { win, getWeb, getHandle, getState, updatePrefs, openSettings, togglePin, collapse, expand, tick, getTrayMenu, getHandleRegion } = api;
  const out = path.join(__dirname, '../artifacts'); fs.mkdirSync(out,{recursive:true});
  const results = [];
  const check = async (name, fn) => { try { await fn(); results.push({name,passed:true}); console.log('PASS',name); } catch(e) { results.push({name,passed:false,error:e.message}); console.error('FAIL',name,e.message); } };
  const until = async fn => { for(let i=0;i<100;i++){if(await fn())return; await wait(100);}throw new Error('Timed out'); };
  const area = screen.getDisplayMatching(win.getBounds()).workArea;
  const w=Math.min(520,area.width-100),h=Math.min(700,area.height-120);
  const moveToEdge = async (edge,width=w,height=h) => {
    expand(true);
    const target={x:area.x+100,y:area.y+70,width,height};
    if(edge==='left')target.x=area.x+8;
    if(edge==='right')target.x=area.x+area.width-width-8;
    if(edge==='top')target.y=area.y+8;
    win.setBounds(target);await wait(450);await until(()=>getState().dock===edge);
    assert.deepEqual(win.getBounds(),fitBounds(target,area,edge));
  };
  const leave = () => { const outside={x:area.x+area.width+100,y:area.y+area.height+100};tick(outside,Date.now()+2000);tick(outside,Date.now()+2600); };
  await until(() => !getState().loading);
  if(!getState().pinned)togglePin();
  await check('Docking selection persists across a complete restart',async()=>{
    if(process.argv.includes('--verify-persistence')) assert.equal(getState().dockMode,'left');
  });
  updatePrefs({dockMode:'auto'});
  await check('Remote page is sandboxed without Node.js or shell bridge',async()=>{
    assert.deepEqual(await getWeb().webContents.executeJavaScript('[typeof require, typeof process, typeof window.sideai]'),['undefined','undefined','undefined']);
    assert.equal(getWeb().webContents.getLastWebPreferences().sandbox,true);
  });
  openSettings(true);
  await check('Settings and tray have exactly four parallel docking choices',async()=>{
    assert.deepEqual(await win.webContents.executeJavaScript("[...document.querySelectorAll('[data-dock-mode]')].map(x=>x.dataset.dockMode)"),['left','right','top','auto']);
    const menu=getTrayMenu().items.find(item=>/停靠方式|Docking/.test(item.label)).submenu;
    assert.equal(menu.items.length,4);assert.ok(menu.items.every(item=>item.type==='radio'));
    assert.deepEqual(await win.webContents.executeJavaScript("[...document.querySelectorAll('.window-actions button')].map(x=>x.id)"),['settingsButton','pinButton']);
  });
  await check('Manual selections dock immediately and retain their direction after dragging; auto can be restored',async()=>{
    for(const mode of ['left','right','top']) {
      await win.webContents.executeJavaScript(`document.querySelector('[data-dock-mode=${mode}]').click()`);
      await until(()=>getState().dockMode===mode&&getState().dock===mode);
      assert.deepEqual(win.getBounds(),fitBounds(win.getBounds(),area,mode));
      win.setBounds({x:area.x+240,y:area.y+100,width:w,height:h});await wait(450);
      assert.equal(getState().dock,mode);
      assert.deepEqual(win.getBounds(),fitBounds(win.getBounds(),area,mode));
      const choices=getTrayMenu().items.find(item=>/停靠方式|Docking/.test(item.label)).submenu.items;
      assert.equal(choices[['left','right','top','auto'].indexOf(mode)].checked,true);
    }
    const menu=getTrayMenu().items.find(item=>/停靠方式|Docking/.test(item.label)).submenu;
    menu.items[3].click();await until(()=>getState().dockMode==='auto');
  });
  await check('Theme, language and platform controls still work through renderer IPC',async()=>{
    await win.webContents.executeJavaScript("document.querySelector('[data-theme-choice=dark]').click()");
    await until(()=>getState().theme==='dark');await wait(150);
    assert.equal(await win.webContents.executeJavaScript('document.documentElement.dataset.theme'),'dark');
    fs.writeFileSync(path.join(out,'settings-dark.png'),(await win.webContents.capturePage()).toPNG());
    await win.webContents.executeJavaScript("document.getElementById('language').value='en';document.getElementById('language').dispatchEvent(new Event('change'))");
    await until(()=>getState().language==='en');
    await win.webContents.executeJavaScript("document.querySelector('[data-provider=gemini]').click()");
    await until(()=>getState().provider==='gemini'&&!getState().loading);
    assert.equal(await win.webContents.executeJavaScript('document.documentElement.lang'),'en');
  });
  openSettings(false);if(getState().pinned)togglePin();
  for(const edge of ['left','right','top']) {
    await check(`${edge}: automatic snap, full-length strip, both endpoints activate, outside endpoints do not`,async()=>{
      await moveToEdge(edge);leave();
      assert.equal(win.isVisible(),false);assert.equal(getHandle().isVisible(),true);
      const b=win.getBounds(),strip=getHandleRegion(),carrier=getHandle().getBounds();
      assert.deepEqual(strip,handleBounds(b,area,edge));
      assert.equal(carrier.x,strip.x);assert.equal(carrier.y,strip.y);
      assert.ok(carrier.width>=strip.width&&carrier.height>=strip.height);
      // Native resize completes before Chromium updates its layout on the next frame.
      await until(async()=>await getHandle().webContents.executeJavaScript(`innerWidth === ${carrier.width} && innerHeight === ${carrier.height}`));
      const css=await getHandle().webContents.executeJavaScript("(()=>{const e=document.querySelector('div'),r=e.getBoundingClientRect(),s=getComputedStyle(e);return {x:r.x,y:r.y,width:r.width,height:r.height,radius:s.borderRadius}})()");
      assert.deepEqual(css,{x:0,y:0,width:carrier.width,height:carrier.height,radius:'0px'});
      fs.writeFileSync(path.join(out,`strip-${edge}.png`),(await getHandle().webContents.capturePage({x:0,y:0,width:strip.width,height:strip.height})).toPNG());
      const before=edge==='top'?{x:strip.x-1,y:strip.y}:{x:strip.x,y:strip.y-1};
      const after=edge==='top'?{x:strip.x+strip.width,y:strip.y}:{x:strip.x,y:strip.y+strip.height};
      tick(before);assert.equal(win.isVisible(),false);tick(after);assert.equal(win.isVisible(),false);
      const samples=edge==='top'?[{x:strip.x,y:strip.y},{x:strip.x+strip.width/2,y:strip.y},{x:strip.x+strip.width-1,y:strip.y}]
        :[{x:strip.x,y:strip.y},{x:strip.x,y:strip.y+strip.height/2},{x:strip.x,y:strip.y+strip.height-1}];
      for(const point of samples){tick(point);assert.equal(win.isVisible(),true);assert.equal(getHandle().isVisible(),false);collapse();}
      expand(true);
    });
    await check(`${edge}: resizing updates the complete strip and hover region`,async()=>{
      await moveToEdge(edge,w+40,h-60);leave();assert.equal(win.isVisible(),false);
      assert.deepEqual(getHandleRegion(),handleBounds(win.getBounds(),area,edge));expand(true);
    });
  }
  await check('Moving away from an edge automatically restores floating mode',async()=>{
    expand(true);win.setBounds({x:area.x+220,y:area.y+100,width:w,height:h});
    await until(()=>getState().dock===null);leave();
    assert.equal(win.isVisible(),true);assert.equal(getHandle().isVisible(),false);
  });
  await check('Pin prevents collapse and unpin restores mouse-leave collapse',async()=>{
    await moveToEdge('right');if(!getState().pinned)togglePin();leave();assert.equal(win.isVisible(),true);
    togglePin();openSettings(true);leave();assert.equal(win.isVisible(),false);expand(true);togglePin();
  });
  await check('Cookie persistence survives a complete restart',async()=>{
    updatePrefs({provider:'deepseek'});await until(()=>!getState().loading);
    const ses=getWeb().webContents.session;
    const persisted=(await ses.cookies.get({url:'https://sideai-test.invalid'})).some(c=>c.name==='beta3-smoke'&&c.value==='persisted');
    if(process.argv.includes('--verify-persistence'))assert.equal(persisted,true);
    await ses.cookies.set({url:'https://sideai-test.invalid',name:'beta3-smoke',value:'persisted',expirationDate:Date.now()/1000+86400});await ses.cookies.flushStore();
    results.push({name:'Cookie found from previous run',passed:persisted,informational:!process.argv.includes('--verify-persistence')});
  });
  updatePrefs({theme:'light',language:'zh-CN',provider:'deepseek'});await until(()=>!getState().loading);
  await moveToEdge('right');openSettings(true);await wait(250);
  fs.writeFileSync(path.join(out,'settings-light.png'),(await win.webContents.capturePage()).toPNG());
  await win.webContents.executeJavaScript("document.getElementById('dockControl').scrollIntoView({block:'center'})");await wait(150);
  fs.writeFileSync(path.join(out,'settings-docking.png'),(await win.webContents.capturePage()).toPNG());
  updatePrefs({dockMode:'left'});
  const report={time:new Date().toISOString(),electron:process.versions.electron,platform:process.platform,results};
  fs.writeFileSync(path.join(out,process.argv.includes('--verify-persistence')?'smoke-restart-results.json':'smoke-results.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));
  const failed=results.filter(r=>!r.passed&&!r.informational);
  api.finish(failed.length ? 1 : 0);
}
module.exports={smoke};

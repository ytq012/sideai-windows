'use strict';
const fs = require('node:fs');
const path = require('node:path');
const wait = ms => new Promise(r=>setTimeout(r,ms));
async function probe(api) {
  const {win,getWeb,getState,updatePrefs,openSettings,togglePin}=api;
  if(!getState().pinned)togglePin();openSettings(false);
  const out=path.join(__dirname,'../artifacts');fs.mkdirSync(out,{recursive:true});
  const results=[];
  for(const id of ['deepseek','doubao','chatgpt','gemini']) {
    console.log('PROBING',id);updatePrefs({provider:id});
    const start=Date.now();
    while(getState().loading && Date.now()-start<25000)await wait(200);
    if(getState().loading)getWeb().webContents.stop();
    await wait(1500);
    const wc=getWeb().webContents;
    const entry={provider:id,url:wc.getURL(),title:wc.getTitle(),status:getState().pageStatus,error:getState().pageError,
      elapsedMs:Date.now()-start};
    try{entry.publicPageText=await Promise.race([wc.executeJavaScript('document.body?.innerText.slice(0,500)'),wait(2000).then(()=>null)]);}catch{}
    try{fs.writeFileSync(path.join(out,`website-${id}.png`),(await wc.capturePage()).toPNG());}catch{}
    results.push(entry);console.log(JSON.stringify(entry));
  }
  fs.writeFileSync(path.join(out,'website-probe.json'),JSON.stringify({time:new Date().toISOString(),results},null,2));
  openSettings(true);console.log('PROBE FINISHED');
  if(process.argv.includes('--keep-open'))console.log('Window kept open for visual verification.');
  else api.finish();
}
module.exports={probe};
